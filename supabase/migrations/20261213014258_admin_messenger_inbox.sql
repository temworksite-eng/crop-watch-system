begin;

-- The Page-scoped identity is private. Browsers see a random inbox key, never a PSID.
alter table cropwatch_private.messenger_contacts
  add column inbox_key uuid not null default gen_random_uuid() unique,
  add column display_name text,
  add column avatar_path text;
-- A direct Page conversation has no case owner or assignee. Its history stays
-- admin-only even on unlink, relink, or a technician's change of assignment.
alter table cropwatch_private.conversations
  add column messenger_key uuid unique references cropwatch_private.messenger_contacts(inbox_key) on delete cascade,
  alter column farmer_id drop not null,
  add constraint cw_conversation_owner check (
    (farmer_id is not null and messenger_key is null) or
    (farmer_id is null and messenger_key is not null and incident_id is null and technician_id is null and draft_key is null));
alter table cropwatch_private.conversation_messages
  add column received_photo text,
  add column page_inbound boolean not null default false;
create index cw_chat_timeline on cropwatch_private.conversation_messages(conversation_id,sent_at desc,ordinal desc);

-- Reuse the existing role check, staging and notification routes. A null
-- farmer and null technician grant access only to active administrators.
create or replace view cropwatch_private.conversation_context as
select c.id,c.farmer_id,coalesce(owner.full_name,contact.display_name,'Messenger contact') as farmer_name,
  c.subject,c.updated_at,i.id as incident_id,i.reference_number,i.crop,i.status,
  case when i.id is null then c.technician_id else a.technician_id end as technician_id,
  tech.full_name as technician_name,d.submission_key as draft_key
from cropwatch_private.conversations c
left join public.profiles owner on owner.id=c.farmer_id
left join cropwatch_private.messenger_contacts contact on contact.inbox_key=c.messenger_key
left join public.incidents i on i.farmer_id=c.farmer_id
  and (i.id=c.incident_id or (c.incident_id is null and i.submission_key=c.draft_key))
left join public.assignments a on a.incident_id=i.id
left join public.profiles tech on tech.id=case when i.id is null then c.technician_id else a.technician_id end
left join cropwatch_private.mobile_report_drafts d on d.farmer_id=c.farmer_id and d.submission_key=c.draft_key and i.id is null;

create or replace function public.cw_messenger_context(p_page text,p_psid text,p_event text)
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
    'knownContact',c.display_name is not null,'guestKey',c.guest_key,'guest',coalesce(c.profile_id=c.guest_key,false),'revision',c.revision,
    'limited',(select count(*)>=25 from cropwatch_private.messenger_inbound
      where page_id=p_page and psid=p_psid and at>now()-interval '1 minute'),
    'state',case when c.last_message_at>now()-interval '24 hours' then c.dialogue else '{}'::jsonb end);
end
$$;

create function public.cw_messenger_inbox_receive(p_page text,p_psid text,p_event text,p_at timestamptz,
  p_text text,p_photo text,p_name text,p_avatar text)
