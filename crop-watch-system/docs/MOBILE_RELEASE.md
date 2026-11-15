# CropWatch 2.0 release guide

## Release sequence

1. **Match the deployed database to the supplied project.** The mobile release requires the first six historical migrations, through `20261108051628_cropwatch_profiles_roles_and_interface.sql`. The uploaded archive also includes `20261108093000_cropwatch_contacts_case_events_media.sql`. The mobile migration works with the seventh historical migration present or absent. Leave it in place if it is already installed. Some previous releases used different migration sets. If SQL was run in the Dashboard, compare the actual staging schema with the supplied files.
2. **Test the upgrade on staging.** Apply only `supabase/migrations/20261114151350_cropwatch_mobile_drafts_and_push.sql` when the required six historical migrations are already represented. For a new isolated project, apply the SQL files in order. Take a backup of your database and Storage before upgrading the live service.
3. **Deploy the Express update with the existing Render environment.** Keep the project’s Supabase URL and public key alongside the existing server-only Supabase credential. Check `/healthz`, then check that `/api/mobile/config` returns only the public Supabase URL and publishable key. No new core-app environment variable is required on Render.
4. **Add the staged mobile email redirect.** In Supabase Authentication → URL Configuration, add `https://YOUR-EXPRESS-HOST/auth/mobile-confirmation` to Redirect URLs. Keep the existing website callback entries. Open a delivered confirmation email, then sign in with the same credentials in the app. Verify SMTP delivery with a staging account if confirmation is enabled.
5. **Build the internal Android APK** using [mobile/README.md](../mobile/README.md). Use an HTTPS URL for staging and production. Verify the Android package ID in your Expo and Firebase accounts before distributing.
6. **Enable and verify push** after the core app passes staging tests. See below. Keep the service off until the build, Firebase credentials and worker are configured.

Read-only database checks before the upgrade:

```sql
select to_regprocedure('public.cw_profile_card(uuid)') as profile_card,
       to_regprocedure('public.cw_submit_report_media(uuid,uuid,text,smallint,text,date,text,text,jsonb,jsonb,uuid[])') as staged_media_submit,
       to_regclass('public.case_actions') as case_actions,
       to_regclass('public.case_attachments') as case_attachments,
       to_regclass('public.case_events') as case_events,
       to_regclass('public.case_media') as case_media,
       to_regclass('cropwatch_private.staged_media') as staged_media,
       to_regclass('cropwatch_private.profile_pictures') as profile_pictures;
select id, public from storage.buckets
where id in ('cropwatch-incident-photos','cropwatch-case-media','cropwatch-profile-pictures')
order by id;
```

After the upgrade:

```sql
select to_regclass('cropwatch_private.mobile_report_drafts') as mobile_drafts,
       to_regclass('cropwatch_private.mobile_devices') as mobile_devices,
       to_regclass('cropwatch_private.mobile_deliveries') as mobile_deliveries;
```

The new migration adds private draft and delivery tables, versioned draft snapshots, and service-only operations. It reconciles the signup phone metadata and typed inbox status events used by existing handlers. Stored users, reports, contacts, assignments, evidence, and in-app notifications remain in their current tables and buckets. Both legacy and current attachment RPCs remain available. Keep the project’s three Storage buckets private.

## Push setup

- Register the Android package `ph.cropwatch.caraga` with the Firebase project for the staging app and supply its Android app configuration to EAS with `CROPWATCH_GOOGLE_SERVICES_FILE`. Set the public project UUID with `CROPWATCH_EAS_PROJECT_ID`.
- Upload the Android FCM V1 service account credential to EAS. Enable Expo Push Security. Set `CROPWATCH_PUSH_ENABLED=1` and `EXPO_PUSH_ACCESS_TOKEN` on the Express service and delivery job. Keep the Expo access token, the FCM service account key and Supabase server key out of Android builds and Git.
- Run `npm run push:deliver` from the same source as a recurring Render Cron Job or another worker that can reach Supabase and Expo. A once-per-minute schedule is a starting point. Use the job’s own server environment and the exact same database. The worker stores provider tickets and checks receipts in later runs. If the job stops, the inbox still records every authorized case update.
- Opt in through **Profile → Enable push alerts** after installing the configured APK. Test assignment, information request, Farmer reply and status update with three role accounts. Test a device sign-out and reassignment before opening a queued alert. A generic notification already delivered to the Android tray may remain visible until it is dismissed. The server rechecks access when opening it.
- Push preferences are per device and tied to the signed-in session. An offline sign-out immediately locks local access and queues device deregistration until CropWatch reconnects. Registration automatically expires when the server invalidates that session. Recipients with case alerts turned off and users who lose access are excluded when the worker claims a fresh delivery.

