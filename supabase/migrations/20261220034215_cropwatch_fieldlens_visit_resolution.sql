begin;

-- One current response plan. Every edit to Phase 34 feedback invalidates
-- the previous plan, even if the farmer later selects the same concern.
create table cropwatch_private.fieldlens_visit_resolution (
  incident_id uuid primary key references cropwatch_private.fieldlens_visit_feedback(incident_id) on delete cascade,
  visit_revision int not null check (visit_revision>0),
  feedback_revision int not null check (feedback_revision>0),
  revision int not null check (revision>0),
  stage text not null check (stage in ('planned','reported','resolved','reopened')),
  step text not null check (step in ('contact','review','office')),
  due date not null,
  updated timestamptz not null
);
alter table cropwatch_private.fieldlens_visit_resolution enable row level security;
revoke all on cropwatch_private.fieldlens_visit_resolution from public,anon,authenticated;

-- Reuse the assignment, study and active-case restrictions of Phase 34.
create view cropwatch_private.visit_resolution_cases with (security_invoker=true) as
  select x.id,x.ref,x.crop,x.farmer_id,x.technician_id,x.visit_day,x.visit_revision,
    x.revision as feedback_revision,x.response,x.acknowledged,coalesce(h.revision,0) as revision,
    coalesce(h.stage,'open') as stage,h.step,h.due,coalesce(h.updated,x.acknowledged) as updated
  from cropwatch_private.completed_visit_feedback x
  left join cropwatch_private.fieldlens_visit_resolution h on h.incident_id=x.id
    and h.visit_revision=x.visit_revision and h.feedback_revision=x.revision
  where x.acknowledged is not null and x.response in ('follow_up','wrong_date','not_visited');
revoke all on cropwatch_private.visit_resolution_cases from public,anon,authenticated;

