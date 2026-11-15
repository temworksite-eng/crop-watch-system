begin;

alter table public.profiles add column active boolean not null default true;
alter table public.barangays
  add column latitude double precision,
  add column longitude double precision,
  add constraint barangays_coarse_location check (
    (latitude is null and longitude is null) or
    (latitude is not null and longitude is not null and latitude between 4 and 22 and longitude between 116 and 128)
  );

alter table public.incidents
  add column suspected_issue text check (char_length(btrim(suspected_issue)) between 1 and 120),
  add column symptoms text check (char_length(btrim(symptoms)) between 1 and 500),
  add column location_notes text check (char_length(btrim(location_notes)) between 1 and 300),
  add column verified_at timestamptz,
  drop constraint incidents_status_check,
  add constraint incidents_status_check check (
    status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Needs More Information', 'Verified', 'Resolved', 'Rejected', 'Closed')
  );
alter table public.incident_photos drop constraint incident_photos_incident_id_key;
create index incident_photos_incident_idx on public.incident_photos (incident_id);

alter table public.status_history
  add column remarks text check (char_length(btrim(remarks)) between 3 and 2000),
  add column actor_role text check (actor_role in ('farmer', 'technician', 'administrator')),
  drop constraint status_history_from_status_check,
  drop constraint status_history_to_status_check,
  add constraint status_history_from_status_check check (
    from_status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Needs More Information', 'Verified', 'Resolved')
  ),
  add constraint status_history_to_status_check check (
    to_status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Needs More Information', 'Verified', 'Resolved', 'Rejected', 'Closed')
  );

create table public.account_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  phone text check (phone ~ '^[+0-9 ()-]{5,30}$'),
  language text not null default 'en' check (language in ('en', 'fil', 'ceb')),
  case_updates boolean not null default true
);

create table public.case_notes (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  message text not null check (char_length(btrim(message)) between 3 and 2000),
  created_at timestamptz not null default now()
);
create index case_notes_timeline_idx on public.case_notes (incident_id, created_at, id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  incident_id uuid references public.incidents(id) on delete cascade,
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_feed_idx on public.notifications (recipient_id, created_at desc, id);
create index notifications_unread_idx on public.notifications (recipient_id) where read_at is null;
create index notifications_incident_idx on public.notifications (incident_id) where incident_id is not null;

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  subject_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb not null,
  created_at timestamptz not null default now()
);
create index audit_events_recent_idx on public.audit_events (created_at desc, id);

revoke all on public.account_preferences, public.case_notes, public.notifications, public.audit_events from public, anon, authenticated;
grant select on public.account_preferences, public.case_notes, public.notifications, public.audit_events to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.account_preferences, public.case_notes, public.notifications, public.audit_events to service_role;
alter table public.account_preferences enable row level security;
alter table public.case_notes enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_events enable row level security;

create or replace function cropwatch_private.active_user_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select s.user_id
  from auth.sessions s
  join public.profiles p on p.id = s.user_id and p.active
  where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.user_id = auth.uid()
    and (auth.jwt() ->> 'is_anonymous') is distinct from 'true';
$$;

create or replace function cropwatch_private.create_farmer_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  display_name text := btrim(coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), new.raw_user_meta_data ->> 'name', ''));
begin
  if not coalesce(new.is_anonymous, false) then
    insert into public.profiles (id, full_name, role)
    values (new.id, case when char_length(display_name) between 2 and 80 then display_name else 'CropWatch participant' end, 'farmer');
  end if;
  return new;
end;
$$;

