begin;

-- Decisions are about a particular pair of closed months and totals. They never
-- update the incidents, notify anyone or change a technician's diagnosis.
create table cropwatch_private.fieldlens_plans (
  pattern_key text primary key check (pattern_key ~ '^[0-9a-f]{32}$'),
  choice text not null check (choice in ('coverage','visit','monitor')),
  revision integer not null default 1 check (revision > 0),
  decided_by uuid not null references public.profiles(id),
  decided_at timestamptz not null default now()
);
create index fieldlens_plans_author on cropwatch_private.fieldlens_plans(decided_by);
alter table cropwatch_private.fieldlens_plans enable row level security;
revoke all on cropwatch_private.fieldlens_plans from public, anon, authenticated;
grant select on cropwatch_private.fieldlens_plans to authenticated;
create policy fieldlens_plans_admin on cropwatch_private.fieldlens_plans for select to authenticated
  using ((select cropwatch_private.current_role()) = 'administrator');

create function public.cw_fieldlens_patterns() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  cutoff timestamp := date_trunc('month', now() at time zone 'Asia/Manila');
begin
  if cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only administrators can open this summary.';
  end if;
  -- Phase 2 already suppresses groups below five distinct farmers and filters
  -- mixed, rejected, unlocated and partial-month reviews. Never fill gaps with zero.
  return (with months as materialized (
    select * from jsonb_to_recordset(public.cw_fieldlens_summary())
      as m(month text, area text, crop text, sign text, total integer)
  ), pairs as (
    select md5(jsonb_build_array(a.month,b.month,b.area,lower(b.crop),b.sign,a.total,b.total)::text) as key,
      b.area,b.crop,b.sign,a.month as earlier,b.month as recent,a.total as previous,b.total as current,
      b.total >= 2 * a.total as flagged
    from months a join months b on a.month < b.month and a.area=b.area
      and lower(a.crop)=lower(b.crop) and a.sign=b.sign
  )
  select coalesce(jsonb_agg(to_jsonb(g) || jsonb_build_object('choice',p.choice,'revision',coalesce(p.revision,0),
    'decided_at',p.decided_at,'cases',case when p.choice='visit' then (
      select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'reference_number',c.reference_number,'status',c.status)
        order by c.created_at desc,c.id),'[]'::jsonb)
      from (
        select i.id,i.reference_number,i.status,r.created_at
        from public.fieldlens_reviews r join public.incidents i on i.id=r.incident_id
        join public.assignments a on a.incident_id=i.id
        where r.created_at >= ((cutoff-interval '1 month') at time zone 'Asia/Manila')
          and r.created_at < (cutoff at time zone 'Asia/Manila') and r.sign=g.sign
          and i.municipality_code=g.area and lower(btrim(i.crop))=lower(g.crop)
          and i.status in ('Assigned','Under Investigation','Needs More Information','Verified')
          and cropwatch_private.can_read_case(i.id)
        order by r.created_at desc,i.id limit 5
      ) c
    ) else '[]'::jsonb end) order by g.flagged desc,(g.current-g.previous) desc,g.area,g.crop,g.sign),'[]'::jsonb)
  from pairs g left join cropwatch_private.fieldlens_plans p on p.pattern_key=g.key);
end;
$$;

-- Only this private routine can write the office record and audit event together.
create function cropwatch_private.save_fieldlens_plan(p_key text,p_choice text,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := cropwatch_private.active_user_id();
  pattern jsonb;
  saved cropwatch_private.fieldlens_plans;
begin
  if actor is null or actor is distinct from auth.uid() or cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only administrators can save a follow-up.';
  end if;
  if p_key is null or p_key !~ '^[0-9a-f]{32}$' or p_choice is null or p_choice not in ('coverage','visit','monitor')
      or p_revision is null or p_revision not between 0 and 2147483646 then
    raise exception using errcode='22023',message='Choose a follow-up for this comparison.';
  end if;
  select x into pattern from jsonb_array_elements(public.cw_fieldlens_patterns()) x where x->>'key'=p_key;
  if not found then
    raise exception using errcode='CW409',message='This comparison has changed. Refresh analytics.';
  end if;
  if p_revision = 0 then
    insert into cropwatch_private.fieldlens_plans(pattern_key,choice,decided_by)
      values(p_key,p_choice,actor) on conflict do nothing returning * into saved;
  else
    update cropwatch_private.fieldlens_plans set choice=p_choice,revision=revision+1,decided_by=actor,decided_at=now()
      where pattern_key=p_key and revision=p_revision returning * into saved;
  end if;
  if found then
    insert into public.audit_events(actor_id,action,details) values(actor,'fieldlens_plan',
      (pattern - 'cases' - 'decided_at') || jsonb_build_object('choice',saved.choice,'revision',saved.revision));
  else
    -- A lost response may be retried by the same administrator.
    select * into saved from cropwatch_private.fieldlens_plans where pattern_key=p_key;
    if not found or saved.revision<>p_revision+1 or saved.decided_by<>actor or saved.choice<>p_choice then
      raise exception using errcode='CW409',message='The follow-up has changed. Refresh analytics.';
    end if;
  end if;
  select x into pattern from jsonb_array_elements(public.cw_fieldlens_patterns()) x where x->>'key'=p_key;
  if not found then
    raise exception using errcode='CW409',message='This comparison has changed. Refresh analytics.';
  end if;
  return pattern;
end;
$$;
create function public.cw_save_fieldlens_plan(p_key text,p_choice text,p_revision integer)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.save_fieldlens_plan(p_key,p_choice,p_revision);
$$;
revoke all on function public.cw_fieldlens_patterns(), public.cw_save_fieldlens_plan(text,text,integer),
  cropwatch_private.save_fieldlens_plan(text,text,integer) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_patterns(), public.cw_save_fieldlens_plan(text,text,integer),
  cropwatch_private.save_fieldlens_plan(text,text,integer) to authenticated;
commit;
