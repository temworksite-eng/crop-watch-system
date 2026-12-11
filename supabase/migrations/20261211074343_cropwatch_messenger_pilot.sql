begin;

create table cropwatch_private.messenger_contacts (
  page_id text not null,
  psid text not null,
  profile_id uuid references public.profiles(id) on delete cascade,
  thread_id uuid references cropwatch_private.conversations(id) on delete set null,
  last_message_at timestamptz not null,
  draft_crop text,
  draft_description text,
  reply_kind text not null default 'message' check (reply_kind in ('message','question','update')),
  primary key (page_id,psid),
  unique (page_id,profile_id)
);

create table cropwatch_private.messenger_link_codes (
  id uuid primary key default gen_random_uuid(),
  page_id text not null,
  psid text not null,
  token_hash text not null unique,
  profile_id uuid references public.profiles(id) on delete cascade,
  thread_id uuid references cropwatch_private.conversations(id) on delete set null,
  import_text boolean not null default false,
  expires_at timestamptz not null default (now()+interval '15 minutes'),
  used_at timestamptz,
  foreign key (page_id,psid) references cropwatch_private.messenger_contacts on delete cascade
);

create table cropwatch_private.messenger_inbound (
  page_id text not null,
  external_id text not null,
  psid text not null,
  at timestamptz not null,
  pending_text text,
  message_id uuid not null default gen_random_uuid(),
  primary key (page_id,external_id),
  foreign key (page_id,psid) references cropwatch_private.messenger_contacts on delete cascade
);
create index cw_messenger_pending_text on cropwatch_private.messenger_inbound(page_id,psid,at) where pending_text is not null;

create table cropwatch_private.messenger_outbound (
  id bigint generated always as identity primary key,
  page_id text not null,
  psid text not null,
  event_key text not null,
  content jsonb not null,
  -- Consent and role are rechecked immediately before claiming an account-specific send.
  profile_id uuid,
  required_role text,
  thread_id uuid references cropwatch_private.conversations(id) on delete cascade,
  notice_id uuid references public.notifications(id) on delete cascade,
  state text not null default 'pending' check (state in ('pending','sending','sent','delivered','read','restricted','failed','uncertain')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  sent_at timestamptz,
  external_id text,
  unique (page_id,psid,event_key),
  foreign key (page_id,psid) references cropwatch_private.messenger_contacts on delete cascade
);
create index cw_messenger_queue on cropwatch_private.messenger_outbound(page_id,state,available_at,id);
create index cw_messenger_receipt on cropwatch_private.messenger_outbound(page_id,psid,external_id);

alter table cropwatch_private.messenger_contacts enable row level security;
alter table cropwatch_private.messenger_link_codes enable row level security;
alter table cropwatch_private.messenger_inbound enable row level security;
alter table cropwatch_private.messenger_outbound enable row level security;
grant select,insert,update,delete on cropwatch_private.messenger_contacts,cropwatch_private.messenger_link_codes,
  cropwatch_private.messenger_inbound,cropwatch_private.messenger_outbound to service_role;
grant usage on sequence cropwatch_private.messenger_outbound_id_seq to service_role;

create function cropwatch_private.messenger_choice(p_title text,p_payload text)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('content_type','text','title',left(p_title,20),'payload',p_payload)
$$;

create function cropwatch_private.messenger_enqueue(
  p_page text,p_psid text,p_key text,p_text text,p_choices jsonb default '[]',p_path text default null,
  p_profile uuid default null,p_role text default null,p_thread uuid default null,p_notice uuid default null)
returns void language sql set search_path='' as $$
  insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role,thread_id,notice_id)
  values(p_page,p_psid,p_key,jsonb_strip_nulls(jsonb_build_object(
    'text',left(p_text,1650),'quick_replies',case when p_choices<>'[]'::jsonb then p_choices end,'path',p_path)),
    p_profile,p_role,p_thread,p_notice)
  on conflict(page_id,psid,event_key) do nothing;
$$;

create function public.cw_messenger_status(p_page text,p_actor uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from cropwatch_private.messenger_contacts c join public.profiles p on p.id=c.profile_id
    where c.page_id=p_page and c.profile_id=p_actor and p.active)
$$;

