begin;

-- Research permission is separate from ordinary comparison permission.
create table cropwatch_private.match_permissions (
  incident_id uuid primary key references cropwatch_private.comparison_consent on delete cascade,
  revision integer not null check(revision>0),
  allowed boolean not null,
  changed_at timestamptz not null default now()
);
create table cropwatch_private.match_ratings (
  incident_id uuid primary key references cropwatch_private.match_permissions on delete cascade,
  ai_id uuid not null references cropwatch_private.match_permissions on delete cascade,
  recent_id uuid not null references cropwatch_private.match_permissions on delete cascade,
  ai_vote text not null check(ai_vote in ('yes','no','unsure')),
  recent_vote text not null check(recent_vote in ('yes','no','unsure')),
  shared boolean not null,
  version text not null default 'match-v1' check(version='match-v1'),
  rated_at timestamptz not null default now(),
  check(incident_id<>ai_id and incident_id<>recent_id),
  check(ai_id<>recent_id or shared),
  check(not shared or ai_vote=recent_vote)
);
create index match_ai on cropwatch_private.match_ratings(ai_id);
create index match_recent on cropwatch_private.match_ratings(recent_id);
alter table cropwatch_private.match_permissions enable row level security;
alter table cropwatch_private.match_ratings enable row level security;
revoke all on cropwatch_private.match_permissions,cropwatch_private.match_ratings
  from public,anon,authenticated,service_role;

-- Also covers withdrawals made with older clients or with the study disabled.
create function cropwatch_private.revoke_match_study() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update cropwatch_private.match_permissions set allowed=false,revision=revision+1,changed_at=now()
    where incident_id=new.incident_id and allowed;
  delete from cropwatch_private.match_ratings where new.incident_id in (incident_id,ai_id,recent_id);
  return new;
end;
$$;
revoke all on function cropwatch_private.revoke_match_study() from public,anon,authenticated,service_role;
create trigger revoke_match_study after update of allowed on cropwatch_private.comparison_consent
  for each row when (not new.allowed) execute function cropwatch_private.revoke_match_study();

