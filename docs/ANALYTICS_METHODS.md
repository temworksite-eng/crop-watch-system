# Report analytics methods

Analytics describe patterns in submitted CropWatch reports. Staff see only reports visible to their current session under row-level security. An Administrator sees all authorized municipal records. A Technician sees current assignments. Farmer suspicions and staff-verified findings have separate fields, queries, labels, charts and export rows.

| Figure | Database calculation |
|---|---|
| Reporting period | Filter by the report's submission timestamp from the start of the selected 30, 90 or 365 day window in Asia/Manila through the current time. |
| Reports submitted and by month | Count authorized records in that cohort and group monthly rows by the local submission month. |
| Crop | Group the cohort by case-insensitive, trimmed crop name. |
| Suspected concerns | Group the cohort using the Farmer's `incidents.suspected_type` selection. |
| Technician verification | Count records whose existing workflow has set `incidents.verified_at`. |
| Verified categories and conditions | Count structured findings from `verified_diagnoses`, linked to the cohort and recorded by the assigned Technician after case verification. Earlier narrative findings remain in their existing records. They enter these category counts only when a structured finding is recorded. |
| Current status and waiting for Farmer | Use current workflow status for the submitted cohort. Waiting counts `Needs More Information` cases. |
| First response time | Hours from submission to the earliest staff status change present in case history. A report without a qualifying status change contributes no duration. |
| Resolution time | Hours from submission to the first transition to `Resolved`. Open and rejected reports contribute no resolution duration. |
| Average and median | Means and 50th percentiles over the qualifying samples. Each value includes the corresponding sample count. |
| Workload | Within the selected cohort, count open reports per currently assigned Technician. Administrators see this breakdown. |
| Reassignment | Count canonical `transfer` events on reports in the cohort. |
| Completeness | Count cohort records with a barangay label, symptoms or an observation date. A barangay label may still await catalog matching. |
| Geographic counts | Administrators see municipality totals for the current local calendar year. Release only groups with at least five distinct reporting Farmers. The fixed bucket does not change when the report period filter changes. |

The CSV contains aggregate results and uses the existing spreadsheet-safe quoting and formula-prefix escape. It uses the same authorized SQL output as the browser and Android views.

## Benchmark and scaling

The included PGlite benchmark used isolated synthetic reports and Administrator role policies. Each row shows nine measured SQL calls after warm-up. The figures exclude HTTP and hosted network time.

| Synthetic reports | Median | Slowest of nine |
|---:|---:|---:|
| 2,000 | 90.6 ms | 121.8 ms |
| 20,000 | 855.4 ms | 993.6 ms |

Run `node scripts/benchmark-field-analytics.js 2000 20000` for a repeat. These figures are PostgreSQL WASM measurements on this test host. Use hosted staging measurements with real query plans and representative data distribution to set production capacity.

1. Record hosted endpoint P50/P95, query duration, shared-buffer usage, data size and requests by role. Use a target of P95 at or below 1 second for the dashboard under representative concurrency.
2. If hosted P95 exceeds 1 second for seven consecutive reporting days, inspect `EXPLAIN (ANALYZE, BUFFERS)`. Test a submission-time index or narrow summary if a measured plan shows repeat range scans. Validate gains for both role scopes, and reject changes that weaken freshness or privacy.
3. Evaluate a replica or incremental summaries when analytics contributes a sustained 30% of peak database CPU or when two successive measurements show an optimized query still exceeds the target under forecast traffic. Preserve current assignment and privacy rules.
4. Evaluate a separate warehouse only when measured workload remains beyond the database target and a privacy-reviewed incremental export can enforce role scope and suppression. CropWatch uses PostgreSQL for this release.
