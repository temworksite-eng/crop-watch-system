begin;

-- A Page conversation can outlive an account link. Record the owner of each
-- message at creation so another account can never inherit a private transcript.
alter table cropwatch_private.conversation_messages
  add column linked_owner uuid,
  add column assistant_path text,
  add column assistant_scope uuid[],
  add column page_event text;
create unique index cw_page_message_once on cropwatch_private.conversation_messages(conversation_id,page_event)
  where page_event is not null;

update cropwatch_private.conversation_messages m set linked_owner=m.sender_id
  where m.page_inbound and m.sender_id is not null;
update cropwatch_private.conversation_messages m set linked_owner=o.profile_id
  from cropwatch_private.conversations c
  join cropwatch_private.messenger_contacts mc on mc.inbox_key=c.messenger_key
  join cropwatch_private.messenger_outbound o using(page_id,psid)
  where m.conversation_id=c.id and o.profile_id is not null
    and o.event_key in ('admin:'||c.id||':'||m.id,'photo:'||c.id||':'||m.id);

-- Delayed webhooks from before a relink must not be attributed to the new account.
alter table cropwatch_private.messenger_contacts add column link_changed_at timestamptz;
create function cropwatch_private.date_link_change()
returns trigger language plpgsql set search_path='' as $$
begin
  new.link_changed_at:=date_trunc('milliseconds',clock_timestamp());
  return new;
end
$$;
create trigger cw_date_link_change before update of profile_id on cropwatch_private.messenger_contacts
  for each row when (old.profile_id is distinct from new.profile_id)
  execute function cropwatch_private.date_link_change();

create function cropwatch_private.stamp_page_message()
returns trigger language plpgsql set search_path='' as $$
begin
  select mc.profile_id into new.linked_owner from cropwatch_private.conversations c
    join cropwatch_private.messenger_contacts mc on mc.inbox_key=c.messenger_key
    where c.id=new.conversation_id and (mc.link_changed_at is null or new.sent_at>=mc.link_changed_at);
  if current_setting('cropwatch.direct_participant',true)=new.sender_id::text||':'||new.conversation_id::text then
    new.page_inbound:=true;
  end if;
  return new;
end
$$;
create trigger stamp_page_message before insert on cropwatch_private.conversation_messages
  for each row execute function cropwatch_private.stamp_page_message();

-- A confirmed link gives both roles a place to start, including technicians
-- who have never messaged the office. Do not copy any pre-link messages.
create function cropwatch_private.open_linked_office()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.profile_id<>new.guest_key then
    insert into cropwatch_private.conversations(id,messenger_key,subject)
      values(gen_random_uuid(),new.inbox_key,'Messenger conversation')
      on conflict(messenger_key) do nothing;
  end if;
  return new;
end
$$;
create trigger cw_open_linked_office after insert or update of profile_id on cropwatch_private.messenger_contacts
  for each row execute function cropwatch_private.open_linked_office();
insert into cropwatch_private.conversations(id,messenger_key,subject)
  select gen_random_uuid(),inbox_key,'Messenger conversation' from cropwatch_private.messenger_contacts
    where profile_id<>guest_key on conflict(messenger_key) do nothing;

-- A managed Page thread has no farmer_id, so the legacy notice function
-- cannot identify the recipient of staff replies in that thread.
create function cropwatch_private.linked_office_notice()
returns trigger language plpgsql set search_path='' as $$
begin
  perform cropwatch_private.conversation_notice(new.conversation_id,new.linked_owner,
    'conversation:'||new.conversation_id||':'||new.id,'New reply from the agriculture office');
  return new;
end
$$;
create trigger cw_linked_office_notice after insert on cropwatch_private.conversation_messages
  for each row when (new.linked_owner is not null and new.sender_role='administrator' and not new.page_inbound)
  execute function cropwatch_private.linked_office_notice();

create function cropwatch_private.chat_case_access(p_actor uuid,scope uuid[])
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from unnest(scope) incident
    where not cropwatch_private.user_reads_case(p_actor,incident))
$$;

