begin;

create table if not exists cropwatch_private.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  endpoint text not null unique check (char_length(endpoint) between 20 and 1800),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  updated_at timestamptz not null default now()
);
create index if not exists cw_web_push_user on cropwatch_private.web_push_subscriptions(profile_id,updated_at);

create table if not exists cropwatch_private.web_push_deliveries (
  notification_id uuid not null references public.notifications(id) on delete cascade,
  subscription_id uuid not null references cropwatch_private.web_push_subscriptions(id) on delete cascade,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  finished_at timestamptz,
  lease uuid,
  attempts integer not null default 0,
  primary key (notification_id,subscription_id)
);
create index if not exists cw_web_push_due on cropwatch_private.web_push_deliveries(available_at)
  where finished_at is null;
create index if not exists cw_web_push_subscription_work on cropwatch_private.web_push_deliveries(subscription_id);

alter table cropwatch_private.web_push_subscriptions enable row level security;
alter table cropwatch_private.web_push_deliveries enable row level security;
revoke all on cropwatch_private.web_push_subscriptions,cropwatch_private.web_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on cropwatch_private.web_push_subscriptions,cropwatch_private.web_push_deliveries to service_role;

create or replace function cropwatch_private.enqueue_web_push_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type in (
    'report_submitted','case_assigned','case_reassigned','information_requested','farmer_reply','case_status',
    'case_action','farmer_update','staff_message','work_request','work_completed','verified_finding',
    'station_offline','station_threshold','mao_advisory'
  ) then
    insert into cropwatch_private.web_push_deliveries(notification_id,subscription_id)
      select new.id,s.id from cropwatch_private.web_push_subscriptions s where s.profile_id = new.recipient_id
        and cropwatch_private.mobile_device_can_receive(s.profile_id,s.session_id,new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke all on function cropwatch_private.enqueue_web_push_notification() from public,anon,authenticated;
drop trigger if exists cw_web_push_enqueue on public.notifications;
create trigger cw_web_push_enqueue after insert on public.notifications
  for each row execute function cropwatch_private.enqueue_web_push_notification();

create or replace function public.cw_web_push_register(
  p_actor uuid,p_session uuid,p_endpoint text,p_p256dh text,p_auth text
)
returns void language plpgsql security invoker set search_path = '' as $$
declare previous cropwatch_private.web_push_subscriptions;
begin
  if not cropwatch_private.mobile_session_valid(p_actor,p_session) then
    raise exception using errcode='42501',message='Sign in again before enabling browser notifications.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,243));
  perform pg_advisory_xact_lock(hashtextextended(p_endpoint,244));
  select * into previous from cropwatch_private.web_push_subscriptions s where s.endpoint=p_endpoint for update;
  if found then
    if (previous.p256dh,previous.auth_key) is distinct from (p_p256dh,p_auth) then
      raise exception using errcode='CW409',message='Reset the browser notification subscription and try again.';
    end if;
    if (previous.profile_id,previous.session_id) = (p_actor,p_session) then
      update cropwatch_private.web_push_subscriptions set updated_at=now() where id=previous.id;
      return;
    end if;
    -- The same browser may switch accounts. Its old deliveries must never follow it.
    delete from cropwatch_private.web_push_subscriptions where id=previous.id;
  end if;
  delete from cropwatch_private.web_push_subscriptions s where s.profile_id=p_actor
    and not cropwatch_private.mobile_session_valid(s.profile_id,s.session_id);
  if (select count(*) from cropwatch_private.web_push_subscriptions where profile_id=p_actor)>=10 then
    raise exception using errcode='CW429',message='Disable notifications on another browser before adding this one.';
  end if;
  insert into cropwatch_private.web_push_subscriptions(profile_id,session_id,endpoint,p256dh,auth_key)
    values(p_actor,p_session,p_endpoint,p_p256dh,p_auth);
end;
$$;

create or replace function public.cw_web_push_remove(p_actor uuid,p_session uuid,p_endpoint text)
returns void language sql security invoker set search_path = '' as $$
  delete from cropwatch_private.web_push_subscriptions
    where profile_id=p_actor and session_id=p_session and (p_endpoint is null or endpoint=p_endpoint);
$$;

create or replace function public.cw_web_push_claim(p_limit integer)
returns table(notification_id uuid,subscription_id uuid,lease uuid,endpoint text,p256dh text,auth_key text,attempts integer,locale text)
language plpgsql security invoker set search_path = '' as $$
begin
  delete from cropwatch_private.web_push_deliveries where created_at<now()-interval '2 days';
  delete from cropwatch_private.web_push_subscriptions s where not cropwatch_private.mobile_session_valid(s.profile_id,s.session_id);
  update cropwatch_private.web_push_deliveries d set finished_at=now(),lease=null
    where d.finished_at is null and d.available_at<=now() and (d.attempts>=8 or exists(
      select 1 from cropwatch_private.web_push_subscriptions s where s.id=d.subscription_id
        and not cropwatch_private.mobile_device_can_receive(s.profile_id,s.session_id,d.notification_id)));
  update cropwatch_private.web_push_deliveries d
    set available_at=cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,now())
    from cropwatch_private.web_push_subscriptions s join cropwatch_private.push_quiet_hours q on q.profile_id=s.profile_id
    where d.subscription_id=s.id and d.finished_at is null and d.available_at<=now()
      and cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,now())>now();
  return query with due as (
    select d.notification_id,d.subscription_id from cropwatch_private.web_push_deliveries d
    where d.finished_at is null and d.available_at<=now()
    order by d.available_at,d.notification_id,d.subscription_id
    limit least(greatest(coalesce(p_limit,1),1),40) for update skip locked
  ), claimed as (
    update cropwatch_private.web_push_deliveries d set lease=gen_random_uuid(),
      available_at=now()+interval '2 minutes',attempts=d.attempts+1
    from due where (d.notification_id,d.subscription_id)=(due.notification_id,due.subscription_id)
    returning d.notification_id,d.subscription_id,d.lease,d.attempts
  )
  select c.notification_id,c.subscription_id,c.lease,s.endpoint,s.p256dh,s.auth_key,c.attempts,coalesce(p.language,'en')::text
    from claimed c join cropwatch_private.web_push_subscriptions s on s.id=c.subscription_id
    left join public.account_preferences p on p.profile_id=s.profile_id
    where cropwatch_private.mobile_device_can_receive(s.profile_id,s.session_id,c.notification_id);
