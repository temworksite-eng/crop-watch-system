begin;

-- An optional suggestion is attached to a single Phase 39 decision. It is
-- never a new deadline, reservation or workload entry.
create table cropwatch_private.visit_date_alternatives (
  incident_id uuid primary key references cropwatch_private.visit_date_requests(incident_id) on delete cascade,
  visit_revision int not null check(visit_revision>0),
  feedback_revision int not null check(feedback_revision>0),
  plan_revision int not null check(plan_revision>0),
  request_revision int not null check(request_revision>0),
  suggested date not null
);
alter table cropwatch_private.visit_date_alternatives enable row level security;
revoke all on cropwatch_private.visit_date_alternatives from public,anon,authenticated,service_role;
create policy no_direct_access on cropwatch_private.visit_date_alternatives as restrictive
  for all to public using (false) with check (false);

create function cropwatch_private.fieldlens_date_alternative(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  result jsonb;
  alternative date;
  today date;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or cropwatch_private.user_reads_case(p_actor,p_case) is not true
  then raise insufficient_privilege; end if;
  if (p_action in ('read','suggest') and ((p_action='suggest')=(p_date is not null))) is not true
    then raise invalid_parameter_value; end if;

  -- Reuse ownership, role and rice checks, revision locks, audit, notice and
  -- idempotence. A rejected suggestion rolls back the whole decision.
  result:=cropwatch_private.fieldlens_date_request(p_actor,p_session,p_case,
    case when p_action='suggest' then 'keep' else 'read' end,
    p_visit,p_feedback,p_plan,p_revision,null);
  if p_action='suggest' and (result->>'changed')::boolean then
    today:=(result->>'today')::date;
    if p_date not between today and today+30 or p_date=(result->>'due')::date
      or p_date=(result#>>'{dateRequest,date}')::date
    then raise sqlstate 'CW409'; end if;
    insert into cropwatch_private.visit_date_alternatives
      (incident_id,visit_revision,feedback_revision,plan_revision,request_revision,suggested)
    values(p_case,p_visit,p_feedback,p_plan,p_revision+1,p_date)
    on conflict (incident_id) do update set visit_revision=excluded.visit_revision,
      feedback_revision=excluded.feedback_revision,plan_revision=excluded.plan_revision,
      request_revision=excluded.request_revision,suggested=excluded.suggested;
  end if;
  if result#>>'{dateRequest,state}'='kept' then
    select suggested into alternative from cropwatch_private.visit_date_alternatives
      where incident_id=p_case and visit_revision=(result->>'visitRevision')::int
        and feedback_revision=(result->>'feedbackRevision')::int
        and plan_revision=(result->>'revision')::int
        and request_revision=(result#>>'{dateRequest,revision}')::int;
  end if;
  -- An ordinary keep or a different suggestion cannot count as a retry.
  if p_action='suggest' and alternative is distinct from p_date then raise sqlstate 'CW409'; end if;
  return result || jsonb_build_object('alternative',alternative);
end; $$;

create function public.cw_fieldlens_date_alternative(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_date_alternative(p_actor,p_session,p_case,p_action,
    p_visit,p_feedback,p_plan,p_revision,p_date);
$$;
revoke all on function cropwatch_private.fieldlens_date_alternative(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_date_alternative(uuid,uuid,uuid,text,int,int,int,int,date) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_date_alternative(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_date_alternative(uuid,uuid,uuid,text,int,int,int,int,date) to service_role;
commit;
