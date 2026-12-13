begin;

-- An administrator can look up reports by the actual participant, including a
-- confirmed Page link. A display name or a report reference alone grants no access.
create function public.cw_conversation_cases(p_actor uuid,p_page text,p_id uuid,p_reference text)
returns table(id uuid,reference_number text,crop text,status text,technician_id uuid,technician_name text,assignable boolean)
language sql stable set search_path='' as $$
  select i.id,i.reference_number,i.crop,i.status,a.technician_id,t.full_name,
    (a.technician_id is null and i.status in ('Submitted','Under Review'))
    or (a.technician_id is not null and i.status in ('Assigned','Under Investigation','Needs More Information','Verified'))
  from cropwatch_private.conversation_context c
  join public.profiles actor on actor.id=p_actor and actor.active
  left join lateral (
    select x.profile_id,x.participant_role from cropwatch_private.admin_threads(p_actor,p_page) x where x.id=c.id
  ) admin on actor.role='administrator'
  join public.incidents i on i.farmer_id=coalesce(c.farmer_id,
    case when admin.participant_role='farmer' then admin.profile_id end)
  left join public.assignments a on a.incident_id=i.id
  left join public.profiles t on t.id=a.technician_id
  where c.id=p_id and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
    and (actor.role='administrator' or c.incident_id is null or i.id=c.incident_id)
    and (p_reference is null or i.reference_number=p_reference)
    and (actor.role<>'technician' or (a.technician_id=p_actor and (c.incident_id=i.id or p_reference is not null)))
  order by (i.id=c.incident_id) desc,i.updated_at desc,i.id limit 20
$$;

-- Centralize the recheck for case status and the existing assignee. The case
-- action procedure records history, sends notifications and handles retries.
create function cropwatch_private.assign_case_from_chat(p_actor uuid,p_case uuid,p_key uuid,
  p_tech uuid,p_expected uuid,p_review boolean,p_note text)
returns uuid language plpgsql set search_path='' as $$
declare saved record; current_status text; assigned uuid; change_hash text; review_key uuid;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role='administrator') then raise insufficient_privilege; end if;
  change_hash:=encode(sha256(convert_to(jsonb_build_array(p_case,p_tech,p_expected,p_review,p_note)::text,'UTF8')),'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_key::text,0));
  select id,incident_id,payload_hash into saved from public.case_actions where actor_id=p_actor and action_key=p_key;
  if found then
    if saved.incident_id<>p_case or saved.payload_hash<>change_hash then
      raise exception using errcode='CW409',message='This assignment was already recorded with different details.';
    end if;
    return saved.id;
  end if;
  select status into current_status from public.incidents where id=p_case for update;
  if not found then raise exception using errcode='P0002',message='This report is unavailable.'; end if;
  select technician_id into assigned from public.assignments where incident_id=p_case;
  if assigned is distinct from p_expected then
    raise exception using errcode='CW409',message='The assignment changed. Reopen the report before confirming.';
  end if;
  if current_status='Submitted' and p_review and assigned is null then
    review_key:=gen_random_uuid();
    perform public.cw_case_action(p_actor,p_case,review_key,change_hash,'review',null,null,null,null,'{}');
  end if;
  select action_id into strict saved from public.cw_case_action(p_actor,p_case,p_key,change_hash,
    case when assigned is null then 'assign' else 'transfer' end,p_tech,p_note,null,null,'{}');
  return saved.action_id;
end
$$;

create function cropwatch_private.ensure_case_conversation(p_case uuid)
returns void language sql set search_path='' as $$
  insert into cropwatch_private.conversations(id,farmer_id,subject,incident_id)
    select gen_random_uuid(),farmer_id,'Case '||reference_number,id from public.incidents i
    where i.id=p_case and not exists(select 1 from cropwatch_private.conversations where incident_id=i.id)
$$;

create function public.cw_conversation_assign_case(p_actor uuid,p_page text,p_id uuid,p_case uuid,p_key uuid,
  p_tech uuid,p_expected uuid,p_review boolean,p_note text)
returns uuid language plpgsql set search_path='' as $$
declare origin cropwatch_private.conversations%rowtype; item record; result uuid;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role='administrator') then raise insufficient_privilege; end if;
  select * into origin from cropwatch_private.conversations where id=p_id;
  -- The Page contact is locked before the conversation, matching inbox writes.
  if origin.messenger_key is not null then
    perform 1 from cropwatch_private.messenger_contacts where inbox_key=origin.messenger_key for share;
  end if;
  select * into origin from cropwatch_private.conversations where id=p_id for update;
  select * into item from public.cw_conversation_cases(p_actor,p_page,p_id,
    (select reference_number from public.incidents where id=p_case)) where id=p_case;
  if not found then raise exception using errcode='P0002',message='This report does not belong to the conversation participant.'; end if;
  result:=cropwatch_private.assign_case_from_chat(p_actor,p_case,p_key,p_tech,p_expected,p_review,p_note);
  -- A separate case conversation keeps the original transcript private.
  perform cropwatch_private.ensure_case_conversation(p_case);
  return result;
