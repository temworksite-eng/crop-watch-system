begin;

-- Phase 25 across a farmer's own reports, including questions from the office
-- before assignment. Never consult enrollment, study arms, messages or media.
create function cropwatch_private.farmer_actions(p_actor uuid,p_session uuid,bucket text,page_no int,
  visits boolean,plans boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role='farmer')
  then raise insufficient_privilege; end if;
  if (bucket in ('action','waiting') and page_no between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;

  return (with eligible as materialized (
    select i.id,i.reference_number as ref,i.crop,i.status,i.updated_at,t.id as technician,a.assigned_at
    from public.incidents i left join public.assignments a on a.incident_id=i.id
    left join public.profiles t on t.id=a.technician_id and t.active and t.role='technician'
    where i.farmer_id=p_actor and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
  ), tasks(id,code,due,stamp) as (
    select id,'question',null::date,updated_at from eligible where status='Needs More Information'
    union all
    select x.id,case when v.state='requested' then 'newDate' when v.visit_day<today then 'missed'
      when v.state='confirmed' then 'confirmed' else 'proposal' end,
      case when v.state<>'requested' then v.visit_day end,v.updated_at
    from eligible x join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.technician
    where visits and v.state in ('proposed','confirmed','requested')
    union all
    -- Read the latest revision first. A finish, withdrawal or transfer
    -- invalidates older tasks, even on reassignment to the same technician.
    select x.id,case when r.action='share' then r.task else 'submitted' end,
      case when r.action='share' then r.due end,r.recorded_at
    from eligible x cross join lateral (
      select e.action,e.task,e.due,e.recorded_at,e.assigned_at,e.technician_id,e.actor_id
      from cropwatch_private.recovery_events e where e.incident_id=x.id order by revision desc limit 1
    ) r where plans and r.technician_id=x.technician and r.assigned_at=x.assigned_at
      and ((r.action='share' and r.actor_id=x.technician) or (r.action='update' and r.actor_id=p_actor))
  ), ranked as (
    select *,case when code='question' then 1 when code in ('confirmed','newDate','submitted') then 3
      else 2 end as priority from tasks
  ), ordered as (
    select *,row_number() over(partition by id order by priority,due nulls last,stamp,code) as pos from ranked
  ), heads as (
    select *,case when priority=3 then 'waiting' else 'action' end as tab from ordered where pos=1
  ), page as (
    select * from heads where tab=bucket order by priority,due nulls last,stamp,id limit 15 offset (page_no-1)*15
  ), cards as (
    select p.id,x.ref,x.crop,p.priority,p.due,p.stamp,
      jsonb_agg(jsonb_build_object('code',o.code,'date',o.due) order by o.pos) as reasons
    from page p join eligible x using(id) join ordered o using(id)
    group by p.id,x.ref,x.crop,p.priority,p.due,p.stamp
  )
  select jsonb_build_object('today',today,'asOf',now(),'page',page_no,
    'counts',(select jsonb_build_object('action',count(*) filter(where tab='action'),
      'waiting',count(*) filter(where tab='waiting')) from heads),
    'items',coalesce((select jsonb_agg(jsonb_build_object('id',id,'ref',ref,'crop',crop,'reasons',reasons)
      order by priority,due nulls last,stamp,id) from cards),'[]'::jsonb)));
end; $$;

create function public.cw_fieldlens_farmer_actions(p_actor uuid,p_session uuid,bucket text,page_no int,
  visits boolean,plans boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.farmer_actions(p_actor,p_session,bucket,page_no,visits,plans);
$$;
revoke all on function cropwatch_private.farmer_actions(uuid,uuid,text,int,boolean,boolean),
  public.cw_fieldlens_farmer_actions(uuid,uuid,text,int,boolean,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.farmer_actions(uuid,uuid,text,int,boolean,boolean),
  public.cw_fieldlens_farmer_actions(uuid,uuid,text,int,boolean,boolean) to service_role;
commit;
