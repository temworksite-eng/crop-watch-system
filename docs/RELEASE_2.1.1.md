# CropWatch 2.1.1 staging and release

Android build 8 pairs with the Express 2.1.1 service. Set a staging APK's origin to its exact HTTPS staging address. For the build 8 deployment, that address's `/version.json` returns version `2.1.1` and `androidBuild` 8. The standard preview targets the existing public CropWatch hostname. Existing build 7 databases already have the schema needed by build 8.

## Database and web deployment

1. Choose a staging Render deployment and matching CropWatch Supabase project. Preserve the current secret values in their configured services. Use isolated Farmer, Technician and Administrator test accounts. Back up the target database and private Storage before migrating.
2. Match the existing 2.1.0 history. If the staging database is still on 2.0.1, apply the five 2.1.0 files in [the 2.1.0 release guide](ADVANCED_RELEASE.md) in order. On a fresh test project apply the entire ordered source migration history. Preserve applied files and record their history.
3. Apply the 2.1.1 migrations in the following order. Each opens and commits its own transaction. Stop on an error. Preserve the migration and exact error for review.

   1. `20261117050243_cropwatch_photo_requests.sql`
   2. `20261117050250_cropwatch_web_push.sql`
   3. `20261117053005_cropwatch_station_assignments.sql`
   4. `20261123150914_cropwatch_release_guards.sql`
   5. `20261124172100_cropwatch_bulletins.sql` (Build 9). For a database already through Build 7 or 8, this is the only new file.

4. From the source root, run `npm.cmd ci` followed by `npm.cmd test -- --test-concurrency=1` on Windows. In `mobile`, run `npm.cmd ci` and `npm.cmd run check`. On Linux or macOS use `npm`.
5. Deploy this revision to the staging web service with build command `npm ci --omit=dev`, start command `npm start` and health check `/healthz`. Configure existing Supabase Auth redirects and private buckets for that project. Test the deployed `/version.json` and roles before enabling notifications or the sensor pilot.
6. Build Android against that HTTPS origin. Install with a compatible signing certificate or use a test phone without an existing build. Preserve important device drafts when changing signing identity. Use the acceptance sequence in [the verification matrix](VERIFICATION_2.1.1.md).
7. After acceptance, apply the same ordered migration files to the explicitly approved production project, deploy the same Express revision, and build with the intended organization key and origin. Configure only the modules verified in staging. Compare the deployed `/version.json` with the installed app.

Read-only checks to run in the target project's SQL Editor.

```sql
select to_regclass('cropwatch_private.photo_analysis_requests') as photo_requests,
       to_regclass('cropwatch_private.web_push_subscriptions') as web_push,
       to_regclass('cropwatch_private.station_assignments') as station_assignments;
select id, public from storage.buckets
where id in ('cropwatch-incident-photos','cropwatch-case-media','cropwatch-profile-pictures','cropwatch-upload-quarantine');
```

## Settings and worker jobs

