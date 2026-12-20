begin;

-- One current reply per case. The original kept decision is still visible to
-- earlier clients. Advancing its request revision retires the offer everywhere.
create table cropwatch_private.visit_suggestion_replies (
  incident_id uuid primary key references cropwatch_private.visit_date_requests(incident_id) on delete cascade,
  visit_revision int not null check(visit_revision>0),
  feedback_revision int not null check(feedback_revision>0),
  plan_revision int not null check(plan_revision>0),
  request_revision int not null check(request_revision>0),
  suggested date not null,
  declined_at timestamptz not null
);
alter table cropwatch_private.visit_suggestion_replies enable row level security;
revoke all on cropwatch_private.visit_suggestion_replies from public,anon,authenticated,service_role;
create policy no_direct_access on cropwatch_private.visit_suggestion_replies as restrictive
  for all to public using (false) with check (false);

create function cropwatch_private.fieldlens_suggestion_reply(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  result jsonb;
  recipient uuid;
  reply cropwatch_private.visit_suggestion_replies;
  current_revision int;
  changed boolean:=false;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or cropwatch_private.user_reads_case(p_actor,p_case) is not true
  then raise insufficient_privilege; end if;
  if (p_action in ('read','decline') and ((p_action='decline')=(p_date is not null))) is not true
  then raise invalid_parameter_value; end if;
  if p_action='decline' then
    if (p_visit>0 and p_feedback>0 and p_plan>0 and p_revision between 1 and 2147483646) is not true
    then raise invalid_parameter_value; end if;
    -- Match the lock order for date requests and check ownership after locking.
    perform 1 from public.incidents where id=p_case for update;
    perform 1 from public.assignments where incident_id=p_case for share;
    select v.technician_id into recipient from cropwatch_private.visit_resolution_cases v
      join public.profiles f on f.id=v.farmer_id and f.role='farmer' and f.active
      where v.id=p_case and f.id=p_actor and v.stage='planned';
    if not found then raise insufficient_privilege; end if;
  end if;

  -- Reuse the role, assignment and study checks on all reads and writes.
  result:=cropwatch_private.fieldlens_date_alternative(p_actor,p_session,p_case,'read',null,null,null,null,null);
  current_revision:=(result#>>'{dateRequest,revision}')::int;
  if result#>>'{dateRequest,state}'='kept' and result->>'alternative' is null then
    select * into reply from cropwatch_private.visit_suggestion_replies
      where incident_id=p_case and visit_revision=(result->>'visitRevision')::int
        and feedback_revision=(result->>'feedbackRevision')::int
        and plan_revision=(result->>'revision')::int and request_revision=current_revision;
  end if;
  if p_action='decline' then
    if (p_visit=(result->>'visitRevision')::int and p_feedback=(result->>'feedbackRevision')::int
        and p_plan=(result->>'revision')::int and result#>>'{dateRequest,state}'='kept') is not true
    then raise sqlstate 'CW409'; end if;
    if current_revision=p_revision and (result->>'alternative')::date=p_date then
      update cropwatch_private.visit_date_requests set revision=p_revision+1
        where incident_id=p_case and visit_revision=p_visit and feedback_revision=p_feedback
          and plan_revision=p_plan and revision=p_revision and state='kept';
      if not found then raise sqlstate 'CW409'; end if;
      insert into cropwatch_private.visit_suggestion_replies
        (incident_id,visit_revision,feedback_revision,plan_revision,request_revision,suggested,declined_at)
      values(p_case,p_visit,p_feedback,p_plan,p_revision+1,p_date,clock_timestamp())
      on conflict (incident_id) do update set visit_revision=excluded.visit_revision,
        feedback_revision=excluded.feedback_revision,plan_revision=excluded.plan_revision,
        request_revision=excluded.request_revision,suggested=excluded.suggested,declined_at=excluded.declined_at
      returning * into reply;
      perform cropwatch_private.event_notice(recipient,p_case,
        'visit-date:'||p_case||':'||p_visit||':'||p_feedback||':'||p_plan||':'||(p_revision+1),
        'field_visit','Field visit update','Open the report to review the visit follow-up.');
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_suggestion_reply',
        jsonb_build_object('incident_id',p_case,'visit_revision',p_visit,'feedback_revision',p_feedback,
          'plan_revision',p_plan,'revision',p_revision+1));
      result:=jsonb_set(result,'{dateRequest,revision}',to_jsonb(p_revision+1)) || jsonb_build_object('alternative',null);
      changed:=true;
    elsif current_revision<>p_revision+1 or reply.suggested is distinct from p_date then
      raise sqlstate 'CW409';
    end if;
  end if;
  return result || jsonb_build_object('changed',changed,'suggestionReply',
    case when reply.incident_id is not null then jsonb_build_object('date',reply.suggested,'declinedAt',reply.declined_at) end);
end; $$;

create function public.cw_fieldlens_suggestion_reply(p_actor uuid,p_session uuid,p_case uuid,p_action text,
  p_visit int,p_feedback int,p_plan int,p_revision int,p_date date)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_suggestion_reply(p_actor,p_session,p_case,p_action,
    p_visit,p_feedback,p_plan,p_revision,p_date);
$$;
revoke all on function cropwatch_private.fieldlens_suggestion_reply(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_suggestion_reply(uuid,uuid,uuid,text,int,int,int,int,date) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_suggestion_reply(uuid,uuid,uuid,text,int,int,int,int,date),
  public.cw_fieldlens_suggestion_reply(uuid,uuid,uuid,text,int,int,int,int,date) to service_role;
commit;
