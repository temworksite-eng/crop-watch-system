begin;

-- Reconcile the two signup metadata keys in the shipped migrations. Retain the
-- broader number validation already used by the website's Profile form.
create or replace function cropwatch_private.create_farmer_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare display_name text := btrim(coalesce(nullif(new.raw_user_meta_data->>'full_name',''), new.raw_user_meta_data->>'name',''));
begin
  if not coalesce(new.is_anonymous,false) then
    insert into public.profiles(id,full_name,role) values(new.id,
      case when char_length(display_name) between 2 and 80 then display_name else 'CropWatch participant' end,'farmer')
      on conflict (id) do nothing;
    insert into public.account_preferences(profile_id,phone) values(new.id,
      coalesce(cropwatch_private.normalized_phone(new.raw_user_meta_data->>'contact_phone'),
               cropwatch_private.normalized_phone(new.raw_user_meta_data->>'phone')))
      on conflict (profile_id) do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.cw_save_account(p_actor uuid,p_name text,p_phone text,p_language text,p_case_updates boolean)
returns void language plpgsql set search_path = '' as $$
declare phone text := cropwatch_private.normalized_phone(p_phone);
begin
  if phone is null or p_name is null or char_length(btrim(p_name)) not between 2 and 80
    or p_language is null or p_language not in ('en','fil','ceb') or p_case_updates is null then
    raise exception using errcode='22023', message='Enter your name, a valid contact phone number, and language.';
  end if;
  update public.profiles set full_name=btrim(p_name) where id=p_actor and active;
  if not found then raise exception using errcode='42501', message='This account cannot be edited.'; end if;
  insert into public.account_preferences(profile_id,phone,language,case_updates) values(p_actor,phone,p_language,p_case_updates)
    on conflict(profile_id) do update set phone=excluded.phone,language=excluded.language,case_updates=excluded.case_updates;
end;
$$;

-- Restore the typed inbox events consumed by the current web case workflow.
-- The final historical migration overwrote this trigger with legacy untyped events.
create or replace function cropwatch_private.notify_case_status()
returns trigger language plpgsql set search_path = '' as $$
declare incident public.incidents%rowtype; recipient uuid; kind text; title text;
begin
  if nullif(current_setting('cropwatch.action_event',true),'') is not null then return new; end if;
  select * into strict incident from public.incidents where id=new.incident_id;
  kind:=case when new.to_status='Submitted' then 'report_submitted' when new.actor_role='farmer' then 'farmer_reply' when new.to_status='Needs More Information' then 'information_requested' else 'case_status' end;
  title:=case kind when 'report_submitted' then 'New suspected incident' when 'farmer_reply' then 'Farmer replied' when 'information_requested' then 'More information requested' else 'Case status updated' end;
  for recipient in select id from public.profiles where active and role='administrator' and id<>new.changed_by
    union select technician_id from public.assignments where incident_id=incident.id and technician_id<>new.changed_by
    union select incident.farmer_id where incident.farmer_id<>new.changed_by or new.to_status='Submitted'
  loop perform cropwatch_private.event_notice(recipient,incident.id,'status:'||new.id::text,kind,title,incident.reference_number||' · '||new.to_status); end loop;
  return new;
end;
$$;
create table cropwatch_private.mobile_report_drafts (
  farmer_id uuid not null references public.profiles(id) on delete cascade,
  submission_key uuid not null,
  version integer not null default 1 check(version > 0),
  snapshot jsonb not null check(jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=13000),
  updated_at timestamptz not null default now(),
  primary key(farmer_id, submission_key)
);
create index mobile_report_drafts_recent_idx on cropwatch_private.mobile_report_drafts(farmer_id,updated_at desc,submission_key);

create function public.cw_mobile_drafts(p_actor uuid)
returns table(submission_key uuid,version integer,snapshot jsonb,updated_at timestamptz)
language sql stable set search_path = '' as $$
  select d.submission_key,d.version,d.snapshot,d.updated_at
  from cropwatch_private.mobile_report_drafts d join public.profiles p on p.id=d.farmer_id
  where d.farmer_id=p_actor and p.active and p.role='farmer'
  order by d.updated_at desc,d.submission_key limit 50;
$$;

