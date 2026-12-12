begin;

alter table cropwatch_private.messenger_contacts
  add column guest_key uuid not null default gen_random_uuid() unique,
  add column dialogue jsonb not null default '{}',
  add column revision bigint not null default 0;
alter table cropwatch_private.messenger_outbound add column case_scope uuid[] not null default '{}';
create index cw_dialogue_cleanup on cropwatch_private.messenger_contacts(page_id,last_message_at) where dialogue<>'{}';
create index cw_inbound_sender_time on cropwatch_private.messenger_inbound(page_id,psid,at desc);

-- A guest uses a random, non-login farmer principal solely for the existing owner FKs.
-- Preserve the farmer-only restriction even if an administrator edits the directory.
create function cropwatch_private.protect_guest_role() returns trigger language plpgsql set search_path='' as $$
begin
  if new.role<>'farmer' and exists(select 1 from cropwatch_private.messenger_contacts where guest_key=new.id) then
    raise exception using errcode='42501',message='A Messenger guest can only be a farmer.';
  end if;
  return new;
end
$$;
create trigger cw_guest_role before update of role on public.profiles
  for each row execute function cropwatch_private.protect_guest_role();

create function cropwatch_private.reset_messenger_dialogue() returns trigger language plpgsql set search_path='' as $$
begin
  new.revision:=old.revision+1;
  if old.profile_id is distinct from new.profile_id then new.dialogue:='{}'; end if;
  return new;
end
$$;
create trigger cw_reset_dialogue before update on cropwatch_private.messenger_contacts
  for each row execute function cropwatch_private.reset_messenger_dialogue();

create function public.cw_messenger_context(p_page text,p_psid text,p_event text)
returns jsonb language plpgsql set search_path='' as $$
declare c cropwatch_private.messenger_contacts%rowtype; actor_role text; has_phone boolean;
begin
  if p_page !~ '^[0-9]{1,32}$' or p_psid !~ '^[0-9]{1,32}$' or p_psid=p_page then return null; end if;
  insert into cropwatch_private.messenger_contacts(page_id,psid,last_message_at)
    values(p_page,p_psid,'epoch') on conflict do nothing;
  select * into c from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid;
  if exists(select 1 from cropwatch_private.messenger_inbound where page_id=p_page and external_id=p_event) then return null; end if;
  select p.role,cropwatch_private.normalized_phone(a.phone) is not null into actor_role,has_phone
    from public.profiles p left join public.account_preferences a on a.profile_id=p.id
    where p.id=c.profile_id and p.active;
  return jsonb_build_object('actor',c.profile_id,'role',actor_role,'hasPhone',has_phone,'thread',c.thread_id,
    'guestKey',c.guest_key,'guest',coalesce(c.profile_id=c.guest_key,false),'revision',c.revision,
    'limited',(select count(*)>=25 from cropwatch_private.messenger_inbound
      where page_id=p_page and psid=p_psid and at>now()-interval '1 minute'),
    'state',case when c.last_message_at>now()-interval '24 hours' then c.dialogue else '{}'::jsonb end);
end
$$;

-- Reuse the pilot's hashed, expiring two-sided challenge. A guest must explicitly opt in
-- to transferring records to a signed-in farmer. Never merge a guest into a staff login.
create function public.cw_messenger_assisted_consent(p_page text,p_actor uuid,p_token text,p_import boolean,p_thread uuid default null)
returns boolean language plpgsql set search_path='' as $$
declare c cropwatch_private.messenger_contacts%rowtype; allowed boolean;
begin
  select m.* into c from cropwatch_private.messenger_contacts m
    join cropwatch_private.messenger_link_codes l using(page_id,psid)
    where m.page_id=p_page and l.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    and l.expires_at>now() and l.used_at is null for no key update of m;
  if not found then return false; end if;
  if c.guest_key=c.profile_id then
    if p_import is not true or not exists(select 1 from public.profiles where id=p_actor and active and role='farmer') then
      raise exception using errcode='22023',message='Use a farmer account and agree to transfer your guest reports and conversations.';
    end if;
    update cropwatch_private.messenger_contacts set profile_id=null where page_id=p_page and psid=c.psid;
  end if;
  allowed:=public.cw_messenger_consent(p_page,p_actor,p_token,p_import,p_thread);
  if c.guest_key=c.profile_id then
    update cropwatch_private.messenger_contacts set profile_id=c.profile_id where page_id=p_page and psid=c.psid;
    update cropwatch_private.messenger_contacts set dialogue=c.dialogue where page_id=p_page and psid=c.psid;
  end if;
  return allowed;
