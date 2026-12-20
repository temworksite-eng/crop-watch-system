begin;

-- Match exchanges within the database. Neither the application nor its clients
-- need action text, row identifiers, participant lists or per-farmer histories.
create function public.cw_fieldlens_trends(p_actor uuid,p_session uuid,p_days integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  boundary date := (now() at time zone 'Asia/Manila')::date - 9;
  start_at timestamptz;
  divide_at timestamptz;
  stop_at timestamptz;
begin
  if (auth.uid() is not null and auth.uid() is distinct from p_actor)
    or cropwatch_private.mobile_session_valid(p_actor,p_session) is not true
    or not exists(select from public.profiles where id=p_actor and active and role='administrator')
  then raise insufficient_privilege; end if;
  if p_days is null or p_days not in (30,90,365) then raise invalid_parameter_value; end if;
  start_at:=(boundary-2*p_days)::timestamp at time zone 'Asia/Manila';
  divide_at:=(boundary-p_days)::timestamp at time zone 'Asia/Manila';
  stop_at:=boundary::timestamp at time zone 'Asia/Manila';

  return (with requests as (
    select a.incident_id,a.id,i.farmer_id,a.created_at as asked,
      case when a.created_at<divide_at then 'previous' else 'recent' end as period
    from public.case_actions a join public.incidents i on i.id=a.incident_id
    where a.created_at>=start_at and a.created_at<stop_at and a.action_type='request_info'
      and a.actor_role='technician' and a.visibility='farmer' and btrim(a.message)<>''
      and a.status_before='Under Investigation' and a.status_after='Needs More Information'
      and lower(btrim(i.crop, E' \t\n\r\f\013' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        not in ('rice','palay','humay','')
  ), matched as (
    select r.*,reply.answered,
      exists(select from public.case_actions n where n.incident_id=r.incident_id
        and n.created_at>r.asked and n.created_at<=r.asked+interval '168 hours'
        and n.action_type='request_info' and n.actor_role='technician' and n.visibility='farmer'
        and n.status_before='Under Investigation' and n.status_after='Needs More Information'
        and btrim(n.message)<>'') as repeated
    from requests r left join lateral (
      -- A newer request or an invalid exchange blocks a match, as in Phase 23.
      select case when a.action_type='clarify' and a.actor_role='farmer' and a.actor_id=r.farmer_id
        and a.visibility='farmer' and a.status_before='Needs More Information'
        and a.status_after='Under Investigation' and a.created_at>r.asked then a.created_at end as answered
      from public.case_actions a where a.incident_id=r.incident_id and a.id<>r.id
        and a.created_at>=r.asked and a.created_at<=r.asked+interval '168 hours'
        and a.action_type in ('clarify','request_info')
      order by a.created_at,a.action_type desc,a.id limit 1
    ) reply on true
  ), outcomes as (
    select period,farmer_id,repeated,answered is not null as replied,
      extract(epoch from answered-asked)/3600 as hours,
      answered is not null and exists(select from public.case_actions h
        where h.incident_id=m.incident_id and h.actor_role='technician'
          and h.created_at>m.answered and h.created_at<=m.answered+interval '48 hours'
          and h.action_type in ('assessment','release_update','request_info','verify','resolve','reject')) as followed
    from matched m
  ), metrics as (
    select period,metric,count(*) as total,count(*) filter(where outcome) as n,
      count(distinct farmer_id) filter(where outcome) as yes_farmers,
      count(distinct farmer_id) filter(where not outcome) as no_farmers,
      case when metric='reply' then round((percentile_cont(0.5) within group(order by hours))::numeric,1) end as median
    from outcomes cross join lateral (values
      ('reply',replied),('repeat',repeated),('follow',case when replied then followed end)
    ) m(metric,outcome)
    where outcome is not null group by period,metric
  ), safe as (
    -- Suppress both periods when either nonempty side is below five distinct
    -- farmers. A follow-up denominator must never reveal withheld replies.
    select metric,jsonb_object_agg(period,jsonb_build_object('n',n,'total',total)
      || case when metric='reply' then jsonb_build_object('median',median) else '{}'::jsonb end) as pair
    from metrics where yes_farmers not between 1 and 4 and no_farmers not between 1 and 4
    group by metric having count(*)=2
  )
  select jsonb_build_object('days',p_days,'through',boundary-1,
    'reply',(select pair from safe where metric='reply'),
    'repeat',(select pair from safe where metric='repeat'),
    'follow',(select pair from safe where metric='follow' and exists(select from safe where metric='reply'))));
end; $$;

revoke all on function public.cw_fieldlens_trends(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.cw_fieldlens_trends(uuid,uuid,integer) to service_role;
commit;