-- Recover accounts created before the original profile trigger was installed.
insert into public.profiles (id, full_name)
select u.id, case when char_length(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', ''))) between 2 and 80
                  then btrim(u.raw_user_meta_data ->> 'full_name') else 'CropWatch participant' end
from auth.users u where not coalesce(u.is_anonymous, false)
on conflict (id) do nothing;

alter policy cropwatch_profile_read on public.profiles using (
  id = (select cropwatch_private.active_user_id()) or (select cropwatch_private.current_role()) = 'administrator'
);
create policy cropwatch_preferences_self on public.account_preferences for select to authenticated
  using (profile_id = (select cropwatch_private.active_user_id()));
create policy cropwatch_notes_staff on public.case_notes for select to authenticated
  using ((select cropwatch_private.current_role()) in ('administrator', 'technician') and cropwatch_private.can_read_case(incident_id));
create policy cropwatch_notifications_self on public.notifications for select to authenticated
  using (recipient_id = (select cropwatch_private.active_user_id())
    and (incident_id is null or cropwatch_private.can_read_case(incident_id)));
create policy cropwatch_notifications_read_update on public.notifications for update to authenticated
  using (recipient_id = (select cropwatch_private.active_user_id())
    and (incident_id is null or cropwatch_private.can_read_case(incident_id)))
  with check (recipient_id = (select cropwatch_private.active_user_id()) and read_at is not null
    and (incident_id is null or cropwatch_private.can_read_case(incident_id)));
create policy cropwatch_audit_admin on public.audit_events for select to authenticated
  using ((select cropwatch_private.current_role()) = 'administrator');

create function cropwatch_private.notify(p_recipient uuid, p_incident uuid, p_title text, p_message text)
returns void language sql set search_path = '' as $$
  insert into public.notifications (recipient_id, incident_id, title, message)
  select p_recipient, p_incident, p_title, p_message
  where p_incident is null or coalesce((select p.case_updates from public.account_preferences p
    where p.profile_id = p_recipient), true);
$$;

create function cropwatch_private.notify_case_status()
returns trigger language plpgsql set search_path = '' as $$
declare
  incident public.incidents%rowtype;
  assignee uuid;
begin
  select i.* into strict incident from public.incidents i where i.id = new.incident_id;
  select a.technician_id into assignee from public.assignments a where a.incident_id = new.incident_id;
  perform cropwatch_private.notify(incident.farmer_id, incident.id,
    case when new.to_status = 'Submitted' then 'Report received'
      when new.to_status = 'Needs More Information' then 'More information requested'
      else 'Report status updated' end, incident.reference_number || ' · ' || new.to_status);
  if assignee is not null and assignee <> new.changed_by then
    perform cropwatch_private.notify(assignee, incident.id,
      case when new.to_status = 'Assigned' then 'New case assignment' else 'Assigned case updated' end,
      incident.reference_number || ' · ' || new.to_status);
  end if;
  return new;
end;
$$;

create function cropwatch_private.notify_released_finding()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'update' then
    perform cropwatch_private.notify(i.farmer_id, i.id, 'New case update', i.reference_number || ' has an update.')
    from public.incidents i where i.id = new.incident_id;
  end if;
  return new;
end;
$$;

revoke all on function cropwatch_private.notify(uuid, uuid, text, text),
  cropwatch_private.notify_case_status(), cropwatch_private.notify_released_finding() from public, anon, authenticated;
grant execute on function cropwatch_private.notify(uuid, uuid, text, text),
  cropwatch_private.notify_case_status(), cropwatch_private.notify_released_finding() to service_role;
create trigger cropwatch_status_notifications after insert on public.status_history
  for each row execute function cropwatch_private.notify_case_status();
create trigger cropwatch_update_notifications after insert on public.findings
  for each row execute function cropwatch_private.notify_released_finding();

-- Reuse the established receipt and photo transaction. Additional photo rows
-- and observation fields commit alongside the original submission.
create function public.cw_submit_report(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,
  p_details jsonb, p_photos jsonb
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language plpgsql set search_path = '' as $$
declare
  saved record;
  photo jsonb;
  photo_path text;
begin
  perform 1 from public.profiles p where p.id = p_farmer and p.role = 'farmer' and p.active for share;
  if not found then raise exception using errcode = '42501', message = 'This account cannot submit reports.'; end if;
  if jsonb_typeof(p_photos) is distinct from 'array' or jsonb_array_length(p_photos) > 3 then
    raise exception using errcode = '22023', message = 'Attach up to three photos.';
  end if;
  select r.* into strict saved from public.cw_create_incident(p_farmer, p_key, p_hash, p_barangay, p_crop,
    p_observed_on, p_suspected_type, p_description, p_photos->0->>'digest', (p_photos->0->>'bytes')::int) r;
  if not saved.replayed then
    update public.incidents i set
      suspected_issue = nullif(btrim(p_details->>'suspected_issue'), ''),
      symptoms = nullif(btrim(p_details->>'symptoms'), ''),
      location_notes = nullif(btrim(p_details->>'location_notes'), '')
    where i.id = saved.id;
    for photo in select a.value from jsonb_array_elements(p_photos) with ordinality a where a.ordinality > 1 loop
      if photo->>'digest' is null or photo->>'digest' !~ '^[0-9a-f]{64}$' then
        raise exception using errcode = '22023', message = 'A report photo is invalid.';
      end if;
      photo_path := p_farmer::text || '/' || p_key::text || '/' || (photo->>'digest') || '.webp';
      if not exists (select 1 from storage.objects o where o.bucket_id = 'cropwatch-incident-photos' and o.name = photo_path) then
        raise exception using errcode = 'CW409', message = 'A photo could not be confirmed. Keep the attachments and retry.';
      end if;
      insert into public.incident_photos (incident_id, object_path, content_type, size_bytes)
        values (saved.id, photo_path, 'image/webp', (photo->>'bytes')::integer);
    end loop;
  end if;
  return query select saved.id, saved.reference_number, saved.created_at, saved.replayed;
end;
$$;

-- Keep existing transitions and add explicit clarification and verification.
create or replace function public.cw_staff_action(
  p_actor uuid, p_incident uuid, p_action text, p_technician uuid, p_message text, p_recommendations text
)
returns text language plpgsql set search_path = '' as $$
declare
  actor_role text;
  prior public.incidents%rowtype;
  next_status text;
  is_assigned boolean;
  message_text text := nullif(btrim(p_message), '');
  recommendation_text text := nullif(btrim(p_recommendations), '');
begin
  select p.role into actor_role from public.profiles p where p.id = p_actor and p.active for share;
  select i.* into prior from public.incidents i where i.id = p_incident for update;
  if not found then raise exception using errcode = 'P0002', message = 'This report is unavailable.'; end if;
  is_assigned := actor_role = 'technician' and exists (
    select 1 from public.assignments a where a.incident_id = p_incident and a.technician_id = p_actor
  );
  if not coalesce(actor_role = 'administrator' or is_assigned
      or (actor_role = 'farmer' and prior.farmer_id = p_actor and p_action = 'clarify'), false) then
    raise exception using errcode = '42501', message = 'You cannot take this action on this report.';
  end if;
  if p_action in ('reject', 'request_info', 'clarify', 'review_note', 'verify', 'close', 'transfer',
      'assessment', 'release_update', 'resolve')
     and (message_text is null or char_length(message_text) not between 3 and
       case when p_action in ('reject', 'transfer') then 1000 else 2000 end) then
    raise exception using errcode = '22023', message = 'Enter a reason or update within the field limit.';
  end if;

  case p_action
    when 'review' then
      if actor_role = 'administrator' and prior.status = 'Submitted' then next_status := 'Under Review'; end if;
    when 'assign', 'transfer' then
      if actor_role = 'administrator' and
        ((p_action = 'assign' and prior.status = 'Under Review') or
         (p_action = 'transfer' and prior.status in ('Assigned', 'Under Investigation', 'Needs More Information', 'Verified'))) then
        perform 1 from public.profiles p where p.id = p_technician and p.role = 'technician' and p.active for share;
        if not found then raise exception using errcode = '22023', message = 'Choose an active agricultural technician.'; end if;
        if char_length(message_text) > 1000 then
          raise exception using errcode = '22023', message = 'Assignment remarks must be 1,000 characters or fewer.';
        end if;
        if p_action = 'assign' then
          insert into public.assignments (incident_id, technician_id, assigned_by, remarks)
            values (p_incident, p_technician, p_actor, message_text);
          next_status := 'Assigned';
        else
          update public.assignments set technician_id = p_technician, assigned_by = p_actor,
            remarks = message_text, assigned_at = now() where incident_id = p_incident and technician_id <> p_technician;
          if not found then raise exception using errcode = 'CW409', message = 'Choose a different technician on an assigned case.'; end if;
          insert into public.case_notes (incident_id, author_id, message)
            values (p_incident, p_actor, 'Case reassigned: ' || left(message_text, 1000));
          insert into public.audit_events (actor_id, subject_id, action, details)
            values (p_actor, p_technician, 'case_reassigned', jsonb_build_object('case', prior.reference_number, 'reason', message_text));
          perform cropwatch_private.notify(p_technician, p_incident, 'New case assignment', prior.reference_number || ' was reassigned to you.');
          update public.incidents set updated_at = now() where id = p_incident;
          return prior.status;
        end if;
      end if;
    when 'reject' then
      if (actor_role = 'administrator' and prior.status = 'Under Review')
         or (is_assigned and prior.status = 'Under Investigation') then next_status := 'Rejected'; end if;
    when 'investigate' then
      if is_assigned and prior.status = 'Assigned' then next_status := 'Under Investigation'; end if;
    when 'request_info' then
      if (actor_role = 'administrator' and prior.status = 'Under Review')
         or (is_assigned and prior.status = 'Under Investigation') then next_status := 'Needs More Information'; end if;
    when 'clarify' then
      if actor_role = 'farmer' and prior.farmer_id = p_actor and prior.status = 'Needs More Information' then
        select h.from_status into next_status from public.status_history h
        where h.incident_id = p_incident and h.to_status = 'Needs More Information' order by h.id desc limit 1;
      end if;
    when 'review_note' then
      if actor_role = 'administrator' and prior.status in ('Under Review', 'Needs More Information') then
        insert into public.case_notes (incident_id, author_id, message) values (p_incident, p_actor, message_text);
        return prior.status;
      end if;
    when 'verify', 'resolve', 'assessment', 'release_update' then
      if is_assigned and prior.status in ('Under Investigation', 'Verified') then
        if p_action = 'assessment' then
          if char_length(recommendation_text) > 2000 then
            raise exception using errcode = '22023', message = 'Recommendations must be 2,000 characters or fewer.';
          end if;
          insert into public.findings (incident_id, technician_id, kind, assessment, recommendations)
            values (p_incident, p_actor, 'assessment', message_text, recommendation_text);
          return prior.status;
        elsif p_action = 'release_update' then
          insert into public.findings (incident_id, technician_id, kind, farmer_message)
            values (p_incident, p_actor, 'update', message_text);
          update public.incidents set updated_at = now() where id = p_incident;
          return prior.status;
        else
          if not exists (select 1 from public.findings f where f.incident_id = p_incident and f.kind = 'assessment') then
            raise exception using errcode = 'CW409', message = 'Record an internal assessment before verifying or resolving this case.';
          end if;
          if p_action = 'verify' and prior.status = 'Under Investigation' then next_status := 'Verified'; end if;
          if p_action = 'resolve' then
            insert into public.findings (incident_id, technician_id, kind, farmer_message)
              values (p_incident, p_actor, 'outcome', message_text);
            next_status := 'Resolved';
          end if;
        end if;
      end if;
    when 'close' then
      if actor_role = 'administrator' and prior.status = 'Resolved' then next_status := 'Closed'; end if;
    else raise exception using errcode = '22023', message = 'Choose a valid case action.';
  end case;

  if next_status is null then
    raise exception using errcode = 'CW409', message = 'This action is unavailable at the current status. Refresh the case.';
  end if;
  update public.incidents set status = next_status, updated_at = now(),
    verified_at = case when next_status = 'Verified' then now() else verified_at end
    where id = p_incident;
  insert into public.status_history (incident_id, changed_by, actor_role, from_status, to_status, rejection_reason, remarks)
    values (p_incident, p_actor, actor_role, prior.status, next_status,
      case when next_status = 'Rejected' then message_text end,
      case when p_action in ('request_info', 'clarify', 'verify', 'close') then message_text end);
  return next_status;
end;
$$;

create function public.cw_save_account(p_actor uuid, p_name text, p_phone text, p_language text, p_case_updates boolean)
returns void language plpgsql set search_path = '' as $$
begin
  update public.profiles set full_name = p_name where id = p_actor and active;
  if not found then raise exception using errcode = '42501', message = 'This account cannot be edited.'; end if;
  insert into public.account_preferences (profile_id, phone, language, case_updates)
    values (p_actor, p_phone, p_language, p_case_updates)
  on conflict (profile_id) do update set phone = excluded.phone, language = excluded.language, case_updates = excluded.case_updates;
end;
$$;

create function cropwatch_private.revoke_user_sessions(p_target uuid)
returns void language sql security definer set search_path = '' as $$
  delete from auth.sessions s where s.user_id = p_target;
$$;
revoke all on function cropwatch_private.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function cropwatch_private.revoke_user_sessions(uuid) to service_role;

create function public.cw_manage_account(p_actor uuid, p_target uuid, p_role text, p_active boolean, p_reason text)
returns void language plpgsql set search_path = '' as $$
declare
  previous public.profiles%rowtype;
begin
  perform 1 from public.profiles p where p.id in (p_actor, p_target) order by p.id for update;
  if p_actor = p_target or not exists (select 1 from public.profiles p where p.id = p_actor and p.active and p.role = 'administrator') then
    raise exception using errcode = '42501', message = 'An administrator must manage a different account.';
  end if;
  select p.* into previous from public.profiles p where p.id = p_target;
  if not found then raise exception using errcode = 'P0002', message = 'Account unavailable.'; end if;
  if previous.role = 'administrator' or p_role is null or p_role not in ('farmer', 'technician') then
    raise exception using errcode = '42501', message = 'Administrator privileges are managed outside this workspace.';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 or p_active is null then
    raise exception using errcode = '22023', message = 'Enter a reason for the account change.';
  end if;
  if previous.role = p_role and previous.active = p_active then
    raise exception using errcode = 'CW409', message = 'The account already has those settings.';
  end if;
  if previous.role = 'technician' and (p_role <> 'technician' or not p_active) and exists (
    select 1 from public.assignments a join public.incidents i on i.id = a.incident_id
    where a.technician_id = p_target and i.status not in ('Resolved', 'Rejected', 'Closed')
  ) then raise exception using errcode = 'CW409', message = 'Reassign this technician’s open cases before changing their access.'; end if;
  update public.profiles set role = p_role, active = p_active where id = p_target;
  if not p_active then perform cropwatch_private.revoke_user_sessions(p_target); end if;
  insert into public.audit_events (actor_id, subject_id, action, details) values (p_actor, p_target, 'account_changed',
    jsonb_build_object('old_role', previous.role, 'new_role', p_role, 'old_active', previous.active, 'active', p_active, 'reason', btrim(p_reason)));
  perform cropwatch_private.notify(p_target, null, 'Account access changed',
    case when p_active then 'Your CropWatch access was updated.' else 'Your CropWatch account was deactivated.' end);
end;
$$;

create function public.cw_save_area(p_actor uuid, p_id smallint, p_name text, p_active boolean, p_lat double precision, p_lon double precision)
returns void language plpgsql set search_path = '' as $$
declare
  area_id smallint;
begin
  perform 1 from public.profiles p where p.id = p_actor and p.active and p.role = 'administrator' for share;
  if not found then raise exception using errcode = '42501', message = 'Only administrators can manage reporting areas.'; end if;
  if p_id is null then
    insert into public.barangays (name, active, latitude, longitude)
      values (p_name, p_active, p_lat, p_lon) returning id into area_id;
  else
    update public.barangays set name = p_name, active = p_active, latitude = p_lat, longitude = p_lon
      where id = p_id returning id into area_id;
    if not found then raise exception using errcode = 'P0002', message = 'Reporting area unavailable.'; end if;
  end if;
  insert into public.audit_events (actor_id, action, details) values (p_actor, 'reporting_area_saved',
    jsonb_build_object('barangay_id', area_id, 'name', p_name, 'active', p_active, 'mapped', p_lat is not null));
end;
$$;

-- Authenticated reporting aggregates use caller RLS, including in raw RPC calls.
create function public.cw_dashboard_summary()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with visible as materialized (
    select status, crop, created_at, verified_at from public.incidents
  ), counts as (
    select count(*) as total,
      count(*) filter (where status not in ('Rejected', 'Resolved', 'Closed')) as active,
      count(*) filter (where status in ('Submitted', 'Under Review')) as awaiting,
      count(*) filter (where status = 'Needs More Information') as more_info,
      count(*) filter (where status = 'Assigned') as queued,
      count(*) filter (where verified_at is not null) as verified,
      count(*) filter (where status in ('Rejected', 'Resolved', 'Closed')) as closed
    from visible
  ), months as (
    select to_char(m, 'YYYY-MM') as label, count(v.created_at) as count
    from generate_series(date_trunc('month', now() at time zone 'Asia/Manila') - interval '5 months',
                         date_trunc('month', now() at time zone 'Asia/Manila'), interval '1 month') m
    left join visible v on v.created_at >= (m at time zone 'Asia/Manila')
      and v.created_at < ((m + interval '1 month') at time zone 'Asia/Manila')
    group by m
  )
  select to_jsonb(counts) || jsonb_build_object(
    'by_status', coalesce((select jsonb_agg(to_jsonb(g) order by g.label) from
      (select status as label, count(*) as count from visible group by status) g), '[]'::jsonb),
    'by_crop', coalesce((select jsonb_agg(to_jsonb(g) order by g.count desc, g.label) from
      (select min(crop) as label, count(*) as count from visible group by lower(crop) order by count desc, min(crop) limit 8) g), '[]'::jsonb),
    'by_month', (select jsonb_agg(to_jsonb(m) order by m.label) from months m)
  ) from counts;
$$;

create function public.cw_monitoring(p_crop text, p_status text)
returns table (id smallint, name text, latitude double precision, longitude double precision, report_count bigint)
language sql stable security invoker set search_path = '' as $$
  select b.id, b.name, b.latitude, b.longitude, count(i.id)
  from public.incidents i join public.barangays b on b.id = i.barangay_id
  where (select cropwatch_private.current_role()) in ('administrator', 'technician')
    and (p_crop is null or i.crop ilike '%' || p_crop || '%')
    and (p_status is null or i.status = p_status)
  group by b.id, b.name, b.latitude, b.longitude order by b.name;
$$;

revoke all on function public.cw_submit_report(uuid, uuid, text, smallint, text, date, text, text, jsonb, jsonb),
  public.cw_save_account(uuid, text, text, text, boolean), public.cw_manage_account(uuid, uuid, text, boolean, text),
  public.cw_save_area(uuid, smallint, text, boolean, double precision, double precision),
  public.cw_dashboard_summary(), public.cw_monitoring(text, text) from public, anon, authenticated;
grant execute on function public.cw_submit_report(uuid, uuid, text, smallint, text, date, text, text, jsonb, jsonb),
  public.cw_save_account(uuid, text, text, text, boolean), public.cw_manage_account(uuid, uuid, text, boolean, text),
  public.cw_save_area(uuid, smallint, text, boolean, double precision, double precision) to service_role;
grant execute on function public.cw_dashboard_summary(), public.cw_monitoring(text, text) to authenticated;

commit;
