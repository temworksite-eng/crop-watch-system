-- Retire removed AI/sensor API entry points without deleting historical records.
-- Apply alongside the core-only web release and compatible Android update.
do $retire$
declare target record;
begin
  for target in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as arguments
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname = any(array[
      'cw_ai_consent',
      'cw_ai_research',
      'cw_ai_review',
      'cw_analysis_authorized',
      'cw_analysis_case',
      'cw_analysis_claim',
      'cw_analysis_finish',
      'cw_analysis_queue',
      'cw_analysis_register',
      'cw_analysis_review',
      'cw_analysis_settings',
      'cw_field_preferences',
      'cw_manage_photo_analysis',
      'cw_operations_analytics',
      'cw_photo_request_available',
      'cw_request_photo_analysis',
      'cw_set_field_preference',
      'cw_station_assignment',
      'cw_station_ingest',
      'cw_station_ingest_signed',
      'cw_station_issue_key',
      'cw_station_manage',
      'cw_station_operate',
      'cw_station_sweep',
      'cw_station_verify_key',
      'cw_stations'
    ])
  loop
    execute format('revoke execute on function %I.%I(%s) from public, anon, authenticated, service_role',
      target.nspname,target.proname,target.arguments);
  end loop;
end
$retire$;
