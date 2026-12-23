begin;
-- All item keys include the source thread. A unified inbox can display multiple
-- threads with the same message UUID, and the inbox representative can change.
create table cropwatch_private.personal_pins (
  owner uuid not null references public.profiles(id) on delete cascade,
  kind text not null check(kind in ('message','conversation','notification','report')),
  item uuid not null, thread uuid not null, pinned_at timestamptz not null default clock_timestamp(),
  primary key(owner,kind,thread,item), check(kind='message' or thread=item)
);
create table cropwatch_private.message_reactions (
  thread uuid not null, item uuid not null, actor uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check(emoji in ('👍','❤️','😂','😮','😢','🙏')),
  primary key(thread,item,actor),
  foreign key(thread,item) references cropwatch_private.conversation_messages(conversation_id,id) on delete cascade
);
create index message_reaction_actor on cropwatch_private.message_reactions(actor);
create table cropwatch_private.message_replies (
  thread uuid not null, item uuid not null, source uuid not null, parent uuid not null,
  primary key(thread,item), check((thread,item)<>(source,parent)),
  foreign key(thread,item) references cropwatch_private.conversation_messages(conversation_id,id) on delete cascade,
  foreign key(source,parent) references cropwatch_private.conversation_messages(conversation_id,id) on delete cascade
);
create index message_reply_parent on cropwatch_private.message_replies(source,parent);
alter table cropwatch_private.personal_pins enable row level security;
alter table cropwatch_private.message_reactions enable row level security;
alter table cropwatch_private.message_replies enable row level security;
revoke all on cropwatch_private.personal_pins,cropwatch_private.message_reactions,cropwatch_private.message_replies from public,anon,authenticated;
grant select,insert,update,delete on cropwatch_private.personal_pins,cropwatch_private.message_reactions,cropwatch_private.message_replies to service_role;
grant select on cropwatch_private.personal_pins to authenticated;
create policy own_pins on cropwatch_private.personal_pins for select to authenticated
  using (owner=(select cropwatch_private.active_user_id()));

-- Keep permissions, filters and counts on the original invoker views. Sort before pagination.
create or replace view public.cw_my_reports with (security_invoker=true) as
 select i.*, p.pinned_at from public.incidents i left join cropwatch_private.personal_pins p
 on p.owner=(select cropwatch_private.active_user_id()) and p.kind='report' and p.thread=i.id and p.item=i.id
 where i.id not in (select cropwatch_private.my_folder_ids('report'));
create or replace view public.cw_my_alerts with (security_invoker=true) as
 select n.*, p.pinned_at from public.notifications n left join cropwatch_private.personal_pins p
 on p.owner=(select cropwatch_private.active_user_id()) and p.kind='notification' and p.thread=n.id and p.item=n.id
 where n.id not in (select cropwatch_private.my_folder_ids('notification'))
 and (n.incident_id is null or n.incident_id not in (select cropwatch_private.my_folder_ids('report')))
 and (n.conversation_id is null or n.conversation_id not in (select cropwatch_private.my_folder_ids('conversation')));

create function cropwatch_private.clear_folder_pins() returns trigger language plpgsql set search_path='' as $$
begin
  delete from cropwatch_private.personal_pins where owner=new.owner and thread=new.thread
    and ((kind=new.kind and item=new.item) or (new.kind='conversation' and kind='message'));
  return new;
end;
$$;
create trigger clear_folder_pins after insert on cropwatch_private.personal_folders
 for each row execute function cropwatch_private.clear_folder_pins();

create function cropwatch_private.action_label(a uuid, pg text, k text, i uuid, t uuid)
returns text language sql stable set search_path='' as $$
 select cropwatch_private.folder_label(a,pg,k,i,t)
 where exists(select 1 from public.profiles where id=a and active)
 and not exists(select 1 from cropwatch_private.personal_folders f where f.owner=a and f.thread=t
   and ((f.kind=k and f.item=i) or (k='message' and f.kind='conversation')));
$$;

