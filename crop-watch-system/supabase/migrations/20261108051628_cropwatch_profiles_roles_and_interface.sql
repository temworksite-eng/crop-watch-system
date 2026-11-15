begin;
-- Additive update after the five existing migrations. Existing evidence and users are retained.
alter table public.incidents drop constraint if exists incidents_suspected_type_check;
alter table public.incidents add constraint incidents_suspected_type_check
  check(suspected_type in('Possible pest','Possible disease','Not sure','Others'));
alter table public.incidents add constraint incidents_other_issue_required
  check(suspected_type <> 'Others' or (suspected_issue is not null and char_length(btrim(suspected_issue)) between 2 and 120));

create or replace function public.cw_manage_account(p_actor uuid,p_target uuid,p_role text,p_active boolean,p_reason text)
returns void language plpgsql set search_path = '' as $$
declare previous public.profiles%rowtype;
begin
  -- Serialize all access changes, including concurrent attempts to demote the final administrators.
  perform pg_catalog.pg_advisory_xact_lock(731094251);
  perform 1 from public.profiles p where p.id in(p_actor,p_target) order by p.id for update;
  if not exists(select 1 from public.profiles where id=p_actor and active and role='administrator') then
    raise exception using errcode='42501',message='Only an active Administrator can manage account access.';
  end if;
  select * into previous from public.profiles where id=p_target;
  if not found then raise exception using errcode='P0002',message='Account unavailable.'; end if;
  if p_role is null or p_role not in('farmer','technician','administrator') or p_active is null
    or p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception using errcode='22023',message='Choose a role, access state, and reason for the change.';
  end if;
  if previous.role=p_role and previous.active=p_active then
    raise exception using errcode='CW409',message='The account already has those settings.';
  end if;
  if previous.role='administrator' and previous.active and (p_role<>'administrator' or not p_active)
    and not exists(select 1 from public.profiles where role='administrator' and active and id<>p_target) then
    raise exception using errcode='CW409',message='Keep at least one active Administrator.';
  end if;
  if previous.role='technician' and (p_role<>'technician' or not p_active) and exists(
    select 1 from public.assignments a join public.incidents i on i.id=a.incident_id
    where a.technician_id=p_target and i.status not in('Resolved','Rejected','Closed')) then
    raise exception using errcode='CW409',message='Reassign this technician’s open cases before changing their access.';
  end if;
  update public.profiles set role=p_role,active=p_active where id=p_target;
  if previous.role<>p_role or not p_active then perform cropwatch_private.revoke_user_sessions(p_target); end if;
  insert into public.audit_events(actor_id,subject_id,action,details) values(p_actor,p_target,'account_changed',
    jsonb_build_object('old_role',previous.role,'new_role',p_role,'old_active',previous.active,'active',p_active,'reason',btrim(p_reason)));
  perform cropwatch_private.notify(p_target,null,'Account access changed','Your CropWatch access was updated. Sign in again to use your current role.');
end;
$$;
revoke all on function public.cw_manage_account(uuid,uuid,text,boolean,text) from public,anon,authenticated;
grant execute on function public.cw_manage_account(uuid,uuid,text,boolean,text) to service_role;