-- One agriculture office thread per participant. Case and draft threads keep
-- their own audience and reply target, even when the same person has several.
create function cropwatch_private.participant_threads(p_actor uuid,p_page text)
returns table(id uuid,person uuid,direct boolean,office boolean,farmer_id uuid,farmer_name text,
  technician_id uuid,technician_name text,subject text,incident_id uuid,reference_number text,
  crop text,status text,draft_key uuid,participant_role text,avatar_updated_at timestamptz,updated_at timestamptz)
language sql stable set search_path='' as $$
  select c.id,case when flags.office then p_actor else coalesce(c.incident_id,c.id) end,
    t.messenger_key is not null,flags.office,c.farmer_id,
    case when flags.office then 'Agriculture office' else c.farmer_name end,
    c.technician_id,c.technician_name,c.subject,c.incident_id,c.reference_number,c.crop,c.status,c.draft_key,
    case when flags.office or (p.role='farmer' and c.technician_id is null) then 'office'
         when p.role='farmer' then 'technician' else 'farmer' end,
    pic.updated_at,c.updated_at
  from cropwatch_private.conversation_context c
  join cropwatch_private.conversations t on t.id=c.id
  join public.profiles p on p.id=p_actor and p.active and p.role in ('farmer','technician')
  left join cropwatch_private.messenger_contacts mc on mc.inbox_key=t.messenger_key and mc.page_id=p_page
  left join cropwatch_private.profile_pictures pic on c.incident_id is not null and
    pic.profile_id=case when p.role='farmer' then c.technician_id else c.farmer_id end
  cross join lateral (select c.incident_id is null and c.technician_id is null and c.draft_key is null as office) flags
  where (t.messenger_key is null and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id))
     or (mc.profile_id=p_actor and mc.profile_id<>mc.guest_key)
$$;

create function public.cw_conversation_participant_search(p_actor uuid,p_page text,p_incident uuid,p_offset integer,p_query text,p_filter text)
returns jsonb language sql stable set search_path='' as $$
  with threads as materialized (
    select t.*,m.sent_at,m.ordinal,m.body,
      (select count(*) from public.notifications n where n.conversation_id=t.id and n.recipient_id=p_actor and n.read_at is null) as unread
    from cropwatch_private.participant_threads(p_actor,p_page) t
    left join lateral (select sent_at,ordinal,
        case when cropwatch_private.chat_case_access(p_actor,m.assistant_scope) then m.body else 'Case unavailable' end body
      from cropwatch_private.conversation_messages m
      where m.conversation_id=t.id and (not t.direct or m.linked_owner=p_actor)
      order by sent_at desc,ordinal desc limit 1) m on true
  ), grouped as (
    select person,(array_agg(id order by direct desc,sent_at desc nulls last,ordinal desc))[1] as id,
      array_agg(id order by id) as ids,sum(unread)::int as unread,
      (array_agg(case when ordinal is null then '' else left(coalesce(nullif(body,''),'Photo'),140) end
        order by sent_at desc nulls last,ordinal desc))[1] as preview,
      coalesce(max(sent_at),max(updated_at)) as stamp
    from threads group by person
    having (p_incident is null or bool_or(incident_id=p_incident))
      and (p_filter='all' or (p_filter='unread' and sum(unread)>0) or (p_filter='reports' and bool_or(incident_id is not null)))
      and (p_query='' or bool_or(strpos(lower(concat_ws(' ',subject,farmer_name,technician_name,reference_number,body)),lower(p_query))>0))
    order by stamp desc,person limit 26 offset greatest(p_offset,0)
  )
  select coalesce(jsonb_agg((to_jsonb(t)-'body'-'ordinal'-'sent_at')||jsonb_build_object(
    'thread_ids',g.ids,'unread',g.unread,'preview',g.preview,'updated_at',g.stamp) order by g.stamp desc,g.person),'[]')
    from grouped g join threads t on t.id=g.id
$$;

