begin;

drop index if exists cropwatch_private.cw_one_pilot_station;

create table if not exists cropwatch_private.sensor_types (
  id text primary key, unit text not null, minimum numeric not null, maximum numeric not null,
  check(minimum<maximum)
);
insert into cropwatch_private.sensor_types values
  ('soil_moisture','%',0,100),('air_temperature','°C',-40,85),('relative_humidity','%',0,100),
  ('rainfall','mm',0,500),('soil_ph','pH',0,14),('soil_temperature','°C',-40,85),
  ('leaf_wetness','%',0,100),('light','lx',0,250000),('battery','%',0,100),('signal','dBm',-160,0)
on conflict(id) do nothing;
alter table cropwatch_private.sensor_types enable row level security;
revoke all on cropwatch_private.sensor_types from public,anon,authenticated;
grant select on cropwatch_private.sensor_types to service_role;

alter table cropwatch_private.sensor_readings drop constraint if exists sensor_readings_check;
alter table cropwatch_private.sensor_readings drop constraint if exists cw_sensor_supported_range;
alter table cropwatch_private.sensor_readings add constraint cw_sensor_supported_range check (
    (sensor_type in ('soil_moisture','relative_humidity','leaf_wetness','battery') and unit='%' and value between 0 and 100)
    or (sensor_type in ('air_temperature','soil_temperature') and unit='°C' and value between -40 and 85)
    or (sensor_type='rainfall' and unit='mm' and value between 0 and 500)
    or (sensor_type='soil_ph' and unit='pH' and value between 0 and 14)
    or (sensor_type='light' and unit='lx' and value between 0 and 250000)
    or (sensor_type='signal' and unit='dBm' and value between -160 and 0)
);
create index if not exists cw_sensor_per_type_latest on cropwatch_private.sensor_readings(station_id,sensor_type,measured_at desc,sequence desc);
alter table cropwatch_private.sensor_stations add column if not exists maintenance boolean not null default false;
alter table cropwatch_private.sensor_stations add column if not exists firmware text check(char_length(firmware)<=64);
alter table cropwatch_private.sensor_stations add column if not exists signal_dbm integer check(signal_dbm between -160 and 0);
alter table cropwatch_private.sensor_stations add column if not exists queue_depth integer check(queue_depth between 0 and 1000000);
alter table cropwatch_private.sensor_stations add column if not exists buffer_full boolean;
alter table cropwatch_private.sensor_stations add column if not exists sensor_types text[] not null default '{}';

create table if not exists cropwatch_private.station_requests (
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  nonce uuid not null, received_at timestamptz not null default now(),
  primary key(station_id,nonce)
);
create index if not exists cw_station_replay_expiration on cropwatch_private.station_requests(received_at);

create table if not exists cropwatch_private.station_thresholds (
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  sensor_type text not null references cropwatch_private.sensor_types(id),
  low numeric not null, high numeric not null, check(low<high), primary key(station_id,sensor_type)
);
create table if not exists cropwatch_private.station_alerts (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references cropwatch_private.sensor_stations(id),
  kind text not null check(kind in ('threshold','offline')),
  sensor_type text not null default '',
  direction text check(direction in ('above','below')),
  last_value numeric,
  opened_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.profiles(id),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id)
);
create unique index if not exists cw_station_alert_one_open on cropwatch_private.station_alerts(station_id,kind,sensor_type)
  where resolved_at is null;
create index if not exists cw_station_alert_timeline on cropwatch_private.station_alerts(station_id,opened_at desc);
alter table cropwatch_private.station_requests enable row level security;
alter table cropwatch_private.station_thresholds enable row level security;
alter table cropwatch_private.station_alerts enable row level security;
revoke all on cropwatch_private.station_requests,cropwatch_private.station_thresholds,cropwatch_private.station_alerts
  from public,anon,authenticated;
grant select,insert,delete on cropwatch_private.station_requests to service_role;
grant select on cropwatch_private.station_thresholds to service_role;
grant select,insert,update on cropwatch_private.station_alerts to service_role;
grant insert on cropwatch_private.sensor_events to service_role;

