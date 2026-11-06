-- CropWatch authentication audit — READ ONLY.
-- Run in the SQL Editor of the intended CropWatch Supabase project.
-- Do not share the output if your schema exposes private account details.

-- 1. Look for active signup triggers. A signup profile trigger should be present.
select t.tgname as trigger_name, t.tgenabled as enabled,
       n.nspname || '.' || p.proname as trigger_function
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
join pg_namespace n on n.oid = p.pronamespace
where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal
order by trigger_name;

-- 2. Counts only: signups not associated with any CropWatch profile.
select count(*) filter (where p.id is null) as missing_profiles,
       count(*) filter (where p.id is not null) as linked_profiles,
       count(*) filter (where p.role = 'farmer') as farmers,
       count(*) filter (where p.role = 'technician') as technicians,
       count(*) filter (where p.role = 'administrator') as administrators
from auth.users u left join public.profiles p on p.id = u.id
where not coalesce(u.is_anonymous, false);

-- 3. Check that RLS remains enabled on key exposed tables.
select schemaname, tablename, rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in ('profiles', 'account_preferences', 'incidents',
   'incident_photos', 'status_history', 'findings', 'case_notes',
   'notifications', 'audit_events', 'barangays')
order by tablename;

-- 4. Inspect policy definitions. Verify farmer access is ownership-scoped,
-- staff access checks role/assignment, and public signup cannot set roles.
select schemaname, tablename, policyname, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public' and tablename in
 ('profiles','account_preferences','incidents','incident_photos','notifications','audit_events')
order by tablename, policyname;
