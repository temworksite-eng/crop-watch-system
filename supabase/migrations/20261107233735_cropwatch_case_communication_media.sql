begin;

-- Existing accounts keep their data. Missing phone numbers are completed in-app.
create function cropwatch_private.normalized_phone(value text)
returns text language plpgsql immutable set search_path = '' as $$
declare phone text;
begin
  if value is null or char_length(value) > 40 or value !~ '^[+0-9 ()-]+$' then return null; end if;
  phone := regexp_replace(value, '[ ()-]', '', 'g');
  if phone ~ '^09[0-9]{9}$' then phone := '+63' || substring(phone from 2);
  elsif phone ~ '^639[0-9]{9}$' then phone := '+' || phone; end if;
  return case when phone ~ '^\+[1-9][0-9]{7,14}$' then phone end;
end;
$$;
create function cropwatch_private.require_contact(actor uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles p join public.account_preferences a on a.profile_id=p.id
    where p.id=actor and p.active and cropwatch_private.normalized_phone(a.phone) is not null) then
    raise exception using errcode='22023', message='Add your contact phone number in Account settings before continuing.';
  end if;
end;
$$;
create or replace function cropwatch_private.create_farmer_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare display_name text := btrim(coalesce(nullif(new.raw_user_meta_data->>'full_name',''), new.raw_user_meta_data->>'name',''));
begin
  if not coalesce(new.is_anonymous,false) then
    insert into public.profiles(id,full_name,role) values(new.id,
      case when char_length(display_name) between 2 and 80 then display_name else 'CropWatch participant' end,'farmer');
    insert into public.account_preferences(profile_id,phone) values(new.id,
      cropwatch_private.normalized_phone(new.raw_user_meta_data->>'contact_phone'));
  end if;
  return new;
end;
$$;
create or replace function public.cw_save_account(p_actor uuid,p_name text,p_phone text,p_language text,p_case_updates boolean)
returns void language plpgsql set search_path = '' as $$
declare phone text := cropwatch_private.normalized_phone(p_phone);
begin
  if phone is null or char_length(btrim(p_name)) not between 2 and 80 or p_language not in ('en','fil','ceb') or p_case_updates is null then
    raise exception using errcode='22023', message='Enter your name, a valid contact phone number, and language.';
  end if;
  update public.profiles set full_name=btrim(p_name) where id=p_actor and active;
  if not found then raise exception using errcode='42501',message='This account cannot be edited.'; end if;
  insert into public.account_preferences(profile_id,phone,language,case_updates) values(p_actor,phone,p_language,p_case_updates)
    on conflict(profile_id) do update set phone=excluded.phone,language=excluded.language,case_updates=excluded.case_updates;
end;
$$;
create function public.cw_set_language(p_actor uuid,p_language text)
returns void language plpgsql set search_path = '' as $$
begin
  if p_language not in ('en','fil','ceb') or not exists(select 1 from public.profiles where id=p_actor and active) then
    raise exception using errcode='22023',message='Choose an available language.';
  end if;
  insert into public.account_preferences(profile_id,language) values(p_actor,p_language)
    on conflict(profile_id) do update set language=excluded.language;
end;
$$;
create function public.cw_manage_contact(p_actor uuid,p_target uuid,p_role text,p_active boolean,p_reason text,p_phone text)
returns void language plpgsql set search_path = '' as $$
declare previous public.profiles%rowtype; phone text:=cropwatch_private.normalized_phone(p_phone);
begin
  perform cropwatch_private.require_contact(p_actor);
  if phone is null then raise exception using errcode='22023',message='Enter a valid contact phone number.'; end if;
  perform 1 from public.profiles p where p.id in(p_actor,p_target) order by p.id for update;
  select * into previous from public.profiles where id=p_target;
  if not found or p_actor=p_target or previous.role='administrator' or not exists(select 1 from public.profiles where id=p_actor and active and role='administrator') then
    raise exception using errcode='42501',message='This account cannot be managed here.';
  end if;
  if p_role not in('farmer','technician') or p_active is null or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception using errcode='22023',message='Choose an allowed role, access state and reason.';
  end if;
  if previous.role<>p_role or previous.active<>p_active then
    perform public.cw_manage_account(p_actor,p_target,p_role,p_active,p_reason);
  end if;
  insert into public.account_preferences(profile_id,phone) values(p_target,phone)
    on conflict(profile_id) do update set phone=excluded.phone;
  insert into public.audit_events(actor_id,subject_id,action,details) values(p_actor,p_target,'contact_updated',jsonb_build_object('reason',btrim(p_reason)));
