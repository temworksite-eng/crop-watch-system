# CropWatch Profile and UI Update — start here

1. Merge the `crop-pest-monitoring-system` folder into your existing project. Keep your current `.env` and Git repository. No dependencies or secret files are bundled.
2. You already installed the first five Supabase migrations. Run **only** `supabase/migrations/20261108051628_cropwatch_profiles_roles_and_interface.sql` once in your CropWatch SQL Editor before deploying this version. Keep the earlier migrations; do not run them again.
3. The new migration creates the private profile-picture bucket and access rules automatically. No new environment variables or Meta settings are needed.
4. Run `npm.cmd ci` (with your old dev server stopped), then `npm.cmd test`, then `npm.cmd run dev`. Commit/push the merged code and deploy through your existing Render service.
5. Read `PROFILE_UI_UPDATE.md` for the full changes and setup, `PROFILE_UI_TEST_RESULTS.md` for verified tests and remaining live checks, and `docs/PROFILE_UPDATE_CHECK.sql` for a read-only schema check.

The ZIP contains the full updated project. There is no patch to apply in this release.