returns boolean language plpgsql set search_path='' as $$
declare contact cropwatch_private.messenger_contacts%rowtype; thread uuid; msg uuid; recipient uuid; sender_role text;
begin
  if p_page !~ '^[0-9]{1,32}$' or p_psid !~ '^[0-9]{1,32}$' or p_psid=p_page
    or char_length(p_event) not between 1 and 300 or p_at<now()-interval '24 hours' or p_at>now()+interval '5 minutes'
    or char_length(p_text)>2000 or (coalesce(p_text,'')='' and p_photo is null)
    or p_photo !~ '^messenger/photos/[0-9a-f]{64}\.webp$' or p_avatar !~ '^messenger/avatars/[0-9a-f]{64}\.webp$'
    then return false; end if;
  insert into cropwatch_private.messenger_contacts(page_id,psid,last_message_at)
    values(p_page,p_psid,'epoch') on conflict do nothing;
  select * into contact from cropwatch_private.messenger_contacts
    where page_id=p_page and psid=p_psid for no key update;
  insert into cropwatch_private.messenger_inbound(page_id,external_id,psid,at)
    values(p_page,p_event,p_psid,p_at) on conflict do nothing returning message_id into msg;
  if not found then return false; end if;
  update cropwatch_private.messenger_contacts set last_message_at=greatest(last_message_at,least(p_at,now())),
    display_name=coalesce(nullif(left(btrim(p_name),120),''),display_name),avatar_path=coalesce(p_avatar,avatar_path)
    where inbox_key=contact.inbox_key;
  insert into cropwatch_private.conversations(id,messenger_key,subject,updated_at)
    values(gen_random_uuid(),contact.inbox_key,'Messenger conversation',p_at)
    on conflict(messenger_key) do update set updated_at=greatest(conversations.updated_at,excluded.updated_at)
    returning id into thread;
  select role into sender_role from public.profiles where id=contact.profile_id and active;
  insert into cropwatch_private.conversation_messages(id,conversation_id,sender_id,sender_role,kind,body,
    sent_at,received_photo,page_inbound)
    values(msg,thread,contact.profile_id,coalesce(sender_role,'messenger'),'message',p_text,p_at,p_photo,true);
  for recipient in select id from public.profiles where active and role='administrator' loop
    perform cropwatch_private.conversation_notice(thread,recipient,'conversation:'||thread||':'||msg,'New Messenger message');
  end loop;
  return true;
end
$$;

-- Group at read time so no assignment, message ID, report link or photo is moved.
create function cropwatch_private.admin_threads(p_actor uuid,p_page text)
returns table(id uuid,person uuid,profile_id uuid,full_name text,participant_role text,avatar_updated_at timestamptz,
  page_picture boolean,direct boolean,subject text,incident_id uuid,reference_number text)
language sql stable set search_path='' as $$
  select c.id,coalesce(mc.inbox_key,c.farmer_id),p.id,coalesce(p.full_name,c.farmer_name),
    coalesce(p.role,'messenger'),pic.updated_at,mc.avatar_path is not null,t.messenger_key is not null,
    c.subject,c.incident_id,c.reference_number
  from cropwatch_private.conversation_context c
  join cropwatch_private.conversations t on t.id=c.id
  left join cropwatch_private.messenger_contacts mc on mc.page_id=p_page and
    (mc.inbox_key=t.messenger_key or mc.profile_id=c.farmer_id)
  left join public.profiles p on p.id=coalesce(c.farmer_id,mc.profile_id)
  left join cropwatch_private.profile_pictures pic on pic.profile_id=p.id
  where (t.messenger_key is null or mc.inbox_key is not null)
    and exists(select 1 from public.profiles where id=p_actor and active and role='administrator')
$$;

create function public.cw_conversation_admin_search(p_actor uuid,p_page text,p_incident uuid,p_offset integer,p_query text,p_filter text)
returns jsonb language sql stable set search_path='' as $$
  with sources as (
    select t.*,m.sent_at,m.ordinal,m.body,
      (select count(*) from public.notifications n where n.recipient_id=p_actor and n.conversation_id=t.id and n.read_at is null) as unread
    from cropwatch_private.admin_threads(p_actor,p_page) t
    cross join lateral (select sent_at,ordinal,body from cropwatch_private.conversation_messages
      where conversation_id=t.id order by sent_at desc,ordinal desc limit 1) m
  ), people as (
    select person,
      (array_agg(id order by direct desc,sent_at desc,ordinal desc))[1] as id,
      array_agg(id) as thread_ids,sum(unread)::int as unread,
      (array_agg(left(coalesce(nullif(body,''),'Photo'),140) order by sent_at desc,ordinal desc))[1] as preview,
      max(sent_at) as updated_at
    from sources group by person
    having (p_incident is null or bool_or(incident_id=p_incident))
      and (p_filter='all' or (p_filter='unread' and sum(unread)>0) or (p_filter='reports' and bool_or(incident_id is not null)))
      and (p_query='' or bool_or(strpos(lower(concat_ws(' ',full_name,subject,reference_number,body)),lower(p_query))>0))
    order by max(sent_at) desc,person limit 26 offset greatest(p_offset,0)
  )
  select coalesce(jsonb_agg(to_jsonb(r) order by r.updated_at desc,r.person),'[]') from (
    select g.*,s.profile_id farmer_id,s.full_name farmer_name,s.participant_role,s.avatar_updated_at,s.page_picture,s.subject
    from people g join sources s on s.id=g.id
  ) r
