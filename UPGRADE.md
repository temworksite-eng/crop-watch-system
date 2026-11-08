> Latest: see [Profile and UI update](PROFILE_UI_UPDATE.md) and [its test results](PROFILE_UI_TEST_RESULTS.md). For an existing installation with the first five migrations applied, run only the new sixth migration before deploying this version.

# CropWatch Caraga update

> Latest release: see [COMMUNICATION_UPDATE.md](COMMUNICATION_UPDATE.md). If the four existing migrations already ran, apply only the new `20261107233735_cropwatch_case_communication_media.sql` migration once. The latest notes supersede earlier phone, attachment and language descriptions. Preserve all earlier migrations and records.

**Current usability update:** follow [CROPWATCH_REVISION_NOTES.md](CROPWATCH_REVISION_NOTES.md). It adds no SQL migration. Keep all four existing migration files; do not rerun files that have already succeeded. The historical Caraga setup below still applies to a database that has not yet received migration 4. See [FACEBOOK_SETUP.md](FACEBOOK_SETUP.md) for the exact current production provider setup.

## Update an existing Windows clone

1. In GitHub Desktop, open the private CropWatch repository and pull your latest commit. Commit or back up any local edits you want to keep.
2. Extract **CropWatch_Caraga_Update.zip**. Copy its contents into the existing folder that contains `package.json`, such as `crop-watch-system`. Merge the folders and replace the matching files. Keep your local `.env`.
3. Open your dedicated **TEM CropWatch** project in Supabase. In **SQL Editor → New query**, paste and run each missing migration in order. Use a separate query for each file.

   | Database already has | Run next |
   | --- | --- |
   | Schema, permissions, and workspace upgrade (1–3) | `supabase/migrations/20261106194648_cropwatch_caraga_locations.sql` |
   | Schema and permissions (1–2) | `20261106170515_cropwatch_workspace_upgrade.sql`, then `20261106194648_cropwatch_caraga_locations.sql` |
   | Fresh database | All four files in the order listed in [README.md](README.md#2-set-up-a-dedicated-supabase-project) |

   The Caraga migration adds location columns to the existing incidents table. It preserves earlier case records, photos, accounts, and assignments. Run each migration once per Supabase project.

4. Follow [Account provider setup](#account-provider-setup) if you want to test public registration or optional Facebook access. Your existing credentials still use the same sign-in page.
5. Open the existing project folder in VS Code. Run these PowerShell commands.

   ```powershell
   npm.cmd ci
   npm.cmd test
   npm.cmd run dev
   ```

6. Open [http://localhost:3000](http://localhost:3000) in Brave. Press **Ctrl+Shift+R** if you still see the previous design. If you need new fictional accounts, set `ENABLE_DEMO_TOOLS=1` in `.env` and run `npm.cmd run demo:accounts`.
7. After local testing, commit and push in GitHub Desktop. Pull that commit on your other computer. Its `.env` stays local. Both computers can use the same dedicated Supabase project.

## Account provider setup

### Email registration and recovery

1. In **Supabase → Authentication → Sign In / Providers**, enable Email, new user sign-ups, and **Confirm email**.
2. Under **Authentication → URL Configuration**, set the **Site URL** to `http://localhost:3000` for local testing. Add the exact callback URLs below. Add the equivalent HTTPS paths on your Render origin when you deploy.

   | Flow | Local redirect URL |
   | --- | --- |
   | Confirm a new email | `http://localhost:3000/auth/confirmation/callback` |
   | Reset password | `http://localhost:3000/auth/recovery/callback` |
   | Facebook, if enabled | `http://localhost:3000/auth/facebook/callback` |
   | Link Facebook, if enabled | `http://localhost:3000/auth/facebook-link/callback` |

3. In **Authentication → Emails**, configure a custom SMTP provider with a verified sender for public registration and recovery. Supabase's default mail service delivers only to project organization members. Keep the signup confirmation and recovery email templates using `{{ .ConfirmationURL }}`. Open the latest email in the same browser and profile where you requested it. The browser stores a temporary verifier for the link.
4. In Brave, use **Create Account** with a fresh address you can receive email at. Confirm it, verify that the **Field dashboard** opens, sign out, then sign in normally. Check **Forgot password?** using the same browser. The fictional accounts created by the script are confirmed separately so they can be used for classroom demos.

[Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [Email and password setup](https://supabase.com/docs/guides/auth/passwords)

### Facebook sign-in and registration

1. In Meta, configure Facebook Login with the callback shown under your Supabase project's Facebook provider. It is typically `https://<project-ref>.supabase.co/auth/v1/callback`. Configure `email` and `public_profile` and use authorized test accounts in development mode.
2. In Supabase **Authentication → Sign In / Providers → Facebook**, enter the Meta app ID and app secret. Add the applicable app callback from the table above.
3. Set `ENABLE_FACEBOOK_AUTH=1` in your local `.env` and restart. For account linking, also enable manual linking in Supabase, add the linking callback, and set `ENABLE_FACEBOOK_LINKING=1`. New public accounts always start as farmers.

[Supabase Facebook setup](https://supabase.com/docs/guides/auth/social-login/auth-facebook) · [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking)

## Reporting areas and privacy

- The report form uses the PSA PSGC catalog as of 30 September 2026. It includes the five Caraga provinces and the City of Butuan, which is listed separately. Select a city or municipality and type its barangay name.
- Matching barangays use a representative point derived from published administrative boundaries. Manually entered locations with no match are marked **Location needs verification**. They appear in the staff area list without a pin. Cases using the old reporting areas keep their original labels and remain accessible in the queue.
- The public map shows geographic coverage. Administrators see report totals across the queue. Technicians see assigned cases only. The map and drill-down use the same row permissions as report details. All points are approximate barangay locations. The browser uses bundled geographic layers and an OpenStreetMap street basemap with visible attribution. No tile key is needed for ordinary interactive viewing. Geographic map and the reporting-area list remain available if street tiles fail; unmatched areas have no invented pin.
- The photo bucket stays private. Draft text can be saved in the browser. CSV exports follow staff access and retain the 500-report limit.

[PSA PSGC summary](https://psa.gov.ph/classification/psgc/summary) · [Local geographic data credits](public/assets/geography/SOURCES.txt)

## Changes by area

| Area | Files |
| --- | --- |
| Registration confirmation, resend, and recovery | `src/routes/auth.js`, `src/routes/auth-flow.js`, `public/assets/auth.js`, `public/sign-in.html` |
| Homepage, navigation, coverage, and credits | `public/index.html`, `public/coverage.html`, `public/assets/site.js`, `landing.js`, `landing.css`, `theme.css`, `coverage.js`, `locale.js` |
| Search, crop directory, and resource detail pages | `public/knowledge.html`, `public/knowledge-resource.html`, `public/assets/knowledge.js`, `resources.js`, `resource-catalog.js` |
| Structured reporting and monitoring | `public/assets/report.js`, `location-picker.js`, `location-data.js`, `monitoring.js`, `caraga-map.js`, `overview.js`, `case.js`, `src/geography.js`, `src/routes/incidents.js`, `report-filters.js`, and migration 4 |
| Legal and setup | `public/privacy.html`, `public/terms.html`, `README.md`, `UPGRADE.md` |

The update keeps the same Express and Supabase architecture. Leaflet and its marker clustering plugin are bundled with their license files. There are no npm dependency changes. The interface supports English, Filipino, and Cebuano navigation labels. Forms and guide text currently use English, with selected links to Cebuano guides. The hero now uses only the original local field-motion video and its still fallback; the slideshow and media icon buttons are removed.

## Check your installation

Run `npm.cmd run test:supabase` after configuring your dedicated project and applying the migrations. It creates temporary fictional accounts and verifies sign-in, assignment, matched barangay pins, uploads, and case access, then attempts to remove its test data. Separately verify confirmation and recovery email delivery to a fresh account and test Facebook using your own configured Meta app. Finish the local checks before deploying on Render.