create function public.cw_messenger_consent(p_page text,p_actor uuid,p_token text,p_import boolean,p_thread uuid default null)
returns boolean language plpgsql set search_path='' as $$
declare code cropwatch_private.messenger_link_codes%rowtype; display_name text; role_name text;
begin
  select full_name,role into display_name,role_name from public.profiles where id=p_actor and active;
  if not found then return false; end if;
  select * into code from cropwatch_private.messenger_link_codes
    where page_id=p_page and token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex');
  if not found or code.expires_at<=now() or code.used_at is not null then return false; end if;
  if p_thread is not null then
    perform public.cw_conversation_detail(p_actor,p_thread,null);
  end if;
  perform 1 from cropwatch_private.messenger_contacts
    where page_id=p_page and psid=code.psid and profile_id is null for no key update;
  if not found then return false; end if;
  update cropwatch_private.messenger_link_codes set profile_id=p_actor,thread_id=p_thread,
    import_text=coalesce(p_import,false) and role_name='farmer'
    where id=code.id and profile_id is null and used_at is null and expires_at>now();
  if not found then return false; end if;
  perform cropwatch_private.messenger_enqueue(p_page,code.psid,'consent:'||code.id,
    'CropWatch demo: link this Messenger chat to '||left(display_name,100)||'? Confirm only if you just signed in to that account.',
    jsonb_build_array(cropwatch_private.messenger_choice('Confirm link','confirm:'||code.id)));
  return true;
end
$$;

create function public.cw_messenger_unlink(p_page text,p_actor uuid)
returns boolean language plpgsql set search_path='' as $$
declare who text;
begin
  update cropwatch_private.messenger_contacts set profile_id=null,thread_id=null,draft_crop=null,
    draft_description=null,reply_kind='message' where page_id=p_page and profile_id=p_actor returning psid into who;
  if not found then return false; end if;
  update cropwatch_private.messenger_link_codes set used_at=now() where page_id=p_page and psid=who and used_at is null;
  update cropwatch_private.messenger_inbound set pending_text=null where page_id=p_page and psid=who and pending_text is not null;
  update cropwatch_private.messenger_outbound set state='restricted',content='{}'
    where page_id=p_page and psid=who and state='pending';
  insert into public.audit_events(actor_id,action,details) values(p_actor,'messenger_unlink',jsonb_build_object('channel','messenger'));
  return true;
end
$$;

create function public.cw_messenger_receive(
  p_page text,p_psid text,p_event text,p_at timestamptz,p_action text,p_text text,p_offer text)
returns boolean language plpgsql set search_path='' as $$
declare c cropwatch_private.messenger_contacts%rowtype; code cropwatch_private.messenger_link_codes%rowtype;
  prior cropwatch_private.messenger_inbound%rowtype; saved record; message_key uuid; thread uuid;
  role_name text; draft_key uuid; body text:=btrim(coalesce(p_text,''));
  reply text; choices jsonb:='[]'; jump text; selected text;
