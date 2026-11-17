begin;

alter table public.verified_diagnoses add column if not exists impact text check (impact in ('Low','Moderate','High'));
create or replace function cropwatch_private.verified_finding_impact(p_case uuid,p_category text,p_condition text,p_impact text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); existing text;
begin
  perform public.cw_record_verified_finding(p_case,p_category,p_condition);
  if p_impact is null then return; end if;
  if p_impact not in ('Low','Moderate','High') then raise exception using errcode='22023',message='Choose a verified impact rating.'; end if;
  select d.impact into existing from public.verified_diagnoses d where d.incident_id=p_case for update;
  if existing is not null and existing<>p_impact then
    raise exception using errcode='CW409',message='A verified impact rating already exists.';
  end if;
  if existing is null then
    update public.verified_diagnoses set impact=p_impact where incident_id=p_case;
    insert into public.audit_events(actor_id,action,details) values(actor,'verified_impact',jsonb_build_object('case_id',p_case,'impact',p_impact));
  end if;
end;
$$;
create or replace function public.cw_verified_finding_impact(p_case uuid,p_category text,p_condition text,p_impact text)
returns void language sql security invoker set search_path='' as $$
  select cropwatch_private.verified_finding_impact(p_case,p_category,p_condition,p_impact);
$$;
revoke all on function cropwatch_private.verified_finding_impact(uuid,text,text,text),public.cw_verified_finding_impact(uuid,text,text,text)
  from public,anon,authenticated;
grant execute on function cropwatch_private.verified_finding_impact(uuid,text,text,text),public.cw_verified_finding_impact(uuid,text,text,text)
  to authenticated;

create table if not exists cropwatch_private.station_contact_hours (
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  hour timestamptz not null, contacts integer not null default 1 check(contacts>0),
  primary key(station_id,hour)
);
create table if not exists cropwatch_private.sync_operation_events (
  id bigint generated always as identity primary key,
  kind text not null check(kind in ('session','part','validated')),
  created_at timestamptz not null default now()
);
create index if not exists cw_sync_operation_time on cropwatch_private.sync_operation_events(created_at);
alter table cropwatch_private.station_contact_hours enable row level security;
alter table cropwatch_private.sync_operation_events enable row level security;
revoke all on cropwatch_private.station_contact_hours,cropwatch_private.sync_operation_events from public,anon,authenticated;
grant select,delete on cropwatch_private.station_contact_hours,cropwatch_private.sync_operation_events to service_role;

create or replace function cropwatch_private.observe_station_contact()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.last_contact is not null and new.last_contact is distinct from old.last_contact then
    insert into cropwatch_private.station_contact_hours(station_id,hour)
      values(new.id,date_trunc('hour',new.last_contact,'UTC')) on conflict(station_id,hour)
      do update set contacts=station_contact_hours.contacts+1;
  end if;
  return new;
end;
$$;
create or replace function cropwatch_private.observe_sync()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then insert into cropwatch_private.sync_operation_events(kind) values('session');
  elsif new.next_part>old.next_part then insert into cropwatch_private.sync_operation_events(kind) values('part');
  elsif old.media_id is null and new.media_id is not null then insert into cropwatch_private.sync_operation_events(kind) values('validated');
  end if;
  return new;
end;
$$;
revoke all on function cropwatch_private.observe_station_contact(),cropwatch_private.observe_sync() from public,anon,authenticated;
drop trigger if exists cw_observe_station_contact on cropwatch_private.sensor_stations;
create trigger cw_observe_station_contact after update of last_contact on cropwatch_private.sensor_stations
  for each row execute function cropwatch_private.observe_station_contact();
drop trigger if exists cw_observe_sync on cropwatch_private.resumable_media;
create trigger cw_observe_sync after insert or update of next_part,media_id on cropwatch_private.resumable_media
  for each row execute function cropwatch_private.observe_sync();

