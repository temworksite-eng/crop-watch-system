begin;

-- A farmer owns one editable observation per published FieldLens advisory.
-- Linking an already submitted report is separate from submitting or reviewing it.
create table cropwatch_private.fieldlens_followups (
  advisory_id uuid not null references cropwatch_private.fieldlens_briefs(advisory_id) on delete cascade,
  farmer_id uuid not null references public.profiles(id) on delete cascade,
  observation text not null check (observation in ('seen','clear','unsure')),
  incident_id uuid references public.incidents(id) on delete set null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key(advisory_id,farmer_id),
  check (observation<>'clear' or incident_id is null)
);
create index fieldlens_followups_farmer on cropwatch_private.fieldlens_followups(farmer_id);
create index fieldlens_followups_case on cropwatch_private.fieldlens_followups(incident_id);
alter table cropwatch_private.fieldlens_followups enable row level security;
revoke all on cropwatch_private.fieldlens_followups from public,anon,authenticated;

-- The same eligibility check backs the picker and the write. No one can link
-- another farmer's report or a case from before this notice was published.
create function cropwatch_private.followup_reports(owner_id uuid, notice cropwatch_private.mao_advisories)
returns table(id uuid, reference_number text, observed_on date)
language sql stable set search_path='' as $$
  select i.id,i.reference_number::text,i.observed_on from public.incidents i
  where i.farmer_id=owner_id and i.municipality_code=notice.area_code
    and lower(btrim(i.crop))=lower(notice.crop) and i.status<>'Rejected'
    and i.created_at>=notice.published_at and coalesce(i.observed_to,i.observed_on)>=(notice.published_at at time zone 'Asia/Manila')::date
  order by i.created_at desc,i.id;
$$;
revoke all on function cropwatch_private.followup_reports(uuid,cropwatch_private.mao_advisories) from public,anon,authenticated;

