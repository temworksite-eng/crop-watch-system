-- Deploy cropwatch-web-push-deliver first.
-- Create Vault secrets cropwatch_web_push_url (Supabase project HTTPS origin)
-- and cropwatch_web_push_webhook_key (the function's dedicated 64-character hex key).
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function cropwatch_private.invoke_web_push_worker()
returns void language plpgsql security definer set search_path='' as $$
declare project_url text; webhook_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name='cropwatch_web_push_url';
  select decrypted_secret into webhook_key from vault.decrypted_secrets where name='cropwatch_web_push_webhook_key';
  if project_url is null or project_url !~ '^https://[a-z0-9-]+\.supabase\.co/?$'
    or webhook_key is null or webhook_key !~ '^[0-9a-fA-F]{64}$' then
    raise warning 'CropWatch browser push Vault configuration is missing or invalid';
    return;
  end if;
  perform net.http_post(
    url:=rtrim(project_url,'/')||'/functions/v1/cropwatch-web-push-deliver',
    headers:=jsonb_build_object('Content-Type','application/json','x-cropwatch-web-push-key',webhook_key),
    body:='{}'::jsonb,timeout_milliseconds:=30000);
end;
$$;
revoke all on function cropwatch_private.invoke_web_push_worker() from public,anon,authenticated;
-- Every two minutes, including retries and notifications deferred by quiet hours.
select cron.schedule('cropwatch-web-push-retry','*/2 * * * *',
  'select cropwatch_private.invoke_web_push_worker()');
commit;