create or replace function cropwatch_private.can_read_station(p_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  return exists(select 1 from cropwatch_private.sensor_stations s where s.id=p_id
    and (cropwatch_private.current_role()='administrator' or (s.active and cropwatch_private.current_role()='technician'
    and exists(select 1 from public.assignments a join public.incidents i on i.id=a.incident_id
      where a.technician_id=cropwatch_private.active_user_id() and i.barangay_code=s.area_code))));
end;
$$;
revoke all on function cropwatch_private.can_read_station(uuid) from public,anon,authenticated;

create or replace function public.cw_station_verify_key(p_id uuid)
returns text language sql stable security invoker set search_path='' as $$
  select s.credential_hash from cropwatch_private.sensor_stations s
    where s.id=p_id and s.active and not s.maintenance;
$$;

create or replace function public.cw_station_issue_key(p_id uuid,p_actor uuid,p_hash text)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=p_actor and p.active and p.role='administrator') then
    raise exception using errcode='42501',message='An active Administrator must authorize gateway key provisioning.';
  end if;
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise exception using errcode='22023',message='Invalid credential.'; end if;
  update cropwatch_private.sensor_stations set credential_hash=p_hash where id=p_id;
  if not found then raise exception using errcode='P0002',message='This station is unavailable.'; end if;
  insert into cropwatch_private.sensor_events(station_id,actor_id,event,details) values (p_id,p_actor,'rotate','{}');
  return p_id;
end;
$$;

create or replace function public.cw_station_ingest_signed(p_id uuid,p_hash text,p_nonce uuid,p_sent timestamptz,
  p_readings jsonb,p_power integer,p_health jsonb)
returns bigint language plpgsql security invoker set search_path='' as $$
declare s cropwatch_private.sensor_stations; accepted bigint; reading record; side text;
begin
  if p_sent is null or abs(extract(epoch from now()-p_sent))>300 or p_nonce is null then
    raise exception using errcode='22023',message='Synchronize the gateway clock and retry.';
  end if;
  select * into s from cropwatch_private.sensor_stations
    where id=p_id and active and not maintenance and credential_hash=p_hash for update;
  if not found then raise exception using errcode='42501',message='Station credentials are unavailable.'; end if;
  insert into cropwatch_private.station_requests(station_id,nonce) values(p_id,p_nonce) on conflict do nothing;
  if not found then raise exception using errcode='CW409',message='This signed request was already accepted. Use a fresh nonce and the same reading sequences.'; end if;
  if p_health is null or jsonb_typeof(p_health)<>'object' or octet_length(p_health::text)>640
    or p_health->>'firmware' is not null and p_health->>'firmware' !~ '^[a-zA-Z0-9 ._+/-]{1,64}$'
    or p_health->>'signal_dbm' is not null and p_health->>'signal_dbm' !~ '^-?[0-9]{1,3}$'
    or p_health->>'queue_depth' is not null and p_health->>'queue_depth' !~ '^[0-9]{1,7}$'
    or p_health->'buffer_full' is not null and jsonb_typeof(p_health->'buffer_full')<>'boolean' then
    raise exception using errcode='22023',message='Choose valid gateway health fields.';
  end if;
  if cardinality(s.sensor_types)>0 and exists(select 1 from jsonb_array_elements(p_readings) b
    where not coalesce(b->>'sensor_type'=any(s.sensor_types),false)) then
    raise exception using errcode='22023',message='The station is not configured for a sensor in this batch.';
  end if;
  accepted:=public.cw_station_ingest(p_id,p_hash,p_readings,p_power);
  update cropwatch_private.sensor_stations set
    firmware=coalesce(p_health->>'firmware',firmware),signal_dbm=coalesce((p_health->>'signal_dbm')::integer,signal_dbm),
    queue_depth=coalesce((p_health->>'queue_depth')::integer,queue_depth),buffer_full=coalesce((p_health->>'buffer_full')::boolean,buffer_full)
    where id=p_id;
  update cropwatch_private.station_alerts set resolved_at=now() where station_id=p_id and kind='offline' and resolved_at is null;
  for reading in select distinct on (r.sensor_type) r.sensor_type,r.value,l.low,l.high
    from cropwatch_private.sensor_readings r join cropwatch_private.station_thresholds l using(station_id,sensor_type)
    where r.station_id=p_id and r.sequence > s.last_sequence and r.quality='valid'
      and r.measured_at>=now()-make_interval(secs=>3*s.sample_seconds)
    order by r.sensor_type,r.measured_at desc,r.sequence desc
  loop
    side:=case when reading.value<reading.low then 'below' when reading.value>reading.high then 'above' end;
    if side is null then
      update cropwatch_private.station_alerts set resolved_at=now() where station_id=p_id and kind='threshold'
        and sensor_type=reading.sensor_type and resolved_at is null;
    else
      insert into cropwatch_private.station_alerts(station_id,kind,sensor_type,direction,last_value)
        values(p_id,'threshold',reading.sensor_type,side,reading.value)
        on conflict(station_id,kind,sensor_type) where resolved_at is null do update
          set direction=excluded.direction,last_value=excluded.last_value,last_seen=now();
    end if;
  end loop;
  return accepted;
