begin;
-- Old workers and clients can keep using the same function signatures.
-- Release untouched jobs deferred to end of a stored quiet-hours window.
update cropwatch_private.mobile_deliveries d set available_at=now()
from cropwatch_private.mobile_devices dev, cropwatch_private.push_quiet_hours q
where d.device_id=dev.id and q.profile_id=dev.profile_id and d.finished_at is null
  and d.attempts=0 and d.lease is null and d.ticket is null and d.available_at>now()
  and cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,d.available_at-interval '1 second')=d.available_at;
update cropwatch_private.web_push_deliveries d set available_at=now()
from cropwatch_private.web_push_subscriptions sub, cropwatch_private.push_quiet_hours q
where d.subscription_id=sub.id and q.profile_id=sub.profile_id and d.finished_at is null
  and d.attempts=0 and d.lease is null and d.available_at>now()
  and cropwatch_private.delay_for_quiet_hours(q.starts,q.ends,d.available_at-interval '1 second')=d.available_at;
create or replace function cropwatch_private.delay_for_quiet_hours(p_start integer,p_end integer,p_now timestamptz)
returns timestamptz language sql stable set search_path='' as $$ select p_now; $$;
create or replace function cropwatch_private.quiet_hours(p_write boolean,p_start integer,p_end integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if cropwatch_private.active_user_id() is null then raise insufficient_privilege; end if;
  return null;
end; $$;
commit;
