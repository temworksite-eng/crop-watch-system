begin;

create table if not exists cropwatch_private.analysis_models (
  version text primary key check (char_length(version) between 3 and 80),
  name text not null check (char_length(name) between 3 and 100),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[a-f0-9]{64}$'),
  mode text not null check (mode in ('research','field')),
  field_evidence_sha256 text check (field_evidence_sha256 ~ '^[a-f0-9]{64}$'),
  enabled boolean not null default false,
  rollout integer not null default 0 check (rollout between 0 and 100),
  registered_at timestamptz not null default now(),
  check ((mode = 'field') = (field_evidence_sha256 is not null))
);
create unique index if not exists cw_one_analysis_model
  on cropwatch_private.analysis_models (enabled) where enabled;

create table if not exists cropwatch_private.analysis_jobs (
  id uuid primary key default gen_random_uuid(),
  research_id uuid not null references cropwatch_private.ai_research(id) on delete cascade,
  model_version text not null references cropwatch_private.analysis_models(version),
  owner_id uuid not null references public.profiles(id),
  consent_at timestamptz not null,
  state text not null default 'queued' check(state in ('queued','running','complete','failed','cancelled')),
  attempts integer not null default 0 check (attempts between 0 and 3),
  created_at timestamptz not null default now(),
  next_at timestamptz not null default now(),
  lease uuid,
  lease_until timestamptz,
  finished_at timestamptz,
  outcome jsonb check (outcome is null or (jsonb_typeof(outcome)='object' and octet_length(outcome::text)<=4096)),
  unique (research_id,model_version,consent_at),
  check ((state='running') = (lease is not null and lease_until is not null)),
  check ((state='complete') = (outcome is not null))
);
create index if not exists cw_analysis_queue on cropwatch_private.analysis_jobs(model_version,next_at,id)
  where state in ('queued','running');
create index if not exists cw_analysis_user_budget on cropwatch_private.analysis_jobs(owner_id,created_at desc);

create table if not exists cropwatch_private.analysis_reviews (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references cropwatch_private.analysis_jobs(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  decision text not null check (decision in ('agree','correct','reject','inconclusive')),
  note text check (char_length(note) between 3 and 500),
  created_at timestamptz not null default now(),
  check (decision <> 'correct' or note is not null)
);
create index if not exists cw_analysis_review_history on cropwatch_private.analysis_reviews(job_id,created_at,id);
alter table cropwatch_private.analysis_models enable row level security;
alter table cropwatch_private.analysis_jobs enable row level security;
alter table cropwatch_private.analysis_reviews enable row level security;
revoke all on cropwatch_private.analysis_models,cropwatch_private.analysis_jobs,cropwatch_private.analysis_reviews from public,anon,authenticated;
grant select,insert on cropwatch_private.analysis_models to service_role;
grant select,update on cropwatch_private.analysis_jobs to service_role;
grant select on cropwatch_private.ai_research to service_role;

create or replace function cropwatch_private.analysis_settings(p_version text,p_enabled boolean,p_rollout integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); model cropwatch_private.analysis_models;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only Administrators can manage analysis rollout.';
  end if;
  if p_enabled is not null then
    if p_rollout is null or p_rollout not between 0 and 100 or (p_enabled and p_rollout=0) then
      raise exception using errcode='22023',message='Choose a rollout percentage between 1 and 100.';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('cropwatch.analysis.models',0));
    if not exists(select 1 from cropwatch_private.analysis_models where version=p_version) then
      raise exception using errcode='P0002',message='Register the artifact before enabling it.';
    end if;
    if p_enabled then update cropwatch_private.analysis_models set enabled=false where enabled and version<>p_version; end if;
    update cropwatch_private.analysis_models set enabled=p_enabled,rollout=p_rollout where version=p_version;
    insert into public.audit_events(actor_id,action,details) values(actor,'analysis_rollout',
      jsonb_build_object('version',p_version,'enabled',p_enabled,'rollout',p_rollout));
  end if;
  select * into model from cropwatch_private.analysis_models where version=p_version;
  return case when found then to_jsonb(model) else null end;
end;
$$;

