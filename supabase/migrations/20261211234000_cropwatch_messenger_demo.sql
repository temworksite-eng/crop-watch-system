begin;

create table cropwatch_private.messenger_links (
  page_id text not null,
  psid text not null,
  actor uuid references public.profiles(id) on delete set null,
  thread uuid references cropwatch_private.conversations(id) on delete set null,
  draft jsonb,
  last_interaction timestamptz,
  consent_at timestamptz,
  revoked_at timestamptz,
  primary key(page_id, psid),
  unique(page_id, actor)
);

create table cropwatch_private.messenger_tokens (
  digest text primary key,
  page_id text not null,
  psid text,
  expected_actor uuid references public.profiles(id) on delete cascade,
  thread uuid references cropwatch_private.conversations(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  consumed_at timestamptz,
  check (psid is not null or expected_actor is not null)
);

create table cropwatch_private.messenger_jobs (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  page_id text not null,
  psid text not null,
  event_key text not null,
  direction text not null check (direction in ('in', 'out')),
  event_at timestamptz not null,
  payload jsonb not null,
  status text not null default 'pending'
    check (status in ('pending','processing','sending','done','failed','restricted','uncertain','delivered','read')),
  available_at timestamptz not null default now(),
  lease_until timestamptz,
  claim uuid,
  attempts integer not null default 0,
  meta_id text,
  thread uuid,
  message_id uuid,
  required_actor uuid,
  required_role text,
  sent_at timestamptz,
  unique(page_id, direction, event_key)
);
create index cw_messenger_jobs_queue on cropwatch_private.messenger_jobs(page_id, direction, status, available_at, seq);
create index cw_messenger_jobs_identity on cropwatch_private.messenger_jobs(page_id, psid, direction, status, seq);
create index cw_messenger_jobs_meta on cropwatch_private.messenger_jobs(page_id, psid, meta_id) where meta_id is not null;
create unique index cw_messenger_jobs_shared_message on cropwatch_private.messenger_jobs(thread, message_id)
  where direction='out' and message_id is not null;

create table cropwatch_private.messenger_consent_audit (
  actor uuid not null references public.profiles(id) on delete cascade,
  page_id text not null,
  action text not null check (action in ('linked','unlinked')),
  at timestamptz not null default clock_timestamp()
);

alter table cropwatch_private.messenger_links enable row level security;
alter table cropwatch_private.messenger_tokens enable row level security;
alter table cropwatch_private.messenger_jobs enable row level security;
alter table cropwatch_private.messenger_consent_audit enable row level security;
revoke all on cropwatch_private.messenger_links, cropwatch_private.messenger_tokens,
  cropwatch_private.messenger_jobs, cropwatch_private.messenger_consent_audit from public, anon, authenticated;
grant select,insert,update,delete on cropwatch_private.messenger_links, cropwatch_private.messenger_tokens,
  cropwatch_private.messenger_jobs, cropwatch_private.messenger_consent_audit to service_role;

create function public.cw_messenger_ingest(p_page text,p_events jsonb)
returns void language plpgsql set search_path='' as $$
begin
  insert into cropwatch_private.messenger_jobs(page_id,psid,event_key,direction,event_at,payload)
  select p_page,e->>'psid',e->>'key','in',to_timestamp((e->>'at')::double precision / 1000),e->'data'
  from jsonb_array_elements(p_events) e
  on conflict(page_id,direction,event_key) do nothing;
end;
$$;

create function public.cw_messenger_account(p_page text,p_actor uuid,p_action text,p_digest text,p_thread uuid)
returns jsonb language plpgsql set search_path='' as $$
declare t cropwatch_private.messenger_tokens%rowtype; l cropwatch_private.messenger_links%rowtype;
  c cropwatch_private.conversation_context%rowtype; r text; inbox uuid; prior record; added integer:=0;
begin
  select role into r from public.profiles where id=p_actor and active for share;
  if not found then raise exception using errcode='42501',message='This account cannot connect to Messenger.'; end if;
  if p_action='status' then
    return jsonb_build_object('linked',exists(select 1 from cropwatch_private.messenger_links
      where page_id=p_page and actor=p_actor));
  end if;
  if p_action='start' then
    if p_thread is not null then
      select * into c from cropwatch_private.conversation_context where id=p_thread;
      if c.id is null or not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then
        raise exception using errcode='P0002',message='This conversation is unavailable.';
      end if;
    end if;
    insert into cropwatch_private.messenger_tokens(digest,page_id,expected_actor,thread)
      values(p_digest,p_page,p_actor,p_thread);
    return '{}'::jsonb;
  end if;
  if p_action='unlink' then
    update cropwatch_private.messenger_links set actor=null,thread=null,draft=null,revoked_at=clock_timestamp()
      where page_id=p_page and actor=p_actor returning * into l;
    delete from cropwatch_private.messenger_tokens where page_id=p_page and
      (expected_actor=p_actor or (l.psid is not null and psid=l.psid));
    if l.psid is not null then
      insert into cropwatch_private.messenger_consent_audit(actor,page_id,action) values(p_actor,p_page,'unlinked');
    end if;
    return jsonb_build_object('linked',false);
  end if;
  if p_action<>'claim' then raise exception using errcode='22023',message='Unknown Messenger action.'; end if;

  select * into t from cropwatch_private.messenger_tokens where page_id=p_page and digest=p_digest
    and psid is not null and expires_at>now() and consumed_at is null;
  if not found or (t.expected_actor is not null and t.expected_actor<>p_actor) then
    raise exception using errcode='P0002',message='This link has expired or belongs to a different CropWatch account. Request a new link in Messenger.';
  end if;
  select * into l from cropwatch_private.messenger_links where page_id=p_page and psid=t.psid for update;
  if not found or not exists(select 1 from cropwatch_private.messenger_tokens
    where digest=t.digest and expires_at>now() and consumed_at is null) then
    raise exception using errcode='P0002',message='This link has expired. Request a new link in Messenger.';
  end if;
  if (l.actor is not null and l.actor<>p_actor)
    or exists(select 1 from cropwatch_private.messenger_links where page_id=p_page and actor=p_actor and psid<>t.psid) then
    raise exception using errcode='CW409',message='An account is already connected. Disconnect it before switching.';
  end if;
  if t.thread is not null then
    select * into c from cropwatch_private.conversation_context where id=t.thread;
    if c.id is not null and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then inbox:=c.id; end if;
  end if;
  inbox:=coalesce(inbox,l.thread);
  begin
    update cropwatch_private.messenger_links set actor=p_actor,thread=inbox,consent_at=clock_timestamp()
      where page_id=p_page and psid=t.psid;
  exception when unique_violation then
    raise exception using errcode='CW409',message='An account is already connected. Disconnect it before switching.';
  end;
  update cropwatch_private.messenger_tokens set consumed_at=now()
    where page_id=p_page and (psid=t.psid or (psid is null and expected_actor=p_actor)) and consumed_at is null;
  if l.actor is null then
    insert into cropwatch_private.messenger_consent_audit(actor,page_id,action) values(p_actor,p_page,'linked');
    if r='farmer' then
      for prior in select id,payload->>'text' as body from cropwatch_private.messenger_jobs
        where page_id=p_page and psid=t.psid and direction='in' and status='done'
          and payload->>'retain'='yes' and event_at>=greatest(now()-interval '20 minutes',l.revoked_at)
        order by event_at,seq limit 8
      loop
        perform public.cw_conversation_message(p_actor,coalesce(inbox,prior.id),prior.id,
          case when inbox is null then 'Messenger conversation' end,'message',prior.body,null);
        inbox:=coalesce(inbox,prior.id);
        added:=added+1;
      end loop;
      update cropwatch_private.messenger_links set thread=inbox where page_id=p_page and psid=t.psid;
    end if;
    update cropwatch_private.messenger_jobs set payload='{}'
      where page_id=p_page and psid=t.psid and direction='in' and status='done';
  end if;
  return jsonb_build_object('linked',true,'thread',inbox,'imported',added);
end;
$$;

create function public.cw_messenger_claim(p_page text,p_direction text)
returns setof cropwatch_private.messenger_jobs language plpgsql set search_path='' as $$
begin
  update cropwatch_private.messenger_jobs set status='uncertain',payload='{}'
    where page_id=p_page and direction='out' and status='sending' and lease_until<=now();
  update cropwatch_private.messenger_jobs set status='failed',payload='{}'
    where page_id=p_page and direction=p_direction and status='processing' and lease_until<=now() and attempts>=5;

  return query
  with next_job as (
    select j.id from cropwatch_private.messenger_jobs j
    where j.page_id=p_page and j.direction=p_direction and j.available_at<=now()
      and (j.status='pending' or (j.status='processing' and j.lease_until<=now()))
      and not exists(select 1 from cropwatch_private.messenger_jobs earlier
        where earlier.page_id=j.page_id and earlier.psid=j.psid and earlier.direction=j.direction
          and earlier.seq<j.seq and earlier.status in ('pending','processing','sending'))
    order by j.seq limit 1 for update of j skip locked
  ) update cropwatch_private.messenger_jobs j
    set status='processing',claim=gen_random_uuid(),lease_until=now()+interval '2 minutes',attempts=attempts+1
    from next_job where j.id=next_job.id returning j.*;
end;
$$;

create function public.cw_messenger_context(p_id uuid,p_claim uuid)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('actor',p.id,'role',p.role,'thread',l.thread,
    'draft',case when l.last_interaction>now()-interval '24 hours' then l.draft end,
    'language',coalesce(pref.language,'en'),'phone',pref.phone)
  from cropwatch_private.messenger_jobs j
  left join cropwatch_private.messenger_links l on l.page_id=j.page_id and l.psid=j.psid
  left join public.profiles p on p.id=l.actor and p.active
  left join public.account_preferences pref on pref.profile_id=p.id
  where j.id=p_id and j.claim=p_claim and j.status='processing' and j.lease_until>now();
$$;

create function public.cw_messenger_apply(p_id uuid,p_claim uuid,p_actor uuid,p_change jsonb,p_reply jsonb)
returns void language plpgsql set search_path='' as $$
declare j cropwatch_private.messenger_jobs%rowtype; l cropwatch_private.messenger_links%rowtype;
  r text; t cropwatch_private.messenger_tokens%rowtype; target uuid; c cropwatch_private.conversation_context%rowtype;
  kind text:=p_change->>'kind'; reply jsonb:=p_reply;
  report_input jsonb; receipt record;
begin
  select * into j from cropwatch_private.messenger_jobs
    where id=p_id and claim=p_claim and status='processing' and direction='in' and lease_until>now() for update;
  if not found then return; end if;
  insert into cropwatch_private.messenger_links(page_id,psid) values(j.page_id,j.psid) on conflict do nothing;
  select * into l from cropwatch_private.messenger_links where page_id=j.page_id and psid=j.psid for update;
  select role into r from public.profiles where id=l.actor and active for share;
  if (case when r is null then null else l.actor end) is distinct from p_actor
    or r is distinct from p_change->>'expected_role' then
    raise exception using errcode='CW409',message='Messenger authorization changed. Retry this event.';
  end if;
  if j.payload->>'type' in ('message','referral','postback')
    and j.event_at<=now()+interval '2 minutes'
    and (l.revoked_at is null or j.event_at>l.revoked_at) then
    update cropwatch_private.messenger_links set last_interaction=greatest(last_interaction,least(now(),j.event_at))
      where page_id=j.page_id and psid=j.psid;
  end if;
  if j.event_at<=coalesce(l.revoked_at,'-infinity') or j.event_at<now()-interval '24 hours' then
    reply:=null;
  elsif kind='link' then
    if p_change ? 'ref' then
      select * into t from cropwatch_private.messenger_tokens where digest=p_change->>'ref'
        and page_id=j.page_id and psid is null and expires_at>now() and consumed_at is null for update;
      if found then
        update cropwatch_private.messenger_tokens set consumed_at=now() where digest=t.digest;
      else
        reply:=null;
      end if;
    end if;
    if reply is not null then
      insert into cropwatch_private.messenger_tokens(digest,page_id,psid,expected_actor,thread)
      values(p_change->>'digest',j.page_id,j.psid,coalesce(t.expected_actor,l.actor),t.thread);
    end if;
  elsif kind in ('message','thread','draft','save_draft','submit_report') then
    if r is null then raise exception using errcode='42501',message='Reconnect this Messenger account.'; end if;
    if kind='thread' then
      target:=(p_change->>'thread')::uuid;
      select * into c from cropwatch_private.conversation_context where id=target;
      if not found or not cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id) then
        raise exception using errcode='P0002',message='This conversation is unavailable.';
      end if;
      update cropwatch_private.messenger_links set thread=target where page_id=j.page_id and psid=j.psid;
    elsif kind='message' then
      target:=coalesce(l.thread,j.id);
      perform public.cw_conversation_message(p_actor,target,j.id,case when l.thread is null then 'Messenger conversation' end,
        coalesce(p_change->>'message_kind','message'),p_change->>'body',(p_change->>'photo')::uuid);
      update cropwatch_private.messenger_links set thread=target where page_id=j.page_id and psid=j.psid;
    elsif r='farmer' then
      if kind='save_draft' then
        perform public.cw_mobile_write_draft(p_actor,(p_change->>'id')::uuid,0,p_change->'snapshot');
      elsif kind='submit_report' then
        if l.draft->>'step' is distinct from 'saved' or l.draft->>'id' is distinct from p_change->>'id' then
          raise exception using errcode='22023',message='Review this draft again in CropWatch.';
        end if;
        if (select count(*) from public.incidents where farmer_id=p_actor and created_at>now()-interval '10 minutes')>=20 then
          raise exception using errcode='22023',message='Wait before submitting another report.';
        end if;
        report_input:=p_change->'input';
        select * into strict receipt from public.cw_mobile_submit_report(p_actor,(p_change->>'id')::uuid,
          p_change->>'hash',null,report_input->>'crop',(report_input->>'observed_on')::date,
          report_input->>'suspected_type',report_input->>'description',report_input,'[]','{}',1);
        reply:=reply||jsonb_build_object('text','Report submitted · '||receipt.reference_number,
          'button',jsonb_build_array('Open report','/incidents/'||receipt.id));
      end if;
      update cropwatch_private.messenger_links set draft=nullif(p_change->'draft','null'::jsonb)
        where page_id=j.page_id and psid=j.psid;
    end if;
  elsif kind in ('delivery','read') then
    if kind='delivery' then
      update cropwatch_private.messenger_jobs set status='delivered'
        where page_id=j.page_id and psid=j.psid and direction='out' and status='done'
          and meta_id in (select jsonb_array_elements_text(j.payload->'mids'));
    else
      update cropwatch_private.messenger_jobs set status='read'
        where page_id=j.page_id and psid=j.psid and direction='out' and status in ('done','delivered')
          and sent_at<=to_timestamp((j.payload->>'watermark')::double precision/1000);
    end if;
  end if;
  if reply is not null then
    insert into cropwatch_private.messenger_jobs(page_id,psid,event_key,direction,event_at,payload,required_actor,required_role)
    values(j.page_id,j.psid,'reply:'||j.id,'out',j.event_at,reply,p_actor,r) on conflict do nothing;
  end if;
  update cropwatch_private.messenger_jobs set status='done',payload=case
    when kind='link' and p_actor is null and reply is not null and p_change->>'retain'='yes'
      then jsonb_build_object('retain','yes','text',j.payload->>'text')
    else '{}'::jsonb end where id=j.id;
