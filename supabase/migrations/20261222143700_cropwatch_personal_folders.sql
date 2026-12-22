begin;
-- Folder membership is personal. Never delete a case, assignment, attachment or chat
-- from the shared record. Removed items retain only their keys to prevent resurrection.
create table cropwatch_private.personal_folders (
  owner uuid not null references public.profiles(id) on delete cascade,
  kind text not null check(kind in ('report','notification','conversation','message')),
  item uuid not null,
  thread uuid not null,
  folder text not null check(folder in ('archive','trash','removed')),
  batch uuid not null default gen_random_uuid(),
  changed_at timestamptz not null default clock_timestamp(),
  primary key(owner,kind,item,thread),
  check(kind='message' or thread=item)
);
alter table cropwatch_private.personal_folders enable row level security;
revoke all on cropwatch_private.personal_folders from public, anon, authenticated;
grant select,insert,update,delete on cropwatch_private.personal_folders to service_role;
create index personal_folder_order on cropwatch_private.personal_folders(owner,folder,changed_at desc);

-- Check the original object's visibility again on every read and mutation. No cached
-- message text or case titles survive reassignment. Message IDs are local to a thread.
create function cropwatch_private.folder_label(p_actor uuid,p_page text,p_kind text,p_item uuid,p_thread uuid)
returns text language plpgsql stable set search_path='' as $$
declare title text;
begin
  if p_kind='report' then
    select i.reference_number || ' · ' || i.crop into title from public.incidents i
    where i.id=p_item and cropwatch_private.user_reads_case(p_actor,i.id);
  elsif p_kind='notification' then
    select n.title into title from public.notifications n where n.id=p_item and n.recipient_id=p_actor
      and (n.incident_id is null or cropwatch_private.user_reads_case(p_actor,n.incident_id));
  elsif p_kind in ('conversation','message') then
    select coalesce(nullif(c.subject,''),v.farmer_name,'Conversation') into title from cropwatch_private.conversations c
    join cropwatch_private.conversation_context v on v.id=c.id
    where c.id=p_thread and (
      (c.messenger_key is null and cropwatch_private.conversation_visible(p_actor,v.farmer_id,v.technician_id))
      or (c.messenger_key is not null and p_page is not null and (
        exists(select 1 from cropwatch_private.admin_threads(p_actor,p_page) t where t.id=c.id)
        or exists(select 1 from cropwatch_private.participant_threads(p_actor,p_page) t where t.id=c.id))));
    if title is not null and p_kind='message' then
      select case when cropwatch_private.chat_case_access(p_actor,m.assistant_scope)
        then left(coalesce(nullif(m.body,''),'Photo'),96) else 'Message' end into title
      from cropwatch_private.conversation_messages m
      join cropwatch_private.conversations t on t.id=m.conversation_id
      where m.conversation_id=p_thread and m.id=p_item and (t.messenger_key is null or m.linked_owner=p_actor
        or exists(select 1 from public.profiles where id=p_actor and role='administrator' and active));
    end if;
  end if;
  return title;
end;
$$;

create function public.cw_personal_items(p_actor uuid,p_page text,p_folder text,p_offset integer)
returns jsonb language sql stable set search_path='' as $$
  with recent as materialized (
    select batch,kind,item as id,thread,changed_at,cropwatch_private.folder_label(p_actor,p_page,kind,item,thread) as title
    from cropwatch_private.personal_folders where owner=p_actor and folder=p_folder and folder in ('archive','trash')
      and exists(select 1 from public.profiles where id=p_actor and active)
  )
  , visible as (
    select distinct on (batch) batch,kind,id,thread,changed_at,title from recent
    where title is not null order by batch,changed_at desc,id
  )
  select coalesce(jsonb_agg(to_jsonb(t)-'batch' order by t.changed_at desc,t.id,t.thread,t.kind),'[]'::jsonb)
  from (select * from visible order by changed_at desc,id,thread,kind limit 26 offset greatest(p_offset,0)) t;
$$;

