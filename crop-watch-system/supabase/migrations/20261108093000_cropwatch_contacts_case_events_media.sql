-- Apply after the four 2026-11-06 migrations. Run in a backed-up, non-production
-- Supabase project first. All user-visible case media remains private.
begin;

-- Contact details remain on the restricted preferences table, NOT in public profiles.
-- The existing farmer-only auth trigger is extended to copy the registration
-- contact from metadata as ordinary (non-authoritative) profile data.
create or replace function cropwatch_private.create_farmer_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  display_name text := btrim(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.raw_user_meta_data ->> 'name', ''));
  contact text := btrim(coalesce(new.raw_user_meta_data ->> 'phone', ''));
begin
  if not coalesce(new.is_anonymous, false) then
    insert into public.profiles (id, full_name, role)
      values (new.id, case when char_length(display_name) between 2 and 80 then display_name else 'CropWatch participant' end, 'farmer')
      on conflict (id) do nothing;
    if contact ~ '^\+639[0-9]{9}$' then
      insert into public.account_preferences (profile_id, phone)
        values (new.id, contact)
        on conflict (profile_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

-- No fabricated numbers for legacy, OAuth or staff profiles. They must add a real
-- number themselves; see migration release notes for legacy-account remediation.
create or replace function public.cw_save_account(p_actor uuid, p_name text, p_phone text, p_language text, p_case_updates boolean)
returns void language plpgsql set search_path = '' as $$
begin
  if p_phone is null or p_phone !~ '^\+639[0-9]{9}$' then
    raise exception using errcode='22023', message='Enter a valid Philippine mobile number (+63 and ten digits).';
  end if;
  update public.profiles set full_name = p_name where id = p_actor and active;
  if not found then raise exception using errcode='42501', message='This account cannot be edited.'; end if;
  insert into public.account_preferences (profile_id, phone, language, case_updates)
    values (p_actor, p_phone, p_language, p_case_updates)
    on conflict (profile_id) do update set phone=excluded.phone, language=excluded.language, case_updates=excluded.case_updates;
end;
$$;

create table public.case_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  action_key uuid not null,
  action text not null check (action in ('review','assign','transfer','reject','investigate','assessment',
    'release_update','resolve','request_info','clarify','review_note','verify','close','staff_message')),
  message text check (char_length(message) <= 2000),
  recommendations text check (char_length(recommendations) <= 2000),
  visibility text not null check (visibility in ('all','staff')),
  status_after text not null,
  created_at timestamptz not null default now(),
  unique (incident_id, action_key)
);
create index case_events_timeline_idx on public.case_events (incident_id, created_at desc, id);

