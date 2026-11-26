-- Release acceptance with synthetic identities only. No records or delivery jobs commit.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
do $qa$
declare
  farmer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); tech uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); person uuid;
  fs uuid:=gen_random_uuid(); os uuid:=gen_random_uuid();
  ads uuid:=gen_random_uuid(); ts uuid:=gen_random_uuid(); rs uuid:=gen_random_uuid();
  report uuid; reply uuid; replay uuid; reused boolean;
  retry_key uuid:=gen_random_uuid(); bulletin uuid:=gen_random_uuid(); ticket uuid:=gen_random_uuid();
  payload jsonb; result jsonb;
begin
  foreach person in array array[farmer,outsider,admin,tech,reviewer] loop
    insert into auth.users(id,raw_user_meta_data,is_anonymous) values(person,
      jsonb_build_object('full_name','CropWatch feature QA','contact_phone','+12025550101'),false);
  end loop;
  update public.profiles set role='administrator' where id=admin;
  update public.profiles set role='technician' where id in (tech,reviewer);
  insert into auth.sessions(id,user_id) values(fs,farmer),(os,outsider),(ads,admin),(ts,tech),(rs,reviewer);

  set local role service_role;
  perform public.cw_save_account(farmer,'CropWatch feature QA','+12025550101','ceb',true);
  select r.id into report from public.cw_submit_report_with_attachments(
    farmer,gen_random_uuid(),repeat('a',64),null::smallint,'Rice',current_date,'Not sure',
    'Synthetic observations for the rolled-back release acceptance.',
    '{"municipality_code":"1630400000","barangay_code":"1630400007","barangay_name":"Ampayon"}'::jsonb,
    '[]'::jsonb,'{}'::uuid[]) r;
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('b',64),'review',null,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('c',64),'assign',tech,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('d',64),'investigate',null,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('e',64),'assessment',null,
    'Synthetic staff-only observations.',null,null,'{}'::uuid[]);
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('f',64),'request_info',null,
    'Please describe when the visible changes began.',null,null,'{}'::uuid[]);
  select a.action_id into reply from public.cw_case_action(farmer,report,retry_key,repeat('1',64),'clarify',null,
    'The changes began yesterday.',null,null,'{}'::uuid[]) a;
  select a.action_id,a.replayed into replay,reused from public.cw_case_action(farmer,report,retry_key,repeat('1',64),'clarify',null,
    'The changes began yesterday.',null,null,'{}'::uuid[]) a;
  if reply is distinct from replay or not reused then raise exception 'Clarification retry duplicated the reply'; end if;
  if (select status from public.incidents where id=report) is distinct from 'Under Investigation' then
    raise exception 'Clarification did not restore the investigation'; end if;
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('2',64),'verify',null,
    'Synthetic field investigation is complete.',null,null,'{}'::uuid[]);

  perform set_config('request.jwt.claims',jsonb_build_object('sub',tech,'session_id',ts,'is_anonymous',false)::text,true);
  set local role authenticated;
  perform public.cw_verified_finding_impact(report,'Inconclusive','Synthetic acceptance finding','Low');
  perform public.cw_verified_finding_impact(report,'Inconclusive','Synthetic acceptance finding','Low');
  if (select count(*) from public.verified_diagnoses where incident_id=report and impact='Low')<>1 then
    raise exception 'Structured finding or repeat protection failed'; end if;
  result:=public.cw_case_analytics(90);
  if (result#>>'{counts,total}')::integer<>1 then raise exception 'Assigned Technician analytics scope failed'; end if;
  begin
    perform public.cw_verified_finding_impact(report,'Disease','Unauthorized replacement','High');
    raise exception 'Structured finding was overwritten';
  exception when sqlstate 'CW409' then null;
  end;

  set local role service_role;
  perform public.cw_case_action(tech,report,gen_random_uuid(),repeat('3',64),'resolve',null,
    'Synthetic outcome released to the Farmer.',null,null,'{}'::uuid[]);
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('4',64),'close',null,
    'Synthetic case lifecycle complete.',null,null,'{}'::uuid[]);
  if (select status from public.incidents where id=report) is distinct from 'Closed' then
    raise exception 'Case did not reach Closed'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',farmer,'session_id',fs,'is_anonymous',false)::text,true);
  set local role authenticated;
  if not exists(select 1 from public.account_preferences where profile_id=farmer and language='ceb' and case_updates) then
    raise exception 'Saved account preferences were lost'; end if;
  if not exists(select 1 from public.verified_diagnoses where incident_id=report) then
    raise exception 'Farmer cannot read the released structured finding'; end if;
  if not exists(select 1 from public.notifications where incident_id=report and recipient_id=farmer) then
    raise exception 'Case updates did not create Farmer inbox entries'; end if;
  update public.notifications set read_at=now() where incident_id=report and recipient_id=farmer;
  if exists(select 1 from public.notifications where incident_id=report and recipient_id=farmer and read_at is null) then
    raise exception 'Marking the case inbox read failed'; end if;
  if public.cw_quiet_hours(true,1320,360) is not null then raise exception 'Quiet hours still enabled'; end if;
  begin
    perform public.cw_case_analytics(90);
    raise exception 'Farmer obtained staff analytics';
  exception when insufficient_privilege then null;
  end;

  payload:=jsonb_build_object('id',ticket,'category','feedback','message','Synthetic acceptance feedback with no retained records.');
  perform public.cw_support('send',payload);
  perform public.cw_support('send',payload);
  if (select count(*) from jsonb_array_elements(public.cw_support('list','{}')) x where x->>'id'=ticket::text)<>1 then
    raise exception 'Support retry duplicated or lost its ticket'; end if;
  begin
    perform public.cw_support('resolve',jsonb_build_object('id',ticket));
    raise exception 'Farmer resolved a support ticket';
  exception when insufficient_privilege then null;
  end;
  perform public.cw_bulletins('subscribe','{"city":"1606701000","village":null}');

  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'session_id',os,'is_anonymous',false)::text,true);
  if exists(select 1 from jsonb_array_elements(public.cw_support('list','{}')) x where x->>'id'=ticket::text) then
    raise exception 'Unrelated Farmer read another support ticket'; end if;
  if exists(select 1 from public.notifications where incident_id=report) then raise exception 'Unrelated Farmer read case inbox'; end if;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin,'session_id',ads,'is_anonymous',false)::text,true);
  perform public.cw_support('resolve',jsonb_build_object('id',ticket));
  perform public.cw_bulletins('permission',jsonb_build_object('profile',tech,'scope','1606701000','enabled',true,'review',false));
  perform public.cw_bulletins('permission',jsonb_build_object('profile',reviewer,'scope','1606701000','enabled',true,'review',true));
  payload:=jsonb_build_object('id',bulletin,'title','Synthetic acceptance advisory',
    'message','This isolated advisory is rolled back before delivery.','priority','important','area','1606701000',
    'category','General notice','crop','Rice','reference','https://www.da.gov.ph/');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',tech,'session_id',ts,'is_anonymous',false)::text,true);
  perform public.cw_bulletins('draft',payload);
  perform public.cw_bulletins('review',jsonb_build_object('id',bulletin,'revision',1));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'session_id',rs,'is_anonymous',false)::text,true);
  perform public.cw_bulletins('approve',jsonb_build_object('id',bulletin,'revision',2));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',farmer,'session_id',fs,'is_anonymous',false)::text,true);
  if (select count(*) from public.notifications where recipient_id=farmer and event_key='advisory:'||bulletin::text)<>1 then
    raise exception 'Targeted advisory notification or retry failed'; end if;
  if not exists(select 1 from jsonb_array_elements(public.cw_bulletins('list','{}')->'items') x
    where x->>'id'=bulletin::text and x->>'reference_url'='https://www.da.gov.ph/') then
    raise exception 'Subscribed Farmer cannot read the updated official advisory'; end if;
  if not exists(select 1 from jsonb_array_elements(public.cw_support('list','{}')) x
    where x->>'id'=ticket::text and x->>'resolved_at' is not null) then raise exception 'Support resolution was lost'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'session_id',os,'is_anonymous',false)::text,true);
  if exists(select 1 from jsonb_array_elements(public.cw_bulletins('list','{}')->'items') x where x->>'id'=bulletin::text) then
    raise exception 'Area-targeted advisory reached an unsubscribed Farmer'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin,'session_id',ads,'is_anonymous',false)::text,true);
  perform public.cw_bulletins('archive',jsonb_build_object('id',bulletin));
  perform set_config('request.jwt.claims',jsonb_build_object('sub',farmer,'session_id',fs,'is_anonymous',false)::text,true);
  if not exists(select 1 from jsonb_array_elements(public.cw_bulletins('list','{}')->'items') x
    where x->>'id'=bulletin::text and x->>'is_archived'='true') then
    raise exception 'Archived advisory missing from Farmer archive'; end if;
  reset role;
end;
$qa$;
rollback;
select 'Passed case lifecycle, clarification replay, structured findings, scoped analytics, inbox, preferences, quiet-hours retirement, reviewed advisories and support. All fixture rows and delivery jobs rolled back.' as verification;
