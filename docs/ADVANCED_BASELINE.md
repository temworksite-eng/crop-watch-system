# CropWatch 2.0.1 upgrade audit

Reviewed the supplied Source(3) archive before editing. The archive contains the Express application and public assets, Expo native application, nine migrations, pilot scripts and release documentation. It contains no live `.env`, signing files, Firebase keys, field image corpus, field sensor feed or connected device. The prior APK and release report recorded emulator coverage only. The baseline passed all 36 Node tests and `mobile/npm run check` with the supplied lockfiles. Tests use isolated PostgreSQL via PGlite and local HTTP fixtures. No production state was accessed for this audit.

| Requirement | Baseline | Evidence and gap |
| --- | --- | --- |
| Existing authentication, Farmer-only signup, three roles, contact privacy, assignments, case communication and verification | Operational | Shared Express routes, cookie origin protection, bearer-only mobile sessions and SQL authorization. Production migration and the user's prior local test results are recorded in the handoff. Retest on the updated release. |
| Private case and profile media, validation and short access | Operational | Existing scoped reads, private buckets, decoded image re-encoding, video signatures and bounded media routes. |
| Core mobile UI and five tabs | Unverified | Native dashboard, reporting wizard, case details, approximate map, inbox and profile exist. Prior captures were from an emulator. Required layout matrix and new screens need retesting. |
| AI model, calibration, quality gates, worker and failure handling | Absent | `fieldRoutes` always returns `aiInference: false`. No versioned weights or inference path shipped. |
| AI consent, human decision history | Scaffold-only | Scoped per-photo consent and technician actions exist. No application path inserts real results. |
| Crop photography, browser camera and AR overlays | Partial | App framing and post-capture quality checks are implemented. Browser camera and live highlighting are absent. No physical AR evaluation. |
| Station health, thresholds, acknowledgement, maintenance, authorized dashboards | Partial | One active station, private rows, sequence protection, approximate area, `cw_stations`, web/mobile lists and chart/table views. No threshold or maintenance workflow. |
| Gateway, credentials and sensor adapters | Partial | Hashed station token, station provisioning, BME280 polling and SQLite outbox. No signed timed requests or field evidence. |
| Push provider delivery, UX, recipients and logs | Unverified | Expo registration, durable tickets/receipts, limited case events, revocation and notification authorization. Needs FCM V1, worker and physical device. No station/advisory or quiet-hours handling. |
| Offline encrypted drafts, media, stable keys, conflict protection | Unverified | SecureStore-bound SQLite AES-GCM, media retry after interruption, conflict and idempotence tests. No physical upload interruption, incremental byte resume or station cache. |
| Localized new UI and accessibility | Partial | Native core locale selection and website dictionaries exist. Field-tools copy has gaps in all three locales. |
| Case analytics and exports | Partial | Scoped report denominators, distinct suspicion and finding groups, timings, small-group suppression, CSV escaping. Operations and station/AI metrics incomplete. |
| Data architecture | Partial | Existing indexed PostgreSQL case, sensor, audit and push rows with a synthetic benchmark. No configured warehouse or independent forecast dataset. |
| User acceptance, loaded migration and release artifacts | Unverified | Isolated SQL and past APK build do not establish current device, Auth/Storage, provider, sensor or model field results. |
| Xamarin, Capacitor, separate app, VR and 5G as a product feature | Absent | The requested exclusions are already respected. |

## Upgrade sequence

Preserve the supplied nine SQL files. Add private tables and narrowly granted functions for any durable feature. Exercise the migration in the fixture database before wiring the worker and case panels. Reuse the existing case/media references, web origin check and mobile session check. Ship only measured, licensed model artifacts with a deployment gate. Implement camera guidance independently of inference availability. Extend the existing station and notification flows, compare authorized results across clients, and keep field and provider enablement off until tested.

Run the actual backend suite plus mobile type-check after independent phases. Keep the report path usable with optional flags disabled. Perform an isolated local build and use staging and physical devices for checks requiring them. Production migration, deployment, credentials and data remain outside this work.
