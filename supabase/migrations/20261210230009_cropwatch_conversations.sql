begin;

create table cropwatch_private.conversations (
  id uuid primary key,
  farmer_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null check (char_length(subject) between 3 and 120),
  incident_id uuid references public.incidents(id) on delete set null,
  technician_id uuid references public.profiles(id) on delete set null,
  draft_key uuid,
  updated_at timestamptz not null default clock_timestamp()
);
create index cw_conversations_activity on cropwatch_private.conversations(updated_at desc,id desc);
create index cw_conversations_farmer on cropwatch_private.conversations(farmer_id,updated_at desc);
create index cw_conversations_case on cropwatch_private.conversations(incident_id) where incident_id is not null;
create index cw_conversations_technician on cropwatch_private.conversations(technician_id) where technician_id is not null;

create table cropwatch_private.conversation_messages (
  id uuid not null,
  conversation_id uuid not null references cropwatch_private.conversations(id) on delete cascade,
  ordinal bigint generated always as identity,
  sender_id uuid references public.profiles(id) on delete set null,
  sender_role text not null,
  kind text not null check(kind in ('message','question','update')),
  body text not null check(char_length(body)<=2000),
  photo_id uuid unique references cropwatch_private.staged_media(id) on delete set null,
  sent_at timestamptz not null default clock_timestamp(),
  primary key(conversation_id,id)
);
create index cw_conversation_messages_sender on cropwatch_private.conversation_messages(sender_id) where sender_id is not null;
create index cw_conversation_messages_order on cropwatch_private.conversation_messages(conversation_id,ordinal desc);

create view cropwatch_private.conversation_context as
select c.id, c.farmer_id, owner.full_name as farmer_name, c.subject, c.updated_at,
  i.id as incident_id, i.reference_number, i.crop, i.status,
  case when i.id is null then c.technician_id else a.technician_id end as technician_id,
  tech.full_name as technician_name, d.submission_key as draft_key
from cropwatch_private.conversations c
join public.profiles owner on owner.id=c.farmer_id
left join public.incidents i on i.farmer_id=c.farmer_id
  and (i.id=c.incident_id or (c.incident_id is null and i.submission_key=c.draft_key))
left join public.assignments a on a.incident_id=i.id
left join public.profiles tech on tech.id=case when i.id is null then c.technician_id else a.technician_id end
left join cropwatch_private.mobile_report_drafts d on d.farmer_id=c.farmer_id
  and d.submission_key=c.draft_key and i.id is null;

alter table public.notifications add column conversation_id uuid references cropwatch_private.conversations(id) on delete cascade;
create index cw_notifications_conversation on public.notifications(conversation_id) where conversation_id is not null;

create function cropwatch_private.conversation_notice(p_id uuid,p_recipient uuid,p_key text,p_title text)
returns void language sql set search_path='' as $$
  insert into public.notifications(recipient_id,conversation_id,event_key,event_type,title,message)
  select p.id,p_id,p_key,'conversation',p_title,'Open Conversations to see the latest details.'
  from public.profiles p where p.active and p.id=p_recipient
  on conflict(recipient_id,event_key) where event_key is not null do nothing;
$$;

create function cropwatch_private.conversation_visible(p_actor uuid,p_farmer uuid,p_technician uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.profiles p where id=p_actor and active and (
    role='administrator' or (role='farmer' and id=p_farmer) or (role='technician' and id=p_technician)));
$$;

create function public.cw_conversation_inbox(p_actor uuid,p_incident uuid,p_offset integer)
returns setof cropwatch_private.conversation_context language sql stable set search_path='' as $$
  select c.* from cropwatch_private.conversation_context c
  where cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
    and (p_incident is null or c.incident_id=p_incident)
  order by c.updated_at desc,c.id desc limit 26 offset greatest(p_offset,0);
$$;

