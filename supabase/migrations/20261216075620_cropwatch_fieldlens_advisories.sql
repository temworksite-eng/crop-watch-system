begin;

-- A request is a staff handoff, separate from the farmer-facing publication.
create table cropwatch_private.fieldlens_briefs (
  id uuid primary key default gen_random_uuid(),
  pattern_key text unique not null references cropwatch_private.fieldlens_plans(pattern_key),
  plan_revision integer not null,
  requested_by uuid not null references public.profiles(id),
  requested_at timestamptz not null default now(),
  area text not null references cropwatch_private.advisory_geography(code),
  crop text not null,
  sign text not null check (sign in ('spots','yellow','holes','wilt')),
  earlier text not null, recent text not null,
  advisory_id uuid unique references cropwatch_private.mao_advisories(id)
);
alter table cropwatch_private.fieldlens_briefs enable row level security;
revoke all on cropwatch_private.fieldlens_briefs from public,anon,authenticated;
create index fieldlens_briefs_requester on cropwatch_private.fieldlens_briefs(requested_by);
create index fieldlens_briefs_area on cropwatch_private.fieldlens_briefs(area);

-- The normal editor (including older clients) must not widen a local advisory.
create function cropwatch_private.keep_fieldlens_target() returns trigger
language plpgsql set search_path='' as $$
begin
  if exists(select from cropwatch_private.fieldlens_briefs where advisory_id=old.id) then
    raise exception using errcode='CW409',message='Keep the original municipality and crop for a FieldLens advisory.';
  end if;
  return new;
end; $$;
revoke all on function cropwatch_private.keep_fieldlens_target() from public,anon,authenticated;
create trigger keep_fieldlens_target before update of area_code,crop on cropwatch_private.mao_advisories
  for each row when (new.area_code is distinct from old.area_code or new.crop is distinct from old.crop)
  execute function cropwatch_private.keep_fieldlens_target();

-- Keep stale requests out of the queue if a report is rejected or changes group.
-- The comparison key includes both counts, but is never exposed to technicians.
create function cropwatch_private.brief_current(b cropwatch_private.fieldlens_briefs, cutoff timestamp)
returns boolean language sql stable set search_path='' as $$
  select b.pattern_key=md5(jsonb_build_array(b.earlier,b.recent,b.area,lower(b.crop),b.sign,
    count(distinct i.farmer_id) filter(where r.created_at < (cutoff-interval '1 month') at time zone 'Asia/Manila'),
    count(distinct i.farmer_id) filter(where r.created_at >= (cutoff-interval '1 month') at time zone 'Asia/Manila'))::text)
  from public.fieldlens_reviews r join public.incidents i on i.id=r.incident_id
  where i.municipality_code=b.area and lower(btrim(i.crop))=lower(b.crop) and r.sign=b.sign
    and i.status<>'Rejected' and r.created_at >= (cutoff-interval '2 months') at time zone 'Asia/Manila'
    and r.created_at < cutoff at time zone 'Asia/Manila';
$$;
revoke all on function cropwatch_private.brief_current(cropwatch_private.fieldlens_briefs,timestamp) from public,anon,authenticated;