create or replace function cropwatch_private.analysis_eligible(p_version text,p_sha text,p_actor uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select 1 from cropwatch_private.analysis_models m
    where m.version=p_version and m.artifact_sha256=p_sha and m.enabled
      and mod(abs(hashtext(p_actor::text)::bigint),100)<m.rollout)
    and exists(select 1 from cropwatch_private.field_preferences where module='aiConsent' and enabled);
$$;

create or replace function cropwatch_private.analysis_authorized(p_case uuid,p_version text,p_sha text)
returns boolean language sql stable security definer set search_path='' as $$
  select cropwatch_private.current_role()='farmer' and cropwatch_private.can_read_case(p_case)
    and exists(select 1 from public.incidents i where i.id=p_case and lower(btrim(i.crop))='rice')
    and cropwatch_private.analysis_eligible(p_version,p_sha,cropwatch_private.active_user_id());
$$;

create or replace function cropwatch_private.analysis_queue(p_case uuid,p_photo uuid,p_version text,p_sha text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); consent cropwatch_private.ai_research; queued uuid;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'farmer'
    or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Only the Farmer who owns a report can request analysis.';
  end if;
  if not coalesce(cropwatch_private.analysis_authorized(p_case,p_version,p_sha),false) then
    raise exception using errcode='CW503',message='This crop or account is outside the enabled model rollout.';
  end if;
  select * into consent from cropwatch_private.ai_research r
    where r.incident_id=p_case and r.image_id=p_photo and r.farmer_id=actor
      and r.consented_at is not null and r.revoked_at is null for update;
  if not found then raise exception using errcode='42501',message='Give consent for this specific photo before requesting analysis.'; end if;
  select j.id into queued from cropwatch_private.analysis_jobs j
    where j.research_id=consent.id and j.model_version=p_version and j.consent_at=consent.consented_at;
  if found then return queued; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,241));
  if (select count(*) from cropwatch_private.analysis_jobs j where j.owner_id=actor and j.created_at>now()-interval '1 hour')>=8 then
    raise exception using errcode='CW429',message='The hourly analysis limit has been reached.';
  end if;
  insert into cropwatch_private.analysis_jobs(research_id,model_version,owner_id,consent_at)
    values(consent.id,p_version,actor,consent.consented_at) returning id into queued;
  return queued;
end;
$$;

create or replace function cropwatch_private.analysis_case(p_case uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if cropwatch_private.active_user_id() is null or not cropwatch_private.can_read_case(p_case)
    or not exists(select 1 from public.incidents i where i.id=p_case) then
    raise exception using errcode='P0002',message='This research record is unavailable.';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id',j.id,'image_id',r.image_id,'state',j.state,'outcome',j.outcome,'mode',m.mode,
      'model_name',m.name,'model_version',m.version,'created_at',j.created_at,'finished_at',j.finished_at,
      'reviews',coalesce((select jsonb_agg(jsonb_build_object('decision',v.decision,'note',v.note,'created_at',v.created_at)
        order by v.created_at,v.id) from cropwatch_private.analysis_reviews v where v.job_id=j.id),'[]'::jsonb)) order by j.created_at desc)
    from cropwatch_private.ai_research r join cropwatch_private.analysis_jobs j on j.research_id=r.id and j.consent_at=r.consented_at
      join cropwatch_private.analysis_models m on m.version=j.model_version
    where r.incident_id=p_case and r.revoked_at is null),'[]'::jsonb);
end;
$$;

create or replace function cropwatch_private.analysis_review(p_case uuid,p_job uuid,p_decision text,p_note text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); reviewed record; prior record;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'technician' then
    raise exception using errcode='42501',message='Only the assigned Technician can review an analysis.';
  end if;
  if p_decision is null or p_decision not in ('agree','correct','reject','inconclusive')
    or (p_note is not null and char_length(btrim(p_note)) not between 3 and 500)
    or (p_decision='correct' and p_note is null) then
    raise exception using errcode='22023',message='Choose a decision. A correction requires a short explanation.';
  end if;
  perform 1 from public.incidents where id=p_case for update;
  if not found or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Only the assigned Technician can review an analysis.';
  end if;
  select j.outcome into reviewed from cropwatch_private.analysis_jobs j
    join cropwatch_private.ai_research r on r.id=j.research_id and r.consented_at=j.consent_at
    where j.id=p_job and r.incident_id=p_case and r.revoked_at is null and j.state='complete' for update of r,j;
  if not found then raise exception using errcode='P0002',message='This analysis is unavailable.'; end if;
  if p_decision='agree' and reviewed.outcome->>'state'<>'suggestions' then
    raise exception using errcode='22023',message='An inconclusive output has no suggestion to agree with.';
  end if;
  select decision,note into prior from cropwatch_private.analysis_reviews where job_id=p_job and actor_id=actor
    order by created_at desc,id desc limit 1;
  if not found or (prior.decision,prior.note) is distinct from (p_decision,btrim(p_note)) then
    insert into cropwatch_private.analysis_reviews(job_id,actor_id,decision,note) values(p_job,actor,p_decision,btrim(p_note));
  end if;
