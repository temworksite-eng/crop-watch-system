-- Isolated authorization and case tests. Test rows and queued events are rolled back.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';
do $qa$
declare
  farmer uuid:=gen_random_uuid(); other_farmer uuid:=gen_random_uuid();
  admin uuid:=gen_random_uuid(); technician uuid:=gen_random_uuid(); replacement uuid:=gen_random_uuid();
  farmer_session uuid:=gen_random_uuid(); other_session uuid:=gen_random_uuid();
  technician_session uuid:=gen_random_uuid(); replacement_session uuid:=gen_random_uuid();
  submission uuid:=gen_random_uuid(); report uuid; replay uuid; media uuid; path text;
  person uuid; reused boolean; internal_action uuid;
begin
  foreach person in array array[farmer,other_farmer,admin,technician,replacement] loop
    insert into auth.users(id,raw_user_meta_data,is_anonymous)
      values(person,jsonb_build_object('full_name','CropWatch isolated QA','contact_phone','+12025550101','role','administrator'),false);
    if (select role from public.profiles where id=person) is distinct from 'farmer' then
      raise exception 'Self-registration did not default to Farmer';
    end if;
  end loop;
  update public.profiles set role='administrator' where id=admin;
  update public.profiles set role='technician' where id in (technician,replacement);
  insert into auth.sessions(id,user_id) values
    (farmer_session,farmer),(other_session,other_farmer),
    (technician_session,technician),(replacement_session,replacement);
  set local role service_role;
  select m.id,m.object_path into media,path from public.cw_stage_media(
    farmer,submission,null,repeat('b',64),'Isolated QA evidence','image/webp',100,null) m;
  insert into storage.objects(bucket_id,name) values('cropwatch-case-media',path);
  select r.id into report from public.cw_submit_report_with_attachments(
    farmer,submission,repeat('a',64),null::smallint,'Isolated QA rice',current_date,'Not sure',
    'Isolated authorization test that is rolled back.',
    '{"municipality_code":"1630400000","barangay_code":"1630400007","barangay_name":"Ampayon"}'::jsonb,
    '[]'::jsonb,array[media]) r;
  select r.id,r.replayed into replay,reused from public.cw_submit_report_with_attachments(
    farmer,submission,repeat('a',64),null::smallint,'Isolated QA rice',current_date,'Not sure',
    'Isolated authorization test that is rolled back.',
    '{"municipality_code":"1630400000","barangay_code":"1630400007","barangay_name":"Ampayon"}'::jsonb,
    '[]'::jsonb,array[media]) r;
  if replay is distinct from report or not reused then raise exception 'Report replay duplicated or lost its receipt'; end if;
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('c',64),'review',null,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('d',64),'assign',technician,null,null,null,'{}'::uuid[]);
  perform public.cw_case_action(technician,report,gen_random_uuid(),repeat('e',64),'investigate',null,null,null,null,'{}'::uuid[]);
  select action_id into internal_action from public.cw_case_action(
    technician,report,gen_random_uuid(),repeat('f',64),'assessment',null,'Isolated staff-only note.',null,null,'{}'::uuid[]);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',farmer,'session_id',farmer_session,'is_anonymous',false)::text,true);
  set local role authenticated;
  if (select count(*) from public.incidents where id=report)<>1 then raise exception 'Farmer cannot read own case'; end if;
  if (select count(*) from public.case_attachments where id=media)<>1 then raise exception 'Farmer lost own evidence metadata'; end if;
  if exists(select 1 from public.case_actions where id=internal_action) then raise exception 'Farmer can read internal assessment'; end if;
  begin
    perform public.cw_set_field_preference('sensors',true);
    raise exception 'Farmer obtained Administrator operation';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.cw_case_action(farmer,report,gen_random_uuid(),repeat('1',64),'review',null,null,null,null,'{}'::uuid[]);
    raise exception 'Farmer obtained server-only mutation';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',other_farmer,'session_id',other_session,'is_anonymous',false)::text,true);
  if exists(select 1 from public.incidents where id=report) or exists(select 1 from public.case_attachments where id=media) then
    raise exception 'Unrelated Farmer can read case or media';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',technician,'session_id',technician_session,'is_anonymous',false)::text,true);
  if (select count(*) from public.incidents where id=report)<>1 then raise exception 'Assigned Technician cannot read case'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',replacement,'session_id',replacement_session,'is_anonymous',false)::text,true);
  if exists(select 1 from public.incidents where id=report) then raise exception 'Unassigned Technician can read case'; end if;
  reset role;
  set local role service_role;
  perform public.cw_case_action(admin,report,gen_random_uuid(),repeat('2',64),'transfer',replacement,
    'Isolated reassignment for access verification.',null,null,'{}'::uuid[]);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',technician,'session_id',technician_session,'is_anonymous',false)::text,true);
  set local role authenticated;
  if exists(select 1 from public.incidents where id=report) or exists(select 1 from public.case_attachments where id=media) then
    raise exception 'Transferred Technician retained case or media';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',replacement,'session_id',replacement_session,'is_anonymous',false)::text,true);
  if (select count(*) from public.incidents where id=report)<>1 then raise exception 'Replacement Technician cannot read case'; end if;
  reset role;
  delete from auth.sessions where id=replacement_session;
  set local role authenticated;
  if exists(select 1 from public.incidents where id=report) then raise exception 'Revoked session retained case'; end if;
  reset role;
end;
$qa$;
rollback;
select 'Passed hosted report replay, Farmer ownership, private metadata, internal visibility, role guards, assignment, reassignment and session revocation. Test rows rolled back.' as verification;