create function cropwatch_private.fieldlens_visit_resolution(p_actor uuid,p_session uuid,p_cases uuid[],
  p_action text,p_visit int,p_feedback int,p_revision int,p_step text,p_due date,p_page int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  v record;
  next_stage text;
  changed boolean:=false;
  today date:=(now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
  then raise insufficient_privilege; end if;
  select role::text into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('farmer','technician','administrator') then raise insufficient_privilege; end if;
  if p_action='list' then
    if (cardinality(p_cases) between 0 and 15) is not true or coalesce(array_ndims(p_cases),1)<>1
      or (p_page is not null and p_page not between 1 and 1000000)
    then raise invalid_parameter_value; end if;
    return (with visible as materialized (
      select x.*,case when x.stage='planned' and x.due<today then 0
        when x.stage in ('open','reopened') then 1 when x.stage='planned' then 2 else 3 end as priority
      from cropwatch_private.visit_resolution_cases x where cropwatch_private.user_reads_case(p_actor,x.id)
    ), rows as (
      select * from visible
      where case when p_page is null then id=any(p_cases) else stage<>'resolved' end
      order by priority,case when stage='planned' then due end,updated,id
      limit 15 offset (coalesce(p_page,1)-1)*15
    )
    select jsonb_build_object('today',today,'total',(select count(*) from visible where stage<>'resolved'),
      'overdue',(select count(*) from visible where priority=0),
      'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'day',visit_day,'response',response,
        'stage',stage,'step',step,'due',due) ||
        case when p_page is null then '{}'::jsonb else jsonb_build_object('ref',ref,'crop',crop) end
        order by priority,case when stage='planned' then due end,updated,id),'[]'::jsonb)) from rows);
  end if;

  if (cardinality(p_cases)=1 and array_ndims(p_cases)=1 and p_action in
      ('read','plan','report','resolve','reopen')) is not true or p_page is not null
  then raise invalid_parameter_value; end if;
  if not cropwatch_private.user_reads_case(p_actor,p_cases[1]) then raise insufficient_privilege; end if;
  if p_action<>'read' then
    if who<>(case when p_action in ('plan','report') then 'technician' else 'farmer' end)
    then raise insufficient_privilege; end if;
    if (p_visit>0 and p_feedback>0 and p_revision between 0 and 2147483646
      and case when p_action='plan' then p_step in ('contact','review','office') and p_due is not null
        else p_step is null and p_due is null end) is not true then raise invalid_parameter_value; end if;
    -- Serialize with Phase 34 before rechecking authorization and all revisions.
    perform 1 from public.incidents where id=p_cases[1] for update;
    perform 1 from public.assignments where incident_id=p_cases[1] for share;
    today:=(clock_timestamp() at time zone 'Asia/Manila')::date;
  end if;
  select * into v from cropwatch_private.visit_resolution_cases x where x.id=p_cases[1]
    and cropwatch_private.user_reads_case(p_actor,x.id)
    and (who='administrator' or (who='farmer' and x.farmer_id=p_actor) or (who='technician' and x.technician_id=p_actor));
  if not found then raise insufficient_privilege; end if;
  if p_action<>'read' then
    if p_visit<>v.visit_revision or p_feedback<>v.feedback_revision then raise sqlstate 'CW409'; end if;
    next_stage:=case p_action when 'plan' then 'planned' when 'report' then 'reported'
      when 'resolve' then 'resolved' else 'reopened' end;
    if v.revision<>p_revision then
      if v.revision<>p_revision+1 or v.stage<>next_stage or
        (p_action='plan' and (p_step<>v.step or p_due<>v.due)) then raise sqlstate 'CW409'; end if;
    else
      if (case p_action
        when 'plan' then v.stage in ('open','reopened','planned') and p_due between today and today+30
          and (v.stage<>'planned' or v.step<>p_step or v.due<>p_due)
        when 'report' then v.stage='planned'
        when 'resolve' then v.stage='reported'
        when 'reopen' then v.stage in ('reported','resolved')
      end) is not true then raise sqlstate 'CW409'; end if;
      insert into cropwatch_private.fieldlens_visit_resolution
        (incident_id,visit_revision,feedback_revision,revision,stage,step,due,updated)
      values(v.id,p_visit,p_feedback,p_revision+1,next_stage,coalesce(p_step,v.step),coalesce(p_due,v.due),clock_timestamp())
      on conflict (incident_id) do update set visit_revision=excluded.visit_revision,
        feedback_revision=excluded.feedback_revision,revision=excluded.revision,stage=excluded.stage,
        step=excluded.step,due=excluded.due,updated=excluded.updated;
      perform cropwatch_private.event_notice(case when who='farmer' then v.technician_id else v.farmer_id end,
        v.id,'visit-resolution:'||v.id||':'||p_visit||':'||p_feedback||':'||(p_revision+1),'field_visit',
        'Field visit update','Open the report to review the visit follow-up.');
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_visit_resolution',
        jsonb_build_object('incident_id',v.id,'visit_revision',p_visit,'feedback_revision',p_feedback,'revision',p_revision+1));
      changed:=true;
      select * into v from cropwatch_private.visit_resolution_cases where id=p_cases[1];
    end if;
  end if;
  return jsonb_build_object('day',v.visit_day,'visitRevision',v.visit_revision,'feedbackRevision',v.feedback_revision,
    'revision',v.revision,'stage',v.stage,'step',v.step,'due',v.due,'updated',v.updated,'today',today,'changed',changed);
end; $$;

create function public.cw_fieldlens_visit_resolution(p_actor uuid,p_session uuid,p_cases uuid[],
  p_action text,p_visit int,p_feedback int,p_revision int,p_step text,p_due date,p_page int)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_resolution(p_actor,p_session,p_cases,p_action,p_visit,p_feedback,p_revision,p_step,p_due,p_page);
$$;
revoke all on function cropwatch_private.fieldlens_visit_resolution(uuid,uuid,uuid[],text,int,int,int,text,date,int),
  public.cw_fieldlens_visit_resolution(uuid,uuid,uuid[],text,int,int,int,text,date,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_resolution(uuid,uuid,uuid[],text,int,int,int,text,date,int),
  public.cw_fieldlens_visit_resolution(uuid,uuid,uuid[],text,int,int,int,text,date,int) to service_role;
commit;
