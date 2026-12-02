begin;

-- Reuse the existing queue claims and return only the metadata needed for fixed preview text.
-- Existing workers can keep using the original functions during rollout.
create function public.cw_web_push_preview_claim(p_limit integer)
returns table(
  notification_id uuid, subscription_id uuid, lease uuid, endpoint text,
  p256dh text, auth_key text, attempts integer, locale text, preview_type text
)
language sql security invoker set search_path = '' as $$
  select job.*, coalesce('case_action:' || action.action_type, notice.event_type)
    from public.cw_web_push_claim(p_limit) job
    join public.notifications notice on notice.id = job.notification_id
    left join public.case_actions action on action.id = notice.case_action_id
      and notice.event_type = 'case_action';
$$;

create function public.cw_mobile_push_preview_claim(p_limit integer)
returns table(
  notification_id uuid, device_id uuid, lease uuid, push_token text,
  ticket text, attempts integer, locale text, preview_type text
)
language sql security invoker set search_path = '' as $$
  select job.*, coalesce(preferences.language, 'en')::text,
         coalesce('case_action:' || action.action_type, notice.event_type)
    from public.cw_mobile_push_claim(p_limit) job
    join public.notifications notice on notice.id = job.notification_id
    left join public.account_preferences preferences on preferences.profile_id = notice.recipient_id
    left join public.case_actions action on action.id = notice.case_action_id
      and notice.event_type = 'case_action';
$$;

revoke all on function public.cw_web_push_preview_claim(integer),
  public.cw_mobile_push_preview_claim(integer) from public, anon, authenticated;
grant execute on function public.cw_web_push_preview_claim(integer),
  public.cw_mobile_push_preview_claim(integer) to service_role;

notify pgrst, 'reload schema';
commit;
