begin;

-- Farmer-only workload for the Phase 39 picker. A single snapshot binds all
-- counts to the active assignment, plan and latest request. No reservations.
create function cropwatch_private.fieldlens_preferred_dates(
  p_actor uuid,p_session uuid,p_case uuid,plans boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Manila')::date;
  result jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or cropwatch_private.user_reads_case(p_actor,p_case) is not true
    or not exists(select from public.profiles where id=p_actor and active and role='farmer')
  then raise insufficient_privilege; end if;

  with target as (
    select r.visit_revision,r.feedback_revision,r.revision,r.due,coalesce(d.revision,0) request_revision
    from cropwatch_private.visit_resolution_cases r
    left join cropwatch_private.visit_date_requests d on d.incident_id=r.id
      and d.visit_revision=r.visit_revision and d.feedback_revision=r.feedback_revision
      and d.plan_revision=r.revision
    where r.id=p_case and r.stage='planned' and r.farmer_id=p_actor
  ), eligible as materialized (
    select i.id,a.technician_id as tech,a.assigned_at
    from public.incidents i join public.assignments a on a.incident_id=i.id
    join public.profiles t on t.id=a.technician_id and t.role='technician' and t.active
    join public.profiles f on f.id=i.farmer_id and f.role='farmer' and f.active
    where i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and i.farmer_id=p_actor
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
      and cropwatch_private.user_reads_case(p_actor,i.id)
  ), tasks(kind,due) as (
    select v.state::text,v.visit_day from eligible x
    join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.tech
    where v.state in ('confirmed','proposed')
    union all
    select 'plans',r.due from eligible x cross join lateral (
      select e.action,e.due,e.assigned_at,e.technician_id,e.actor_id
      from cropwatch_private.recovery_events e where e.incident_id=x.id order by revision desc limit 1
    ) r where plans and r.technician_id=x.tech and r.assigned_at=x.assigned_at
      and r.action='share' and r.actor_id=x.tech
    union all
    select 'followups',r.due from eligible x
    join cropwatch_private.visit_resolution_cases r on r.id=x.id
    where r.stage='planned' and r.id<>p_case
  ), totals as (
    select due,count(*) filter(where kind='confirmed') as confirmed,
      count(*) filter(where kind='proposed') as proposed,
      count(*) filter(where kind='plans') as plans_due,
      count(*) filter(where kind='followups') as followups
    from tasks where due between today and today+30 group by due
  )
  select jsonb_build_object('today',today,'asOf',now(),'role','farmer','visitRevision',visit_revision,
    'feedbackRevision',feedback_revision,'revision',revision,'requestRevision',request_revision,'due',due,
    'days',(select jsonb_agg(jsonb_build_object('date',today+d,
      'confirmed',coalesce(confirmed,0),'proposed',coalesce(proposed,0),
      'checks',0,'plans',coalesce(plans_due,0),'followups',coalesce(followups,0)) order by d)
      from generate_series(0,30) d left join totals on due=today+d))
  into result from target;
  if result is null then raise insufficient_privilege; end if;
  return result;
end; $$;

create function public.cw_fieldlens_preferred_dates(
  p_actor uuid,p_session uuid,p_case uuid,plans boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_preferred_dates(p_actor,p_session,p_case,plans);
$$;
revoke all on function cropwatch_private.fieldlens_preferred_dates(uuid,uuid,uuid,boolean),
  public.cw_fieldlens_preferred_dates(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_preferred_dates(uuid,uuid,uuid,boolean),
  public.cw_fieldlens_preferred_dates(uuid,uuid,uuid,boolean) to service_role;
commit;