create function public.cw_conversation_participant_messages(p_actor uuid,p_page text,p_id uuid,p_before uuid,p_ordinal bigint)
returns jsonb language plpgsql stable set search_path='' as $$
declare info record; threads uuid[]; stamp timestamptz; seq bigint; items jsonb;
begin
  select * into info from cropwatch_private.participant_threads(p_actor,p_page) where id=p_id;
  if not found then raise exception using errcode='P0002',message='This conversation is unavailable.'; end if;
  select array_agg(id order by id) into threads from cropwatch_private.participant_threads(p_actor,p_page) where person=info.person;
  if p_before is not null then
    select m.sent_at,m.ordinal into stamp,seq from cropwatch_private.conversation_messages m
      join cropwatch_private.conversations c on c.id=m.conversation_id
      where m.conversation_id=any(threads) and (c.messenger_key is null or m.linked_owner=p_actor)
        and m.id=p_before and (p_ordinal is null or m.ordinal=p_ordinal);
    if not found then raise exception using errcode='22023',message='Refresh the conversation to see earlier messages.'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.sent_at,row_data.ordinal),'[]') into items from (
    select m.conversation_id,m.id,m.ordinal,m.sender_id,m.sender_role,m.kind,
      case when cropwatch_private.chat_case_access(p_actor,m.assistant_scope) then m.body else 'Case unavailable' end body,m.sent_at,
      case when cropwatch_private.chat_case_access(p_actor,m.assistant_scope) then m.assistant_path end assistant_path,
      m.sender_id is not distinct from p_actor as outgoing,
      case when m.received_photo is not null then 'Messenger photo.webp' else s.original_name end photo_name,
      receipt.state messenger_state
    from cropwatch_private.conversation_messages m
    join cropwatch_private.conversations c on c.id=m.conversation_id
    left join cropwatch_private.staged_media s on s.id=m.photo_id
    left join lateral (
      select o.state from cropwatch_private.messenger_outbound o
      where m.sender_id=p_actor and o.page_id=p_page and o.event_key in (
        'conversation:'||m.conversation_id||':'||m.id,'photo:'||m.conversation_id||':'||m.id,
        'mirror:'||m.conversation_id||':'||m.id,'mirror-photo:'||m.conversation_id||':'||m.id)
      order by case when o.state in ('failed','restricted','uncertain') then 0
        when o.state in ('pending','sending') then 1 when o.state='sent' then 2 when o.state='delivered' then 3 else 4 end limit 1
    ) receipt on true
    where m.conversation_id=any(threads) and (c.messenger_key is null or m.linked_owner=p_actor)
      and (stamp is null or (m.sent_at,m.ordinal)<(stamp,seq))
    order by m.sent_at desc,m.ordinal desc limit 51
  ) row_data;
  -- Clients discard cached older pages when the visible set of cases changes.
  return jsonb_build_object('conversation',to_jsonb(info)||jsonb_build_object('thread_ids',threads,
    'access_version',(select md5(coalesce(string_agg(incident_id::text,',' order by incident_id),''))
      from public.assignments where technician_id=p_actor)),'messages',items);
end
$$;

create function public.cw_conversation_participant_media(p_actor uuid,p_page text,p_id uuid,p_message uuid)
returns table(object_path text,content_type text) language sql stable set search_path='' as $$
  select coalesce(m.received_photo,s.object_path),'image/webp'::text
    from cropwatch_private.participant_threads(p_actor,p_page) t
    join cropwatch_private.conversation_messages m on m.conversation_id=t.id and m.id=p_message
    left join cropwatch_private.staged_media s on s.id=m.photo_id
    where t.id=p_id and (not t.direct or m.linked_owner=p_actor) and coalesce(m.received_photo,s.object_path) is not null
$$;

-- Use the same staff photo checks for a technician's own linked office chat.
do $$
declare source text; updated text;
begin
  source:=pg_get_functiondef('public.cw_stage_media(uuid,uuid,uuid,text,text,text,integer,double precision,uuid)'::regprocedure);
  updated:=replace(source,'and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)',
    'and (cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
      or exists(select 1 from cropwatch_private.conversations direct
        join cropwatch_private.messenger_contacts mc on mc.inbox_key=direct.messenger_key
        where direct.id=c.id and mc.profile_id=p_actor))');
  if updated=source then raise exception 'Unexpected chat media authorization'; end if;
  execute updated;
