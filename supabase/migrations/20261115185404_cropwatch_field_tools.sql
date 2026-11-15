begin;

create table public.verified_diagnoses (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  recorded_by uuid not null references public.profiles(id),
  category text not null check (category in ('Pest','Disease','Abiotic stress','Other','Inconclusive')),
  condition text not null check (char_length(btrim(condition)) between 3 and 120),
  created_at timestamptz not null default now()
);
alter table public.verified_diagnoses enable row level security;
revoke all on public.verified_diagnoses from public,anon,authenticated;
grant select on public.verified_diagnoses to authenticated;
create policy cw_diagnosis_read on public.verified_diagnoses for select to authenticated
  using (cropwatch_private.can_read_case(incident_id));

create function public.cw_record_verified_finding(p_case uuid,p_category text,p_condition text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); prior public.verified_diagnoses; verified timestamptz;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'technician' then
    raise exception using errcode='42501',message='Only the assigned Technician can record a verified finding.';
  end if;
  select i.verified_at into verified from public.incidents i where i.id=p_case for update;
  if not found or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Only the assigned Technician can record a verified finding.';
  end if;
  if verified is null then
    raise exception using errcode='CW409',message='Verify this case before recording a structured finding.';
  end if;
  select * into prior from public.verified_diagnoses d where d.incident_id=p_case;
  if found then
    if (prior.category,prior.condition) is distinct from (p_category,btrim(p_condition)) then
      raise exception using errcode='CW409',message='A structured finding already exists. Refresh this case.';
    end if;
    return;
  end if;
  insert into public.verified_diagnoses(incident_id,recorded_by,category,condition) values(p_case,actor,p_category,btrim(p_condition));
exception when check_violation or not_null_violation then
  raise exception using errcode='22023',message='Choose a valid category and verified finding.';
end;
$$;
revoke all on function public.cw_record_verified_finding(uuid,text,text) from public,anon,authenticated;
grant execute on function public.cw_record_verified_finding(uuid,text,text) to authenticated;

