begin;
alter table cropwatch_private.mao_advisories
  add column if not exists audience text not null default 'all' check (audience in ('all','farmer','technician','administrator')),
  add column if not exists priority text not null default 'normal' check (priority in ('normal','important','urgent')),
  add column if not exists area_code text check (area_code ~ '^[0-9]{10}$'),
  add column if not exists revision integer not null default 1,
  add column if not exists reference_url text check (length(reference_url)<=500 and reference_url ~ '^https://([a-z0-9-]+\.)*(gov\.ph|irri\.org|fao\.org)/[^[:space:]]*$'),
  add column if not exists expires_on date, add column if not exists archived_at timestamptz;

create table if not exists cropwatch_private.advisory_areas (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  city text not null check (city ~ '^[0-9]{10}$'), village text check (village ~ '^[0-9]{10}$')
);
alter table cropwatch_private.advisory_areas enable row level security;
revoke all on cropwatch_private.advisory_areas from public,anon,authenticated;

create or replace function cropwatch_private.bulletins(op text, a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); r text:=cropwatch_private.current_role();
  b cropwatch_private.mao_advisories; area cropwatch_private.advisory_areas;
  title_text text:=btrim(a->>'title'); body_text text:=btrim(a->>'message');
  id_arg uuid:=(a->>'id')::uuid; aud text:=coalesce(a->>'audience','all');
  link text:=nullif(a->>'reference',''); pri text:=coalesce(a->>'priority','normal'); region text:=nullif(a->>'area','');
  expiry date:=nullif(a->>'expires','')::date; today date:=(now() at time zone 'Asia/Manila')::date;
begin
  if actor is null then raise insufficient_privilege; end if;
  if op='subscribe' then
    if a->>'city' is null then delete from cropwatch_private.advisory_areas where owner_id=actor;
    else insert into cropwatch_private.advisory_areas values(actor,a->>'city',a->>'village')
      on conflict(owner_id) do update set city=excluded.city,village=excluded.village; end if;
    return 'true';
  end if;
  select * into area from cropwatch_private.advisory_areas where owner_id=actor;
  if op='list' then
    return jsonb_build_object('city',area.city,'village',area.village,'items',coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id) from (
      select id,title,message,audience,priority,area_code,expires_on,created_at,archived_at,revision,reference_url
      from cropwatch_private.mao_advisories where r='administrator' or
      (archived_at is null and (expires_on is null or expires_on>=today) and audience in ('all',r)
      and (area_code is null or area_code in (area.city,area.village)))
      order by created_at desc,id limit 100) x),'[]'::jsonb));
  end if;
  if r is distinct from 'administrator' or coalesce(op,'') not in ('publish','edit','archive') then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('cropwatch.advisories',0));
  select * into b from cropwatch_private.mao_advisories where id=id_arg;
  if op='archive' then
    if b.id is null then raise exception using errcode='CW404',message='Advisory unavailable.'; end if;
    if b.archived_at is null then
      update cropwatch_private.mao_advisories set archived_at=now() where id=b.id;
      insert into public.audit_events(actor_id,action,details) values(actor,'mao_advisory_archived',jsonb_build_object('advisory_id',b.id));
    end if;
    return to_jsonb(b.id);
  end if;
  if id_arg is null or coalesce(length(title_text),0) not between 3 and 100 or coalesce(length(body_text),0) not between 10 and 1200
    or aud not in ('all','farmer','technician','administrator') or pri not in ('normal','important','urgent')
    or region !~ '^[0-9]{10}$' then raise invalid_parameter_value; end if;
  if op='edit' then
    if b.id is null or b.archived_at is not null then raise exception using errcode='CW404',message='Active advisory unavailable.'; end if;
    if b.revision is distinct from (a->>'revision')::int then raise exception using errcode='CW409',message='Advisory changed. Refresh before editing.'; end if;
    if expiry<today then raise invalid_parameter_value; end if;
    update cropwatch_private.mao_advisories set title=title_text,message=body_text,priority=pri,expires_on=expiry,
      reference_url=link,revision=revision+1 where id=b.id;
    insert into public.audit_events(actor_id,action,details) values(actor,'mao_advisory_edited',jsonb_build_object('advisory_id',b.id,'revision',b.revision+1));
    return to_jsonb(b.id);
  end if;
  if b.id is not null then
    if (b.author_id,b.title,b.message,b.audience,b.priority,b.area_code,b.expires_on,b.reference_url) is distinct from
      (actor,title_text,body_text,aud,pri,region,expiry,link) then raise exception using errcode='CW409',message='Advisory reference already used.'; end if;
    return to_jsonb(b.id);
  end if;
  if expiry<today then raise invalid_parameter_value; end if;
  if (select count(*) from cropwatch_private.mao_advisories where created_at>now()-interval '1 hour')>=3
    then raise exception using errcode='CW429',message='The hourly advisory limit has been reached.'; end if;
  insert into cropwatch_private.mao_advisories(id,author_id,title,message,audience,priority,area_code,expires_on,reference_url)
    values(id_arg,actor,title_text,body_text,aud,pri,region,expiry,link);
  insert into public.notifications(recipient_id,event_key,event_type,title,message)
    select p.id,'advisory:'||id_arg::text,'mao_advisory',title_text,body_text from public.profiles p
    left join cropwatch_private.advisory_areas ar on ar.owner_id=p.id where p.active
      and aud in ('all',p.role) and (region is null or region in (ar.city,ar.village))
    on conflict(recipient_id,event_key) where event_key is not null do nothing;
  insert into public.audit_events(actor_id,action,details) values(actor,'mao_advisory',jsonb_build_object('advisory_id',id_arg,'audience',aud,'priority',pri));
  return to_jsonb(id_arg);