end
$$;

grant update(sender_id) on cropwatch_private.conversation_messages to service_role;
create function cropwatch_private.transfer_guest(p_guest uuid,p_farmer uuid)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.profiles where id=p_farmer and role='farmer' and active for share;
  if not found then raise insufficient_privilege; end if;
  update public.incidents set farmer_id=p_farmer where farmer_id=p_guest;
  update cropwatch_private.conversations set farmer_id=p_farmer where farmer_id=p_guest;
  update cropwatch_private.conversation_messages set sender_id=p_farmer where sender_id=p_guest;
  update cropwatch_private.mobile_report_drafts set farmer_id=p_farmer where farmer_id=p_guest;
  update public.notifications set recipient_id=p_farmer where recipient_id=p_guest;
  update public.account_preferences set phone=null where profile_id=p_guest;
  update public.profiles set active=false where id=p_guest;
  insert into public.audit_events(actor_id,subject_id,action,details)
    values(p_farmer,p_guest,'messenger_guest_transfer','{"channel":"messenger"}');
end
$$;

create function public.cw_messenger_turn(p_page text,p_psid text,p_event text,p_at timestamptz,
  p_revision bigint,p_role text,p_turn jsonb)
returns boolean language plpgsql set search_path='' as $$
declare c cropwatch_private.messenger_contacts%rowtype; actor_role text; action text:=p_turn->>'action';
  state jsonb:=coalesce(p_turn->'state','{}'); msg text:=p_turn->>'message'; choices jsonb:=coalesce(p_turn->'choices','[]');
  thread uuid; msg_id uuid; r record; draft jsonb:=p_turn->'report'; incident uuid; target uuid;
  media uuid[]:=array(select jsonb_array_elements_text(p_turn->'media')::uuid);
  offer text:=p_turn->>'offer'; path text:=p_turn->>'path'; selected text:=p_turn->>'legacy';
