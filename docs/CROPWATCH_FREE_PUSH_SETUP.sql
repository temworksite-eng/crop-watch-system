-- Run after deploying cropwatch-push-deliver and creating Vault secrets
-- cropwatch_push_url (the exact Supabase project URL) and
-- cropwatch_push_key (the project's default sb_secret_... key).
-- This script contains no credentials and can safely be committed.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create or replace function cropwatch_private.invoke_push_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare project_url text; secret_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name='cropwatch_push_url';
  select decrypted_secret into secret_key from vault.decrypted_secrets where name='cropwatch_push_key';
  if project_url is null or secret_key is null then
    raise warning 'CropWatch push Vault secrets are missing';
    return;
  end if;
  perform net.http_post(
    url := rtrim(project_url,'/') || '/functions/v1/cropwatch-push-deliver',
    headers := jsonb_build_object('Content-Type','application/json','apikey',secret_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
end;
$$;
revoke all on function cropwatch_private.invoke_push_worker() from public, anon, authenticated;

create or replace function cropwatch_private.mobile_delivery_webhook()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform cropwatch_private.invoke_push_worker();
  return new;
end;
$$;
revoke all on function cropwatch_private.mobile_delivery_webhook() from public, anon, authenticated;
drop trigger if exists cw_mobile_delivery_webhook on cropwatch_private.mobile_deliveries;
create trigger cw_mobile_delivery_webhook after insert on cropwatch_private.mobile_deliveries
  for each statement execute function cropwatch_private.mobile_delivery_webhook();

-- The fallback processes retries, Expo receipts, and deliveries deferred by quiet hours.
select cron.schedule('cropwatch-push-retry','* * * * *',
  'select cropwatch_private.invoke_push_worker()');
commit;