end; $$;
create or replace function public.cw_bulletins(op text,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select cropwatch_private.bulletins(op,a); $$;
revoke all on function cropwatch_private.bulletins(text,jsonb),public.cw_bulletins(text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.bulletins(text,jsonb),public.cw_bulletins(text,jsonb) to authenticated;
create table if not exists cropwatch_private.support_messages (
  id uuid primary key, owner_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check(category in ('problem','feedback')), message text not null check(length(message) between 10 and 1200),
  created_at timestamptz not null default now(), resolved_at timestamptz
);
alter table cropwatch_private.support_messages enable row level security;
revoke all on cropwatch_private.support_messages from public,anon,authenticated;
create index if not exists cw_support_owner_time on cropwatch_private.support_messages(owner_id,created_at desc);
create or replace function cropwatch_private.support(op text,a jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=cropwatch_private.active_user_id(); admin boolean:=cropwatch_private.current_role()='administrator';
  ticket uuid:=(a->>'id')::uuid; prior cropwatch_private.support_messages;
begin
  if actor is null then raise insufficient_privilege; end if;
  if op='list' then return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select id,category,message,created_at,resolved_at from cropwatch_private.support_messages where owner_id=actor or admin
    order by created_at desc limit 50) x),'[]'::jsonb); end if;
  if op='resolve' and admin then
    update cropwatch_private.support_messages set resolved_at=now() where id=ticket and resolved_at is null;
    if found then insert into public.audit_events(actor_id,action,details) values(actor,'support_resolved',jsonb_build_object('ticket',ticket)); end if;
    return 'true';
  end if;
  if op is distinct from 'send' then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('cw.support.'||actor::text,0));
  select * into prior from cropwatch_private.support_messages where id=ticket;
  if found then
    if (prior.owner_id,prior.category,prior.message) is distinct from (actor,a->>'category',btrim(a->>'message')) then
      raise exception using errcode='CW409',message='Reference already used.'; end if;
    return to_jsonb(ticket);
  end if;
  if (select count(*) from cropwatch_private.support_messages where owner_id=actor and created_at>now()-interval '1 hour')>=5 then
    raise exception using errcode='CW429',message='The hourly feedback limit has been reached.'; end if;
  insert into cropwatch_private.support_messages(id,owner_id,category,message) values(ticket,actor,a->>'category',btrim(a->>'message'));
  return to_jsonb(ticket);
end; $$;
create or replace function public.cw_support(op text,a jsonb) returns jsonb language sql security invoker set search_path='' as $$ select cropwatch_private.support(op,a); $$;
revoke all on function cropwatch_private.support(text,jsonb),public.cw_support(text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.support(text,jsonb),public.cw_support(text,jsonb) to authenticated;
commit;