end;
$$;
create function cropwatch_private.case_contacts(case_id uuid)
returns table(id uuid,full_name text,role text,phone text) language sql stable security definer set search_path = '' as $$
  select p.id,p.full_name,p.role,a.phone from public.profiles p join public.account_preferences a on a.profile_id=p.id
  join public.incidents i on i.id=case_id left join public.assignments x on x.incident_id=i.id
  where cropwatch_private.active_user_id() is not null and cropwatch_private.can_read_case(case_id) and p.active
  and (p.id=x.technician_id or
    ((select cropwatch_private.current_role()) in('administrator','technician') and p.id in(i.farmer_id,x.assigned_by)));
$$;
create function public.cw_case_contacts(p_incident uuid)
returns table(id uuid,full_name text,role text,phone text) language sql stable security invoker set search_path = '' as $$
  select * from cropwatch_private.case_contacts(p_incident);
$$;

create table public.case_actions(
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  actor_role text not null check(actor_role in('farmer','technician','administrator')),
  action_key uuid not null,
  payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
  action_type text not null check(action_type in('review','assign','transfer','reject','request_info','clarify','review_note','close','investigate','assessment','release_update','resolve','verify','staff_message','work_request','work_complete')),
  visibility text not null check(visibility in('staff','farmer')),
  message text check(char_length(message) between 1 and 2000),
  recommendations text check(char_length(recommendations) between 1 and 2000),
  related_action_id uuid references public.case_actions(id),
  target_id uuid references public.profiles(id),
  status_before text not null,
  status_after text not null,
  created_at timestamptz not null default now(),
  unique(actor_id,action_key)
);
create index case_actions_timeline_idx on public.case_actions(incident_id,created_at,id);
create index case_actions_related_idx on public.case_actions(related_action_id) where related_action_id is not null;
create unique index case_actions_completed_once_idx on public.case_actions(related_action_id) where action_type='work_complete';
-- Associate legacy records with the new action without duplicating the timeline.
alter table public.status_history add column case_action_id uuid references public.case_actions(id) deferrable initially deferred;
alter table public.findings add column case_action_id uuid references public.case_actions(id) deferrable initially deferred;
alter table public.case_notes add column case_action_id uuid references public.case_actions(id) deferrable initially deferred;
create function cropwatch_private.link_action_event() returns trigger language plpgsql set search_path = '' as $$
begin
  new.case_action_id:=nullif(current_setting('cropwatch.action_event',true),'')::uuid;
  return new;
