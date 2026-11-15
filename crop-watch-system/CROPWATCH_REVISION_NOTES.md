> Latest: see [Profile and UI update](PROFILE_UI_UPDATE.md) and [its test results](PROFILE_UI_TEST_RESULTS.md). For an existing installation with the first five migrations applied, run only the new sixth migration before deploying this version.

# CropWatch Caraga usability update

> Latest release: see [COMMUNICATION_UPDATE.md](COMMUNICATION_UPDATE.md). If the four existing migrations already ran, apply only the new `20261107233735_cropwatch_case_communication_media.sql` migration once. The latest notes supersede earlier phone, attachment and language descriptions. Preserve all earlier migrations and records.

Prepared from the uploaded `CropWatch-Caraga(2).zip`. This is an update to the existing Express/Supabase project for the user's existing GitHub and Render workflow. No deployment or live Supabase changes were performed.

## What changed

- Added a shared responsive stylesheet with compact phone/tablet headings, spacing and report cards; readable form text, visible focus, accessible tap targets, stronger panel borders/backgrounds, wrapping status labels and constrained dialogs. Kept the green/cream identity and existing typefaces.
- Kept the three report steps, optional photos, location selection, draft mechanism, review and submission keys. Improved the failure message so a Farmer knows to retry with the same submission or check My Reports.
- Made Report an Incident and My Reports prominent. Added plain-language case meanings/next steps and an obvious clarification request/reply link.
- Added permission-scoped queue shortcuts and counts. MAO Staff can open cases needing their action; Administrators can open unassigned reports, unmatched areas, inactive accounts, recent accounts and possible follow-ups. Values come fr

The isolated QA services, test credentials, fixtures and browser role-switch helper are **not** part of the delivered project.

## Still requires the owner

- Run the live checks using the dedicated CropWatch configuration. This task did not access the live database, existing records, SMTP delivery or Render environment.
- Verify actual confirmation/recovery messages reach two email accounts you control, including spam, and that they return to the correct production origin.
- Complete Meta setup and test Facebook with a real role-account, then a real ordinary public account. No real Facebook login was performed here.
- Verify hosted private Storage uploads/signed photo access and the full role workflow. The optional `npm.cmd run test:supabase` requires `ENABLE_DEMO_TOOLS=1` and the existing four migrations. It creates only temporary fictional accounts/reports/photos, then attempts to clean up those test items. Run it only in the dedicated project you intend to test. Keep demo tools disabled on Render.
- Verify OSM tiles in a normal Brave session on Render. Public tiles have no availability guarantee; do not bulk download, prefetch or proxy around an access block. The local geographic map remains available. If needed, choose another licensed tile provider and update the URL, attribution and server CSP together.
- Have Farmers/MAO personnel review proposed Filipino/Cebuano navigation and next-step wording. Test at least one actual low-end phone and a slow connection.

## Map privacy and operations

Public coverage contains geography, not private case data. Authorized monitoring and report drill-down use the same RLS scope. Every marker is an **Approximate barangay location**, never a farm GPS point. Catalog coordinates are representative published barangay points, not field-verified farm visits.

OSM requests go directly from the browser to `tile.openstreetmap.org`; they expose IP/browser details, site origin and the geographic viewport. Case content/photos are not sent. No tile key is required for ordinary interactive viewing. Attribution is visible, browser caching is respected, extra buffering/retina fetches are disabled, and the application does not provide offline/bulk tile downloads. Only map pages allow an origin referrer; authentication pages/callbacks retain `no-referrer`. See [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/) and the updated on-site Privacy Policy.

## Dependencies and preserved data

No npm dependencies were added or changed. `package.json`, `package-lock.json` and all four SQL migrations are unchanged. No user, report, photo, audit record or production authentication setting was deleted or reset. The ZIP excludes `.env`, `.git`, `node_modules` and QA-only files. `CHANGED_FILES.md` lists the source files to review.
om accessible database rows. Recent accounts means created in seven days, not a new approval workflow. Follow-up means an open case without an update for seven days, not an official response deadline.
- Added a real OpenStreetMap street-tile layer with visible attribution, Philippines/Caraga controls and a bundled Philippine outline. Existing clustering, counts, filters and report links remain. Only catalog-matched approximate barangay coordinates receive pins. Manual/unmatched and old reporting areas remain in the list.
- Completed the existing Facebook provider availability check and callback error handling. Buttons require both the feature flag and the Supabase provider setting. PKCE/signed flow cookies, server sessions, role redirects and existing identity handling remain in use. Missing email, cancellation, identity conflict and failures have specific guidance.
- Reduced the hero to the original local rice-field MP4 and still fallback. Removed extra active scenes, automatic rotation and media icon buttons. Added graceful autoplay failure, visibility pause and reduced-motion handling. The original file is preserved byte-for-byte; its source is photo animation, not newly filmed vegetation.
- Kept the existing three-language navigation only. Added the new navigation labels consistently to English, Filipino and Cebuano; Account settings marks proposed wording for Farmer/MAO review. Forms, status guidance and agricultural resources remain in their existing English presentation; no automatic agricultural translation was added.

