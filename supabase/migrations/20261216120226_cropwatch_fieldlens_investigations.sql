begin;

-- A field observation is independent of visit scheduling and photo review.
create table cropwatch_private.fieldlens_investigations (
  incident_id uuid not null references public.incidents(id) on delete cascade,
  technician_id uuid not null references public.profiles(id),
  assigned_at timestamptz not null,
  observed_on date not null,
  sign text not null check (sign in ('spots','holes','yellow','wilt','mixed')),
  extent text not null check (extent in ('plant','patch','wide','unsure')),
  evidence text not null check (evidence in ('consistent','different','unchecked')),
  followup text not null check (followup in ('monitor','photos','revisit','review')),
  notes text not null check (length(notes) between 1 and 600),
  visit_revision int,
  inspected integer,
  affected integer,
  due_on date,
  outcome text,
  finished_at timestamptz,
  check ((inspected is null and affected is null) or (inspected is not null and affected is not null
    and inspected between 1 and 10000 and affected between 0 and inspected)),
  check (due_on is null or due_on>=observed_on),
  check ((outcome is null and finished_at is null) or (outcome is not null and finished_at is not null
    and due_on is not null and length(outcome) between 1 and 400)),
  recorded_at timestamptz not null default now(),
  primary key(incident_id,assigned_at,observed_on)
);
create index fieldlens_investigator on cropwatch_private.fieldlens_investigations(technician_id);
create index fieldlens_due on cropwatch_private.fieldlens_investigations(due_on,incident_id) where due_on is not null;
alter table cropwatch_private.fieldlens_investigations enable row level security;
revoke all on cropwatch_private.fieldlens_investigations from public,anon,authenticated,service_role;

