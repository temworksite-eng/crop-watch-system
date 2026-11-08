# CropWatch update — start here

This archive contains the updated project and a patch verified against your latest uploaded CropWatch source. It does not contain your `.env`, Git history, installed dependencies, account records, credentials or the private QA environment. No dependencies were added.

1. Keep your existing checkout, `.env`, database and migrations. Review `crop-pest-monitoring-system/CHANGED_FILES.md` and merge the updated source into your existing repository. Alternatively, from an unchanged matching checkout, review and apply the adjacent patch once:

   ```powershell
   git apply --check ..\CropWatch-update.patch
   git apply ..\CropWatch-update.patch
   ```

   Use one merge method. If the check fails because your files changed, merge the listed files carefully; do not force the patch or replace later changes blindly.
2. Open your CropWatch Supabase project → SQL Editor → New query. Run the entire new file `supabase/migrations/20261107233735_cropwatch_case_communication_media.sql` once, after the four existing migrations. Keep those four files and existing data. Do this before deploying the new server code so report pages can read the new tables/functions.
3. Confirm the new `cropwatch-case-media` bucket is private and the global Storage limit is at least 20 MB. Keep `cropwatch_private` outside the Data API. Existing Supabase/Render environment variable names and Facebook setup are unchanged.
4. Stop your development server before `npm.cmd ci`, then run `npm.cmd test` and `npm.cmd run dev`. Existing accounts with missing phones complete Account Settings. Check the deployed flow with representative roles and your own email inboxes before relying on it.
5. Commit the reviewed changes and deploy through your existing GitHub/Render workflow. No deployment or live database changes were performed here.

Read `COMMUNICATION_UPDATE.md` for limits, privacy, cleanup and the exact production checklist. Read `TEST_RESULTS.md` for tests actually run. Twenty automated tests and isolated Auth/PostgREST integration passed; hosted Supabase Storage, real inboxes, physical phones and real Facebook login still need owner checks. Filipino/Cebuano wording needs fluent Farmer/MAO review. Voice notes remain deferred. In-app case notifications do not send SMS, email or push.