| Variable | Location and purpose |
| --- | --- |
| `APP_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Existing Express and worker settings for the selected environment |
| `CROPWATCH_TRUST_PROXY_HOPS` | Number of trusted proxy hops. Render defaults to one. Direct connections default to zero. |
| `CROPWATCH_WEB_PUSH_ENABLED` | New browser push switch on Express and the browser push worker |
| `CROPWATCH_WEB_PUSH_PUBLIC_KEY`, `CROPWATCH_WEB_PUSH_PRIVATE_KEY`, `CROPWATCH_WEB_PUSH_SUBJECT` | New VAPID subscription public key, server signing key and contact URL |
| `CROPWATCH_PUSH_ENABLED`, `EXPO_PUSH_ACCESS_TOKEN` | Existing Expo push configuration on the server and worker |
| `EXPO_PUBLIC_CROPWATCH_ORIGIN`, `CROPWATCH_EAS_PROJECT_ID`, `CROPWATCH_GOOGLE_SERVICES_FILE` | Existing Android build origin, Expo project and matching Firebase Android app settings |
| `EXPO_OFFLINE`, `EXPO_NO_TELEMETRY` | Build-only Expo switches for offline local bundling without analytics |
| `CROPWATCH_AI_RESEARCH_CONSENT`, `CROPWATCH_AI_RESEARCH_ORIGIN` | Existing consent and exact origin of an isolated research staging environment, where the failed model only abstains |
| `CROPWATCH_SENSOR_PILOT`, `CROPWATCH_PHOTO_GUIDE`, `CROPWATCH_GATEWAY_LEGACY_BEARER` | Existing station and guide switches. Signed gateway upload is the default. |
| `CROPWATCH_GATEWAY_ORIGIN`, `CROPWATCH_STATION_ID`, `CROPWATCH_STATION_TOKEN_FILE` | Existing private gateway installation settings |

- Browser push uses the push service provided by supported Chrome, Firefox or Safari installations. Configure the existing staging service's HTTPS origin. Generate a staging VAPID pair privately with the installed `web-push` package CLI, set the matching keys on Express and its worker, and set the subject to a responsible operator contact. Enable in Profile during an authenticated browser session and allow the permission prompt. The permanent roster and inbox remain in the existing account system.
- Android push uses the [Expo and FCM V1 guide](ANDROID_AND_RENDER_RELEASE.md). Register the existing package `ph.cropwatch.caraga` for the intended environment. Store the FCM service-account credential in the Expo project. The Android client JSON contains identifiers and a Firebase client API key. Keep the Expo access token and VAPID private key on the worker. Verify provider acceptance and a notification that reaches a physical device.
- Schedule `npm run push:web` and `npm run push:deliver` on an existing authorized worker after provider setup. The [Render example](../render.advanced.example.yaml) documents one-minute cadence. Render cron requires a service plan. Review the cost before choosing it. Provider acknowledgements do not prove that a browser or phone displayed a message.
- Use `npm run analysis:register` and `npm run analysis:deliver` in isolated research staging for consent, abstention and review tests. Register the packaged research version and enable the authorized cohort in Module Settings. A user-facing classifier still requires independent Philippine validation. See the [model card](../pilots/ai/model/MODEL_CARD.md).
- Use `npm run station:ops -- sweep` during the station pilot. Use the [gateway guide](ADVANCED_GATEWAY.md) for physical commissioning. Administrators assign named Technicians from Station settings. An active Technician can also retain station access if they independently have a qualifying case in the station area.
- Keep the existing daily quarantine cleanup and measured operations export jobs. Use the [scaling guide](ADVANCED_SCALING.md) for capacity thresholds, archive reconciliation and retention.

## Android test build

Use Node 24, JDK 21, a Java 17 toolchain, Gradle 9.4.1, Android SDK Platform 37.0, Build Tools 36 and 37, CMake 3.22.1 and NDK 27.1.12297006.

```powershell
cd mobile
npm.cmd ci
npm.cmd run check
$env:EXPO_PUBLIC_CROPWATCH_ORIGIN = "https://YOUR-STAGING-HOST"
$env:EXPO_OFFLINE = "1"
$env:EXPO_NO_TELEMETRY = "1"
npx.cmd expo prebuild --platform android --clean --no-install
cd android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The result is `mobile/android/app/build/outputs/apk/release/app-release.apk`. Verify with `apksigner verify --verbose --print-certs`, `aapt dump badging`, and PowerShell `Get-FileHash -Algorithm SHA256`. The local Gradle template key is suitable only for an installable test package. Use the organization signing workflow or EAS for public distribution. The same package ID and a matching certificate are required for an in-place update. Confirm the expected source and backend before testing push.

## Draft and notification recovery

The browser stores opted-in drafts, selected bytes and offline submission intent as AES-GCM records in IndexedDB. The key is non-extractable and scoped to the account in that browser profile. The service worker keeps public application assets and a generic shell available offline. A previously verified report tab can reopen its saved draft after a connection loss. A fresh tab without that tab's account state requires sign-in when connected. The server rechecks the owner before uploading or replaying a request. Other report data and private remote media stay on protected routes.

The browser and Android use the same draft revision and stable report receipt contracts. Keep the encrypted copy when an upload or version check fails. Retry in the original account. Resume parts at the server's last confirmed offset. Use the case's own reference to check a receipt that may already have committed. A photo request follows an attached file only after the report receipt confirms it. Generic provider payloads carry an opaque inbox ID, and tapping a notification rechecks the current user's access.

## Compensation

Disable the failing optional flag and stop the corresponding worker. If needed, roll back the Express revision on Render and route test devices to the matching backend. A public downgrade requires a compatible, signed organization build. Preserve the applied SQL history, real records, audit, private media, pending drafts and backup. Use a forward compensation migration for database changes and confirm backup restoration in staging before using it against a live project.