create function public.cw_conversation_detail(p_actor uuid,p_id uuid,p_before uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare c cropwatch_private.conversation_context%rowtype; cutoff bigint; messages jsonb;
begin
  select * into c from cropwatch_private.conversation_context where id=p_id;
  if not found or not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then
    raise exception using errcode='P0002',message='This conversation is unavailable.';
  end if;
  if p_before is not null then
    select ordinal into cutoff from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_before;
    if not found then raise exception using errcode='22023',message='Refresh the conversation to see earlier messages.'; end if;
  end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.ordinal),'[]'::jsonb) into messages from (
    select m.id,m.ordinal,m.sender_id,m.sender_role,p.full_name as sender_name,m.body,m.kind,m.sent_at,
      photo.original_name as photo_name
    from cropwatch_private.conversation_messages m
    left join public.profiles p on p.id=m.sender_id
    left join cropwatch_private.staged_media photo on photo.id=m.photo_id
    where m.conversation_id=c.id and (cutoff is null or m.ordinal<cutoff)
    order by m.ordinal desc limit 51
  ) m;
  return jsonb_build_object('conversation',to_jsonb(c),'messages',messages);
end;
$$;

create function public.cw_conversation_photo(p_actor uuid,p_id uuid,p_message uuid)
returns table(object_path text,content_type text) language sql stable set search_path='' as $$
  select s.object_path,s.content_type from cropwatch_private.conversation_context c
  join cropwatch_private.conversation_messages m on m.conversation_id=c.id
  join cropwatch_private.staged_media s on s.id=m.photo_id
  where c.id=p_id and m.id=p_message
    and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id);
$$;

create function public.cw_conversation_message(p_actor uuid,p_id uuid,p_message uuid,p_subject text,p_kind text,p_body text,p_photo uuid)
returns uuid language plpgsql set search_path='' as $$
declare c cropwatch_private.conversation_context%rowtype; prior cropwatch_private.conversation_messages%rowtype;
  actor_role text; recipient uuid; photo cropwatch_private.staged_media%rowtype; subject text:=btrim(p_subject);
  body text:=btrim(coalesce(p_body,''));
