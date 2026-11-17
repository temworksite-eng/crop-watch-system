begin;

create table if not exists cropwatch_private.station_assignments (
  station_id uuid not null references cropwatch_private.sensor_stations(id) on delete cascade,
  technician_id uuid not null references public.profiles(id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (station_id,technician_id)
);
create index if not exists cw_station_assignments_actor on cropwatch_private.station_assignments(technician_id,station_id);
alter table cropwatch_private.station_assignments enable row level security;
revoke all on cropwatch_private.station_assignments from public,anon,authenticated;
grant select on cropwatch_private.station_assignments to service_role;

create or replace function cropwatch_private.user_reads_station(p_user uuid,p_id uuid)
returns boolean language plpgsql stable security invoker set search_path = '' as $$
begin
  return exists(select 1 from public.profiles p join cropwatch_private.sensor_stations s on s.id=p_id
    where p.id=p_user and p.active and (p.role='administrator' or (p.role='technician' and s.active and (
      exists(select 1 from cropwatch_private.station_assignments g where g.station_id=s.id and g.technician_id=p.id)
      or exists(select 1 from public.assignments a join public.incidents i on i.id=a.incident_id
        where a.technician_id=p.id and i.barangay_code=s.area_code)))));
end;
$$;

create or replace function cropwatch_private.can_read_station(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select cropwatch_private.user_reads_station(cropwatch_private.active_user_id(),p_id);
$$;

create or replace function cropwatch_private.station_assignment(p_station uuid,p_technician uuid,p_active boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := cropwatch_private.active_user_id();
  changed uuid;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only Administrators can manage assigned station staff.';
  end if;
  if not exists (select 1 from cropwatch_private.sensor_stations where id=p_station) then
    raise exception using errcode='P0002',message='This station is unavailable.';
  end if;
  if (p_technician is null) <> (p_active is null) then
    raise exception using errcode='22023',message='Choose a valid station assignment.';
  end if;
  if p_technician is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_station::text,245));
    if p_active then
      if not exists (select 1 from public.profiles where id=p_technician and role='technician' and active) then
        raise exception using errcode='22023',message='Choose an active Technician.';
      end if;
      if not exists (select 1 from cropwatch_private.station_assignments where station_id=p_station and technician_id=p_technician) then
        if (select count(*) from cropwatch_private.station_assignments where station_id=p_station)>=30 then
          raise exception using errcode='CW429',message='Remove a station assignment before adding another.';
        end if;
        insert into cropwatch_private.station_assignments(station_id,technician_id)
          values (p_station,p_technician) on conflict do nothing returning technician_id into changed;
      end if;
    else
      delete from cropwatch_private.station_assignments where station_id=p_station and technician_id=p_technician
        returning technician_id into changed;
    end if;
    if changed is not null then
      insert into public.audit_events(actor_id,subject_id,action,details)
        values (actor,p_technician,case when p_active then 'station_technician_assigned' else 'station_technician_removed' end,
          jsonb_build_object('station_id',p_station));
    end if;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'active',p.active and p.role='technician')
      order by p.full_name,p.id)
    from cropwatch_private.station_assignments g join public.profiles p on p.id=g.technician_id
    where g.station_id=p_station
  ),'[]'::jsonb);
end;
$$;

create or replace function public.cw_station_assignment(p_station uuid,p_technician uuid,p_active boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select cropwatch_private.station_assignment(p_station,p_technician,p_active);
$$;
revoke all on function cropwatch_private.station_assignment(uuid,uuid,boolean),
  public.cw_station_assignment(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function cropwatch_private.station_assignment(uuid,uuid,boolean),
  public.cw_station_assignment(uuid,uuid,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
