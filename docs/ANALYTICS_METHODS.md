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

## Capacity review

Use `scripts/benchmark-field-analytics.js` with isolated synthetic records to check query behavior. Local PGlite timings do not establish hosted capacity. Measure hosted latency and representative query plans before changing indexes or adding summaries; preserve current assignment scope, freshness and geographic suppression.
