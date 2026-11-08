# CropWatch contact, communication, media and mobile update

This revision builds on the previous CropWatch Caraga Usability Update. Merge it into the existing project. It does not reset users, reports, Auth settings, earlier migrations, geography or the original field-motion hero. No packages were added and `package.json` / `package-lock.json` are unchanged.

## Apply to your existing CropWatch project

1. Stop the local development server before installing dependencies. Keep your existing `.env`, Git history and Render environment values. Copy the updated source into your existing checkout, review `CHANGED_FILES.md`, then run `npm.cmd ci` and `npm.cmd test`.
2. In your **CropWatch Supabase project → SQL Editor → New query**, run the entire file **`supabase/migrations/20261107233735_cropwatch_case_communication_media.sql` once**. It requires the four existing migrations. Do not rerun or delete those four. For a completely new test project, run all five files in filename order. The new migration runs in a transaction; investigate any error before deploying the new application.
3. Confirm that the Data API still exposes `public` and does **not** expose `cropwatch_private`. Leave Auth configuration, API keys and existing private photo storage intact.
4. The migration creates **`cropwatch-case-media`**, a private bucket allowing `image/webp`, `video/mp4` and `video/webm`, with a **20 MB** object limit. In Supabase **Storage → Settings**, check that the installation-wide file limit is at least 20 MB. Keep both CropWatch buckets private. Do not add public Storage policies or expose the server secret to the browser.
5. Commit the reviewed source to the existing GitHub repository and deploy the new commit on the existing Render service. Keep the existing build (`npm ci --omit=dev`), start (`npm start`), health check (`/healthz`) and HTTPS `APP_ORIGIN`. Required environment variable names are unchanged: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `APP_ORIGIN` and the existing Node settings. No SMS, push or case-email credentials are needed. Keep `ENABLE_DEMO_TOOLS=0` on the normal Render service.
6. Sign in as the existing Administrator and save a real contact phone in **Account Settings**. Existing Farmers and Technicians with missing or invalid contacts must do the same before using their workspace. Existing users remain intact; no phone number is invented or automatically backfilled. New Facebook users also complete this step. Administrators can set a valid contact when managing a Farmer or Technician; changes retain an audit reason. Administrator contacts are updated through their own settings or a trusted provisioning process, never public signup.
7. Run the live verification checklist below against your dedicated CropWatch environment before relying on the new features. The connected live project was unavailable during development; this release has not been deployed to your Render service by the author.

## What changed

### Mobile and accessibility

Compact headings, metrics, cards and form spacing retain the CropWatch colors, typefaces and glass navigation. Registration uses two columns only when the card itself has enough room; phones keep a readable single column. Workspace mobile navigation wraps by available text space and the footer is compact while keeping legal links and media credits. Long reports and case actions stay on the page.

The staff map’s short area details open in a scrollable bottom sheet on narrow phones. It has a named native dialog, Close button, Escape support, focus containment and focus return. The geographic basemap, filters, clustering, approximate barangay markers, unmatched-area list, public/private separation and tile fallback are retained. Report entry does not request exact GPS. Report-to-detail motion is brief and disabled for reduced motion. Loading states use lightweight skeletons and explicit saving/uploading states.

### Required contacts

Public email signup validates the required phone, email, name and confirmed password. New public Auth users remain Farmers even if they supply elevated role metadata. Phones are normalized to E.164; Philippine `09…` and `639…` mobile formats are accepted. Other countries use `+country code`. Format validation does not verify ownership or enable phone authentication.

Contact preferences remain linked one-to-one to the profile and protected by RLS. Case contacts use a guarded database function: authorized Administrators and the currently assigned Technician see the reporting Farmer’s number; the Farmer sees the active assigned Technician’s contact. The public map and unrelated Farmers/Technicians cannot read these contacts. Reassignment removes the previous Technician’s access immediately. Call and Text links open the device’s normal phone/SMS app; CropWatch does not place calls or send SMS.

### Case communication and in-app notifications