end;
$$;

create function public.cw_messenger_reports(p_actor uuid)
returns table(id uuid, reference_number text, status text) language sql stable set search_path='' as $$
  select i.id,i.reference_number::text,i.status::text from public.incidents i
  join public.profiles p on p.id=p_actor and p.active
  where (p.role='farmer' and i.farmer_id=p_actor) or
    (p.role='technician' and exists(select 1 from public.assignments a where a.incident_id=i.id and a.technician_id=p_actor)) or
    (p.role='administrator' and i.status in ('Submitted','Under Review','Assigned','Under Investigation','Needs More Information','Verified'))
  order by i.updated_at desc,i.id desc limit 5;
$$;

create function cropwatch_private.cw_messenger_share()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.sender_role not in ('administrator','technician') then return new; end if;
  insert into cropwatch_private.messenger_jobs(page_id,psid,event_key,direction,event_at,payload,required_actor,thread,message_id)
  select l.page_id,l.psid,'shared:'||new.conversation_id||':'||new.id,'out',new.sent_at,'{}',l.actor,new.conversation_id,new.id
  from cropwatch_private.messenger_links l
  join cropwatch_private.conversations c on c.farmer_id=l.actor and c.id=new.conversation_id
  where l.thread=c.id
  on conflict do nothing;
  return new;