exception when check_violation then raise exception using errcode='22023',message='Gateway health is outside the expected range.';
end;
$$;

create or replace function public.cw_station_sweep()
returns integer language plpgsql security invoker set search_path='' as $$
declare total integer;
begin
  delete from cropwatch_private.station_requests where received_at < now()-interval '12 minutes';
  if not exists(select 1 from cropwatch_private.field_preferences where module='sensors' and enabled) then return 0; end if;
  -- Both sweep and ingest serialize on the station row to avoid opening an alert during a heartbeat.
  with stale as (
    select id from cropwatch_private.sensor_stations where active and not maintenance and last_contact is not null
      and last_contact<now()-make_interval(secs=>sample_seconds*10) order by id for update skip locked
  )
  insert into cropwatch_private.station_alerts(station_id,kind) select id,'offline' from stale
    on conflict(station_id,kind,sensor_type) where resolved_at is null do nothing;
  get diagnostics total=row_count;
  return total;
end;
$$;

create or replace function cropwatch_private.station_operate(p_id uuid,p_action text,p_payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); role text:=cropwatch_private.current_role();
  sensor cropwatch_private.sensor_types; minimum numeric; maximum numeric; alert_id uuid; note text;
begin
  if actor is null or not cropwatch_private.can_read_station(p_id) then
    raise exception using errcode='42501',message='Station access is unavailable.';
  end if;
  if not exists(select 1 from cropwatch_private.field_preferences where module='sensors' and enabled) then
    raise exception using errcode='CW503',message='The station module is paused.';
  end if;
  if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1800 then
    raise exception using errcode='22023',message='Choose a valid station change.';
  end if;
  perform 1 from cropwatch_private.sensor_stations where id=p_id for update;
  if not found or not cropwatch_private.can_read_station(p_id) then
    raise exception using errcode='42501',message='Station access is unavailable.';
  end if;
  if p_action in ('acknowledge','resolve') then
    if role not in ('technician','administrator') then raise exception using errcode='42501',message='Station alerts are limited to staff.'; end if;
    alert_id:=(p_payload->>'alert_id')::uuid;
    if p_action='acknowledge' then
      update cropwatch_private.station_alerts set acknowledged_at=now(),acknowledged_by=actor
        where id=alert_id and station_id=p_id and resolved_at is null and acknowledged_at is null;
    else
      update cropwatch_private.station_alerts set resolved_at=now(),resolved_by=actor
        where id=alert_id and station_id=p_id and resolved_at is null;
    end if;
    if not found then return; end if;
    p_payload:=jsonb_build_object('alert_id',alert_id);
  elsif role is distinct from 'administrator' then
    raise exception using errcode='42501',message='Station changes require an Administrator.';
  elsif p_action='maintenance' then
    note:=btrim(p_payload->>'note');
    if coalesce(char_length(note),0) not between 3 and 300 or jsonb_typeof(p_payload->'paused') is distinct from 'boolean' then
      raise exception using errcode='22023',message='Enter a maintenance note and choose its state.';
    end if;
    update cropwatch_private.sensor_stations set maintenance=(p_payload->>'paused')::boolean where id=p_id;
    p_payload:=jsonb_build_object('note',note,'paused',(p_payload->>'paused')::boolean);
  elsif p_action='threshold' then
    select * into sensor from cropwatch_private.sensor_types where id=p_payload->>'sensor_type';
    minimum:=(p_payload->>'low')::numeric; maximum:=(p_payload->>'high')::numeric;
    if not found or not coalesce(minimum>=sensor.minimum and maximum<=sensor.maximum and minimum<maximum,false) then
      raise exception using errcode='22023',message='Choose a valid reading limit and unit.';
    end if;
    insert into cropwatch_private.station_thresholds values(p_id,sensor.id,minimum,maximum)
      on conflict(station_id,sensor_type) do update set low=excluded.low,high=excluded.high;
    p_payload:=jsonb_build_object('sensor_type',sensor.id,'low',minimum,'high',maximum);
  elsif p_action='configure' then
    if jsonb_typeof(p_payload->'sensor_types') is distinct from 'array'
      or jsonb_array_length(p_payload->'sensor_types')>10 or exists(select 1 from jsonb_array_elements_text(p_payload->'sensor_types') s(id)
      where not exists(select 1 from cropwatch_private.sensor_types d where d.id=s.id)) then
      raise exception using errcode='22023',message='Choose supported sensors.';
    end if;
    update cropwatch_private.sensor_stations set sensor_types=array(select distinct jsonb_array_elements_text(p_payload->'sensor_types')) where id=p_id;
    p_payload:=jsonb_build_object('sensor_types',p_payload->'sensor_types');
  else raise exception using errcode='22023',message='Choose a station operation.';
  end if;
  insert into cropwatch_private.sensor_events(station_id,actor_id,event,details) values (p_id,actor,p_action,p_payload);