begin
  if p_page !~ '^[0-9]{1,32}$' or p_psid !~ '^[0-9]{1,32}$' or p_page=p_psid
      or char_length(p_event) not between 1 and 300
      or p_at < now()-interval '24 hours' or p_at>now()+interval '5 minutes' then return false; end if;
  insert into cropwatch_private.messenger_contacts(page_id,psid,last_message_at)
    values(p_page,p_psid,least(now(),p_at)) on conflict(page_id,psid) do nothing;
  select * into c from cropwatch_private.messenger_contacts where page_id=p_page and psid=p_psid for no key update;
  insert into cropwatch_private.messenger_inbound(page_id,external_id,psid,at)
    values(p_page,p_event,p_psid,p_at) on conflict(page_id,external_id) do nothing returning message_id into message_key;
  if not found then return false; end if;
  update cropwatch_private.messenger_contacts set last_message_at=greatest(last_message_at,least(now(),p_at))
    where page_id=p_page and psid=p_psid;
  select role into role_name from public.profiles where id=c.profile_id and active;

  if p_action='unlink' and c.profile_id is not null then
    perform public.cw_messenger_unlink(p_page,c.profile_id);
    reply:='Messenger was disconnected. Your existing CropWatch conversation stays in CropWatch.';
    c.profile_id:=null; role_name:=null;
  elsif p_action like 'confirm:%' and c.profile_id is null then
    selected:=substring(p_action from 9);
    if selected ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
      select l.* into code from cropwatch_private.messenger_link_codes l
        join public.profiles p on l.profile_id=p.id and p.active
        where l.id=selected::uuid and l.page_id=p_page and l.psid=p_psid
          and l.expires_at>now() and l.used_at is null for update of l;
    end if;
    if code.id is null then
      reply:='This link expired or is unavailable. Ask for a new link.';
      choices:=jsonb_build_array(cropwatch_private.messenger_choice('Get link','menu'));
    else
      perform pg_advisory_xact_lock(hashtextextended(p_page||':'||code.profile_id::text,0));
      if exists(select 1 from cropwatch_private.messenger_contacts where page_id=p_page and profile_id=code.profile_id) then
        reply:='This CropWatch account already has a Messenger connection. Disconnect it in CropWatch before linking this chat.';
      else
        select role into role_name from public.profiles where id=code.profile_id and active;
        c.profile_id:=code.profile_id;
        thread:=code.thread_id;
        if thread is not null and not exists(select 1 from cropwatch_private.conversation_context v
          where v.id=thread and cropwatch_private.conversation_visible(c.profile_id,v.farmer_id,v.technician_id)) then
          thread:=null;
        end if;
        if code.import_text and role_name='farmer' and exists(select 1 from public.account_preferences
          where profile_id=c.profile_id and cropwatch_private.normalized_phone(phone) is not null) then
          for prior in select * from (select i.* from cropwatch_private.messenger_inbound i
            where i.page_id=p_page and i.psid=p_psid and i.pending_text is not null and i.at>now()-interval '24 hours'
            order by i.at desc,i.external_id desc limit 10) pending order by pending.at,pending.external_id loop
            if thread is null then
              thread:=gen_random_uuid();
              perform public.cw_conversation_message(c.profile_id,thread,prior.message_id,'Messenger conversation','message',prior.pending_text,null);
            else
              perform public.cw_conversation_message(c.profile_id,thread,prior.message_id,null,'message',prior.pending_text,null);
            end if;
          end loop;
        end if;
        update cropwatch_private.messenger_inbound set pending_text=null
          where page_id=p_page and psid=p_psid and pending_text is not null;
        update cropwatch_private.messenger_contacts set profile_id=code.profile_id,thread_id=thread where page_id=p_page and psid=p_psid;
        update cropwatch_private.messenger_link_codes set used_at=now() where page_id=p_page and psid=p_psid and used_at is null;
        insert into public.audit_events(actor_id,action,details)
          values(code.profile_id,'messenger_link',jsonb_build_object('channel','messenger'));
        reply:='CropWatch demo: Messenger is connected. Choose an action to continue.';
      end if;
    end if;
  elsif role_name is null then
    if p_action='text' and char_length(body) between 1 and 2000 then
      update cropwatch_private.messenger_inbound set pending_text=body where page_id=p_page and external_id=p_event;
      update cropwatch_private.messenger_inbound set pending_text=null
        where page_id=p_page and external_id in (
          select i.external_id from cropwatch_private.messenger_inbound i
          where i.page_id=p_page and i.psid=p_psid and i.pending_text is not null
          order by i.at desc,i.external_id desc offset 10
        );
    end if;
    if c.profile_id is null and p_offer ~ '^[a-f0-9]{64}$' and (p_action='menu' or not exists(
      select 1 from cropwatch_private.messenger_link_codes where page_id=p_page and psid=p_psid
        and expires_at>now() and used_at is null)) then
      update cropwatch_private.messenger_link_codes set used_at=now() where page_id=p_page and psid=p_psid
        and used_at is null;
      insert into cropwatch_private.messenger_link_codes(page_id,psid,token_hash)
        values(p_page,p_psid,encode(sha256(convert_to(p_offer,'UTF8')),'hex'));
      reply:='Welcome to the CropWatch demonstration. Use the link to sign in or register. Share only practice data in this chat.';
      jump:='/messenger/link#link='||p_offer;
    else
      return true;
    end if;
  elsif p_action='threads' then
    choices:='[]';
    for saved in select * from public.cw_conversation_inbox(c.profile_id,null,0) limit 8 loop
      choices:=choices||jsonb_build_array(cropwatch_private.messenger_choice(saved.subject,'thread:'||saved.id));
    end loop;
    reply:=case when choices='[]'::jsonb then 'You have no available conversations.' else 'Choose a conversation before typing a reply.' end;
    jump:='/conversations';
  elsif p_action like 'thread:%' then
    selected:=substring(p_action from 8);
    if selected ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
      select v.id into thread from cropwatch_private.conversation_context v where v.id=selected::uuid
        and cropwatch_private.conversation_visible(c.profile_id,v.farmer_id,v.technician_id);
    end if;
    if thread is null then
      update cropwatch_private.messenger_contacts set thread_id=null,reply_kind='message' where page_id=p_page and psid=p_psid;
      reply:='This conversation is unavailable.';
    else
      update cropwatch_private.messenger_contacts set thread_id=thread,reply_kind='message',draft_crop=null,draft_description=null
        where page_id=p_page and psid=p_psid;
      reply:='Conversation selected. Type your message here.';
      jump:='/conversations?id='||thread;
      if role_name<>'farmer' then
        choices:=jsonb_build_array(cropwatch_private.messenger_choice('Ask for more info','question'),
          cropwatch_private.messenger_choice('Farmer update','update'));
      end if;
    end if;
  elsif p_action='reports' then
    select string_agg(i.reference_number||' · '||i.status,E'\n') into reply from (
      select report.reference_number,report.status from public.incidents report
      where (role_name='farmer' and report.farmer_id=c.profile_id)
        or (role_name='administrator' and report.status='Submitted')
        or (role_name='technician' and exists(select 1 from public.assignments a
          where a.incident_id=report.id and a.technician_id=c.profile_id))
      order by report.updated_at desc,report.id desc limit 5) i;
    reply:=coalesce(reply,'There are no reports in this queue.');
    jump:=case role_name when 'farmer' then '/farmer/reports' when 'technician' then '/technician/reports'
      else '/administrator/reports?status=Submitted' end;
  elsif p_action='knowledge' then
    reply:='Open the CropWatch Knowledge Center for crop resources.'; jump:='/knowledge';
  elsif p_action='report' and role_name='farmer' then
    update cropwatch_private.messenger_contacts set draft_crop='',draft_description=null where page_id=p_page and psid=p_psid;
    reply:='Let’s start a report draft. Which crop is affected?';
    choices:=jsonb_build_array(cropwatch_private.messenger_choice('Cancel draft','cancel'));
  elsif p_action='cancel' and role_name='farmer' then
    update cropwatch_private.messenger_contacts set draft_crop=null,draft_description=null where page_id=p_page and psid=p_psid;
    reply:='The Messenger draft was canceled.';
  elsif p_action='save-draft' and role_name='farmer' and c.draft_description is not null then
    draft_key:=gen_random_uuid();
    perform public.cw_mobile_write_draft(c.profile_id,draft_key,0,jsonb_build_object('fields',
      jsonb_build_object('crop',c.draft_crop,'description',c.draft_description),'files','[]'::jsonb));
    update cropwatch_private.messenger_contacts set draft_crop=null,draft_description=null where page_id=p_page and psid=p_psid;
    reply:='Draft saved. Open CropWatch to confirm the date and barangay, add evidence and submit.';
    jump:='/farmer/report?draft='||draft_key;
  elsif p_action in ('question','update') and role_name in ('technician','administrator') and c.thread_id is not null then
    update cropwatch_private.messenger_contacts set reply_kind=p_action where page_id=p_page and psid=p_psid;
    reply:=case p_action when 'question' then 'Type your request for more information.' else 'Type your update for the farmer.' end;
  elsif p_action='attachment' then
    reply:='Open CropWatch to attach photos, videos or other supported evidence.';
    jump:=case when c.thread_id is not null then '/conversations?id='||c.thread_id
      when role_name='farmer' then '/farmer/report' else '/conversations' end;
  elsif p_action='text' and role_name='farmer' and c.draft_crop is not null then
    if c.draft_crop='' then
      if char_length(body) between 2 and 80 then
        update cropwatch_private.messenger_contacts set draft_crop=body where page_id=p_page and psid=p_psid;
        reply:='What did you observe? Describe which parts of the plant are affected.';
      else reply:='Enter a crop name of 2 to 80 characters.'; end if;
      choices:=jsonb_build_array(cropwatch_private.messenger_choice('Cancel draft','cancel'));
    else
      if char_length(body) between 10 and 2000 then
        update cropwatch_private.messenger_contacts set draft_description=body where page_id=p_page and psid=p_psid;
        reply:='Save the draft for '||c.draft_crop||'? You can review it before submitting.';
        choices:=jsonb_build_array(cropwatch_private.messenger_choice('Save draft','save-draft'),
          cropwatch_private.messenger_choice('Cancel draft','cancel'));
      else reply:='Describe the observation in 10 to 2,000 characters.'; end if;
    end if;
  elsif p_action='text' then
    thread:=c.thread_id;
    if not exists(select 1 from public.account_preferences where profile_id=c.profile_id and cropwatch_private.normalized_phone(phone) is not null) then
      reply:='Add a contact number in CropWatch before sending a conversation message.'; jump:='/profile?required=phone';
    elsif char_length(body) not between 1 and 2000 then
      reply:='Enter a message of up to 2,000 characters.';
    elsif thread is null and role_name<>'farmer' then
      reply:='Choose an authorized conversation before sending a message.';
      choices:=jsonb_build_array(cropwatch_private.messenger_choice('Conversations','threads'));
    else
      begin
        perform public.cw_conversation_message(c.profile_id,coalesce(thread,message_key),message_key,
          case when thread is null then 'Messenger conversation' end,c.reply_kind,body,null);
        thread:=coalesce(thread,message_key);
        update cropwatch_private.messenger_contacts set thread_id=thread,reply_kind='message' where page_id=p_page and psid=p_psid;
        reply:='Message saved in CropWatch.';
        jump:='/conversations?id='||thread;
      exception when no_data_found or insufficient_privilege then
        thread:=null;
        update cropwatch_private.messenger_contacts set thread_id=null,reply_kind='message' where page_id=p_page and psid=p_psid;
        reply:='This conversation is unavailable. Choose another conversation.';
        choices:=jsonb_build_array(cropwatch_private.messenger_choice('Conversations','threads'));
      end;
    end if;
  else
    reply:='CropWatch demonstration. Choose an action or open CropWatch for details.';
  end if;

  if choices='[]'::jsonb and role_name is not null then
    choices:=jsonb_build_array(cropwatch_private.messenger_choice('Conversations','threads'),
      cropwatch_private.messenger_choice(case role_name when 'farmer' then 'My reports' when 'technician' then 'Assignments' else 'New reports' end,'reports'),
      cropwatch_private.messenger_choice('Knowledge Center','knowledge'),
      cropwatch_private.messenger_choice('Disconnect','unlink'));
    if role_name='farmer' then choices:=choices||jsonb_build_array(cropwatch_private.messenger_choice('Report a problem','report')); end if;
  end if;
  if reply is not null then
    perform cropwatch_private.messenger_enqueue(p_page,p_psid,'event:'||p_event,reply,choices,jump,c.profile_id,role_name,
      case when p_action='text' or p_action like 'thread:%' then thread end);
  end if;
  return true;
