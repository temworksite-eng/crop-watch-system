# CropWatch 2.1.0 release status

For the connected project's current verification and remaining gates, see [Connected release review](VERIFICATION_2.1.1.md#connected-release-review). Historical baseline entries follow.

“Complete and verified” below applies to the narrow check named in the row. Device, hosted service and field evidence have separate gates.

| Requirement | Status | Verification or blocker |
| --- | --- | --- |
| Source inspection and original test baseline | complete and verified | Audited the supplied archive. 36 original tests and baseline type check passed. Nine original migrations match the supplied bytes. |
| Additive migration behavior and existing workflows in isolated PostgreSQL | complete and verified | Role checks, case scope, SQL migration fixtures, idempotency, account rules, signed gateway replays, alert events and upload recovery passed. |
| Express migration, real Supabase Auth and private Storage | code complete—external verification required | New migrations and staging guide are included. The release has yet to be exercised with the intended hosted Auth and Storage sessions. |
| Android native sign-in, report workflow, case screens and five destinations | code complete—external verification required | Source and installable preview use the existing Expo and Express architecture. Physical device roles, small layouts, keyboard and accessibility need acceptance. |
| Android and web camera evidence workflow | code complete—external verification required | Web capture and fallback were exercised in Chromium. Android uses native capture, opt-in periodic highlighting and standard camera/gallery. Physical guidance quality, battery, speed and lower-end device support remain open. |
| Spatial AR or validated suspicious-region overlay | blocked with evidence | RGB framing outlines visible green regions. Distance is a relative hint. No validated condition segmentation model or spatial camera platform evidence was supplied. WebXR and precise distance are outside the shipped guidance. |
| Consent, research jobs, withdrawal, rollout and Technician review | code complete—external verification required | Isolated SQL and server tests exercised the real job and review paths. A hosted staging worker and private sample attachments are still needed for field acceptance. |
| Active AI suggestions and on-device inference | blocked with evidence | The trained CC BY 4.0 rice candidate failed both the validation and held-out quality gates. Public and on-device suggestions remain unavailable. |
| Station configuration, signed read ingestion, alerts, maps and gateway | code complete—external verification required | Python, HTTP and SQL acceptance passed using independent fixtures. Install a real calibrated gateway and rehearse outage, rotation and alerts with both clients. |
| Real sensor field service | blocked with evidence | No physical station, calibration log or end-to-end physical reading was available. The BME280 adapter emits provisional measurements until its installed channel is validated. |
| Push queue, quiet hours, inbox and generic authorized targets | code complete—external verification required | SQL fixtures and mocked Expo sends/receipts passed. Real device registration and foreground/background/terminated delivery need EAS and FCM V1. |
| Live FCM V1 delivery | blocked with evidence | The provided archive contained no intended Firebase/Expo credentials or device. The compiled preview does not enable live push. |
| Mobile offline media, resumable parts and own-data cache | code complete—external verification required | Existing queues plus a local full HTTP/SQL/quarantine test verified commit loss, retransmission, and one validated attachment. Test actual device termination, airplane mode and hosted Storage. |
| Analytics, privacy suppression and scaling handoff | code complete—external verification required | Aggregates and isolated load measurements are included. Hosted query plans, real data and archive restore remain open. |
| Operational external warehouse and forecasting | blocked with evidence | Resumable daily aggregate export is supplied. No platform, credentials, authorization for paid infrastructure or independent forecast data was supplied. |
| Curated locale copy, browser widths and keyboard navigation | code complete—external verification required | Browser sign-in was checked at 320/360/375/390/430/820 CSS pixels and camera fallback in Cebuano. Complete physical Android TalkBack and translation review remain open. |
| Xamarin, Capacitor, separate native app, VR, and 5G as a feature | excluded | The release continues to use React Native and Expo. |
| Production deployment and migrations | excluded | The user requested explicit approval before changing production. All database and build work was local and isolated. |
