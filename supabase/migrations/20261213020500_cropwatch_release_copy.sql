begin;

-- Update the system messages in the deployed routines while preserving their
-- bodies, signatures, and grants. Original migrations remain replayable.
do $$
declare
  routine regprocedure;
  source text;
begin
  foreach routine in array array[
    'public.cw_messenger_consent(text,uuid,text,boolean,uuid)'::regprocedure,
    'public.cw_messenger_receive(text,text,text,timestamptz,text,text,text)'::regprocedure,
    'public.cw_messenger_turn(text,text,text,timestamptz,bigint,text,jsonb)'::regprocedure,
    'cropwatch_private.messenger_conversation_outbound()'::regprocedure,
    'cropwatch_private.messenger_guest_notice()'::regprocedure,
    'cropwatch_private.messenger_notice_outbound()'::regprocedure
  ] loop
    source := pg_get_functiondef(routine);
    source := replace(source, 'CropWatch demo:', 'CropWatch:');
    source := replace(source, 'CropWatch demo · ', 'CropWatch · ');
    source := replace(source, 'Welcome to the CropWatch demonstration. Use the link to sign in or register. Share only practice data in this chat.',
      'Welcome to CropWatch. Open the link to sign in or register, then confirm in this chat.');
    source := replace(source, 'CropWatch demonstration. Choose an action or open CropWatch for details.',
      'Choose an action or open CropWatch for details.');
    execute source;
  end loop;

  source := pg_get_functiondef('public.cw_station_ingest(uuid,text,jsonb,integer)'::regprocedure);
  execute replace(source, 'The CropWatch sensor pilot is paused.', 'CropWatch sensor reporting is paused.');
end;
$$;

-- Only update service-generated messages waiting for delivery.
update cropwatch_private.messenger_outbound
set content=jsonb_set(content,'{text}',to_jsonb(
  replace(replace(replace(replace(content->>'text',
    'CropWatch demo:', 'CropWatch:'),
    'CropWatch demo ·', 'CropWatch ·'),
    'Welcome to the CropWatch demonstration. Use the link to sign in or register. Share only practice data in this chat.',
    'Welcome to CropWatch. Open the link to sign in or register, then confirm in this chat.'),
    'CropWatch demonstration. Choose an action or open CropWatch for details.',
    'Choose an action or open CropWatch for details.')))
where state='pending' and split_part(event_key,':',1) in ('event','consent','conversation','notice')
  and content->>'text' ~ '^(Bantay · |Administrator · |Technician · |Welcome to the )?CropWatch demo';

notify pgrst,'reload schema';
commit;
