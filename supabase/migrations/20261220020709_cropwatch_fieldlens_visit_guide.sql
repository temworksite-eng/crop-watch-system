begin;

-- Count only other visits in the caller's permitted schedule. Never expose a
-- technician's other bookings to a farmer, including through recommended dates.
create function cropwatch_private.fieldlens_visit_guide(p_actor uuid,p_session uuid,p_case uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  result jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not cropwatch_private.user_reads_case(p_actor,p_case)
  then raise insufficient_privilege; end if;

  with eligible as not materialized (
    select i.id,i.farmer_id,a.technician_id,a.assigned_at
    from public.incidents i join public.assignments a on a.incident_id=i.id
    join public.profiles t on t.id=a.technician_id and t.role='technician' and t.active
    join public.profiles f on f.id=i.farmer_id and f.role='farmer' and f.active
    where i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
      and lower(btrim(i.crop,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
  ), target as (
    select x.technician_id,p.role::text as who,coalesce(v.revision,0) as revision
    from eligible x join public.profiles p on p.id=p_actor and p.active
    left join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
    where x.id=p_case and v.state is distinct from 'completed' and (
      (p.role='technician' and x.technician_id=p_actor)
      or (v.assignment_time=x.assigned_at and v.technician_id=x.technician_id and (
        (p.role='farmer' and x.farmer_id=p_actor and v.state in ('confirmed','proposed'))
        or (p.role='administrator' and v.state in ('confirmed','proposed','requested'))
      ))
    )
  ), booked as (
    select v.visit_day,count(*) filter (where v.state='confirmed') as confirmed,
      count(*) filter (where v.state='proposed') as proposed
    from target t join eligible x on (case when t.who='farmer' then x.farmer_id=p_actor
      else x.technician_id=t.technician_id end)
    join cropwatch_private.fieldlens_visits v on v.incident_id=x.id
      and v.assignment_time=x.assigned_at and v.technician_id=x.technician_id
    where x.id<>p_case and v.state in ('confirmed','proposed') and v.visit_day between today and today+30
      and cropwatch_private.user_reads_case(p_actor,x.id)
    group by v.visit_day
  )
  select jsonb_build_object('today',today,'asOf',now(),'revision',revision,'role',who,
    'days',(select jsonb_agg(jsonb_build_object('date',today+d,'confirmed',coalesce(b.confirmed,0),
      'proposed',coalesce(b.proposed,0)) order by d)
      from generate_series(0,30) d left join booked b on b.visit_day=today+d))
  into result from target;
  if result is null then raise insufficient_privilege; end if;
  return result;
end; $$;

create function public.cw_fieldlens_visit_guide(p_actor uuid,p_session uuid,p_case uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_guide(p_actor,p_session,p_case);
$$;
revoke all on function cropwatch_private.fieldlens_visit_guide(uuid,uuid,uuid),
  public.cw_fieldlens_visit_guide(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_guide(uuid,uuid,uuid),
  public.cw_fieldlens_visit_guide(uuid,uuid,uuid) to service_role;
commit;
