begin;

alter table public.incidents
  add column observed_to date,
  add constraint incidents_observed_to_check check (observed_to >= observed_on);

-- The optional end date travels with the existing details so earlier callers
-- can keep submitting reports with only an observation start date.
create or replace function public.cw_submit_report(
  p_farmer uuid, p_key uuid, p_hash text, p_barangay smallint, p_crop text,
  p_observed_on date, p_suspected_type text, p_description text,
  p_details jsonb, p_photos jsonb
)
returns table (id uuid, reference_number text, created_at timestamptz, replayed boolean)
language plpgsql set search_path = '' as $$
declare
  saved public.incidents%rowtype;
  observed_end date;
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

  observed_end := nullif(p_details->>'observed_to', '')::date;
  if observed_end < p_observed_on or observed_end > (now() at time zone 'Asia/Manila')::date then
    raise exception using errcode = '22023', message = 'Choose an end date between the start date and today.';
  end if;

  insert into public.incidents (
    farmer_id, submission_key, submission_hash, barangay_id, crop, observed_on, observed_to, suspected_type,
    description, suspected_issue, symptoms, location_notes, province_code, municipality_code, barangay_code, barangay_name
  ) values (
    p_farmer, p_key, p_hash, p_barangay, p_crop, p_observed_on, observed_end, p_suspected_type, p_description,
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

notify pgrst, 'reload schema';
commit;