create function cropwatch_private.fieldlens_investigations(
  p_actor uuid,p_session uuid,p_case uuid,entry jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  assignment public.assignments;
  report public.incidents;
  today date := (now() at time zone 'Asia/Manila')::date;
  earliest date;
  observed date;
  writable boolean;
  saved cropwatch_private.fieldlens_investigations;
  revision integer;
  due date;
  checked_count integer;
  affected_count integer;
  closing boolean:=coalesce(entry->>'op'='finish',false);
  reminder record;
  history jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or not cropwatch_private.mobile_session_valid(p_actor,p_session) then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('administrator','technician')
    or (entry is not null and who<>'technician') then raise insufficient_privilege; end if;
  -- Take locks in case workflow order. A transfer cannot race a new observation.
  if entry is not null then
    perform 1 from public.incidents where id=p_case for update;
    perform 1 from public.assignments where incident_id=p_case for share;
  end if;
  select * into report from public.incidents where id=p_case;
  if not found then raise insufficient_privilege; end if;
  select * into assignment from public.assignments where incident_id=p_case;
  if who='technician' and assignment.technician_id is distinct from p_actor then raise insufficient_privilege; end if;
  earliest:=greatest(today-30,(assignment.assigned_at at time zone 'Asia/Manila')::date);
  writable:=who='technician' and report.status in ('Assigned','Under Investigation','Needs More Information','Verified')
    and exists(select from public.profiles where id=report.farmer_id and active and role='farmer');
  if entry is not null then
    if not writable or entry->>'assignment' is distinct from to_jsonb(assignment.assigned_at)#>>'{}' then
      raise exception using errcode='CW409',message='Refresh the investigation before recording a check.';
    end if;
    if (entry->>'day' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') is not true then raise invalid_parameter_value; end if;
    begin
      observed:=(entry->>'day')::date;
    exception when datetime_field_overflow or invalid_datetime_format then raise invalid_parameter_value;
    end;
  end if;
  if closing then
    if (jsonb_typeof(entry->'outcome')='string' and length(entry->>'outcome') between 1 and 400
        and entry->>'outcome' ~ '[^[:space:]]') is not true then raise invalid_parameter_value; end if;
    select * into saved from cropwatch_private.fieldlens_investigations
      where incident_id=p_case and assigned_at=assignment.assigned_at and technician_id=p_actor
        and observed_on=observed and due_on is not null for update;
    if not found or (saved.finished_at is not null and saved.outcome is distinct from entry->>'outcome') then
      raise exception using errcode='CW409',message='Refresh the investigation before recording an outcome.';
    end if;
    if saved.finished_at is null then
      update cropwatch_private.fieldlens_investigations set outcome=entry->>'outcome',finished_at=now()
        where incident_id=p_case and assigned_at=assignment.assigned_at and observed_on=observed;
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_investigation_outcome',
        jsonb_build_object('incident_id',p_case,'observed_on',observed));
    end if;
  elsif entry is not null then
    if (entry->>'sign' in ('spots','holes','yellow','wilt','mixed')
      and entry->>'extent' in ('plant','patch','wide','unsure')
      and entry->>'evidence' in ('consistent','different','unchecked')
      and entry->>'followup' in ('monitor','photos','revisit','review')
      and jsonb_typeof(entry->'notes')='string' and length(entry->>'notes') between 1 and 600
      and entry->>'notes' ~ '[^[:space:]]') is not true then raise invalid_parameter_value; end if;
    if entry->>'due' is not null then
      if entry->>'due' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise invalid_parameter_value; end if;
      begin
        due:=(entry->>'due')::date;
      exception when datetime_field_overflow or invalid_datetime_format then raise invalid_parameter_value;
      end;
    end if;
    if entry->>'inspected' is not null or entry->>'affected' is not null then
      if (jsonb_typeof(entry->'inspected')='number' and jsonb_typeof(entry->'affected')='number'
          and entry->>'inspected' ~ '^[1-9][0-9]{0,4}$' and entry->>'affected' ~ '^[0-9]{1,5}$') is not true
        then raise invalid_parameter_value; end if;
      checked_count:=(entry->>'inspected')::integer;
      affected_count:=(entry->>'affected')::integer;
      if checked_count>10000 or affected_count>checked_count then raise invalid_parameter_value; end if;
    end if;
    select * into saved from cropwatch_private.fieldlens_investigations
      where incident_id=p_case and assigned_at=assignment.assigned_at and observed_on=observed;
    if found then
      if (saved.technician_id,saved.sign,saved.extent,saved.evidence,saved.followup,saved.notes,saved.inspected,saved.affected,saved.due_on)
         is distinct from (p_actor,entry->>'sign',entry->>'extent',entry->>'evidence',entry->>'followup',entry->>'notes',checked_count,affected_count,due) then
        raise exception using errcode='CW409',message='This day already has a field check. Refresh the investigation.';
      end if;
    else
      -- A lost receipt remains retryable even after the 30-day input window.
      if observed not between earliest and today or due<observed or due>today+30 then raise invalid_parameter_value; end if;
      select v.revision into revision from cropwatch_private.fieldlens_visits v
        where v.incident_id=p_case and v.assignment_time=assignment.assigned_at and v.technician_id=p_actor
          and v.visit_day=observed and v.state in ('confirmed','completed');
      insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,observed_on,
        sign,extent,evidence,followup,notes,visit_revision,inspected,affected,due_on)
        values(p_case,p_actor,assignment.assigned_at,observed,entry->>'sign',entry->>'extent',
          entry->>'evidence',entry->>'followup',entry->>'notes',revision,checked_count,affected_count,due);
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_investigation',
        jsonb_build_object('incident_id',p_case,'observed_on',observed));
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('day',observed_on,'sign',sign,'extent',extent,
    'evidence',evidence,'followup',followup,'notes',notes,'visit',visit_revision is not null,
    'inspected',inspected,'affected',affected,'due',due_on,'outcome',outcome,'finished',finished_at,
    'recorded',recorded_at,'current',coalesce(assigned_at=assignment.assigned_at and technician_id=assignment.technician_id,false))
    order by observed_on desc,recorded_at desc),'[]'::jsonb)
    into history from cropwatch_private.fieldlens_investigations where incident_id=p_case;
  select v.visit_day as day,v.state as state into reminder from cropwatch_private.fieldlens_visits v
    where v.incident_id=p_case and v.assignment_time=assignment.assigned_at
      and v.technician_id=assignment.technician_id and v.state in ('confirmed','completed');
  return jsonb_build_object('appointment',case when found then to_jsonb(reminder) end,
    'assignment',case when writable then assignment.assigned_at end,
    'today',today,'earliest',earliest,'items',history);
