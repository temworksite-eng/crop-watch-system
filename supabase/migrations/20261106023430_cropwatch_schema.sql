begin;

create schema cropwatch_private;
revoke all on schema cropwatch_private from public, anon, authenticated;
create sequence cropwatch_private.case_number start with 1001;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
  role text not null default 'farmer' check (role in ('farmer', 'technician', 'administrator')),
  created_at timestamptz not null default now()
);
create index profiles_role_name_idx on public.profiles (role, full_name);

create table public.barangays (
  id smallint generated always as identity primary key,
  name text not null unique check (char_length(btrim(name)) between 2 and 80),
  active boolean not null default true
);
insert into public.barangays (name) values
  ('Barangay Amihan Fields'), ('Barangay Bukang-Luntian'), ('Barangay Dalisay Grove'),
  ('Barangay Haraya Valley'), ('Barangay Silong Verde');

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  reference_number text not null unique default ('CW-' || nextval('cropwatch_private.case_number')::text),
  farmer_id uuid not null references public.profiles(id),
  barangay_id smallint not null references public.barangays(id),
  crop text not null check (char_length(btrim(crop)) between 2 and 80),
  observed_on date not null check (observed_on >= date '1900-01-01'),
  suspected_type text not null check (suspected_type in ('Possible pest', 'Possible disease', 'Not sure')),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  status text not null default 'Submitted' check (
    status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Resolved', 'Rejected')
  ),
  submission_key uuid not null,
  submission_hash text not null check (submission_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (farmer_id, submission_key)
);
create index incidents_farmer_updated_idx on public.incidents (farmer_id, updated_at desc);
create index incidents_status_updated_idx on public.incidents (status, updated_at desc);
create index incidents_updated_idx on public.incidents (updated_at desc);
create index incidents_barangay_idx on public.incidents (barangay_id);

create table public.incident_photos (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null unique references public.incidents(id) on delete cascade,
  object_path text not null unique,
  content_type text not null check (content_type = 'image/webp'),
  size_bytes integer not null check (size_bytes between 1 and 5242880),
  created_at timestamptz not null default now()
);

create table public.assignments (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  technician_id uuid not null references public.profiles(id),
  assigned_by uuid not null references public.profiles(id),
  remarks text check (char_length(btrim(remarks)) between 1 and 1000),
  assigned_at timestamptz not null default now(),
  check (technician_id <> assigned_by)
);
create index assignments_technician_idx on public.assignments (technician_id, incident_id);
create index assignments_assigned_by_idx on public.assignments (assigned_by);

create table public.findings (
  id bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  technician_id uuid not null references public.profiles(id),
  kind text not null check (kind in ('assessment', 'update', 'outcome')),
  assessment text check (char_length(btrim(assessment)) between 3 and 2000),
  recommendations text check (char_length(btrim(recommendations)) between 1 and 2000),
  farmer_message text check (char_length(btrim(farmer_message)) between 3 and 2000),
  created_at timestamptz not null default now(),
  check (
    (kind = 'assessment' and assessment is not null and farmer_message is null) or
    (kind in ('update', 'outcome') and assessment is null and recommendations is null and farmer_message is not null)
  )
);
create index findings_incident_timeline_idx on public.findings (incident_id, created_at desc, id desc);
create index findings_technician_idx on public.findings (technician_id);
create unique index findings_one_outcome_idx on public.findings (incident_id) where kind = 'outcome';

create table public.status_history (
  id bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents(id) on delete cascade,
  changed_by uuid not null references public.profiles(id),
  from_status text check (from_status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation')),
  to_status text not null check (
    to_status in ('Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Resolved', 'Rejected')
  ),
  rejection_reason text,
  created_at timestamptz not null default now(),
  check ((from_status is null) = (to_status = 'Submitted')),
  check (from_status is distinct from to_status),
  check ((to_status = 'Rejected') = (rejection_reason is not null)),
  check (char_length(btrim(rejection_reason)) between 3 and 1000)
);
create index status_history_incident_timeline_idx on public.status_history (incident_id, created_at desc, id desc);
create index status_history_changed_by_idx on public.status_history (changed_by);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cropwatch-incident-photos', 'cropwatch-incident-photos', false, 5242880, array['image/webp']);

-- Tables are read through RLS. Only the Express service and the local account script can write.
revoke all on public.profiles, public.barangays, public.incidents, public.incident_photos,
  public.assignments, public.findings, public.status_history from public, anon, authenticated;
grant select on public.profiles, public.barangays, public.incidents,
  public.assignments, public.findings, public.status_history to authenticated;
grant select (id, incident_id, created_at) on public.incident_photos to authenticated;
grant select, insert, update, delete on public.profiles, public.barangays, public.incidents,
  public.incident_photos, public.assignments, public.findings, public.status_history to service_role;
grant usage on schema cropwatch_private to service_role;
grant usage on sequence cropwatch_private.case_number, public.barangays_id_seq,
  public.findings_id_seq, public.status_history_id_seq to service_role;

alter table public.profiles enable row level security;
alter table public.barangays enable row level security;
alter table public.incidents enable row level security;
alter table public.incident_photos enable row level security;
alter table public.assignments enable row level security;
alter table public.findings enable row level security;
alter table public.status_history enable row level security;

commit;