create or replace function cropwatch_private.operations_analytics(p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); role text:=cropwatch_private.current_role(); window_start timestamptz;
begin
  if actor is null or role not in ('technician','administrator') then
    raise exception using errcode='42501',message='Operational analytics are limited to authorized staff.';
  end if;
  if p_days is null or p_days not in (30,90,365) then raise exception using errcode='22023',message='Choose a reporting period.'; end if;
  window_start:=now()-make_interval(days=>p_days);
  return (with cohort as materialized (
    select i.id,i.farmer_id,i.barangay_code from public.incidents i where i.created_at>=window_start
      and (role='administrator' or cropwatch_private.can_read_case(i.id))
  ), visible_stations as materialized (
    select s.id,s.name,s.created_at from cropwatch_private.sensor_stations s where cropwatch_private.can_read_station(s.id)
  ), jobs as materialized (
    select j.* from cropwatch_private.analysis_jobs j join cropwatch_private.ai_research a on a.id=j.research_id
    where a.revoked_at is null and a.consented_at=j.consent_at and j.created_at>=window_start
      and (role='administrator' or cropwatch_private.can_read_case(a.incident_id))
  ), rows as (
    select 'impact' kind,coalesce(d.impact,'Unrecorded') label,count(*) total
      from cohort c left join public.verified_diagnoses d on d.incident_id=c.id group by 2
    union all select 'barangay',c.barangay_code,count(*) from cohort c
      where role='administrator' and c.barangay_code is not null group by c.barangay_code having count(distinct c.farmer_id)>=5
    union all select 'analysis',j.state,count(*) from jobs j group by j.state
    union all select 'analysis_result',coalesce(j.outcome->>'reason',j.outcome->>'state'),count(*)
      from jobs j where j.outcome is not null group by 2
    union all select 'photo_quality',q.flag,count(*)
      from jobs j cross join lateral jsonb_array_elements_text(j.outcome->'quality') q(flag) group by q.flag
    union all select 'review',v.decision,count(*) from jobs j join cropwatch_private.analysis_reviews v on v.job_id=j.id group by v.decision
    union all select 'push',p.outcome,count(*) from cropwatch_private.push_operation_events p
      where role='administrator' and p.created_at>=window_start group by p.outcome
    union all select 'sync',x.kind,count(*) from cropwatch_private.sync_operation_events x
      where role='administrator' and x.created_at>=window_start group by x.kind
    union all select 'readings',r.sensor_type,count(*) from visible_stations s join cropwatch_private.sensor_readings r on r.station_id=s.id
      where r.measured_at>=window_start group by r.sensor_type
  )
  select jsonb_build_object('groups',coalesce((select jsonb_agg(to_jsonb(r) order by r.kind,r.total desc,r.label) from rows r),'[]'::jsonb),
    'stations',coalesce((select jsonb_agg(to_jsonb(s) order by s.label) from (
      select st.name as label,count(h.hour) observed_hours,
        coalesce(sum(h.contacts),0) contacts,
        greatest(0,floor(extract(epoch from date_trunc('hour',now(),'UTC')-
          greatest(date_trunc('hour',window_start,'UTC'),date_trunc('hour',st.created_at,'UTC')))/3600)) expected_hours
        from visible_stations st left join cropwatch_private.station_contact_hours h on h.station_id=st.id
          and h.hour>=date_trunc('hour',window_start,'UTC') and h.hour<date_trunc('hour',now(),'UTC')
        group by st.id,st.name,st.created_at
    ) s),'[]'::jsonb)));