end
$$;

-- Page-initiated messages and their replies share one timeline. No delivery
-- trigger is fired for content already received from Messenger.
create function cropwatch_private.page_thread(p_key uuid,p_stamp timestamptz)
returns uuid language sql set search_path='' as $$
  insert into cropwatch_private.conversations(id,messenger_key,subject,updated_at)
    values(gen_random_uuid(),p_key,'Messenger conversation',p_stamp)
    on conflict(messenger_key) do update set updated_at=greatest(conversations.updated_at,excluded.updated_at)
    returning id
$$;

create function public.cw_messenger_page_echo(p_page text,p_psid text,p_event text,p_at timestamptz,p_text text,p_photo text)
returns boolean language plpgsql set search_path='' as $$
declare contact cropwatch_private.messenger_contacts%rowtype; msg uuid; thread uuid;
begin
  if p_page=p_psid or p_page !~ '^[0-9]{1,32}$' or p_psid !~ '^[0-9]{1,32}$'
    or char_length(p_event) not between 1 and 300 or p_at<now()-interval '24 hours' or p_at>now()+interval '5 minutes'
    or char_length(p_text)>2000 or (coalesce(p_text,'')='' and p_photo is null)
    or p_photo !~ '^messenger/photos/[0-9a-f]{64}\.webp$' then return false; end if;
  insert into cropwatch_private.messenger_contacts(page_id,psid,last_message_at)
    values(p_page,p_psid,'epoch') on conflict do nothing;
  select * into contact from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid for no key update;
  if p_at<contact.link_changed_at then return false; end if;
  if exists(select 1 from cropwatch_private.messenger_outbound where page_id=p_page and psid=p_psid and external_id=p_event) then return false; end if;
  thread:=cropwatch_private.page_thread(contact.inbox_key,p_at);
  insert into cropwatch_private.conversation_messages(id,conversation_id,sender_role,kind,body,sent_at,received_photo,page_event)
    values(gen_random_uuid(),thread,'administrator','message',coalesce(p_text,''),p_at,p_photo,p_event)
    on conflict do nothing returning id into msg;
  if msg is null then return false; end if;
  update cropwatch_private.messenger_contacts set dialogue=jsonb_set(dialogue,'{pageMode}','"office"')
    where inbox_key=contact.inbox_key and dialogue->>'pageMode'='bantay';
  return true;
end
$$;

-- Store both sides of an assistant exchange atomically with webhook deduplication
-- and the delivery queue. Login challenges and account consent stay out of history.
create function public.cw_messenger_chat_turn(p_page text,p_psid text,p_event text,p_at timestamptz,
  p_revision bigint,p_role text,p_turn jsonb,p_text text,p_photo text)
returns boolean language plpgsql set search_path='' as $$
declare contact cropwatch_private.messenger_contacts%rowtype; thread uuid; msg uuid;
  answer text:=p_turn->>'message'; link text:=p_turn->>'path'; target record; selected uuid;
  replying boolean:=coalesce(p_turn->>'action'='reply',false);