end;
$$;

create or replace function public.cw_station_operate(p_id uuid,p_action text,p_payload jsonb)
returns void language sql security invoker set search_path='' as $$
  select cropwatch_private.station_operate(p_id,p_action,p_payload);
$$;

revoke all on function public.cw_station_verify_key(uuid),public.cw_station_issue_key(uuid,uuid,text),
  public.cw_station_ingest_signed(uuid,text,uuid,timestamptz,jsonb,integer,jsonb),public.cw_station_sweep()
  from public,anon,authenticated;
grant execute on function public.cw_station_verify_key(uuid),public.cw_station_issue_key(uuid,uuid,text),
  public.cw_station_ingest_signed(uuid,text,uuid,timestamptz,jsonb,integer,jsonb),public.cw_station_sweep() to service_role;
revoke all on function cropwatch_private.station_operate(uuid,text,jsonb),public.cw_station_operate(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.station_operate(uuid,text,jsonb),public.cw_station_operate(uuid,text,jsonb) to authenticated;

create or replace function public.cw_station_manage(p_id uuid,p_action text,p_name text,p_area text,p_sample integer,p_calibration jsonb,p_hash text)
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
end;
$$;

create or replace function public.cw_stations(p_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid := cropwatch_private.active_user_id(); actor_role text := cropwatch_private.current_role();
begin
  if actor is null or actor_role not in ('technician','administrator') then
    raise exception using errcode='42501',message='Station data is available to authorized staff.';
  end if;
  return (select coalesce(jsonb_agg(
    jsonb_build_object('id',s.id,'name',s.name,'area_code',s.area_code,'active',s.active,
      'sample_seconds',s.sample_seconds,'calibration',s.calibration,'last_contact',s.last_contact,
      'power_percent',s.power_percent,'firmware',s.firmware,'signal_dbm',s.signal_dbm,
      'queue_depth',s.queue_depth,'buffer_full',s.buffer_full,'sensor_types',s.sensor_types,'maintenance',s.maintenance,
      'open_alerts',(select count(*) from cropwatch_private.station_alerts a where a.station_id=s.id and a.resolved_at is null),
      'state',case when not s.active then 'Disabled' when s.maintenance then 'Maintenance'
        when s.last_contact is null or s.last_contact<now()-make_interval(secs=>s.sample_seconds*10) then 'Offline'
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
        'thresholds',coalesce((select jsonb_agg(jsonb_build_object('sensor_type',t.sensor_type,'low',t.low,'high',t.high)
          order by t.sensor_type) from cropwatch_private.station_thresholds t where t.station_id=s.id),'[]'::jsonb),
        'alerts',coalesce((select jsonb_agg(to_jsonb(a) order by a.opened_at desc) from (
          select id,kind,sensor_type,direction,last_value,opened_at,acknowledged_at,resolved_at from cropwatch_private.station_alerts
          where station_id=s.id order by opened_at desc limit 40) a),'[]'::jsonb),
        'maintenance_history',coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc) from (
          select details->>'note' as note,(details->>'paused')::boolean as paused,created_at from cropwatch_private.sensor_events
          where station_id=s.id and event='maintenance' order by created_at desc limit 20) m),'[]'::jsonb),
        'audit',case when actor_role='administrator' then coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from
          (select b.event,b.details,b.created_at from cropwatch_private.sensor_events b where b.station_id=s.id order by b.created_at desc,b.id desc limit 40) e),'[]'::jsonb)
          else '[]'::jsonb end) else '{}'::jsonb end
    order by s.created_at,s.id),'[]'::jsonb)
    from (select a.* from cropwatch_private.sensor_stations a where (p_id is null or a.id=p_id) and cropwatch_private.can_read_station(a.id) order by a.created_at,a.id limit 50) s);
end;
$$;

notify pgrst,'reload schema';
commit;
