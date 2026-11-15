-- Read-only: run after the new sixth migration. These objects should be present.
select
  to_regclass('cropwatch_private.profile_pictures') as profile_pictures,
  to_regprocedure('public.cw_profile_card(uuid)') as shared_profile,
  to_regprocedure('public.cw_case_assignment(uuid)') as case_assignment,
  to_regprocedure('public.cw_save_avatar(uuid,text,integer)') as save_avatar,
  (select jsonb_build_object('private',not public,'limit_bytes',file_size_limit,'types',allowed_mime_types)
   from storage.buckets where id='cropwatch-profile-pictures') as profile_bucket,
  (select count(*) from pg_policies where schemaname='storage' and tablename='objects'
   and policyname like 'cropwatch_avatar_%') as avatar_guards;
-- Expected: non-NULL table/functions, private=true, limit_bytes=5242880,
-- types=["image/webp"], avatar_guards=5. Presence alone is not an end-to-end test.