create function public.cw_mobile_write_draft(p_actor uuid,p_key uuid,p_version integer,p_snapshot jsonb)
returns integer language plpgsql set search_path = '' as $$
declare saved cropwatch_private.mobile_report_drafts%rowtype;
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='farmer' and active) then
    raise exception using errcode='42501',message='Only the Farmer who owns this draft can save it.';
  end if;
  if p_key is null or p_version is null or p_version<0 then
    raise exception using errcode='22023',message='The draft version is invalid.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_key::text,0));
  if exists(select 1 from public.incidents where farmer_id=p_actor and submission_key=p_key) then
    raise exception using errcode='CW409',message='This draft already has a submitted report. Check My Reports.';
  end if;
  select * into saved from cropwatch_private.mobile_report_drafts where farmer_id=p_actor and submission_key=p_key;
  if found then
    if saved.snapshot=p_snapshot then return saved.version; end if;
    if saved.version<>p_version then
      raise exception using errcode='CW409',message='This draft was changed on another device.';
    end if;
    if p_snapshot is null then
      delete from cropwatch_private.mobile_report_drafts where farmer_id=p_actor and submission_key=p_key;
      return 0;
    end if;
    update cropwatch_private.mobile_report_drafts set snapshot=p_snapshot,version=saved.version+1,updated_at=now()
    where farmer_id=p_actor and submission_key=p_key;
    return saved.version+1;
  end if;
  if p_snapshot is null then return 0; end if;
  if p_version<>0 then
    raise exception using errcode='CW409',message='This synced draft was removed on another device.';
  end if;
  -- Serialize new drafts by account as well as by key to bound storage.
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':mobile-drafts',0));
  if (select count(*) from cropwatch_private.mobile_report_drafts where farmer_id=p_actor)>=50 then
    raise exception using errcode='22023',message='Remove or submit a synced draft before saving another.';
  end if;
  insert into cropwatch_private.mobile_report_drafts(farmer_id,submission_key,snapshot)
    values(p_actor,p_key,p_snapshot);
  return 1;
end;
$$;

create function cropwatch_private.remove_submitted_mobile_draft()
returns trigger language plpgsql set search_path = '' as $$
begin
  delete from cropwatch_private.mobile_report_drafts where farmer_id=new.farmer_id and submission_key=new.submission_key;
  return new;
end;
$$;
create trigger cropwatch_mobile_draft_submitted after insert on public.incidents
  for each row execute function cropwatch_private.remove_submitted_mobile_draft();

create function public.cw_mobile_submit_report(
  p_farmer uuid,p_key uuid,p_hash text,p_barangay smallint,p_crop text,p_observed_on date,
  p_suspected_type text,p_description text,p_details jsonb,p_photos jsonb,p_media uuid[],p_version integer
)
returns table(id uuid,reference_number text,created_at timestamptz,replayed boolean)
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_farmer::text||':'||p_key::text,0));
  if not exists(select 1 from public.incidents i where i.farmer_id=p_farmer and i.submission_key=p_key)
    and not exists(select 1 from cropwatch_private.mobile_report_drafts d
      where d.farmer_id=p_farmer and d.submission_key=p_key and d.version=p_version) then
    raise exception using errcode='CW409',message='This draft changed on another device. Review the synced version before sending.';
  end if;
  return query select * from public.cw_submit_report_media(p_farmer,p_key,p_hash,p_barangay,p_crop,p_observed_on,
    p_suspected_type,p_description,p_details,p_photos,p_media);
end;
$$;

-- The historical migrations expose two same-named overloads with different
-- media arguments. Use a unique PostgREST name for the browser's UUID list.
create function public.cw_submit_report_with_attachments(
  p_farmer uuid,p_key uuid,p_hash text,p_barangay smallint,p_crop text,p_observed_on date,
  p_suspected_type text,p_description text,p_details jsonb,p_photos jsonb,p_media uuid[]
)
returns table(id uuid,reference_number text,created_at timestamptz,replayed boolean)
language sql set search_path = '' as $$
  select * from public.cw_submit_report_media(p_farmer,p_key,p_hash,p_barangay,p_crop,p_observed_on,
    p_suspected_type,p_description,p_details,p_photos,p_media);
$$;
revoke all on function public.cw_submit_report_with_attachments(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,uuid[])
  from public,anon,authenticated;
grant execute on function public.cw_submit_report_with_attachments(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,uuid[])
  to service_role;

