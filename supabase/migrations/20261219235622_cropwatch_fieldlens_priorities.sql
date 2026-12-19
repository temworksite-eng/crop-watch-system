begin;

-- One consistent, server-only snapshot across all current assignments. A failed
-- source fails the read instead of silently returning an incomplete work list.
create function cropwatch_private.daily_priorities(p_actor uuid, p_session uuid, bucket text, page_no int,
  visits boolean, checks boolean, plans boolean, replies boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role='technician')
  then raise insufficient_privilege; end if;
  if (bucket in ('action','waiting') and page_no between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;

  return (with eligible as materialized (
    select i.id, i.reference_number as ref, i.farmer_id, i.status, a.assigned_at
    from public.assignments a join public.incidents i on i.id=a.incident_id
    join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
    where a.technician_id=p_actor and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
  ), rounds as (
    -- Only the newest exchange can create work. Never reach through a later
    -- clarification, transfer, or request to surface an earlier reply.
    select x.id, x.status, x.farmer_id, a.*, row_number() over (
      partition by x.id order by a.created_at desc,a.action_id desc) as seq
    from eligible x cross join lateral (
      select h.id as action_id,h.actor_id,h.created_at,
        h.action_type='request_info' and h.actor_role='technician' and h.actor_id=p_actor
          and h.visibility='farmer' and h.status_before='Under Investigation'
          and h.status_after='Needs More Information' and btrim(h.message)<>'' as question,
        h.action_type='clarify' and h.actor_role='farmer' and h.actor_id=x.farmer_id
          and h.visibility='farmer' and h.status_before='Needs More Information'
          and h.status_after='Under Investigation' as answer
      from public.case_actions h where h.incident_id=x.id and h.created_at>=x.assigned_at
        and h.action_type in ('request_info','clarify')
      order by h.created_at desc,h.id desc limit 2
    ) a where replies and x.status in ('Under Investigation','Needs More Information')
  ), tasks(id,code,due,stamp) as (
    select x.id, case when r.action='share' then 'updateDue'
      when r.progress in ('help','worse') then r.progress else 'review' end,
      case when r.action='share' then r.due end, r.recorded_at
    from eligible x cross join lateral (
      select e.action,e.progress,e.due,e.recorded_at,e.assigned_at,e.technician_id,e.actor_id
      from cropwatch_private.recovery_events e where e.incident_id=x.id order by revision desc limit 1
    ) r where plans and r.technician_id=p_actor and r.assigned_at=x.assigned_at
      and ((r.action='share' and r.actor_id=p_actor) or (r.action='update' and r.actor_id=x.farmer_id))
    union all
    select x.id, case v.state when 'requested' then 'reschedule' when 'proposed' then 'confirm'
      when 'completed' then 'record' else 'visit' end,
      case when v.state<>'requested' then v.visit_day end,v.updated_at
    from eligible x join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=p_actor
    where visits and (v.state in ('requested','confirmed','proposed') or
      (checks and v.state='completed' and v.visit_day>=greatest(today-30,(x.assigned_at at time zone 'Asia/Manila')::date)
        and not exists(select from cropwatch_private.fieldlens_investigations c
          where c.incident_id=x.id and c.assigned_at=x.assigned_at and c.technician_id=p_actor and c.observed_on=v.visit_day)))
    union all
    select x.id,'check',c.due_on,c.recorded_at from eligible x
    join cropwatch_private.fieldlens_investigations c on c.incident_id=x.id
      and c.assigned_at=x.assigned_at and c.technician_id=p_actor
    where checks and c.finished_at is null and c.due_on is not null
    union all
    select r.id,case when r.question then 'answerDue' else 'reply' end,null,r.created_at
    from rounds r left join rounds q on r.id=q.id and q.seq=2
    where r.seq=1 and ((r.question and r.status='Needs More Information') or
      (r.answer and r.status='Under Investigation' and q.question and r.created_at>q.created_at))
  ), ranked as (
    select id,code,due,stamp,case
      when code in ('help','worse') then 1
      when code in ('confirm','answerDue','updateDue') then 6
      when due<today then 2 when due=today then 3 when due is null then 4 else 5 end as priority
    from tasks
  ), grouped as (
    -- Multiple outstanding checks with the same due day share a link and count.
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

create function public.cw_fieldlens_priorities(p_actor uuid,p_session uuid,bucket text,page_no int,
  visits boolean,checks boolean,plans boolean,replies boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.daily_priorities(p_actor,p_session,bucket,page_no,visits,checks,plans,replies);
$$;
revoke all on function cropwatch_private.daily_priorities(uuid,uuid,text,int,boolean,boolean,boolean,boolean),
  public.cw_fieldlens_priorities(uuid,uuid,text,int,boolean,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.daily_priorities(uuid,uuid,text,int,boolean,boolean,boolean,boolean),
  public.cw_fieldlens_priorities(uuid,uuid,text,int,boolean,boolean,boolean,boolean) to service_role;
commit;
