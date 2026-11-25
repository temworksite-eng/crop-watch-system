-- Run after deploying cropwatch-push-deliver and creating Vault secrets
-- cropwatch_push_url (the exact Supabase project URL) and
-- cropwatch_push_webhook_key (the same 64 hexadecimal characters configured for the Edge Function).
-- This script contains no credentials and can safely be committed.
begin;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

create extension if not exists pgcrypto with schema extensions;

-- Migrate the older Vault configuration without exposing its database key.
-- Explicit webhook credentials take precedence and are never overwritten.
do $$
declare legacy_key text;
begin
  if not exists(select 1 from vault.secrets where name='cropwatch_push_webhook_key') then
    select decrypted_secret into legacy_key from vault.decrypted_secrets where name='cropwatch_push_key';
    if legacy_key is not null then
      perform vault.create_secret(
        encode(extensions.hmac(convert_to('cropwatch-mobile-push-scheduler-v1','UTF8'),
          convert_to(legacy_key,'UTF8'),'sha256'),'hex'),
        'cropwatch_push_webhook_key','Scoped CropWatch mobile scheduler credential');
    end if;
  end if;
end;
$$;


create or replace function cropwatch_private.invoke_push_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare project_url text; webhook_key text;
begin
  select decrypted_secret into project_url from vault.decrypted_secrets where name='cropwatch_push_url';
  select decrypted_secret into webhook_key from vault.decrypted_secrets where name='cropwatch_push_webhook_key';
  if project_url is null or webhook_key is null or webhook_key !~ '^[0-9a-fA-F]{64}$' then
    raise warning 'CropWatch push Vault secrets are missing';
    return;
  end if;
  perform net.http_post(
    url := rtrim(project_url,'/') || '/functions/v1/cropwatch-push-deliver',
    headers := jsonb_build_object('Content-Type','application/json','x-cropwatch-push-key',webhook_key),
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