begin
  select * into contact from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid for no key update;
  if not found or exists(select 1 from cropwatch_private.messenger_inbound where page_id=p_page and external_id=p_event) then return false; end if;
  if p_at<contact.link_changed_at then return false; end if;
  if p_photo is not null and p_photo !~ '^messenger/photos/[0-9a-f]{64}\.webp$' then raise invalid_parameter_value; end if;
  if p_turn ? 'selectThread' or replying then
    selected:=case when replying then (contact.dialogue->>'replyTo')::uuid else (p_turn->>'selectThread')::uuid end;
    perform 1 from cropwatch_private.conversations where id=selected for update;
    perform 1 from public.incidents where id=(select incident_id from cropwatch_private.conversation_context where id=selected) for share;
    select * into target from cropwatch_private.participant_threads(contact.profile_id,p_page)
      where id=selected and incident_id is not null and technician_id is not null;
    if not found or (replying and (contact.dialogue->>'assignee' is distinct from target.technician_id::text
        or (contact.dialogue->>'expires')::timestamptz<=now())) then
      p_turn:=jsonb_build_object('state','{}'::jsonb,'message','This case reply is unavailable. Reopen the case before sending.');
      return public.cw_messenger_turn(p_page,p_psid,p_event,p_at,p_revision,p_role,p_turn);
    end if;
    if not replying then
      p_turn:=jsonb_build_object('message','Send your next message or photo for '||target.reference_number||'. Type office to cancel.',
        'state',jsonb_build_object('replyTo',selected,'assignee',target.technician_id,
            'expires',now()+interval '10 minutes'),'cases',jsonb_build_array(target.incident_id));
      return public.cw_messenger_turn(p_page,p_psid,p_event,p_at,p_revision,p_role,p_turn);
    end if;
  end if;
  if not public.cw_messenger_turn(p_page,p_psid,p_event,p_at,p_revision,p_role,p_turn) then return false; end if;
  select message_id into msg from cropwatch_private.messenger_inbound where page_id=p_page and external_id=p_event;
  if replying then
    insert into cropwatch_private.conversation_messages(id,conversation_id,sender_id,sender_role,kind,body,sent_at,received_photo,page_inbound)
      values(msg,selected,contact.profile_id,p_role,'message',coalesce(p_text,''),p_at,p_photo,true);
    update cropwatch_private.conversations set updated_at=greatest(updated_at,p_at) where id=selected;
    perform cropwatch_private.conversation_notice(selected,
      case when p_role='farmer' then target.technician_id else target.farmer_id end,
      'conversation:'||selected||':'||msg,'New case message');
    perform cropwatch_private.queue_chat_copies(selected,msg,p_page,false);
    return true;
  end if;
  if p_turn->>'action' in ('legacy','link') or link like '/messenger/link%' or p_turn ? 'offer' then return true; end if;
  if nullif(p_text,'') is null and p_photo is null and answer is null then return true; end if;
  thread:=cropwatch_private.page_thread(contact.inbox_key,p_at);
  if nullif(p_text,'') is not null or p_photo is not null then
    insert into cropwatch_private.conversation_messages(id,conversation_id,sender_id,sender_role,kind,body,sent_at,received_photo,page_inbound)
      values(msg,thread,contact.profile_id,coalesce(p_role,'messenger'),'message',coalesce(p_text,''),p_at,p_photo,true);
  end if;
  if answer is not null then
    insert into cropwatch_private.conversation_messages(id,conversation_id,sender_role,kind,body,sent_at,assistant_path,assistant_scope)
      values(gen_random_uuid(),thread,'bantay','message',left(replace(answer,E'Bantay · CropWatch\n',''),2000),p_at,link,
        array(select jsonb_array_elements_text(p_turn->'cases')::uuid));
  end if;
  return true;
end
$$;

-- Deliver the participant's own CropWatch copy as a clearly labelled Page
-- message. Assigned case partners get a separate, reauthorized reply action.
create function cropwatch_private.queue_chat_copies(p_thread uuid,p_message uuid,p_page text,p_include_sender boolean)
returns void language plpgsql set search_path='' as $$
declare entry cropwatch_private.conversation_messages%rowtype; info record; recipient record;
  photo text; own boolean; label text; choices jsonb; suffix text:=p_thread||':'||p_message;
