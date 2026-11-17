begin;

alter table public.notifications add column if not exists station_id uuid references cropwatch_private.sensor_stations(id);
create index if not exists cw_station_notice_lookup on public.notifications(station_id) where station_id is not null;
grant execute on function cropwatch_private.can_read_station(uuid) to authenticated;
drop policy if exists cw_notification_station_scope on public.notifications;
create policy cw_notification_station_scope on public.notifications as restrictive for all to authenticated
  using (station_id is null or cropwatch_private.can_read_station(station_id))
  with check (station_id is null or cropwatch_private.can_read_station(station_id));

create table if not exists cropwatch_private.push_quiet_hours (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  starts integer not null check(starts between 0 and 1439),
  ends integer not null check(ends between 0 and 1439),
  check(starts<>ends)
);
create table if not exists cropwatch_private.push_operation_events (
  id bigint generated always as identity primary key,
  event_type text not null, outcome text not null,
  created_at timestamptz not null default now()
);
create index if not exists cw_push_operation_time on cropwatch_private.push_operation_events(created_at);
create table if not exists cropwatch_private.mao_advisories (
  id uuid primary key, author_id uuid not null references public.profiles(id),
  title text not null check (char_length(title) between 3 and 100),
  message text not null check (char_length(message) between 10 and 1200),
  created_at timestamptz not null default now()
);
alter table cropwatch_private.push_quiet_hours enable row level security;
alter table cropwatch_private.push_operation_events enable row level security;
alter table cropwatch_private.mao_advisories enable row level security;
revoke all on cropwatch_private.push_quiet_hours,cropwatch_private.push_operation_events,cropwatch_private.mao_advisories
  from public,anon,authenticated;
grant select on cropwatch_private.push_quiet_hours to service_role;
grant select,insert,delete on cropwatch_private.push_operation_events to service_role;

create or replace function cropwatch_private.user_reads_station(p_user uuid,p_id uuid)
returns boolean language plpgsql stable security invoker set search_path='' as $$
begin
  return exists(select 1 from public.profiles p join cropwatch_private.sensor_stations s on s.id=p_id
    where p.id=p_user and p.active and (p.role='administrator' or (p.role='technician' and s.active and exists(
      select 1 from public.assignments a join public.incidents i on i.id=a.incident_id
      where a.technician_id=p_user and i.barangay_code=s.area_code))));
end;
$$;
revoke all on function cropwatch_private.user_reads_station(uuid,uuid) from public,anon,authenticated;
grant execute on function cropwatch_private.user_reads_station(uuid,uuid) to service_role;

create or replace function cropwatch_private.notify_station_alert()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(recipient_id,station_id,event_key,event_type,title,message)
    select p.id,new.station_id,'station:'||new.id::text,
      case when new.kind='offline' then 'station_offline' else 'station_threshold' end,
      case when new.kind='offline' then 'Sensor station offline' else 'Sensor threshold alert' end,
      'Open the station to review this alert.'
    from public.profiles p where p.active and p.role in ('administrator','technician')
      and cropwatch_private.user_reads_station(p.id,new.station_id)
    on conflict(recipient_id,event_key) where event_key is not null do nothing;
  return new;
end;
$$;
revoke all on function cropwatch_private.notify_station_alert() from public,anon,authenticated;
drop trigger if exists cw_station_alert_inbox on cropwatch_private.station_alerts;
create trigger cw_station_alert_inbox after insert on cropwatch_private.station_alerts
  for each row execute function cropwatch_private.notify_station_alert();

create or replace function cropwatch_private.notify_structured_finding()
returns trigger language plpgsql security definer set search_path='' as $$
declare subject public.incidents; recipient uuid;
begin
  select * into subject from public.incidents where id=new.incident_id;
  for recipient in select p.id from public.profiles p where p.active and p.role='administrator'
    union select subject.farmer_id
  loop
    perform cropwatch_private.event_notice(recipient,new.incident_id,'verified-finding:'||new.incident_id::text,
      'verified_finding','Technician finding available',subject.reference_number||' · Technician finding available');
  end loop;
  return new;
end;
$$;
revoke all on function cropwatch_private.notify_structured_finding() from public,anon,authenticated;
drop trigger if exists cw_structured_finding_inbox on public.verified_diagnoses;
create trigger cw_structured_finding_inbox after insert on public.verified_diagnoses
  for each row execute function cropwatch_private.notify_structured_finding();

