begin;

-- No incident, live study, farmer account or media links. Subject codes and
-- ordering come from the office's approved, independently coded examples.
create table cropwatch_private.question_examples (
  id uuid primary key default gen_random_uuid(),
  sample_order integer not null unique check(sample_order between 1 and 999999),
  subject integer not null check(subject between 1 and 999999),
  lang text not null check(lang in ('en','fil','ceb')),
  note text not null check(char_length(note) between 10 and 400),
  topic text not null check(topic in ('spots','holes','yellow','wilt','other')),
  detail text not null check(detail in ('short','medium','long')),
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz not null default now(),
  reviewer_a uuid not null references public.profiles(id) on delete cascade,
  reviewer_b uuid not null references public.profiles(id) on delete cascade,
  label_a text check(label_a in ('spots','holes','yellow','wilt','other','none')),
  label_b text check(label_b in ('spots','holes','yellow','wilt','other','none')),
  resolution text check(resolution in ('spots','holes','yellow','wilt','other','none')),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  check(reviewer_a<>reviewer_b),
  check(approved_by is null or approved_by not in (reviewer_a,reviewer_b)),
  check(resolution is null or (label_a is not null and label_b is not null and label_a<>label_b
    and resolved_at is not null and (resolved_by is null or resolved_by not in (reviewer_a,reviewer_b))))
);
create unique index question_example_text on cropwatch_private.question_examples(lower(btrim(note)));
create index question_reviewer_a on cropwatch_private.question_examples(reviewer_a);
create index question_reviewer_b on cropwatch_private.question_examples(reviewer_b);
create index question_approver on cropwatch_private.question_examples(approved_by);
create index question_resolver on cropwatch_private.question_examples(resolved_by);
alter table cropwatch_private.question_examples enable row level security;
revoke all on cropwatch_private.question_examples from public,anon,authenticated,service_role;

create function cropwatch_private.question_review(p_actor uuid,p_session uuid,p_ref uuid,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  op text:=a->>'action';
  answer text:=a->>'choice';
  one uuid;
  two uuid;
  item cropwatch_private.question_examples;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor) or
    cropwatch_private.mobile_session_valid(p_actor,p_session) is not true then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if who is null or who not in ('administrator','technician') or op is null then raise insufficient_privilege; end if;

  if op='list' then
    if who='technician' then
      -- Omit chronology, model features, other assignments and all responses.
      return coalesce((select jsonb_agg(jsonb_build_object('id',id,'lang',lang) order by id)
        from cropwatch_private.question_examples where
          (reviewer_a=p_actor and label_a is null) or (reviewer_b=p_actor and label_b is null)),'[]'::jsonb);
    end if;
    -- Coded rows for the server-side Phase 13 evaluator. Never include prose.
    return coalesce((select jsonb_agg(jsonb_build_object('id',id,'order',sample_order,'subject',subject,
        'lang',lang,'topic',topic,'detail',detail,'first',label_a,'second',label_b,'resolution',resolution)
        order by sample_order) from cropwatch_private.question_examples),'[]'::jsonb);
  end if;
  if op='approve' then
    if who<>'administrator' then raise insufficient_privilege; end if;
    if a->'approved' is distinct from 'true'::jsonb then raise invalid_parameter_value; end if;
    one:=(a->>'one')::uuid;
    two:=(a->>'two')::uuid;
    if one is null or two is null or one=two or p_actor in (one,two)
      or (select count(*) from public.profiles where id in (one,two) and role='technician' and active)<>2
      then raise invalid_parameter_value; end if;
    insert into cropwatch_private.question_examples(sample_order,subject,lang,note,topic,detail,approved_by,reviewer_a,reviewer_b)
      values((a->>'order')::int,(a->>'subject')::int,a->>'lang',a->>'note',a->>'topic',a->>'detail',p_actor,one,two)
      on conflict do nothing returning * into item;
    if not found then raise sqlstate 'CW409'; end if;
    return jsonb_build_object('id',item.id);
  end if;

  select * into item from cropwatch_private.question_examples where id=p_ref for update;
  if not found then raise sqlstate 'CW409'; end if;
  if op='read' then
    if who='technician' then
      if p_actor not in (item.reviewer_a,item.reviewer_b) then raise insufficient_privilege; end if;
      if (p_actor=item.reviewer_a and item.label_a is not null)
        or (p_actor=item.reviewer_b and item.label_b is not null) then raise sqlstate 'CW409'; end if;
      return jsonb_build_object('id',item.id,'lang',item.lang,'note',item.note);
    end if;
    return jsonb_build_object('id',item.id,'order',item.sample_order,'subject',item.subject,'lang',item.lang,
      'note',item.note,'one',(select full_name from public.profiles where id=item.reviewer_a),
      'two',(select full_name from public.profiles where id=item.reviewer_b),
      'received',num_nonnulls(item.label_a,item.label_b),'resolution',item.resolution)
      || case when item.label_a is not null and item.label_b is not null
        then jsonb_build_object('first',item.label_a,'second',item.label_b) else '{}'::jsonb end;
  end if;
  if op='erase' then
    if who<>'administrator' then raise insufficient_privilege; end if;
    if (a->>'received')::int is distinct from num_nonnulls(item.label_a,item.label_b)
       or a->>'resolution' is distinct from item.resolution then raise sqlstate 'CW409'; end if;
    delete from cropwatch_private.question_examples where id=p_ref;
    return '{"saved":true}'::jsonb;
  end if;
  if answer is null or answer not in ('spots','holes','yellow','wilt','other','none') then raise invalid_parameter_value; end if;
  if op='label' then
    if who<>'technician' or p_actor not in (item.reviewer_a,item.reviewer_b) then raise insufficient_privilege; end if;
    if p_actor=item.reviewer_a then
      if item.label_a is not null and item.label_a<>answer then raise sqlstate 'CW409'; end if;
      update cropwatch_private.question_examples set label_a=answer where id=p_ref;
    else
      if item.label_b is not null and item.label_b<>answer then raise sqlstate 'CW409'; end if;
      update cropwatch_private.question_examples set label_b=answer where id=p_ref;
    end if;
  elsif op='resolve' then
    if who<>'administrator' or p_actor in (item.reviewer_a,item.reviewer_b) then raise insufficient_privilege; end if;
    if item.label_a is null or item.label_b is null or item.label_a=item.label_b then raise sqlstate 'CW409'; end if;
    if item.resolution is not null then
      if item.resolution<>answer then raise sqlstate 'CW409'; end if;
    else
      update cropwatch_private.question_examples set resolution=answer,resolved_at=now(),resolved_by=p_actor where id=p_ref;
    end if;
  else raise insufficient_privilege;
  end if;
  return '{"saved":true}'::jsonb;
end;
$$;
create function public.cw_fieldlens_question_review(p_actor uuid,p_session uuid,p_ref uuid,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.question_review(p_actor,p_session,p_ref,a);
$$;
revoke all on function public.cw_fieldlens_question_review(uuid,uuid,uuid,jsonb),
  cropwatch_private.question_review(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_question_review(uuid,uuid,uuid,jsonb),
  cropwatch_private.question_review(uuid,uuid,uuid,jsonb) to service_role;
commit;
