begin;

-- Phase 44 increments the request revision on decline. Only the current reply
-- on an active, accessible plan belongs in this view. Sort by official deadline.
create function cropwatch_private.fieldlens_declined_dates(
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
  if (p_filter in ('declined','late','soon') and p_page between 1 and 1000000) is not true
  then raise invalid_parameter_value; end if;

  return (with visible as materialized (
    select v.id,v.ref,v.crop,v.due,r.requested,s.declined_at,s.suggested
    from cropwatch_private.visit_resolution_cases v
    join cropwatch_private.visit_date_requests r on r.incident_id=v.id
      and r.visit_revision=v.visit_revision and r.feedback_revision=v.feedback_revision
      and r.plan_revision=v.revision
    join cropwatch_private.visit_suggestion_replies s on s.incident_id=r.incident_id
      and s.visit_revision=r.visit_revision and s.feedback_revision=r.feedback_revision
      and s.plan_revision=r.plan_revision and s.request_revision=r.revision
    where v.stage='planned' and r.state='kept' and s.suggested not in (r.requested,v.due)
      and (p_role='administrator' or (p_role='technician' and v.technician_id=p_actor)
        or (p_role='farmer' and v.farmer_id=p_actor))
      and cropwatch_private.user_reads_case(p_actor,v.id)
  ), rows as (
    select * from visible
    where p_filter='declined' or (p_filter='late' and due<today)
      or (p_filter='soon' and due between today and today+6)
    order by due,declined_at desc,id
    limit 15 offset (p_page-1)*15
  )
  select jsonb_build_object('role',p_role,'filter',p_filter,'page',p_page,'today',today,'asOf',now(),
    'counts',(select jsonb_build_object('declined',count(*),
      'late',count(*) filter(where due<today),
      'soon',count(*) filter(where due between today and today+6)) from visible),
    'items',coalesce(jsonb_agg(jsonb_build_object('id',id,'ref',ref,'due',due,'requested',requested,
      'suggested',suggested,'declinedAt',declined_at)
      || case when p_role='farmer' then jsonb_build_object('crop',crop) else '{}'::jsonb end
      order by due,declined_at desc,id),'[]'::jsonb)) from rows);
end; $$;

create function public.cw_fieldlens_declined_dates(
  p_actor uuid,p_session uuid,p_role text,p_filter text,p_page int)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_declined_dates(p_actor,p_session,p_role,p_filter,p_page);
$$;
revoke all on function cropwatch_private.fieldlens_declined_dates(uuid,uuid,text,text,int),
  public.cw_fieldlens_declined_dates(uuid,uuid,text,text,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_declined_dates(uuid,uuid,text,text,int),
  public.cw_fieldlens_declined_dates(uuid,uuid,text,text,int) to service_role;
commit;