create table cropwatch_private.mobile_devices (
  id uuid primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  push_token text not null unique check(char_length(push_token) between 12 and 240),
  revoke_hash text not null check(revoke_hash ~ '^[0-9a-f]{64}$'),
  updated_at timestamptz not null default now()
);
create index mobile_devices_profile_idx on cropwatch_private.mobile_devices(profile_id);
create table cropwatch_private.mobile_deliveries (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  device_id uuid not null references cropwatch_private.mobile_devices(id) on delete cascade,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  lease uuid,
  attempts integer not null default 0,
  ticket text,
  finished_at timestamptz,
  primary key(notification_id,device_id)
);
create index mobile_deliveries_ready_idx on cropwatch_private.mobile_deliveries(available_at) where finished_at is null;

alter table cropwatch_private.mobile_report_drafts enable row level security;
alter table cropwatch_private.mobile_devices enable row level security;
alter table cropwatch_private.mobile_deliveries enable row level security;
revoke all on cropwatch_private.mobile_report_drafts,cropwatch_private.mobile_devices,cropwatch_private.mobile_deliveries from public,anon,authenticated;
grant select,insert,update,delete on cropwatch_private.mobile_report_drafts,cropwatch_private.mobile_devices,cropwatch_private.mobile_deliveries to service_role;

create function cropwatch_private.mobile_session_valid(p_actor uuid,p_session uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from auth.sessions s join public.profiles p on p.id=s.user_id and p.active
    where s.user_id=p_actor and s.id=p_session and coalesce((to_jsonb(s)->>'not_after')::timestamptz,'infinity')>now());
$$;

create function public.cw_mobile_push_register(p_actor uuid,p_session uuid,p_id uuid,p_token text,p_revoke_hash text)
returns void language plpgsql set search_path = '' as $$
begin
  if p_id is null or p_revoke_hash is null or p_token is null then
    raise exception using errcode='22023',message='The device registration is incomplete.';
  end if;
  if not cropwatch_private.mobile_session_valid(p_actor,p_session) then
    raise exception using errcode='42501',message='Sign in again before enabling device notifications.';
  end if;
  -- Bind a token to one user and session. Past queued work cannot follow it to a new user.
  perform pg_advisory_xact_lock(hashtextextended(p_token,1));
  delete from cropwatch_private.mobile_devices d where d.push_token=p_token
    and (d.id,d.profile_id,d.session_id) is distinct from (p_id,p_actor,p_session);
  delete from cropwatch_private.mobile_devices d where d.id=p_id and d.profile_id=p_actor and d.session_id=p_session
    and d.revoke_hash=p_revoke_hash and d.push_token<>p_token;
  insert into cropwatch_private.mobile_devices(id,profile_id,session_id,push_token,revoke_hash)
    values(p_id,p_actor,p_session,p_token,p_revoke_hash)
    on conflict(id) do update set push_token=excluded.push_token,updated_at=now()
    where mobile_devices.profile_id=excluded.profile_id and mobile_devices.session_id=excluded.session_id
      and mobile_devices.revoke_hash=excluded.revoke_hash;
  if not found then raise exception using errcode='42501',message='This device registration is unavailable.'; end if;
end;
$$;

create function public.cw_mobile_push_revoke(p_id uuid,p_revoke_hash text)
returns void language sql set search_path = '' as $$
  delete from cropwatch_private.mobile_devices where id=p_id and revoke_hash=p_revoke_hash;
$$;

create function cropwatch_private.mobile_device_can_receive(p_actor uuid,p_session uuid,p_notification uuid)
returns boolean language sql stable set search_path = '' as $$
  select cropwatch_private.mobile_session_valid(p_actor,p_session) and exists(
    select 1 from public.notifications n
    left join public.account_preferences prefs on prefs.profile_id=n.recipient_id
    left join public.case_actions a on a.id=n.case_action_id
    join public.profiles p on p.id=n.recipient_id
    where n.id=p_notification and n.recipient_id=p_actor and n.read_at is null
      and coalesce(prefs.case_updates,true) and cropwatch_private.user_reads_case(p_actor,n.incident_id)
      and (n.case_action_id is null or a.visibility='farmer' or p.role in('administrator','technician')));
$$;

create function cropwatch_private.enqueue_mobile_notification()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.incident_id is not null and new.event_type in(
    'report_submitted','case_assigned','case_reassigned','information_requested',
    'farmer_reply','case_status','case_action','farmer_update','staff_message','work_request','work_completed') then
    insert into cropwatch_private.mobile_deliveries(notification_id,device_id)
      select new.id,d.id from cropwatch_private.mobile_devices d
      where d.profile_id=new.recipient_id and cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger cropwatch_mobile_notification after insert on public.notifications
  for each row execute function cropwatch_private.enqueue_mobile_notification();