create function public.cw_case_analytics(p_days integer) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare actor_role text := cropwatch_private.current_role();
begin
  if actor_role is null or actor_role not in ('administrator','technician') then
    raise exception using errcode='42501',message='Analytics are available to authorized staff.';
  end if;
  if p_days is null or p_days not in (30,90,365) then
    raise exception using errcode='22023',message='Choose a 30, 90, or 365 day reporting period.';
  end if;
  return (
    with visible as materialized (
      select i.id,i.created_at,i.crop,i.status,i.suspected_type,i.verified_at,i.barangay_name,i.symptoms,i.observed_on
      from public.incidents i
      where i.created_at >= (date_trunc('day',now() at time zone 'Asia/Manila')-(p_days-1)*interval '1 day') at time zone 'Asia/Manila'
        and i.created_at <= now()
    ), timings as (
      select i.id,
        extract(epoch from min(h.created_at) filter(where h.to_status<>'Submitted' and h.actor_role is distinct from 'farmer')-i.created_at)/3600 as first_hours,
        extract(epoch from min(h.created_at) filter(where h.to_status='Resolved')-i.created_at)/3600 as resolution_hours
      from visible i left join public.status_history h on h.incident_id=i.id and h.created_at>=i.created_at
      group by i.id,i.created_at
    ), groups as (
      select 'status' kind,v.status label,count(*)::int total from visible v group by v.status
      union all select 'crop',min(v.crop),count(*)::int from visible v group by lower(btrim(v.crop))
      union all select 'suspected',v.suspected_type,count(*)::int from visible v group by v.suspected_type
      union all select 'verified',d.category,count(*)::int from visible v join public.verified_diagnoses d on d.incident_id=v.id group by d.category
      union all select 'conditions',d.condition,count(*)::int from visible v join public.verified_diagnoses d on d.incident_id=v.id group by d.condition
      union all select 'period',to_char(v.created_at at time zone 'Asia/Manila','YYYY-MM'),count(*)::int from visible v group by 2
      union all select 'workload',p.full_name,count(*)::int from visible v
        join public.assignments a on a.incident_id=v.id join public.profiles p on p.id=a.technician_id
        where actor_role='administrator' and v.status not in ('Resolved','Closed','Rejected') group by p.id,p.full_name
    ), geo as (
      select i.municipality_code label,count(*)::int total from public.incidents i
      where actor_role='administrator' and i.municipality_code is not null
        and i.created_at >= date_trunc('year',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
        and i.created_at <= now()
      group by i.municipality_code having count(distinct i.farmer_id)>=5
    ), rolling as (
      select count(*)::int total,
        count(*) filter(where status='Needs More Information')::int waiting,
        count(*) filter(where verified_at is not null)::int verified_cases,
        count(*) filter(where nullif(btrim(barangay_name),'') is not null)::int has_area,
        count(*) filter(where nullif(btrim(symptoms),'') is not null)::int has_symptoms,
        count(*) filter(where observed_on is not null)::int has_observed_date
      from visible
    )
    select jsonb_build_object('days',p_days,'counts',to_jsonb(rolling),
      'groups',coalesce((select jsonb_agg(to_jsonb(g) order by g.kind,g.total desc,g.label) from groups g),'[]'::jsonb),
      'geography',coalesce((select jsonb_agg(to_jsonb(g) order by g.total desc,g.label) from geo g),'[]'::jsonb),
      'reassignments',(select count(*) from public.case_actions a join visible v on v.id=a.incident_id where a.action_type='transfer'),
      'timing',(select jsonb_build_object(
        'first_count',count(first_hours),'first_average',round(avg(first_hours),1),
        'first_median',round((percentile_cont(0.5) within group (order by first_hours))::numeric,1),
        'resolution_count',count(resolution_hours),'resolution_average',round(avg(resolution_hours),1),
        'resolution_median',round((percentile_cont(0.5) within group (order by resolution_hours))::numeric,1)) from timings)
    ) from rolling
  );
end;
$$;
revoke all on function public.cw_case_analytics(integer) from public,anon,authenticated;
grant execute on function public.cw_case_analytics(integer) to authenticated;

create table cropwatch_private.field_preferences (
  module text primary key check (module in ('sensors','aiConsent','photoGuide')),
  enabled boolean not null
);
alter table cropwatch_private.field_preferences enable row level security;
revoke all on cropwatch_private.field_preferences from public,anon,authenticated;
grant select on cropwatch_private.field_preferences to service_role;
insert into cropwatch_private.field_preferences values ('sensors',false),('aiConsent',false),('photoGuide',false);
create function public.cw_field_preferences() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if cropwatch_private.active_user_id() is null then
    raise exception using errcode='42501',message='Sign in to view CropWatch field tools.';
  end if;
  return (select jsonb_object_agg(f.module,f.enabled) from cropwatch_private.field_preferences f);
end;
$$;
create function public.cw_set_field_preference(p_module text,p_enabled boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id();
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only Administrators can manage module availability.';
  end if;
  if p_enabled is null or not exists(select 1 from cropwatch_private.field_preferences f where f.module=p_module) then
    raise exception using errcode='22023',message='Choose a CropWatch module.';
  end if;
  update cropwatch_private.field_preferences f set enabled=p_enabled
    where f.module=p_module and f.enabled is distinct from p_enabled;
  if found then insert into public.audit_events(actor_id,action,details)
    values(actor,'field_module_availability',jsonb_build_object('module',p_module,'enabled',p_enabled)); end if;
end;
$$;
revoke all on function public.cw_field_preferences(),public.cw_set_field_preference(text,boolean) from public,anon,authenticated;
grant execute on function public.cw_field_preferences(),public.cw_set_field_preference(text,boolean) to authenticated;

create table cropwatch_private.sensor_stations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 80),
  area_code text not null check (area_code ~ '^[0-9]{10}$'),
  sample_seconds integer not null check (sample_seconds between 60 and 86400),
  calibration jsonb not null default '{}' check (jsonb_typeof(calibration)='object'),
  active boolean not null default false,
  credential_hash text unique check(credential_hash ~ '^[a-f0-9]{64}$'),
  last_sequence bigint not null default 0,
  last_contact timestamptz,
  power_percent integer check(power_percent between 0 and 100),
  created_at timestamptz not null default now()
);
create unique index cw_one_pilot_station on cropwatch_private.sensor_stations(active) where active;
create table cropwatch_private.sensor_readings (
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  sequence bigint not null check(sequence between 1 and 9007199254740991),
  sensor_type text not null,
  value numeric not null,
  unit text not null,
  measured_at timestamptz not null,
  received_at timestamptz not null default now(),
  area_code text not null,
  quality text not null check (quality in ('valid','provisional','suspect')),
  calibration jsonb not null,
  primary key(station_id,sequence),
  check ((sensor_type='soil_moisture' and unit='%' and value between 0 and 100)
    or (sensor_type='air_temperature' and unit='°C' and value between -40 and 85)
    or (sensor_type='relative_humidity' and unit='%' and value between 0 and 100)
    or (sensor_type='rainfall' and unit='mm' and value between 0 and 500)
    or (sensor_type='soil_ph' and unit='pH' and value between 0 and 14))
);
create index cw_station_reading_time on cropwatch_private.sensor_readings(station_id,measured_at desc,sequence desc);
create table cropwatch_private.sensor_events (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  actor_id uuid not null references public.profiles(id),
  event text not null,
  details jsonb not null,
  created_at timestamptz not null default now()
);
alter table cropwatch_private.sensor_stations enable row level security;
alter table cropwatch_private.sensor_readings enable row level security;
alter table cropwatch_private.sensor_events enable row level security;
revoke all on cropwatch_private.sensor_stations,cropwatch_private.sensor_readings,cropwatch_private.sensor_events from public,anon,authenticated;