Implementation and command references are available in [Expo push delivery](https://docs.expo.dev/push-notifications/sending-notifications/), [Expo FCM credentials](https://docs.expo.dev/push-notifications/fcm-credentials/) and [Render Cron Jobs](https://render.com/docs/cronjobs).

## Changed files

| Area | Files |
| --- | --- |
| App and build | `mobile/src/`, `mobile/assets/`, `mobile/package*.json`, `mobile/app.config.js`, `mobile/eas.json`, `mobile/tsconfig.json` |
| Shared API | `src/app.js`, `src/middleware/session.js`, `src/routes/{auth,accounts,incidents,mobile}.js`, `public/mobile-confirmation.html` |
| Push | `src/push.js`, `scripts/deliver-mobile-push.js`, `src/config.js`, root `package.json`, root `.env.example` |
| Database | `supabase/migrations/20261114151350_cropwatch_mobile_drafts_and_push.sql` |
| Verification | `test/mobile.test.js`, `test/mobile-queue.test.js`, and small compatibility corrections to the existing communication, media-event and profile tests |
| Release and setup | `START_HERE.md`, `README.md`, `UPGRADE.md`, `mobile/README.md`, and `docs/MOBILE_*.md` |

Core mobile dependencies include Expo Crypto, SecureStore, SQLite, FileSystem, Network, DocumentPicker, ImagePicker, Image, Video and Notifications. The exact dependency tree is locked in `mobile/package-lock.json`. The Express release adds no npm dependency. The app reuses the website’s Caraga catalog and branding. If the geographic catalog changes, refresh `mobile/assets/caraga.json` from `public/assets/geography/caraga.json`. A test checks they match.

## Device acceptance checks

- **Farmer** — Sign in, close and reopen the app, then go offline. Create an incident, choose Others, enter a custom issue, attach a photo and a video, close and reopen. Confirm both attachments and fields survive. Queue the report, reconnect, interrupt an upload and retry. Confirm exactly one reference number and the same case on the web.
- **Second device** — Edit the same synced draft from two signed-in sessions. Save one version before the other. Confirm the stale device shows a conflict and retains its copy. Reopen on the first device after the second submits. Confirm the submitted receipt and one report record.
- **Technician** — Open an assignment, record an assessment with evidence, request information and read the Farmer’s reply. Verify the private assessment remains staff-only. Reassign the case and confirm the former Technician loses access to the case, media and prior alert target.
- **Administrator** — Review the report, assign and reassign it, check Staff activity and make a permitted account change. Confirm a role change revokes old sessions and a regular account cannot perform the same operation.
- **Device privacy** — Sign out while offline and attempt to open the draft as another account. Reconnect and confirm push deregistration. Repeat on an emulator and physical Android phone, including Android notification permission denied and later granted.

## Research roadmap

| Module | Status | Evidence needed before release |
| --- | --- | --- |
| IoT | Proposed | One real station, calibrated measurements, station identity, timestamps, units, approximate area, and offline reporting. Data describes the station’s monitored location. |
| Edge processing | Device encryption and offline queue implemented. Additional processing proposed. | Measure the effect of optional image compression on visible symptoms and upload size. Evaluate buffering real readings at a gateway. |
| AI-assisted suggestions | Proposed | Philippine field images labelled by agricultural specialists, independently held-out field evaluation, uncertainty, and a Technician review workflow. |
| Augmented reality | Proposed | Compare a camera guide with ordinary uploads on real devices and measure whether it improves usable evidence. |
| 5G | Proposed performance measurement | Compare upload time and recovery on measured slower and faster connections. Both use the same report pipeline. |
| Analytics | Proposed | Start with privacy-protected summaries from real case records. Label results as patterns in submitted reports. Evaluate larger data infrastructure after measuring PostgreSQL limits. |