end;
$$;

create or replace function public.cw_web_push_current(p_notice uuid,p_subscription uuid,p_lease uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from cropwatch_private.web_push_deliveries d
    join cropwatch_private.web_push_subscriptions s on s.id=d.subscription_id
    where (d.notification_id,d.subscription_id,d.lease)=(p_notice,p_subscription,p_lease)
      and d.finished_at is null and d.available_at>now()
      and cropwatch_private.mobile_device_can_receive(s.profile_id,s.session_id,d.notification_id)
      and not exists (select 1 from cropwatch_private.push_quiet_hours q where q.profile_id=s.profile_id
        and cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,now())>now()));
$$;

create or replace function public.cw_web_push_finish(p_notice uuid,p_subscription uuid,p_lease uuid,p_outcome text,p_delay integer)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('accepted','retry','unregistered','failed','deferred') then
    raise exception using errcode='22023',message='Choose a valid browser delivery outcome.';
  end if;
  perform 1 from cropwatch_private.web_push_deliveries d where
    (d.notification_id,d.subscription_id,d.lease)=(p_notice,p_subscription,p_lease) and d.finished_at is null for update;
  if not found then return; end if;
  if p_outcome<>'deferred' then
    insert into cropwatch_private.push_operation_events(event_type,outcome)
      select coalesce(n.event_type,'legacy'),'web_' || p_outcome from public.notifications n where n.id=p_notice;
  end if;
  if p_outcome='unregistered' then
    delete from cropwatch_private.web_push_subscriptions where id=p_subscription;
  else
    update cropwatch_private.web_push_deliveries set lease=null,
      available_at=now()+make_interval(secs=>least(greatest(coalesce(p_delay,60),30),7200)),
      finished_at=case when p_outcome in ('accepted','failed') then now() end
      where notification_id=p_notice and subscription_id=p_subscription;
  end if;
end;
$$;

revoke all on function public.cw_web_push_register(uuid,uuid,text,text,text),public.cw_web_push_remove(uuid,uuid,text),
  public.cw_web_push_claim(integer),public.cw_web_push_current(uuid,uuid,uuid),public.cw_web_push_finish(uuid,uuid,uuid,text,integer)
  from public,anon,authenticated;
grant execute on function public.cw_web_push_register(uuid,uuid,text,text,text),public.cw_web_push_remove(uuid,uuid,text),
  public.cw_web_push_claim(integer),public.cw_web_push_current(uuid,uuid,uuid),public.cw_web_push_finish(uuid,uuid,uuid,text,integer)
  to service_role;

notify pgrst,'reload schema';
commit;