begin
  select * into c from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid for no key update;
  if not found or p_at<now()-interval '24 hours' or p_at>now()+interval '5 minutes'
    or char_length(p_event) not between 1 and 300 then return false; end if;
  if exists(select 1 from cropwatch_private.messenger_inbound where page_id=p_page and external_id=p_event) then return false; end if;
  select role into actor_role from public.profiles where id=c.profile_id and active for share;
  if c.revision<>p_revision or actor_role is distinct from p_role then
    raise exception using errcode='CW409',message='The conversation changed. Retry this event.';
  end if;
  if action='legacy' then
    if selected like 'confirm:%' and c.profile_id=c.guest_key then
      select l.profile_id into target from cropwatch_private.messenger_link_codes l
        join public.profiles p on p.id=l.profile_id and p.role='farmer' and p.active
        where l.id::text=substring(selected from 9) and l.import_text and l.page_id=p_page
          and l.psid=p_psid and l.used_at is null and l.expires_at>now() for update of l;
      if target is not null then
        update cropwatch_private.messenger_contacts set profile_id=null where page_id=p_page and psid=p_psid;
      end if;
    end if;
    perform public.cw_messenger_receive(p_page,p_psid,p_event,p_at,selected,coalesce(p_turn->>'text',''),offer);
    if target is not null then
      if exists(select 1 from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid and profile_id=target) then
        perform cropwatch_private.transfer_guest(c.guest_key,target);
        update cropwatch_private.messenger_contacts set guest_key=gen_random_uuid() where page_id=p_page and psid=p_psid;
      else
        update cropwatch_private.messenger_contacts set profile_id=c.profile_id where page_id=p_page and psid=p_psid;
      end if;
    end if;
    if selected='text' and c.dialogue->>'human'='true' then
      update cropwatch_private.messenger_outbound set content=jsonb_set(content,'{quick_replies}',
        jsonb_build_array(cropwatch_private.messenger_choice('Back to Bantay','assistant'),
          cropwatch_private.messenger_choice('Conversations','threads')))
        where page_id=p_page and psid=p_psid and event_key='event:'||p_event;
    end if;
    if selected like 'thread:%' or selected='text' then
      update cropwatch_private.messenger_contacts set dialogue=case when thread_id is null then '{}'::jsonb
        else jsonb_build_object('human',true) end where page_id=p_page and psid=p_psid;
    end if;
    return true;
  end if;
  insert into cropwatch_private.messenger_inbound(page_id,external_id,psid,at)
    values(p_page,p_event,p_psid,p_at) on conflict do nothing returning message_id into msg_id;
  if not found then return false; end if;
  update cropwatch_private.messenger_contacts set last_message_at=greatest(last_message_at,least(now(),p_at))
    where page_id=p_page and psid=p_psid;
  if action='guest' then
    if c.profile_id is not null or c.dialogue->>'awaiting' is distinct from 'phone'
      or not exists(select 1 from public.profiles where id=c.guest_key and active and role='farmer')
      or cropwatch_private.normalized_phone(p_turn->>'phone') is null then raise insufficient_privilege; end if;
    -- A challenge from before enrollment cannot authorize the transfer of new records.
    update cropwatch_private.messenger_link_codes set used_at=now() where page_id=p_page and psid=p_psid and used_at is null;
    update cropwatch_private.messenger_outbound set state='restricted',content='{}'
      where page_id=p_page and psid=p_psid and messenger_outbound.state='pending'
        and (event_key like 'consent:%' or content->>'path' like '/messenger/link%');
    c.profile_id:=c.guest_key; actor_role:='farmer';
    insert into public.account_preferences(profile_id,phone,case_updates)
      values(c.profile_id,p_turn->>'phone',false)
      on conflict(profile_id) do update set phone=excluded.phone,case_updates=false;
    update cropwatch_private.messenger_contacts set profile_id=c.profile_id where page_id=p_page and psid=p_psid;
    insert into public.audit_events(actor_id,action,details) values(c.profile_id,'messenger_guest_consent','{"channel":"messenger"}');
  elsif action='link' and (c.profile_id is null or c.profile_id=c.guest_key) then
    if offer !~ '^[a-f0-9]{64}$' then raise invalid_parameter_value; end if;
    update cropwatch_private.messenger_link_codes set used_at=now() where page_id=p_page and psid=p_psid and used_at is null;
    insert into cropwatch_private.messenger_link_codes(page_id,psid,token_hash)
      values(p_page,p_psid,encode(sha256(convert_to(offer,'UTF8')),'hex'));
    path:='/messenger/link#link='||offer;
  elsif action='submit' then
    if actor_role is distinct from 'farmer' or c.dialogue#>>'{draft,ready}' is distinct from 'true'
      or c.dialogue->>'review' is null or c.dialogue->>'review' is distinct from p_turn->>'review'
      or c.dialogue#>>'{draft,submission_key}' is distinct from draft->>'submission_key'
      or c.last_message_at<=now()-interval '24 hours' then raise insufficient_privilege; end if;
    perform cropwatch_private.require_contact(c.profile_id);
    if draft->>'incident' is not null then
      incident:=(draft->>'incident')::uuid;
      perform 1 from public.incidents where id=incident and farmer_id=c.profile_id and status='Needs More Information' for update;
      if not found then raise exception using errcode='CW409',message='This request is no longer open.'; end if;
      perform public.cw_case_action(c.profile_id,incident,(draft->>'submission_key')::uuid,p_turn->>'hash','clarify',
        null,draft->>'description',null,null,media);
    else
      select id into incident from public.cw_submit_report_with_attachments(c.profile_id,(draft->>'submission_key')::uuid,
        p_turn->>'hash',null::smallint,draft->>'crop',(draft->>'observed_on')::date,draft->>'suspected_type',
        draft->>'description',draft,'[]',media);
    end if;
    select reference_number,status into strict r from public.incidents where id=incident and farmer_id=c.profile_id;
    msg:='CropWatch demo · Saved '||r.reference_number||' · '||r.status;
    if c.profile_id<>c.guest_key then path:='/incidents/'||incident; end if;
    insert into public.audit_events(actor_id,action,details) values(c.profile_id,'messenger_report_confirmed',jsonb_build_object('incident',incident));
  elsif action in ('handoff','photo') then
    if actor_role is distinct from 'farmer' then raise insufficient_privilege; end if;
    perform cropwatch_private.require_contact(c.profile_id);
    thread:=case when action='handoff' then msg_id else c.thread_id end;
    if action='photo' then msg_id:=(p_turn->>'scope')::uuid; end if;
    perform public.cw_conversation_message(c.profile_id,thread,msg_id,
      case when action='handoff' then 'Request for an agricultural technician' end,'message',p_turn->>'text',media[1]);
    update cropwatch_private.messenger_contacts set thread_id=thread where page_id=p_page and psid=p_psid;
  elsif action='updates' and actor_role='farmer' then
    update public.account_preferences set case_updates=(p_turn->>'enabled')::boolean where profile_id=c.profile_id;
  end if;
  update cropwatch_private.messenger_contacts set dialogue=state,
    thread_id=case when p_turn->>'clearThread'='true' then null else thread_id end,
    reply_kind=case when p_turn->>'clearThread'='true' then 'message' else reply_kind end
    where page_id=p_page and psid=p_psid;
  if msg is not null then
    perform cropwatch_private.messenger_enqueue(p_page,p_psid,'event:'||p_event,msg,choices,path,c.profile_id,actor_role,thread);
    if incident is not null or p_turn ? 'cases' then
      update cropwatch_private.messenger_outbound set case_scope=case when incident is not null then array[incident]
        else array(select jsonb_array_elements_text(p_turn->'cases')::uuid) end
        where page_id=p_page and psid=p_psid and event_key='event:'||p_event;
    end if;
  end if;
  return true;
