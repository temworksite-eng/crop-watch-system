create table cropwatch_private.bantay_ai_quota (
  singleton boolean primary key default true check (singleton),
  quota_day date not null,
  requests integer not null check (requests between 1 and 40)
);

alter table cropwatch_private.bantay_ai_quota enable row level security;
revoke all on cropwatch_private.bantay_ai_quota from public, anon, authenticated;
grant select, insert, update on cropwatch_private.bantay_ai_quota to service_role;

create function public.cw_bantay_reserve_ai()
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today date := (statement_timestamp() at time zone 'UTC')::date;
begin
  insert into cropwatch_private.bantay_ai_quota as quota (quota_day, requests)
  values (today, 1)
  on conflict (singleton) do update
  set quota_day = excluded.quota_day,
      requests = case when quota.quota_day = excluded.quota_day then quota.requests + 1 else 1 end
  where quota.quota_day < excluded.quota_day
     or (quota.quota_day = excluded.quota_day and quota.requests < 40);
  return found;
end;
$$;

revoke all on function public.cw_bantay_reserve_ai() from public, anon, authenticated;
grant execute on function public.cw_bantay_reserve_ai() to service_role;