A durable case-action ledger links each event, its author, date, message and attachments. Existing status history, assessments, notes and transition/assignment rules remain in use. New actions and their attachments/notifications commit together. Retry keys prevent a lost response from creating another action.

Active Administrators receive new-report and Farmer-clarification notices and relevant Technician activity. Current assigned Technicians receive assignment/reassignment, Farmer replies and Administrator case events/messages. Staff can reply to case messages; Administrators can request work and the requested, assigned Technician can send one completion response. Relevant public updates and information requests reach the reporting Farmer. Internal messages, work requests, assessments and review notes remain staff-only. The report reference, plain-language event summary, date and relevant case/action link are stored with each notice. Recipient/event uniqueness prevents duplicate notices on retries.

Read/unread state survives refresh and another device. The bell refreshes on opening, when the page becomes visible, and every 45 seconds while visible and online; the notifications page also has Refresh. This is **in-app notification polling**, not push, SMS or case-email delivery. Critical case notifications remain available regardless of the legacy optional preference. RLS checks current case/action access when reading or marking notices. Old-assignee links stop working after reassignment.

Farmer information replies, including their author/date and evidence, appear in **Report Details → Farmer replies** and **Case Timeline**. Historical clarification replies remain readable as well.

### Images and videos

Reports, Farmer clarifications and the existing authorized staff case-action forms support up to **6 attachments / 40 MB combined**. Images: JPG, PNG or WebP, up to **5 MB each**, decoded and re-encoded to WebP without embedded image metadata. Videos: MP4 or WebM, up to **20 MB and 3 minutes each**. The server validates video container structure, video track and duration; it does not transcode codecs, scan all frame contents, or strip video metadata. Playback compatibility still depends on the device’s codec support. An authenticated Open attachment link remains available when playback fails.

The browser shows previews, removal controls and file-by-file progress. Progress covers the browser-to-Express transfer, followed by a confirmation state while Storage completes. Uploads are bounded and rate-limited on the server. Images are resized/re-encoded; videos keep their uploaded bytes. Whole-file retry is used rather than resumable video chunks.

Files stage privately before the report/action commits. A failed upload leaves the text and file selections available for retry in the open page. Draft metadata remembers selected filenames; after refresh, completed uploads restore while unuploaded files need selection again. Retry uses the same scope and byte hash. The database requires the matching Storage object, owner, case, retry scope and unexpired staging entry before committing. It enforces count, combined size and per-file limits. Existing photo records and their private bucket continue working.

New attachments are stored as Storage objects, with metadata rows linked to a specific report or action. They are not embedded in database rows. Case-authorized streaming supports byte ranges for video. Internal action evidence is inaccessible to Farmers; reassignment also revokes access for the former Technician. Signed Storage URLs used by the server are not placed in the frontend. Native controls, image dialogs and authenticated fallback links provide media access.

### Languages and permissions

The header selector and Account Settings offer English, Filipino and Cebuano. The choice persists in the browser and signed-in account. Curated strings cover the core Farmer account, location selection, report steps, review/receipt, drafts/recovery, list/status guidance, details, clarification, media and notifications. English API values remain stable when option labels change. Names, observations, messages, place names and agricultural guide/advice text are not automatically translated.

**Filipino and Cebuano wording is provisional.** The UI says it is awaiting Farmer/MAO review. Review `docs/INTERFACE_TRANSLATIONS.tsv` with fluent local Farmers and MAO personnel, then update `public/assets/translations.js` consistently. General marketing, legal and agricultural resource material remains in its original language. A fluent human review was not obtained during development.

The file chooser explains camera access before use; existing-file selection remains available. The map/report workflow uses manual area selection and requests no GPS permission. No microphone permission is requested. **Voice notes are deferred**: recording, privacy/retention handling and physical-device microphone/codec testing were not completed, so no simulated recording controls were added.

## Unsent-media maintenance

Uncommitted staging expires after 14 days. Expiry prevents attaching stale files; it does not automatically delete Storage objects. Run the included server-side maintenance script periodically on a trusted machine with this installation’s environment, first as a dry run:

