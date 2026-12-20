begin;

-- Only the latest voluntary update per participant. A new confirmation
-- starts both counters over, even on a rebooking for the same date.
create table cropwatch_private.fieldlens_visit_checkins (
  incident_id uuid references cropwatch_private.fieldlens_visits(incident_id) on delete cascade,
  participant text check (participant in ('farmer','technician')),
  visit_revision int not null check (visit_revision>0),
  revision int not null check (revision>0),
  updated timestamptz not null,
  status text not null check (status in ('delayed','unavailable','clear')
    or (participant='farmer' and status='ready')
    or (participant='technician' and status in ('on_way','arrived'))),
  primary key(incident_id,participant)
);
alter table cropwatch_private.fieldlens_visit_checkins enable row level security;
revoke all on cropwatch_private.fieldlens_visit_checkins from public,anon,authenticated;

create function cropwatch_private.fieldlens_visit_checkins(p_actor uuid,p_session uuid,p_cases uuid[],
  p_status text,p_visit int,p_revision int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who text;
  v record;
  current_update cropwatch_private.fieldlens_visit_checkins%rowtype;
  stamp timestamptz;
  changed boolean:=false;
  items jsonb;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
  then raise insufficient_privilege; end if;
  if (cardinality(p_cases) between 1 and 15 and array_ndims(p_cases)=1 and p_status is not null) is not true
  then raise invalid_parameter_value; end if;
  select role::text into who from public.profiles where id=p_actor and active;
  if who is null then raise insufficient_privilege; end if;

  if p_status<>'read' then
    if who not in ('farmer','technician') or not cropwatch_private.user_reads_case(p_actor,p_cases[1])
    then raise insufficient_privilege; end if;
    if (cardinality(p_cases)=1 and p_visit>0 and p_revision between 0 and 2147483646
      and (p_status in ('delayed','unavailable','clear') or (who='farmer' and p_status='ready')
        or (who='technician' and p_status in ('on_way','arrived')))) is not true
    then raise invalid_parameter_value; end if;
    -- Same order as date and time edits. Recheck assignment, study and day under lock.
    perform 1 from public.incidents where id=p_cases[1] for update;
    perform 1 from public.assignments where incident_id=p_cases[1] for share;
    select * into v from cropwatch_private.scheduled_visit_times x where x.id=p_cases[1]
      and cropwatch_private.user_reads_case(p_actor,x.id)
      and p_actor=case who when 'farmer' then x.farmer_id else x.technician_id end;
    if not found then raise insufficient_privilege; end if;
    stamp:=clock_timestamp();
    if v.visit_revision<>p_visit or v.visit_day<>(stamp at time zone 'Asia/Manila')::date
    then raise sqlstate 'CW409'; end if;
    select * into current_update from cropwatch_private.fieldlens_visit_checkins
      where incident_id=v.id and visit_revision=v.visit_revision and participant=who;
    if coalesce(current_update.revision,0)<>p_revision then
      -- A retry after a lost response must not repeat the notification.
      if current_update.revision is distinct from p_revision+1 or current_update.status is distinct from p_status
      then raise sqlstate 'CW409'; end if;
    else
      if coalesce(current_update.status,'clear')=p_status then raise sqlstate 'CW409'; end if;
      insert into cropwatch_private.fieldlens_visit_checkins(incident_id,participant,visit_revision,revision,updated,status)
        values(v.id,who,v.visit_revision,p_revision+1,stamp,p_status)
        on conflict (incident_id,participant) do update set visit_revision=excluded.visit_revision,
          revision=excluded.revision,updated=excluded.updated,status=excluded.status;
      perform cropwatch_private.event_notice(case when who='farmer' then v.technician_id else v.farmer_id end,
        v.id,'visit-checkin:'||v.id||':'||v.visit_revision||':'||who||':'||(p_revision+1),'field_visit',
        'Field visit update','Open the report to review the visit check-in.');
      insert into public.audit_events(actor_id,action,details) values(p_actor,'fieldlens_visit_checkin',
        jsonb_build_object('incident_id',v.id,'visit_revision',v.visit_revision,'revision',p_revision+1));
      changed:=true;
    end if;
  end if;

  stamp:=coalesce(stamp,clock_timestamp());
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'day',x.visit_day,'visitRevision',x.visit_revision,
    'farmer',case when f.status is not null then jsonb_build_object('status',f.status,'updated',f.updated,'revision',f.revision) end,
    'technician',case when t.status is not null then jsonb_build_object('status',t.status,'updated',t.updated,'revision',t.revision) end
  )),'[]'::jsonb) into items
  from cropwatch_private.scheduled_visit_times x
  left join cropwatch_private.fieldlens_visit_checkins f on f.incident_id=x.id and f.visit_revision=x.visit_revision and f.participant='farmer'
  left join cropwatch_private.fieldlens_visit_checkins t on t.incident_id=x.id and t.visit_revision=x.visit_revision and t.participant='technician'
  where x.id=any(p_cases) and x.visit_day=(stamp at time zone 'Asia/Manila')::date
    and cropwatch_private.user_reads_case(p_actor,x.id)
    and (who='administrator' or (who='farmer' and p_actor=x.farmer_id) or (who='technician' and p_actor=x.technician_id));
  return jsonb_build_object('asOf',stamp,'changed',changed,'items',items);
end; $$;

create function public.cw_fieldlens_visit_checkins(p_actor uuid,p_session uuid,p_cases uuid[],
  p_status text,p_visit int,p_revision int)
returns jsonb language sql security invoker set search_path='' as $$
  select cropwatch_private.fieldlens_visit_checkins(p_actor,p_session,p_cases,p_status,p_visit,p_revision);
$$;
revoke all on function cropwatch_private.fieldlens_visit_checkins(uuid,uuid,uuid[],text,int,int),
  public.cw_fieldlens_visit_checkins(uuid,uuid,uuid[],text,int,int) from public,anon,authenticated;
grant execute on function cropwatch_private.fieldlens_visit_checkins(uuid,uuid,uuid[],text,int,int),
  public.cw_fieldlens_visit_checkins(uuid,uuid,uuid[],text,int,int) to service_role;
commit;
