begin;

-- A separately consented crossover study. Nothing here is an incident attachment.
create table cropwatch_private.framing_trials (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  trial uuid not null unique default gen_random_uuid(),
  farmer uuid not null references public.profiles(id) on delete cascade,
  technician uuid not null references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null,
  protocol text not null default 'framing-v1' check (protocol='framing-v1'),
  joined timestamptz not null default now(),
  guided_first boolean not null default (random() < 0.5),
  guided_a boolean not null default (random() < 0.5),
  uploaded timestamptz,
  ordinary_ms integer check (ordinary_ms between 1 and 1800000),
  guided_ms integer check (guided_ms between 1 and 1800000),
  ordinary_aligned boolean,
  aligned boolean,
  reviewed timestamptz,
  ordinary_rating text check (ordinary_rating in ('yes','no','unsure')),
  guided_rating text check (guided_rating in ('yes','no','unsure')),
  -- Three temporary, metadata-free previews. Purge on review, expiry or withdrawal.
  previews jsonb,
  check ((uploaded is null)=(ordinary_ms is null) and (uploaded is null)=(guided_ms is null)
    and (uploaded is null)=(ordinary_aligned is null) and (uploaded is null)=(aligned is null)),
  check ((reviewed is null)=(ordinary_rating is null) and (reviewed is null)=(guided_rating is null)),
  check (reviewed is null or (uploaded is not null and previews is null)),
  check (previews is null or (uploaded is not null and jsonb_typeof(previews)='array'
    and jsonb_array_length(previews)=3 and octet_length(previews::text)<=500000))
);
create index framing_farmer on cropwatch_private.framing_trials(farmer);
create index framing_tech on cropwatch_private.framing_trials(technician,uploaded);
create index framing_pending on cropwatch_private.framing_trials(uploaded) where previews is not null;
alter table cropwatch_private.framing_trials enable row level security;
revoke all on cropwatch_private.framing_trials from public,anon,authenticated,service_role;

create function cropwatch_private.expire_framing() returns void
language sql security invoker set search_path='' as $$
  update cropwatch_private.framing_trials set previews=null
  where previews is not null and uploaded<=now()-interval '7 days';
$$;
revoke all on function cropwatch_private.expire_framing() from public,anon,authenticated;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('cropwatch-framing-expiry','17 * * * *','select cropwatch_private.expire_framing()');
  end if;
end; $$;