create function cropwatch_private.fieldlens_followups(op text,a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=cropwatch_private.active_user_id();
  who text:=cropwatch_private.current_role();
  today date:=(now() at time zone 'Asia/Manila')::date;
  notice cropwatch_private.mao_advisories;
  response cropwatch_private.fieldlens_followups;
  target uuid:=(a->>'id')::uuid;
  report uuid:=(a->>'report')::uuid;
  choice text:=a->>'observation';
  expected integer:=(a->>'revision')::integer;
  closed boolean;
begin
  if actor is null or actor is distinct from auth.uid() or who is null then raise insufficient_privilege; end if;
  if op in ('mine','save') then
    if who<>'farmer' then raise insufficient_privilege; end if;
    select n.* into notice from cropwatch_private.mao_advisories n
      join cropwatch_private.fieldlens_briefs b on b.advisory_id=n.id
      where n.id=target and n.state='published' and n.audience in ('all','farmer')
        and (exists(select from cropwatch_private.advisory_areas ar where ar.owner_id=actor
             and cropwatch_private.advisory_scope_contains(n.area_code,coalesce(ar.village,ar.city)))
          or exists(select from public.notifications p where p.advisory_id=n.id and p.recipient_id=actor))
      for share of n;
    if not found then
      if op='mine' then return null; end if;
      raise insufficient_privilege;
    end if;
    closed:=notice.archived_at is not null or coalesce(notice.expires_on,today)<today;
    if op='save' then
      if closed then raise exception using errcode='CW409',message='This advisory is closed for responses.'; end if;
      if choice is null or choice not in ('seen','clear','unsure') or (choice='clear' and report is not null)
        or expected is null or expected not between 0 and 2147483646 then raise invalid_parameter_value; end if;
      if report is not null and not exists(select from cropwatch_private.followup_reports(actor,notice) r where r.id=report)
        then raise exception using errcode='CW409',message='Choose a current matching report.'; end if;
      if expected=0 then
        insert into cropwatch_private.fieldlens_followups(advisory_id,farmer_id,observation,incident_id)
          values(target,actor,choice,report) on conflict do nothing returning * into response;
      else
        update cropwatch_private.fieldlens_followups set observation=choice,incident_id=report,
          updated_at=now(),revision=revision+1 where advisory_id=target and farmer_id=actor and revision=expected
          returning * into response;
      end if;
      if not found then
        select * into response from cropwatch_private.fieldlens_followups where advisory_id=target and farmer_id=actor;
        if not found or response.revision<>expected+1 or response.observation<>choice
            or response.incident_id is distinct from report then
          raise exception using errcode='CW409',message='Your response changed. Refresh before saving.';
        end if;
      end if;
    else
      select * into response from cropwatch_private.fieldlens_followups where advisory_id=target and farmer_id=actor;
    end if;
    return jsonb_build_object('closed',closed,'observation',response.observation,'report',response.incident_id,
      'revision',coalesce(response.revision,0),'updatedAt',response.updated_at,'reports',
      case when closed then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(r))
        from cropwatch_private.followup_reports(actor,notice) r),'[]'::jsonb) end);
  end if;

  if who not in ('technician','administrator') then raise insufficient_privilege; end if;
  if op='case' then
    if not cropwatch_private.can_read_case(target) then raise insufficient_privilege; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('title',n.title,'publishedAt',n.published_at,
        'observation',f.observation) order by n.published_at desc,n.id),'[]'::jsonb)
      from cropwatch_private.fieldlens_followups f join cropwatch_private.mao_advisories n on n.id=f.advisory_id
      where f.incident_id=target and n.state='published');
  end if;
  if op is distinct from 'outcomes' then raise insufficient_privilege; end if;

  -- Individual choices are shared only on an explicitly linked case. Staff
  -- see links under current case access, independently of publishing grants.
  return (with published as (
    select n.id,n.title,n.area_code,n.crop,n.published_at,
      n.archived_at is not null or coalesce(n.expires_on,today)<today as closed
    from cropwatch_private.mao_advisories n join cropwatch_private.fieldlens_briefs b on b.advisory_id=n.id
    where n.state='published'
  ), links as (
    select f.advisory_id,jsonb_agg(jsonb_build_object('id',i.id,'reference',i.reference_number,
      'status',i.status,'reviewed',r.incident_id is not null) order by i.created_at desc,i.id) as cases
    from cropwatch_private.fieldlens_followups f join public.incidents i on i.id=f.incident_id
      left join public.fieldlens_reviews r on r.incident_id=i.id
    where cropwatch_private.can_read_case(i.id) group by f.advisory_id
  ), counts as (
    select advisory_id,count(*) as total,count(*) filter(where observation='seen') as seen,
      count(*) filter(where observation='clear') as clear,count(*) filter(where observation='unsure') as unsure
    from cropwatch_private.fieldlens_followups where who='administrator' group by advisory_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'title',n.title,'area',n.area_code,'crop',n.crop,
    'publishedAt',n.published_at,'closed',n.closed,'cases',coalesce(l.cases,'[]'::jsonb))
    || case when who='administrator' then jsonb_build_object(
      'responses',case when c.total>=5 then c.total end,
      'breakdown',case when n.closed and c.total>=5 and c.seen not between 1 and 4
        and c.clear not between 1 and 4 and c.unsure not between 1 and 4
        then jsonb_build_object('seen',c.seen,'clear',c.clear,'unsure',c.unsure) end)
      else '{}'::jsonb end order by n.published_at desc,n.id),'[]'::jsonb)
  from published n left join links l on l.advisory_id=n.id left join counts c on c.advisory_id=n.id
  where who='administrator' or l.cases is not null);
end; $$;
create function public.cw_fieldlens_followups(op text,a jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_followups(op,a);
$$;
revoke all on function public.cw_fieldlens_followups(text,jsonb),cropwatch_private.fieldlens_followups(text,jsonb)
  from public,anon,authenticated;
grant execute on function public.cw_fieldlens_followups(text,jsonb),cropwatch_private.fieldlens_followups(text,jsonb)
  to authenticated;
commit;