end
$$;

-- Guest notices should lead back into the Page chat, without a sign-in-only URL.
create function cropwatch_private.messenger_guest_notice() returns trigger language plpgsql set search_path='' as $$
declare ref text; state text; staff text;
begin
  if new.event_key like 'conversation:%' and new.thread_id is not null then
    select case m.sender_role when 'technician' then 'Technician' when 'administrator' then 'Administrator' end
      into staff from cropwatch_private.conversation_messages m
      where m.conversation_id=new.thread_id and m.id::text=split_part(new.event_key,':',3);
    if staff is not null then
      new.content:=jsonb_set(new.content,'{text}',to_jsonb(staff||' · '||(new.content->>'text')));
    end if;
  end if;
  if new.required_role='farmer' and exists(select 1 from cropwatch_private.messenger_contacts
      where page_id=new.page_id and psid=new.psid and guest_key=new.profile_id) then
    if new.content->>'path' like '/conversations%' or new.notice_id is not null then new.content:=new.content-'path'; end if;
    if new.notice_id is not null then
      select i.reference_number,i.status into ref,state from public.notifications n join public.incidents i on i.id=n.incident_id
        where n.id=new.notice_id and i.farmer_id=new.profile_id;
      if found then
        new.content:=jsonb_build_object('text','CropWatch demo · '||ref||' · '||state||
          case when state='Needs More Information' then '. Ask Bantay for details and type “reply '||ref||'” to respond.'
          else '. Ask Bantay about this reference for details.' end,
          'quick_replies',jsonb_build_array(cropwatch_private.messenger_choice('Back to Bantay','assistant')));
      end if;
    end if;
  end if;
  return new;
end
$$;
create trigger cw_guest_notice before insert on cropwatch_private.messenger_outbound
  for each row execute function cropwatch_private.messenger_guest_notice();
