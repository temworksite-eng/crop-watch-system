-- Disable the Messenger demo and drain/stop its process before running this in the pilot database.
begin;

drop trigger if exists cw_messenger_conversation_outbound on cropwatch_private.conversation_messages;
drop trigger if exists cw_messenger_notice_outbound on public.notifications;
drop function if exists cropwatch_private.messenger_conversation_outbound();
drop function if exists cropwatch_private.messenger_notice_outbound();
drop function if exists public.cw_messenger_receive(text,text,text,timestamptz,text,text,text);
drop function if exists public.cw_messenger_status(text,uuid);
drop function if exists public.cw_messenger_consent(text,uuid,text,boolean,uuid);
drop function if exists public.cw_messenger_unlink(text,uuid);
drop function if exists public.cw_messenger_claim(text);
drop function if exists public.cw_messenger_finish(text,bigint,text,text,integer);
drop function if exists public.cw_messenger_receipt(text,text,text[],timestamptz);
drop function if exists cropwatch_private.messenger_enqueue(text,text,text,text,jsonb,text,uuid,text,uuid,uuid);
drop function if exists cropwatch_private.messenger_choice(text,text);
drop table if exists cropwatch_private.messenger_outbound,cropwatch_private.messenger_inbound,
  cropwatch_private.messenger_link_codes,cropwatch_private.messenger_contacts;

commit;
