begin;

-- Feedback describes the farmer's experience. It never changes the visit,
-- the investigation log, the recovery plan or the office decision.
create table cropwatch_private.fieldlens_visit_feedback (
  incident_id uuid primary key references cropwatch_private.fieldlens_visits(incident_id) on delete cascade,
  visit_revision int not null check (visit_revision>0),
  revision int not null check (revision>0),
  response text not null check (response in ('confirmed','follow_up','wrong_date','not_visited','withdraw')),
  submitted timestamptz not null,
  acknowledged timestamptz,
  check (acknowledged is null or response in ('follow_up','wrong_date','not_visited'))
);
alter table cropwatch_private.fieldlens_visit_feedback enable row level security;
revoke all on cropwatch_private.fieldlens_visit_feedback from public,anon,authenticated;
create index fieldlens_feedback_pending on cropwatch_private.fieldlens_visit_feedback(submitted,incident_id)
  where acknowledged is null and response in ('follow_up','wrong_date','not_visited');

-- Phase 7 keeps completed dates visible after transfers. Feedback is scoped
-- more narrowly to the original, still-current assignment and visit revision.
create view cropwatch_private.completed_visit_feedback with (security_invoker=true) as
  select i.id,i.reference_number::text as ref,i.crop::text as crop,i.farmer_id,a.technician_id,
    v.visit_day,v.revision as visit_revision,coalesce(h.revision,0) as revision,
    h.response,h.submitted,h.acknowledged
  from cropwatch_private.fieldlens_visits v
  join public.incidents i on i.id=v.incident_id
  join public.assignments a on a.incident_id=i.id and a.technician_id=v.technician_id and a.assigned_at=v.assignment_time
  join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
  join public.profiles t on t.id=a.technician_id and t.active and t.role='technician'
  left join cropwatch_private.fieldlens_visit_feedback h on h.incident_id=i.id and h.visit_revision=v.revision
  where v.state='completed' and v.visit_day<=(now() at time zone 'Asia/Manila')::date
    and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
    and lower(btrim(i.crop,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
      not in ('rice','palay','humay','');
revoke all on cropwatch_private.completed_visit_feedback from public,anon,authenticated;

create function cropwatch_private.fieldlens_visit_feedback(p_actor uuid,p_session uuid,p_cases uuid[],
  p_action text,p_visit int,p_revision int,p_page int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  v record;
  changed boolean:=false;
  ack boolean:=p_action='acknowledge';
  stamp timestamptz;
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
    -- Count all visible pending requests before paging. The ordinary schedule
    -- needs only status labels for its own completed rows.
    return (with pending as materialized (
      select x.id,x.submitted from cropwatch_private.completed_visit_feedback x
      where x.response in ('follow_up','wrong_date','not_visited') and x.acknowledged is null
        and cropwatch_private.user_reads_case(p_actor,x.id)
    ), chosen as (
      select id from pending where p_page is not null order by submitted,id
        limit 15 offset (coalesce(p_page,1)-1)*15
    ), rows as (
      select x.* from cropwatch_private.completed_visit_feedback x
      where case when p_page is null then x.id=any(p_cases) else x.id in (select id from chosen) end
        and x.response is not null and x.response<>'withdraw' and cropwatch_private.user_reads_case(p_actor,x.id)
    )
    select jsonb_build_object('total',(select count(*) from pending),'items',coalesce(jsonb_agg(
      jsonb_build_object('id',id,'day',visit_day,'response',response,'seen',acknowledged is not null)
      || case when p_page is null then '{}'::jsonb else jsonb_build_object('ref',ref,'crop',crop) end
      order by submitted,id),'[]'::jsonb)) from rows);
  end if;

  if (cardinality(p_cases)=1 and array_ndims(p_cases)=1 and p_action in
    ('read','confirmed','follow_up','wrong_date','not_visited','withdraw','acknowledge')) is not true
    or p_page is not null then raise invalid_parameter_value; end if;
  if not cropwatch_private.user_reads_case(p_actor,p_cases[1]) then raise insufficient_privilege; end if;
  if p_action<>'read' then
    if who<>(case when ack then 'technician' else 'farmer' end) then raise insufficient_privilege; end if;
    if (p_visit>0 and p_revision between 0 and 2147483646) is not true then raise invalid_parameter_value; end if;
    perform 1 from public.incidents where id=p_cases[1] for update;
    perform 1 from public.assignments where incident_id=p_cases[1] for share;
  end if;
  select * into v from cropwatch_private.completed_visit_feedback x where x.id=p_cases[1]
    and cropwatch_private.user_reads_case(p_actor,x.id)
    and (who='administrator' or (who='farmer' and x.farmer_id=p_actor) or (who='technician' and x.technician_id=p_actor));
  if not found then raise insufficient_privilege; end if;
  if p_action<>'read' then
    if v.visit_revision<>p_visit then raise sqlstate 'CW409'; end if;
    if v.revision<>p_revision then
      -- The immediately preceding identical action can be retried safely.
      if v.revision<>p_revision+1 or (ack and v.acknowledged is null)
        or (not ack and (v.response is distinct from p_action or v.acknowledged is not null))
      then raise sqlstate 'CW409'; end if;
    else
      stamp:=clock_timestamp();
      if ack then
        if v.acknowledged is not null or coalesce(v.response,'') not in ('follow_up','wrong_date','not_visited')
        then raise sqlstate 'CW409'; end if;
        update cropwatch_private.fieldlens_visit_feedback set acknowledged=stamp,revision=p_revision+1
          where incident_id=v.id;
      else
        if coalesce(v.response,'withdraw')=p_action then raise sqlstate 'CW409'; end if;
        insert into cropwatch_private.fieldlens_visit_feedback(incident_id,visit_revision,revision,response,submitted)
          values(v.id,p_visit,p_revision+1,p_action,stamp)
          on conflict (incident_id) do update set visit_revision=excluded.visit_revision,revision=excluded.revision,
            response=excluded.response,submitted=excluded.submitted,acknowledged=null;
      end if;
      perform cropwatch_private.event_notice(case when ack then v.farmer_id else v.technician_id end,
        v.id,'visit-feedback:'||v.id||':'||p_visit||':'||(p_revision+1),'field_visit',
        'Field visit update','Open the report to review feedback on the completed visit.');
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_visit_feedback',
        jsonb_build_object('incident_id',v.id,'visit_revision',p_visit,'revision',p_revision+1));
      changed:=true;
      select * into v from cropwatch_private.completed_visit_feedback where id=p_cases[1];
    end if;
  end if;
  return jsonb_build_object('day',v.visit_day,'visitRevision',v.visit_revision,'revision',v.revision,
    'response',v.response,'submitted',v.submitted,'acknowledged',v.acknowledged,'changed',changed);
end; $$;

create function public.cw_fieldlens_visit_feedback(p_actor uuid,p_session uuid,p_cases uuid[],
  p_action text,p_visit int,p_revision int,p_page int)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_feedback(p_actor,p_session,p_cases,p_action,p_visit,p_revision,p_page);
$$;
revoke all on function cropwatch_private.fieldlens_visit_feedback(uuid,uuid,uuid[],text,int,int,int),
  public.cw_fieldlens_visit_feedback(uuid,uuid,uuid[],text,int,int,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_feedback(uuid,uuid,uuid[],text,int,int,int),
  public.cw_fieldlens_visit_feedback(uuid,uuid,uuid[],text,int,int,int) to service_role;
commit;