create function public.cw_personal_pin(p_actor uuid,p_page text,p_kind text,p_item uuid,p_thread uuid,p_pin boolean)
returns jsonb language plpgsql set search_path='' as $$
declare members uuid[]:=array[p_thread];
begin
  if p_kind='message' then
    perform pg_advisory_xact_lock(hashtextextended(p_actor::text||'conversation',0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_kind,0));
  if (p_kind<>'message' and p_thread<>p_item)
    or cropwatch_private.action_label(p_actor,p_page,p_kind,p_item,p_thread) is null then
    raise exception using errcode='P0002',message='Item unavailable.';
  end if;
  if p_kind='conversation' and not p_pin then
    with grouped as materialized (
      select id,person from cropwatch_private.admin_threads(p_actor,p_page)
        where exists(select 1 from public.profiles where id=p_actor and role='administrator')
      union all select id,person from cropwatch_private.participant_threads(p_actor,p_page)
        where p_page is not null and exists(select 1 from public.profiles where id=p_actor and role<>'administrator')
    ) select members||array(select id from grouped where person=(select person from grouped where id=p_thread limit 1)) into members;
  end if;
  if p_pin then
    insert into cropwatch_private.personal_pins(owner,kind,item,thread)
      values(p_actor,p_kind,p_item,p_thread) on conflict do nothing;
  else
    delete from cropwatch_private.personal_pins where owner=p_actor and kind=p_kind and thread=any(members)
      and (kind='conversation' or item=p_item);
  end if;
  return jsonb_build_object('pinned',p_pin);
end;
$$;

create function cropwatch_private.reaction_counts(t uuid,i uuid,a uuid)
returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(r) order by r.emoji),'[]') from (
   select emoji,count(*) as count,bool_or(actor=a) as mine
   from cropwatch_private.message_reactions where thread=t and item=i group by emoji
 ) r;
$$;

create function public.cw_conversation_react(p_actor uuid,p_page text,p_id uuid,p_message uuid,p_emoji text)
returns jsonb language plpgsql set search_path='' as $$
begin
  if cropwatch_private.action_label(p_actor,p_page,'message',p_message,p_id) is null then
    raise exception using errcode='P0002',message='Message unavailable.';
  end if;
  if p_emoji is null then
    delete from cropwatch_private.message_reactions where thread=p_id and item=p_message and actor=p_actor;
  else
    insert into cropwatch_private.message_reactions(thread,item,actor,emoji) values(p_id,p_message,p_actor,p_emoji)
      on conflict(thread,item,actor) do update set emoji=excluded.emoji;
  end if;
  return cropwatch_private.reaction_counts(p_id,p_message,p_actor);
end;
$$;

