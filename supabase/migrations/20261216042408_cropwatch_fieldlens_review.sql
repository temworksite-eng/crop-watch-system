begin;

-- One final visual review per case. A review never writes to diagnoses or case status.
create table public.fieldlens_reviews (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  version smallint not null default 1 check (version = 1),
  sign text not null check (sign in ('spots','holes','yellow','wilt','mixed')),
  photo_id uuid references public.incident_photos(id) on delete cascade,
  media_id uuid references public.case_attachments(id) on delete cascade,
  second_photo_id uuid references public.incident_photos(id) on delete cascade,
  second_media_id uuid references public.case_attachments(id) on delete cascade,
  check (num_nonnulls(photo_id,media_id)=1 and num_nonnulls(second_photo_id,second_media_id)<=1)
);
create index fieldlens_review_author on public.fieldlens_reviews(reviewer_id);
create index fieldlens_review_date on public.fieldlens_reviews(created_at);
create index fieldlens_review_photo on public.fieldlens_reviews(photo_id);
create index fieldlens_review_media on public.fieldlens_reviews(media_id);
create index fieldlens_second_photo on public.fieldlens_reviews(second_photo_id);
create index fieldlens_second_media on public.fieldlens_reviews(second_media_id);
alter table public.fieldlens_reviews enable row level security;
revoke all on public.fieldlens_reviews from public,anon,authenticated;
grant select on public.fieldlens_reviews to authenticated;
create policy fieldlens_staff_read on public.fieldlens_reviews for select to authenticated using (
  (select cropwatch_private.current_role()) in ('technician','administrator')
  and cropwatch_private.can_read_case(incident_id)
);

-- Serialize against reassignment and case transitions, even for direct RPC callers.
create function cropwatch_private.record_fieldlens(p_case uuid, p_sign text, p_views text[])
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := cropwatch_private.active_user_id();
  item public.incidents;
  prior public.fieldlens_reviews;
  photos uuid[] := '{}';
  media uuid[] := '{}';
  first_digest text;
  media_digest text;
  n integer;
  ref text;
  key_id uuid;
begin
  if actor is null or actor is distinct from auth.uid() or cropwatch_private.current_role() is distinct from 'technician' then
    raise exception using errcode='42501',message='Only the assigned technician can record a visual review.';
  end if;
  select * into item from public.incidents where id=p_case for update;
  perform 1 from public.assignments where incident_id=p_case and technician_id=actor for update;
  if not found or item.id is null or not cropwatch_private.can_read_case(p_case) then
    raise exception using errcode='42501',message='Check your current assignment before reviewing photos.';
  end if;
  if p_sign is null or p_sign not in ('spots','holes','yellow','wilt','mixed')
     or p_views is null or cardinality(p_views) not between 1 and 2 or array_ndims(p_views)<>1 or array_lower(p_views,1)<>1 then
    raise exception using errcode='22023',message='Choose a visible sign and one or two photos.';
  end if;
  for n in 1..cardinality(p_views) loop
    ref := p_views[n];
    if ref is null or ref !~ '^(photos|media)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode='22023',message='Choose a photo from this report.';
    end if;
    key_id := split_part(ref,'/',2)::uuid;
    if split_part(ref,'/',1)='photos' then
      photos[n] := key_id;
      perform 1 from public.incident_photos where id=key_id and incident_id=p_case for key share;
    else
      media[n] := key_id;
      select s.digest into media_digest from public.case_attachments a
        join cropwatch_private.staged_media s on s.id=a.id
        where a.id=key_id and a.incident_id=p_case and a.uploaded_by=item.farmer_id and a.content_type='image/webp'
          and (a.action_id is null or exists (
            select 1 from public.case_actions c where c.id=a.action_id and c.incident_id=p_case
              and c.actor_id=item.farmer_id and c.action_type='clarify' and c.visibility='farmer'
          )) for key share of a;
    end if;
    if not found then
      raise exception using errcode='22023',message='Choose a farmer photo from this report or a reply.';
    end if;
    if n=1 then first_digest := media_digest; end if;
  end loop;
  if p_views[1]=p_views[2] or (cardinality(p_views)=2 and media[2] is not null and first_digest=media_digest) then
    raise exception using errcode='22023',message='Choose a different second photo or review one photo.';
  end if;
  select * into prior from public.fieldlens_reviews where incident_id=p_case;
  if found then
    if (prior.reviewer_id,prior.sign,prior.photo_id,prior.media_id,prior.second_photo_id,prior.second_media_id)
       is not distinct from (actor,p_sign,photos[1],media[1],photos[2],media[2]) then return; end if;
    raise exception using errcode='CW409',message='A visual review already exists. Refresh this case.';
  end if;
  if item.status not in ('Under Investigation','Verified') then
    raise exception using errcode='CW409',message='Refresh the case and check its current review stage.';
  end if;
  insert into public.fieldlens_reviews(incident_id,reviewer_id,sign,photo_id,media_id,second_photo_id,second_media_id)
    values(p_case,actor,p_sign,photos[1],media[1],photos[2],media[2]);
  insert into public.audit_events(actor_id,action,details) values(actor,'fieldlens_review',jsonb_build_object('case_id',p_case));
end;
$$;
create function public.cw_record_fieldlens(p_case uuid,p_sign text,p_views text[])
returns void language sql security invoker set search_path='' as $$
  select cropwatch_private.record_fieldlens(p_case,p_sign,p_views);
$$;

-- Closed calendar months prevent a rolling day filter from revealing a single new review.
create function public.cw_fieldlens_summary() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare cutoff timestamp := date_trunc('month',now() at time zone 'Asia/Manila');
begin
  if cropwatch_private.current_role() is distinct from 'administrator' then
    raise exception using errcode='42501',message='Only administrators can open this summary.';
  end if;
  return (with groups as (
    select to_char(r.created_at at time zone 'Asia/Manila','YYYY-MM') as month,
      i.municipality_code as area, min(btrim(i.crop)) as crop, r.sign, count(distinct i.farmer_id)::integer as total
    from public.fieldlens_reviews r join public.incidents i on i.id=r.incident_id
    where r.created_at >= ((cutoff-interval '2 months') at time zone 'Asia/Manila')
      and r.created_at < (cutoff at time zone 'Asia/Manila')
      and r.sign <> 'mixed' and i.municipality_code is not null and i.status <> 'Rejected'
    group by 1,i.municipality_code,lower(btrim(i.crop)),r.sign
    having count(distinct i.farmer_id)>=5
  ) select coalesce(jsonb_agg(g order by g.month desc,g.area,g.crop,g.sign),'[]'::jsonb) from groups g);
end;
$$;
revoke all on function cropwatch_private.record_fieldlens(uuid,text,text[]), public.cw_record_fieldlens(uuid,text,text[]),
  public.cw_fieldlens_summary() from public,anon,authenticated;
grant execute on function cropwatch_private.record_fieldlens(uuid,text,text[]), public.cw_record_fieldlens(uuid,text,text[]),
  public.cw_fieldlens_summary() to authenticated;
commit;
