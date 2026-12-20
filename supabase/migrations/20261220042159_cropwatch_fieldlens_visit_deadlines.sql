begin;

-- A separate function preserves the Phase 30 contract for older apps.
-- Filter and group before paging so a deadline and an existing task on the
-- same report and day share a card. Nothing is copied into a task table.
create function cropwatch_private.fieldlens_visit_deadlines(p_actor uuid,p_session uuid,p_role text,day_offset int,
  page_no int,only_deadlines boolean,checks boolean,plans boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role::text=p_role
      and p_role in ('farmer','technician','administrator'))
  then raise insufficient_privilege; end if;
  if (only_deadlines is not null and day_offset between -1 and 6 and page_no between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;

  return (with eligible as materialized (
    select i.id,i.reference_number as ref,a.technician_id as tech,a.assigned_at
    from public.incidents i join public.assignments a on a.incident_id=i.id
    join public.profiles t on t.id=a.technician_id and t.role='technician' and t.active
    join public.profiles f on f.id=i.farmer_id and f.role='farmer' and f.active
    where i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and (p_role='administrator' or (p_role='farmer' and i.farmer_id=p_actor)
        or (p_role='technician' and a.technician_id=p_actor))
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
      and cropwatch_private.user_reads_case(p_actor,i.id)
  ), tasks(id,code,due) as (
    select x.id,case
      when p_role='farmer' and v.visit_day<today then 'missed'
      when p_role='farmer' and v.state='confirmed' then 'confirmed'
      when v.state='confirmed' then 'visit'
      when p_role='technician' then 'confirm' else 'proposal' end,v.visit_day
    from eligible x join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.tech
    where not only_deadlines and v.state in ('confirmed','proposed') and v.visit_day<=today+6
    union all
    -- Staff-only follow-ups must never affect even the farmer's daily totals.
    select x.id,'check',c.due_on from eligible x
    join cropwatch_private.fieldlens_investigations c on c.incident_id=x.id
      and c.assigned_at=x.assigned_at and c.technician_id=x.tech
    where not only_deadlines and checks and p_role<>'farmer' and c.finished_at is null and c.due_on<=today+6
    union all
    select x.id,case when p_role='farmer' then r.task else 'updateDue' end,r.due
    from eligible x cross join lateral (
      select e.action,e.task,e.due,e.assigned_at,e.technician_id,e.actor_id
      from cropwatch_private.recovery_events e where e.incident_id=x.id order by revision desc limit 1
    ) r where not only_deadlines and plans and r.technician_id=x.tech and r.assigned_at=x.assigned_at
      and r.action='share' and r.actor_id=x.tech and r.due<=today+6
    union all
    -- Reuse the Phase 35 revision-aware view. Reported work waiting for
    -- farmer confirmation must never become an overdue technician task.
    select x.id,'visitDeadline',r.due
    from eligible x join cropwatch_private.visit_resolution_cases r on r.id=x.id
    where r.stage='planned' and r.due<=today+6
  ), grouped as (
    select id,code,due,greatest(-1,due-today) as slot,count(*) as n
    from tasks group by id,code,due
  ), heads as (
    select id,slot,min(due) as earliest from grouped group by id,slot
  ), page as (
    select id,earliest from heads where slot=day_offset
      order by earliest,id limit 15 offset (page_no-1)*15
  ), cards as (
    select p.id,x.ref,p.earliest,jsonb_agg(jsonb_build_object('code',g.code,'date',g.due,'count',g.n)
      order by g.due,g.code) as reasons
    from page p join eligible x using(id) join grouped g using(id)
    where g.slot=day_offset group by p.id,x.ref,p.earliest
  ), calendar as (
    select d, count(h.id) as n from generate_series(-1,6) d
      left join heads h on h.slot=d group by d
  )
  select jsonb_build_object('role',p_role,'onlyDeadlines',only_deadlines,
    'today',today,'asOf',now(),'page',page_no,'offset',day_offset,
    'days',(select jsonb_agg(jsonb_build_object('date',case when d>=0 then today+d end,
      'count',n) order by d) from calendar),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'ref',ref,'reasons',reasons)
      order by earliest,id) from cards),'[]'::jsonb)));
end; $$;

create function public.cw_fieldlens_visit_deadlines(p_actor uuid,p_session uuid,p_role text,day_offset int,
  page_no int,only_deadlines boolean,checks boolean,plans boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_deadlines(p_actor,p_session,p_role,day_offset,page_no,only_deadlines,checks,plans);
$$;
revoke all on function cropwatch_private.fieldlens_visit_deadlines(uuid,uuid,text,int,int,boolean,boolean,boolean),
  public.cw_fieldlens_visit_deadlines(uuid,uuid,text,int,int,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_deadlines(uuid,uuid,text,int,int,boolean,boolean,boolean),
  public.cw_fieldlens_visit_deadlines(uuid,uuid,text,int,int,boolean,boolean,boolean) to service_role;
commit;