```powershell
node --env-file-if-exists=.env scripts/cleanup-unsent-media.js
node --env-file-if-exists=.env scripts/cleanup-unsent-media.js --apply
```

Each batch handles at most 100 expired unsent files. Repeat as needed. The Storage deletion must succeed before tracking rows are removed. Committed evidence, users, reports, actions and the legacy photo bucket are excluded. An ordinary Remove button uses the same expiry-first pattern so failed Storage cleanup can be retried. The maintenance RPCs require the server key. No public cleanup endpoint or automatic cron was added. Do not print the environment or commit its values.

## Verification performed in development

- Automated Node tests run the actual five SQL migrations against PGlite and exercise workflow/RLS, contacts, notification recipients/deduplication/read state, internal media, reassignment, expired sessions and guarded cleanup. Media tests use real tiny PNG, MP4 and WebM fixtures and reject disguised/incomplete files. Browser/server phone normalization and curated translations are checked.
- An isolated integration environment ran the official Supabase Auth and PostgREST executables with the actual Express app and migrations. Two distinct public email registrations, required phones, confirmation emails captured by local SMTP, malicious role metadata, duplicate registration, correct/wrong passwords, sign-out, session re-read and password recovery were exercised.
- Actual HTTP image/MP4/WebM staging, a deliberate one-time Storage interruption, retry/deduplication, atomic reports/receipts, private downloads and byte ranges were tested. Staff-only evidence, scoped contacts, Administrator work requests, Technician replies/completion, Farmer clarification, recipients/read states and access loss after reassignment were checked through the app and Data API. The Storage endpoint in this environment was a controlled private Storage adapter enforcing the real SQL policies and bucket restrictions; **it was not hosted Supabase Storage**.
- Browser checks used the actual app, isolated accounts and HTTP-backed data. A Farmer submitted two images plus a WebM video and received a reference number. A Farmer reply with image/MP4 recovered after an interrupted upload and appeared in details and timeline. An Administrator message retained its text and pending filenames after refresh, accepted reselected image/video evidence and reached the Technician. A Technician completed a work request with evidence. Image-dialog Escape/focus return and map-sheet Tab/Escape/focus return were checked.
- Layouts were inspected at approximately 320, 375, 768 and 1280 px for public pages, authentication, Farmer/Technician/Administrator dashboards, queues, report form, details, account settings and map. Narrow-screen enlarged text, native media metadata loading, language switching, tile failure/fallback and the single hero video were checked. See the final test results below for exact outstanding limits.

## Checks still required in your environment

1. On the deployed site, register and confirm **two email addresses you control**, including a non-Gmail address. Test wrong-password sign-in, refresh, sign-out and recovery delivery. Confirm both profiles have Farmer role and saved contacts. Check existing accounts with and without contacts, plus the existing Facebook profile-completion path if enabled.
2. Use authorized representative Farmer, assigned Technician, unassigned Technician and Administrator accounts. Submit a fictional report, follow its receipt and existing reports, request information, reply with evidence, send staff messages, request/complete work, reassign and test read/unread on another device. Confirm the previous Technician and another Farmer lose/never gain contacts, media and notices. Confirm no public role escalation.
3. Test **hosted private Storage**: several different images, MP4/WebM, six files, oversized/unsupported/too-long files, invalid content, limited connectivity, repeated submission and refresh recovery. Test direct unauthorized Storage/API access and seeking a video on your actual phones. Test maintenance in dry-run mode before applying it.
4. Inspect actual phone and tablet hardware (including iOS Safari and Android), keyboard and screen-reader use, 200% text, reduced motion, slow connections and OpenStreetMap availability from Render. Browser-width emulation does not replace physical-device or assistive-technology testing.
5. Have fluent Farmer/MAO reviewers approve Filipino/Cebuano interface wording. Agricultural advice needs its own authorized human translation; this release does not machine-translate it.

The existing Meta/Supabase Facebook setup is unchanged; follow `FACEBOOK_SETUP.md`. No real Facebook account, live CropWatch credentials, live SMTP inboxes, hosted Storage or Render logs were available to verify in this revision. No new Meta provider or Auth settings were applied.
