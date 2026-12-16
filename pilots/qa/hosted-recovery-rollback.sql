-- Synthetic identities in a transaction, following the hosted feature release pilot.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '25s';
do $qa$
declare
  farmer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); tech uuid:=gen_random_uuid(); person uuid;
  fs uuid:=gen_random_uuid(); osid uuid:=gen_random_uuid(); ads uuid:=gen_random_uuid(); ts uuid:=gen_random_uuid();
  report uuid; initial jsonb; details jsonb; task jsonb; reply jsonb; response jsonb;
begin
  foreach person in array array[farmer,outsider,admin,tech] loop
    insert into auth.users(id,raw_user_meta_data,is_anonymous) values(person,
      jsonb_build_object('full_name','CropWatch recovery QA','contact_phone','+12025550101'),false);
  end loop;
  update public.profiles set role='administrator' where id=admin;
  update public.profiles set role='technician' where id=tech;
  insert into auth.sessions(id,user_id) values(fs,farmer),(osid,outsider),(ads,admin),(ts,tech);
  set local role service_role;
  select r.id into report from public.cw_submit_report_with_attachments(
    farmer,gen_random_uuid(),repeat('a',64),null::smallint,'Rice',current_date,'Not sure',
    'Synthetic field observation for the rolled-back release acceptance.',
    '{"municipality_code":"1630400000","barangay_code":"1630400007","barangay_name":"Ampayon"}'::jsonb,
    '[]'::jsonb,'{}'::uuid[]) r;
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('b',64),'review',null,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('c',64),'assign',tech,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('d',64),'investigate',null,null,null,null,'{}'::uuid[]);
  -- Isolated placeholder registrations never leave this transaction. Do not claim live jobs.
  foreach person in array array[farmer,tech,outsider] loop
    perform public.cw_mobile_push_register(person,case person when farmer then fs when tech then ts else osid end,
      gen_random_uuid(),'ExpoPushToken[fixture_'||gen_random_uuid()::text||']',repeat('a',64));
    perform public.cw_web_push_register(person,case person when farmer then fs when tech then ts else osid end,
      'https://example.invalid/'||gen_random_uuid()::text,repeat('A',87),repeat('b',22));
  end loop;
  initial:=public.cw_fieldlens_recovery(tech,ts,report,null);
  perform public.cw_fieldlens_investigations(tech,ts,report,jsonb_build_object(
    'assignment',initial->>'assignment','day',initial->>'today','sign','spots','extent','patch','evidence','consistent',
    'followup','monitor','notes','PRIVATE QA ONLY','inspected',25,'affected',4));
  task:=jsonb_build_object('assignment',initial->>'assignment','revision',0,'task','count',
    'action','share','message','Count the same plants.','due',initial->>'today');
  details:=public.cw_fieldlens_recovery(tech,ts,report,task);
  if details->>'state' is distinct from 'waiting' or details#>>'{baseline,affected}' is distinct from '4'
    then raise exception 'Missing task or field check'; end if;
  if public.cw_fieldlens_recovery(tech,ts,report,task) is distinct from details then raise exception 'Replay failed'; end if;
  details:=public.cw_fieldlens_recovery(farmer,fs,report,null);
  if details->>'baseline' is not null or details::text like '%PRIVATE QA ONLY%' then raise exception 'Private notes exposed'; end if;
  begin
    perform public.cw_fieldlens_recovery(outsider,osid,report,null);
    raise exception 'Unrelated user accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.cw_fieldlens_recovery(admin,ads,report,task);
    raise exception 'Administrator write accepted';
  exception when insufficient_privilege then null; end;
  reply:=jsonb_build_object('assignment',initial->>'assignment','revision',1,'change','worse',
    'action','update','message','More spots today.','inspected',25,'affected',8);
  response:=public.cw_fieldlens_recovery(farmer,fs,report,reply);
  if response->>'state' is distinct from 'review' then raise exception 'Missing farmer update'; end if;
  begin
    perform public.cw_fieldlens_recovery(farmer,fs,report,reply||'{"affected":7}'::jsonb);
    raise exception 'Stale edit accepted';
  exception when sqlstate 'CW409' then null; end;
  details:=public.cw_fieldlens_recovery(tech,ts,null,'{"action":"list","filter":"urgent","page":1}'::jsonb);
  if details#>>'{items,0,id}' is distinct from report::text then raise exception 'Missing urgent entry'; end if;
  perform public.cw_fieldlens_recovery(tech,ts,report,task||'{"revision":2}'::jsonb);
  perform public.cw_fieldlens_recovery(farmer,fs,report,reply||'{"revision":3,"affected":3,"change":"better","message":"Fewer spots."}'::jsonb);
  perform public.cw_fieldlens_recovery(tech,ts,report,jsonb_build_object(
    'assignment',initial->>'assignment','revision',4,'action','finish','message','Reviewed field observations.'));
  details:=public.cw_fieldlens_recovery(farmer,fs,report,null);
  if details->>'state' is distinct from 'finished' or jsonb_array_length(details->'items')<>5
    or details#>>'{items,1,affected}' is distinct from '3' or details#>>'{items,3,affected}' is distinct from '8'
    then raise exception 'Incomplete history'; end if;
  reset role;
  if (select count(*) from cropwatch_private.mobile_deliveries d join public.notifications n on n.id=d.notification_id
      where n.incident_id=report and n.event_type='field_recovery')<>5 then raise exception 'Incorrect Android push count'; end if;
  if (select count(*) from cropwatch_private.web_push_deliveries d join public.notifications n on n.id=d.notification_id
      where n.incident_id=report and n.event_type='field_recovery')<>5 then raise exception 'Incorrect browser push count'; end if;
  if exists(select 1 from public.notifications n where n.incident_id=report and n.event_type='field_recovery' and
      (not exists(select from cropwatch_private.mobile_deliveries d join cropwatch_private.mobile_devices m on m.id=d.device_id
          where d.notification_id=n.id and m.profile_id=n.recipient_id)
      or not exists(select from cropwatch_private.web_push_deliveries d join cropwatch_private.web_push_subscriptions s on s.id=d.subscription_id
          where d.notification_id=n.id and s.profile_id=n.recipient_id))) then raise exception 'Wrong push recipient'; end if;
  if (select status from public.incidents where id=report) is distinct from 'Under Investigation' then raise exception 'Case changed'; end if;
  if (select count(*) from public.notifications where incident_id=report and event_type='field_recovery')<>5 then raise exception 'Incorrect notices'; end if;
end;
$qa$;
rollback;
select 'Field check, two tasks, two updates, privacy, urgent queue, retries, stale edits, notices, Android and browser queues and completion passed. Rolled back.' as verification;