create function public.cw_personal_move(p_actor uuid,p_page text,p_kind text,p_item uuid,p_thread uuid,p_from text,p_to text)
returns jsonb language plpgsql set search_path='' as $$
declare cur text; group_id uuid; is_admin boolean;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active)
      or (p_kind<>'message' and p_item<>p_thread)
      or cropwatch_private.folder_label(p_actor,p_page,p_kind,p_item,p_thread) is null then
    raise exception using errcode='P0002',message='Item unavailable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text||p_kind,0));
  select folder,batch into cur,group_id from cropwatch_private.personal_folders
    where owner=p_actor and kind=p_kind and item=p_item and thread=p_thread for update;
  cur:=coalesce(cur,'active');
  if cur is distinct from p_from or not (
    (cur='active' and p_to in ('archive','trash')) or
    (cur='archive' and p_to in ('active','trash')) or
    (cur='trash' and p_to in ('active','removed'))) then
    raise exception using errcode='22023',message='Item has changed. Refresh and try again.';
  end if;
  if p_to='active' then
    delete from cropwatch_private.personal_folders where owner=p_actor and batch=group_id;
  elsif cur<>'active' then
    update cropwatch_private.personal_folders set folder=p_to,changed_at=now()
      where owner=p_actor and batch=group_id;
  else
    group_id:=gen_random_uuid();
    insert into cropwatch_private.personal_folders(owner,kind,item,thread,folder,batch)
      values(p_actor,p_kind,p_item,p_thread,p_to,group_id);
    -- A person in the unified inbox can cover multiple source threads. Freeze
    -- membership now, without reclassifying any separately hidden history.
    if p_kind='conversation' then
      select role='administrator' into is_admin from public.profiles where id=p_actor;
      with members as materialized (
        select id,person from cropwatch_private.admin_threads(p_actor,p_page) where is_admin
        union all
        select id,person from cropwatch_private.participant_threads(p_actor,p_page)
          where not is_admin and p_page is not null
      )
      insert into cropwatch_private.personal_folders(owner,kind,item,thread,folder,batch)
        select p_actor,'conversation',id,id,p_to,group_id from members
        where person=(select person from members where id=p_item limit 1)
        on conflict do nothing;
    end if;
  end if;
  return jsonb_build_object('folder',p_to);
end;
$$;

-- Apply before pagination. Keep the original RLS and the normal receipt lookup intact.
create function cropwatch_private.my_folder_ids(p_kind text)
returns setof uuid language sql stable security definer set search_path='' as $$
  select item from cropwatch_private.personal_folders
  where owner=(select cropwatch_private.active_user_id()) and kind=p_kind;
$$;
create view public.cw_my_reports with (security_invoker=true) as
  select i.* from public.incidents i where i.id not in (select cropwatch_private.my_folder_ids('report'));
create view public.cw_my_alerts with (security_invoker=true) as
  select n.* from public.notifications n where n.id not in (select cropwatch_private.my_folder_ids('notification'))
   and (n.incident_id is null or n.incident_id not in (select cropwatch_private.my_folder_ids('report')))
   and (n.conversation_id is null or n.conversation_id not in (select cropwatch_private.my_folder_ids('conversation')));
