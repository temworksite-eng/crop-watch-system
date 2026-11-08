# CropWatch mobile, case communication and media update — handoff

**Project status:** Implemented changes in the supplied source, **not deployed**. CropWatch remains a college capstone prototype, subject to instructor approval, MAO validation, and security/translation review. This handoff describes what is in the files and what was actually tested. It does not certify a production installation.

## What changed

| Area | Implemented in the source |
| --- | --- |
| Mobile | Narrow-phone (~375 px) and tablet responsive adjustments to forms, dashboard cards, reports, controls and layouts; reduced-motion transitions; content-shaped placeholders; case map details in a mobile dialog/bottom sheet. Existing homepage, field-motion hero, navigation and map preserved. |
| Registration and contacts | Required Philippine mobile number on Farmer registration; validated format (`09xxxxxxxxx`, `639xxxxxxxxx`, or `+639xxxxxxxxx`), canonical storage as `+639xxxxxxxxx` in `account_preferences`, editable in account settings; demo staff/admin provisioning includes contact values. Administrators cannot promote an existing account to Technician without a saved valid number. Public signup remains Farmer-only. |
| Case contacts | Farmer phone number available in the details of authorized MAO cases, with device call and SMS links. Assigned technician contact appears to authorized staff. Phone-number format is validated, **not verified as owned**. |
| Case communication | Persistent, recipient-scoped notifications for submissions, Farmer clarification replies, assignment, staff communications, assessments, updates, and important status decisions; idempotent event keys avoid duplicate notifications. Authorized staff can exchange private case messages. Clarification replies with author, time and evidence appear prominently in Report Details as well as the timeline. |
| Evidence | Farmer reports accept up to three images (5 MB each, JPG/PNG/WebP) and two videos (20 MB each, MP4/WebM). Case actions and messages accept up to five combined image/video files. Upload selection/removal, previews, progress indication, error states and retry of unsent forms added. Image metadata is stripped and images re-encoded to WebP. Evidence belongs to the report or the specific case event. |
| Media security | Private `cropwatch-case-media` Supabase Storage bucket, restrictive object policies, database metadata/RLS, server-side checking of case membership on every private media request, streamed authenticated MP4/WebM responses with `Range` forwarding. Legacy report photos retain their separate protected bucket. |
| Language | English, draft Filipino and draft Cebuano wording for key Farmer screens, status/next-step language, language selector and per-account persistence. A fluent Filipino/Cebuano speaker **must review and complete** the translations. Some secondary/dynamic errors still use English. |
| Permissions/loading | Authenticated case paths and service role checks, read/unread persistent notifications, upload/submit busy states, permission prompts only when a feature is used, manual location and file-upload alternatives. |

The implementation uses the existing Node/Express API, Supabase Auth/Postgres/Storage, HTML/CSS/vanilla JavaScript architecture. It is not a separate mock application.

**Original typography assets:** The downloadable revised-source bundle excludes the four bundled `.woff2` font binaries. If you are setting up a new folder rather than merging these source changes into your existing CropWatch folder, copy `public/assets/league-gothic.woff2`, `public/assets/manrope.woff2`, `public/assets/newsreader.woff2` and `public/assets/newsreader-italic.woff2` from **your own original CropWatch ZIP** into the same `public/assets/` directory to preserve the original typeface appearance.

## Required database setup

**Back up the Supabase database, Auth settings, and Storage before updating a deployed site.** Use a nonproduction Supabase project to rehearse the upgrade. The project includes five ordered migrations under `supabase/migrations/`. For an existing CropWatch deployment with migrations 1–4 already applied, apply **only**:

`supabase/migrations/20261108093000_cropwatch_contacts_case_events_media.sql`

For a fresh project, apply all five SQL files in filename order, following `README.md`. Check that the `public` schema Data API is enabled where expected and confirm appropriate `authenticated` and server permissions. The new migration establishes required tables/functions/policies and creates `cropwatch-case-media` as a **private** bucket; do not change it to public or add wildcard read policies. Also preserve the original `cropwatch-incident-photos` private bucket. Existing accounts without a saved phone must enter one in account settings before being considered fully ready; staff role changes are blocked until a valid phone is present. Existing Administrator accounts need their contact completed through an authorized profile flow. The migration does **not** automatically add or validate everyone's numbers.

In the server-only `.env` or Render environment supply `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY`, plus `APP_ORIGIN` and other settings in `.env.example`. Never expose `SUPABASE_SECRET_KEY` to the browser, GitHub, or a public URL. After database changes, restart/redeploy the **updated server and static files together**: the new routes require the new SQL functions. Test registration email confirmation and provider callbacks using the exact live origin.

## Limits and boundaries