begin
  select * into strict entry from cropwatch_private.conversation_messages where conversation_id=p_thread and id=p_message;
  select * into strict info from cropwatch_private.conversation_context where id=p_thread;
  photo:=coalesce(entry.received_photo,(select object_path from cropwatch_private.staged_media where id=entry.photo_id));
  for recipient in
    select c.psid,c.profile_id,p.role from cropwatch_private.messenger_contacts c
      join public.profiles p on p.id=c.profile_id and p.active
      where c.page_id=p_page and c.profile_id<>c.guest_key and (
        (p_include_sender and c.profile_id=entry.sender_id) or
        (info.incident_id is not null and info.technician_id is not null and
           ((entry.sender_id=info.technician_id and p.role='farmer' and c.profile_id=info.farmer_id)
            or (entry.sender_id=info.farmer_id and p.role='technician' and c.profile_id=info.technician_id))))
  loop
    own:=recipient.profile_id=entry.sender_id;
    label:=case when own then 'You in CropWatch' when entry.sender_role='technician' then 'Technician' else 'Farmer' end;
    label:=label||coalesce(' · '||info.reference_number,'');
    choices:=case when info.incident_id is not null and info.technician_id is not null then
      jsonb_build_array(cropwatch_private.messenger_choice('Reply to case','thread:'||p_thread)) else '[]'::jsonb end;
    if char_length(label)+char_length(entry.body)+1>2000 then
      perform cropwatch_private.messenger_enqueue(p_page,recipient.psid,'label:'||suffix,label,'[]',null,
        recipient.profile_id,recipient.role,case when info.farmer_id is not null then p_thread end);
      label:='';
    end if;
    insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role,thread_id,case_scope)
      values(p_page,recipient.psid,(case when own then 'mirror:' else 'conversation:' end)||suffix,
        jsonb_strip_nulls(jsonb_build_object('text',concat_ws(E'\n',nullif(label,''),nullif(entry.body,'')),
          'quick_replies',nullif(choices,'[]'::jsonb))),recipient.profile_id,recipient.role,
        case when info.farmer_id is not null then p_thread end,array_remove(array[info.incident_id],null))
      on conflict do nothing;
    if photo is not null then
      insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role,thread_id,case_scope)
        values(p_page,recipient.psid,(case when own then 'mirror-photo:' else 'photo:' end)||suffix,
          jsonb_build_object('photo',photo),recipient.profile_id,recipient.role,
          case when info.farmer_id is not null then p_thread end,array_remove(array[info.incident_id],null))
        on conflict do nothing;
    end if;
  end loop;
end
$$;

