begin;

-- Existing application grants cannot open the private photo bucket.
create policy cropwatch_deny_direct_photo_access on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'cropwatch-incident-photos')
  with check (bucket_id <> 'cropwatch-incident-photos');

create function cropwatch_private.create_farmer_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  display_name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
begin
  if not coalesce(new.is_anonymous, false) then
    insert into public.profiles (id, full_name, role)
    values (new.id, case when char_length(display_name) between 2 and 80 then display_name else 'CropWatch participant' end, 'farmer');
  end if;
  return new;
end;
$$;
revoke all on function cropwatch_private.create_farmer_profile() from public, anon, authenticated;
create trigger cropwatch_create_profile after insert on auth.users
  for each row execute function cropwatch_private.create_farmer_profile();

-- Auth has already validated the JWT. A live Auth session is also required so a
-- signed-out JWT cannot keep reading the Data API during its remaining lifetime.
create function cropwatch_private.active_user_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select s.user_id
  from auth.sessions as s
  where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and s.user_id = auth.uid()
    and (auth.jwt() ->> 'is_anonymous') is distinct from 'true';
$$;

create function cropwatch_private.current_role()
returns text language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles as p where p.id = cropwatch_private.active_user_id();
$$;

create function cropwatch_private.assigned_case_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select a.incident_id from public.assignments as a
  where a.technician_id = cropwatch_private.active_user_id();
$$;

