begin;

-- One scheduling record per report. Changes never advance the investigation.
create table cropwatch_private.fieldlens_visits (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  technician_id uuid not null references public.profiles(id),
  assignment_time timestamptz not null,
  visit_day date not null,
  preferred_day date,
  state text not null check (state in ('proposed','confirmed','requested','completed','cancelled')),
  revision integer not null check (revision>0),
  updated_at timestamptz not null default now(),
  check (preferred_day is null or (state='requested' and preferred_day<>visit_day))
);
create index fieldlens_visits_technician on cropwatch_private.fieldlens_visits(technician_id);
alter table cropwatch_private.fieldlens_visits enable row level security;
revoke all on cropwatch_private.fieldlens_visits from public,anon,authenticated;

-- An old agreement cannot follow a transfer (including a transfer back) or
-- stay actionable on a finished case. Apply the same rule to detail and list.
create function cropwatch_private.visit_cases(case_id uuid)
returns table(id uuid, ref text, crop text, technician uuid, assigned timestamptz,
  farmer uuid, active boolean, state text, day date, preferred date, revision integer, updated timestamptz)
language sql stable set search_path='' as $$
  with visible as (
    select i.id,i.reference_number::text as ref,i.crop::text as crop,a.technician_id,a.assigned_at,i.farmer_id,
      i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
        and t.active is true and t.role='technician' and f.active and f.role='farmer' as active,
      v.state,v.visit_day,v.preferred_day,v.revision,v.updated_at,
      v.technician_id=a.technician_id and v.assignment_time=a.assigned_at as same_assignment
    from public.incidents i
    left join cropwatch_private.fieldlens_visits v on v.incident_id=i.id
    left join public.assignments a on a.incident_id=i.id
    left join public.profiles t on t.id=a.technician_id
    join public.profiles f on f.id=i.farmer_id
    where (case when case_id is null then v.incident_id is not null else i.id=case_id end)
      and cropwatch_private.can_read_case(i.id)
  )
  select id,ref,crop,technician_id,assigned_at,farmer_id,active,
    case when state is null or state in ('completed','cancelled') or (active and same_assignment)
      then state else 'inactive' end, visit_day,
    case when active and same_assignment then preferred_day end, coalesce(revision,0), updated_at
  from visible;
$$;
revoke all on function cropwatch_private.visit_cases(uuid) from public,anon,authenticated;