end;
$$;
create trigger cw_messenger_share after insert on cropwatch_private.conversation_messages
  for each row execute function cropwatch_private.cw_messenger_share();

create function cropwatch_private.cw_messenger_case_notice()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.incident_id is null or new.event_key is null then return new; end if;
  insert into cropwatch_private.messenger_jobs(page_id,psid,event_key,direction,event_at,payload,required_actor,required_role)
  select l.page_id,l.psid,'notice:'||new.id,'out',new.created_at,
    jsonb_build_object('notice',i.id,'reference',i.reference_number),p.id,p.role
  from public.profiles p
  join cropwatch_private.messenger_links l on l.actor=p.id
  join public.incidents i on i.id=new.incident_id
  where p.id=new.recipient_id and p.active and (
    (p.role='farmer' and i.farmer_id=p.id and new.event_type in
      ('case_status','case_action','case_assigned','information_requested','farmer_update')
      and (new.case_action_id is null or exists(select 1 from public.case_actions a
        where a.id=new.case_action_id and a.visibility='farmer')))
    or (p.role='technician' and new.event_type in ('case_assigned','case_reassigned','case_status'))
    or (p.role='administrator' and new.event_type='report_submitted')
  ) on conflict do nothing;
  return new;
end;
$$;
create trigger cw_messenger_case_notice after insert on public.notifications
  for each row execute function cropwatch_private.cw_messenger_case_notice();