create table public.case_media (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  event_id uuid references public.case_events(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  object_path text not null unique,
  content_type text not null check (content_type in ('image/webp','video/mp4','video/webm')),
  size_bytes integer not null check (size_bytes between 1 and 20971520),
  created_at timestamptz not null default now(),
  -- A media record always belongs to the report (no event) or a specific case action.
  unique (id, incident_id)
);
create index case_media_incident_idx on public.case_media (incident_id, created_at, id);
create index case_media_event_idx on public.case_media (event_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('cropwatch-case-media', 'cropwatch-case-media', false, 20971520,
    array['image/webp','video/mp4','video/webm'])
  on conflict (id) do update set public=false, file_size_limit=20971520,
    allowed_mime_types=array['image/webp','video/mp4','video/webm'];
-- Uploaded ONLY through the authenticated Express server's service-role client;
-- a browser token cannot obtain objects directly, even if another permissive
-- storage policy exists.
create policy cropwatch_deny_direct_case_media on storage.objects as restrictive
  for all to anon, authenticated using (bucket_id <> 'cropwatch-case-media')
  with check (bucket_id <> 'cropwatch-case-media');

revoke all on public.case_events, public.case_media from public, anon, authenticated;
grant select on public.case_events to authenticated;
grant select (id, incident_id, event_id, uploaded_by, content_type, size_bytes, created_at) on public.case_media to authenticated;
grant select, insert, update, delete on public.case_events, public.case_media to service_role;
alter table public.case_events enable row level security;
alter table public.case_media enable row level security;
create policy cropwatch_case_event_read on public.case_events for select to authenticated using (
  cropwatch_private.can_read_case(incident_id) and
  (visibility = 'all' or (select cropwatch_private.current_role()) in ('administrator','technician'))
);
create policy cropwatch_case_media_read on public.case_media for select to authenticated using (
  cropwatch_private.can_read_case(incident_id) and
  (event_id is null or exists (
    select 1 from public.case_events e where e.id=event_id and e.incident_id=case_media.incident_id
  ))
);

-- Old notices stay intact. Each NEW event has a stable notification key to avoid
-- delivery duplicates even if an app request is retried after a lost response.
alter table public.notifications add column if not exists event_key text;
create unique index notifications_recipient_event_key_idx on public.notifications (recipient_id, event_key)
  where event_key is not null;

create function cropwatch_private.notify_once(p_recipient uuid, p_incident uuid, p_title text, p_message text, p_key text)
returns void language sql set search_path = '' as $$
  insert into public.notifications (recipient_id, incident_id, title, message, event_key)
  select p_recipient, p_incident, p_title, p_message, p_key
  where p_recipient is not null and (p_incident is null or
    coalesce((select ap.case_updates from public.account_preferences ap where ap.profile_id=p_recipient),true))
  on conflict (recipient_id, event_key) where event_key is not null do nothing;
$$;
revoke all on function cropwatch_private.notify_once(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function cropwatch_private.notify_once(uuid,uuid,text,text,text) to service_role;

create or replace function cropwatch_private.notify_case_status()
returns trigger language plpgsql set search_path = '' as $$
declare
  record public.incidents%rowtype;
  assignee uuid;
  admin_record record;
  summary text;
begin
  select i.* into strict record from public.incidents i where i.id=new.incident_id;
  select a.technician_id into assignee from public.assignments a where a.incident_id=new.incident_id;
  summary := record.reference_number || ' · ' || new.to_status;
  -- A confirmation goes to the farmer except when they themselves just replied.
  if new.changed_by <> record.farmer_id then
    perform cropwatch_private.notify_once(record.farmer_id, record.id,
      case when new.to_status='Submitted' then 'Report received'
        when new.to_status='Needs More Information' then 'More information requested'
        else 'Your report has an update' end, summary, 'status-farmer-'||new.id);
  end if;
  if assignee is not null and assignee<>new.changed_by and new.actor_role is distinct from 'farmer' then
    perform cropwatch_private.notify_once(assignee,record.id,
      case when new.to_status='Assigned' then 'New case assignment' else 'Case decision updated' end,
      summary, 'status-tech-'||new.id);
  end if;
  -- Admins receive report submissions and staff status actions.
  if new.to_status='Submitted' or (new.actor_role is distinct from 'administrator' and new.actor_role is distinct from 'farmer') then
    for admin_record in select p.id from public.profiles p where p.role='administrator' and p.active and p.id<>new.changed_by loop
      perform cropwatch_private.notify_once(admin_record.id,record.id,
        case when new.to_status='Submitted' then 'New farmer report' else 'Technician case action' end,
        summary, 'status-admin-'||new.id);
    end loop;
  end if;
  return new;
end;
$$;

create function cropwatch_private.notify_case_event()
returns trigger language plpgsql set search_path = '' as $$
declare
  record public.incidents%rowtype;
  assignee uuid;
  admin_record record;
  label text;
begin
  select i.* into strict record from public.incidents i where i.id=new.incident_id;
  select a.technician_id into assignee from public.assignments a where a.incident_id=new.incident_id;
  label := record.reference_number || ' · ' || replace(new.action,'_',' ');
  if new.action='clarify' then
    for admin_record in select id from public.profiles where role='administrator' and active loop
      perform cropwatch_private.notify_once(admin_record.id,new.incident_id,'Farmer replied to information request',label,'event-'||new.id);
    end loop;
    if assignee is not null then
      perform cropwatch_private.notify_once(assignee,new.incident_id,'Farmer provided more information',label,'event-'||new.id);
    end if;
  elsif new.action = 'staff_message' then
    if (select role from public.profiles where id=new.actor_id) = 'administrator' then
      if assignee is not null and assignee<>new.actor_id then
        perform cropwatch_private.notify_once(assignee,new.incident_id,
          'Administrator sent a case message',label,'event-'||new.id);
      end if;
    else
      for admin_record in select id from public.profiles where role='administrator' and active and id<>new.actor_id loop
        perform cropwatch_private.notify_once(admin_record.id,new.incident_id,
          'Technician replied on a case',label,'event-'||new.id);
      end loop;
    end if;
  elsif new.action in ('assessment','release_update','review_note','transfer') then
    if new.action in ('assessment','release_update') then
      if new.action='release_update' then
        perform cropwatch_private.notify_once(record.farmer_id,new.incident_id,
          'Technician shared a case update',label,'event-'||new.id);
      end if;
      for admin_record in select id from public.profiles where role='administrator' and active and id<>new.actor_id loop
        perform cropwatch_private.notify_once(admin_record.id,new.incident_id,
          'Technician ' || replace(new.action,'_',' '),label,'event-'||new.id);
      end loop;
    elsif new.action='review_note' and assignee is not null and assignee<>new.actor_id then
      perform cropwatch_private.notify_once(assignee,new.incident_id,'Administrator message on your case',label,'event-'||new.id);
    elsif new.action='transfer' then
      for admin_record in select id from public.profiles where role='administrator' and active and id<>new.actor_id loop
        perform cropwatch_private.notify_once(admin_record.id,new.incident_id,'Case reassigned',label,'event-'||new.id);
      end loop;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function cropwatch_private.notify_case_event() from public,anon,authenticated;
grant execute on function cropwatch_private.notify_case_event() to service_role;
create trigger cropwatch_case_event_notifications after insert on public.case_events
  for each row execute function cropwatch_private.notify_case_event();

-- Verify that every media object actually exists in our private bucket before
-- committing the matching database row. The two wrappers are atomic in SQL.
create function cropwatch_private.add_case_media(p_incident uuid,p_actor uuid,p_event uuid,p_key uuid,p_media jsonb)
returns void language plpgsql set search_path='' as $$
declare
  item jsonb;
  path text;
  mime text;
  bytes integer;
  expected_prefix text;
begin
  if p_media is null then p_media := '[]'::jsonb; end if;
  if jsonb_typeof(p_media) is distinct from 'array' or jsonb_array_length(p_media)>5 then
    raise exception using errcode='22023',message='Attach up to five images or videos.';
  end if;
  expected_prefix:= p_actor::text||'/'||p_key::text||'/';
  for item in select value from jsonb_array_elements(p_media) loop
    path:=item->>'path'; mime:=item->>'type'; bytes:=(item->>'bytes')::integer;
    if path is null or left(path,length(expected_prefix))<>expected_prefix or
      path !~ '^[0-9a-f/-]+\.(webp|mp4|webm)$' or
      mime not in ('image/webp','video/mp4','video/webm') or
      bytes is null or bytes<1 or bytes>(case when mime='image/webp' then 5242880 else 20971520 end) or
      not exists (select 1 from storage.objects so where so.bucket_id='cropwatch-case-media' and so.name=path)
    then raise exception using errcode='22023',message='A case attachment could not be verified. Retain the files and retry.';
    end if;
    insert into public.case_media (incident_id,event_id,uploaded_by,object_path,content_type,size_bytes)
      values (p_incident,p_event,p_actor,path,mime,bytes);
  end loop;
end;
$$;
revoke all on function cropwatch_private.add_case_media(uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.add_case_media(uuid,uuid,uuid,uuid,jsonb) to service_role;

create function public.cw_submit_report_media(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,p_details jsonb,p_photos jsonb,p_media jsonb
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language plpgsql set search_path='' as $$
declare r record;
begin
  select * into strict r from public.cw_submit_report(p_farmer,p_key,p_hash,p_barangay,p_crop,
    p_observed_on,p_suspected_type,p_description,p_details,p_photos);
  if not r.replayed then
    perform cropwatch_private.add_case_media(r.id,p_farmer,null,p_key,p_media);
  end if;
  return query select r.id,r.reference_number,r.created_at,r.replayed;
end;
$$;

create function public.cw_record_case_action(
  p_actor uuid,p_incident uuid,p_action text,p_technician uuid,p_message text,p_recommendations text,
  p_key uuid,p_media jsonb
)
returns text language plpgsql set search_path='' as $$
declare saved public.case_events%rowtype; result text; visibility text; sender_role text;
begin
  if p_key is null then raise exception using errcode='22023',message='An action key is required.'; end if;
  select e.* into saved from public.case_events e where e.incident_id=p_incident and e.action_key=p_key;
  if found then
    if saved.actor_id<>p_actor or saved.action<>p_action then
      raise exception using errcode='CW409',message='This action key belongs to another update.';
    end if;
    return saved.status_after;
  end if;
  if p_action='staff_message' then
    select role into sender_role from public.profiles where id=p_actor and active;
    select status into result from public.incidents where id=p_incident for update;
    if result is null or not coalesce(sender_role in ('administrator','technician'),false)
      or not exists (select 1 from public.assignments a where a.incident_id=p_incident)
      or (sender_role='technician' and not exists (
        select 1 from public.assignments a where a.incident_id=p_incident and a.technician_id=p_actor))
    then raise exception using errcode='42501',message='You cannot message staff about this case.';
    end if;
    if p_message is null or char_length(btrim(p_message)) not between 3 and 2000 or result in ('Closed','Rejected') then
      raise exception using errcode='22023',message='Enter a staff message of 3–2,000 characters for an open case.';
    end if;
  else
    result:=public.cw_staff_action(p_actor,p_incident,p_action,p_technician,p_message,p_recommendations);
  end if;
  visibility:=case when p_action in ('assessment','review_note','transfer','assign','staff_message') then 'staff' else 'all' end;
  insert into public.case_events(incident_id,actor_id,action_key,action,message,recommendations,visibility,status_after)
    values(p_incident,p_actor,p_key,p_action,p_message,p_recommendations,visibility,result)
    returning * into saved;
  perform cropwatch_private.add_case_media(p_incident,p_actor,saved.id,p_key,p_media);
  return result;
end;
$$;
revoke all on function public.cw_submit_report_media(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,jsonb),
  public.cw_record_case_action(uuid,uuid,text,uuid,text,text,uuid,jsonb)
  from public,anon,authenticated;
grant execute on function public.cw_submit_report_media(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,jsonb),
  public.cw_record_case_action(uuid,uuid,text,uuid,text,text,uuid,jsonb)
  to service_role;

-- A visible language selector changes only this preference. Requiring a phone
-- for the full profile form does not prevent legacy users from choosing a language.
create function public.cw_update_language(p_actor uuid, p_language text)
returns void language plpgsql set search_path='' as $$
begin
  if p_language not in ('en','fil','ceb') or p_language is null then
    raise exception using errcode='22023', message='Choose English, Filipino or Cebuano.';
  end if;
  perform 1 from public.profiles p where p.id=p_actor and p.active;
  if not found then raise exception using errcode='42501',message='Account unavailable.'; end if;
  insert into public.account_preferences (profile_id,language)
    values (p_actor,p_language)
  on conflict (profile_id) do update set language=excluded.language;
end;
$$;

-- Do not allow an administrator to elevate an account to technician until it has
-- an authenticated and stored contact number. Public signup never sets roles.
create function public.cw_manage_account_with_phone(p_actor uuid,p_target uuid,p_role text,p_active boolean,p_reason text)
returns void language plpgsql set search_path='' as $$
begin
  if p_role='technician' and p_active and not exists (
    select 1 from public.account_preferences ap
    where ap.profile_id=p_target and ap.phone ~ '^\+639[0-9]{9}$'
  ) then
    raise exception using errcode='22023',
      message='Ask this user to save a valid mobile number in Account settings before assigning the Technician role.';
  end if;
  perform public.cw_manage_account(p_actor,p_target,p_role,p_active,p_reason);
end;
$$;
revoke all on function public.cw_update_language(uuid,text),
  public.cw_manage_account_with_phone(uuid,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.cw_update_language(uuid,text),
  public.cw_manage_account_with_phone(uuid,uuid,text,boolean,text) to service_role;

commit;