-- Reuse the existing idempotency, attachment checks and staff notification rules.
-- Only the participant RPC sets the local direct-thread authorization, after
-- verifying the link while holding the contact lock.
do $$
declare source text; updated text;
begin
  source:=pg_get_functiondef('public.cw_messenger_inbox_receive(text,text,text,timestamptz,text,text,text,text)'::regprocedure);
  updated:=replace(source,'insert into cropwatch_private.messenger_inbound(',
    'if p_at<contact.link_changed_at then return false; end if;
  insert into cropwatch_private.messenger_inbound(');
  if updated=source then raise exception 'Unexpected Page intake'; end if;
  execute updated;

  source:=pg_get_functiondef('public.cw_conversation_message(uuid,uuid,uuid,text,text,text,uuid)'::regprocedure);
  updated:=replace(source,'if c.id is null or not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then',
    'if c.id is null or (not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
      and current_setting(''cropwatch.direct_participant'',true) is distinct from p_actor::text||'':''||p_id::text) then');
  if updated=source then raise exception 'Unexpected chat authorization'; end if;
  source:=updated;
  updated:=replace(source,'if actor_role=''farmer'' then',
    'if actor_role=''farmer'' or (actor_role=''technician'' and c.farmer_id is null) then');
  if updated=source then raise exception 'Unexpected chat notifications'; end if;
  execute replace(updated,'''New message from a farmer''','case when actor_role=''farmer'' then ''New message from a farmer'' else ''New message from a technician'' end');

  source:=pg_get_functiondef('public.cw_conversation_admin_messages(uuid,text,uuid,uuid,bigint)'::regprocedure);
  updated:=replace(source,'case when m.page_inbound then false else m.sender_role in (''administrator'',''technician'') end outgoing',
    'case when m.sender_role=''bantay'' then true
      when m.page_inbound and (m.linked_owner is not null or m.sender_role<>''technician'') then false
      else m.sender_role in (''administrator'',''technician'') end outgoing,m.assistant_path');
  if updated=source then raise exception 'Unexpected admin chat direction'; end if;
  execute updated;

  -- Shared case copies already carry a sender label and report reference.
  source:=pg_get_functiondef('cropwatch_private.messenger_guest_notice()'::regprocedure);
  updated:=replace(source,'if new.event_key like ''conversation:%'' and new.thread_id is not null then',
    'if new.event_key like ''conversation:%'' and new.thread_id is not null and cardinality(new.case_scope)=0 then');
  if updated=source then raise exception 'Unexpected case notice format'; end if;
  execute updated;

  source:=pg_get_functiondef('public.cw_messenger_confirm_assignment(text,text,text,timestamptz,uuid)'::regprocedure);
  updated:=replace(source,'public.cw_messenger_turn(','public.cw_messenger_chat_turn(');
  updated:=replace(updated,'jsonb_build_array(incident))) then','jsonb_build_array(incident)),''Confirm assignment'',null) then');
  if updated=source or strpos(updated,'''Confirm assignment''')=0 then raise exception 'Unexpected assignment confirmation'; end if;
  execute updated;
end
$$;

-- Staff replies leave the assistant available by command without letting it
-- intercept the next ordinary message. Do not extend the Meta delivery window.
create function cropwatch_private.office_handoff()
returns trigger language plpgsql set search_path='' as $$
begin
  update cropwatch_private.messenger_contacts set dialogue=jsonb_set(dialogue,'{pageMode}','"office"')
    where page_id=new.page_id and psid=new.psid and dialogue->>'pageMode'='bantay';
  return new;
end
$$;
create trigger cw_office_handoff after insert on cropwatch_private.messenger_outbound
  for each row when (new.event_key like 'admin:%' or (new.event_key like 'photo:%' and new.thread_id is null))
  execute function cropwatch_private.office_handoff();

-- An in-app office message may request a Bantay answer. Never run a case chat,
-- existing retry or someone else's message through the assistant.
create function public.cw_conversation_office_context(p_actor uuid,p_page text,p_id uuid,p_message uuid,p_start boolean)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('actor',p.id,'role',p.role,'revision',c.revision,
    'state',case when c.last_message_at>now()-interval '24 hours' then c.dialogue else '{}'::jsonb end)
  from public.profiles p
  left join cropwatch_private.messenger_contacts c on c.profile_id=p.id and c.page_id=p_page and c.profile_id<>c.guest_key
  where p.id=p_actor and p.active and p.role in ('farmer','technician')
    and not exists(select 1 from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_message)
    and ((p_start and p.role='farmer' and not exists(select 1 from cropwatch_private.conversations where id=p_id))
      or exists(select 1 from cropwatch_private.participant_threads(p_actor,p_page) where id=p_id and office))
$$;

create function public.cw_conversation_participant_message(p_actor uuid,p_page text,p_id uuid,p_message uuid,
  p_subject text,p_kind text,p_body text,p_photo uuid,p_turn jsonb)
returns uuid language plpgsql set search_path='' as $$
declare direct_key uuid; original boolean; result uuid; contact cropwatch_private.messenger_contacts%rowtype;
  answer text:=p_turn->>'message'; scope uuid[]:=array(select jsonb_array_elements_text(p_turn->'cases')::uuid);
  reply_key text:='answer:'||p_id||':'||p_message;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role in ('farmer','technician')) then
    raise insufficient_privilege;
  end if;
  select * into contact from cropwatch_private.messenger_contacts
    where profile_id=p_actor and profile_id<>guest_key and page_id=p_page for no key update;
  select messenger_key into direct_key from cropwatch_private.conversations where id=p_id;
  if direct_key is not null then
    if contact.inbox_key is distinct from direct_key or p_subject is not null or p_kind<>'message' then
      raise exception using errcode='P0002',message='This conversation is unavailable.';
    end if;
    perform set_config('cropwatch.direct_participant',p_actor||':'||p_id,true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id||':'||p_message,0));
  select exists(select 1 from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_message) into original;
  perform set_config('cropwatch.admin_inbox','on',true);
  result:=public.cw_conversation_message(p_actor,p_id,p_message,p_subject,p_kind,p_body,p_photo);
  perform set_config('cropwatch.admin_inbox','off',true);
  perform set_config('cropwatch.direct_participant','',true);
  if not original then
    perform cropwatch_private.queue_chat_copies(p_id,p_message,p_page,true);
    if answer is not null and contact.revision is not distinct from (p_turn->>'revision')::bigint
      and exists(select 1 from cropwatch_private.participant_threads(p_actor,p_page) where id=p_id and office)
      and exists(select 1 from public.profiles where id=p_actor and active and role=p_turn->>'role')
      and not exists(select 1 from unnest(scope) incident where not cropwatch_private.user_reads_case(p_actor,incident)) then
      insert into cropwatch_private.conversation_messages(id,conversation_id,sender_role,kind,body,assistant_path,assistant_scope)
        values(gen_random_uuid(),p_id,'bantay','message',left(replace(answer,E'Bantay · CropWatch\n',''),2000),p_turn->>'path',scope);
      if contact.psid is not null then
        update cropwatch_private.messenger_contacts set dialogue=p_turn->'state' where inbox_key=contact.inbox_key;
        perform cropwatch_private.messenger_enqueue(p_page,contact.psid,reply_key,answer,coalesce(p_turn->'choices','[]'),
          p_turn->>'path',p_actor,p_turn->>'role');
        update cropwatch_private.messenger_outbound set case_scope=scope
          where page_id=p_page and psid=contact.psid and event_key=reply_key;
      end if;
    end if;
  end if;
  return result;
end
$$;

-- Send an inbox refresh only to people with changes in their own visible threads.
create function public.cw_conversation_versions(p_actors uuid[],p_page text)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_object_agg(actor,coalesce(v.version,'')),'{}') from unnest(p_actors) actor
    cross join lateral (
      select md5(string_agg(concat_ws(':',t.id,t.updated_at,t.status,t.technician_id,m.ordinal,o.state),',' order by t.id)) as version
        from cropwatch_private.participant_threads(actor,p_page) t
        left join lateral (select id,ordinal from cropwatch_private.conversation_messages
          where conversation_id=t.id and (not t.direct or linked_owner=actor) order by ordinal desc limit 1) m on true
        left join lateral (select string_agg(state,',' order by id) as state from cropwatch_private.messenger_outbound
          where page_id=p_page and event_key in ('mirror:'||t.id||':'||m.id,'mirror-photo:'||t.id||':'||m.id,
            'conversation:'||t.id||':'||m.id,'photo:'||t.id||':'||m.id)) o on true
    ) v