create function public.cw_messenger_delivery(p_page text,p_actor uuid,p_thread uuid)
returns table(message_id uuid,status text) language sql stable set search_path='' as $$
  select j.message_id,case when j.status in ('processing','sending') then 'pending' else j.status end
  from cropwatch_private.messenger_jobs j
  join cropwatch_private.conversation_context c on c.id=j.thread
  where j.page_id=p_page and j.thread=p_thread and j.direction='out' and j.message_id is not null
    and cropwatch_private.conversation_visible(p_actor,c.farmer_id,c.technician_id)
  order by j.seq desc limit 15;
$$;

create function public.cw_messenger_prepare(p_id uuid,p_claim uuid)
returns jsonb language plpgsql set search_path='' as $$
declare j cropwatch_private.messenger_jobs%rowtype; l cropwatch_private.messenger_links%rowtype;
  m cropwatch_private.conversation_messages%rowtype; c cropwatch_private.conversation_context%rowtype;
begin
  select * into j from cropwatch_private.messenger_jobs where id=p_id and claim=p_claim and status='processing'
    and direction='out' and lease_until>now() for update;
  if not found then return null; end if;
  select * into l from cropwatch_private.messenger_links where page_id=j.page_id and psid=j.psid for update;
  if l.last_interaction is null or l.last_interaction<=now()-interval '24 hours'
    or j.event_at<=coalesce(l.revoked_at,'-infinity') or l.actor is distinct from j.required_actor
    or (l.actor is not null and not exists(select 1 from public.profiles where id=l.actor and active
      and role=case when j.message_id is not null then 'farmer' else j.required_role end)) then
    update cropwatch_private.messenger_jobs set status='restricted',payload='{}' where id=j.id;
    return null;
  end if;
  if j.payload ? 'notice' and not exists(select 1 from public.incidents i
    where i.id=(j.payload->>'notice')::uuid and (
      (j.required_role='farmer' and i.farmer_id=l.actor) or j.required_role='administrator'
      or (j.required_role='technician' and exists(select 1 from public.assignments
        where incident_id=i.id and technician_id=l.actor)))) then
    update cropwatch_private.messenger_jobs set status='restricted',payload='{}' where id=j.id;
    return null;
  end if;
  if j.message_id is not null then
    select * into c from cropwatch_private.conversation_context where id=j.thread;
    select * into m from cropwatch_private.conversation_messages where conversation_id=j.thread and id=j.message_id;
    if c.id is null or m.id is null or c.farmer_id<>l.actor or l.thread is distinct from j.thread
      or not cropwatch_private.conversation_visible(m.sender_id,c.farmer_id,c.technician_id) then
      update cropwatch_private.messenger_jobs set status='restricted',payload='{}' where id=j.id;
      return null;
    end if;
    j.payload:=jsonb_build_object('shared',true,'body',m.body,'thread',j.thread,'kind',m.kind);
  end if;
  update cropwatch_private.messenger_jobs set status='sending',lease_until=now()+interval '2 minutes' where id=j.id;
  return j.payload;
