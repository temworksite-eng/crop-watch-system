# CropWatch 2.1.1 — Build 11 candidate deployment

Build 11 removes AI/photo-analysis research and sensor/gateway features. It preserves the current visual design, decorative field videos, glass effects, fonts and all retained reporting features. Prepare and verify the source and compatible signed APK before deploying.

## Existing installation

1. Preserve `.env`, Render environment variables, the existing Firebase Android client file, signing credentials, database backups and all unsynced drafts. Do not uninstall the existing Android app.
2. Run `npm.cmd ci`, `npm.cmd test` and, inside `mobile`, `npm.cmd ci` then `npm.cmd run check`.
3. The connected baseline contains 20 migrations. Apply only the new `20261126071552_cropwatch_retire_ai_sensor_features.sql`. It revokes execution on named AI/sensor RPC overloads from ordinary API and service roles. It does not drop historical tables or report data. Keep the entire migration directory for fresh installations and deployment history.
4. Deploy the reviewed source to Render with build command `npm ci --omit=dev`, start command `npm start` and health path `/healthz`.
5. Run `npm.cmd run check:release -- https://cropwatch-caraga.onrender.com`. Check `/version.json` reports version `2.1.1`, Android build `11`. Test signed-in Farmer, Technician and Administrator workflows.
6. Install the compatible Build 11 APK as an update over Build 10. Check drafts, camera/gallery/video, report submission and Facebook return. Keep second-phone push testing paused until separately resumed.

## Configuration retained

Keep Supabase URL/publishable/server keys, HTTPS `APP_ORIGIN`, email/SMTP, Facebook provider and redirects, mobile push configuration and the matching browser VAPID pair. Keep `cropwatch://auth/facebook` plus the five existing HTTPS callbacks in Supabase Redirect URLs. Secrets belong in protected environment storage, never the source archive or APK.

AI/sensor/gateway flags and workers are no longer used. Remove their obsolete environment entries when deploying this revision. Do not change mobile or browser push secrets, schedules, JWT settings or FCM credentials as part of this cleanup. No additional Expo or Firebase project is required.

## Fresh installation

Apply all SQL migrations in filename order. Configure private Storage buckets and Auth as described in [README](../README.md) and [Facebook setup](../FACEBOOK_SETUP.md). Public signup creates Farmer accounts; staff permissions remain under Administrator control.

## Rollback

Keep the prior source revision and compatible signed APK. Code rollback does not automatically restore intentionally retired AI/sensor permissions. Keep those APIs retired unless the owner explicitly reinstates them through a reviewed forward migration. Do not restore broad schema grants, reset migration history, drop private tables or uninstall an app containing drafts. A lower version-code APK cannot replace Build 11; a recovery build must use the compatible signer and a higher version code.

See [Build 11 verification](BUILD11_CLEANUP.md), [analytics methods](ANALYTICS_METHODS.md) and [offline evidence handling](EDGE_AND_CAMERA.md).
