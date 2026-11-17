begin;

create table if not exists cropwatch_private.photo_analysis_requests (
  owner_id uuid not null references public.profiles(id),
  request_id uuid not null,
  job_id uuid not null references cropwatch_private.analysis_jobs(id) on delete cascade,
  primary key (owner_id, request_id)
);

create index if not exists cw_photo_requests_job on cropwatch_private.photo_analysis_requests(job_id);
alter table cropwatch_private.photo_analysis_requests enable row level security;
revoke all on cropwatch_private.photo_analysis_requests from public, anon, authenticated;

create or replace function cropwatch_private.photo_request_available(p_version text, p_sha text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(cropwatch_private.current_role() = 'farmer'
    and cropwatch_private.analysis_eligible(p_version, p_sha, cropwatch_private.active_user_id()), false);
$$;

create or replace function cropwatch_private.request_photo_analysis(
  p_case uuid, p_photo uuid, p_request uuid, p_version text, p_sha text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := cropwatch_private.active_user_id();
  saved record;
  queued uuid;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'farmer'
    or not exists (select 1 from public.incidents where id = p_case and farmer_id = actor) then
    raise exception using errcode = '42501', message = 'Only the Farmer who owns a report can request analysis.';
  end if;
  if p_request is null or p_photo is null then
    raise exception using errcode = '22023', message = 'Choose a report photo.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || ':' || p_request::text, 242));
  select j.id, j.model_version, r.incident_id, r.image_id into saved
    from cropwatch_private.photo_analysis_requests q
    join cropwatch_private.analysis_jobs j on j.id = q.job_id
    join cropwatch_private.ai_research r on r.id = j.research_id
    where q.owner_id = actor and q.request_id = p_request;
  if found then
    if (saved.incident_id, saved.image_id, saved.model_version) is distinct from (p_case, p_photo, p_version) then
      raise exception using errcode = 'CW409', message = 'This analysis request was already used for a different photo.';
    end if;
    return saved.id;
  end if;
  if not exists (select 1 from public.incidents where id = p_case and lower(btrim(crop)) = 'rice') then
    raise exception using errcode = '22023', message = 'Photo analysis currently supports rice leaves only.';
  end if;
  if not cropwatch_private.photo_request_available(p_version, p_sha) then
    raise exception using errcode = 'CW503', message = 'Photo analysis is temporarily unavailable.';
  end if;
  -- Existing consent logic validates the attachment, owner and content type.
  -- Both the consent and job roll back when the request cannot be queued.
  perform public.cw_ai_consent(p_case, p_photo, true);
  queued := cropwatch_private.analysis_queue(p_case, p_photo, p_version, p_sha);
  -- The existing job key deduplicates concurrent consent for the same photo.
  -- Bound the replay ledger even for direct authenticated RPC calls.
  if (select count(*) from cropwatch_private.photo_analysis_requests where job_id = queued) >= 8 then
    raise exception using errcode = 'CW429', message = 'Wait before sending another analysis request.';
  end if;
  insert into cropwatch_private.photo_analysis_requests(owner_id, request_id, job_id)
    values (actor, p_request, queued);
  return queued;
end;
$$;

create or replace function cropwatch_private.manage_photo_analysis(
  p_case uuid, p_job uuid, p_action text, p_version text, p_sha text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := cropwatch_private.active_user_id();
  job cropwatch_private.analysis_jobs;
  consent cropwatch_private.ai_research;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'farmer'
    or not exists (select 1 from public.incidents where id = p_case and farmer_id = actor) then
    raise exception using errcode = '42501', message = 'Only the report owner can manage its photo analysis.';
  end if;
  if p_action is null or p_action not in ('cancel', 'retry') then
    raise exception using errcode = '22023', message = 'Choose an analysis action.';
  end if;
  select r.* into consent from cropwatch_private.ai_research r
    join cropwatch_private.analysis_jobs j on j.research_id = r.id
    where j.id = p_job and r.incident_id = p_case and r.farmer_id = actor
      and r.consented_at = j.consent_at and r.revoked_at is null for update of r;
  if not found then raise exception using errcode = 'P0002', message = 'This analysis is unavailable.'; end if;
  select * into job from cropwatch_private.analysis_jobs where id = p_job for update;
  if p_action = 'cancel' then
    if job.state = 'cancelled' then return; end if;
    if job.state not in ('queued','running') then
      raise exception using errcode = 'CW409', message = 'Refresh this photo analysis before making changes.';
    end if;
    update cropwatch_private.analysis_jobs
      set state = 'cancelled', lease = null, lease_until = null, finished_at = now() where id = p_job;
  else
    if job.state in ('queued','running') then return; end if;
    if job.state not in ('failed','cancelled') or job.model_version is distinct from p_version
      or not cropwatch_private.analysis_authorized(p_case, p_version, p_sha) then
      raise exception using errcode = 'CW503', message = 'Photo analysis is temporarily unavailable.';
    end if;
    if (select count(*) from public.audit_events a where a.actor_id = actor and a.action = 'photo_analysis_retry'
      and a.created_at > now() - interval '1 hour') >= 4 then
      raise exception using errcode = 'CW429', message = 'Wait before sending another analysis request.';
    end if;
    update cropwatch_private.analysis_jobs
      set state = 'queued', attempts = 0, next_at = now(), finished_at = null where id = p_job;
  end if;
  insert into public.audit_events(actor_id, action, details)
    values (actor, 'photo_analysis_' || p_action, jsonb_build_object('job_id', p_job));
end;
$$;

create or replace function public.cw_photo_request_available(p_version text, p_sha text)
returns boolean language sql stable security invoker set search_path = '' as $$
  select cropwatch_private.photo_request_available(p_version, p_sha);
$$;

create or replace function public.cw_request_photo_analysis(
  p_case uuid, p_photo uuid, p_request uuid, p_version text, p_sha text
)
returns uuid language sql security invoker set search_path = '' as $$
  select cropwatch_private.request_photo_analysis(p_case, p_photo, p_request, p_version, p_sha);
$$;

create or replace function public.cw_manage_photo_analysis(
  p_case uuid, p_job uuid, p_action text, p_version text, p_sha text
)
returns void language sql security invoker set search_path = '' as $$
  select cropwatch_private.manage_photo_analysis(p_case, p_job, p_action, p_version, p_sha);
$$;

revoke all on function cropwatch_private.photo_request_available(text,text),
  cropwatch_private.request_photo_analysis(uuid,uuid,uuid,text,text),
  cropwatch_private.manage_photo_analysis(uuid,uuid,text,text,text),
  public.cw_photo_request_available(text,text), public.cw_request_photo_analysis(uuid,uuid,uuid,text,text),
  public.cw_manage_photo_analysis(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function cropwatch_private.photo_request_available(text,text),
  cropwatch_private.request_photo_analysis(uuid,uuid,uuid,text,text),
  cropwatch_private.manage_photo_analysis(uuid,uuid,text,text,text),
  public.cw_photo_request_available(text,text), public.cw_request_photo_analysis(uuid,uuid,uuid,text,text),
  public.cw_manage_photo_analysis(uuid,uuid,text,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
