# Analytics, retention and scaling

## Measure definitions

| Measure | Source and interpretation |
| --- | --- |
| Report cohorts | The existing `cw_case_analytics` reads submitted incidents in the selected rolling 30, 90 or 365 day window. The session's current case scope applies. These are distributions of submitted reports. |
| Farmer suspicion and verified finding | Existing suspected categories and separate Technician finding rows remain independent. The new verified impact rating is a separate optional Technician observation. Historical cases lacking a rating are counted as Unrecorded. |
| Barangay sample | The new operations function returns mapped barangays only to Administrators when at least five distinct Farmers in the selected cohort reported there. It omits smaller groups and exact coordinates. |
| AI research | Count current-consent jobs by status and abstention reason. Each image can yield more than one quality flag. Reviewer events are counted as actions, which can include later revisions. Class precision, recall and F1 are external benchmark figures from the pinned model, without field diagnosis claims. |
| Gateway contacts | Aggregate one row per station and UTC hour, with number of contacts. Coverage shows completed hours with at least one contact over estimated completed hours since the station or window began. Maintenance, sampling intervals above an hour and inactive periods can affect the denominator. Record this as contact coverage, not exact uptime. |
| Stations and trends | Dashboard shows current status from actual last contact and sample interval. Recent time-series samples are bounded by station and read policy. Record unavailable signals and sensors as missing. |
| Push | Count tickets, receipt acceptance, retries, invalid devices and terminal failures from worker calls. Provider receipts do not measure whether a user read a notification. |
| Sync | Count acknowledged resumable sessions, bytes in confirmed parts by part count and validated attachments from durable server events. Offline actions that never reached Express are unobserved. |
| Exports | Browser CSV uses the existing formula-safe writer. The service export publishes additive daily NDJSON with schema version, reporting day and global daily operational counts. It omits locations, people, samples, narratives, credential data and media. |

## Warehouse handoff and retention

`npm run ops:export -- /protected/cropwatch-aggregates YYYY-MM-DD` exports at most 20 closed Manila reporting days per invocation. The checkpoint only moves after the atomic day-file write. Restart from the same start date and folder. Single operator per directory. Verify checksum and write to an access-controlled archive or warehouse staging table keyed by `schema_version, day`. A replay of a date replaces the same staged aggregate. External import, reconciliation and credentials still require a selected platform.

Prune optional push/sync operational observations after 180 days and contact-hour summaries after 365 days using the explicit maintenance job. Maintain report, finding, notification and audit retention under the institution's policy. Quarantine chunks expire after 48 hours. Separate private Storage backup from database backups and rehearse restore into an isolated project before rollout.

## Scale triggers

- Use hosted staging metrics and `EXPLAIN (ANALYZE, BUFFERS)` on a copy. Check row estimates and authorization paths before adding indexes. The PGlite script exercises both query functions with generated rows and nine recorded samples per volume.
- Investigate summary tables or hourly/daily aggregates when P95 exceeds 750 ms for seven days at normal traffic or routine dashboard queries increase sustained CPU above 70%. Inspect the station, notice and case indexes before tuning.
- Evaluate native PostgreSQL time partitioning for sensor readings when monthly data exceeds 5 million rows or range work consistently misses the latency goal. Preserve one row per station and sequence identity across partitions, and test archival recovery and deduplication first.
- Introduce external warehouse ingestion only when archive, multi-year scans or concurrent read demand affect primary PostgreSQL and there is an approved recurring cost and monitoring owner. Keep dated aggregate files and count reconciliation. Forecasting needs a separate outcome definition and independently evaluated longitudinal data.