revoke all on public.cw_my_reports,public.cw_my_alerts from public,anon,authenticated;
grant select on public.cw_my_reports,public.cw_my_alerts to authenticated;
revoke all on function cropwatch_private.my_folder_ids(text) from public,anon;
grant execute on function cropwatch_private.my_folder_ids(text) to authenticated;
revoke all on function cropwatch_private.folder_label(uuid,text,text,uuid,uuid),
 public.cw_personal_items(uuid,text,text,integer),public.cw_personal_move(uuid,text,text,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function cropwatch_private.folder_label(uuid,text,text,uuid,uuid),
 public.cw_personal_items(uuid,text,text,integer),public.cw_personal_move(uuid,text,text,uuid,uuid,text,text) to service_role;

-- Keep dashboard counts and the map consistent with the personal report list.
do $reports$
declare fn regprocedure; source text;
begin
  foreach fn in array array[
    'public.cw_dashboard_summary()'::regprocedure,
    'public.cw_monitoring(text,text,text,text)'::regprocedure
  ] loop
    source:=pg_get_functiondef(fn);
    if position('from public.incidents' in source)=0 then
      raise exception 'Unexpected reports definition %',fn;
    end if;
    execute replace(source,'from public.incidents','from public.cw_my_reports');
  end loop;
end;
$reports$;

-- Filter before selecting the last message for previews and before slicing history.
create function cropwatch_private.visible_mail(p_actor uuid)
returns setof cropwatch_private.conversation_messages language sql stable set search_path='' as $$
  select m.* from cropwatch_private.conversation_messages m
  where not exists (select 1 from cropwatch_private.personal_folders f where f.owner=p_actor
    and f.thread=m.conversation_id and (f.kind='conversation' or (f.kind='message' and f.item=m.id)));
$$;
revoke all on function cropwatch_private.visible_mail(uuid) from public,anon,authenticated;
grant execute on function cropwatch_private.visible_mail(uuid) to service_role;


-- Apply the same visibility rule to the existing single and grouped inboxes.
-- Preserve prior migrations' message direction, scope checks and receipt logic.
do $folders$
declare fn regprocedure; source text; updated text;
begin
  foreach fn in array array[
    'public.cw_conversation_detail(uuid,uuid,uuid)'::regprocedure,
    'public.cw_conversation_photo(uuid,uuid,uuid)'::regprocedure,
    'public.cw_conversation_search(uuid,uuid,integer,text,text)'::regprocedure,
    'public.cw_conversation_admin_search(uuid,text,uuid,integer,text,text)'::regprocedure,
    'public.cw_conversation_admin_messages(uuid,text,uuid,uuid,bigint)'::regprocedure,
    'public.cw_conversation_admin_media(uuid,text,uuid,uuid)'::regprocedure,
    'public.cw_conversation_participant_search(uuid,text,uuid,integer,text,text)'::regprocedure,
    'public.cw_conversation_participant_messages(uuid,text,uuid,uuid,bigint)'::regprocedure,
    'public.cw_conversation_participant_media(uuid,text,uuid,uuid)'::regprocedure
  ] loop
    source:=pg_get_functiondef(fn);
    updated:=replace(source,'cropwatch_private.conversation_messages','cropwatch_private.visible_mail(p_actor)');
    if source=updated then raise exception 'Unexpected conversation definition %',fn; end if;
    if fn='public.cw_conversation_search(uuid,uuid,integer,text,text)'::regprocedure then
      updated:=replace(updated,'where cropwatch_private.conversation_visible',
        'where not exists(select 1 from cropwatch_private.personal_folders f where f.owner=p_actor and f.kind=''conversation'' and f.item=c.id)
        and cropwatch_private.conversation_visible');
    elsif fn='public.cw_conversation_participant_search(uuid,text,uuid,integer,text,text)'::regprocedure then
      updated:=replace(updated,') m on true',') m on true
        where not exists(select 1 from cropwatch_private.personal_folders f where f.owner=p_actor and f.kind=''conversation'' and f.item=t.id)');
    elsif fn in ('public.cw_conversation_detail(uuid,uuid,uuid)'::regprocedure,
          'public.cw_conversation_admin_messages(uuid,text,uuid,uuid,bigint)'::regprocedure,
          'public.cw_conversation_participant_messages(uuid,text,uuid,uuid,bigint)'::regprocedure) then
      updated:=replace(updated,E'begin\n',E'begin\n  if exists(select 1 from cropwatch_private.personal_folders f
        where f.owner=p_actor and f.kind=''conversation'' and f.item=p_id) then
        raise exception using errcode=''P0002'',message=''This conversation is unavailable.'';
      end if;\n');
    end if;
    if updated=source then raise exception 'Failed to apply personal folders to %',fn; end if;
    execute updated;
  end loop;
end;
$folders$;
commit;
