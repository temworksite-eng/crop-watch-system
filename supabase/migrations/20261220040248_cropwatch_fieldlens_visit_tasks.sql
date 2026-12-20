begin;

-- One live task per eligible concern. Both sources already enforce the
-- original assignment, visit revision, active profiles and study exclusions.
create function cropwatch_private.fieldlens_visit_tasks(
  p_actor uuid,p_session uuid,p_role text,p_filter text,p_page int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role::text=p_role
      and p_role in ('farmer','technician','administrator'))
  then raise insufficient_privilege; end if;
  if (p_filter in ('all','technician','farmer') and p_page between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;
  return (with requests as (
    select id,ref,crop,farmer_id,technician_id,visit_day,'pending' as stage,null::date as due,submitted as updated
    from cropwatch_private.completed_visit_feedback
    where acknowledged is null and response in ('follow_up','wrong_date','not_visited')
    union all
    select id,ref,crop,farmer_id,technician_id,visit_day,stage,
      case when stage='planned' then due end,updated
    from cropwatch_private.visit_resolution_cases where stage in ('open','planned','reported','reopened')
  ), visible as materialized (
    select id,ref,crop,visit_day,stage,due,updated,
      case when stage='reported' then 'farmer' else 'technician' end as responsible,
      case when p_role='farmer' and stage='reported' then 0
        when due<today then 1 when due=today then 2 when stage='reopened' then 3
        when stage='pending' then 4 when stage='open' then 5 when stage='planned' then 6
        else 7 end as priority
    from requests
    where (p_role='administrator' or (p_role='technician' and technician_id=p_actor)
      or (p_role='farmer' and farmer_id=p_actor))
      and cropwatch_private.user_reads_case(p_actor,id)
  ), rows as (
    select * from visible where p_filter='all' or responsible=p_filter
    order by priority,due,updated,id limit 15 offset (p_page-1)*15
  )
  select jsonb_build_object('role',p_role,'filter',p_filter,'page',p_page,'asOf',now(),'today',today,
    'counts',(select jsonb_build_object('all',count(*),
      'farmer',count(*) filter(where responsible='farmer'),
      'technician',count(*) filter(where responsible='technician'),
      'overdue',count(*) filter(where due<today)) from visible),
    'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'ref',ref,'day',visit_day,'stage',stage,'due',due)
      || case when p_role='farmer' then jsonb_build_object('crop',crop) else '{}'::jsonb end
      order by priority,due,updated,id),'[]'::jsonb)) from rows);
end; $$;

create function public.cw_fieldlens_visit_tasks(
  p_actor uuid,p_session uuid,p_role text,p_filter text,p_page int)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_tasks(p_actor,p_session,p_role,p_filter,p_page);
$$;
revoke all on function cropwatch_private.fieldlens_visit_tasks(uuid,uuid,text,text,int),
  public.cw_fieldlens_visit_tasks(uuid,uuid,text,text,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_tasks(uuid,uuid,text,text,int),
  public.cw_fieldlens_visit_tasks(uuid,uuid,text,text,int) to service_role;

commit;
