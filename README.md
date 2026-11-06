# CropWatch

**Capstone Prototype** for the Web-Based Crop Pest and Disease Incident Reporting and Monitoring System for a Municipal Agriculture Office.

CropWatch is a college proposal pending instructor approval and validation with a Municipal Agriculture Office (MAO). Use fictional barangays, accounts, and suspected incidents. The workflow covers reporting, assignment, authorized assessment, updates, and outcomes. Automated diagnosis, pesticide prescriptions, GPS mapping, SMS, and farm visit scheduling are outside this scope.

## 1. Open the project on Windows

1. Install [Node.js 24 LTS](https://nodejs.org/en/download), [Git for Windows](https://git-scm.com/install/windows), [VS Code](https://code.visualstudio.com/download), and [Brave](https://brave.com/download/).
2. Extract the ZIP. In VS Code, choose **File > Open Folder** and open the extracted `crop-pest-monitoring-system` folder that contains `package.json`.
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

3. Use the project **Connect** dialog for the project URL and publishable key. Get a dedicated secret key under **Settings > API Keys**. In VS Code, edit `.env` with your own values.

   ```dotenv
   PORT=3000
   APP_ORIGIN=http://localhost:3000
   SUPABASE_URL=https://YOUR_CROPWATCH_PROJECT.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   SUPABASE_SECRET_KEY=sb_secret_REPLACE_ME
   ENABLE_DEMO_TOOLS=1
   ```

4. In **Authentication**, keep Email/password and new user sign-ups enabled. Set the Site URL to `http://localhost:3000` for local testing and add `http://localhost:3000/sign-in` to the allowed redirect URLs. Keep anonymous sign-ins disabled. The sign-up page prompts users to confirm their email when confirmation is enabled. To try public registration with a fictional `example.com` address, turn off **Confirm email** in this dedicated demo project for that test, then restore it. The seeded demo accounts in the next step are confirmed by the local script.

Supabase stores report rows in PostgreSQL, account credentials in Auth, and re-encoded photos in the private `cropwatch-incident-photos` bucket. Keep the secret key in `.env` on your machine or in the Render environment settings. The frontend receives neither Supabase key.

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
| MAO administrator | Ari Amihan | Case queue |
| Agricultural technician | Tala Silong | My assignments |

Use the generated credentials to sign in as each role through the same page. Each invocation creates a fresh set of accounts. For a set with a second farmer and an unassigned technician, use `npm.cmd run demo:accounts -- --with-access-tests` in place of the first command. The local script uses the dedicated server secret to provision staff. Public registration and the database trigger always create farmer profiles, regardless of submitted user metadata.

Open Brave and enter **[http://localhost:3000](http://localhost:3000)**. Keep the terminal running. Press **Ctrl+C** to stop it. The local app uses the dedicated Supabase project for persistence, so sign-in and report actions require an internet connection. If another app uses port 3000, set both `PORT` and `APP_ORIGIN` to a different localhost port and update the Supabase Auth URLs.

## 4. Workflow and permissions

| Current status | Action | Who can do it | Next status |
| --- | --- | --- | --- |
| New report | Submit a suspected incident | Farmer | Submitted |
| Submitted | Start review | MAO administrator | Under Review |
| Under Review | Select an eligible technician | MAO administrator | Assigned |
| Under Review | Reject with a reason visible to the farmer | MAO administrator | Rejected |
| Assigned | Start investigation | Assigned technician | Under Investigation |
| Under Investigation | Save an internal assessment, or release a farmer update | Assigned technician | Under Investigation |
| Under Investigation | Record a documented outcome after saving an assessment | Assigned technician | Resolved |

The prototype uses one assignment per case. Rejected and Resolved cases are closed. Assessment text and optional recommendations are separate from status and are visible to authorized staff. Released updates and the documented outcome use separate records that the reporting farmer can read. Assignment remarks are staff-only. The database stores the actor, timestamp, and relevant remarks for each assignment or status change.

Every case read starts with a signed-in user and a row-level access check. The application also checks the role on mutations, and the database locks the case while committing the status, assignment, outcome, and history as applicable. A farmer sees their own reports, a technician sees their assigned cases, and an administrator sees the full queue. Sessions end when the Supabase access token expires, after which users can sign in again. Sign-out clears the session cookie and revokes that session.

A report accepts one optional JPG, PNG, or WebP image up to 5 MB. The server decodes and re-encodes the image as WebP, with metadata removed. An authenticated CropWatch photo URL checks case access before the server fetches the image with a short-lived Storage URL. The signed URL stays on the server.

Each report attempt has a submission key. A retry with the same payload can recover the original reference. If Storage fails, the case and receipt are withheld. If Storage accepts a file and the subsequent database request fails, retry with the same draft. An abandoned attempt can leave an unlinked private object. If you need to remove an abandoned object, stop report submissions, compare its full path to `public.incident_photos.object_path` in the SQL Editor, and remove only confirmed unlinked objects through the Storage dashboard.

## 5. Test the prototype

```powershell
npm.cmd test
npm.cmd run test:supabase
```

- `npm.cmd test` runs without Supabase credentials. It uses local PostgreSQL WASM for the real migrations and SQL permissions, along with small Auth and Storage table fixtures. It also tests Express access handling, upload validation, and recovery from a failed Storage write.
- `npm.cmd run test:supabase` requires the two migrations, the configured `.env`, and `ENABLE_DEMO_TOOLS=1`. It starts its own local Express instance on an unused port. It creates five temporary fictional accounts, verifies the complete workflow, tests concurrent submission, and checks denied access at the page, API, Data API, and Storage layers. It attempts to remove only the test accounts, reports, and photos that it created.
- In Brave, open DevTools with **Ctrl+Shift+I** and toggle the device toolbar with **Ctrl+Shift+M**. At a phone width such as 390 px and at desktop width, try the report form and queues. Check the selected photo preview, keyboard focus, text status labels, and case cards on a narrow screen. Use a text file or an image over 5 MB to check inline errors. Refresh My Reports after a valid submission.
- For a manual access check, copy the case URL and the **Open photo** URL while signed in as the original farmer. Sign out and try both URLs as the second farmer and the unassigned technician. Both accounts should be denied.

## 6. Capstone presentation walkthrough

1. Open the home page and point out **Capstone Prototype**. Explain that CropWatch records a suspected incident for MAO review.
2. Sign in as the farmer. Submit a sample report for **Barangay Amihan Fields**, crop **Rice**, type **Possible disease**, and an observation date on or before today. For the description, use “Several rice leaves in the fictional demonstration plot showed brown spots over three days.” Attach a sample image. You can use `public/assets/field.webp` as a fictional photo for the upload demonstration. Show the reference number and refresh **My Reports**.
3. Sign in as the administrator, search for the reference, choose **Start review**, and assign the case to the technician.
4. Sign in as the technician. Open **My assignments**, start the investigation, and record a fictional internal assessment. Release a short update and enter an outcome to resolve the case.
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

In the service environment, set `NODE_ENV=production`, `NODE_VERSION=24.22.1`, the three dedicated Supabase values, and `APP_ORIGIN` to the exact HTTPS URL Render assigns. Render supplies the port. Use the exact deployed origin as the Supabase Site URL if it becomes your primary demo address, and add its `/sign-in` URL to the redirect allowlist. Run the same sign-in, upload, and denial checks at the Render URL before the presentation.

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

The field photograph is a generated illustration of a fictional scene. Manrope and Newsreader are distributed under the SIL Open Font License. Their license files are included under `public/assets/`.
