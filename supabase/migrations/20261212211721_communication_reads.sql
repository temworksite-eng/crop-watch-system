begin;

create index if not exists cw_conversation_unread on public.notifications(recipient_id,conversation_id)
  where read_at is null and conversation_id is not null;

create function public.cw_conversation_search(p_actor uuid,p_incident uuid,p_offset integer,p_query text,p_filter text)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.updated_at desc,t.id desc),'[]'::jsonb) from (
    select c.*,left(coalesce(nullif(m.body,''),'Photo'),140) as preview,m.sender_role,unread.total as unread,
      case when c.incident_id is not null or p.role='administrator' then pic.updated_at end as avatar_updated_at
    from cropwatch_private.conversation_context c
    join public.profiles p on p.id=p_actor and p.active
    left join cropwatch_private.profile_pictures pic on pic.profile_id=
      case when p.role='farmer' then c.technician_id else c.farmer_id end
    left join lateral (select body,sender_role from cropwatch_private.conversation_messages
      where conversation_id=c.id order by ordinal desc limit 1) m on true
    cross join lateral (select count(*)::int as total from public.notifications
      where recipient_id=p_actor and conversation_id=c.id and read_at is null) unread
    where cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
      and (p_incident is null or c.incident_id=p_incident)
      and (p_filter='all' or (p_filter='unread' and unread.total>0) or (p_filter='reports' and c.incident_id is not null))
      and (p_query='' or strpos(lower(concat_ws(' ',c.subject,c.farmer_name,c.technician_name,c.reference_number,m.body)),lower(p_query))>0)
    order by c.updated_at desc,c.id desc limit 26 offset greatest(p_offset,0)
  ) t
$$;

-- A Send API acknowledgement, a delivery receipt and a read receipt have different meanings.
create function public.cw_conversation_messages(p_actor uuid,p_id uuid,p_before uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare detail jsonb:=public.cw_conversation_detail(p_actor,p_id,p_before);
begin
  select detail || jsonb_build_object('conversation',detail->'conversation' ||
    jsonb_strip_nulls(jsonb_build_object('avatar_updated_at',pic.updated_at))) into detail
  from public.profiles p left join cropwatch_private.profile_pictures pic on
    pic.profile_id=case when p.role='farmer' then (detail#>>'{conversation,technician_id}')::uuid
      else (detail#>>'{conversation,farmer_id}')::uuid end
    and (p.role='administrator' or detail#>>'{conversation,incident_id}' is not null)
  where p.id=p_actor and p.active;
  return jsonb_set(detail,'{messages}',coalesce((
    select jsonb_agg(m.value || jsonb_strip_nulls(jsonb_build_object('messenger_state',receipt.state))
      order by m.ordinality)
    from jsonb_array_elements(detail->'messages') with ordinality m
    left join lateral (select o.state from cropwatch_private.messenger_outbound o
      where o.thread_id=p_id and o.event_key='conversation:'||p_id||':'||(m.value->>'id')
        and m.value->>'sender_id'=p_actor::text
      order by o.id desc limit 1) receipt on true
  ),'[]'::jsonb));
end
$$;
create index cw_messenger_thread_receipt on cropwatch_private.messenger_outbound(thread_id,event_key)
  where thread_id is not null;

-- All private facts are computed here. The provider never receives these rows.
create function public.cw_bantay_cases(p_actor uuid,p_reference text,p_filter text)
returns jsonb language sql stable set search_path='' as $$
  with visible as materialized (
    select i.id,i.farmer_id,i.reference_number,i.crop,i.status,i.updated_at,i.created_at,
      coalesce(i.barangay_name,b.name) as area,i.municipality_code,i.symptoms is null as check_symptoms,
      a.technician_id is null as unassigned,
      i.observed_on,left(i.description,200) as observation,
      (select count(*) from public.incident_photos where incident_id=i.id) +
        (select count(*) from public.case_attachments where incident_id=i.id) as evidence_count
    from public.incidents i
    left join public.barangays b on b.id=i.barangay_id
    left join public.assignments a on a.incident_id=i.id
    join public.profiles p on p.id=p_actor and p.active
    where (p.role='administrator' or (p.role='farmer' and i.farmer_id=p_actor)
      or (p.role='technician' and a.technician_id=p_actor))
      and (p_reference is null or i.reference_number=p_reference or i.id::text=p_reference)
  ), selected as (
    select * from visible where case p_filter
      when 'attention' then status in ('Submitted','Needs More Information') or
        (status in ('Under Review','Assigned','Under Investigation','Verified') and updated_at<=now()-interval '7 days')
      when 'pending' then status='Submitted'
      when 'unassigned' then unassigned and status in ('Submitted','Under Review')
      when 'waiting' then status='Needs More Information'
      when 'open' then status not in ('Rejected','Resolved','Closed')
      when 'overdue' then status in ('Submitted','Under Review','Assigned','Under Investigation','Verified')
        and updated_at<=now()-interval '7 days'
      when 'month' then created_at >= date_trunc('month',now() at time zone 'Asia/Manila') at time zone 'Asia/Manila'
      else true end
  )
  select jsonb_build_object('total',(select count(*) from selected),
    'crops',(select jsonb_agg(to_jsonb(x)) from (select lower(crop) as crop,count(*) as total from selected
      group by lower(crop) order by count(*) desc,lower(crop) limit 5) x),
    'assignments',(select jsonb_agg(to_jsonb(x)) from (select coalesce(p.full_name,'Unassigned') as technician,count(*) as total
      from selected s left join public.assignments a on a.incident_id=s.id left join public.profiles p on p.id=a.technician_id
      where exists(select 1 from public.profiles where id=p_actor and role='administrator')
      group by p.id,p.full_name order by count(*) desc,p.id limit 5) x),
    'areas',(select jsonb_agg(to_jsonb(x)) from (select area,municipality_code,count(*) as total from selected
      where area is not null and exists(select 1 from public.profiles where id=p_actor and role='administrator')
      group by area,municipality_code having count(distinct farmer_id)>=5 order by count(*) desc,area,municipality_code limit 5) x),
    'statuses',(select jsonb_object_agg(status,total) from (select status,count(*) as total from selected group by status) x),
    'cases',coalesce((select jsonb_agg(to_jsonb(x)-'farmer_id') from (
      select i.*,(
        select jsonb_build_object('message',left(a.message,420),'recommendations',left(a.recommendations,420),'kind',a.action_type)
        from public.case_actions a where a.incident_id=i.id and a.visibility='farmer'
          and a.actor_role in ('technician','administrator') and (a.message is not null or a.recommendations is not null)
        order by a.created_at desc,a.id desc limit 1
      ) as office
      from selected i order by
        case when p_filter in ('overdue','attention') then i.updated_at end asc,
        i.updated_at desc,i.id desc limit 5
    ) x),'[]'::jsonb))
$$;

revoke all on function public.cw_conversation_search(uuid,uuid,integer,text,text),
 public.cw_conversation_messages(uuid,uuid,uuid),public.cw_bantay_cases(uuid,text,text) from public,anon,authenticated;
grant execute on function public.cw_conversation_search(uuid,uuid,integer,text,text),
 public.cw_conversation_messages(uuid,uuid,uuid),public.cw_bantay_cases(uuid,text,text) to service_role;

commit;
