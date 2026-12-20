begin;

-- Office follow-up is a live case list. No study, staff ranking, contact
-- details, messages, observations or media are part of this snapshot.
create function cropwatch_private.admin_desk(p_actor uuid,p_session uuid,bucket text,page_no int,
  visits boolean,checks boolean,plans boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role='administrator')
  then raise insufficient_privilege; end if;
  if (bucket in ('action','waiting') and page_no between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;

  return (with eligible as materialized (
    select i.id,i.reference_number as ref,i.farmer_id,i.status,i.updated_at,
      a.technician_id as assigned,t.id as tech,a.assigned_at
    from public.incidents i
    join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
    left join public.assignments a on a.incident_id=i.id
    left join public.profiles t on t.id=a.technician_id and t.active and t.role='technician'
    where i.status in ('Submitted','Under Review','Assigned','Under Investigation','Needs More Information','Verified')
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
      and cropwatch_private.user_reads_case(p_actor,i.id)
  ), current_cases as (
    select * from eligible where tech is not null and status not in ('Submitted','Under Review')
  ), tasks(id,code,due,stamp) as (
    select id,case status when 'Submitted' then 'intake' when 'Under Review' then 'assign'
      else 'transfer' end,null::date,updated_at
    from eligible where status in ('Submitted','Under Review') or (assigned is not null and tech is null)
    union all
    select x.id,case when r.action='share' then 'updateDue'
      when r.progress in ('help','worse') then r.progress else 'review' end,
      case when r.action='share' then r.due end,r.recorded_at
    from current_cases x cross join lateral (
      -- Check ownership after choosing the latest revision. Never resurrect
      -- a finished, withdrawn or superseded plan.
      select e.action,e.progress,e.due,e.recorded_at,e.assigned_at,e.technician_id,e.actor_id
      from cropwatch_private.recovery_events e where e.incident_id=x.id order by revision desc limit 1
    ) r where plans and r.technician_id=x.tech and r.assigned_at=x.assigned_at
      and ((r.action='share' and r.actor_id=x.tech and r.due<=today+7)
        or (r.action='update' and r.actor_id=x.farmer_id))
    union all
    select x.id,case v.state when 'requested' then 'reschedule' when 'proposed' then 'proposal'
      when 'completed' then 'record' else 'visit' end,
      case when v.state<>'requested' then v.visit_day end,v.updated_at
    from current_cases x join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.tech
    where visits and (v.state='requested' or (v.state in ('confirmed','proposed') and v.visit_day<=today+7) or
      (checks and v.state='completed' and v.visit_day between greatest(today-30,(x.assigned_at at time zone 'Asia/Manila')::date) and today
        and not exists(select from cropwatch_private.fieldlens_investigations c
          where c.incident_id=x.id and c.assigned_at=x.assigned_at and c.technician_id=x.tech and c.observed_on=v.visit_day)))
    union all
    select x.id,'check',c.due_on,c.recorded_at from current_cases x
    join cropwatch_private.fieldlens_investigations c on c.incident_id=x.id
      and c.assigned_at=x.assigned_at and c.technician_id=x.tech
    where checks and c.finished_at is null and c.due_on<=today+7
  ), ranked as (
    select *,case when code in ('help','worse') then 1 when code='transfer' then 2
      when due<today then 3 when due=today then 4 when due is null then 5 else 6 end as priority
    from tasks
  ), grouped as (
    select id,code,due,priority,min(stamp) as stamp,count(*) as n
    from ranked group by id,code,due,priority
  ), ordered as (
    select *,row_number() over(partition by id order by priority,due nulls last,stamp,code) as pos from grouped
  ), heads as (
    select *,case when priority=6 then 'waiting' else 'action' end as tab from ordered where pos=1
  ), page as (
    select * from heads where tab=bucket order by priority,due nulls last,stamp,id limit 15 offset (page_no-1)*15
  ), cards as (
    select p.id,x.ref,p.priority,p.due,p.stamp,
      jsonb_agg(jsonb_build_object('code',o.code,'date',o.due,'count',o.n) order by o.pos) as reasons
    from page p join eligible x using(id) join ordered o using(id)
    group by p.id,x.ref,p.priority,p.due,p.stamp
  )
  select jsonb_build_object('today',today,'asOf',now(),'page',page_no,
    'counts',(select jsonb_build_object('action',count(*) filter(where tab='action'),
      'waiting',count(*) filter(where tab='waiting')) from heads),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'ref',ref,'reasons',reasons)
      order by priority,due nulls last,stamp,id) from cards),'[]'::jsonb)));
end; $$;

create function public.cw_fieldlens_admin_desk(p_actor uuid,p_session uuid,bucket text,page_no int,
  visits boolean,checks boolean,plans boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.admin_desk(p_actor,p_session,bucket,page_no,visits,checks,plans);
$$;
revoke all on function cropwatch_private.admin_desk(uuid,uuid,text,int,boolean,boolean,boolean),
  public.cw_fieldlens_admin_desk(uuid,uuid,text,int,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.admin_desk(uuid,uuid,text,int,boolean,boolean,boolean),
  public.cw_fieldlens_admin_desk(uuid,uuid,text,int,boolean,boolean,boolean) to service_role;
commit;
