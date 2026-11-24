begin;

-- GoTrue can keep an expired session row until its cleanup runs.
create or replace function cropwatch_private.active_user_id()
returns uuid language sql stable security definer set search_path = '' as $$
  with identity as (select auth.uid() as id, auth.jwt() as claims)
  select id
  from identity
  where (claims ->> 'is_anonymous') is distinct from 'true'
    and cropwatch_private.mobile_session_valid(id, case
      when (claims ->> 'session_id') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then (claims ->> 'session_id')::uuid
    end);
$$;

-- Public bucket delivery does not use the object policies.
update storage.buckets
set public = false
where id in ('cropwatch-incident-photos','cropwatch-case-media','cropwatch-profile-pictures','cropwatch-upload-quarantine')
  and public is distinct from false;

create or replace function cropwatch_private.enforce_analysis_release()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.outcome ->> 'state' = 'suggestions' and not exists (
    select 1 from cropwatch_private.analysis_models
    where version = new.model_version and mode = 'field' and field_evidence_sha256 is not null
  ) then
    raise exception using errcode = '22023', message = 'This analysis model is restricted to research.';
  end if;
  return new;
end;
$$;
revoke all on function cropwatch_private.enforce_analysis_release() from public, anon, authenticated;

drop trigger if exists cw_analysis_release_guard on cropwatch_private.analysis_jobs;
create trigger cw_analysis_release_guard
  before insert or update of outcome, model_version on cropwatch_private.analysis_jobs
  for each row execute function cropwatch_private.enforce_analysis_release();

create or replace function cropwatch_private.analysis_case(p_case uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if cropwatch_private.active_user_id() is null or not cropwatch_private.can_read_case(p_case)
    or not exists(select 1 from public.incidents i where i.id=p_case) then
    raise exception using errcode='P0002',message='This research record is unavailable.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id',j.id,'image_id',r.image_id,'state',j.state,
      'outcome', case when m.mode = 'research' and j.outcome->>'state' = 'suggestions'
        then jsonb_build_object('state','abstained','reason','validation_gate','quality','[]'::jsonb)
        else j.outcome end, 'mode',m.mode,
      'model_name',m.name,'model_version',m.version,'created_at',j.created_at,'finished_at',j.finished_at,
      'reviews',coalesce((select jsonb_agg(jsonb_build_object('decision',v.decision,'note',v.note,'created_at',v.created_at)
        order by v.created_at,v.id) from cropwatch_private.analysis_reviews v where v.job_id=j.id),'[]'::jsonb)) order by j.created_at desc)
    from cropwatch_private.ai_research r join cropwatch_private.analysis_jobs j on j.research_id=r.id and j.consent_at=r.consented_at
      join cropwatch_private.analysis_models m on m.version=j.model_version
    where r.incident_id=p_case and r.revoked_at is null),'[]'::jsonb);
end;
$$;

notify pgrst, 'reload schema';
commit;
