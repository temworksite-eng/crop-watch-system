begin;

-- This optional agreement is scoped to one confirmed Phase 7 visit revision.
-- Date-only clients need no changes when they reschedule, cancel or complete.
create table cropwatch_private.fieldlens_visit_times (
  incident_id uuid primary key references cropwatch_private.fieldlens_visits(incident_id) on delete cascade,
  visit_revision int not null check (visit_revision>0),
  revision int not null check (revision>0),
  state text not null check (state in ('offered','agreed','cleared')),
  slot int check (slot in (8,10,13,15)),
  last_role text not null check (last_role in ('farmer','technician')),
  check ((slot is null)=(state='cleared'))
);
alter table cropwatch_private.fieldlens_visit_times enable row level security;
revoke all on cropwatch_private.fieldlens_visit_times from public,anon,authenticated;
create index fieldlens_visit_times_agreed on cropwatch_private.fieldlens_visit_times(slot) where state='agreed';

-- Apply the same assignment, activity and study rules to the target and to
-- overlap checks. No other report's details are returned to either party.
create view cropwatch_private.scheduled_visit_times with (security_invoker=true) as
  select i.id,i.farmer_id,a.technician_id,v.visit_day,v.revision as visit_revision,
    coalesce(h.revision,0) as revision,coalesce(h.state,'unset') as state,h.slot,h.last_role
  from cropwatch_private.fieldlens_visits v
  join public.incidents i on i.id=v.incident_id
  join public.assignments a on a.incident_id=i.id and a.technician_id=v.technician_id and a.assigned_at=v.assignment_time
  join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
  join public.profiles t on t.id=a.technician_id and t.active and t.role='technician'
  left join cropwatch_private.fieldlens_visit_times h on h.incident_id=i.id and h.visit_revision=v.revision
  where v.state='confirmed' and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
    and lower(btrim(i.crop,E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
      not in ('rice','palay','humay','');
revoke all on cropwatch_private.scheduled_visit_times from public,anon,authenticated;

create function cropwatch_private.fieldlens_visit_time(p_actor uuid,p_session uuid,p_case uuid,
  p_action text,p_visit int,p_revision int,p_slot int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  v record;
  next_state text;
  stamp timestamptz;
  changed boolean:=false;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not cropwatch_private.user_reads_case(p_actor,p_case)
  then raise insufficient_privilege; end if;
  if (p_action in ('read','offer','agree','clear')) is not true then raise invalid_parameter_value; end if;
  if p_action<>'read' then
    -- Lock in the same order as the date workflow and reread authorization.
    perform 1 from public.incidents where id=p_case for update;
    perform 1 from public.assignments where incident_id=p_case for share;
  end if;
  select role::text into who from public.profiles where id=p_actor and active;
  if who is null or not cropwatch_private.user_reads_case(p_actor,p_case)
    or (p_action<>'read' and who not in ('technician','farmer'))
  then raise insufficient_privilege; end if;
  select * into v from cropwatch_private.scheduled_visit_times where id=p_case;
  if not found then raise insufficient_privilege; end if;
  if p_action='agree' then
    -- Accepts on different reports can race. Serialize by farmer then technician.
    perform pg_advisory_xact_lock(32570,hashtext(v.farmer_id::text));
    perform pg_advisory_xact_lock(32571,hashtext(v.technician_id::text));
  end if;
  stamp:=clock_timestamp();
  if p_action<>'read' then
    if (p_visit>0 and p_revision between 0 and 2147483646 and
      (case when p_action='clear' then p_slot is null else p_slot in (8,10,13,15) end)) is not true
    then raise invalid_parameter_value; end if;
    next_state:=case p_action when 'offer' then 'offered' when 'agree' then 'agreed' else 'cleared' end;
    if v.visit_revision<>p_visit then raise sqlstate 'CW409'; end if;
    if v.revision<>p_revision then
      -- One retry of a lost receipt must not create a second alert.
      if v.revision<>p_revision+1 or v.state<>next_state or v.last_role is distinct from who
        or v.slot is distinct from p_slot then raise sqlstate 'CW409'; end if;
    else
      if (case p_action
        when 'offer' then v.state<>'agreed' and v.slot is distinct from p_slot
        when 'agree' then v.state='offered' and v.last_role<>who and v.slot=p_slot
        when 'clear' then v.state in ('offered','agreed')
      end) is not true then raise sqlstate 'CW409'; end if;
      if v.visit_day < (stamp at time zone 'Asia/Manila')::date
        or (p_action<>'clear' and v.visit_day + make_time(p_slot,0,0) <= (stamp at time zone 'Asia/Manila'))
        or (p_action='clear' and v.state='agreed' and v.visit_day + make_time(v.slot,0,0) <= (stamp at time zone 'Asia/Manila'))
      then raise sqlstate 'CW409'; end if;
      if p_action<>'clear' and exists (
        select from cropwatch_private.scheduled_visit_times x where x.id<>p_case and x.visit_day=v.visit_day
          and x.state='agreed' and x.slot=p_slot and (
            (x.farmer_id=v.farmer_id and (p_action='agree' or who='farmer')) or
            (x.technician_id=v.technician_id and (p_action='agree' or who='technician'))))
      then raise sqlstate 'CW409'; end if;
      insert into cropwatch_private.fieldlens_visit_times(incident_id,visit_revision,revision,state,slot,last_role)
        values(p_case,v.visit_revision,v.revision+1,next_state,p_slot,who)
        on conflict (incident_id) do update set visit_revision=excluded.visit_revision,revision=excluded.revision,
          state=excluded.state,slot=excluded.slot,last_role=excluded.last_role;
      perform cropwatch_private.event_notice(case when who='farmer' then v.technician_id else v.farmer_id end,
        p_case,'visit-time:'||p_case||':'||v.visit_revision||':'||(v.revision+1),'field_visit',
        'Field visit update','Open the report to review the visit time.');
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_visit_time',
        jsonb_build_object('incident_id',p_case,'visit_revision',v.visit_revision,'revision',v.revision+1,'state',next_state));
      changed:=true;
      select * into v from cropwatch_private.scheduled_visit_times where id=p_case;
    end if;
  end if;
  return jsonb_build_object('day',v.visit_day,'visitRevision',v.visit_revision,'revision',v.revision,
    'state',v.state,'slot',v.slot,'offeredBy',case when v.state='offered' then v.last_role end,
    'asOf',stamp,'changed',changed);
end; $$;

create function public.cw_fieldlens_visit_time(p_actor uuid,p_session uuid,p_case uuid,
  p_action text,p_visit int,p_revision int,p_slot int)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_time(p_actor,p_session,p_case,p_action,p_visit,p_revision,p_slot);
$$;
revoke all on function cropwatch_private.fieldlens_visit_time(uuid,uuid,uuid,text,int,int,int),
  public.cw_fieldlens_visit_time(uuid,uuid,uuid,text,int,int,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_time(uuid,uuid,uuid,text,int,int,int),
  public.cw_fieldlens_visit_time(uuid,uuid,uuid,text,int,int,int) to service_role;

-- One bounded lookup for the current schedule or planner page.
create function cropwatch_private.fieldlens_visit_time_list(p_actor uuid,p_session uuid,p_cases uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  local_now timestamp:=(now() at time zone 'Asia/Manila');
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
  then raise insufficient_privilege; end if;
  if (cardinality(p_cases) between 1 and 15) is not true then raise invalid_parameter_value; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'day',x.visit_day,'slot',x.slot,
    'state',x.state,'offeredBy',case when x.state='offered' then x.last_role end)),'[]'::jsonb)
    from cropwatch_private.scheduled_visit_times x
    where x.id=any(p_cases) and cropwatch_private.user_reads_case(p_actor,x.id)
      and x.visit_day>=local_now::date and (x.state='agreed' or
        (x.state='offered' and x.visit_day+make_time(x.slot,0,0)>local_now)));
end; $$;
create function public.cw_fieldlens_visit_time_list(p_actor uuid,p_session uuid,p_cases uuid[])
returns jsonb language sql stable security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_time_list(p_actor,p_session,p_cases);
$$;
revoke all on function cropwatch_private.fieldlens_visit_time_list(uuid,uuid,uuid[]),
  public.cw_fieldlens_visit_time_list(uuid,uuid,uuid[]) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_time_list(uuid,uuid,uuid[]),
  public.cw_fieldlens_visit_time_list(uuid,uuid,uuid[]) to service_role;
commit;
