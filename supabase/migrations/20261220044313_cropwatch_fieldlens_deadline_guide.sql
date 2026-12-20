begin;

-- A caller can compare only an acknowledged, actionable follow-up.
-- Read other commitments in one snapshot, without reserving time.
create function cropwatch_private.fieldlens_deadline_guide(p_actor uuid,p_session uuid,p_case uuid,
  checks boolean,plans boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  result jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or cropwatch_private.user_reads_case(p_actor,p_case) is not true
  then raise insufficient_privilege; end if;

  with target as materialized (
    select r.technician_id,r.visit_revision,r.feedback_revision,r.revision,p.role::text as who,
      case when p.role='technician' then today else r.due end as first_day,
      case when p.role='technician' then today+30 else r.due end as last_day
    from cropwatch_private.visit_resolution_cases r join public.profiles p on p.id=p_actor and p.active
    where r.id=p_case and (
      (p.role='technician' and r.technician_id=p_actor and r.stage in ('open','planned','reopened'))
      or (r.stage='planned' and (p.role='administrator' or (p.role='farmer' and r.farmer_id=p_actor)))
    )
  ), eligible as materialized (
    select i.id,a.technician_id as tech,a.assigned_at,g.who
    from target g join public.incidents i on true join public.assignments a on a.incident_id=i.id
    join public.profiles t on t.id=a.technician_id and t.role='technician' and t.active
    join public.profiles f on f.id=i.farmer_id and f.role='farmer' and f.active
    where i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and (case when g.who='farmer' then i.farmer_id=p_actor else a.technician_id=g.technician_id end)
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
      and cropwatch_private.user_reads_case(p_actor,i.id)
  ), tasks(kind,due) as (
    select v.state::text,v.visit_day from eligible x
    join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.tech
    where v.state in ('confirmed','proposed')
    union all
    select 'checks',c.due_on from eligible x
    join cropwatch_private.fieldlens_investigations c on c.incident_id=x.id
      and c.assigned_at=x.assigned_at and c.technician_id=x.tech
    where checks and x.who<>'farmer' and c.finished_at is null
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
      count(*) filter(where kind='checks') as checks_due,
      count(*) filter(where kind='plans') as plans_due,
      count(*) filter(where kind='followups') as followups
    from tasks cross join target where due between first_day and last_day group by due
  )
  select jsonb_build_object('today',today,'asOf',now(),'role',who,'visitRevision',visit_revision,
    'feedbackRevision',feedback_revision,'revision',revision,
    'days',(select jsonb_agg(jsonb_build_object('date',first_day+d,
      'confirmed',coalesce(confirmed,0),'proposed',coalesce(proposed,0),
      'checks',coalesce(checks_due,0),'plans',coalesce(plans_due,0),'followups',coalesce(followups,0)) order by d)
      from generate_series(0,last_day-first_day) d left join totals on due=first_day+d))
  into result from target;
  if result is null then raise insufficient_privilege; end if;
  return result;
end; $$;

create function public.cw_fieldlens_deadline_guide(p_actor uuid,p_session uuid,p_case uuid,
  checks boolean,plans boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_deadline_guide(p_actor,p_session,p_case,checks,plans);
$$;
revoke all on function cropwatch_private.fieldlens_deadline_guide(uuid,uuid,uuid,boolean,boolean),
  public.cw_fieldlens_deadline_guide(uuid,uuid,uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_deadline_guide(uuid,uuid,uuid,boolean,boolean),
  public.cw_fieldlens_deadline_guide(uuid,uuid,uuid,boolean,boolean) to service_role;
commit;