end
$$;

create function cropwatch_private.messenger_conversation_outbound()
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
        when 'update' then 'CropWatch demo · Office update: ' else 'CropWatch demo · Office reply: ' end||left(new.body,1450)
        ||E'\nChoose Reply here to select this conversation.',
      jsonb_build_array(cropwatch_private.messenger_choice('Reply here','thread:'||new.conversation_id)),
      '/conversations?id='||new.conversation_id,target.profile_id,'farmer',new.conversation_id);
  end loop;
  return new;
end
$$;
create trigger cw_messenger_conversation_outbound after insert on cropwatch_private.conversation_messages
  for each row execute function cropwatch_private.messenger_conversation_outbound();

-- Send fixed labels for approved inbox notices. Staff-only details stay in CropWatch.
create function cropwatch_private.messenger_notice_outbound()
returns trigger language plpgsql set search_path='' as $$
declare contact record; label text;
begin
  if new.incident_id is null then return new; end if;
  for contact in
    select m.page_id,m.psid,p.id,p.role
    from cropwatch_private.messenger_contacts m
    join public.profiles p on p.id=m.profile_id and p.active
    left join public.account_preferences prefs on prefs.profile_id=p.id
    where p.id=new.recipient_id and coalesce(prefs.case_updates,true)
  loop
    label:=case
      when contact.role='administrator' and new.event_type='report_submitted' then 'New incident to review.'
      when contact.role='technician' and new.event_type in ('case_assigned','case_reassigned') then 'A case was assigned to you.'
      when contact.role='farmer' and new.event_type='information_requested' then 'The agriculture office requested more information.'
      when contact.role='farmer' and new.event_type in ('case_status','farmer_update','case_action','case_assigned') then 'One of your reports has an update.'
    end;
    if label is not null then
      perform cropwatch_private.messenger_enqueue(contact.page_id,contact.psid,'notice:'||new.id,
        'CropWatch demo · '||label||' Sign in for details.','[]','/notifications/open/'||new.id,
        contact.id,contact.role,null,new.id);
    end if;
  end loop;
  return new;