create function public.cw_mobile_push_claim(p_limit integer)
returns table(notification_id uuid,device_id uuid,lease uuid,push_token text,ticket text,attempts integer)
language plpgsql set search_path = '' as $$
begin
  delete from cropwatch_private.mobile_deliveries where created_at<now()-interval '2 days';
  delete from cropwatch_private.mobile_devices d where not cropwatch_private.mobile_session_valid(d.profile_id,d.session_id);
  update cropwatch_private.mobile_deliveries j set finished_at=now(),lease=null
    where j.finished_at is null and j.available_at<=now() and (j.attempts>=8 or exists(
      select 1 from cropwatch_private.mobile_devices d where d.id=j.device_id
      and not cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,j.notification_id)
    ));
  return query
    with due as (
      select j.notification_id,j.device_id from cropwatch_private.mobile_deliveries j
      where j.finished_at is null and j.available_at<=now()
      order by j.available_at,j.notification_id,j.device_id
      limit least(greatest(coalesce(p_limit,1),1),100) for update skip locked
    ), claimed as (
      update cropwatch_private.mobile_deliveries j set lease=gen_random_uuid(),
        available_at=now()+interval '2 minutes',attempts=j.attempts+1
      from due where (j.notification_id,j.device_id)=(due.notification_id,due.device_id)
      returning j.notification_id,j.device_id,j.lease,j.ticket,j.attempts
    )
    select c.notification_id,c.device_id,c.lease,d.push_token,c.ticket,c.attempts
    from claimed c join cropwatch_private.mobile_devices d on d.id=c.device_id
    where cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,c.notification_id);
end;
$$;

create function public.cw_mobile_push_finish(p_notification uuid,p_device uuid,p_lease uuid,p_result text,p_ticket text,p_delay integer)
returns void language plpgsql set search_path = '' as $$
declare stored_ticket text;
begin
  if p_result not in ('ticket','retry','finished','unregistered') then
    raise exception using errcode='22023',message='Invalid push delivery result.';
  end if;
  select j.ticket into stored_ticket from cropwatch_private.mobile_deliveries j
    where (j.notification_id,j.device_id,j.lease)=(p_notification,p_device,p_lease) and j.finished_at is null for update;
  if not found then return; end if;
  if p_result='unregistered' then
    delete from cropwatch_private.mobile_devices where id=p_device;
    return;
  end if;
  update cropwatch_private.mobile_deliveries set lease=null,
    ticket=case when p_result='ticket' then p_ticket else stored_ticket end,
    available_at=now()+make_interval(secs=>least(greatest(coalesce(p_delay,60),30),7200)),
    finished_at=case when p_result='finished' then now() end
  where notification_id=p_notification and device_id=p_device;
end;
$$;

revoke all on function cropwatch_private.remove_submitted_mobile_draft(),
  cropwatch_private.mobile_session_valid(uuid,uuid),
  cropwatch_private.mobile_device_can_receive(uuid,uuid,uuid),cropwatch_private.enqueue_mobile_notification(),
  public.cw_mobile_drafts(uuid),public.cw_mobile_write_draft(uuid,uuid,integer,jsonb),
  public.cw_mobile_submit_report(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,uuid[],integer),
  public.cw_mobile_push_register(uuid,uuid,uuid,text,text),public.cw_mobile_push_revoke(uuid,text),
  public.cw_mobile_push_claim(integer),public.cw_mobile_push_finish(uuid,uuid,uuid,text,text,integer)
  from public,anon,authenticated;
grant execute on function cropwatch_private.remove_submitted_mobile_draft(),
  cropwatch_private.mobile_session_valid(uuid,uuid),
  cropwatch_private.mobile_device_can_receive(uuid,uuid,uuid),cropwatch_private.enqueue_mobile_notification(),
  public.cw_mobile_drafts(uuid),public.cw_mobile_write_draft(uuid,uuid,integer,jsonb),
  public.cw_mobile_submit_report(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,uuid[],integer),
  public.cw_mobile_push_register(uuid,uuid,uuid,text,text),public.cw_mobile_push_revoke(uuid,text),
  public.cw_mobile_push_claim(integer),public.cw_mobile_push_finish(uuid,uuid,uuid,text,text,integer)
  to service_role;

commit;