end
$$;

create function public.cw_messenger_assignment_choices(p_actor uuid,p_reference text)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id',i.id,'reference',i.reference_number,'status',i.status,
    'assigned',a.technician_id is not null,'technicians',coalesce((
      select jsonb_agg(to_jsonb(t)) from (
        select id,full_name from public.profiles where role='technician' and active order by full_name,id limit 8
      ) t
    ),'[]'))
  from public.incidents i left join public.assignments a on a.incident_id=i.id
  where i.reference_number=p_reference
    and exists(select 1 from public.profiles p where p.id=p_actor and p.active and p.role='administrator')
$$;

-- Confirm a Messenger assignment and enqueue its receipt in the same transaction.
-- A replay, expired choice, unlink or changed role cannot write a case.
create function public.cw_messenger_confirm_assignment(p_page text,p_psid text,p_event text,p_at timestamptz,
  p_challenge uuid)
returns boolean language plpgsql set search_path='' as $$
declare contact cropwatch_private.messenger_contacts%rowtype; pending jsonb; incident uuid; reference text;
begin
  select * into contact from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid for no key update;
  if not found or p_at is null or p_at<now()-interval '24 hours' or p_at>now()+interval '5 minutes' then return false; end if;
  if exists(select 1 from cropwatch_private.messenger_inbound where page_id=p_page and external_id=p_event) then return false; end if;
  pending:=contact.dialogue->'assignCase';
  if pending->>'challenge' is distinct from p_challenge::text or (pending->>'expires')::timestamptz<=now()
    or pending->>'actor' is distinct from contact.profile_id::text then
    raise exception using errcode='CW409', message='This confirmation expired. Open the report again.';
  end if;
  incident:=(pending->>'id')::uuid;
  perform cropwatch_private.assign_case_from_chat(contact.profile_id,incident,p_challenge,(pending->>'technician')::uuid,
    null,(pending->>'review')::boolean,null);
  perform cropwatch_private.ensure_case_conversation(incident);
  select reference_number into reference from public.incidents where id=incident;
  if not public.cw_messenger_turn(p_page,p_psid,p_event,p_at,contact.revision,'administrator',jsonb_build_object(
    'state',contact.dialogue-'assignCase','message','Technician assigned to '||reference||'.',
    'path','/incidents/'||incident,'cases',jsonb_build_array(incident))) then
    raise exception using errcode='CW409',message='The Messenger session changed. Open the report again.';
  end if;
  return true;
end
$$;

revoke all on function public.cw_conversation_cases(uuid,text,uuid,text),
  cropwatch_private.assign_case_from_chat(uuid,uuid,uuid,uuid,uuid,boolean,text),
  cropwatch_private.ensure_case_conversation(uuid),
  public.cw_conversation_assign_case(uuid,text,uuid,uuid,uuid,uuid,uuid,boolean,text),
  public.cw_messenger_assignment_choices(uuid,text),public.cw_messenger_confirm_assignment(text,text,text,timestamptz,uuid)
  from public,anon,authenticated;
grant execute on function public.cw_conversation_cases(uuid,text,uuid,text),
  cropwatch_private.assign_case_from_chat(uuid,uuid,uuid,uuid,uuid,boolean,text),
  cropwatch_private.ensure_case_conversation(uuid),
  public.cw_conversation_assign_case(uuid,text,uuid,uuid,uuid,uuid,uuid,boolean,text),
  public.cw_messenger_assignment_choices(uuid,text),public.cw_messenger_confirm_assignment(text,text,text,timestamptz,uuid)
  to service_role;
notify pgrst,'reload schema';
commit;
