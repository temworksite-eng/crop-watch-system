## Build 12 design update

The accepted Build 11 database and service configuration remain applicable. Build 12 changes client layout, map rendering and saved notification preferences. No additional SQL or credential rotation is required. See [Build 12](BUILD12_DESIGN.md). The older notes below describe the Build 11 preparation history.

# Current setup review

26 November 2026. The hosted baseline is Build 10 with 20 recorded migrations. Both existing push workers are configured; normal Edge receipt and the Build 10 account/case/draft checks have owner-reported acceptance. Gmail messages previously reached Spam; actual sender authentication and backup evidence remain private operator records.

The current Build 11 cleanup removes AI and sensor/gateway features while preserving the original design and all retained reporting functions. It adds one forward permission-retirement migration; it does not require new Supabase, Expo or Firebase projects, replacement push keys, or changed signing credentials. See [Build 11 changes](BUILD11_CLEANUP.md) and [deployment/rollback](RELEASE_2.1.1.md).

The FCM V1 service account shown by the owner belongs to Firebase `cropwatch-caraga` and package `ph.cropwatch.caraga`. Managed EAS and installed preview signing credentials differ. Preserve both; the Build 11 preview must update the installed preview using its compatible signer. Keep the existing app and all unsynced drafts if Android rejects an update.

Keep Supabase's existing Site URL, five HTTPS callbacks and `cropwatch://auth/facebook`. Keep working SMTP, Facebook configuration, browser VAPID pair and both push schedules. No second-phone delivery test is authorized in this cleanup.

Build 11 has not yet been deployed. The previous documentation-only PR remains unmerged; use the new cleanup revision for review rather than merging an obsolete closeout.