begin
  select role into actor_role from public.profiles where id=p_actor and active;
  if not found then raise exception using errcode='42501',message='Your account cannot send messages.'; end if;
  if p_id is null or p_message is null or p_kind is null or p_kind not in ('message','question','update')
    or (actor_role='farmer' and p_kind<>'message') or (actor_role<>'farmer' and p_photo is not null)
    or char_length(body)>2000 or (body='' and p_photo is null) then
    raise exception using errcode='22023',message='Enter a message of up to 2,000 characters or attach a photo.';
  end if;
  if p_subject is not null then
    if actor_role<>'farmer' then raise exception using errcode='42501',message='Only farmers can start a conversation.'; end if;
    if char_length(subject) not between 3 and 120 then
      raise exception using errcode='22023',message='Enter a subject of 3 to 120 characters.';
    end if;
    insert into cropwatch_private.conversations(id,farmer_id,subject)
    values(p_id,p_actor,subject) on conflict(id) do nothing;
  end if;
  perform 1 from cropwatch_private.conversations where id=p_id for update;
  select * into c from cropwatch_private.conversation_context where id=p_id;
  if c.incident_id is not null then
    -- Case assignment changes lock the report before changing its assignee.
    perform 1 from public.incidents where id=c.incident_id for share;
    select * into c from cropwatch_private.conversation_context where id=p_id;
  end if;
  if c.id is null or not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then
    raise exception using errcode='P0002',message='This conversation is unavailable.';
  end if;
  select * into prior from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_message;
  if found then
    if prior.sender_id=p_actor and prior.body=body and prior.kind=p_kind and prior.photo_id is not distinct from p_photo
      and (p_subject is null or (c.farmer_id=p_actor and c.subject=subject)) then return p_message; end if;
    raise exception using errcode='CW409',message='This message has already been sent. Refresh the conversation.';
  end if;
  if p_subject is not null and (c.farmer_id<>p_actor or exists(
    select 1 from cropwatch_private.conversation_messages where conversation_id=p_id)) then
    raise exception using errcode='CW409',message='This conversation has already been started. Refresh the inbox.';
  end if;
  if p_photo is not null then
    select * into photo from cropwatch_private.staged_media where id=p_photo for update;
    if not found or photo.owner_id<>p_actor or photo.scope_key<>p_message or photo.incident_id is not null
      or photo.content_type<>'image/webp' or photo.committed_at is not null
      or photo.created_at<=now()-interval '14 days'
      or not exists(select 1 from storage.objects where bucket_id='cropwatch-case-media' and name=photo.object_path) then
      raise exception using errcode='CW409',message='The photo could not be attached. Keep it selected and retry.';
    end if;
    update cropwatch_private.staged_media set committed_at=now() where id=p_photo;
  end if;
  insert into cropwatch_private.conversation_messages(id,conversation_id,sender_id,sender_role,kind,body,photo_id)
  values(p_message,p_id,p_actor,actor_role,p_kind,body,p_photo);
  update cropwatch_private.conversations set updated_at=clock_timestamp() where id=p_id;
  if actor_role='farmer' then
    for recipient in select id from public.profiles where active and (
      (role='administrator' and c.technician_id is null) or (role='technician' and id=c.technician_id))
    loop
      perform cropwatch_private.conversation_notice(p_id,recipient,'conversation:'||p_id::text||':'||p_message::text,'New message from a farmer');
    end loop;
  else
    perform cropwatch_private.conversation_notice(p_id,c.farmer_id,'conversation:'||p_id::text||':'||p_message::text,
      case p_kind when 'question' then 'The agriculture office asked for more information'
        when 'update' then 'New update from the agriculture office' else 'New reply from the agriculture office' end);
  end if;
  return p_message;
end;
$$;

create function public.cw_conversation_manage(p_actor uuid,p_id uuid,p_action text,p_value jsonb)
returns void language plpgsql set search_path='' as $$
declare c cropwatch_private.conversation_context%rowtype; target uuid; key uuid;
  crop text:=btrim(coalesce(p_value->>'crop','')); description text:=btrim(coalesce(p_value->>'description',''));
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role='administrator') then
    raise exception using errcode='42501',message='Only administrators can organize conversations.';
  end if;
  perform 1 from cropwatch_private.conversations where id=p_id for update;
  select * into c from cropwatch_private.conversation_context where id=p_id;
  if not found then raise exception using errcode='P0002',message='This conversation is unavailable.'; end if;
  if p_action='assign' then
    if c.incident_id is not null then
      raise exception using errcode='CW409',message='Assign the technician through Case actions for this report.';
    end if;
    target:=(p_value->>'technician_id')::uuid;
    if target is not null and not exists(select 1 from public.profiles where id=target and active and role='technician') then
      raise exception using errcode='22023',message='Choose an active technician.';
    end if;
    if c.technician_id is not distinct from target then return; end if;
    update cropwatch_private.conversations set technician_id=target,updated_at=clock_timestamp() where id=p_id;
    if target is not null then
      perform cropwatch_private.conversation_notice(p_id,target,'conversation-assignment:'||gen_random_uuid()::text,'Conversation assigned to you');
    end if;
  elsif p_action='link' then
    select id into target from public.incidents where farmer_id=c.farmer_id
      and reference_number=upper(btrim(p_value->>'reference_number'));
    if target is null then raise exception using errcode='P0002',message='No report with that reference belongs to this farmer.'; end if;
    if c.incident_id=target then return; end if;
    if c.incident_id is not null or c.draft_key is not null then
      raise exception using errcode='CW409',message='This conversation already has a report or a draft.';
    end if;
    update cropwatch_private.conversations set incident_id=target,technician_id=null,updated_at=clock_timestamp() where id=p_id;
    perform cropwatch_private.conversation_notice(p_id,c.farmer_id,'conversation-link:'||p_id::text,'Report linked to your conversation');
    perform cropwatch_private.conversation_notice(p_id,
      (select technician_id from public.assignments where incident_id=target),
      'conversation-link:'||p_id::text,'Conversation linked to your assigned report');
  elsif p_action='draft' then
    if c.draft_key is not null then return; end if;
    if c.incident_id is not null then
      raise exception using errcode='CW409',message='This conversation already has a report or a draft.';
    end if;
    if char_length(crop) not between 2 and 80 or char_length(description) not between 10 and 2000 then
      raise exception using errcode='22023',message='Enter a crop and describe the observation in 10 to 2,000 characters.';
    end if;
    key:=gen_random_uuid();
    perform public.cw_mobile_write_draft(c.farmer_id,key,0,
      jsonb_build_object('fields',jsonb_build_object('crop',crop,'description',description),'files','[]'::jsonb));
    update cropwatch_private.conversations set draft_key=key,updated_at=clock_timestamp() where id=p_id;
    perform cropwatch_private.conversation_notice(p_id,c.farmer_id,'conversation-draft:'||key::text,'Report draft ready for review');
  else
    raise exception using errcode='22023',message='Choose a valid conversation action.';
  end if;
  insert into public.audit_events(actor_id,action,details) values(p_actor,'conversation_'||p_action,
    jsonb_strip_nulls(jsonb_build_object('conversation_id',p_id,'target_id',target,'draft_key',key)));
