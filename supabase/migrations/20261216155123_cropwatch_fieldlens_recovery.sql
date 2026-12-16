begin;

-- Each change is a new revision. Only explicitly shared text enters this log.
create table cropwatch_private.recovery_events (
  incident_id uuid not null references public.incidents(id) on delete cascade,
  revision integer not null check (revision>0),
  actor_id uuid not null references public.profiles,
  technician_id uuid not null references public.profiles,
  assigned_at timestamptz not null,
  action text not null check (action in ('share','update','finish','withdraw')),
  task text not null check (task in ('compare','spread','photo','count')),
  due date not null,
  message text not null check (length(btrim(message)) between 3 and 400),
  progress text check (progress in ('better','same','worse','unsure','help')),
  inspected integer,
  affected integer,
  recorded_at timestamptz not null default now(),
  primary key(incident_id,revision),
  check ((action='update')=(progress is not null)),
  check ((inspected is null and affected is null) or
    (action='update' and inspected is not null and affected is not null and
      inspected between 1 and 10000 and affected between 0 and inspected))
);
create index recovery_actor on cropwatch_private.recovery_events(actor_id);
create index recovery_technician on cropwatch_private.recovery_events(technician_id);
alter table cropwatch_private.recovery_events enable row level security;
revoke all on cropwatch_private.recovery_events from public,anon,authenticated,service_role;

-- Case and queue use identical visibility and transfer rules. No free text in lists.
create function cropwatch_private.recovery_cases(actor uuid, target uuid)
returns table(id uuid,ref text,crop text,farmer uuid,technician uuid,assigned timestamptz,
  active boolean,revision integer,state text,due date,progress text)
language sql stable security invoker set search_path='' as $$
  select i.id,i.reference_number::text,i.crop::text,i.farmer_id,a.technician_id,a.assigned_at,
    live.enabled,coalesce(e.revision,0),
    case when e.action is null then null
      when e.action='finish' then 'finished' when e.action='withdraw' then 'withdrawn'
      when not live.enabled or (e.technician_id,e.assigned_at) is distinct from (a.technician_id,a.assigned_at)
        then 'inactive'
      when e.action='share' then 'waiting' else 'review' end,e.due,e.progress
  from public.incidents i
  left join public.assignments a on a.incident_id=i.id
  left join public.profiles t on t.id=a.technician_id
  join public.profiles f on f.id=i.farmer_id
  cross join lateral (select i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
    and t.active is true and t.role='technician' and f.active and f.role='farmer' as enabled) live
  left join lateral (select r.revision,r.action,r.due,r.progress,r.technician_id,r.assigned_at
    from cropwatch_private.recovery_events r where r.incident_id=i.id order by revision desc limit 1) e on true
  where (case when target is null then e.revision is not null else i.id=target end)
    and cropwatch_private.user_reads_case(actor,i.id);
$$;
revoke all on function cropwatch_private.recovery_cases(uuid,uuid) from public,anon,authenticated,service_role;

