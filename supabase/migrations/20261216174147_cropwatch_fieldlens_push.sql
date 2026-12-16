begin;

-- Keep the delivery triggers, grants and recipient checks. Only new events are queued.
create or replace function cropwatch_private.enqueue_mobile_notification()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.event_type in (
    'report_submitted','case_assigned','case_reassigned','information_requested','farmer_reply','case_status',
    'case_action','farmer_update','staff_message','work_request','work_completed','verified_finding',
    'station_offline','station_threshold','mao_advisory','field_visit','field_recovery') then
    insert into cropwatch_private.mobile_deliveries(notification_id,device_id)
      select new.id,d.id from cropwatch_private.mobile_devices d
      where d.profile_id=new.recipient_id and cropwatch_private.mobile_device_can_receive(d.profile_id,d.session_id,new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace function cropwatch_private.enqueue_web_push_notification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.event_type in (
    'report_submitted','case_assigned','case_reassigned','information_requested','farmer_reply','case_status',
    'case_action','farmer_update','staff_message','work_request','work_completed','verified_finding',
    'station_offline','station_threshold','mao_advisory','field_visit','field_recovery'
  ) then
    insert into cropwatch_private.web_push_deliveries(notification_id,subscription_id)
      select new.id,s.id from cropwatch_private.web_push_subscriptions s where s.profile_id = new.recipient_id
        and cropwatch_private.mobile_device_can_receive(s.profile_id,s.session_id,new.id)
      on conflict do nothing;
  end if;
  return new;
end;
$$;

commit;
