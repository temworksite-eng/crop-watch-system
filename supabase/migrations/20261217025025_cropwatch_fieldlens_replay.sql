begin;

-- One minimal receipt for each authorized run. Never store the result or an incident link.
create table cropwatch_private.fieldlens_replay_runs (
  id uuid primary key default gen_random_uuid(),
  administrator uuid not null references public.profiles(id) on delete cascade,
  area text not null check (area ~ '^[0-9]{10}$'),
  last_month date not null,
  protocol text not null check (protocol='seasonal-v1'),
  confirmed_at timestamptz not null default now()
);
create index fieldlens_replay_actor on cropwatch_private.fieldlens_replay_runs(administrator,confirmed_at);
alter table cropwatch_private.fieldlens_replay_runs enable row level security;
revoke all on cropwatch_private.fieldlens_replay_runs from public,anon,authenticated,service_role;

create function cropwatch_private.fieldlens_replay(
  p_actor uuid,p_session uuid,p_area text,p_through text,p_protocol text,p_confirmed boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  -- Reserve the most recent completed month as a full follow-up window.
  cutoff date:=date_trunc('month',now() at time zone 'Asia/Manila')::date;
  last_month date:=(cutoff-interval '2 months')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select 1 from public.profiles where id=p_actor and active and role='administrator')
    or p_confirmed is not true or p_protocol is distinct from 'seasonal-v1' then
    raise insufficient_privilege;
  end if;
  if p_area is null or p_area !~ '^[0-9]{10}$' then raise invalid_parameter_value; end if;
  if p_through is distinct from to_char(last_month,'YYYY-MM') then raise sqlstate 'CW409'; end if;
  insert into cropwatch_private.fieldlens_replay_runs(administrator,area,last_month,protocol)
    values(p_actor,p_area,last_month,p_protocol);

  return (with reviews as materialized (
    -- Same unit and exclusions as the Phase 2 summary. No historical row leaves the database.
    select r.incident_id,i.farmer_id,lower(btrim(i.crop)) crop,r.sign,
      date_trunc('month',r.created_at at time zone 'Asia/Manila')::date m,
      least(4,1+(extract(day from r.created_at at time zone 'Asia/Manila')::int-1)/7) band
    from public.fieldlens_reviews r join public.incidents i on i.id=r.incident_id
    where i.municipality_code=p_area and i.status<>'Rejected' and r.sign<>'mixed'
      and r.created_at>=((cutoff-interval '25 months') at time zone 'Asia/Manila')
      and r.created_at<((cutoff-interval '1 month') at time zone 'Asia/Manila')
  ), activity as (
    select m,crop,count(distinct farmer_id)::int reporters,count(distinct band)=4 covered
    from reviews group by m,crop
  ), totals as (
    select m,crop,sign,count(distinct farmer_id)::int n
    from reviews group by m,crop,sign having count(distinct farmer_id)>=5
  ), targets as materialized (
    select * from totals where m>=cutoff-interval '13 months'
  ), checks as (
    -- First comparable Phase 9 assessment per farmer in the *following* month.
    -- Require observation and entry in that window to exclude late backfills.
    select distinct on (r.m,r.crop,r.sign,r.farmer_id) r.m,r.crop,r.sign,
      (v.sign=r.sign and v.evidence='consistent') corroborated
    from targets t join reviews r using(m,crop,sign)
    join cropwatch_private.fieldlens_investigations v on v.incident_id=r.incident_id
    where v.observed_on>=r.m+interval '1 month' and v.observed_on<r.m+interval '2 months'
      and v.recorded_at>=((r.m+interval '1 month') at time zone 'Asia/Manila')
      and v.recorded_at<((r.m+interval '2 months') at time zone 'Asia/Manila')
      and v.observed_on<=(v.recorded_at at time zone 'Asia/Manila')::date
      and v.evidence<>'unchecked' and v.sign<>'mixed'
    order by r.m,r.crop,r.sign,r.farmer_id,v.observed_on,v.recorded_at,v.incident_id,v.assigned_at
  ), assessments as (
    select m,crop,sign,
      case when count(*) filter(where corroborated)*2>count(*) then 'support'
           when count(*) filter(where corroborated)*2<count(*) then 'different'
           else 'split' end verdict
    from checks group by m,crop,sign having count(*)>=5
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'month',to_char(t.m,'YYYY-MM'),'crop',t.crop,'sign',t.sign,'current',t.n,'previous',prev.n,
    'reporters',a.reporters,'annual',past.n,'annualReporters',b.reporters,
    'covered',a.covered and coalesce(b.covered,false),'verdict',coalesce(v.verdict,'unknown')
  ) order by t.m desc,t.crop,t.sign),'[]'::jsonb)
  from targets t join activity a using(m,crop)
  left join totals prev on prev.m=t.m-interval '1 month' and prev.crop=t.crop and prev.sign=t.sign
  left join totals past on past.m=t.m-interval '1 year' and past.crop=t.crop and past.sign=t.sign
  left join activity b on b.m=past.m and b.crop=past.crop
  left join assessments v on v.m=t.m and v.crop=t.crop and v.sign=t.sign);
end;
$$;

create function public.cw_fieldlens_replay(
  p_actor uuid,p_session uuid,p_area text,p_through text,p_protocol text,p_confirmed boolean
) returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_replay(p_actor,p_session,p_area,p_through,p_protocol,p_confirmed);
$$;
revoke all on function public.cw_fieldlens_replay(uuid,uuid,text,text,text,boolean),
  cropwatch_private.fieldlens_replay(uuid,uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_replay(uuid,uuid,text,text,text,boolean),
  cropwatch_private.fieldlens_replay(uuid,uuid,text,text,text,boolean) to service_role;
commit;