create function public.cw_station_manage(p_id uuid,p_action text,p_name text,p_area text,p_sample integer,p_calibration jsonb,p_hash text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); station uuid; current_station cropwatch_private.sensor_stations;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Station management is restricted to Administrators.';
  end if;
  if p_action='register' then
    insert into cropwatch_private.sensor_stations(name,area_code,sample_seconds,calibration,credential_hash)
      values(p_name,p_area,p_sample,p_calibration,p_hash) returning id into station;
  else
    select * into current_station from cropwatch_private.sensor_stations s where s.id=p_id for update;
    if not found then raise exception using errcode='P0002',message='This station is unavailable.'; end if;
    station:=current_station.id;
    case p_action
      when 'activate' then
        if current_station.credential_hash is null then raise exception using errcode='CW409',message='Issue a credential before activating this station.'; end if;
        if exists(select 1 from cropwatch_private.sensor_stations s where s.active and s.id<>station)
          then raise exception using errcode='CW409',message='Deactivate the current pilot before activating another station.'; end if;
        update cropwatch_private.sensor_stations set active=true where id=station;
      when 'deactivate' then update cropwatch_private.sensor_stations set active=false where id=station;
      when 'rotate' then update cropwatch_private.sensor_stations set credential_hash=p_hash where id=station;
      when 'revoke' then update cropwatch_private.sensor_stations set active=false,credential_hash=null where id=station;
      else raise exception using errcode='22023',message='Choose a station action.';
    end case;
  end if;
  insert into cropwatch_private.sensor_events(station_id,actor_id,event,details)
    values(station,actor,p_action,case when p_action='register'
      then jsonb_build_object('name',p_name,'area_code',p_area,'sample_seconds',p_sample,'calibration',p_calibration) else '{}' end);
  return station;
exception when unique_violation then
  raise exception using errcode='CW409',message='One CropWatch pilot station can be active at a time.';
end;
$$;

