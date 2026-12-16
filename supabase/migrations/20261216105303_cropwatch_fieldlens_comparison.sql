begin;

-- Permission belongs to a single report. An absent row means no permission.
create table cropwatch_private.comparison_consent (
  incident_id uuid primary key references public.incidents(id) on delete cascade,
  allowed boolean not null,
  revision integer not null check (revision > 0),
  updated_at timestamptz not null default now()
);
create table cropwatch_private.comparison_feedback (
  incident_id uuid references cropwatch_private.comparison_consent(incident_id) on delete cascade,
  reviewed_id uuid references public.fieldlens_reviews(incident_id) on delete cascade,
  technician_id uuid references public.profiles(id) on delete cascade,
  useful boolean not null,
  updated_at timestamptz not null default now(),
  primary key (incident_id, reviewed_id, technician_id),
  check (incident_id <> reviewed_id)
);
create index comparison_review on cropwatch_private.comparison_feedback(reviewed_id);
create index comparison_technician on cropwatch_private.comparison_feedback(technician_id);
alter table cropwatch_private.comparison_consent enable row level security;
alter table cropwatch_private.comparison_feedback enable row level security;
revoke all on cropwatch_private.comparison_consent, cropwatch_private.comparison_feedback
  from public, anon, authenticated, service_role;

-- Resolve only immutable report photos and the farmer's visible clarification photos.
create function cropwatch_private.comparison_photos(p_case uuid)
returns table(ref text, path text, reply boolean) language sql stable set search_path='' as $$
  select 'photos/'||p.id, p.object_path, false from public.incident_photos p
    where p.incident_id=p_case and p.content_type='image/webp'
  union all
  select 'media/'||m.id, m.object_path, m.action_id is not null
    from public.case_attachments m join public.incidents i on i.id=m.incident_id
    where i.id=p_case and m.uploaded_by=i.farmer_id and m.content_type='image/webp'
      and (m.action_id is null or exists (
        select 1 from public.case_actions a where a.id=m.action_id and a.incident_id=i.id
          and a.actor_id=i.farmer_id and a.action_type='clarify' and a.visibility='farmer'
      ));
$$;
revoke all on function cropwatch_private.comparison_photos(uuid) from public,anon,authenticated,service_role;