create function cropwatch_private.can_read_case(case_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case cropwatch_private.current_role()
    when 'administrator' then true
    when 'farmer' then exists (
      select 1 from public.incidents i
      where i.id = case_id and i.farmer_id = cropwatch_private.active_user_id()
    )
    when 'technician' then exists (
      select 1 from public.assignments a
      where a.incident_id = case_id and a.technician_id = cropwatch_private.active_user_id()
    )
    else false
  end;
$$;

revoke all on function cropwatch_private.active_user_id(), cropwatch_private.current_role(),
  cropwatch_private.assigned_case_ids(), cropwatch_private.can_read_case(uuid) from public, anon, authenticated;
grant usage on schema cropwatch_private to authenticated;
grant execute on function cropwatch_private.active_user_id(), cropwatch_private.current_role(),
  cropwatch_private.assigned_case_ids(), cropwatch_private.can_read_case(uuid) to authenticated;

create policy cropwatch_profile_read on public.profiles for select to authenticated using (
  id = (select cropwatch_private.active_user_id()) or
  (role = 'technician' and (select cropwatch_private.current_role()) = 'administrator')
);
create policy cropwatch_barangay_read on public.barangays for select to authenticated
  using ((select cropwatch_private.current_role()) is not null);
create policy cropwatch_incident_read on public.incidents for select to authenticated using (
  (select cropwatch_private.current_role()) = 'administrator' or
  ((select cropwatch_private.current_role()) = 'farmer' and farmer_id = (select cropwatch_private.active_user_id())) or
  ((select cropwatch_private.current_role()) = 'technician' and id in (select cropwatch_private.assigned_case_ids()))
);
create policy cropwatch_photo_metadata_read on public.incident_photos for select to authenticated
  using (cropwatch_private.can_read_case(incident_id));
create policy cropwatch_assignment_read on public.assignments for select to authenticated using (
  (select cropwatch_private.current_role()) = 'administrator' or
  ((select cropwatch_private.current_role()) = 'technician' and technician_id = (select cropwatch_private.active_user_id()))
);
create policy cropwatch_findings_read on public.findings for select to authenticated using (
  cropwatch_private.can_read_case(incident_id) and
  (kind in ('update', 'outcome') or (select cropwatch_private.current_role()) in ('administrator', 'technician'))
);
create policy cropwatch_history_read on public.status_history for select to authenticated
  using (cropwatch_private.can_read_case(incident_id));

-- Only Express can execute this operation. A per-farmer request key serializes
-- repeats and a matching payload gets the same receipt, even after a lost response.
create function public.cw_create_incident(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,
  p_photo_digest text, p_photo_bytes integer
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language plpgsql set search_path = '' as $$
declare
  saved public.incidents%rowtype;
  photo_path text;
begin
  if not exists (select 1 from public.profiles p where p.id = p_farmer and p.role = 'farmer') then
    raise exception using errcode = '42501', message = 'Only a farmer can submit a suspected incident.';
  end if;
  if p_key is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'The report submission key is invalid.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_farmer::text || ':' || p_key::text, 0));
  select i.* into saved from public.incidents i where i.farmer_id = p_farmer and i.submission_key = p_key;
  if found then
    if saved.submission_hash <> p_hash then
      raise exception using errcode = 'CW409', message = 'This submission is already saved. Open My Reports to find its reference.';
    end if;
    return query select saved.id, saved.reference_number, saved.created_at, true;
    return;
  end if;

  if not exists (select 1 from public.barangays b where b.id = p_barangay and b.active) then
    raise exception using errcode = '22023', message = 'Choose an active prototype barangay.';
  end if;
  if p_observed_on is null or p_observed_on < date '1900-01-01'
    or p_observed_on > (now() at time zone 'Asia/Manila')::date then
    raise exception using errcode = '22023', message = 'Enter an observation date on or before today.';
  end if;
  if p_photo_digest is not null then
    if p_photo_digest !~ '^[0-9a-f]{64}$' or p_photo_bytes is null or p_photo_bytes not between 1 and 5242880 then
      raise exception using errcode = '22023', message = 'The attached photo is invalid.';
    end if;
    photo_path := p_farmer::text || '/' || p_key::text || '/' || p_photo_digest || '.webp';
    if not exists (select 1 from storage.objects o
      where o.bucket_id = 'cropwatch-incident-photos' and o.name = photo_path) then
      raise exception using errcode = 'CW409', message = 'The photo could not be confirmed. Keep the photo attached and retry the report.';
    end if;
  elsif p_photo_bytes is not null then
    raise exception using errcode = '22023', message = 'The attached photo is invalid.';
  end if;

  insert into public.incidents (farmer_id, submission_key, submission_hash, barangay_id, crop,
    observed_on, suspected_type, description)
    values (p_farmer, p_key, p_hash, p_barangay, p_crop, p_observed_on, p_suspected_type, p_description)
    returning * into saved;
  if photo_path is not null then
    insert into public.incident_photos (incident_id, object_path, content_type, size_bytes)
      values (saved.id, photo_path, 'image/webp', p_photo_bytes);
  end if;
  insert into public.status_history (incident_id, changed_by, to_status)
    values (saved.id, p_farmer, 'Submitted');

  return query select saved.id, saved.reference_number, saved.created_at, false;
end;
$$;

-- Lock the case before checking its current state. Assignment, outcome, case
-- status and status history all commit or roll back in the same transaction.
create function public.cw_staff_action(
  p_actor uuid, p_incident uuid, p_action text, p_technician uuid, p_message text, p_recommendations text
)
returns text language plpgsql set search_path = '' as $$
declare
  actor_role text;
  prior_status text;
  next_status text;
  message_text text := nullif(btrim(p_message), '');
  recommendation_text text := nullif(btrim(p_recommendations), '');
begin
  select p.role into actor_role from public.profiles p where p.id = p_actor;
  if p_action in ('review', 'assign', 'reject') then
    if actor_role is distinct from 'administrator' then
      raise exception using errcode = '42501', message = 'Only a MAO administrator can take this action.';
    end if;
  elsif p_action in ('investigate', 'assessment', 'release_update', 'resolve') then
    if actor_role is distinct from 'technician' or not exists (
      select 1 from public.assignments a where a.incident_id = p_incident and a.technician_id = p_actor
    ) then
      raise exception using errcode = '42501', message = 'Only the assigned technician can take this action.';
    end if;
  else
    raise exception using errcode = '22023', message = 'Choose a valid case action.';
  end if;

  select i.status into prior_status from public.incidents i where i.id = p_incident for update;
  if not found then raise exception using errcode = 'P0002', message = 'This report is unavailable.'; end if;

  case p_action
    when 'review' then
      if prior_status = 'Submitted' then next_status := 'Under Review'; end if;
    when 'assign' then
      if prior_status = 'Under Review' then
        if not exists (select 1 from public.profiles p where p.id = p_technician and p.role = 'technician') then
          raise exception using errcode = '22023', message = 'Choose an eligible agricultural technician.';
        end if;
        if char_length(message_text) > 1000 then
          raise exception using errcode = '22023', message = 'Assignment remarks must be 1,000 characters or fewer.';
        end if;
        insert into public.assignments (incident_id, technician_id, assigned_by, remarks)
          values (p_incident, p_technician, p_actor, message_text);
        next_status := 'Assigned';
      end if;
    when 'reject' then
      if prior_status = 'Under Review' then
        if message_text is null or char_length(message_text) not between 3 and 1000 then
          raise exception using errcode = '22023', message = 'Enter a rejection reason between 3 and 1,000 characters.';
        end if;
        next_status := 'Rejected';
      end if;
    when 'investigate' then
      if prior_status = 'Assigned' then next_status := 'Under Investigation'; end if;
    else
      if prior_status = 'Under Investigation' then
        if message_text is null or char_length(message_text) not between 3 and 2000 then
          raise exception using errcode = '22023', message = 'Enter a note between 3 and 2,000 characters.';
        end if;
        if p_action = 'assessment' then
          if char_length(recommendation_text) > 2000 then
            raise exception using errcode = '22023', message = 'Recommendations must be 2,000 characters or fewer.';
          end if;
          insert into public.findings (incident_id, technician_id, kind, assessment, recommendations)
            values (p_incident, p_actor, 'assessment', message_text, recommendation_text);
          return prior_status;
        elsif p_action = 'release_update' then
          insert into public.findings (incident_id, technician_id, kind, farmer_message)
            values (p_incident, p_actor, 'update', message_text);
          update public.incidents set updated_at = now() where id = p_incident;
          return prior_status;
        else
          if not exists (select 1 from public.findings f where f.incident_id = p_incident and f.kind = 'assessment') then
            raise exception using errcode = 'CW409', message = 'Record an internal assessment before resolving this case.';
          end if;
          insert into public.findings (incident_id, technician_id, kind, farmer_message)
            values (p_incident, p_actor, 'outcome', message_text);
          next_status := 'Resolved';
        end if;
      end if;
  end case;

  if next_status is null then
    raise exception using errcode = 'CW409', message = 'This action is unavailable at the current status. Refresh the case.';
  end if;

  update public.incidents set status = next_status, updated_at = now() where id = p_incident;
  insert into public.status_history (incident_id, changed_by, from_status, to_status, rejection_reason)
    values (p_incident, p_actor, prior_status, next_status, case when next_status = 'Rejected' then message_text end);
  return next_status;
end;
$$;

revoke all on function public.cw_create_incident(uuid, uuid, text, smallint, text, date, text, text, text, integer),
  public.cw_staff_action(uuid, uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.cw_create_incident(uuid, uuid, text, smallint, text, date, text, text, text, integer),
  public.cw_staff_action(uuid, uuid, text, uuid, text, text) to service_role;

commit;