$$;

create function public.cw_conversation_admin_messages(p_actor uuid,p_page text,p_id uuid,p_before uuid,p_ordinal bigint)
returns jsonb language plpgsql stable set search_path='' as $$
declare info record; threads uuid[]; stamp timestamptz; seq bigint; items jsonb;
begin
  select * into info from cropwatch_private.admin_threads(p_actor,p_page) where id=p_id;
  if not found then raise exception using errcode='P0002',message='This conversation is unavailable.'; end if;
  select array_agg(id) into threads from cropwatch_private.admin_threads(p_actor,p_page) where person=info.person;
  if p_before is not null then
    select sent_at,ordinal into stamp,seq from cropwatch_private.conversation_messages
      where conversation_id=any(threads) and id=p_before and (p_ordinal is null or ordinal=p_ordinal);
    if not found then raise exception using errcode='22023',message='Refresh the conversation to see earlier messages.'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.sent_at,row_data.ordinal),'[]') into items from (
    select m.conversation_id,m.id,m.ordinal,m.sender_id,m.sender_role,m.body,m.kind,m.sent_at,
      coalesce(sender.full_name,info.full_name) sender_name,
      case when m.page_inbound then false else m.sender_role in ('administrator','technician') end outgoing,
      case when m.received_photo is not null then 'Messenger photo.webp' else photo.original_name end photo_name,
      receipt.state messenger_state
    from cropwatch_private.conversation_messages m
    left join public.profiles sender on sender.id=m.sender_id
    left join cropwatch_private.staged_media photo on photo.id=m.photo_id
    left join lateral (
      select o.state from cropwatch_private.messenger_outbound o
      where o.page_id=p_page and o.event_key in ('conversation:'||m.conversation_id||':'||m.id,
        'admin:'||m.conversation_id||':'||m.id,'photo:'||m.conversation_id||':'||m.id)
      order by case o.state when 'failed' then 0 when 'restricted' then 0 when 'uncertain' then 0
        when 'pending' then 1 when 'sending' then 2 when 'sent' then 3 when 'delivered' then 4 else 5 end limit 1
    ) receipt on true
    where m.conversation_id=any(threads) and (stamp is null or (m.sent_at,m.ordinal)<(stamp,seq))
    order by m.sent_at desc,m.ordinal desc limit 51
  ) row_data;
  return jsonb_build_object('conversation',jsonb_build_object('id',p_id,'person',info.person,
    'thread_ids',threads,'farmer_id',info.profile_id,'farmer_name',info.full_name,'participant_role',info.participant_role,
    'avatar_updated_at',info.avatar_updated_at,'page_picture',info.page_picture,'subject',info.subject),'messages',items);
end
$$;

create index cw_messenger_admin_receipts on cropwatch_private.messenger_outbound(page_id,event_key);
create function public.cw_conversation_admin_media(p_actor uuid,p_page text,p_id uuid,p_message uuid)
returns table(object_path text,content_type text) language sql stable set search_path='' as $$
  select case when p_message is null then c.avatar_path else coalesce(m.received_photo,s.object_path) end,'image/webp'::text
  from cropwatch_private.admin_threads(p_actor,p_page) t
  left join cropwatch_private.messenger_contacts c on c.inbox_key=t.person
  left join cropwatch_private.conversation_messages m on m.conversation_id=t.id and m.id=p_message
  left join cropwatch_private.staged_media s on s.id=m.photo_id
  where t.id=p_id and (case when p_message is null then c.avatar_path else coalesce(m.received_photo,s.object_path) end) is not null