revoke all on function cropwatch_private.messenger_guest_notice() from public,anon,authenticated;
grant execute on function cropwatch_private.messenger_guest_notice() to service_role;

create or replace function public.cw_messenger_claim(p_page text)
returns table(id bigint,psid text,content jsonb) language plpgsql set search_path='' as $$
begin
  update cropwatch_private.messenger_contacts set dialogue='{}',thread_id=null,reply_kind='message'
    where page_id=p_page and dialogue<>'{}' and last_message_at<=now()-interval '24 hours';
  delete from cropwatch_private.messenger_link_codes where page_id=p_page and expires_at<=now()-interval '1 day';
  delete from cropwatch_private.messenger_inbound where page_id=p_page and at<=now()-interval '7 days';
  update cropwatch_private.messenger_inbound set pending_text=null where page_id=p_page
    and pending_text is not null and at<=now()-interval '24 hours';
  update cropwatch_private.messenger_outbound set state='uncertain',content='{}'
    where page_id=p_page and state='sending' and lease_until<=now();
  update cropwatch_private.messenger_outbound o set state='restricted',content='{}'
    from cropwatch_private.messenger_contacts c where o.page_id=p_page and o.state='pending'
    and c.page_id=o.page_id and c.psid=o.psid and (
      c.last_message_at <= now()-interval '24 hours' or o.created_at <= now()-interval '24 hours' or
      (o.profile_id is not null and (c.profile_id is distinct from o.profile_id or not exists(
        select 1 from public.profiles p where p.id=o.profile_id and p.active and p.role=o.required_role))) or
      exists(select 1 from unnest(o.case_scope) incident
        where not cropwatch_private.user_reads_case(o.profile_id,incident)) or
      exists(select 1 from jsonb_array_elements(o.content->'quick_replies') choice
        where choice->>'payload' like 'thread:%' and not exists(
          select 1 from cropwatch_private.conversation_context v
          where v.id::text=substring(choice->>'payload' from 8)
            and cropwatch_private.conversation_visible(o.profile_id,v.farmer_id,v.technician_id))) or
      (o.thread_id is not null and not exists(select 1 from cropwatch_private.conversation_context v
        where v.id=o.thread_id and cropwatch_private.conversation_visible(o.profile_id,v.farmer_id,v.technician_id))) or
      (o.notice_id is not null and not exists(
        select 1 from public.notifications n
        left join public.account_preferences prefs on prefs.profile_id=n.recipient_id
        where n.id=o.notice_id and n.recipient_id=o.profile_id and n.read_at is null
          and coalesce(prefs.case_updates,true) and cropwatch_private.user_reads_case(o.profile_id,n.incident_id))));
  return query with claims as (
    select o.id from cropwatch_private.messenger_outbound o
    where o.page_id=p_page and o.state='pending' and o.available_at<=now()
      and not exists(select 1 from cropwatch_private.messenger_outbound earlier where earlier.page_id=o.page_id
        and earlier.psid=o.psid and earlier.id<o.id and earlier.state in ('pending','sending'))
    order by o.id limit 4 for update of o skip locked
  )
  update cropwatch_private.messenger_outbound o set state='sending',attempts=attempts+1,lease_until=now()+interval '1 minute'
    from claims where o.id=claims.id returning o.id,o.psid,o.content;
end
$$;

revoke all on function cropwatch_private.protect_guest_role(),cropwatch_private.reset_messenger_dialogue(),
 cropwatch_private.transfer_guest(uuid,uuid), public.cw_messenger_context(text,text,text),
 public.cw_messenger_assisted_consent(text,uuid,text,boolean,uuid),
 public.cw_messenger_turn(text,text,text,timestamptz,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.protect_guest_role(),cropwatch_private.reset_messenger_dialogue(),
 cropwatch_private.transfer_guest(uuid,uuid),public.cw_messenger_context(text,text,text),
 public.cw_messenger_assisted_consent(text,uuid,text,boolean,uuid),
 public.cw_messenger_turn(text,text,text,timestamptz,bigint,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