end;
$$;

create or replace function cropwatch_private.analysis_withdraw()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.revoked_at is not null and old.revoked_at is distinct from new.revoked_at then
    update cropwatch_private.analysis_jobs set state='cancelled',lease=null,lease_until=null,finished_at=now()
      where research_id=new.id and state in ('queued','running');
  end if;
  return new;
end;
$$;
drop trigger if exists cw_analysis_withdraw on cropwatch_private.ai_research;
create trigger cw_analysis_withdraw after update of revoked_at on cropwatch_private.ai_research
  for each row execute function cropwatch_private.analysis_withdraw();

create or replace function public.cw_analysis_register(p_version text,p_name text,p_sha text,p_mode text,p_field_sha text)
returns void language plpgsql security invoker set search_path='' as $$
begin
  insert into cropwatch_private.analysis_models(version,name,artifact_sha256,mode,field_evidence_sha256)
    values(p_version,p_name,p_sha,p_mode,p_field_sha) on conflict(version) do nothing;
  if not exists(select 1 from cropwatch_private.analysis_models where version=p_version and name=p_name
    and artifact_sha256=p_sha and mode=p_mode and field_evidence_sha256 is not distinct from p_field_sha) then
    raise exception using errcode='CW409',message='This version is already registered for a different artifact or release mode.';
  end if;
end;
$$;

