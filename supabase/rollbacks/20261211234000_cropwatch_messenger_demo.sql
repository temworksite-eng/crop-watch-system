-- Turn the demo off and stop its worker before running this in staging.
begin;
drop trigger cw_messenger_share on cropwatch_private.conversation_messages;
drop function cropwatch_private.cw_messenger_share();
drop trigger cw_messenger_case_notice on public.notifications;
drop function cropwatch_private.cw_messenger_case_notice();
drop function public.cw_messenger_delivery(text,uuid,uuid);
drop function public.cw_messenger_ingest(text,jsonb);
drop function public.cw_messenger_account(text,uuid,text,text,uuid);
drop function public.cw_messenger_claim(text,text);
drop function public.cw_messenger_context(uuid,uuid);
drop function public.cw_messenger_apply(uuid,uuid,uuid,jsonb,jsonb);
drop function public.cw_messenger_reports(uuid);
drop function public.cw_messenger_prepare(uuid,uuid);
drop function public.cw_messenger_finish(uuid,uuid,text,text,integer);
drop function public.cw_messenger_prune(text);
drop table cropwatch_private.messenger_consent_audit, cropwatch_private.messenger_jobs,
  cropwatch_private.messenger_tokens, cropwatch_private.messenger_links;
commit;