$$;

-- A reply from the managed web inbox is queued explicitly below, instead of
-- also generating a legacy demo notice. Other clients retain their old routing.
create or replace trigger cw_messenger_conversation_outbound after insert on cropwatch_private.conversation_messages
  for each row when (not new.page_inbound and current_setting('cropwatch.admin_inbox',true) is distinct from 'on')
  execute function cropwatch_private.messenger_conversation_outbound();

create function public.cw_conversation_admin_message(p_actor uuid,p_page text,p_person uuid,p_id uuid,p_message uuid,
  p_subject text,p_kind text,p_body text,p_photo uuid)
returns uuid language plpgsql set search_path='' as $$
declare target cropwatch_private.messenger_contacts%rowtype; recipient_role text; original boolean; path text; result uuid;
begin
  -- Older clients address a specific CropWatch conversation and have no person key.
  if p_person is null then
    select person into p_person from cropwatch_private.admin_threads(p_actor,p_page) where id=p_id;
  end if;
  select * into target from cropwatch_private.messenger_contacts where page_id=p_page and inbox_key=p_person for no key update;
  if p_person is null then raise exception using errcode='P0002',message='This conversation is unavailable.'; end if;
  if not exists(select 1 from cropwatch_private.admin_threads(p_actor,p_page) where id=p_id and person=p_person) then
    raise exception using errcode='CW409',message='The contact changed. Reopen this conversation before replying.';
  end if;
  perform 1 from cropwatch_private.conversations where id=p_id for update;
  select exists(select 1 from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_message) into original;
  perform set_config('cropwatch.admin_inbox','on',true);
  result:=public.cw_conversation_message(p_actor,p_id,p_message,p_subject,p_kind,p_body,p_photo);
  perform set_config('cropwatch.admin_inbox','off',true);
  if original or target.inbox_key is null then return result; end if;
  select role into recipient_role from public.profiles where id=target.profile_id and active;
  if btrim(p_body)<>'' then
    insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role)
      values(p_page,target.psid,'admin:'||p_id||':'||p_message,jsonb_build_object('text',btrim(p_body)),target.profile_id,recipient_role);
  end if;
  if p_photo is not null then
    select object_path into strict path from cropwatch_private.staged_media where id=p_photo;
    insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role)
      values(p_page,target.psid,'photo:'||p_id||':'||p_message,jsonb_build_object('photo',path),target.profile_id,recipient_role);
  end if;
  return result;
end
$$;

revoke all on function cropwatch_private.admin_threads(uuid,text),
 public.cw_messenger_inbox_receive(text,text,text,timestamptz,text,text,text,text),
 public.cw_conversation_admin_search(uuid,text,uuid,integer,text,text),
 public.cw_conversation_admin_messages(uuid,text,uuid,uuid,bigint),
 public.cw_conversation_admin_media(uuid,text,uuid,uuid),
 public.cw_conversation_admin_message(uuid,text,uuid,uuid,uuid,text,text,text,uuid)
 from public,anon,authenticated;
grant execute on function cropwatch_private.admin_threads(uuid,text),
 public.cw_messenger_inbox_receive(text,text,text,timestamptz,text,text,text,text),
 public.cw_conversation_admin_search(uuid,text,uuid,integer,text,text),
 public.cw_conversation_admin_messages(uuid,text,uuid,uuid,bigint),
 public.cw_conversation_admin_media(uuid,text,uuid,uuid),
 public.cw_conversation_admin_message(uuid,text,uuid,uuid,uuid,text,text,text,uuid)
 to service_role;
notify pgrst,'reload schema';
commit;
