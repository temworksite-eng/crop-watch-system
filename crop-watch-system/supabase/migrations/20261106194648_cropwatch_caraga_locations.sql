begin;

-- Earlier records keep their original reporting area. New reports carry PSGC
-- codes and a barangay label on the incident so access follows its existing RLS.
alter table public.incidents
  alter column barangay_id drop not null,
  add column province_code text,
  add column municipality_code text,
  add column barangay_code text,
  add column barangay_name text,
  add constraint incidents_location_shape check (
    (barangay_id is not null and province_code is null and municipality_code is null
      and barangay_code is null and barangay_name is null)
    or
    (barangay_id is null and municipality_code is not null and municipality_code ~ '^16[0-9]{8}$'
      and right(municipality_code, 3) = '000'
      and barangay_name is not null and char_length(btrim(barangay_name)) between 2 and 120
      and (barangay_code is null or (
        barangay_code ~ '^16[0-9]{8}$' and left(barangay_code, 7) = left(municipality_code, 7)
        and barangay_code <> municipality_code
      ))
      and (
        (municipality_code = '1630400000' and province_code is null)
        or
        (municipality_code <> '1630400000' and province_code is not null
          and province_code in ('1600200000', '1600300000', '1608500000', '1606700000', '1606800000')
          and left(municipality_code, 5) = left(province_code, 5) and municipality_code <> province_code)
      )
    )
  );
create index incidents_municipality_barangay_idx on public.incidents (municipality_code, barangay_code)
  where municipality_code is not null;
create index incidents_province_idx on public.incidents (province_code) where province_code is not null;

-- Express checks catalog membership, parent relationships, and canonical names.
-- This service-only write saves both location shapes through the same path.
create or replace function public.cw_submit_report(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,
  p_details jsonb, p_photos jsonb
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language plpgsql set search_path = '' as $$
declare
  saved public.incidents%rowtype;
  photo jsonb;
  photo_digest text;
  photo_size integer;
  photo_path text;
begin
  perform 1 from public.profiles p where p.id = p_farmer and p.role = 'farmer' and p.active for share;
  if not found then raise exception using errcode = '42501', message = 'This account cannot submit reports.'; end if;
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

  if jsonb_typeof(p_photos) is distinct from 'array' or jsonb_array_length(p_photos) > 3 then
    raise exception using errcode = '22023', message = 'Attach up to three photos.';
  end if;
  if p_barangay is not null and not exists (select 1 from public.barangays b where b.id = p_barangay and b.active) then
    raise exception using errcode = '22023', message = 'This saved reporting area is unavailable. Select your Caraga location.';
  end if;
  if p_observed_on is null or p_observed_on < date '1900-01-01'
    or p_observed_on > (now() at time zone 'Asia/Manila')::date then
    raise exception using errcode = '22023', message = 'Enter an observation date on or before today.';
  end if;

  insert into public.incidents (
    farmer_id, submission_key, submission_hash, barangay_id, crop, observed_on, suspected_type,
    description, suspected_issue, symptoms, location_notes, province_code, municipality_code, barangay_code, barangay_name
  ) values (
    p_farmer, p_key, p_hash, p_barangay, p_crop, p_observed_on, p_suspected_type, p_description,
    nullif(btrim(p_details->>'suspected_issue'), ''), nullif(btrim(p_details->>'symptoms'), ''),
    nullif(btrim(p_details->>'location_notes'), ''), p_details->>'province_code', p_details->>'municipality_code',
    p_details->>'barangay_code', p_details->>'barangay_name'
  ) returning * into saved;

  for photo in select value from jsonb_array_elements(p_photos) loop
    photo_digest := photo->>'digest';
    photo_size := (photo->>'bytes')::integer;
    if photo_digest is null or photo_digest !~ '^[0-9a-f]{64}$'
       or photo_size is null or photo_size not between 1 and 5242880 then
      raise exception using errcode = '22023', message = 'A report photo is invalid.';
    end if;
    photo_path := p_farmer::text || '/' || p_key::text || '/' || photo_digest || '.webp';
    if not exists (select 1 from storage.objects o where o.bucket_id = 'cropwatch-incident-photos' and o.name = photo_path) then
      raise exception using errcode = 'CW409', message = 'A photo could not be confirmed. Keep the attachments and retry.';
    end if;
    insert into public.incident_photos (incident_id, object_path, content_type, size_bytes)
      values (saved.id, photo_path, 'image/webp', photo_size);
  end loop;
  insert into public.status_history (incident_id, changed_by, to_status)
    values (saved.id, p_farmer, 'Submitted');

  return query select saved.id, saved.reference_number, saved.created_at, false;
end;
$$;

-- Keep the original single-photo entry point for earlier callers.
create or replace function public.cw_create_incident(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,
  p_photo_digest text, p_photo_bytes integer
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language sql set search_path = '' as $$
  select * from public.cw_submit_report(p_farmer, p_key, p_hash, p_barangay, p_crop, p_observed_on,
    p_suspected_type, p_description, '{}'::jsonb,
    case when p_photo_digest is null and p_photo_bytes is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('digest', p_photo_digest, 'bytes', p_photo_bytes)) end);
$$;

drop function public.cw_monitoring(text, text);
create function public.cw_monitoring(
  p_crop text, p_status text, p_province text default null, p_municipality text default null
)
returns table (
  id smallint, name text, latitude double precision, longitude double precision, report_count bigint,
  province_code text, municipality_code text, barangay_code text
)
language sql stable security invoker set search_path = '' as $$
  select b.id, coalesce(b.name, min(i.barangay_name)), b.latitude, b.longitude, count(i.id),
    i.province_code, i.municipality_code, i.barangay_code
  from public.incidents i left join public.barangays b on b.id = i.barangay_id
  where (select cropwatch_private.current_role()) in ('administrator', 'technician')
    and (p_crop is null or i.crop ilike '%' || p_crop || '%')
    and (p_status is null or i.status = p_status)
    and (p_province is null or i.province_code = p_province
      or (p_province = '1630400000' and i.municipality_code = p_province))
    and (p_municipality is null or i.municipality_code = p_municipality)
  group by b.id, b.name, b.latitude, b.longitude, i.province_code, i.municipality_code, i.barangay_code,
    case when i.barangay_code is null then lower(i.barangay_name) end
  order by 2, i.municipality_code, i.barangay_code, b.id;
$$;

revoke all on function public.cw_monitoring(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cw_monitoring(text, text, text, text) to authenticated;

commit;
