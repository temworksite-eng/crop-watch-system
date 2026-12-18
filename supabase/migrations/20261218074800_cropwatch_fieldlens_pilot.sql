begin;

-- One office plan for the same full rice-v1 population as the research dashboard.
-- No participant rows, research outcomes, free text or changes to trial assignment.
create table cropwatch_private.fieldlens_pilot (
  protocol text primary key check (protocol='rice-v1'),
  revision integer not null default 0 check (revision>=0),
  target integer check (target between 20 and 1000000),
  retention integer check (retention between 1 and 100),
  baseline integer check (baseline between 1 and 100),
  updated timestamptz,
  check (revision=0 or (target is not null and retention is not null and baseline is not null and updated is not null))
);
alter table cropwatch_private.fieldlens_pilot enable row level security;
revoke all on cropwatch_private.fieldlens_pilot from public,anon,authenticated,service_role;
insert into cropwatch_private.fieldlens_pilot(protocol) values ('rice-v1');

create function cropwatch_private.fieldlens_pilot_plan(p_actor uuid,p_session uuid,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  plan cropwatch_private.fieldlens_pilot;
  previous integer;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists (select 1 from public.profiles where id=p_actor and active and role='administrator')
  then raise insufficient_privilege; end if;

  if a is null then
    select * into strict plan from cropwatch_private.fieldlens_pilot where protocol='rice-v1';
  else
    if jsonb_typeof(a)<>'object' then raise invalid_parameter_value; end if;
    if (a - array['revision','target','retention','baseline']) <> '{}'::jsonb
      or exists(select 1 from unnest(array['revision','target','retention','baseline']) k
        where jsonb_typeof(a->k) is distinct from 'number' or (a->>k) !~ '^[0-9]{1,9}$')
    then raise invalid_parameter_value; end if;
    if (a->>'target')::int not between 20 and 1000000
      or (a->>'retention')::int not between 1 and 100
      or (a->>'baseline')::int not between 1 and 100
    then raise invalid_parameter_value; end if;
    previous:=(a->>'revision')::int;
    select * into strict plan from cropwatch_private.fieldlens_pilot where protocol='rice-v1' for update;
    -- A retry after a lost response may acknowledge the same values, never overwrite a newer plan.
    if plan.revision=previous then
      update cropwatch_private.fieldlens_pilot
        set target=(a->>'target')::int,retention=(a->>'retention')::int,baseline=(a->>'baseline')::int,
            updated=clock_timestamp(),revision=revision+1
        where protocol='rice-v1' returning * into plan;
    elsif plan.revision<>previous+1 or plan.target is distinct from (a->>'target')::int
      or plan.retention is distinct from (a->>'retention')::int or plan.baseline is distinct from (a->>'baseline')::int
    then raise sqlstate 'CW409' using message='Refresh the office plan before saving.'; end if;
  end if;
  return jsonb_strip_nulls(to_jsonb(plan)-'protocol');
end;
$$;
create function public.cw_fieldlens_pilot(p_actor uuid,p_session uuid,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_pilot_plan(p_actor,p_session,a);
$$;
revoke all on function public.cw_fieldlens_pilot(uuid,uuid,jsonb),
  cropwatch_private.fieldlens_pilot_plan(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_pilot(uuid,uuid,jsonb),
  cropwatch_private.fieldlens_pilot_plan(uuid,uuid,jsonb) to service_role;
commit;
