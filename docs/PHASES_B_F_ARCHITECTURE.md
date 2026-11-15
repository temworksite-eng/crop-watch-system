# CropWatch Caraga 2.0 mobile and field tools

## Baseline and design

The current project upload and the 2.0 source ZIP have identical project files. The newer upload also contains a patch backup. The deployed public mobile configuration endpoint responded successfully on November 16, 2026 Philippine time. The working APK identifies the same Expo/React Native application. The supplied six-screen design defines the mobile sign-in, report dashboard, three-step form, case details, Caraga map, and Activity Inbox.

| Boundary | Existing contract and planned extension |
|---|---|
| Website and Android | Browser sessions use HTTP-only cookies and same-origin mutation checks. Native requests use verified Supabase bearer sessions. Both mount the same account, profile, incident, media, and new field-tools router. Preserve independently versioned Android APK delivery. |
| Database | Keep all eight historical migration files. The first six plus the 2.0 mobile migration form a supported baseline. The seventh historical migration can also be present. Add one migration for structured human findings, authenticated aggregate analytics, pilot stations, and AI research consent/history. Apply it to an isolated copy first. No data backfill or new persistent record is required for the UI redesign. |
| Case access | Retain active-session and role checks, Farmer ownership, current Technician assignment, Administrator access, and contact validation. Look up notifications, related profiles, photos, videos, and research records under the current session. Keep historical reference numbers and staff-only content under existing policies. |
| Mobile reporting | Retain account-isolated encrypted SQLite drafts, encrypted media, server versions, staged media, report submission keys, receipt lookup, and retry keys for case actions. Offer an explicitly selected compressed derivative. Preserve the source photo and the current draft if processing or uploading fails. |
| Map | Use the existing Caraga boundary and geographic catalog. Fetch only RLS-visible reports and render catalog centroids. Unmatched reports stay in the accessible list. Pilot stations use approved catalog centroids. |
| Phase B | Keep the existing inbox trigger, session-bound devices, durable delivery leases, opaque notification IDs, and Expo ticket/receipt handling. Add device status and permission guidance. Verify a project-signed Android build against configured Expo and Firebase credentials before claiming delivery. |
| Phase C | Use SQL aggregates over the current actor's visible cases. Keep suspected categories distinct from structured findings recorded by the assigned Technician after verification. Fix geographic time buckets and suppress results with fewer than five distinct Farmers. Measure PostgreSQL first and specify scaling triggers. |
| Phase D | Add one pilot station and append-only readings in a private schema. Issue a station-specific credential once, store its hash, and authenticate each ordered batch and heartbeat. Expose aggregate and time-series views through scoped RPCs. A local gateway spool retains readings across outages. |
| Phase E | Store case/photo-scoped, revocable research consent, research metadata, and human review separately from status and verified findings. Release stays disabled without approved consent language, Philippine field data, independent evaluation, and agricultural sign-off. Provide a reproducible evaluation script without introducing an inference provider. |
| Phase F | Add an optional native camera framing guide and on-device photo preparation. The website will give the same capture guidance in the existing upload workflow. The native camera overlay is a 2D framing guide. Real-device acceptance determines whether it should be enabled for a wider rollout. |

## Migration and verification order

1. Replay the existing supported histories in isolated PostgreSQL. Check existing role routes and report, media, push, and draft contracts before and after the additive migration.
2. Apply the new SQL on staging. Confirm policies, RPC permissions, and sensitive record isolation before deploying the updated Express service.
3. Verify all three role workflows and the native accessibility, camera, and offline flows against staging. Keep push, sensor ingestion, and research configuration conditional on the corresponding infrastructure and acceptance evidence.
4. Build an APK from the changed Expo source. Preserve the app package ID and use the same project signing key for an in-place production upgrade. Use isolated test data for screenshots and emulator verification.