end;
$$;
create or replace function public.cw_operations_analytics(p_days integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.operations_analytics(p_days);
$$;
revoke all on function cropwatch_private.operations_analytics(integer),public.cw_operations_analytics(integer) from public,anon,authenticated;
grant execute on function cropwatch_private.operations_analytics(integer),public.cw_operations_analytics(integer) to authenticated;

create or replace function public.cw_operations_export_day(p_day date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare start_at timestamptz:=p_day::timestamp at time zone 'Asia/Manila'; end_at timestamptz:=(p_day+1)::timestamp at time zone 'Asia/Manila';
begin
  if p_day is null or end_at>now() or start_at<now()-interval '181 days' then
    raise exception using errcode='22023',message='Choose a closed reporting day within the retention window.';
  end if;
  return jsonb_build_object('schema_version',1,'day',p_day,
    'reports',(select count(*) from public.incidents where created_at>=start_at and created_at<end_at),
    'gateway_contact_hours',(select count(*) from cropwatch_private.station_contact_hours where hour>=start_at and hour<end_at),
    'push',(select coalesce(jsonb_object_agg(outcome,total),'{}'::jsonb) from (
      select outcome,count(*) total from cropwatch_private.push_operation_events where created_at>=start_at and created_at<end_at group by outcome
    ) r),
    'sync',(select coalesce(jsonb_object_agg(kind,total),'{}'::jsonb) from (
      select kind,count(*) total from cropwatch_private.sync_operation_events where created_at>=start_at and created_at<end_at group by kind
    ) r));
end;
$$;
create or replace function public.cw_prune_operations()
returns integer language plpgsql security invoker set search_path='' as $$
declare total integer; removed integer;
begin
  delete from cropwatch_private.sync_operation_events where created_at<now()-interval '180 days';
  get diagnostics total=row_count;
  delete from cropwatch_private.push_operation_events where created_at<now()-interval '180 days';
  get diagnostics removed=row_count;
  total:=total+removed;
  delete from cropwatch_private.station_contact_hours where hour<now()-interval '365 days';
  get diagnostics removed=row_count;
  return total+removed;
end;
$$;
revoke all on function public.cw_operations_export_day(date),public.cw_prune_operations() from public,anon,authenticated;
grant execute on function public.cw_operations_export_day(date),public.cw_prune_operations() to service_role;

create or replace function public.cw_dashboard_summary()
returns jsonb language sql stable security invoker set search_path = '' as $$
  with visible as materialized (
    select status, crop, created_at, verified_at from public.incidents
  ), counts as (
    select count(*) as total,
      count(*) filter (where status not in ('Rejected', 'Resolved', 'Closed')) as active,
      count(*) filter (where status in ('Submitted', 'Under Review')) as awaiting,
      count(*) filter (where status in ('Assigned','Under Investigation','Needs More Information','Verified')) as ongoing,
      count(*) filter (where status = 'Under Review') as under_review,
      count(*) filter (where status = 'Resolved') as resolved,
      count(*) filter (where status = 'Needs More Information') as more_info,
      count(*) filter (where status = 'Assigned') as queued,
      count(*) filter (where verified_at is not null) as verified,
      count(*) filter (where status in ('Rejected', 'Resolved', 'Closed')) as closed
    from visible
  ), months as (
    select to_char(m, 'YYYY-MM') as label, count(v.created_at) as count
    from generate_series(date_trunc('month', now() at time zone 'Asia/Manila') - interval '5 months',
                         date_trunc('month', now() at time zone 'Asia/Manila'), interval '1 month') m
    left join visible v on v.created_at >= (m at time zone 'Asia/Manila')
      and v.created_at < ((m + interval '1 month') at time zone 'Asia/Manila')
    group by m
  )
  select to_jsonb(counts) || jsonb_build_object(
    'by_status', coalesce((select jsonb_agg(to_jsonb(g) order by g.label) from
      (select status as label, count(*) as count from visible group by status) g), '[]'::jsonb),
    'by_crop', coalesce((select jsonb_agg(to_jsonb(g) order by g.count desc, g.label) from
      (select min(crop) as label, count(*) as count from visible group by lower(crop) order by count desc, min(crop) limit 8) g), '[]'::jsonb),
    'by_month', (select jsonb_agg(to_jsonb(m) order by m.label) from months m)
  ) from counts;
$$;

notify pgrst,'reload schema';
commit;