-- Always run the original authorized read first. Resolve quotes at read time,
-- never copy message text into a reply, a notification or an outbound mirror.
create function public.cw_conversation_chat(p_actor uuid,p_page text,p_mode text,p_id uuid,p_before uuid,p_ordinal bigint)
returns jsonb language plpgsql stable set search_path='' as $$
declare data jsonb; ids uuid[]; messages jsonb; pins jsonb;
begin
  data:=case p_mode
    when 'admin' then public.cw_conversation_admin_messages(p_actor,p_page,p_id,p_before,p_ordinal)
    when 'participant' then public.cw_conversation_participant_messages(p_actor,p_page,p_id,p_before,p_ordinal)
    else public.cw_conversation_messages(p_actor,p_id,p_before) end;
  ids:=array[p_id]||array(select jsonb_array_elements_text(data#>'{conversation,thread_ids}')::uuid);
  with entries as (
    select value as entry,ordinality,coalesce((value->>'conversation_id')::uuid,p_id) as thread,
       (value->>'id')::uuid as item from jsonb_array_elements(data->'messages') with ordinality
  )
  select coalesce(jsonb_agg(e.entry||jsonb_build_object(
    'reactions',cropwatch_private.reaction_counts(e.thread,e.item,p_actor),
    'pinned_at',p.pinned_at,
    'quote',case when r.source=any(ids) then cropwatch_private.action_label(p_actor,p_page,'message',r.parent,r.source) end
  ) order by e.ordinality),'[]') into messages from entries e
  left join cropwatch_private.personal_pins p on p.owner=p_actor and p.kind='message' and p.thread=e.thread and p.item=e.item
  left join cropwatch_private.message_replies r on r.thread=e.thread and r.item=e.item;

  with visible as materialized (
    select thread,item as id,pinned_at,cropwatch_private.action_label(p_actor,p_page,'message',item,thread) as title
    from cropwatch_private.personal_pins where owner=p_actor and kind='message' and thread=any(ids)
  )
  select coalesce(jsonb_agg(to_jsonb(v) order by v.pinned_at desc),'[]') into pins from visible v where title is not null;
  return data||jsonb_build_object('messages',messages,'pins',pins);
end;
$$;

-- The original sender enforces message idempotency, photo ownership, assignment
-- and delivery. Both operations commit together or neither does.
create function public.cw_conversation_reply(p_actor uuid,p_page text,p_mode text,p_person uuid,p_id uuid,
 p_message uuid,p_kind text,p_body text,p_photo uuid,p_turn jsonb,p_source uuid,p_parent uuid)
returns uuid language plpgsql set search_path='' as $$
declare result uuid; grouped boolean:=false;
begin
  if p_source=p_id then grouped:=true;
  elsif p_mode='admin' then
    select exists(select 1 from cropwatch_private.admin_threads(p_actor,p_page)
       where id in(p_source,p_id) group by person having count(distinct id)=2) into grouped;
  elsif p_mode='participant' then
    select exists(select 1 from cropwatch_private.participant_threads(p_actor,p_page)
       where id in(p_source,p_id) group by person having count(distinct id)=2) into grouped;
  end if;
  if not grouped or cropwatch_private.action_label(p_actor,p_page,'message',p_parent,p_source) is null then
    raise exception using errcode='P0002',message='Message unavailable.';
  end if;
  perform 1 from cropwatch_private.conversations where id=p_id for update;
  if exists(select 1 from cropwatch_private.conversation_messages where conversation_id=p_id and id=p_message)
    and not exists(select 1 from cropwatch_private.message_replies where thread=p_id and item=p_message and source=p_source and parent=p_parent) then
    raise exception using errcode='22023',message='Reply already sent. Refresh the conversation.';
  end if;
  result:=case p_mode
    when 'admin' then public.cw_conversation_admin_message(p_actor,p_page,p_person,p_id,p_message,null,p_kind,p_body,p_photo)
    when 'participant' then public.cw_conversation_participant_message(p_actor,p_page,p_id,p_message,null,p_kind,p_body,p_photo,p_turn)
    else public.cw_conversation_message(p_actor,p_id,p_message,null,p_kind,p_body,p_photo) end;
  insert into cropwatch_private.message_replies(thread,item,source,parent)
    values(p_id,p_message,p_source,p_parent) on conflict do nothing;
  return result;
end;
$$;

-- Reuse the single and grouped inbox filters. Pin the person even if the
-- representative thread changes. Preserve preview and unread ordering otherwise.
do $pins$
declare fn regprocedure; src text; pred text:=
 ' (select pin.pinned_at from cropwatch_private.personal_pins pin where pin.owner=p_actor and pin.kind=''conversation'' and pin.thread=';
begin
  for fn in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
    and proname in ('cw_conversation_search','cw_conversation_admin_search','cw_conversation_participant_search')
  loop
    src:=pg_get_functiondef(fn);
    if position('conversation_context c' in src)>0 then
      src:=replace(src,'select c.*,','select c.*,'||pred||'c.id) as pinned_at,');
      src:=replace(src,'order by c.updated_at','order by pinned_at desc nulls last,c.updated_at');
      src:=replace(src,'order by t.updated_at','order by t.pinned_at desc nulls last,t.updated_at');
    else
      src:=replace(src,'select t.*,m.sent_at','select t.*,'||pred||'t.id) as pin_stamp,m.sent_at');
      src:=replace(src,'sum(unread)::int as unread','max(pin_stamp) as pinned_at,sum(unread)::int as unread');
      src:=replace(src,'order by max(sent_at) desc,person','order by pinned_at desc nulls last,max(sent_at) desc,person');
      src:=replace(src,'order by stamp desc,person','order by pinned_at desc nulls last,stamp desc,person');
      src:=replace(src,'order by r.updated_at','order by r.pinned_at desc nulls last,r.updated_at');
      src:=replace(src,'order by g.stamp','order by g.pinned_at desc nulls last,g.stamp');
      src:=replace(src,'to_jsonb(t)-''body''','to_jsonb(t)-''pin_stamp''-''body''');
      src:=replace(src,'''thread_ids'',g.ids','''pinned_at'',g.pinned_at,''thread_ids'',g.ids');
    end if;
    if position('order by pinned_at desc nulls last' in src)=0 or position('personal_pins' in src)=0 then
      raise exception 'Unexpected inbox definition %',fn;
    end if;
    execute src;
  end loop;
end;
$pins$;

revoke all on function cropwatch_private.clear_folder_pins(),cropwatch_private.action_label(uuid,text,text,uuid,uuid),
 cropwatch_private.reaction_counts(uuid,uuid,uuid),public.cw_personal_pin(uuid,text,text,uuid,uuid,boolean),
 public.cw_conversation_react(uuid,text,uuid,uuid,text),public.cw_conversation_chat(uuid,text,text,uuid,uuid,bigint),
 public.cw_conversation_reply(uuid,text,text,uuid,uuid,uuid,text,text,uuid,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function cropwatch_private.action_label(uuid,text,text,uuid,uuid),
 cropwatch_private.reaction_counts(uuid,uuid,uuid),public.cw_personal_pin(uuid,text,text,uuid,uuid,boolean),
 public.cw_conversation_react(uuid,text,uuid,uuid,text),public.cw_conversation_chat(uuid,text,text,uuid,uuid,bigint),
 public.cw_conversation_reply(uuid,text,text,uuid,uuid,uuid,text,text,uuid,jsonb,uuid,uuid) to service_role;
notify pgrst, 'reload schema';
commit;