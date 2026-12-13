-- Only new mirrors change. Original messages and queued sends stay intact.
-- Keep the role, case and response action on a case partner's copy.
create or replace function cropwatch_private.queue_chat_copies(p_thread uuid,p_message uuid,p_page text,p_include_sender boolean)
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
    label:=case when own then null else
      (case when entry.sender_role='technician' then 'Technician' else 'Farmer' end)
      ||coalesce(' · '||info.reference_number,'') end;
    choices:=case when info.incident_id is not null and info.technician_id is not null then
      jsonb_build_array(cropwatch_private.messenger_choice('Reply to case','thread:'||p_thread)) else '[]'::jsonb end;
    if char_length(label)+char_length(entry.body)+1>2000 then
      perform cropwatch_private.messenger_enqueue(p_page,recipient.psid,'label:'||suffix,label,'[]',null,
        recipient.profile_id,recipient.role,case when info.farmer_id is not null then p_thread end);
      label:='';
    end if;
    -- A sender's photo without a caption must not create an empty text send.
    if not own or coalesce(entry.body,'')<>'' then
      insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role,thread_id,case_scope)
        values(p_page,recipient.psid,(case when own then 'mirror:' else 'conversation:' end)||suffix,
          jsonb_strip_nulls(jsonb_build_object('text',concat_ws(E'\n',nullif(label,''),nullif(entry.body,'')),
            'quick_replies',nullif(choices,'[]'::jsonb))),recipient.profile_id,recipient.role,
          case when info.farmer_id is not null then p_thread end,array_remove(array[info.incident_id],null))
        on conflict do nothing;
    end if;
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

-- Absence of a row means no consent. A new revision on re-enabling prevents
-- delayed requests from the previous opt-in from repopulating deleted history.
create table cropwatch_private.bantay_history (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  role_name text not null check (role_name in ('farmer','technician','administrator')),
  revision uuid not null default gen_random_uuid(),
  turns jsonb not null default '[]'::jsonb check (jsonb_typeof(turns)='array' and jsonb_array_length(turns)<=100),
  primary key (owner_id,role_name)
);
alter table cropwatch_private.bantay_history enable row level security;
revoke all on cropwatch_private.bantay_history from public, anon, authenticated;
grant select,insert,update,delete on cropwatch_private.bantay_history to service_role;

create function public.cw_bantay_history(p_actor uuid, p_role text, p_action text, p_revision uuid, p_turn jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role=p_role) then
    raise insufficient_privilege;
  end if;
  case p_action
    when 'enable' then
      insert into cropwatch_private.bantay_history(owner_id,role_name) values(p_actor,p_role)
        on conflict do nothing;
    when 'disable' then
      delete from cropwatch_private.bantay_history
        where owner_id=p_actor and role_name=p_role and revision=p_revision;
      if not found then
        raise exception using errcode='CW409',message='History settings changed. Refresh and try again.';
      end if;
    when 'append' then
      if p_turn is null or jsonb_typeof(p_turn)<>'object' or octet_length(p_turn::text)>16384 then
        raise invalid_parameter_value;
      end if;
      update cropwatch_private.bantay_history
        set turns=(case when jsonb_array_length(turns)=100 then turns-0 else turns end)
          || jsonb_build_array(p_turn || jsonb_build_object('at',clock_timestamp()))
        where owner_id=p_actor and role_name=p_role and revision=p_revision;
      return jsonb_build_object('saved',found);
    when 'read' then null;
    else raise invalid_parameter_value;
  end case;
  select jsonb_build_object('revision',revision,'turns',turns) into result
    from cropwatch_private.bantay_history where owner_id=p_actor and role_name=p_role;
  return coalesce(result,'{"revision":null,"turns":[]}'::jsonb);
end
$$;
revoke all on function public.cw_bantay_history(uuid,text,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_bantay_history(uuid,text,text,uuid,jsonb) to service_role;
