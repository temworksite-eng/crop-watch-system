# CropWatch 2.1.0 staging release

## Apply only to a matched database

1. Make a staging copy of the current source repository. Back up the intended database and private Storage. Use staging Supabase credentials, staging test identities and the same workspace permissions. The existing production migration `20261115185404_cropwatch_field_tools.sql` is a prerequisite and does not need to be run again when present.
2. Verify the nine historical files. Run the five additions in timestamp order from `supabase/migrations`. Use the migration history or SQL Editor with the intended staging project selected. Wait for each transaction to commit.
   - `20261116100745_cropwatch_analysis_jobs.sql`
   - `20261116102537_cropwatch_station_operations.sql`
   - `20261116103729_cropwatch_alert_delivery.sql`
   - `20261116104212_cropwatch_resumable_media.sql`
   - `20261116104923_cropwatch_operations_analytics.sql`
3. Run `npm.cmd ci` and `npm.cmd test` in the source root. Use `npm.cmd test -- --test-concurrency=1` on constrained machines. Run `npm.cmd ci` and `npm.cmd run check` in `mobile`.
4. Deploy the matching Express code to the staging Render service with `npm ci --omit=dev` and `npm start`. Preserve the environment and site origin settings. Verify `/healthz`, `/api/mobile/config`, login, private media, report creation, inbox authorization and new modules using three staging accounts. Use the APK's `EXPO_PUBLIC_CROPWATCH_ORIGIN` to point a rebuilt APK to staging. The downloadable preview uses the existing hosted origin by default.
5. Treat initial module flags as paused. Turn on a feature only after the relevant acceptance checks in [the field checklist](ADVANCED_ACCEPTANCE.md). Physical Android, FCM V1, real gateway readings, field research, and production rollout have separate gates.
6. Record deployed commit, migrations, APK hash, new or existing branch, asset configuration and verification results. Rollout on the live service requires the owner's approval.

Read-only staging check.

```sql
select to_regclass('cropwatch_private.analysis_jobs') as analysis_jobs,
       to_regclass('cropwatch_private.station_alerts') as station_alerts,
       to_regclass('cropwatch_private.resumable_media') as resume_uploads,
       to_regprocedure('public.cw_operations_analytics(integer)') as operations_analytics;

select id, public from storage.buckets
where id in ('cropwatch-incident-photos','cropwatch-case-media','cropwatch-profile-pictures','cropwatch-upload-quarantine');
```

## Configuration

| Variable | Where | Setting |
| --- | --- | --- |
| `APP_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` | Core server, workers and authorized local scripts | Use the intended environment. Only the publishable configuration is exposed by the mobile config endpoint. |
| `CROPWATCH_SENSOR_PILOT` | Server and station sweeper | Set to 1 after confirming station access and network. An Administrator can pause the module. |
| `CROPWATCH_GATEWAY_LEGACY_BEARER` | Server only | Default 0. Set to 1 only during an authorized migration from the older gateway. Keep it off after successfully testing the signed gateway. |
| `CROPWATCH_AI_RESEARCH_CONSENT` | Server and research worker | Default 0. Enable only on an isolated, permissioned research host. |
| `CROPWATCH_AI_RESEARCH_ORIGIN` | Server and research worker | Optional exact origin of the isolated research host. Leave empty for the live site. The supplied candidate is research only. |
| `CROPWATCH_PHOTO_GUIDE` | Server | Optional guide availability flag. Standard camera and picker work independently. |
| `CROPWATCH_PUSH_ENABLED`, `EXPO_PUSH_ACCESS_TOKEN` | Server and push worker | Enable after configuring Expo Push Security and FCM V1. |
| `EXPO_PUBLIC_CROPWATCH_ORIGIN`, `CROPWATCH_EAS_PROJECT_ID`, `CROPWATCH_GOOGLE_SERVICES_FILE` | Build configuration | Point to the tested backend, intended Expo project and Android app configuration. The FCM service account file stays in EAS credentials. |
| `CROPWATCH_GATEWAY_ORIGIN`, `CROPWATCH_STATION_ID`, `CROPWATCH_STATION_TOKEN_FILE` | Private gateway | See [gateway installation](ADVANCED_GATEWAY.md). |

## Android compile and signing

The app uses Expo SDK 58, Node 24, JDK 21, Android SDK Platform 37.0, Build Tools 36 and 37, CMake 3.22.1 and NDK 27.1.12297006. Keep the same Android package ID `ph.cropwatch.caraga`. This release is version `2.1.0` and version code 4.

In PowerShell from `mobile`.

```powershell
npm.cmd ci
npm.cmd run check
$env:EXPO_PUBLIC_CROPWATCH_ORIGIN = "https://YOUR-STAGING-HOST"
npx.cmd expo prebuild --platform android --clean --no-install
cd android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The artifact is `mobile/android/app/build/outputs/apk/release/app-release.apk`. Compare the signing certificate with the currently installed app before trying an in-place update. Use the organization signing key for distribution. A preview signed by the Expo template is for testing. Preserve any important local drafts before a clean install. The previous [Android release guide](ANDROID_AND_RENDER_RELEASE.md) contains FCM V1 enrollment and Expo project steps.

## Workers on Render

Use the same revision and Supabase project as the web service. The sample [Render worker configuration](../render.advanced.example.yaml) is an example to review before creating any services. Render cron is a billable service. Use the official [Render cron documentation](https://render.com/docs/cronjobs) for current pricing. An authorized existing host can run the same commands.

| Job | Suggested recurring schedule | Command |
| --- | --- | --- |
| Push sends and receipts | Every minute after provider acceptance | `npm run push:deliver` |
| Research evaluation jobs | Every minute on the isolated research environment | `npm run analysis:deliver` |
| Station offline alert sweep | Every minute during a physical pilot | `npm run station:ops -- sweep` |
| Quarantine and unsent draft media maintenance | Daily, after staging dry run | `node --env-file-if-exists=.env scripts/cleanup-unsent-media.js --apply` |
| Aggregate retention | Daily after successful archive, where configured | `npm run ops:prune -- --apply` |

Register the paused research artifact with `npm run analysis:register` on an isolated environment. Use Administrator Module Settings to set a race-safe cohort percentage or pause, then request analysis on a test Farmer's submitted rice photo.

## Compensation and data recovery

If a deployment fails, pause push deliveries and optional field modules. Disable or reduce the analysis rollout and stop its worker. Roll Render back to the last compatible server revision while investigating. Keep the new tables, the staged media and applied migration history. A rollback to 2.0.1 cannot read new field interfaces and may require switching the APK API back to its tested host. Retain the previous APK and its original package signing key for device rollback.

Quarantine objects have a separate private bucket. The cleanup job expires abandoned chunks after 48 hours, and the client can restart an expired upload from its encrypted local copy. Confirm attachments on the authorized case before clearing device drafts. Database recovery uses a staging-tested backup and a forward compensation migration. Retain audit, case, notification and Storage records. Restore from backup only after comparing the intended recovery window and approved record recovery procedure.