create function public.cw_stations(p_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); actor_role text := cropwatch_private.current_role();
begin
  if actor is null or actor_role not in ('technician','administrator') then
    raise exception using errcode='42501',message='Station data is available to authorized staff.';
  end if;
  return (select coalesce(jsonb_agg(
    jsonb_build_object('id',s.id,'name',s.name,'area_code',s.area_code,'active',s.active,
      'sample_seconds',s.sample_seconds,'calibration',s.calibration,'last_contact',s.last_contact,
      'power_percent',s.power_percent,
      'state',case when not s.active or s.last_contact is null or s.last_contact<now()-make_interval(secs=>s.sample_seconds*10) then 'Offline'
        when s.last_contact<now()-make_interval(secs=>s.sample_seconds*3) then 'Delayed' else 'Online' end)
    || jsonb_build_object('latest',coalesce((select jsonb_agg(to_jsonb(r) order by r.sensor_type) from (
      select distinct on (b.sensor_type) b.sensor_type,b.value,b.unit,b.measured_at,b.received_at,b.quality from cropwatch_private.sensor_readings b
      where b.station_id=s.id order by b.sensor_type,b.measured_at desc,b.sequence desc
    ) r),'[]'::jsonb))
    || case when actor_role='administrator' then jsonb_build_object('credential_state',
        case when s.credential_hash is null then 'Revoked' else 'Issued' end,'last_sequence',s.last_sequence) else '{}'::jsonb end
    || case when p_id is not null then jsonb_build_object('readings',coalesce((select jsonb_agg(to_jsonb(r) order by r.measured_at desc,r.sequence desc)
        from (select b.sequence,b.sensor_type,b.value,b.unit,b.measured_at,b.received_at,b.quality,b.calibration
          from cropwatch_private.sensor_readings b where b.station_id=s.id order by b.measured_at desc,b.sequence desc limit 100) r),'[]'::jsonb),
        'audit',case when actor_role='administrator' then coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from
          (select b.event,b.details,b.created_at from cropwatch_private.sensor_events b where b.station_id=s.id order by b.created_at desc,b.id desc limit 40) e),'[]'::jsonb)
          else '[]'::jsonb end) else '{}'::jsonb end
    order by s.created_at,s.id),'[]'::jsonb)
    from (select a.* from cropwatch_private.sensor_stations a where (p_id is null or a.id=p_id)
      and (actor_role='administrator' or (a.active and exists(
        select 1 from public.assignments t join public.incidents i on i.id=t.incident_id
          where t.technician_id=actor and i.barangay_code=a.area_code
      ))) order by a.created_at,a.id limit 50) s);
end;
$$;