create or replace function cropwatch_private.publish_advisory(p_id uuid,p_title text,p_message text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); prior cropwatch_private.mao_advisories;
begin
  if actor is null or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only Administrators can publish a MAO advisory.';
  end if;
  if p_id is null or coalesce(char_length(btrim(p_title)),0) not between 3 and 100
    or coalesce(char_length(btrim(p_message)),0) not between 10 and 1200 then
    raise exception using errcode='22023',message='Enter a title and an advisory message.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cropwatch.advisories',0));
  select * into prior from cropwatch_private.mao_advisories where id=p_id;
  if found then
    if (prior.author_id,prior.title,prior.message) is distinct from (actor,btrim(p_title),btrim(p_message)) then
      raise exception using errcode='CW409',message='This advisory reference is already in use.';
    end if;
    return p_id;
  end if;
  if (select count(*) from cropwatch_private.mao_advisories where created_at>now()-interval '1 hour')>=3 then
    raise exception using errcode='CW429',message='The hourly advisory limit has been reached.';
  end if;
  insert into cropwatch_private.mao_advisories(id,author_id,title,message) values(p_id,actor,btrim(p_title),btrim(p_message));
  insert into public.notifications(recipient_id,event_key,event_type,title,message)
    select p.id,'advisory:'||p_id::text,'mao_advisory',btrim(p_title),btrim(p_message) from public.profiles p where p.active
    on conflict(recipient_id,event_key) where event_key is not null do nothing;
  insert into public.audit_events(actor_id,action,details) values(actor,'mao_advisory',
    jsonb_build_object('advisory_id',p_id));
  return p_id;
end;
$$;