-- Only the server may use this interface. Never return its storage paths or
-- report identifiers to a client. Check both assignments and both permissions.
create function cropwatch_private.fieldlens_comparison(p_actor uuid, p_session uuid, p_case uuid, op text, a jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  item public.incidents;
  permission cropwatch_private.comparison_consent;
  requested boolean := (a->>'allowed')::boolean;
  selected text[];
  assigned timestamptz;
  pictures jsonb;
  matches jsonb;
  current_sign text;
  snapshot text;
  other uuid := (a->>'candidate')::uuid;
begin
  if not cropwatch_private.mobile_session_valid(p_actor,p_session) then raise insufficient_privilege; end if;
  select role into who from public.profiles where id=p_actor and active;
  if op in ('permission','save') then
    if who is distinct from 'farmer' then raise insufficient_privilege; end if;
    perform 1 from public.incidents where id=p_case and farmer_id=p_actor for update;
    if not found then raise insufficient_privilege; end if;
    select * into permission from cropwatch_private.comparison_consent where incident_id=p_case;
    if op='save' then
      if requested is null or (a->>'revision')::integer is null then raise invalid_parameter_value; end if;
      if requested is distinct from coalesce(permission.allowed,false) then
        if (a->>'revision')::integer <> coalesce(permission.revision,0) then
          raise exception using errcode='CW409',message='Refresh the comparison permission before saving.';
        end if;
        insert into cropwatch_private.comparison_consent as c (incident_id,allowed,revision)
          values(p_case,requested,1) on conflict(incident_id) do update
          set allowed=requested,revision=c.revision+1,updated_at=now() returning * into permission;
        if not requested then
          delete from cropwatch_private.comparison_feedback where incident_id=p_case or reviewed_id=p_case;
        end if;
        insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_permission',
          jsonb_build_object('case_id',p_case,'allowed',requested,'revision',permission.revision));
      end if;
    end if;
    return jsonb_build_object('allowed',coalesce(permission.allowed,false),'revision',coalesce(permission.revision,0));
  end if;
  if who is distinct from 'technician' or op is null or op not in ('search','feedback') then
    raise insufficient_privilege;
  end if;
  if op='feedback' then
    -- Lock in UUID order so withdrawal cannot race a rating.
    perform 1 from cropwatch_private.comparison_consent where incident_id in (p_case,other)
      order by incident_id for share;
    perform 1 from public.assignments where incident_id in (p_case,other) order by incident_id for share;
  end if;
  select i.* into item from public.incidents i join public.profiles f on f.id=i.farmer_id
    where i.id=p_case and f.active and f.role='farmer'
      and i.status in ('Assigned','Under Investigation','Needs More Information','Verified');
  select assigned_at into assigned from public.assignments where incident_id=p_case and technician_id=p_actor;
  if item.id is null or assigned is null then raise insufficient_privilege; end if;
  select * into permission from cropwatch_private.comparison_consent where incident_id=p_case and allowed;
  if not found then
    if op='feedback' then raise insufficient_privilege; end if;
    return jsonb_build_object('allowed',false);
  end if;
  selected := array(select jsonb_array_elements_text(a->'views'));
  select jsonb_agg(p order by array_position(selected,p.ref)) into pictures
    from cropwatch_private.comparison_photos(p_case) p where p.ref=any(selected);
  if cardinality(selected) not between 1 and 2 or coalesce(jsonb_array_length(pictures),0)<>cardinality(selected)
    then raise invalid_parameter_value using message='Choose one or two different farmer photos from this report.'; end if;
  select sign into current_sign from public.fieldlens_reviews where incident_id=p_case;

  with eligible as (
    select r.*, c.revision, t.assigned_at
      from public.fieldlens_reviews r
      join public.incidents i on i.id=r.incident_id
      join public.profiles f on f.id=i.farmer_id and f.active and f.role='farmer'
      join public.assignments t on t.incident_id=i.id and t.technician_id=p_actor
      join cropwatch_private.comparison_consent c on c.incident_id=i.id and c.allowed
      where i.id<>p_case and lower(btrim(i.crop))=lower(btrim(item.crop))
        and i.status in ('Verified','Resolved','Closed') and i.verified_at is not null and r.sign<>'mixed'
      order by r.created_at desc,r.incident_id limit 10
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',e.incident_id,'sign',e.sign,'revision',e.revision,
    'assigned',e.assigned_at,'reviewed',e.created_at,'photos',v.photos,'useful',b.useful)
    order by e.created_at desc,e.incident_id),'[]'::jsonb) into matches
    from eligible e cross join lateral (
      select jsonb_agg(p order by p.ref) photos from cropwatch_private.comparison_photos(e.incident_id) p
        where p.ref in ('photos/'||e.photo_id,'media/'||e.media_id,'photos/'||e.second_photo_id,'media/'||e.second_media_id)
    ) v left join cropwatch_private.comparison_feedback b on b.incident_id=p_case
        and b.reviewed_id=e.incident_id and b.technician_id=p_actor
    where v.photos is not null;

  -- Change detector only. The server separately authenticates each result token.
  snapshot := md5(jsonb_build_array(p_case,assigned,permission.revision,current_sign,pictures,item.crop,
    (select jsonb_agg(m-'useful' order by m->>'id') from jsonb_array_elements(matches) m))::text);
  if op='feedback' then
    if (a->>'snapshot') is distinct from snapshot or (a->>'useful') is null or
       not exists (select 1 from jsonb_array_elements(matches) m where (m->>'id')::uuid=other) then
      raise exception using errcode='CW409',message='Run the comparison again before rating a match.';
    end if;
    insert into cropwatch_private.comparison_feedback as b(incident_id,reviewed_id,technician_id,useful)
      values(p_case,other,p_actor,(a->>'useful')::boolean)
      on conflict (incident_id,reviewed_id,technician_id) do update set useful=excluded.useful,updated_at=now()
        where b.useful<>excluded.useful;
    return jsonb_build_object('useful',(a->>'useful')::boolean);
  end if;
  return jsonb_build_object('allowed',true,'snapshot',snapshot,'photos',pictures,'sign',current_sign,
    'description',item.description,'candidates',matches);
end;
$$;
create function public.cw_fieldlens_comparison(p_actor uuid,p_session uuid,p_case uuid,op text,a jsonb)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_comparison(p_actor,p_session,p_case,op,a);
$$;
revoke all on function cropwatch_private.fieldlens_comparison(uuid,uuid,uuid,text,jsonb),
  public.cw_fieldlens_comparison(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_comparison(uuid,uuid,uuid,text,jsonb),
  public.cw_fieldlens_comparison(uuid,uuid,uuid,text,jsonb) to service_role;
commit;
