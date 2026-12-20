begin;

-- Keep the Phase 40 inbox intact for older apps. A decline is context only
-- for a later pending request on the same visit, feedback and plan.
create function cropwatch_private.fieldlens_replacement_requests(
  p_actor uuid,p_session uuid,p_role text,p_filter text,p_page int,p_case uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  today date:=(now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role::text=p_role
      and p_role in ('farmer','technician','administrator'))
  then raise insufficient_privilege; end if;
  if ((p_case is null and p_filter in ('pending','expired','decisions','replacements')
      and p_page between 1 and 1000000) or
      (p_case is not null and p_filter='context' and p_page=1)) is not true
  then raise invalid_parameter_value; end if;

  return (with visible as materialized (
    select v.id,v.ref,v.crop,v.due,r.requested,r.state,r.updated,
      v.visit_revision,v.feedback_revision,v.revision,r.revision as request_revision,s.suggested,s.declined_at
    from cropwatch_private.visit_resolution_cases v
    join cropwatch_private.visit_date_requests r on r.incident_id=v.id
      and r.visit_revision=v.visit_revision and r.feedback_revision=v.feedback_revision
      and r.plan_revision=v.revision
    left join cropwatch_private.visit_suggestion_replies s on r.state='pending'
      and s.incident_id=r.incident_id and s.visit_revision=r.visit_revision
      and s.feedback_revision=r.feedback_revision and s.plan_revision=r.plan_revision
      and s.request_revision<r.revision and s.declined_at<=r.updated and s.suggested<>v.due
    where (p_case is null or v.id=p_case) and v.stage='planned' and r.state in ('pending','kept','accepted')
      and (p_role='administrator' or (p_role='technician' and v.technician_id=p_actor)
        or (p_role='farmer' and v.farmer_id=p_actor))
      and cropwatch_private.user_reads_case(p_actor,v.id)
  ), ranked as (
    select *,case when state='pending' then least(due,requested) end as first_day,
      case when state='pending' then updated end as waiting_since
    from visible where case p_filter
      when 'pending' then state='pending'
      when 'replacements' then suggested is not null
      when 'context' then suggested is not null
      when 'expired' then state='pending' and requested<today
      when 'decisions' then state in ('kept','accepted') end
  ), rows as (
    select * from ranked order by first_day,waiting_since,updated desc,id
    limit 15 offset (p_page-1)*15
  )
  select jsonb_build_object('role',p_role,'filter',p_filter,'page',p_page,'today',today,'asOf',now(),
    'counts',(select jsonb_build_object('pending',count(*) filter(where state='pending'),
      'replacements',count(suggested),
      'expired',count(*) filter(where state='pending' and requested<today),
      'decisions',count(*) filter(where state in ('accepted','kept'))) from visible),
    'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'ref',ref,'due',due,'requested',requested,
      'state',state,'updated',updated)
      || case when suggested is null then '{}'::jsonb else jsonb_build_object(
        'previousDecline',jsonb_build_object('date',suggested,'declinedAt',declined_at)) end
      || case when p_case is null then '{}'::jsonb else jsonb_build_object('visitRevision',visit_revision,
        'feedbackRevision',feedback_revision,'revision',revision,'requestRevision',request_revision) end
      || case when p_role='farmer' then jsonb_build_object('crop',crop) else '{}'::jsonb end
      order by first_day,waiting_since,updated desc,id),'[]'::jsonb)) from rows);
end; $$;

create function public.cw_fieldlens_replacement_requests(
  p_actor uuid,p_session uuid,p_role text,p_filter text,p_page int,p_case uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_replacement_requests(p_actor,p_session,p_role,p_filter,p_page,p_case);
$$;
revoke all on function cropwatch_private.fieldlens_replacement_requests(uuid,uuid,text,text,int,uuid),
  public.cw_fieldlens_replacement_requests(uuid,uuid,text,text,int,uuid) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_replacement_requests(uuid,uuid,text,text,int,uuid),
  public.cw_fieldlens_replacement_requests(uuid,uuid,text,text,int,uuid) to service_role;
commit;