create or replace function cropwatch_private.quiet_hours(p_write boolean,p_start integer,p_end integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id();
begin
  if actor is null then raise exception using errcode='42501',message='Sign in to manage mobile alerts.'; end if;
  if p_write then
    if p_start is null and p_end is null then
      delete from cropwatch_private.push_quiet_hours where profile_id=actor;
    elsif p_start is null or p_end is null or p_start not between 0 and 1439 or p_end not between 0 and 1439 or p_start=p_end then
      raise exception using errcode='22023',message='Choose different quiet-hour start and end times.';
    else
      insert into cropwatch_private.push_quiet_hours values(actor,p_start,p_end)
        on conflict(profile_id) do update set starts=excluded.starts,ends=excluded.ends;
    end if;
  end if;
  return (select jsonb_build_object('start',q.starts,'end',q.ends) from cropwatch_private.push_quiet_hours q where profile_id=actor);
end;
$$;

create or replace function public.cw_publish_advisory(p_id uuid,p_title text,p_message text)
returns uuid language sql security invoker set search_path='' as $$
  select cropwatch_private.publish_advisory(p_id,p_title,p_message);
$$;
create or replace function public.cw_quiet_hours(p_write boolean,p_start integer,p_end integer)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.quiet_hours(p_write,p_start,p_end);
$$;
revoke all on function cropwatch_private.publish_advisory(uuid,text,text),cropwatch_private.quiet_hours(boolean,integer,integer),
  public.cw_publish_advisory(uuid,text,text),public.cw_quiet_hours(boolean,integer,integer) from public,anon,authenticated;
grant execute on function cropwatch_private.publish_advisory(uuid,text,text),cropwatch_private.quiet_hours(boolean,integer,integer),
  public.cw_publish_advisory(uuid,text,text),public.cw_quiet_hours(boolean,integer,integer) to authenticated;

create or replace function cropwatch_private.delay_for_quiet_hours(p_start integer,p_end integer,p_now timestamptz)
returns timestamptz language sql stable security invoker set search_path='' as $$
  with local_clock as (
    select p_now at time zone 'Asia/Manila' as stamp,
      extract(hour from p_now at time zone 'Asia/Manila') * 60 + extract(minute from p_now at time zone 'Asia/Manila') as mins
  ) select case when (p_start<p_end and mins>=p_start and mins<p_end)
    or (p_start>p_end and (mins>=p_start or mins<p_end)) then
      (date_trunc('day',stamp)+make_interval(mins=>p_end,days=>case when p_start>p_end and mins>=p_start then 1 else 0 end))
      at time zone 'Asia/Manila' else p_now end from local_clock;
$$;
revoke all on function cropwatch_private.delay_for_quiet_hours(integer,integer,timestamptz) from public,anon,authenticated;
grant execute on function cropwatch_private.delay_for_quiet_hours(integer,integer,timestamptz) to service_role;

create or replace function cropwatch_private.mobile_device_can_receive(p_actor uuid,p_session uuid,p_notification uuid)
returns boolean language sql stable set search_path='' as $$
  select cropwatch_private.mobile_session_valid(p_actor,p_session) and exists(
    select 1 from public.notifications n
    left join public.account_preferences prefs on prefs.profile_id=n.recipient_id
    left join public.case_actions a on a.id=n.case_action_id
    join public.profiles p on p.id=n.recipient_id
    where n.id=p_notification and n.recipient_id=p_actor and n.read_at is null and coalesce(prefs.case_updates,true)
      and (n.incident_id is not null and cropwatch_private.user_reads_case(p_actor,n.incident_id)
        or n.station_id is not null and cropwatch_private.user_reads_station(p_actor,n.station_id)
        or n.event_type='mao_advisory')
      and (n.case_action_id is null or a.visibility='farmer' or p.role in ('administrator','technician')));
$$;
create or replace function cropwatch_private.enqueue_mobile_notification()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.event_type in (
    'report_submitted','case_assigned','case_reassigned','information_requested','farmer_reply','case_status',
    'case_action','farmer_update','staff_message','work_request','work_completed','verified_finding',
    'station_offline','station_threshold','mao_advisory') then
    insert into cropwatch_private.mobile_deliveries(notification_id,device_id)
      select new.id,d.id from cropwatch_private.mobile_devices d
      where d.profile_id=new.recipient_id and cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.cw_mobile_push_claim(p_limit integer)
returns table(notification_id uuid,device_id uuid,lease uuid,push_token text,ticket text,attempts integer)
language plpgsql set search_path = '' as $$
begin
  delete from cropwatch_private.mobile_deliveries where created_at<now()-interval '2 days';
  delete from cropwatch_private.mobile_devices d where not cropwatch_private.mobile_session_valid(d.profile_id,d.session_id);
  update cropwatch_private.mobile_deliveries j set finished_at=now(),lease=null
    where j.finished_at is null and j.available_at<=now() and (j.attempts>=8 or exists(
      select 1 from cropwatch_private.mobile_devices d where d.id=j.device_id
      and not cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,j.notification_id)
    ));
  update cropwatch_private.mobile_deliveries j
    set available_at=cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,now())
    from cropwatch_private.mobile_devices d join cropwatch_private.push_quiet_hours q on q.profile_id=d.profile_id
    where j.device_id=d.id and j.finished_at is null and j.ticket is null and j.available_at<=now()
      and cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,now())>now();
  return query
    with due as (
      select j.notification_id,j.device_id from cropwatch_private.mobile_deliveries j
      where j.finished_at is null and j.available_at<=now()
      order by j.available_at,j.notification_id,j.device_id
      limit least(greatest(coalesce(p_limit,1),1),100) for update skip locked
    ), claimed as (
      update cropwatch_private.mobile_deliveries j set lease=gen_random_uuid(),
        available_at=now()+interval '2 minutes',attempts=j.attempts+1
      from due where (j.notification_id,j.device_id)=(due.notification_id,due.device_id)
      returning j.notification_id,j.device_id,j.lease,j.ticket,j.attempts
    )
    select c.notification_id,c.device_id,c.lease,d.push_token,c.ticket,c.attempts
    from claimed c join cropwatch_private.mobile_devices d on d.id=c.device_id
    where cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,c.notification_id);
end;
$$;

create or replace function public.cw_mobile_push_finish(p_notification uuid,p_device uuid,p_lease uuid,p_result text,p_ticket text,p_delay integer)
returns void language plpgsql set search_path = '' as $$
declare stored_ticket text;
begin
  if p_result not in ('ticket','retry','finished','unregistered','failed') then
    raise exception using errcode='22023',message='Invalid push delivery result.';
  end if;
  select j.ticket into stored_ticket from cropwatch_private.mobile_deliveries j
    where (j.notification_id,j.device_id,j.lease)=(p_notification,p_device,p_lease) and j.finished_at is null for update;
  if not found then return; end if;
  insert into cropwatch_private.push_operation_events(event_type,outcome)
    select coalesce(n.event_type,'legacy'),p_result from public.notifications n where n.id=p_notification;
  if p_result='unregistered' then
    delete from cropwatch_private.mobile_devices where id=p_device;
    return;
  end if;
  update cropwatch_private.mobile_deliveries set lease=null,
    ticket=case when p_result='ticket' then p_ticket else stored_ticket end,
    available_at=now()+make_interval(secs=>least(greatest(coalesce(p_delay,60),30),7200)),
    finished_at=case when p_result in ('finished','failed') then now() end
  where notification_id=p_notification and device_id=p_device;
end;
$$;

notify pgrst,'reload schema';
commit;