create function cropwatch_private.fieldlens_recovery(p_actor uuid,p_session uuid,p_case uuid,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  today date := (now() at time zone 'Asia/Manila')::date;
  op text:=a->>'action';
  bucket text:=a->>'filter';
  pg integer;
  v record;
  expected integer;
  recorded cropwatch_private.recovery_events;
  last_task text;
  due_day date;
  checked_count integer;
  affected_count integer;
  msg text:=btrim(a->>'message');
  events jsonb;
  baseline jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
     cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('administrator','technician','farmer') then raise insufficient_privilege; end if;

  if op='list' then
    if (bucket in ('open','all','overdue','urgent','waiting','review','finished','withdrawn','inactive')
        and a->>'page' ~ '^[1-9][0-9]{0,6}$') is not true then raise invalid_parameter_value; end if;
    pg:=(a->>'page')::int;
    if pg>1000000 then raise invalid_parameter_value; end if;
    return (with visible as (
      select c.id,c.ref,c.crop,c.state,c.due,c.progress,
        c.state='waiting' and c.due<today as overdue,
        c.state='review' and coalesce(c.progress in ('worse','help'),false) as urgent
      from cropwatch_private.recovery_cases(p_actor,null) c
    ), filtered as (
      select * from visible where bucket='all' or state=bucket
        or (bucket='open' and state in ('waiting','review'))
        or (bucket='overdue' and overdue) or (bucket='urgent' and urgent)
    ), items as (
      select * from filtered order by urgent desc,overdue desc,due,id limit 15 offset (pg-1)*15
    )
    select jsonb_build_object('page',pg,'total',(select count(*) from filtered),
      'items',coalesce((select jsonb_agg(items order by urgent desc,overdue desc,due,id) from items),'[]'::jsonb),
      'counts',(select jsonb_build_object('waiting',count(*) filter(where state='waiting'),
        'review',count(*) filter(where state='review'),'overdue',count(*) filter(where overdue),
        'urgent',count(*) filter(where urgent)) from visible)));
  end if;

  if p_case is null or cropwatch_private.user_reads_case(p_actor,p_case) is not true then raise insufficient_privilege; end if;
  if a is not null then
    if ((who='technician' and op in ('share','finish','withdraw')) or (who='farmer' and op='update'))
        is not true then raise insufficient_privilege; end if;
    -- Same lock order as transfers, visits and investigations.
    perform 1 from public.incidents where id=p_case for update;
    perform 1 from public.assignments where incident_id=p_case for share;
  end if;
  select * into v from cropwatch_private.recovery_cases(p_actor,p_case);
  if not found then raise insufficient_privilege; end if;
  if a is not null then
    if not v.active or a->>'assignment' is distinct from to_jsonb(v.assigned)#>>'{}' then raise sqlstate 'CW409'; end if;
    if (jsonb_typeof(a->'revision')='number' and a->>'revision' ~ '^[0-9]{1,10}$'
        and (a->>'revision')::numeric between 0 and 2147483646
        and jsonb_typeof(a->'message')='string' and length(msg) between 3 and 400
        and msg ~ '[^[:space:]]') is not true then raise invalid_parameter_value; end if;
    expected:=(a->>'revision')::int;
    if op='share' then
      if (a->>'task' in ('compare','spread','photo','count') and a->>'due' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
        is not true then raise invalid_parameter_value; end if;
      begin
        due_day:=(a->>'due')::date;
      exception when datetime_field_overflow or invalid_datetime_format then raise invalid_parameter_value;
      end;
      last_task:=a->>'task';
    else
      select task,due into last_task,due_day from cropwatch_private.recovery_events
        where incident_id=p_case and revision=v.revision;
    end if;
    if op='update' then
      if (a->>'change' in ('better','same','worse','unsure','help')) is not true then raise invalid_parameter_value; end if;
      if a->>'inspected' is not null or a->>'affected' is not null then
        if (jsonb_typeof(a->'inspected')='number' and jsonb_typeof(a->'affected')='number'
            and a->>'inspected' ~ '^[1-9][0-9]{0,4}$' and a->>'affected' ~ '^[0-9]{1,5}$')
            is not true then raise invalid_parameter_value; end if;
        checked_count:=(a->>'inspected')::integer;
        affected_count:=(a->>'affected')::integer;
        if checked_count>10000 or affected_count>checked_count then raise invalid_parameter_value; end if;
      end if;
    end if;
    if v.revision<>expected then
      -- A lost response may be replayed only for the exact latest change.
      select * into recorded from cropwatch_private.recovery_events where incident_id=p_case and revision=v.revision;
      if expected+1<>v.revision or
        (recorded.actor_id,recorded.assigned_at,recorded.action,recorded.task,recorded.due,recorded.progress,
          recorded.message,recorded.inspected,recorded.affected)
          is distinct from (p_actor,v.assigned,op,last_task,due_day,a->>'change',msg,checked_count,affected_count)
        then raise sqlstate 'CW409'; end if;
    else
      if (case op when 'share' then v.state is distinct from 'waiting'
          when 'update' then v.state='waiting' when 'finish' then v.state='review'
          when 'withdraw' then v.state in ('waiting','review') end) is not true then raise sqlstate 'CW409'; end if;
      if op='share' and due_day not between today and today+30 then raise invalid_parameter_value; end if;
      insert into cropwatch_private.recovery_events(incident_id,revision,actor_id,technician_id,assigned_at,
        action,task,due,message,progress,inspected,affected)
        values(p_case,expected+1,p_actor,v.technician,v.assigned,op,last_task,due_day,msg,
          case when op='update' then a->>'change' end,checked_count,affected_count);
      perform cropwatch_private.event_notice(case when who='farmer' then v.technician else v.farmer end,
        p_case,'recovery:'||p_case||':'||(expected+1),'field_recovery','Recovery plan updated',
        case op when 'share' then 'Open the report to review your next observation task.'
          when 'update' then 'Open the report to review the farmer’s field update.'
          when 'finish' then 'The technician completed the recovery plan.'
          else 'The technician withdrew the recovery plan.' end);
      insert into public.audit_events(actor_id,action,details) values (p_actor,'fieldlens_recovery',
        jsonb_build_object('incident_id',p_case,'revision',expected+1,'action',op));
      select * into v from cropwatch_private.recovery_cases(p_actor,p_case);
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('revision',e.revision,'action',e.action,'task',e.task,
    'due',e.due,'change',e.progress,'message',e.message,'inspected',e.inspected,'affected',e.affected,
    'current',coalesce(e.technician_id=v.technician and e.assigned_at=v.assigned,false),
    'recorded',e.recorded_at) order by e.revision desc),'[]') into events
    from cropwatch_private.recovery_events e where e.incident_id=p_case;
  -- Only the current assigned technician receives the field check context.
  if who='technician' and v.active then
    select jsonb_build_object('day',observed_on,'sign',sign,'extent',extent,'evidence',evidence,
      'followup',followup,'inspected',inspected,'affected',affected,'visit',visit_revision is not null)
      into baseline from cropwatch_private.fieldlens_investigations
      where incident_id=p_case and assigned_at=v.assigned and technician_id=p_actor
      order by observed_on desc limit 1;
  end if;
  return jsonb_build_object('today',today,'active',v.active,'assignment',v.assigned,'revision',v.revision,
    'state',v.state,'due',v.due,'items',events,'baseline',baseline);
end; $$;
create function public.cw_fieldlens_recovery(p_actor uuid,p_session uuid,p_case uuid,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_recovery(p_actor,p_session,p_case,a);
$$;
revoke all on function public.cw_fieldlens_recovery(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_recovery(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_recovery(uuid,uuid,uuid,jsonb),
  cropwatch_private.fieldlens_recovery(uuid,uuid,uuid,jsonb) to service_role;
commit;