end
$$;
create trigger cw_messenger_notice_outbound after insert on public.notifications
  for each row execute function cropwatch_private.messenger_notice_outbound();

create function public.cw_messenger_claim(p_page text)
returns table(id bigint,psid text,content jsonb) language plpgsql set search_path='' as $$
begin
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

create function public.cw_messenger_finish(p_page text,p_id bigint,p_state text,p_external text,p_retry_seconds integer)
returns void language sql set search_path='' as $$
  update cropwatch_private.messenger_outbound o set
    state=case when p_state='retry' then (case when o.attempts<3 then 'pending' else 'failed' end) else p_state end,
    external_id=p_external,sent_at=case when p_state='sent' then now() end,lease_until=null,
    available_at=now()+make_interval(secs=>least(1800,greatest(10,p_retry_seconds))),
    content=case when p_state='retry' and o.attempts<3 then o.content else '{}'::jsonb end
  where o.page_id=p_page and o.id=p_id and o.state='sending'
    and p_state in ('retry','sent','failed','uncertain','restricted')
$$;

create function public.cw_messenger_receipt(p_page text,p_psid text,p_ids text[],p_read_before timestamptz)
returns void language sql set search_path='' as $$
  update cropwatch_private.messenger_outbound set state=case when p_read_before is null then 'delivered' else 'read' end
  where page_id=p_page and psid=p_psid and state in ('sent','delivered') and
    (case when p_read_before is null then external_id=any(p_ids) else sent_at<=p_read_before end)