create function cropwatch_private.fieldlens_framing(p_actor uuid,p_session uuid,p_case uuid,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  op text:=a->>'action';
  f cropwatch_private.framing_trials;
  i public.incidents;
  ass public.assignments;
  active_case boolean;
  current_assignment boolean;
  status_name text;
  cutoff timestamptz:=now()-interval '7 days';
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
     cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null then raise insufficient_privilege; end if;
  -- Opportunistic cleanup also covers installations without pg_cron.
  if op in ('summary','queue') and who in ('administrator','technician') then
    perform cropwatch_private.expire_framing();
  end if;
  if op='summary' and who='administrator' then
    -- Both arms have exactly the same denominator. Suppress the entire result before release.
    return (select case when count(distinct t.farmer)<5 then '{"pending":true}'::jsonb else
      jsonb_build_object('farmers',count(distinct t.farmer),'pairs',count(*),
        'ordinary',jsonb_build_object('aligned',count(*) filter(where t.ordinary_aligned),
          'yes',count(*) filter(where t.ordinary_rating='yes'),
          'unsure',count(*) filter(where t.ordinary_rating='unsure'),
          'ms',percentile_cont(0.5) within group(order by t.ordinary_ms)),
        'guided',jsonb_build_object('aligned',count(*) filter(where t.aligned),
          'yes',count(*) filter(where t.guided_rating='yes'),
          'unsure',count(*) filter(where t.guided_rating='unsure'),
          'ms',percentile_cont(0.5) within group(order by t.guided_ms)),
        'both',count(*) filter(where t.guided_rating='yes' and t.ordinary_rating='yes'),
        'neither',count(*) filter(where t.guided_rating<>'yes' and t.ordinary_rating<>'yes'),
        'deltaMs',percentile_cont(0.5) within group(order by t.guided_ms-t.ordinary_ms))
      end from cropwatch_private.framing_trials t
      join public.profiles owner on owner.id=t.farmer and owner.active and owner.role='farmer'
      where t.reviewed is not null);
  elsif op='queue' and who='technician' then
    return (select jsonb_build_object('items',coalesce(jsonb_agg(to_jsonb(q) order by q.expires),'[]'::jsonb))
      from (select c.id,c.reference_number as ref,t.uploaded+interval '7 days' as expires
        from cropwatch_private.framing_trials t join public.incidents c on c.id=t.incident_id
        join public.assignments s on s.incident_id=c.id and s.technician_id=t.technician and s.assigned_at=t.assigned_at
        join public.profiles owner on owner.id=t.farmer and owner.id=c.farmer_id and owner.active and owner.role='farmer'
        where t.technician=p_actor and t.previews is not null and t.uploaded>cutoff
          and c.status in ('Assigned','Under Investigation','Needs More Information','Verified')
          and cropwatch_private.user_reads_case(p_actor,c.id)
        order by t.uploaded limit 20) q);
  end if;
  if who not in ('farmer','technician') or p_case is null then raise insufficient_privilege; end if;
  -- Serialize starts, submissions, rating and erasure against reassignment.
  if op='read' then
    select * into i from public.incidents where id=p_case for share;
  else
    select * into i from public.incidents where id=p_case for update;
  end if;
  select * into ass from public.assignments where incident_id=p_case for share;
  if i.id is null or cropwatch_private.user_reads_case(p_actor,p_case) is not true or
     (who='farmer' and i.farmer_id is distinct from p_actor) or
     (who='technician' and ass.technician_id is distinct from p_actor) then raise insufficient_privilege; end if;
  select * into f from cropwatch_private.framing_trials where incident_id=p_case for update;
  active_case:=i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
    and exists(select 1 from public.profiles where id=ass.technician_id and active and role='technician')
    and exists(select 1 from public.profiles where id=i.farmer_id and active and role='farmer');
  if f.trial is not null and f.farmer is distinct from i.farmer_id then raise insufficient_privilege; end if;
  if op='start' and who='farmer' then
    if not active_case or a->>'protocol' is distinct from 'framing-v1' then raise insufficient_privilege; end if;
    if f.trial is null then
      insert into cropwatch_private.framing_trials(incident_id,farmer,technician,assigned_at)
        values(p_case,p_actor,ass.technician_id,ass.assigned_at) returning * into f;
    end if;
  elsif op='withdraw' and who='farmer' then
    if f.trial is not null and f.trial::text is distinct from a->>'trial' then raise sqlstate 'CW409'; end if;
    delete from cropwatch_private.framing_trials where incident_id=p_case;
    return jsonb_build_object('state',case when active_case then 'ready' else 'hidden' end);
  elsif op in ('submit','rate') then
    if (op='submit' and who<>'farmer') or (op='rate' and who<>'technician') then raise insufficient_privilege; end if;
    if f.trial is null or f.trial::text is distinct from a->>'trial' or not active_case
      or (f.technician,f.assigned_at) is distinct from (ass.technician_id,ass.assigned_at) then raise sqlstate 'CW409'; end if;
    if op='submit' then
      if f.uploaded is not null then raise sqlstate 'CW409'; end if;
      if (jsonb_typeof(a->'previews')='array' and jsonb_array_length(a->'previews')=3
          and jsonb_typeof(a->'ordinaryAligned')='boolean'
          and jsonb_typeof(a->'aligned')='boolean'
          and (a->>'ordinary')::integer between 1 and 1800000 and (a->>'guided')::integer between 1 and 1800000) is not true
        then raise invalid_parameter_value; end if;
      update cropwatch_private.framing_trials set uploaded=now(),previews=a->'previews',
        ordinary_aligned=(a->>'ordinaryAligned')::boolean,
        ordinary_ms=(a->>'ordinary')::integer,guided_ms=(a->>'guided')::integer,aligned=(a->>'aligned')::boolean
        where incident_id=p_case returning * into f;
    else
      if f.previews is null or f.uploaded<=cutoff then raise sqlstate 'CW409'; end if;
      if (a->>'a' in ('yes','no','unsure') and a->>'b' in ('yes','no','unsure')) is not true then raise invalid_parameter_value; end if;
      update cropwatch_private.framing_trials set reviewed=now(),previews=null,
        ordinary_rating=case when guided_a then a->>'b' else a->>'a' end,
        guided_rating=case when guided_a then a->>'a' else a->>'b' end
        where incident_id=p_case returning * into f;
    end if;
  elsif op is distinct from 'read' then raise insufficient_privilege; end if;
  if f.trial is null then
    return jsonb_build_object('state',case when who='farmer' and active_case then 'ready' else 'hidden' end);
  end if;
  current_assignment:=active_case and (f.technician,f.assigned_at) is not distinct from (ass.technician_id,ass.assigned_at);
  if f.previews is not null and (not current_assignment or f.uploaded<=cutoff) then
    update cropwatch_private.framing_trials set previews=null where incident_id=p_case returning * into f;
  end if;
  status_name:=case when f.reviewed is not null then 'done' when not current_assignment then 'inactive'
    when f.uploaded is null then 'capture' when f.previews is null then 'expired' else 'waiting' end;
  if who='farmer' then
    return jsonb_build_object('trial',f.trial,'state',status_name,'guidedFirst',f.guided_first,
      'aligned',f.aligned,'expires',f.uploaded+interval '7 days');
  end if;
  if not current_assignment or status_name not in ('waiting','done') then return '{"state":"hidden"}'::jsonb; end if;
  if status_name='done' then return '{"state":"done"}'::jsonb; end if;
  -- Only display order is exposed. Never include timing, method, alignment or upload order.
  return jsonb_build_object('state','review','trial',f.trial,'expires',f.uploaded+interval '7 days',
    'images',jsonb_build_array(f.previews->0,f.previews->(case when f.guided_a then 2 else 1 end),
      f.previews->(case when f.guided_a then 1 else 2 end)));
end; $$;

create function public.cw_fieldlens_framing(p_actor uuid,p_session uuid,p_case uuid,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_framing(p_actor,p_session,p_case,a);
$$;
revoke all on function public.cw_fieldlens_framing(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_framing(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_framing(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_framing(uuid,uuid,uuid,jsonb) to service_role;
commit;
