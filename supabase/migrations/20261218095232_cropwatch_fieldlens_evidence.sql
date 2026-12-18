begin;

-- Server-only snapshot. No research tables, contact details, case identifiers,
-- user identifiers, staff notes or media references are returned. The service
-- applies the same text checks as the case editor before releasing aggregates.
create index fieldlens_evidence_requests_idx on public.case_actions(created_at,incident_id)
  where action_type='request_info' and actor_role='technician' and visibility='farmer'
    and status_before='Under Investigation' and status_after='Needs More Information';

create function public.cw_fieldlens_evidence(p_actor uuid,p_session uuid,p_days integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare cutoff timestamptz;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select 1 from public.profiles where id=p_actor and active and role='administrator')
  then raise insufficient_privilege; end if;
  if p_days is null or p_days not in (30,90,365) then raise invalid_parameter_value; end if;
  cutoff:=now()-make_interval(days=>p_days);

  return (with cohort as materialized (
    select distinct i.id,i.farmer_id,i.status='Under Investigation' as investigating
    from public.case_actions a join public.incidents i on i.id=a.incident_id
    where a.created_at between cutoff and now() and a.action_type='request_info'
      and a.actor_role='technician' and a.visibility='farmer' and btrim(a.message)<>''
      and a.status_before='Under Investigation' and a.status_after='Needs More Information'
      and lower(regexp_replace(i.crop,'^[[:space:]]+|[[:space:]]+$','','g')) not in ('rice','palay','humay','')
  ), cases as (
    select c.*,dense_rank() over(order by farmer_id) as subject from cohort c
    where (select count(distinct farmer_id) from cohort)>=5
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'subject',c.subject,'investigating',c.investigating,
    'description',case when c.investigating then i.description end,
    'symptoms',case when c.investigating then i.symptoms end,
    'actions',(
      select jsonb_agg(jsonb_build_object(
        'action_type',a.action_type,'actor_role',a.actor_role,'visibility',a.visibility,
        'status_before',a.status_before,'status_after',a.status_after,
        'created_at',a.created_at,'recent',a.created_at>=cutoff,
        'reporter',a.actor_id=c.farmer_id,
        'message',case when c.investigating and a.visibility='farmer' and
          ((a.action_type='request_info' and a.actor_role='technician')
            or (a.action_type='clarify' and a.actor_role='farmer' and a.actor_id=c.farmer_id))
          then a.message end,
        'hasText',coalesce(btrim(a.message)<>'',false),
        'photo',c.investigating and a.action_type='clarify' and exists(
          select 1 from public.case_attachments f where f.action_id=a.id and f.incident_id=c.id
            and f.uploaded_by=c.farmer_id and f.content_type like 'image/%')
      ) order by a.created_at desc,a.id)
      from public.case_actions a where a.incident_id=c.id and a.action_type in ('request_info','clarify')
        and a.created_at<=now() and (c.investigating or a.created_at>=cutoff)
    ),
    'legacy',case when c.investigating then (
      select jsonb_agg(jsonb_build_object('created_at',h.created_at,'remarks',h.remarks))
      from public.status_history h where h.incident_id=c.id and h.case_action_id is null
        and h.actor_role='farmer' and h.changed_by=c.farmer_id and h.from_status='Needs More Information'
    ) end
  )), '[]'::jsonb) from cases c join public.incidents i on i.id=c.id);
end;
$$;
revoke all on function public.cw_fieldlens_evidence(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_evidence(uuid,uuid,integer) to service_role;
commit;