create or replace function public.cw_analysis_claim(p_version text,p_sha text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare job cropwatch_private.analysis_jobs; source record;
begin
  update cropwatch_private.analysis_jobs set state='failed',lease=null,lease_until=null,finished_at=now()
    where model_version=p_version and state='running' and attempts=3 and lease_until<=now();
  select j.* into job from cropwatch_private.analysis_jobs j
    join cropwatch_private.ai_research r on r.id=j.research_id and r.consented_at=j.consent_at
    where j.model_version=p_version and j.attempts<3 and r.revoked_at is null
      and exists(select 1 from public.profiles p where p.id=j.owner_id and p.active and p.role='farmer')
      and (j.state='queued' and j.next_at<=now() or j.state='running' and j.lease_until<=now())
      and cropwatch_private.analysis_eligible(p_version,p_sha,j.owner_id)
    order by j.next_at,j.id limit 1 for update of j skip locked;
  if not found then return null; end if;
  select a.object_path,'cropwatch-case-media' as bucket,a.size_bytes into source
    from cropwatch_private.ai_research r join public.case_attachments a on a.id=r.image_id and a.incident_id=r.incident_id
      and a.uploaded_by=r.farmer_id and a.action_id is null and a.content_type like 'image/%'
    where r.id=job.research_id;
  if not found then
    select a.object_path,'cropwatch-incident-photos' as bucket,a.size_bytes into source
      from cropwatch_private.ai_research r join public.incident_photos a on a.id=r.image_id and a.incident_id=r.incident_id
      where r.id=job.research_id;
  end if;
  if not found then
    update cropwatch_private.analysis_jobs set state='failed',lease=null,lease_until=null,finished_at=now() where id=job.id;
    return null;
  end if;
  update cropwatch_private.analysis_jobs set state='running',attempts=attempts+1,lease=gen_random_uuid(),
    lease_until=now()+interval '90 seconds' where id=job.id returning * into job;
  return jsonb_build_object('id',job.id,'lease',job.lease,'object_path',source.object_path,'bucket',source.bucket,'size_bytes',source.size_bytes);
end;
$$;

create or replace function public.cw_analysis_finish(p_id uuid,p_lease uuid,p_sha text,p_outcome jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare job cropwatch_private.analysis_jobs;
begin
  select * into job from cropwatch_private.analysis_jobs where id=p_id and lease=p_lease and state='running'
    and lease_until>now() for update;
  if not found then return false; end if;
  if not exists(select 1 from cropwatch_private.ai_research r where r.id=job.research_id
    and r.revoked_at is null and r.consented_at=job.consent_at)
    or not exists(select 1 from public.profiles p where p.id=job.owner_id and p.active and p.role='farmer') then
    update cropwatch_private.analysis_jobs set state='cancelled',lease=null,lease_until=null,finished_at=now() where id=p_id;
    return false;
  end if;
  if not cropwatch_private.analysis_eligible(job.model_version,p_sha,job.owner_id) then
    update cropwatch_private.analysis_jobs set state='queued',lease=null,lease_until=null,attempts=greatest(0,attempts-1) where id=p_id;
    return false;
  end if;
  if p_outcome is not null and (jsonb_typeof(p_outcome)<>'object'
    or coalesce(p_outcome->>'state','') not in ('suggestions','abstained')
    or octet_length(p_outcome::text)>4096) then
    raise exception using errcode='22023',message='The analysis output is invalid.';
  end if;
  update cropwatch_private.analysis_jobs set
    state=case when p_outcome is not null then 'complete' when attempts=3 then 'failed' else 'queued' end,
    outcome=p_outcome,lease=null,lease_until=null,next_at=now()+make_interval(secs=>30*attempts),
    finished_at=case when p_outcome is not null or attempts=3 then now() end where id=p_id;
  return true;
end;
$$;

create or replace function public.cw_analysis_settings(p_version text,p_enabled boolean default null,p_rollout integer default null)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.analysis_settings(p_version,p_enabled,p_rollout);
$$;
create or replace function public.cw_analysis_authorized(p_case uuid,p_version text,p_sha text)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce(cropwatch_private.analysis_authorized(p_case,p_version,p_sha),false);
$$;
create or replace function public.cw_analysis_queue(p_case uuid,p_photo uuid,p_version text,p_sha text)
returns uuid language sql security invoker set search_path='' as $$
  select cropwatch_private.analysis_queue(p_case,p_photo,p_version,p_sha);
$$;
create or replace function public.cw_analysis_case(p_case uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.analysis_case(p_case);
$$;
create or replace function public.cw_analysis_review(p_case uuid,p_job uuid,p_decision text,p_note text)
returns void language sql security invoker set search_path='' as $$
  select cropwatch_private.analysis_review(p_case,p_job,p_decision,p_note);
$$;
revoke all on function cropwatch_private.analysis_settings(text,boolean,integer),cropwatch_private.analysis_eligible(text,text,uuid),
  cropwatch_private.analysis_authorized(uuid,text,text),cropwatch_private.analysis_queue(uuid,uuid,text,text),
  cropwatch_private.analysis_case(uuid),cropwatch_private.analysis_review(uuid,uuid,text,text),cropwatch_private.analysis_withdraw()
  from public,anon,authenticated;
grant execute on function cropwatch_private.analysis_settings(text,boolean,integer),cropwatch_private.analysis_authorized(uuid,text,text),
  cropwatch_private.analysis_queue(uuid,uuid,text,text),cropwatch_private.analysis_case(uuid),cropwatch_private.analysis_review(uuid,uuid,text,text)
  to authenticated;
grant execute on function cropwatch_private.analysis_eligible(text,text,uuid) to service_role;
revoke all on function public.cw_analysis_settings(text,boolean,integer),public.cw_analysis_authorized(uuid,text,text),
  public.cw_analysis_queue(uuid,uuid,text,text),public.cw_analysis_case(uuid),public.cw_analysis_review(uuid,uuid,text,text),
  public.cw_analysis_register(text,text,text,text,text),public.cw_analysis_claim(text,text),public.cw_analysis_finish(uuid,uuid,text,jsonb)
  from public,anon,authenticated;
grant execute on function public.cw_analysis_settings(text,boolean,integer),public.cw_analysis_authorized(uuid,text,text),
  public.cw_analysis_queue(uuid,uuid,text,text),public.cw_analysis_case(uuid),public.cw_analysis_review(uuid,uuid,text,text)
  to authenticated;
grant execute on function public.cw_analysis_register(text,text,text,text,text),public.cw_analysis_claim(text,text),
  public.cw_analysis_finish(uuid,uuid,text,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