create function cropwatch_private.fieldlens_visits(op text,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=cropwatch_private.active_user_id();
  who text:=cropwatch_private.current_role();
  today date:=(now() at time zone 'Asia/Manila')::date;
  target uuid:=(a->>'id')::uuid;
  expected integer:=(a->>'revision')::integer;
  chosen date;
  next_state text;
  recipient uuid;
  v record;
  bucket text:=coalesce(a->>'filter','all');
  page_no int:=coalesce((a->>'page')::int,1);
begin
  if actor is null or actor is distinct from auth.uid() or who is null or
     who not in ('technician','farmer','administrator') then raise insufficient_privilege; end if;
  if op='list' then
    if bucket not in ('all','proposed','confirmed','requested','completed','cancelled','inactive','overdue')
      or page_no not between 1 and 1000000 then raise invalid_parameter_value; end if;
    return (with visits as (
      select c.id,c.ref,c.crop,c.state,c.day,c.preferred,
        c.day<today and c.state in ('proposed','confirmed','requested') as overdue
      from cropwatch_private.visit_cases(null) c
    ), filtered as (
      select * from visits where bucket='all' or state=bucket or (bucket='overdue' and overdue)
    ), items as (
      select * from filtered order by overdue desc, (state in ('completed','cancelled','inactive')),
        day,id limit 15 offset (page_no-1)*15
    )
    select jsonb_build_object('total',(select count(*) from filtered),'page',page_no,
      'items',coalesce((select jsonb_agg(to_jsonb(items)) from items),'[]'::jsonb),
      'counts',(select jsonb_build_object('all',count(*),'overdue',count(*) filter(where overdue),
        'proposed',count(*) filter(where state='proposed'),'confirmed',count(*) filter(where state='confirmed'),
        'requested',count(*) filter(where state='requested'),'completed',count(*) filter(where state='completed'),
        'cancelled',count(*) filter(where state='cancelled'),'inactive',count(*) filter(where state='inactive')) from visits)));
  end if;
  if target is null or not cropwatch_private.can_read_case(target) then raise insufficient_privilege; end if;
  if op is distinct from 'case' then
    if (who='technician' and op in ('propose','cancel','complete')) is not true
       and (who='farmer' and op in ('confirm','reschedule')) is not true then raise insufficient_privilege; end if;
    -- Serialize with the existing case workflow, then recheck access.
    perform 1 from public.incidents where id=target for update;
    perform 1 from public.assignments where incident_id=target for share;
  end if;
  select * into v from cropwatch_private.visit_cases(target);
  if not found then raise insufficient_privilege; end if;
  if op<>'case' then
    if not v.active then raise exception using errcode='CW409',message='This case is no longer available for visits.'; end if;
    if expected is null or expected not between 0 and 2147483646 or
      (op='propose' and a->>'day' is null) or (op not in ('propose','reschedule') and a->>'day' is not null)
      then raise invalid_parameter_value; end if;
    if a->>'day' is not null then
      if a->>'day' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise invalid_parameter_value; end if;
      begin
        chosen:=(a->>'day')::date;
      exception when datetime_field_overflow or invalid_datetime_format then raise invalid_parameter_value;
      end;
    end if;
    next_state:=case op when 'propose' then 'proposed' when 'confirm' then 'confirmed'
      when 'reschedule' then 'requested' when 'complete' then 'completed' when 'cancel' then 'cancelled' end;
    if expected<>v.revision then
      -- Replay an identical request after a lost receipt without a second alert.
      if v.revision<>expected+1 or v.state is distinct from next_state
        or (op='propose' and v.day<>chosen) or (op='reschedule' and v.preferred is distinct from chosen)
        then raise exception using errcode='CW409',message='The visit changed. Refresh the visit before trying again.'; end if;
    else
      if chosen is not null and chosen not between today and today+30
        then raise exception using errcode='CW409',message='Choose a date within the next 30 days.'; end if;
      if (case op
        when 'propose' then v.state is null or v.state in ('inactive','cancelled')
          or (v.state in ('proposed','requested','confirmed') and chosen<>v.day)
        when 'confirm' then v.state='proposed' and v.day>=today
        when 'reschedule' then v.state in ('proposed','confirmed') and chosen is distinct from v.day
        when 'complete' then v.state='confirmed' and v.day<=today
        when 'cancel' then v.state in ('proposed','confirmed','requested')
      end) is not true then raise exception using errcode='CW409',message='Refresh the visit and check the available actions.'; end if;
      insert into cropwatch_private.fieldlens_visits(incident_id,technician_id,assignment_time,
        visit_day,preferred_day,state,revision)
      values(target,v.technician,v.assigned,case when op='propose' then chosen else v.day end,
        case when op='reschedule' then chosen end,next_state,expected+1)
      on conflict(incident_id) do update set technician_id=excluded.technician_id,
        assignment_time=excluded.assignment_time,visit_day=excluded.visit_day,preferred_day=excluded.preferred_day,
        state=excluded.state,revision=excluded.revision,updated_at=now();
      recipient:=case when who='technician' then v.farmer else v.technician end;
      perform cropwatch_private.event_notice(recipient,target,'visit:'||target||':'||(expected+1),
        'field_visit','Field visit update',case op
          when 'propose' then 'Open the report to review a proposed visit date.'
          when 'confirm' then 'The farmer confirmed the visit.'
          when 'reschedule' then 'The farmer requested a different visit date.'
          when 'complete' then 'The technician recorded a completed visit.'
          when 'cancel' then 'The technician cancelled the visit.' end);
      insert into public.audit_events(actor_id,action,details)
        values(actor,'fieldlens_visit',jsonb_build_object('incident_id',target,'state',next_state,'revision',expected+1));
      select * into v from cropwatch_private.visit_cases(target);
    end if;
  end if;
  if v.state is null and (not v.active or who<>'technician') then return null; end if;
  return jsonb_build_object('active',v.active,'state',v.state,'day',v.day,'preferred',v.preferred,
    'today',today,'revision',v.revision,'updated',v.updated);
end; $$;

create function public.cw_fieldlens_visits(op text,a jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visits(op,a);
$$;
revoke all on function public.cw_fieldlens_visits(text,jsonb),cropwatch_private.fieldlens_visits(text,jsonb)
  from public,anon,authenticated;
grant execute on function public.cw_fieldlens_visits(text,jsonb),cropwatch_private.fieldlens_visits(text,jsonb)
  to authenticated;
commit;