end;
$$;

create function public.cw_messenger_finish(p_id uuid,p_claim uuid,p_status text,p_mid text,p_delay integer)
returns void language sql set search_path='' as $$
  update cropwatch_private.messenger_jobs set status=case
    when p_status='retry' and attempts<5 then 'pending'
    when p_status='retry' then 'failed' else p_status end,
    available_at=now()+make_interval(secs=>least(greatest(p_delay,0),900)),
    payload=case when p_status='retry' and attempts<5 then payload else '{}'::jsonb end,
    meta_id=p_mid, sent_at=case when p_mid is not null then clock_timestamp() end
  where id=p_id and claim=p_claim and status in ('processing','sending')
    and p_status in ('retry','done','failed','restricted','uncertain');
$$;

create function public.cw_messenger_prune(p_page text)
returns void language plpgsql set search_path='' as $$
begin
  delete from cropwatch_private.messenger_tokens where page_id=p_page and expires_at<=now();
  update cropwatch_private.messenger_links set draft=null where page_id=p_page and draft is not null
    and last_interaction<now()-interval '24 hours';
  update cropwatch_private.messenger_jobs set payload='{}' where page_id=p_page and direction='in'
    and status='done' and payload<>'{}' and event_at<now()-interval '20 minutes';
  delete from cropwatch_private.messenger_jobs where page_id=p_page and event_at<now()-interval '14 days'
    and status not in ('processing','sending');