## Merge and run on Windows

1. Stop the running dev server with **Ctrl+C**. Pull your latest GitHub commit and commit/back up local edits first.
2. Extract `CropWatch_Caraga_Usability_Update.zip`. Copy the contents of its `crop-watch-system` folder into the existing project folder that contains `package.json`. Review/merge matching files in VS Code. Keep your own `.env` and `.git`; neither is supplied. Keep all existing migrations. This update adds no migration and changes none of the four existing SQL files.
3. In the VS Code PowerShell terminal at that project folder:

   ```powershell
   npm.cmd ci
   npm.cmd test
   npm.cmd run dev
   ```

   Dependencies are unchanged; `ci` is useful for a fresh clone. Stop other Node dev processes first if Windows reports a locked Sharp DLL.
4. Open **http://localhost:3000** in Brave. Hard refresh using **Ctrl+Shift+R**. Preserve your current local Supabase values and `APP_ORIGIN=http://localhost:3000`.
5. Test using existing fictional Farmer, technician and administrator accounts. For a new isolated classroom setup, see `README.md` for the controlled demo account script. Do not reset existing accounts or rerun already-applied migrations.
6. Configure Facebook using [FACEBOOK_SETUP.md](FACEBOOK_SETUP.md) only when ready to test it. Keep email/password available throughout.
7. After local review, commit the source changes in GitHub Desktop, push, and let your existing Render service deploy that commit (or select Manual Deploy). Build command remains `npm ci`; start command remains `npm start`. Keep the existing dedicated Supabase project, persistent records and Render secret settings. Pull the same commit before working on your other PC.

## Test record

| Check | Result and limits |
| --- | --- |
| Automated suite | 15 tests pass: migrations/workflow/RLS, sessions, uploads, dates, CSV, signup role validation, provider gating, OAuth callbacks, queue rules, approximate coordinates and basemap fallback. |
| Actual Supabase Auth | Two fresh email registrations, confirmation links, Farmer profiles, duplicate handling, correct/incorrect passwords, refresh, sign-out and password recovery passed against an isolated local official Supabase Auth service. Email was captured by a local SMTP test server. |
| Case integration | Existing integration script passed: real Auth/PostgREST calls over an isolated PostgreSQL-compatible test database; report/photo receipt, concurrent duplicate protection, persisted retrieval, assignment, clarification reply, findings, released update, resolution/history and denied cross-role access. The private Storage API was a controlled local adapter, not the user's hosted Storage. |
| Browser report workflow | In a disposable test installation: saved a draft, refreshed/restored it, completed all three existing steps, submitted a report, saw its reference and found it after refreshing My Reports. Existing seeded reports remained readable. |
| Responsive browser checks | Homepage, sign-in/register, Knowledge Center, all three dashboards, report list/details, existing report form and user management checked in approximately 320/375/768/1280px CSS frames; no page-wide horizontal overflow in those checks. These are browser layout checks, not physical-device certification. |
| Enlarged text and keyboard | 200% root-text checks on the narrow homepage, Farmer details and Administrator user dialog; Menu opens using keyboard and closes with Escape, admin dialog supports Escape, focus indicators remain. |
| Map browser checks | Staff map fits narrow/tablet/desktop widths. Approximate marker/count and unmatched list/report link work. Forced tile failure and retry retain the geographic map and list. An ordinary OSM request displayed a provider access-policy notice in this test browser; successful street-tile rendering on the Render origin remains unverified. Choose Geographic map if tiles show a notice. |
| Hero browser checks | One original video plays in the test browser. Reduced-motion and blocked-media checks retain the still image. No slideshow or hero media buttons. |
| Logs | No unresolved application JavaScript or server errors in the final valid local test runs. Expected errors from deliberately blocked video/tiles and denied permissions are test fixtures. Early test-database concurrency errors in the browser harness were resolved in the harness. |