create table cropwatch_private.profile_pictures(
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  object_path text not null unique,
  size_bytes integer not null check(size_bytes between 1 and 5242880),
  updated_at timestamptz not null default now()
);
alter table cropwatch_private.profile_pictures enable row level security;
revoke all on cropwatch_private.profile_pictures from public,anon,authenticated;
grant all on cropwatch_private.profile_pictures to service_role;
create function cropwatch_private.can_view_profile(p_target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select cropwatch_private.active_user_id() is not null and (
    p_target=cropwatch_private.active_user_id() or cropwatch_private.current_role()='administrator' or exists(
      select 1 from public.incidents i left join public.assignments a on a.incident_id=i.id
      where cropwatch_private.can_read_case(i.id) and p_target in(i.farmer_id,a.technician_id,a.assigned_by)
    ));
$$;
revoke all on function cropwatch_private.can_view_profile(uuid) from public,anon;
grant execute on function cropwatch_private.can_view_profile(uuid) to authenticated,service_role;
create function public.cw_profile_card(p_target uuid)
returns table(id uuid,full_name text,role text,phone text,avatar_updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id,p.full_name,p.role,a.phone,pic.updated_at
  from public.profiles p left join public.account_preferences a on a.profile_id=p.id
  left join cropwatch_private.profile_pictures pic on pic.profile_id=p.id
  where p.id=p_target and cropwatch_private.can_view_profile(p_target);
$$;
-- Move the privileged projection into the unexposed schema; expose only an invoker wrapper.
alter function public.cw_profile_card(uuid) set schema cropwatch_private;
create function public.cw_profile_card(p_target uuid)
returns table(id uuid,full_name text,role text,phone text,avatar_updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from cropwatch_private.cw_profile_card(p_target);
$$;
revoke all on function cropwatch_private.cw_profile_card(uuid),public.cw_profile_card(uuid) from public,anon;
grant execute on function cropwatch_private.cw_profile_card(uuid),public.cw_profile_card(uuid) to authenticated,service_role;
-- Farmers receive assignment identity, never internal assignment remarks.
create function cropwatch_private.case_assignment(p_incident uuid)
returns table(technician_id uuid,assigned_by uuid,assigned_at timestamptz,remarks text)
language sql stable security definer set search_path = '' as $$
  select a.technician_id,a.assigned_by,a.assigned_at,
    case when cropwatch_private.current_role() in('administrator','technician') then a.remarks end
  from public.assignments a where a.incident_id=p_incident and cropwatch_private.can_read_case(p_incident);
$$;
create function public.cw_case_assignment(p_incident uuid)
returns table(technician_id uuid,assigned_by uuid,assigned_at timestamptz,remarks text)
language sql stable security invoker set search_path = '' as $$
  select * from cropwatch_private.case_assignment(p_incident);
$$;
revoke all on function cropwatch_private.case_assignment(uuid),public.cw_case_assignment(uuid) from public,anon;
grant execute on function cropwatch_private.case_assignment(uuid),public.cw_case_assignment(uuid) to authenticated,service_role;
create function public.cw_avatar_path(p_target uuid) returns text language sql stable set search_path = '' as $$
  select object_path from cropwatch_private.profile_pictures where profile_id=p_target;
$$;
create function public.cw_save_avatar(p_actor uuid,p_path text,p_bytes integer)
returns text language plpgsql set search_path = '' as $$
declare old_path text;
begin
  perform 1 from public.profiles where id=p_actor and active for update;
  if not found then raise exception using errcode='42501',message='This profile cannot be edited.'; end if;
  if p_path is not null and (p_bytes is null or p_bytes not between 1 and 5242880
    or p_path !~ ('^'||p_actor::text||'/[a-f0-9-]{36}\.webp$')
    or not exists(select 1 from storage.objects where bucket_id='cropwatch-profile-pictures' and name=p_path)) then
    raise exception using errcode='22023',message='Upload a valid profile picture before saving.';
  end if;
  select object_path into old_path from cropwatch_private.profile_pictures where profile_id=p_actor;
  if p_path is null then delete from cropwatch_private.profile_pictures where profile_id=p_actor;
  else insert into cropwatch_private.profile_pictures(profile_id,object_path,size_bytes) values(p_actor,p_path,p_bytes)
    on conflict(profile_id) do update set object_path=excluded.object_path,size_bytes=excluded.size_bytes,updated_at=now(); end if;
  return old_path;
end;
$$;
revoke all on function public.cw_avatar_path(uuid),public.cw_save_avatar(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.cw_avatar_path(uuid),public.cw_save_avatar(uuid,text,integer) to service_role;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('cropwatch-profile-pictures','cropwatch-profile-pictures',false,5242880,array['image/webp'])
on conflict(id) do nothing;
do $$ begin
  if not exists(select 1 from storage.buckets where id='cropwatch-profile-pictures' and not public
      and file_size_limit=5242880 and allowed_mime_types=array['image/webp']::text[]) then
    raise exception 'The existing cropwatch-profile-pictures bucket must be private, limited to 5 MB and image/webp. Review its configuration before applying this update.';
  end if;
end $$;
-- Server-mediated writes. Restrictive guards also deny access from unrelated permissive policies.
create policy cropwatch_avatar_anon_guard on storage.objects as restrictive for all to anon
using(bucket_id<>'cropwatch-profile-pictures') with check(bucket_id<>'cropwatch-profile-pictures');
create policy cropwatch_avatar_read_guard on storage.objects as restrictive for select to authenticated
using(bucket_id<>'cropwatch-profile-pictures');
-- No direct authenticated Storage read policy is added: app URLs authorize every image request.
create policy cropwatch_avatar_write_guard on storage.objects as restrictive for insert to authenticated
with check(bucket_id<>'cropwatch-profile-pictures');
create policy cropwatch_avatar_update_guard on storage.objects as restrictive for update to authenticated
using(bucket_id<>'cropwatch-profile-pictures') with check(bucket_id<>'cropwatch-profile-pictures');
create policy cropwatch_avatar_delete_guard on storage.objects as restrictive for delete to authenticated
using(bucket_id<>'cropwatch-profile-pictures');
create or replace function cropwatch_private.require_contact(actor uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if not exists(select 1 from public.profiles p join public.account_preferences a on a.profile_id=p.id
    where p.id=actor and p.active and cropwatch_private.normalized_phone(a.phone) is not null) then
    raise exception using errcode='22023',message='Add your contact phone number in Profile before continuing.';
  end if;
end;
$$;
notify pgrst,'reload schema';
commit;