end;
$$;

create function public.cw_report_draft(p_actor uuid,p_key uuid)
returns table(submission_key uuid,version integer,snapshot jsonb,report jsonb)
language sql stable set search_path='' as $$
  select d.submission_key,d.version,d.snapshot,null::jsonb
    from cropwatch_private.mobile_report_drafts d
    join public.profiles p on p.id=d.farmer_id and p.active and p.role='farmer'
    where d.farmer_id=p_actor and d.submission_key=p_key
  union all
  select i.submission_key,null,null,jsonb_build_object('id',i.id,'reference_number',i.reference_number)
    from public.incidents i join public.profiles p on p.id=i.farmer_id and p.active and p.role='farmer'
    where i.farmer_id=p_actor and i.submission_key=p_key;
$$;

alter table cropwatch_private.conversations enable row level security;
alter table cropwatch_private.conversation_messages enable row level security;
grant select,insert,update on cropwatch_private.conversations to service_role;
grant select,insert on cropwatch_private.conversation_messages to service_role;
grant select on cropwatch_private.conversation_context to service_role;
grant usage on sequence cropwatch_private.conversation_messages_ordinal_seq to service_role;

revoke all on function cropwatch_private.conversation_visible(uuid,uuid,uuid),
  cropwatch_private.conversation_notice(uuid,uuid,text,text),
  public.cw_conversation_inbox(uuid,uuid,integer),public.cw_conversation_detail(uuid,uuid,uuid),
  public.cw_conversation_photo(uuid,uuid,uuid),public.cw_conversation_message(uuid,uuid,uuid,text,text,text,uuid),
  public.cw_conversation_manage(uuid,uuid,text,jsonb),public.cw_report_draft(uuid,uuid)
  from public,anon,authenticated;
grant execute on function cropwatch_private.conversation_visible(uuid,uuid,uuid),
  cropwatch_private.conversation_notice(uuid,uuid,text,text),
  public.cw_conversation_inbox(uuid,uuid,integer),public.cw_conversation_detail(uuid,uuid,uuid),
  public.cw_conversation_photo(uuid,uuid,uuid),public.cw_conversation_message(uuid,uuid,uuid,text,text,text,uuid),
  public.cw_conversation_manage(uuid,uuid,text,jsonb),public.cw_report_draft(uuid,uuid)
  to service_role;

commit;