create function public.cw_station_ingest(p_id uuid,p_hash text,p_readings jsonb,p_power integer)
returns bigint language plpgsql security invoker set search_path='' as $$
declare station cropwatch_private.sensor_stations; reading record; latest bigint; previous bigint:=0; existing cropwatch_private.sensor_readings;
begin
  if not exists(select 1 from cropwatch_private.field_preferences f where f.module='sensors' and f.enabled) then
    raise exception using errcode='CW503',message='The CropWatch sensor pilot is paused.';
  end if;
  select * into station from cropwatch_private.sensor_stations s where s.id=p_id and s.active and s.credential_hash=p_hash for update;
  if not found then raise exception using errcode='42501',message='Station credentials are unavailable.'; end if;
  if p_readings is null or jsonb_typeof(p_readings)<>'array' or jsonb_array_length(p_readings)>12
    or p_power is not null and p_power not between 0 and 100 then
    raise exception using errcode='22023',message='Choose a valid batch or heartbeat.';
  end if;
  latest:=station.last_sequence;
  for reading in select * from jsonb_to_recordset(p_readings) as r(sequence bigint,sensor_type text,value numeric,unit text,measured_at timestamptz,quality text)
  loop
    if reading.sequence is null or reading.sequence<=previous or reading.measured_at is null
       or reading.measured_at>now()+interval '5 minutes' or reading.measured_at<station.created_at-interval '1 day' then
      raise exception using errcode='22023',message='Supply ordered readings with valid measurement times.';
    end if;
    previous:=reading.sequence;
    if reading.sequence<=latest then
      select * into existing from cropwatch_private.sensor_readings r where r.station_id=p_id and r.sequence=reading.sequence;
      if not found or (existing.sensor_type,existing.value,existing.unit,existing.measured_at,existing.quality)
        is distinct from (reading.sensor_type,reading.value,reading.unit,reading.measured_at,reading.quality) then
        raise exception using errcode='CW409',message='This sequence already has a different reading.';
      end if;
    else
      if reading.sequence<>latest+1 then
        raise exception using errcode='CW409',message='Send the missing gateway readings first.';
      end if;
      insert into cropwatch_private.sensor_readings(station_id,sequence,sensor_type,value,unit,measured_at,area_code,quality,calibration)
        values(p_id,reading.sequence,reading.sensor_type,reading.value,reading.unit,reading.measured_at,station.area_code,
          reading.quality,coalesce(station.calibration->reading.sensor_type,'{}'::jsonb));
      latest:=reading.sequence;
    end if;
  end loop;
  update cropwatch_private.sensor_stations set last_sequence=latest,last_contact=now(),
    power_percent=coalesce(p_power,power_percent) where id=p_id;
  return latest;
exception when check_violation or not_null_violation then
  raise exception using errcode='22023',message='Check sensor types, units, values and quality.';
end;
$$;

create table cropwatch_private.ai_research (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents(id) on delete cascade,
  image_id uuid not null,
  farmer_id uuid not null references public.profiles(id),
  consent_version text not null default '2026-11-16-v1',
  consented_at timestamptz,
  revoked_at timestamptz,
  result jsonb,
  model_name text,
  model_version text,
  analyzed_at timestamptz,
  unique (incident_id,image_id),
  check ((result is null and model_name is null and model_version is null and analyzed_at is null)
    or (jsonb_typeof(result)='object' and model_name is not null and model_version is not null and analyzed_at is not null))
);
create table cropwatch_private.ai_research_events (
  id uuid primary key default gen_random_uuid(),
  research_id uuid not null references cropwatch_private.ai_research(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  decision text not null check(decision in ('consented','revoked','agree','disagree','inconclusive')),
  created_at timestamptz not null default now()
);
alter table cropwatch_private.ai_research enable row level security;
alter table cropwatch_private.ai_research_events enable row level security;
revoke all on cropwatch_private.ai_research,cropwatch_private.ai_research_events from public,anon,authenticated;

create function public.cw_ai_research(p_case uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if cropwatch_private.active_user_id() is null or not cropwatch_private.can_read_case(p_case)
    or not exists(select 1 from public.incidents i where i.id=p_case) then
    raise exception using errcode='P0002',message='This research record is unavailable.';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'image_id',r.image_id,'consent_version',r.consent_version,'consented_at',r.consented_at,'revoked_at',r.revoked_at,
      'state',case when r.revoked_at is not null then 'Consent withdrawn' when r.result is null then 'Awaiting a validated model' else 'Research result available' end,
      'outcome',case when r.revoked_at is null then r.result end,
      'model_name',case when r.revoked_at is null then r.model_name end,
      'model_version',case when r.revoked_at is null then r.model_version end,
      'analyzed_at',case when r.revoked_at is null then r.analyzed_at end,
      'history',coalesce((select jsonb_agg(jsonb_build_object('decision',e.decision,'created_at',e.created_at) order by e.created_at,e.id)
        from cropwatch_private.ai_research_events e where e.research_id=r.id),'[]'::jsonb)) order by r.consented_at,r.id),'[]'::jsonb)
    from cropwatch_private.ai_research r where r.incident_id=p_case);