end;
$$;

revoke all on function public.cw_messenger_ingest(text,jsonb),
  public.cw_messenger_account(text,uuid,text,text,uuid), public.cw_messenger_claim(text,text),
  public.cw_messenger_context(uuid,uuid), public.cw_messenger_apply(uuid,uuid,uuid,jsonb,jsonb),
  public.cw_messenger_prepare(uuid,uuid), public.cw_messenger_finish(uuid,uuid,text,text,integer),
  public.cw_messenger_prune(text), public.cw_messenger_reports(uuid), public.cw_messenger_delivery(text,uuid,uuid),
  cropwatch_private.cw_messenger_share(), cropwatch_private.cw_messenger_case_notice() from public, anon, authenticated;
grant execute on function public.cw_messenger_ingest(text,jsonb),
  public.cw_messenger_account(text,uuid,text,text,uuid), public.cw_messenger_claim(text,text),
  public.cw_messenger_context(uuid,uuid), public.cw_messenger_apply(uuid,uuid,uuid,jsonb,jsonb),
  public.cw_messenger_prepare(uuid,uuid), public.cw_messenger_finish(uuid,uuid,text,text,integer),
  public.cw_messenger_prune(text), public.cw_messenger_reports(uuid), public.cw_messenger_delivery(text,uuid,uuid),
  cropwatch_private.cw_messenger_share(), cropwatch_private.cw_messenger_case_notice() to service_role;

commit;