end; $$;

create function public.cw_fieldlens_investigations(p_actor uuid,p_session uuid,p_case uuid,entry jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_investigations(p_actor,p_session,p_case,entry);
$$;
revoke all on function cropwatch_private.fieldlens_investigations(uuid,uuid,uuid,jsonb),
  public.cw_fieldlens_investigations(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_investigations(uuid,uuid,uuid,jsonb),
  public.cw_fieldlens_investigations(uuid,uuid,uuid,jsonb) to service_role;
-- The staff queue contains no notes, evidence, farmer details or peer case IDs.
-- A transfer or closed case immediately removes outstanding work from this list.
create function cropwatch_private.investigation_queue(p_actor uuid,p_session uuid,bucket text,page_no int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  today date:=(now() at time zone 'Asia/Manila')::date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or not cropwatch_private.mobile_session_valid(p_actor,p_session) then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('technician','administrator') then raise insufficient_privilege; end if;
  if (bucket in ('open','overdue','today','upcoming','finished') and page_no between 1 and 1000000) is not true
    then raise invalid_parameter_value; end if;
  return (with accessible as (
    select i.id,i.reference_number as ref,i.crop,a.assigned_at,a.technician_id
    from public.incidents i join public.assignments a on a.incident_id=i.id
    join public.profiles t on t.id=a.technician_id and t.active and t.role='technician'
    join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
    where (who='administrator' or a.technician_id=p_actor)
      and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
  ), work as (
    select x.id,x.ref,x.crop,c.observed_on as day,c.due_on as due,c.followup,c.finished_at is not null as done
    from accessible x join cropwatch_private.fieldlens_investigations c
      on c.incident_id=x.id and c.assigned_at=x.assigned_at and c.technician_id=x.technician_id
    where c.due_on is not null
    union all
    select x.id,x.ref,x.crop,null,v.visit_day,'visit',false
    from accessible x join cropwatch_private.fieldlens_visits v
      on v.incident_id=x.id and v.assignment_time=x.assigned_at and v.technician_id=x.technician_id
    where v.state in ('confirmed','completed') and v.visit_day>=greatest(today-30,(x.assigned_at at time zone 'Asia/Manila')::date)
      and not exists(select from cropwatch_private.fieldlens_investigations c where c.incident_id=x.id
        and c.assigned_at=x.assigned_at and c.technician_id=x.technician_id and c.observed_on=v.visit_day)
  ), classified as (
    select id,ref,crop,day,due,followup,case when done then 'finished' when due<today then 'overdue'
      when due=today then 'today' else 'upcoming' end as state from work
  ), filtered as (
    select * from classified where (bucket='open' and state<>'finished') or state=bucket
  ), items as (
    select * from filtered order by due,id,day nulls first limit 15 offset (page_no-1)*15
  ) select jsonb_build_object('page',page_no,'total',(select count(*) from filtered),
    'items',coalesce((select jsonb_agg(to_jsonb(items) order by due,id,day nulls first) from items),'[]'::jsonb),
    'counts',(select jsonb_build_object('open',count(*) filter(where state<>'finished'),
      'overdue',count(*) filter(where state='overdue'),'today',count(*) filter(where state='today'),
      'upcoming',count(*) filter(where state='upcoming'),'finished',count(*) filter(where state='finished')) from classified)));
end; $$;

create function public.cw_investigation_queue(p_actor uuid,p_session uuid,bucket text,page_no int)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.investigation_queue(p_actor,p_session,bucket,page_no);
$$;
revoke all on function cropwatch_private.investigation_queue(uuid,uuid,text,int),
  public.cw_investigation_queue(uuid,uuid,text,int) from public,anon,authenticated;
grant execute on function cropwatch_private.investigation_queue(uuid,uuid,text,int),
  public.cw_investigation_queue(uuid,uuid,text,int) to service_role;
commit;
