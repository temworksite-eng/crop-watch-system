# CropWatch Caraga 2.0.1 verification

## Automated checks

| Check | Observed outcome |
|---|---|
| Baseline `npm test` | 33 passed before changes |
| Updated `npm test` | 36 passed, including existing report workflows, website routes, profile privacy, queue recovery and push worker tests |
| New SQL and HTTP checks | Passed active-session role enforcement, reassignment and revocation, analytics scope and location suppression, structured findings, station key and sequence checks, AI consent and withdrawal, and aggregate CSV escaping |
| Migration histories | Replayed the full archive and the existing reduced historical baselines using the repository's PostgreSQL WASM fixtures |
| TypeScript | `npm --prefix mobile run check` passed |
| Android JavaScript output | Expo built the Hermes bundle |
| Sensor gateway | Synthetic spool test retained 14 readings during an outage, uploaded them in order after recovery and preserved the next sequence |
| AI evaluation | Synthetic validation exercised manifest requirements, confusion and abstention metrics. CropWatch fields supplied no model-performance claim. |
| Analytics workload | Two isolated benchmarks at 2,000 and 20,000 synthetic reports. See [Analytics methods](ANALYTICS_METHODS.md). |

The database tests use PGlite with the project's migrations, synthetic users, and isolated auth/storage schemas. Camera quality, provider push, real sensor output and an independent field model require their own tests.

## Deployment status

The production `/healthz` and `/api/mobile/config` endpoints answered before deployment work. The source was built from the matching uploaded project. Production deployment and migration application were outside this verification run. Use a matching staging database and the [physical acceptance checklist](PHYSICAL_ANDROID_CHECKLIST.md) before deploying to the live site.

## Android package

The Gradle release build completed with Android's release lint tasks. The APK contains the updated Hermes bundle and ARM64 and x86-64 native libraries. Android's signature verifier confirmed APK signature scheme v2. The Expo preview certificate matched the certificate of the supplied 2.0.0 preview. The application ID is `ph.cropwatch.caraga` and the version is `2.0.1` with version code 3.

The delivered preview uses the existing CropWatch HTTPS Render origin. The Android package contains neither the emulator fixture configuration nor push-provider credentials.

SHA-256 `6eecc5c126f58790de047c50210e0faa06938b274dbffba85be17d529c162ab5`

## Android emulator

An Android 11 x86-64 emulator had the supplied 2.0.0 preview installed. Installing 2.0.1 over it returned `Success`. Android confirmed version code 3, and the updated React Native activity launched and rendered the redesigned sign-in screen. Android displayed a System UI responsiveness dialog during the run. The sign-in screen was verified after dismissing it.

The emulator could not reach the HTTPS Render endpoint from inside Android, so the delivered APK's live sign-in was outside this run. A separate test build used the identical Hermes bundle and an isolated local endpoint. The test account signed in and opened the Farmer dashboard, incident form, case details, monitoring map and Activity Inbox. A 320 dp capture at 1.35× text size shows all five navigation destinations on the offline dashboard. The captures use fictional test records. The downloadable preview uses the Render configuration.

Physical-phone acceptance remains open. Provider push, a physical sensor station, model inference, and the camera guide's field quality comparison are tracked in the release checklist.