create function cropwatch_private.match_study(p_actor uuid,p_session uuid,p_case uuid,op text,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  consent cropwatch_private.match_permissions;
  requested boolean;
  enabled boolean;
  target public.incidents;
  review public.fieldlens_reviews;
  views jsonb;
  pool jsonb;
  eligible jsonb;
  snapshot text;
  ai uuid;
  recent uuid;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
     cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or op is null then raise insufficient_privilege; end if;

  if op='summary' then
    if who<>'administrator' then raise insufficient_privilege; end if;
    -- The denominator is the same for both methods. Never score an uncertain pair as a loss.
    return (with rated as (
      select r.*,i.farmer_id,(ai_vote<>'unsure' and recent_vote<>'unsure') as clear
      from cropwatch_private.match_ratings r join public.incidents i on i.id=r.incident_id
    ) select case when count(distinct farmer_id) filter(where clear)<5 then '{"state":"small"}'::jsonb
      else jsonb_build_object('state','results','total',count(*),'paired',count(*) filter(where clear),
        'shared',count(*) filter(where clear and shared),
        'both',count(*) filter(where ai_vote='yes' and recent_vote='yes'),
        'aiOnly',count(*) filter(where ai_vote='yes' and recent_vote='no'),
        'recentOnly',count(*) filter(where ai_vote='no' and recent_vote='yes'),
        'neither',count(*) filter(where ai_vote='no' and recent_vote='no')) end from rated);
  end if;
  if op in ('permission','save') then
    if who<>'farmer' or not exists(select 1 from public.incidents where id=p_case and farmer_id=p_actor)
      then raise insufficient_privilege; end if;
    select allowed into enabled from cropwatch_private.comparison_consent where incident_id=p_case for update;
    select * into consent from cropwatch_private.match_permissions where incident_id=p_case;
    if op='save' then
      requested:=(a->>'allowed')::boolean;
      if requested is null then raise invalid_parameter_value; end if;
      if requested and enabled is not true then raise sqlstate 'CW409'; end if;
      if requested is distinct from coalesce(consent.allowed,false) then
        if (a->>'revision')::int is distinct from coalesce(consent.revision,0)
          or (a->>'comparisonRevision')::int is distinct from
            (select revision from cropwatch_private.comparison_consent where incident_id=p_case)
          then raise sqlstate 'CW409'; end if;
        insert into cropwatch_private.match_permissions as m(incident_id,revision,allowed)
          values(p_case,1,requested) on conflict(incident_id) do update
          set revision=m.revision+1,allowed=requested,changed_at=now() returning * into consent;
        if not requested then
          delete from cropwatch_private.match_ratings where p_case in (incident_id,ai_id,recent_id);
        end if;
      end if;
    end if;
    return jsonb_build_object('enabled',coalesce(enabled,false),'allowed',coalesce(consent.allowed,false),
      'revision',coalesce(consent.revision,0),'comparisonRevision',coalesce(
        (select revision from cropwatch_private.comparison_consent where incident_id=p_case),0));
  end if;
  if who<>'technician' or op not in ('search','rate') then raise insufficient_privilege; end if;
  if op='rate' then
    ai:=(a->>'ai')::uuid;
    recent:=(a->>'recent')::uuid;
    -- Share locks in a consistent order serialize ratings with withdrawals and transfers.
    perform 1 from cropwatch_private.comparison_consent where incident_id in(p_case,ai,recent) order by incident_id for share;
    perform 1 from cropwatch_private.match_permissions where incident_id in(p_case,ai,recent) order by incident_id for share;
    perform 1 from public.assignments where incident_id in(p_case,ai,recent) order by incident_id for share;
  end if;
  select i.* into target from public.incidents i join public.assignments t on t.incident_id=i.id
    join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
    where i.id=p_case and t.technician_id=p_actor and i.status in ('Assigned','Under Investigation','Needs More Information','Verified');
  if not found then raise insufficient_privilege; end if;
  select m.* into consent from cropwatch_private.match_permissions m join cropwatch_private.comparison_consent c using(incident_id)
    where m.incident_id=p_case and m.allowed and c.allowed;
  if not found then
    if op='rate' then raise sqlstate 'CW409'; end if;
    return '{"state":"permission"}'::jsonb;
  end if;
  if exists(select 1 from cropwatch_private.match_ratings where incident_id=p_case) then
    if op='rate' then raise sqlstate 'CW409'; end if;
    return '{"state":"rated"}'::jsonb;
  end if;
  select * into review from public.fieldlens_reviews where incident_id=p_case and sign<>'mixed';
  if not found then
    if op='rate' then raise sqlstate 'CW409'; end if;
    return '{"state":"review"}'::jsonb;
  end if;
  views:=jsonb_build_array(coalesce('photos/'||review.photo_id,'media/'||review.media_id));
  if num_nonnulls(review.second_photo_id,review.second_media_id)>0 then
    views:=views||jsonb_build_array(coalesce('photos/'||review.second_photo_id,'media/'||review.second_media_id));
  end if;
  -- Derive the pool from Phase 8 instead of granting a second path to private media.
  pool:=cropwatch_private.fieldlens_comparison(p_actor,p_session,p_case,'search',jsonb_build_object('views',views));
  if (pool->>'allowed')::boolean is not true then raise sqlstate 'CW409'; end if;
  select coalesce(jsonb_agg((candidate-'useful')||jsonb_build_object('study',m.revision) order by ord),'[]'::jsonb)
    into eligible from jsonb_array_elements(pool->'candidates') with ordinality as x(candidate,ord)
    join public.incidents i on i.id=(candidate->>'id')::uuid
    join cropwatch_private.match_permissions m on m.incident_id=i.id and m.allowed
    where i.farmer_id<>target.farmer_id and i.verified_at<target.created_at
      and (candidate->>'reviewed')::timestamptz<target.created_at;
  snapshot:=md5(jsonb_build_array(pool->>'snapshot',consent.revision,eligible)::text);
  if op='search' then
    return jsonb_build_object('state','ready','photos',pool->'photos','sign',review.sign,
      'candidates',eligible,'snapshot',snapshot);
  end if;
  if (a->>'snapshot') is distinct from snapshot
    or not exists(select 1 from jsonb_array_elements(eligible) c where c->>'id'=ai::text)
    or not exists(select 1 from jsonb_array_elements(eligible) c where c->>'id'=recent::text and c->>'sign'=review.sign)
    then raise sqlstate 'CW409'; end if;
  insert into cropwatch_private.match_ratings(incident_id,ai_id,recent_id,ai_vote,recent_vote,shared)
    values(p_case,ai,recent,a->>'aiVote',a->>'recentVote',(a->>'shared')::boolean)
    on conflict do nothing;
  if not found then raise sqlstate 'CW409'; end if;
  return '{"state":"rated"}'::jsonb;
end;
$$;

create function public.cw_fieldlens_match_study(p_actor uuid,p_session uuid,p_case uuid,op text,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.match_study(p_actor,p_session,p_case,op,a);
$$;
revoke all on function public.cw_fieldlens_match_study(uuid,uuid,uuid,text,jsonb),
  cropwatch_private.match_study(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_match_study(uuid,uuid,uuid,text,jsonb),
  cropwatch_private.match_study(uuid,uuid,uuid,text,jsonb) to service_role;
commit;
