> **Current release: CropWatch 2.1.1, Android Build 9.** Existing installations should start with the [current setup review](docs/SETUP_REVIEW.md) and [connected verification](docs/VERIFICATION_2.1.1.md#connected-release-review). The connected project already lists all 20 migrations. Preserve your existing environment files, signing credentials and unsynced drafts. The fresh-project instructions below are for a separate new installation.

After deploying, run `npm.cmd run check:release -- https://cropwatch-caraga.onrender.com` for the 15 read-only public release checks. Run `node --test test/hosted-acceptance.test.js` for the rollback acceptance scripts against an isolated local database. Signed-in browser workflows, real email and notification receipt, and physical-device/field checks have separate acceptance records.

# CropWatch

**Capstone Prototype** for the Web-Based Crop Pest and Disease Incident Reporting and Monitoring System for a Municipal Agriculture Office.

CropWatch is a college proposal pending instructor approval and validation with a Municipal Agriculture Office (MAO). Use fictional accounts and observations when demonstrating the app. The report form uses real Caraga geography from the PSA PSGC. Monitoring shows role-scoped report counts at approximate barangay points. The project does not collect farm GPS coordinates or provide automated diagnosis, pesticide prescriptions, SMS, or visit scheduling.

If you already run CropWatch, use the [2.0 release guide](docs/MOBILE_RELEASE.md) for staging and migration. The [previous upgrade notes](UPGRADE.md) still cover website account providers.

For the website release that added required contacts, case communication, attachments and Farmer interface languages, see [COMMUNICATION_UPDATE.md](COMMUNICATION_UPDATE.md).

For the previous mobile usability, role queues, map, Facebook and single-video hero update, read [CROPWATCH_REVISION_NOTES.md](CROPWATCH_REVISION_NOTES.md) and [FACEBOOK_SETUP.md](FACEBOOK_SETUP.md). Merge the update into your existing repository; keep your local `.env` and all applied migrations.

## 1. Open the project on Windows

1. Install [Node.js 24 LTS](https://nodejs.org/en/download), [Git for Windows](https://git-scm.com/install/windows), [VS Code](https://code.visualstudio.com/download), and [Brave](https://brave.com/download/).
2. Extract the ZIP. In VS Code, choose **File > Open Folder** and open the extracted `crop-watch-system` folder that contains `package.json`.
3. Select **Terminal > New Terminal**. In PowerShell, run these commands.

   ```powershell
   node --version
   npm.cmd ci
   Copy-Item .env.example .env
   ```

   Use `npm.cmd` in PowerShell so commands also work when PowerShell blocks unsigned scripts. The lockfile installs the versions used by the project.

## 2. Set up a dedicated Supabase project

1. In the [Supabase Dashboard](https://supabase.com/dashboard/projects), create a fresh project such as `cropwatch-capstone`. Enable the **Data API** with `public` among the exposed schemas. Keep the Auth and CropWatch private schemas outside the Data API.
2. Open **SQL Editor > New query**. In VS Code, open the following migration files. Copy the entire contents of each file into a separate SQL query and run them in order, once on the new project.

   | Order | File | What it creates |
   | --- | --- | --- |
   | 1 | `supabase/migrations/20261106023430_cropwatch_schema.sql` | Tables, indexes, five fictional barangays, and a private bucket |
   | 2 | `supabase/migrations/20261106023440_cropwatch_permissions_and_workflow.sql` | Profile trigger, row permissions, Storage restrictions, and atomic case operations |
   | 3 | `supabase/migrations/20261106170515_cropwatch_workspace_upgrade.sql` | Expanded cases, notifications, account preferences, auditing, and reporting aggregates |
   | 4 | `supabase/migrations/20261106194648_cropwatch_caraga_locations.sql` | Structured Caraga incident locations, compatible submission, and geographic monitoring filters |
   | 5 | `supabase/migrations/20261107233735_cropwatch_case_communication_media.sql` | Required contacts, guarded case contacts, action ledger, private media and event notifications |
   | 6 | `supabase/migrations/20261108051628_cropwatch_profiles_roles_and_interface.sql` | Profiles, private pictures, Administrator role controls, and the Others category |
   | 7 | `supabase/migrations/20261114151350_cropwatch_mobile_drafts_and_push.sql` | Shared mobile API support, versioned drafts, and queued push |

   The complete uploaded history also contains a parallel case-event migration. See the release guide if it is already installed.

3. Use the project **Connect** dialog for the project URL and publishable key. Get a dedicated secret key under **Settings > API Keys**. In VS Code, edit `.env` with your own values.

   ```dotenv
   PORT=3000
   APP_ORIGIN=http://localhost:3000
   SUPABASE_URL=https://YOUR_CROPWATCH_PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   SUPABASE_SECRET_KEY=sb_secret_REPLACE_ME
   ENABLE_DEMO_TOOLS=1
   ```

4. In **Authentication**, enable Email/password and new user sign-ups. Keep anonymous sign-ins disabled. Follow [account provider setup](UPGRADE.md#account-provider-setup) for confirmation, recovery, public email delivery with custom SMTP, and optional Facebook access.

Supabase stores report rows in PostgreSQL, account credentials in Auth, legacy photos in `cropwatch-incident-photos`, and new report/action attachments in `cropwatch-case-media`. Profile pictures go into the private `cropwatch-profile-pictures` bucket. Keep the secret key in `.env` on your machine or in Render. The Android app receives the Supabase URL and publishable key.

[Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys) · [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security) · [Storage buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals)

## 3. Generate fictional accounts and run

Run the account command once with `ENABLE_DEMO_TOOLS=1`. It prints an email address and a randomly generated password per role in your VS Code terminal.

```powershell
npm.cmd run demo:accounts
npm.cmd run dev
```

| Role | Fictional account | First screen after sign-in |
| --- | --- | --- |
| Farmer | Mila Verde | Field dashboard |
| MAO administrator | Ari Amihan | System overview |
| Agricultural technician | Tala Silong | Monitoring dashboard |

Use the generated credentials to sign in as each role through the same page. Each invocation creates a fresh set of accounts. For a set with a second farmer and an unassigned technician, use `npm.cmd run demo:accounts -- --with-access-tests` in place of the first command. The local script uses the dedicated server secret to provision staff. Public registration and the database trigger always create farmer profiles, regardless of submitted user metadata.

Open Brave and enter **[http://localhost:3000](http://localhost:3000)**. Keep the terminal running. Press **Ctrl+C** to stop it. The local app uses the dedicated Supabase project for persistence, so sign-in and report actions require an internet connection. If another app uses port 3000, set both `PORT` and `APP_ORIGIN` to a different localhost port and update the Supabase Auth URLs.

## 4. Workflow and permissions

| Current status | Action | Who can do it | Next status |
| --- | --- | --- | --- |
| Draft on this device | Submit a suspected incident | Farmer | Submitted |
| Submitted | Start review | Administrator | Under Review |
| Under Review | Assign or reject with a reason | Administrator | Assigned or Rejected |
| Assigned | Start investigation | Assigned technician | Under Investigation |
| Under Review or Under Investigation | Request clarification | Administrator in review, or assigned technician in investigation | Needs More Information |
| Needs More Information | Send clarification | Reporting farmer | Previous review or investigation stage |
| Under Investigation | Record an assessment and verify with a reason, or reject with a reason | Assigned technician | Verified or Rejected |
| Under Investigation or Verified | Record a documented outcome after an assessment | Assigned technician | Resolved |
| Resolved | Close with a reason | Administrator | Closed |

One technician is assigned at a time. An administrator can reassign an open case and records the reason in the audit log. Internal notes and assessments stay visible to authorized staff. The case timeline includes status changes, clarification, and released updates. A case counts as verified only after a technician explicitly records verification.

A farmer sees their own reports, a technician sees assigned cases, and an administrator sees the full queue. Reads use the signed-in user's Supabase permissions. The database checks status, role, and assignment during each write. Account deactivation blocks database reads and revokes the account's current sessions. Administrator accounts are protected from edits in the directory.

Remember Me makes the HTTP-only refresh cookie persistent for 30 days after issue or renewal, subject to Supabase session settings. Without it, session cookies are used. Sign-out revokes the current session and clears the cookies.

Reports and authorized case actions accept up to six optional image/video attachments (40 MB total): images up to 5 MB, MP4/WebM videos up to 20 MB / 3 minutes. The server validates files and re-encodes images to WebP. Private action evidence follows case/action permissions. Saved text and staged-file recovery are described in [COMMUNICATION_UPDATE.md](COMMUNICATION_UPDATE.md).

Each report and case action has a retry key. Repeating the same operation recovers its receipt instead of creating a duplicate. Completed temporary uploads restore with the draft; unuploaded files need selecting again after refresh. Unsent files expire after 14 days and have an explicit maintenance script. Keep the legacy photo bucket for existing reports; see [maintenance and verification](COMMUNICATION_UPDATE.md).

## 5. Test the prototype

```powershell
npm.cmd test
npm.cmd run test:supabase
```

- `npm.cmd test` runs without Supabase credentials. It uses local PostgreSQL WASM for the real migrations and SQL permissions, along with small Auth and Storage table fixtures. It also tests Express access handling, upload validation, and recovery from a failed Storage write.
- `npm.cmd run test:supabase` exercises the website workflow on a dedicated test project with the current schema, a configured `.env`, and `ENABLE_DEMO_TOOLS=1`. It starts its own local Express instance on an unused port. It creates five temporary fictional accounts with reserved fictional contact numbers, verifies workflow, private media, case communication, notifications and Caraga monitoring, tests concurrent submission, and checks denied access at the page, API, Data API, and Storage layers. It attempts to remove only the test accounts, reports, and attachments that it created. Run it locally against the dedicated CropWatch test environment; keep demo tools disabled on Render.
- In Brave, open DevTools with **Ctrl+Shift+I** and toggle the device toolbar with **Ctrl+Shift+M**. At a phone width such as 390 px and at desktop width, try the report form and queues. Check the selected photo preview, keyboard focus, text status labels, and case cards on a narrow screen. Use a text file or an image over 5 MB to check inline errors. Refresh My Reports after a valid submission.
- For a manual access check, copy the case URL and the **Open photo** URL while signed in as the original farmer. Sign out and try both URLs as the second farmer and the unassigned technician. Both accounts should be denied.

## 6. Capstone presentation walkthrough

1. Open the home page and explain that CropWatch is a capstone prototype for recording suspected incidents for MAO review. Show how the homepage changes when you sign in.
2. Sign in as the farmer. Submit a fictional report using **City of Butuan (independent city) → City of Butuan → Ampayon**, crop **Rice**, type **Possible disease**, and an observation date on or before today. For the description, use “Several rice leaves in the fictional demonstration plot showed brown spots over three days.” Attach a sample image. You can use `public/assets/field.webp` as a fictional photo for the upload demonstration. Show the reference number and refresh **My Reports**.
3. Sign in as the administrator, search for the reference, choose **Start review**, and assign the case to the technician.
4. Sign in as the technician. Open **Monitoring Map**, filter to Butuan and open the report from its approximate barangay pin. Start the investigation, and record a fictional internal assessment. Verify the test case with a reason, release a short update, and enter an outcome to resolve it.
5. Return to the farmer account. Show **Resolved**, the update, the outcome, and the timeline. If time permits, demonstrate denied case and photo access with either of the additional accounts.

## 7. Prepare a dedicated Git repository and Render service

After the local checks pass, create an empty, dedicated private Git repository named `crop-pest-monitoring-system` with your Git provider. If you downloaded the source ZIP, initialize Git and commit before connecting your remote.

```powershell
git init -b main
git add .
git commit -m "Build CropWatch capstone prototype"
git remote add origin https://github.com/YOUR-ACCOUNT/crop-pest-monitoring-system.git
git push -u origin main
```

If using the existing local Git checkout, start at the remote step after checking `git status`. Git should never list `.env` as a tracked file.

In Render, create a **New Web Service** connected to this dedicated repository and its `main` branch. Use the repository root, **Node** runtime, and a dedicated name such as `cropwatch-capstone`. Set the build command to `npm ci --omit=dev`, the start command to `npm start`, and the health check path to `/healthz`. The included `render.yaml` provides the same settings for a Blueprint. A Free instance is suitable for a classroom demo.

In the service environment, set `NODE_ENV=production`, `NODE_VERSION=24.22.1`, the three dedicated Supabase values, and `APP_ORIGIN` to the exact HTTPS URL Render assigns. Render supplies the port. Use the exact deployed origin as the Supabase Site URL if it becomes your primary demo address, and add its enabled Auth callbacks to the redirect allowlist as described in [UPGRADE.md](UPGRADE.md#account-provider-setup). Run the same sign-in, upload, and denial checks at the Render URL before the presentation.

[Render Express deployment](https://render.com/docs/deploy-node-express-app) · [Render Blueprint reference](https://render.com/docs/blueprint-spec)

## Project layout

| Path | Contents |
| --- | --- |
| `public/` | HTML pages and responsive CSS, vanilla JavaScript, fonts, and image assets |
| `src/` | Express application, account and incident routes, validation, session checks, and photo handling |
| `supabase/migrations/` | Database schema, case transition functions, private storage, and RLS policies |
| `scripts/` | Controlled demo account setup and the hosted integration check |
| `test/` | Local HTTP, upload validation, and SQL workflow checks |
| `render.yaml` | Dedicated Render service configuration |

The homepage plays only the original local rice-field MP4 with a static fallback and reduced-motion support. The original MP4 is an animation of a photograph and should not be described as filmed vegetation movement. No external hero video is requested. See `public/assets/homepage-credits.txt` for photo and map sources. League Gothic, Manrope, and Newsreader have SIL Open Font License files in `public/assets/`.

## CropWatch 2.0 Android app

The native app is under `mobile/` and connects to the existing CropWatch Express service.
Start with [the mobile release guide](docs/MOBILE_RELEASE.md) for schema prerequisites,
configuration, build commands and staging verification.