end;
$$;
create function public.cw_ai_consent(p_case uuid,p_image uuid,p_allow boolean) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); research uuid;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'farmer' or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Only the Farmer who owns this report can manage this consent.';
  end if;
  if p_allow is null or not (
    exists(select 1 from public.case_attachments a where a.incident_id=p_case and a.id=p_image and a.action_id is null
      and a.uploaded_by=actor and a.content_type like 'image/%')
    or exists(select 1 from public.incident_photos a where a.incident_id=p_case and a.id=p_image)
  ) then
    raise exception using errcode='P0002',message='Choose a report photo that you submitted.';
  end if;
  if p_allow then
    if not exists(select 1 from cropwatch_private.field_preferences f where f.module='aiConsent' and f.enabled) then
      raise exception using errcode='CW503',message='New photo research consent is paused.';
    end if;
    insert into cropwatch_private.ai_research(incident_id,image_id,farmer_id,consented_at)
      values(p_case,p_image,actor,now()) on conflict(incident_id,image_id) do update set consented_at=now(),revoked_at=null
      where ai_research.farmer_id=actor and ai_research.revoked_at is not null returning id into research;
  else
    update cropwatch_private.ai_research r set revoked_at=now()
      where r.incident_id=p_case and r.image_id=p_image and r.farmer_id=actor and r.revoked_at is null returning r.id into research;
  end if;
  if research is not null then
    insert into cropwatch_private.ai_research_events(research_id,actor_id,decision)
      values(research,actor,case when p_allow then 'consented' else 'revoked' end);
  end if;
end;
$$;

create function public.cw_ai_review(p_case uuid,p_research uuid,p_decision text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id();
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'technician' then
    raise exception using errcode='42501',message='Only an assigned Technician can review a research result.';
  end if;
  perform 1 from public.incidents i where i.id=p_case for update;
  if not found or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Only an assigned Technician can review a research result.';
  end if;
  if p_decision is null or p_decision not in ('agree','disagree','inconclusive') then
    raise exception using errcode='22023',message='Choose a research review decision.';
  end if;
  perform 1 from cropwatch_private.ai_research r where r.id=p_research and r.incident_id=p_case
    and r.revoked_at is null and r.consented_at is not null and r.result is not null for update;
  if not found then raise exception using errcode='P0002',message='No active research result is available to review.'; end if;
  if (select e.decision from cropwatch_private.ai_research_events e where e.research_id=p_research and e.actor_id=actor
      order by e.created_at desc,e.id desc limit 1) is distinct from p_decision then
    insert into cropwatch_private.ai_research_events(research_id,actor_id,decision) values(p_research,actor,p_decision);
  end if;
end;
$$;

revoke all on function public.cw_station_manage(uuid,text,text,text,integer,jsonb,text),public.cw_stations(uuid),
  public.cw_station_ingest(uuid,text,jsonb,integer),public.cw_ai_research(uuid),public.cw_ai_consent(uuid,uuid,boolean),
  public.cw_ai_review(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.cw_station_manage(uuid,text,text,text,integer,jsonb,text),public.cw_stations(uuid),
  public.cw_ai_research(uuid),public.cw_ai_consent(uuid,uuid,boolean),public.cw_ai_review(uuid,uuid,text) to authenticated;
grant select,update on cropwatch_private.sensor_stations to service_role;
grant select,insert on cropwatch_private.sensor_readings to service_role;
grant execute on function public.cw_station_ingest(uuid,text,jsonb,integer) to service_role;
create function public.cw_mobile_push_state(p_actor uuid,p_session uuid,p_device uuid) returns boolean
language sql stable security invoker set search_path='' as $$
  select cropwatch_private.mobile_session_valid(p_actor,p_session) and exists(
    select 1 from cropwatch_private.mobile_devices d
      where d.id=p_device and d.profile_id=p_actor and d.session_id=p_session
  );
$$;
revoke all on function public.cw_mobile_push_state(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cw_mobile_push_state(uuid,uuid,uuid) to service_role;

notify pgrst,'reload schema';
commit;