- Notifications are **in-app only**, persisted to Postgres. CropWatch does **not** send an SMS, push notification, or staff-notification email. Supabase Auth's existing email confirmation is separate. Call/SMS buttons open the device's normal apps; no SMS gateway is configured.
- Mobile uploads currently use standard multipart requests with progress and retry feedback; they are **not resumable/chunked**. Save the text draft and reselect affected files after a browser/network interruption. Large 20 MB videos need a stable connection and adequate hosting upload limits.
- Private case files are stored in Storage, **not** embedded in database rows. If Storage succeeds but the database commit fails, an unreferenced private object may remain. Clean only objects confirmed unreferenced after investigating failures; do not indiscriminately delete stored evidence.
- New evidence is checked by MIME signatures and server-side size/count limits. Do not assume automated video transcoding/compression; users may need to record shorter footage on slow connections.
- Phone numbers are validated for Philippine mobile format but **not verified through an SMS ownership challenge**. Demo contact numbers are fictional and **must not** be called/texted.
- Voice notes were **deferred** rather than simulated; they need audio permission UX, storage policy, device/browser tests and privacy review.
- Only permissioned users are intended to access case media. A real Supabase penetration review remains necessary before using real Farmers' information.

## Tests actually run during implementation

**Passed:** `node --test test/auth-hero-update.test.js test/usability.test.js test/database.test.js test/media-events.test.js` — **11 of 11** local tests. These use PGlite/PostgreSQL WASM with migration SQL and Supabase-like auth/storage fixtures. Coverage includes Farmer-only signup trigger, phone validation and restricted promotion, saved language, video metadata and Storage checks, report/assignment/event notifications, staff messages in both directions, Farmer clarification evidence, idempotent event writes, and row/object-level access checks. JavaScript syntax checked via `node --check` across the app's JS files. These checks prove SQL behavior in the test harness; they are **not** a substitute for tests against your real database.

**Not run/verified:** The entire `npm test` suite could not run in this sandbox because the ZIP bundled a Windows-native `sharp` binary while the test runner is Linux and a fresh dependency installation was unavailable. On your Windows PC, run `npm.cmd ci` (to install the correct native binary), then `npm.cmd test`. `npm.cmd run test:supabase` was **not** run against a live Supabase project. The live Render instance was **not** deployed or checked; real email, actual photo/video playback and seeking, phone/SMS app launching, mobile browser and assistive-technology tests were **not** performed here. No production-grade performance or accessibility audit has been claimed.

## Staging/live verification checklist

1. **Setup:** Apply migration 5 to staging, verify both private buckets and row-level access policies, install dependencies with `npm.cmd ci`, start/redeploy the updated app with all required environment variables. Keep Render secret keys in environment settings only. Verify no production 500s on `/healthz`, registration and case pages.
2. **Accounts:** Register Farmer with and without phone; validate bad formats, email confirmation/recovery, session persistence, account phone edits; confirm public registration cannot create a staff/admin profile; staff provisioning and admin promotion require phone. Check a pre-existing account that lacks a number.
3. **Reports:** On a real phone and desktop, submit mixed photos/videos, remove selected attachments, view percent progress, deliberately interrupt uploads and retry; verify each file is associated with its report; test unsupported, too-large and too-many files; avoid duplicate reports after retry.
4. **Communication:** Farmer submits new case → appropriate Administrator notification. Administrator assigns case → assigned Technician notification. Technician requests information, assesses, rejects or updates → relevant recipients notified. Farmer replies with evidence → both timeline and Report Details show the reply; relevant Admin/Technician notifications arrive. Test staff messages in both directions and verify read/unread after refresh and sign-in on another device.
5. **Security:** A different Farmer and unassigned Technician cannot open case URL, its media route, or notifications; direct Storage reads/private object listing must fail. Only authorized people may see phone contacts, including after role changes or case reassignment. Ensure the browser never receives the server secret or private object paths.
6. **Video and UX:** Test MP4 and WebM playback and seeking, Safari/Chrome/Android device support, slow network, 375 px/390 px/768 px/wide desktop, tablet rotation, touch targets, scroll/close/focus of map dialog, keyboard-only navigation, screen reader labels and `prefers-reduced-motion`.
7. **Language:** Verify Filipino/Cebuano for registration, report steps, location selection, confirmation, statuses, clarification, details, notifications and next-step messages; check the setting survives refresh/sign-out/sign-in and obtain native-speaker sign-off on translations.
8. **Operational:** Confirm storage retention/cleanup practices, backup/restore, server logs, rate limits, storage volume and budget, and privacy-policy text before collecting genuine contact or farm data.

## Files to inspect

- Migration: `supabase/migrations/20261108093000_cropwatch_contacts_case_events_media.sql`
- Backend: `src/media.js`, `src/phone.js`, `src/routes/auth.js`, `src/routes/accounts.js`, `src/routes/incidents.js`, `src/routes/auth-flow.js`
- Frontend: `public/assets/usability.css`, `public/assets/report.js`, `public/assets/case.js`, `public/assets/site.js`, `public/assets/farmer-copy.js`, `public/assets/monitoring.js`
- Regression tests: `test/media-events.test.js`, plus existing `test/` tests

**Do not describe the system as fully deployed, multilingual-complete, or production-verified until the live checklist passes.**
