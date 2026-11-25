begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Supabase's RLS event trigger runs as its owner. Client execution is unnecessary.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

-- Cover application foreign keys identified by the hosted database advisor.
create index if not exists cw_fk_case_actions_ba846aa9 on public.case_actions (target_id);
create index if not exists cw_fk_case_attachments_9dac9629 on public.case_attachments (uploaded_by);
create index if not exists cw_fk_staged_media_4b92a531 on cropwatch_private.staged_media (incident_id);
create index if not exists cw_fk_station_thresholds_d486fdd3 on cropwatch_private.station_thresholds (sensor_type);
create index if not exists cw_fk_station_alerts_689cb4cf on cropwatch_private.station_alerts (acknowledged_by);
create index if not exists cw_fk_station_alerts_f7d8159c on cropwatch_private.station_alerts (resolved_by);
create index if not exists cw_fk_mobile_deliveries_d1b89de6 on cropwatch_private.mobile_deliveries (device_id);
create index if not exists cw_fk_verified_diagnoses_d727110b on public.verified_diagnoses (recorded_by);
create index if not exists cw_fk_sensor_events_6404f0bb on cropwatch_private.sensor_events (actor_id);
create index if not exists cw_fk_sensor_events_4ec56202 on cropwatch_private.sensor_events (station_id);
create index if not exists cw_fk_status_history_e09b3d04 on public.status_history (case_action_id);
create index if not exists cw_fk_findings_a7ba5b6f on public.findings (case_action_id);
create index if not exists cw_fk_ai_research_events_c60bdce3 on cropwatch_private.ai_research_events (actor_id);
create index if not exists cw_fk_ai_research_events_63fcaab7 on cropwatch_private.ai_research_events (research_id);
create index if not exists cw_fk_ai_research_74b14e42 on cropwatch_private.ai_research (farmer_id);
create index if not exists cw_fk_case_notes_6c4a9578 on public.case_notes (author_id);
create index if not exists cw_fk_case_notes_5c9efdb4 on public.case_notes (case_action_id);
create index if not exists cw_fk_audit_events_7c7a3720 on public.audit_events (actor_id);
create index if not exists cw_fk_audit_events_08cc560e on public.audit_events (subject_id);
create index if not exists cw_fk_case_events_fca396dc on public.case_events (actor_id);
create index if not exists cw_fk_case_media_caa7543c on public.case_media (uploaded_by);
create index if not exists cw_fk_analysis_reviews_57b579bb on cropwatch_private.analysis_reviews (actor_id);
create index if not exists cw_fk_notifications_85007bf4 on public.notifications (case_action_id);
create index if not exists cw_fk_mao_advisories_7e705402 on cropwatch_private.mao_advisories (author_id);

commit;