end; $$;
revoke all on function cropwatch_private.link_action_event() from public,anon,authenticated;
grant execute on function cropwatch_private.link_action_event() to service_role;
create trigger cropwatch_history_action before insert on public.status_history for each row execute function cropwatch_private.link_action_event();
create trigger cropwatch_finding_action before insert on public.findings for each row execute function cropwatch_private.link_action_event();
create trigger cropwatch_note_action before insert on public.case_notes for each row execute function cropwatch_private.link_action_event();
create table cropwatch_private.staged_media(
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  scope_key uuid not null,
  incident_id uuid references public.incidents(id) on delete cascade,
  object_path text not null unique,
  digest text not null check(digest ~ '^[a-f0-9]{64}$'),
  original_name text not null check(char_length(original_name) between 1 and 120),
  content_type text not null check(content_type in('image/webp','video/mp4','video/webm')),
  size_bytes integer not null check(size_bytes between 1 and 20971520),
  duration_seconds double precision,
  created_at timestamptz not null default now(),
  committed_at timestamptz,
  unique(owner_id,scope_key,digest),
  check((content_type='image/webp' and size_bytes<=5242880 and duration_seconds is null) or
    (content_type in('video/mp4','video/webm') and duration_seconds>0 and duration_seconds<=180))
);
create index staged_media_expiry_idx on cropwatch_private.staged_media(created_at) where committed_at is null;
create table public.case_attachments(
  id uuid primary key references cropwatch_private.staged_media(id),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  action_id uuid references public.case_actions(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  object_path text not null unique,
  original_name text not null,
  content_type text not null,
  size_bytes integer not null,
  duration_seconds double precision,
  created_at timestamptz not null default now()
);
create index case_attachments_case_idx on public.case_attachments(incident_id,action_id);
create index case_attachments_action_idx on public.case_attachments(action_id) where action_id is not null;
alter table public.case_actions enable row level security;
alter table public.case_attachments enable row level security;
alter table cropwatch_private.staged_media enable row level security;
revoke all on public.case_actions,public.case_attachments,cropwatch_private.staged_media from public,anon,authenticated;
grant select on public.case_actions,public.case_attachments to authenticated;
grant all on public.case_actions,public.case_attachments,cropwatch_private.staged_media to service_role;
create policy cropwatch_actions_read on public.case_actions for select to authenticated using(
  cropwatch_private.can_read_case(incident_id) and
  (visibility='farmer' or (select cropwatch_private.current_role()) in('administrator','technician'))
);
create policy cropwatch_attachments_read on public.case_attachments for select to authenticated using(
  cropwatch_private.can_read_case(incident_id) and (action_id is null or exists(select 1 from public.case_actions a where a.id=action_id))
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cropwatch-case-media','cropwatch-case-media',false,20971520,array['image/webp','video/mp4','video/webm'])
on conflict (id) do nothing;
-- Restrictive policies also defend against unrelated permissive Storage policies.
create policy cropwatch_media_anon_denied on storage.objects as restrictive for all to anon
  using(bucket_id<>'cropwatch-case-media') with check(bucket_id<>'cropwatch-case-media');
create policy cropwatch_media_read_guard on storage.objects as restrictive for select to authenticated using(
  bucket_id<>'cropwatch-case-media' or exists(select 1 from public.case_attachments a where a.object_path=name)
);
create policy cropwatch_media_read on storage.objects for select to authenticated using(
  bucket_id='cropwatch-case-media' and exists(select 1 from public.case_attachments a where a.object_path=name)
);
create policy cropwatch_media_insert_denied on storage.objects as restrictive for insert to authenticated with check(bucket_id<>'cropwatch-case-media');
create policy cropwatch_media_update_denied on storage.objects as restrictive for update to authenticated
  using(bucket_id<>'cropwatch-case-media') with check(bucket_id<>'cropwatch-case-media');
create policy cropwatch_media_delete_denied on storage.objects as restrictive for delete to authenticated using(bucket_id<>'cropwatch-case-media');

create function public.cw_stage_media(p_actor uuid,p_scope uuid,p_incident uuid,p_digest text,p_name text,p_type text,p_size integer,p_duration double precision)
returns setof cropwatch_private.staged_media language plpgsql set search_path = '' as $$
declare existing cropwatch_private.staged_media%rowtype; actor_role text; path text; n integer; bytes bigint;
begin
  perform cropwatch_private.require_contact(p_actor);
  select role into actor_role from public.profiles where id=p_actor and active;
  if p_scope is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_name is null or char_length(p_name) not between 1 and 120
    or p_type not in('image/webp','video/mp4','video/webm') or p_size is null or p_size not between 1 and 20971520
    or (p_type='image/webp' and (p_size>5242880 or p_duration is not null))
    or (p_type<>'image/webp' and (p_duration is null or p_duration<=0 or p_duration>180)) then
    raise exception using errcode='22023',message='Choose a supported image or video within the upload limits.';
  end if;
  if p_incident is null then
    if actor_role<>'farmer' then raise exception using errcode='42501',message='Only Farmers can prepare report attachments.'; end if;
    if exists(select 1 from public.incidents where farmer_id=p_actor and submission_key=p_scope) then
      raise exception using errcode='CW409',message='This report is already saved. Open My Reports.';
    end if;
  elsif not exists(select 1 from public.incidents i where i.id=p_incident and
    (actor_role='administrator' or (actor_role='technician' and exists(select 1 from public.assignments a where a.incident_id=i.id and a.technician_id=p_actor))
      or (actor_role='farmer' and i.farmer_id=p_actor and i.status='Needs More Information'))) then
    raise exception using errcode='42501',message='You cannot attach files to this case.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_scope::text,0));
  select * into existing from cropwatch_private.staged_media where owner_id=p_actor and scope_key=p_scope and digest=p_digest;
  if found then
    if existing.incident_id is distinct from p_incident or existing.content_type<>p_type or existing.size_bytes<>p_size or existing.committed_at is not null or existing.created_at<=now()-interval '14 days' then
      raise exception using errcode='CW409',message='This attachment belongs to a saved action or a different case.';
    end if;
    return next existing; return;
  end if;
  select count(*),coalesce(sum(size_bytes),0) into n,bytes from cropwatch_private.staged_media where owner_id=p_actor and scope_key=p_scope;
  if n>=6 or bytes+p_size>41943040 then raise exception using errcode='22023',message='Attach up to 6 files with a combined size of 40 MB.'; end if;
  path:=p_actor::text||'/'||p_scope::text||'/'||p_digest||case p_type when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' else '.webm' end;
  insert into cropwatch_private.staged_media(owner_id,scope_key,incident_id,object_path,digest,original_name,content_type,size_bytes,duration_seconds)
    values(p_actor,p_scope,p_incident,path,p_digest,p_name,p_type,p_size,p_duration) returning * into existing;
  return next existing;
end;
$$;
create function public.cw_staged_media(p_actor uuid,p_scope uuid)
returns setof cropwatch_private.staged_media language sql stable set search_path = '' as $$
  select m.* from cropwatch_private.staged_media m join public.profiles p on p.id=m.owner_id and p.active
  where m.owner_id=p_actor and m.scope_key=p_scope and m.committed_at is null and m.created_at>now()-interval '14 days' order by m.created_at,m.id;
$$;
create function public.cw_remove_staged_media(p_actor uuid,p_id uuid)
returns text language plpgsql set search_path = '' as $$
declare path text;
begin
  -- Expire before deleting the object, so a concurrent commit cannot attach it.
  -- Keep this row until Storage confirms removal; failed cleanup remains retryable.
  update cropwatch_private.staged_media set created_at=now()-interval '15 days'
    where id=p_id and owner_id=p_actor and committed_at is null returning object_path into path;
  if path is null then raise exception using errcode='42501',message='This unsent attachment is unavailable.'; end if;
  return path;
end;
$$;
create function public.cw_expired_media(p_limit integer default 100)
returns table(id uuid,object_path text) language sql stable set search_path = '' as $$
  select m.id,m.object_path from cropwatch_private.staged_media m
  where m.committed_at is null and m.created_at<=now()-interval '14 days'
    and not exists(select 1 from public.case_attachments a where a.id=m.id)
  order by m.created_at limit greatest(1,least(coalesce(p_limit,100),500));
$$;
create function public.cw_finish_media_cleanup(p_ids uuid[])
returns integer language plpgsql set search_path = '' as $$
declare removed integer;
begin
  if cardinality(p_ids)>500 then raise exception using errcode='22023',message='Clean up at most 500 unsent files at a time.'; end if;
  delete from cropwatch_private.staged_media m where m.id=any(p_ids) and m.committed_at is null
    and m.created_at<=now()-interval '14 days' and not exists(select 1 from public.case_attachments a where a.id=m.id);
  get diagnostics removed=row_count; return removed;
end;
$$;
create function cropwatch_private.attach_media(p_actor uuid,p_scope uuid,p_incident uuid,p_action uuid,p_ids uuid[])
returns void language plpgsql set search_path = '' as $$
declare media cropwatch_private.staged_media%rowtype; media_id uuid; total integer:=0;
begin
  if p_ids is null or cardinality(p_ids)>6 or cardinality(p_ids)<>(select count(distinct x) from unnest(p_ids) x) then
    raise exception using errcode='22023',message='Choose up to 6 different attachments.';
  end if;
  foreach media_id in array p_ids loop
    select * into media from cropwatch_private.staged_media where id=media_id for update;
    if not found or media.owner_id<>p_actor or media.scope_key<>p_scope or media.committed_at is not null
      or media.created_at<now()-interval '14 days' or media.incident_id is distinct from (case when p_action is null then null else p_incident end)
      or not exists(select 1 from storage.objects where bucket_id='cropwatch-case-media' and name=media.object_path) then
      raise exception using errcode='CW409',message='An attachment has not finished uploading. Keep this form and retry.';
    end if;
    total:=total+media.size_bytes;
    insert into public.case_attachments(id,incident_id,action_id,uploaded_by,object_path,original_name,content_type,size_bytes,duration_seconds)
      values(media.id,p_incident,p_action,p_actor,media.object_path,media.original_name,media.content_type,media.size_bytes,media.duration_seconds);
    update cropwatch_private.staged_media set committed_at=now() where id=media.id;
  end loop;
  if total>41943040 then raise exception using errcode='22023',message='Keep the combined attachment size below 40 MB.'; end if;
end;
$$;
create function public.cw_submit_report_media(p_farmer uuid,p_key uuid,p_hash text,p_barangay smallint,p_crop text,p_observed_on date,
  p_suspected_type text,p_description text,p_details jsonb,p_photos jsonb,p_media uuid[])
returns table(id uuid,reference_number text,created_at timestamptz,replayed boolean) language plpgsql set search_path = '' as $$
declare saved record;
begin
  perform cropwatch_private.require_contact(p_farmer);
  if cardinality(p_media)+jsonb_array_length(p_photos)>6 then raise exception using errcode='22023',message='Attach up to 6 files.'; end if;
  select * into strict saved from public.cw_submit_report(p_farmer,p_key,p_hash,p_barangay,p_crop,p_observed_on,p_suspected_type,p_description,p_details,p_photos);
  if not saved.replayed then perform cropwatch_private.attach_media(p_farmer,p_key,saved.id,null,p_media); end if;
  return query select saved.id,saved.reference_number,saved.created_at,saved.replayed;
end;
$$;

alter table public.notifications add column if not exists event_key text, add column event_type text,
  add column case_action_id uuid references public.case_actions(id) on delete cascade;
create unique index notifications_event_once_idx on public.notifications(recipient_id,event_key) where event_key is not null;
alter policy cropwatch_notifications_read_update on public.notifications with check(
  recipient_id=(select cropwatch_private.active_user_id()) and (incident_id is null or cropwatch_private.can_read_case(incident_id))
);
alter policy cropwatch_notifications_self on public.notifications using(
  recipient_id=(select cropwatch_private.active_user_id()) and (incident_id is null or cropwatch_private.can_read_case(incident_id))
  and (case_action_id is null or exists(select 1 from public.case_actions a where a.id=case_action_id))
);
alter policy cropwatch_notifications_read_update on public.notifications using(
  recipient_id=(select cropwatch_private.active_user_id()) and (incident_id is null or cropwatch_private.can_read_case(incident_id))
  and (case_action_id is null or exists(select 1 from public.case_actions a where a.id=case_action_id))
) with check(
  recipient_id=(select cropwatch_private.active_user_id()) and (incident_id is null or cropwatch_private.can_read_case(incident_id))
  and (case_action_id is null or exists(select 1 from public.case_actions a where a.id=case_action_id))
);
create function cropwatch_private.user_reads_case(p_user uuid,p_incident uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.profiles p join public.incidents i on i.id=p_incident where p.id=p_user and p.active and
    (p.role='administrator' or (p.role='farmer' and i.farmer_id=p.id) or (p.role='technician' and exists(select 1 from public.assignments a where a.incident_id=i.id and a.technician_id=p.id))));
$$;
create function cropwatch_private.event_notice(p_recipient uuid,p_incident uuid,p_key text,p_type text,p_title text,p_message text,p_action uuid default null)
returns void language sql set search_path = '' as $$
  insert into public.notifications(recipient_id,incident_id,event_key,event_type,title,message,case_action_id)
  select p_recipient,p_incident,p_key,p_type,p_title,p_message,p_action
  where exists(select 1 from public.profiles p where p.id=p_recipient and p.active)
    and (p_incident is null or cropwatch_private.user_reads_case(p_recipient,p_incident))
  on conflict(recipient_id,event_key) where event_key is not null do nothing;
$$;
create or replace function cropwatch_private.notify(p_recipient uuid,p_incident uuid,p_title text,p_message text)
returns void language plpgsql set search_path = '' as $$
begin
  if nullif(current_setting('cropwatch.action_event',true),'') is not null then return; end if;
  perform cropwatch_private.event_notice(p_recipient,p_incident,'legacy:'||gen_random_uuid()::text,'legacy',p_title,p_message);
end;
$$;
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
create or replace function cropwatch_private.notify_released_finding()
returns trigger language plpgsql set search_path = '' as $$
declare incident public.incidents%rowtype; recipient uuid;
begin
  if nullif(current_setting('cropwatch.action_event',true),'') is not null then return new; end if;
  select * into strict incident from public.incidents where id=new.incident_id;
  for recipient in select id from public.profiles where active and role='administrator' and id<>new.technician_id
    union select incident.farmer_id where new.kind in('update','outcome')
  loop perform cropwatch_private.event_notice(recipient,incident.id,'finding:'||new.id::text,
    case when new.kind='assessment' then 'assessment' else 'farmer_update' end,
    case when new.kind='assessment' then 'Technician assessment saved' else 'New case update' end,incident.reference_number||' has new case information.'); end loop;
  return new;
end;
$$;
create function public.cw_case_action(p_actor uuid,p_incident uuid,p_key uuid,p_hash text,p_action text,p_technician uuid,
  p_message text,p_recommendations text,p_related uuid,p_media uuid[])
returns table(action_id uuid,status text,replayed boolean) language plpgsql set search_path = '' as $$
declare actor_role text; prior public.incidents%rowtype; saved public.case_actions%rowtype; parent public.case_actions%rowtype;
  assigned uuid; result_status text; vis text; recipient uuid; kind text; title text; event_id uuid:=gen_random_uuid(); old_flag text;
begin
  perform cropwatch_private.require_contact(p_actor);
  if p_key is null or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise exception using errcode='22023',message='The action retry key is invalid.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_key::text,0));
  select * into saved from public.case_actions a where a.actor_id=p_actor and a.action_key=p_key;
  if found then
    if saved.incident_id<>p_incident or saved.payload_hash<>p_hash then raise exception using errcode='CW409',message='This action was already recorded with different details.'; end if;
    return query select saved.id,saved.status_after,true; return;
  end if;
  select role into actor_role from public.profiles where id=p_actor and active;
  select * into prior from public.incidents where id=p_incident for update;
  select technician_id into assigned from public.assignments where incident_id=p_incident;
  if prior.id is null or not cropwatch_private.user_reads_case(p_actor,p_incident) then raise exception using errcode='42501',message='You cannot take this action on this report.'; end if;
  if p_related is not null then
    select * into parent from public.case_actions where id=p_related and incident_id=p_incident and visibility='staff';
    if not found or actor_role='farmer' then raise exception using errcode='42501',message='This staff message is unavailable.'; end if;
  end if;
  old_flag:=current_setting('cropwatch.action_event',true);
  perform set_config('cropwatch.action_event',event_id::text,true);
  if p_action in('staff_message','work_request','work_complete') then
    if actor_role not in('administrator','technician') or p_message is null or char_length(btrim(p_message)) not between 3 and 2000 then
      raise exception using errcode='42501',message='Authorized staff must enter a message for this case.';
    end if;
    if p_action='work_request' and (actor_role<>'administrator' or assigned is null) then raise exception using errcode='42501',message='Assign a technician before requesting work.'; end if;
    if p_action='work_complete' and (actor_role<>'technician' or parent.action_type is distinct from 'work_request' or parent.target_id is distinct from p_actor) then
      raise exception using errcode='42501',message='Only the requested, assigned technician can complete this work request.';
    end if;
    if p_action='work_complete' and exists(select 1 from public.case_actions where action_type='work_complete' and related_action_id=p_related) then
      raise exception using errcode='CW409',message='This work request is already complete.';
    end if;
    result_status:=prior.status;
  else
    result_status:=public.cw_staff_action(p_actor,p_incident,p_action,p_technician,p_message,p_recommendations);
  end if;
  vis:=case when p_action in('assessment','review_note','transfer','staff_message','work_request','work_complete') then 'staff' else 'farmer' end;
  insert into public.case_actions(id,incident_id,actor_id,actor_role,action_key,payload_hash,action_type,visibility,message,recommendations,related_action_id,target_id,status_before,status_after)
    values(event_id,p_incident,p_actor,actor_role,p_key,p_hash,p_action,vis,nullif(btrim(p_message),''),
      case when p_action='assessment' then nullif(btrim(p_recommendations),'') end,p_related,
      case when p_action in('assign','transfer') then p_technician when actor_role='administrator' then assigned end,prior.status,result_status);
  perform cropwatch_private.attach_media(p_actor,p_key,p_incident,event_id,p_media);
  update public.incidents set updated_at=now() where id=p_incident;
  perform set_config('cropwatch.action_event',coalesce(old_flag,''),true);
  kind:=case p_action when 'clarify' then 'farmer_reply' when 'assessment' then 'assessment' when 'release_update' then 'farmer_update'
    when 'request_info' then 'information_requested' when 'transfer' then 'case_reassigned' when 'assign' then 'case_assigned'
    when 'staff_message' then 'staff_message' when 'work_request' then 'work_request' when 'work_complete' then 'work_completed' else 'case_action' end;
  title:=case kind when 'farmer_reply' then 'Farmer replied' when 'assessment' then 'Technician assessment saved' when 'farmer_update' then 'New case update'
    when 'information_requested' then 'More information requested' when 'case_assigned' then 'Case assigned' when 'case_reassigned' then 'Case reassigned'
    when 'staff_message' then 'New staff message' when 'work_request' then 'Work requested' when 'work_completed' then 'Requested work completed' else 'Case action recorded' end;
  select technician_id into assigned from public.assignments where incident_id=p_incident;
  for recipient in select id from public.profiles where role='administrator' and active and id<>p_actor
    union select assigned where assigned is not null and assigned<>p_actor
    union select prior.farmer_id where vis='farmer' and prior.farmer_id<>p_actor
  loop perform cropwatch_private.event_notice(recipient,p_incident,'action:'||event_id::text,kind,title,prior.reference_number||' · '||title,event_id); end loop;
  return query select event_id,result_status,false;
end;
$$;

-- Private helpers have deliberate, narrow grants. Mutations require the server key.
do $$ declare proc record; begin
  for proc in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where (n.nspname='cropwatch_private' and p.proname in('normalized_phone','require_contact','case_contacts','attach_media','user_reads_case','event_notice'))
       or (n.nspname='public' and p.proname in('cw_set_language','cw_manage_contact','cw_case_contacts','cw_stage_media','cw_staged_media','cw_remove_staged_media','cw_expired_media','cw_finish_media_cleanup','cw_submit_report_media','cw_case_action'))
  loop
    execute format('revoke all on function %I.%I(%s) from public,anon,authenticated',proc.nspname,proc.proname,proc.args);
    execute format('grant execute on function %I.%I(%s) to service_role',proc.nspname,proc.proname,proc.args);
  end loop;
end $$;
grant execute on function cropwatch_private.case_contacts(uuid),public.cw_case_contacts(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
