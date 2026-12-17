begin;

-- Participation is separate from draft sync, submission, case state and photo permissions.
-- No copies of the observation, answer, location, media or free-text reviews.
create table cropwatch_private.fieldlens_trials (
  farmer uuid not null references public.profiles(id) on delete cascade,
  draft uuid not null,
  trial uuid not null default gen_random_uuid() unique,
  protocol text not null default 'rice-v1' check (protocol='rice-v1'),
  arm text not null check (arm in ('fixed','model')),
  lang text not null check (lang in ('en','fil','ceb')),
  started timestamptz not null default clock_timestamp(),
  topic text check (topic in ('spots','holes','yellow','wilt','other')),
  detail text check (detail in ('short','medium','long')),
  shown timestamptz,
  reviewer uuid references public.profiles(id) on delete set null,
  reviewed timestamptz,
  outcome text check (outcome in ('complete','missing','mandatory')),
  best text check (best in ('spots','holes','yellow','wilt','other','none')),
  primary key (farmer,draft),
  check ((topic is null)=(detail is null) and (topic is null)=(shown is null)),
  check ((reviewed is null)=(outcome is null) and (outcome is null)=(best is null))
);
create index trial_reviewer on cropwatch_private.fieldlens_trials(reviewer);
alter table cropwatch_private.fieldlens_trials enable row level security;
revoke all on cropwatch_private.fieldlens_trials from public,anon,authenticated,service_role;

create function cropwatch_private.fieldlens_study(p_actor uuid,p_session uuid,p_ref uuid,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  op text:=a->>'action';
  r cropwatch_private.fieldlens_trials;
  i public.incidents;
  ass public.assignments;
  group_name text;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
    cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null then raise insufficient_privilege; end if;

  if op='summary' and who='administrator' then
    -- Only the trusted API sees the transient participant index. Never return these rows to a client.
    -- Use server timestamps for the pilot window. Include unsubmitted starts in the denominator.
    return (with samples as (
      select dense_rank() over(order by t.farmer) as subject,t.started,t.arm,t.lang,t.topic,t.detail,
        t.outcome,t.best,extract(epoch from t.started) as enrolled,extract(epoch from t.reviewed) as rated,
        case when c.id is not null then greatest(0,extract(epoch from c.created_at-t.started)::integer) end as seconds
      from cropwatch_private.fieldlens_trials t
      join public.profiles f on f.id=t.farmer and f.active and f.role='farmer'
      left join public.incidents c on c.farmer_id=t.farmer and c.submission_key=t.draft
      where c.id is null or (lower(trim(c.crop)) in ('rice','palay','humay') and c.created_at>=t.started)
    ) select coalesce(jsonb_agg(to_jsonb(s)-'started' order by s.started,s.subject),'[]'::jsonb) from samples s);
  elsif op in ('draft','join','show','leave','mine','withdraw') and who='farmer' then
    -- Serialize enrollment, exposure and withdrawal across devices, including parallel drafts.
    if op not in ('draft','mine') then
      perform 1 from public.profiles where id=p_actor for update;
    end if;
    if op='withdraw' then
      delete from cropwatch_private.fieldlens_trials where farmer=p_actor;
    end if;
    if op in ('withdraw','mine') then
      return jsonb_build_object('count',(select count(*) from cropwatch_private.fieldlens_trials where farmer=p_actor));
    end if;
    if p_ref is null then raise invalid_parameter_value; end if;
    select * into r from cropwatch_private.fieldlens_trials where farmer=p_actor and draft=p_ref;
    if op='leave' then
      if r.trial is not null and r.trial::text is distinct from a->>'trial' then raise sqlstate 'CW409'; end if;
      delete from cropwatch_private.fieldlens_trials where farmer=p_actor and draft=p_ref;
      return '{}'::jsonb;
    end if;
    if op in ('join','show') and exists(select 1 from public.incidents where farmer_id=p_actor and submission_key=p_ref)
      then raise sqlstate 'CW409'; end if;
    if op='join' and r.trial is null then
      if (a->>'lang' in ('en','fil','ceb') and a->>'protocol'='rice-v1') is not true then raise invalid_parameter_value; end if;
      select arm into group_name from cropwatch_private.fieldlens_trials where farmer=p_actor limit 1;
      -- Randomize once per participant. Retain the assignment while any consent remains.
      insert into cropwatch_private.fieldlens_trials (farmer,draft,arm,lang)
        values(p_actor,p_ref,coalesce(group_name,case when random()<0.5 then 'model' else 'fixed' end),a->>'lang')
        returning * into r;
    elsif op='show' then
      if r.trial is null or r.trial::text is distinct from a->>'trial' then raise sqlstate 'CW409'; end if;
      if (a->>'topic' in ('spots','holes','yellow','wilt','other') and a->>'detail' in ('short','medium','long')
          and a->>'lang' in ('en','fil','ceb')) is not true then raise invalid_parameter_value; end if;
      if r.shown is null then
        update cropwatch_private.fieldlens_trials set topic=a->>'topic',detail=a->>'detail',lang=a->>'lang',shown=clock_timestamp()
          where trial=r.trial returning * into r;
      end if;
    end if;
    if r.trial is null then return '{}'::jsonb; end if;
    return jsonb_build_object('trial',r.trial,'question',
      case when r.shown is null then null when r.arm='fixed' then 'other' else r.topic end);
  elsif op in ('case','review') and who='technician' then
    select * into i from public.incidents where id=p_ref for share;
    select * into ass from public.assignments where incident_id=p_ref for share;
    if i.id is null or ass.technician_id is distinct from p_actor or
       cropwatch_private.user_reads_case(p_actor,p_ref) is not true then raise insufficient_privilege; end if;
    if lower(trim(i.crop)) not in ('rice','palay','humay') or
      i.status not in ('Assigned','Under Investigation','Needs More Information','Verified') or
      not exists(select 1 from public.profiles where id=i.farmer_id and role='farmer' and active)
      then
        if op='review' then raise sqlstate 'CW409'; end if;
        return '{}'::jsonb;
      end if;
    select * into r from cropwatch_private.fieldlens_trials where farmer=i.farmer_id and draft=i.submission_key
      and started<=i.created_at for update;
    if op='review' then
      if r.trial is null or r.reviewed is not null or r.trial::text is distinct from a->>'trial'
        or to_jsonb(ass.assigned_at) is distinct from a->'assignment' then raise sqlstate 'CW409'; end if;
      if (a->>'outcome' in ('complete','mandatory','missing') and
          a->>'best' in ('spots','holes','yellow','wilt','other','none')) is not true then raise invalid_parameter_value; end if;
      update cropwatch_private.fieldlens_trials set reviewed=clock_timestamp(),reviewer=p_actor,
        outcome=a->>'outcome',best=a->>'best' where trial=r.trial returning * into r;
    end if;
    if r.trial is null then return '{}'::jsonb; end if;
    if r.reviewed is not null then return '{"done":true}'::jsonb; end if;
    return jsonb_build_object('trial',r.trial,'assignment',ass.assigned_at);
  end if;
  raise insufficient_privilege;
end; $$;

create function public.cw_fieldlens_study(p_actor uuid,p_session uuid,p_ref uuid,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_study(p_actor,p_session,p_ref,a);
$$;
revoke all on function public.cw_fieldlens_study(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_study(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_study(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_study(uuid,uuid,uuid,jsonb) to service_role;
commit;
