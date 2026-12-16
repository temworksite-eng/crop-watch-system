-- Phase 10. Only the application service can call this RPC. Public reads are
-- projected explicitly. Source text cannot change under an existing citation.
create table cropwatch_private.knowledge_sources (
  id uuid primary key,
  author uuid not null references public.profiles,
  content jsonb not null check (jsonb_typeof(content)='object'),
  published date not null,
  expires date not null check (expires>published),
  created timestamptz not null default now(),
  state text not null default 'pending' check(state in ('pending','approved','returned','retired')),
  advisory text check(char_length(advisory) between 10 and 900),
  revision integer not null default 1
);
create index knowledge_sources_author on cropwatch_private.knowledge_sources(author);
create index knowledge_sources_active on cropwatch_private.knowledge_sources(expires)
  where state='approved';
create table cropwatch_private.knowledge_decisions (
  source uuid not null references cropwatch_private.knowledge_sources,
  revision integer not null,
  actor uuid not null references public.profiles,
  action text not null,
  reason text not null,
  decided timestamptz not null default now(),
  primary key(source,revision)
);
create index knowledge_decisions_actor on cropwatch_private.knowledge_decisions(actor);
-- Only aggregate counters. No text, account, location or case identifiers.
create table cropwatch_private.knowledge_counts (
  month date not null,
  crop text not null check (crop in ('Rice','Corn','Banana','Coconut','Cacao','Vegetables','Root crops','Other')),
  subject text not null check (subject in ('leaf','hole','spot','yellow','wilt','rot','pest','photo','report','worm','damage','disease','root','insect','other')),
  lang text not null check (lang in ('en','fil','ceb')),
  questions bigint not null default 0,
  gaps bigint not null default 0,
  primary key(month,crop,subject,lang)
);
alter table cropwatch_private.knowledge_sources enable row level security;
alter table cropwatch_private.knowledge_decisions enable row level security;
alter table cropwatch_private.knowledge_counts enable row level security;
revoke all on cropwatch_private.knowledge_sources,cropwatch_private.knowledge_decisions,
  cropwatch_private.knowledge_counts from public,anon,authenticated;

create function cropwatch_private.knowledge(p_actor uuid,p_session uuid,op text,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  today date := (now() at time zone 'Asia/Manila')::date;
  who text;
  item cropwatch_private.knowledge_sources;
  result jsonb;
  reason text:=btrim(coalesce(a->>'reason',''));
begin
  if op='catalog' then
    select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',content->>'title','crop',content->>'crop',
      'topic',content->>'topic','language',content->>'language','summary',content->>'summary',
      'publisher',content->>'publisher','url',content->>'url','published',published,'expires',expires,
      'rights',content->>'rights','scope',content->>'scope') order by created desc),'[]') into result
    from cropwatch_private.knowledge_sources where state='approved' and expires>=today and published<=today;
    return result;
  end if;
  if op='count' then
    insert into cropwatch_private.knowledge_counts as k(month,crop,subject,lang,questions,gaps)
      values(date_trunc('month',today::timestamp)::date,a->>'crop',a->>'subject',a->>'lang',1,
        case when a->>'covered'='true' then 0 else 1 end)
      on conflict(month,crop,subject,lang) do update set questions=k.questions+1,gaps=k.gaps+excluded.gaps;
    return '{}'::jsonb;
  end if;
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
     cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('administrator','technician') then raise insufficient_privilege; end if;
  if op='desk' then
    select jsonb_build_object('today',today,'items',coalesce(jsonb_agg(
      (case when who='administrator' or s.author=p_actor then s.content else s.content-'proof' end) || jsonb_build_object('id',s.id,'revision',s.revision,'state',s.state,
        'mine',s.author=p_actor,'advisory',s.advisory,'history',(
          select jsonb_agg(jsonb_build_object('action',action,'reason',case when who='administrator' or s.author=p_actor then d.reason else '' end,'date',decided) order by revision)
          from cropwatch_private.knowledge_decisions d where source=s.id))
      order by s.state='pending' desc,s.created desc),'[]')) into result
    from cropwatch_private.knowledge_sources s
    where who='administrator' or s.author=p_actor or (s.state='approved' and s.expires>=today);
    if who='administrator' then
      result:=result || jsonb_build_object('counts',coalesce((
        select jsonb_agg(k order by k.questions desc,k.gaps desc,k.crop,k.subject,k.lang) from (
          select crop,subject,lang,sum(questions) questions,sum(gaps) gaps
          from cropwatch_private.knowledge_counts where month>=date_trunc('month',today::timestamp)-interval '2 months'
          group by crop,subject,lang
        ) k),'[]'));
    end if;
    return result;
  end if;
  if op='submit' then
    if (a->>'published')::date>today or (a->>'expires')::date<=today or
      (a->>'expires')::date>today+366 then raise invalid_parameter_value; end if;
    insert into cropwatch_private.knowledge_sources(id,author,content,published,expires)
      values((a->>'id')::uuid,p_actor,a-'id',(a->>'published')::date,(a->>'expires')::date)
      on conflict do nothing returning * into item;
    if not found then
      if exists(select from cropwatch_private.knowledge_sources where id=(a->>'id')::uuid
        and author=p_actor and content=(a-'id')) then return jsonb_build_object('id',a->>'id'); end if;
      raise sqlstate 'CW409';
    end if;
  else
    if who<>'administrator' then raise insufficient_privilege; end if;
    select * into item from cropwatch_private.knowledge_sources where id=(a->>'id')::uuid for update;
    if not found or item.revision is distinct from (a->>'revision')::int then raise sqlstate 'CW409'; end if;
    if op in ('approve','return') and item.state='pending' then
      if p_actor=item.author then raise insufficient_privilege; end if;
      if op='approve' and (item.expires<today or (a->>'checked') is distinct from 'true') then
        raise invalid_parameter_value; end if;
      item.state:=case when op='approve' then 'approved' else 'returned' end;
    elsif op='retire' and item.state='approved' then
      item.state:='retired';
    elsif op='draft' and item.state='approved' and item.expires>=today then
      item.advisory:=btrim(a->>'advisory');
      if item.advisory is null then raise invalid_parameter_value; end if;
      reason:='draft';
    else raise sqlstate 'CW409'; end if;
    if length(reason) not between 3 and 300 then raise invalid_parameter_value; end if;
    update cropwatch_private.knowledge_sources set state=item.state,advisory=item.advisory,revision=revision+1
      where id=item.id returning * into item;
  end if;
  insert into cropwatch_private.knowledge_decisions(source,revision,actor,action,reason)
    values(item.id,item.revision,p_actor,op,reason);
  return jsonb_build_object('id',item.id);
end; $$;
create function public.cw_fieldlens_knowledge(p_actor uuid,p_session uuid,op text,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.knowledge(p_actor,p_session,op,a);
$$;
revoke all on function cropwatch_private.knowledge(uuid,uuid,text,jsonb),
  public.cw_fieldlens_knowledge(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.knowledge(uuid,uuid,text,jsonb),
  public.cw_fieldlens_knowledge(uuid,uuid,text,jsonb) to service_role;