$$;

do $$
declare routine regprocedure;
begin
  foreach routine in array array[
    'cropwatch_private.date_link_change()'::regprocedure,
    'cropwatch_private.stamp_page_message()'::regprocedure,
    'cropwatch_private.open_linked_office()'::regprocedure,
    'cropwatch_private.linked_office_notice()'::regprocedure,
    'cropwatch_private.chat_case_access(uuid,uuid[])'::regprocedure,
    'cropwatch_private.participant_threads(uuid,text)'::regprocedure,
    'cropwatch_private.page_thread(uuid,timestamptz)'::regprocedure,
    'cropwatch_private.queue_chat_copies(uuid,uuid,text,boolean)'::regprocedure,
    'public.cw_conversation_participant_search(uuid,text,uuid,integer,text,text)'::regprocedure,
    'public.cw_conversation_participant_messages(uuid,text,uuid,uuid,bigint)'::regprocedure,
    'public.cw_conversation_participant_media(uuid,text,uuid,uuid)'::regprocedure,
    'cropwatch_private.office_handoff()'::regprocedure,
    'public.cw_conversation_office_context(uuid,text,uuid,uuid,boolean)'::regprocedure,
    'public.cw_conversation_participant_message(uuid,text,uuid,uuid,text,text,text,uuid,jsonb)'::regprocedure,
    'public.cw_messenger_page_echo(text,text,text,timestamptz,text,text)'::regprocedure,
    'public.cw_messenger_chat_turn(text,text,text,timestamptz,bigint,text,jsonb,text,text)'::regprocedure,
    'public.cw_conversation_versions(uuid[],text)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public,anon,authenticated',routine);
    execute format('grant execute on function %s to service_role',routine);
  end loop;
end
$$;
notify pgrst,'reload schema';
commit;
