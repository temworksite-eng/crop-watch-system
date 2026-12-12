begin;

-- Keep staff uploads bound to the authorized thread as well as the message key.
-- Farmer drafts and case attachments continue to use the original staging signature.
alter table cropwatch_private.staged_media add column conversation_id uuid;

create function public.cw_stage_media(p_actor uuid,p_scope uuid,p_incident uuid,p_digest text,p_name text,p_type text,p_size integer,p_duration double precision,
  p_conversation uuid)
returns setof cropwatch_private.staged_media language plpgsql set search_path = '' as $$
declare existing cropwatch_private.staged_media%rowtype; actor_role text; path text; n integer; bytes bigint;
begin
  perform cropwatch_private.require_contact(p_actor);
  select role into actor_role from public.profiles where id=p_actor and active;
  if p_scope is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or p_name is null or char_length(p_name) not between 1 and 120
    or p_type not in('image/webp','video/mp4','video/webm') or p_size is null or p_size not between 1 and 20971520
    or (p_type='image/webp' and (p_size>5242880 or p_duration is not null))
    or (p_type<>'image/webp' and (p_duration is null or p_duration<=0 or p_duration>180)) then
    raise exception using errcode='22023',message='Choose a supported image or video within the upload limits.';
  end if;
  if p_conversation is not null then
    if p_incident is not null or p_type<>'image/webp' or actor_role not in ('administrator','technician')
      or not exists(select 1 from cropwatch_private.conversation_context c where c.id=p_conversation
        and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)) then
      raise exception using errcode='42501',message='You cannot attach a photo to this conversation.';
    end if;
  elsif p_incident is null then
    if actor_role<>'farmer' then raise exception using errcode='42501',message='Only Farmers can prepare report attachments.'; end if;
    if exists(select 1 from public.incidents where farmer_id=p_actor and submission_key=p_scope) then
      raise exception using errcode='CW409',message='This report is already saved. Open My Reports.';
    end if;
  elsif not exists(select 1 from public.incidents i where i.id=p_incident and
    (actor_role='administrator' or (actor_role='technician' and exists(select 1 from public.assignments a where a.incident_id=i.id and a.technician_id=p_actor))
      or (actor_role='farmer' and i.farmer_id=p_actor and i.status='Needs More Information'))) then
    raise exception using errcode='42501',message='You cannot attach files to this case.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_scope::text,0));
  select * into existing from cropwatch_private.staged_media where owner_id=p_actor and scope_key=p_scope and digest=p_digest;
  if found then
    if existing.conversation_id is distinct from p_conversation
      or existing.incident_id is distinct from p_incident or existing.content_type<>p_type or existing.size_bytes<>p_size or existing.committed_at is not null or existing.created_at<=now()-interval '14 days' then
      raise exception using errcode='CW409',message='This attachment belongs to a saved action or a different case.';
    end if;
    return next existing; return;
  end if;
  select count(*),coalesce(sum(size_bytes),0) into n,bytes from cropwatch_private.staged_media where owner_id=p_actor and scope_key=p_scope;
  if n>=6 or bytes+p_size>41943040 then raise exception using errcode='22023',message='Attach up to 6 files with a combined size of 40 MB.'; end if;
  path:=p_actor::text||'/'||p_scope::text||'/'||p_digest||case p_type when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' else '.webm' end;
  insert into cropwatch_private.staged_media(owner_id,scope_key,incident_id,conversation_id,object_path,digest,original_name,content_type,size_bytes,duration_seconds)
    values(p_actor,p_scope,p_incident,p_conversation,path,p_digest,p_name,p_type,p_size,p_duration) returning * into existing;
  return next existing;
end;
$$;

revoke all on function public.cw_stage_media(uuid,uuid,uuid,text,text,text,integer,double precision,uuid)
  from public,anon,authenticated;
grant execute on function public.cw_stage_media(uuid,uuid,uuid,text,text,text,integer,double precision,uuid)
  to service_role;

create or replace function public.cw_stage_media(p_actor uuid,p_scope uuid,p_incident uuid,p_digest text,
  p_name text,p_type text,p_size integer,p_duration double precision)
returns setof cropwatch_private.staged_media language sql set search_path='' as $$
  select * from public.cw_stage_media(p_actor,p_scope,p_incident,p_digest,p_name,p_type,p_size,p_duration,null);
$$;

create or replace function public.cw_conversation_message(p_actor uuid,p_id uuid,p_message uuid,p_subject text,p_kind text,p_body text,p_photo uuid)
returns uuid language plpgsql set search_path='' as $$
declare c cropwatch_private.conversation_context%rowtype; prior cropwatch_private.conversation_messages%rowtype;
  actor_role text; recipient uuid; photo cropwatch_private.staged_media%rowtype; subject text:=btrim(p_subject);
  body text:=btrim(coalesce(p_body,''));
begin
  select role into actor_role from public.profiles where id=p_actor and active;
  if not found then raise exception using errcode='42501',message='Your account cannot send messages.'; end if;
  if p_id is null or p_message is null or p_kind is null or p_kind not in ('message','question','update')
    or (actor_role='farmer' and p_kind<>'message')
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
      or (actor_role<>'farmer' and photo.conversation_id is distinct from p_id)
      or (actor_role='farmer' and photo.conversation_id is not null)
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

-- Never put private photo URLs into Messenger notices.
create or replace function cropwatch_private.messenger_conversation_outbound()
returns trigger language plpgsql set search_path='' as $$
declare target record;
begin
  if new.sender_role not in ('administrator','technician') then return new; end if;
  for target in
    select m.page_id,m.psid,m.profile_id from cropwatch_private.messenger_contacts m
    join cropwatch_private.conversations c on c.farmer_id=m.profile_id
    where c.id=new.conversation_id
  loop
    perform cropwatch_private.messenger_enqueue(target.page_id,target.psid,'conversation:'||new.conversation_id||':'||new.id,
      case new.kind when 'question' then 'CropWatch demo · Office request: '
        when 'update' then 'CropWatch demo · Office update: ' else 'CropWatch demo · Office reply: ' end
        ||case when new.photo_id is null then '' else '[Photo in CropWatch] ' end||left(new.body,1450)
        ||E'\nChoose Reply here to select this conversation.',
      jsonb_build_array(cropwatch_private.messenger_choice('Reply here','thread:'||new.conversation_id)),
      '/conversations?id='||new.conversation_id,target.profile_id,'farmer',new.conversation_id);
  end loop;
  return new;
end
$$;

notify pgrst,'reload schema';
commit;