create function cropwatch_private.fieldlens_advisories(op text,a jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=cropwatch_private.active_user_id();
  staff_role text:=cropwatch_private.current_role();
  office boolean:=staff_role='administrator';
  cutoff timestamp:=date_trunc('month',now() at time zone 'Asia/Manila');
  pattern jsonb;
  brief cropwatch_private.fieldlens_briefs;
  canonical text;
  target uuid;
begin
  if actor is null or actor is distinct from auth.uid() or staff_role is null
    or staff_role not in ('administrator','technician') then raise insufficient_privilege; end if;

  if op='request' then
    if not office then raise insufficient_privilege; end if;
    perform 1 from cropwatch_private.fieldlens_plans where pattern_key=a->>'key'
      and revision=(a->>'revision')::integer for update;
    if found then
      select v into pattern from jsonb_array_elements(public.cw_fieldlens_patterns()) v where v->>'key'=a->>'key';
    end if;
    if pattern is null then
      raise exception using errcode='CW409',message='This comparison has changed. Refresh analytics.';
    end if;
    -- Never carry a farmer's free-form crop text into the staff queue or template.
    select name into canonical from unnest(array['Rice','Corn','Coconut','Banana','Cacao','Vegetables','Root crops']) name
      where lower(name)=lower(pattern->>'crop');
    if canonical is null then raise exception using errcode='22023',message='Choose a standard advisory crop.'; end if;
    insert into cropwatch_private.fieldlens_briefs(pattern_key,plan_revision,requested_by,area,crop,sign,earlier,recent)
      values(pattern->>'key',(pattern->>'revision')::integer,actor,pattern->>'area',canonical,pattern->>'sign',
        pattern->>'earlier',pattern->>'recent')
      on conflict(pattern_key) do update set plan_revision=excluded.plan_revision,requested_by=actor,requested_at=now()
        where fieldlens_briefs.advisory_id is null and fieldlens_briefs.plan_revision<>excluded.plan_revision
      returning * into brief;
    if found then
      insert into public.audit_events(actor_id,action,details) values(actor,'fieldlens_advisory_request',
        jsonb_build_object('brief_id',brief.id,'revision',brief.plan_revision,'pattern_key',brief.pattern_key));
    end if;
    return 'true';
  end if;

  if op='list' then
    -- Only the office gets the comparison hash. It encodes the two suppressed totals.
    return (select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'area',b.area,'crop',b.crop,'sign',b.sign,
      'earlier',b.earlier,'recent',b.recent,'requestedAt',b.requested_at,'advisoryId',b.advisory_id,
      'state',case when n.archived_at is not null then 'archived' else coalesce(n.state,'requested') end)
      || case when office then jsonb_build_object('key',b.pattern_key) else '{}'::jsonb end
      order by b.advisory_id is null desc,b.requested_at desc,b.id),'[]'::jsonb)
      from cropwatch_private.fieldlens_briefs b
      join cropwatch_private.fieldlens_plans p on p.pattern_key=b.pattern_key
      left join cropwatch_private.mao_advisories n on n.id=b.advisory_id
      where (b.advisory_id is not null or (b.plan_revision=p.revision and b.requested_at>=cutoff at time zone 'Asia/Manila'
          and cropwatch_private.brief_current(b,cutoff)))
        and (office or (cropwatch_private.advisory_authorized(actor,b.area,false) and
          (b.advisory_id is null or n.author_id=actor or
            (n.state='review' and n.archived_at is null and cropwatch_private.advisory_authorized(actor,b.area,true))))));
  end if;

  if op is distinct from 'draft' or office then raise insufficient_privilege; end if;
  select * into brief from cropwatch_private.fieldlens_briefs where id=(a->>'brief')::uuid for update;
  if not found or not cropwatch_private.advisory_authorized(actor,brief.area,false) then raise insufficient_privilege; end if;
  target:=(a->>'id')::uuid;
  if brief.advisory_id=target and exists(select from cropwatch_private.mao_advisories where id=target and author_id=actor) then
    return to_jsonb(target);
  end if;
  if brief.advisory_id is not null or brief.requested_at<cutoff at time zone 'Asia/Manila'
    or not exists(select from cropwatch_private.fieldlens_plans where pattern_key=brief.pattern_key and revision=brief.plan_revision)
    or brief.area is distinct from a->>'area' or brief.crop is distinct from a->>'crop' then
    raise exception using errcode='CW409',message='Refresh the advisory requests before drafting.';
  end if;
  -- Recheck the two closed months before accepting work after a change in case eligibility.
  if not cropwatch_private.brief_current(brief,cutoff) then
    raise exception using errcode='CW409',message='The office needs to review this comparison again.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cropwatch.advisory.'||target,0));
  if exists(select from cropwatch_private.mao_advisories where id=target) then raise insufficient_privilege; end if;
  perform cropwatch_private.bulletins('draft',a || jsonb_build_object('priority','normal'));
  update cropwatch_private.fieldlens_briefs set advisory_id=target where id=brief.id;
  insert into public.audit_events(actor_id,action,details) values(actor,'fieldlens_advisory_draft',
    jsonb_build_object('brief_id',brief.id,'advisory_id',target));
  return to_jsonb(target);
end; $$;
create function public.cw_fieldlens_advisories(op text,a jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_advisories(op,a);
$$;
revoke all on function public.cw_fieldlens_advisories(text,jsonb),cropwatch_private.fieldlens_advisories(text,jsonb)
  from public,anon,authenticated;
grant execute on function public.cw_fieldlens_advisories(text,jsonb),cropwatch_private.fieldlens_advisories(text,jsonb)
  to authenticated;
commit;