$$;

revoke all on function
  cropwatch_private.messenger_choice(text,text),cropwatch_private.messenger_enqueue(text,text,text,text,jsonb,text,uuid,text,uuid,uuid),
  cropwatch_private.messenger_conversation_outbound(),cropwatch_private.messenger_notice_outbound(),public.cw_messenger_status(text,uuid),
  public.cw_messenger_consent(text,uuid,text,boolean,uuid),public.cw_messenger_unlink(text,uuid),
  public.cw_messenger_receive(text,text,text,timestamptz,text,text,text),public.cw_messenger_claim(text),
  public.cw_messenger_finish(text,bigint,text,text,integer),public.cw_messenger_receipt(text,text,text[],timestamptz)
  from public,anon,authenticated;
grant execute on function
  cropwatch_private.messenger_choice(text,text),cropwatch_private.messenger_enqueue(text,text,text,text,jsonb,text,uuid,text,uuid,uuid),
  cropwatch_private.messenger_conversation_outbound(),cropwatch_private.messenger_notice_outbound(),public.cw_messenger_status(text,uuid),
  public.cw_messenger_consent(text,uuid,text,boolean,uuid),public.cw_messenger_unlink(text,uuid),
  public.cw_messenger_receive(text,text,text,timestamptz,text,text,text),public.cw_messenger_claim(text),
  public.cw_messenger_finish(text,bigint,text,text,integer),public.cw_messenger_receipt(text,text,text[],timestamptz)
  to service_role;

commit;
