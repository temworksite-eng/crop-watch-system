begin;

-- A single preference is bound to the exact visit, feedback and plan.
-- It never replaces the official deadline without a technician's confirmation.
create table cropwatch_private.visit_date_requests (
  incident_id uuid primary key references cropwatch_private.fieldlens_visit_resolution(incident_id) on delete cascade,
  visit_revision int not null check (visit_revision>0),
  feedback_revision int not null check (feedback_revision>0),
  plan_revision int not null check (plan_revision>0),
  revision int not null check (revision>0),
  state text not null check (state in ('pending','withdrawn','kept','accepted')),
  requested date,
  updated timestamptz not null,
  check ((state='withdrawn')=(requested is null))
);
alter table cropwatch_private.visit_date_requests enable row level security;
revoke all on cropwatch_private.visit_date_requests from public,anon,authenticated,service_role;
create policy no_direct_access on cropwatch_private.visit_date_requests as restrictive
  for all to public using (false) with check (false);

create function cropwatch_private.fieldlens_date_request(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  v record;
  pref cropwatch_private.visit_date_requests;
  today date;
  next_state text;
  changed boolean:=false;
  result jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or cropwatch_private.user_reads_case(p_actor,p_case) is not true
  then raise insufficient_privilege; end if;
  select role::text into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('administrator','farmer','technician') then raise insufficient_privilege; end if;
  if p_action is null or p_action not in ('read','request','withdraw','accept','keep')
    then raise invalid_parameter_value; end if;
  if p_action<>'read' then
    if who<>(case when p_action in ('request','withdraw') then 'farmer' else 'technician' end)
    then raise insufficient_privilege; end if;
    if (p_visit>0 and p_feedback>0 and p_plan>0 and p_revision between 0 and 2147483646
      and ((p_action='request')=(p_date is not null))) is not true then raise invalid_parameter_value; end if;
    -- Same lock order as the visit, feedback and plan functions.
    perform 1 from public.incidents where id=p_case for update;
    perform 1 from public.assignments where incident_id=p_case for share;
  end if;
  today:=(clock_timestamp() at time zone 'Asia/Manila')::date;
  select * into v from cropwatch_private.visit_resolution_cases x
    where x.id=p_case and x.stage='planned' and cropwatch_private.user_reads_case(p_actor,x.id)
    and (who='administrator' or (who='farmer' and x.farmer_id=p_actor)
      or (who='technician' and x.technician_id=p_actor));
  if not found then raise insufficient_privilege; end if;
  select * into pref from cropwatch_private.visit_date_requests
    where incident_id=p_case and visit_revision=v.visit_revision
      and feedback_revision=v.feedback_revision and plan_revision=v.revision;

  if p_action<>'read' then
    if p_visit<>v.visit_revision or p_feedback<>v.feedback_revision then raise sqlstate 'CW409'; end if;
    next_state:=case p_action when 'request' then 'pending' when 'withdraw' then 'withdrawn'
      when 'accept' then 'accepted' else 'kept' end;
    if coalesce(pref.revision,0)<>p_revision or v.revision<>p_plan then
      -- An exact retry reads the committed result without a second notice.
      if (pref.revision=p_revision+1 and pref.state=next_state
        and (p_action<>'request' or pref.requested=p_date)
        and v.revision::bigint=p_plan::bigint+case when p_action='accept' then 1 else 0 end) is not true
      then raise sqlstate 'CW409'; end if;
    else
      if (case when p_action='request' then p_date between today and today+30 and p_date<>v.due
          and (pref.state is distinct from 'pending' or pref.requested<>p_date)
        else pref.state='pending' end) is not true
      then raise sqlstate 'CW409'; end if;
      if p_action='accept' then
        if pref.requested not between today and today+30 or p_plan=2147483647 then raise sqlstate 'CW409'; end if;
        -- Phase 35 updates the real plan, writes the audit and alerts the farmer.
        result:=cropwatch_private.fieldlens_visit_resolution(p_actor,p_session,array[p_case],
          'plan',p_visit,p_feedback,p_plan,v.step,pref.requested,null);
        if (result->>'changed')::boolean is not true then raise sqlstate 'CW409'; end if;
        select * into v from cropwatch_private.visit_resolution_cases where id=p_case;
      else
        perform cropwatch_private.event_notice(case when who='farmer' then v.technician_id else v.farmer_id end,
          v.id,'visit-date:'||v.id||':'||p_visit||':'||p_feedback||':'||p_plan||':'||(p_revision+1),
          'field_visit','Field visit update','Open the report to review the visit follow-up.');
      end if;
      insert into cropwatch_private.visit_date_requests
        (incident_id,visit_revision,feedback_revision,plan_revision,revision,state,requested,updated)
      values(p_case,p_visit,p_feedback,v.revision,p_revision+1,next_state,
        case p_action when 'withdraw' then null when 'request' then p_date else pref.requested end,clock_timestamp())
      on conflict (incident_id) do update set visit_revision=excluded.visit_revision,
        feedback_revision=excluded.feedback_revision,plan_revision=excluded.plan_revision,
        revision=excluded.revision,state=excluded.state,requested=excluded.requested,updated=excluded.updated
      returning * into pref;
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_date_request',
        jsonb_build_object('incident_id',p_case,'visit_revision',p_visit,'feedback_revision',p_feedback,
          'plan_revision',v.revision,'revision',pref.revision));
      changed:=true;
    end if;
  end if;
  return jsonb_build_object('day',v.visit_day,'visitRevision',v.visit_revision,'feedbackRevision',v.feedback_revision,
    'revision',v.revision,'stage',v.stage,'step',v.step,'due',v.due,'updated',v.updated,'today',today,'changed',changed,
    'dateRequest',jsonb_build_object('state',coalesce(pref.state,'none'),'revision',coalesce(pref.revision,0),
      'date',pref.requested,'updated',pref.updated));
end; $$;

create function public.cw_fieldlens_date_request(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_date_request(p_actor,p_session,p_case,p_action,
    p_visit,p_feedback,p_plan,p_revision,p_date);
$$;
revoke all on function cropwatch_private.fieldlens_date_request(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_date_request(uuid,uuid,uuid,text,int,int,int,int,date) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_date_request(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_date_request(uuid,uuid,uuid,text,int,int,int,int,date) to service_role;
commit;
