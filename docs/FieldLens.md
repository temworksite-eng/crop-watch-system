# FieldLens

## Phase 3 · Monthly comparisons and field visits

### How the office uses the comparison

1. An administrator opens **Report analytics → FieldLens · Monthly comparisons** on the web or Android. The panel compares the two most recent complete calendar months in Philippine time, independent of the 30, 90 or 365 day report filter. Select a municipality, crop and visible sign under **Review group**.
2. The counts come from the Phase 2 technician reviews. Each farmer counts once per group per review month. Both months must have at least five distinct farmers. A missing group can reflect too few reviews. Never interpret it as zero cases. The calculation excludes rejected cases, missing municipalities, mixed or inconclusive signs and the current partial month.
3. **Review rise** appears when the recent count is at least double the earlier count. A change from five to ten qualifies. A change from four to ten stays hidden. This rule measures reporting activity. Changes in outreach, access and review delays can affect it. It cannot establish prevalence, predict an outbreak or diagnose a crop.
4. Choose **Check reporting coverage**, **Prepare a field visit** or **Keep monitoring**, then **Save follow-up**. The decision belongs to the office. The database records its author, time and revision. Saving leaves case status, assignments, notifications and advisories unchanged.
5. A saved visit shows up to five recently reviewed, open, assigned cases from the newer month. Open a case and inspect the report, Phase 1 answer and Phase 2 evidence. Use **Request field work** in case actions to send a separate staff request. The assigned technician can reply using the existing work completion action. Closed, resolved and unassigned cases do not appear in the visit list.
6. Farmers and staff can open **FieldLens · Field guide** while composing a report or reviewing photos. Both apps use the bundled Knowledge Center in English, Filipino or Cebuano. For rice, a recorded sign takes priority over the prompt when choosing a guide. Unrecognized crop names get the general report checklist. Reading a guide does not edit the report. External references need a connection.

### Enable or roll back

Apply [the comparison migration](../supabase/migrations/20261216045515_cropwatch_fieldlens_patterns.sql) after the Phase 2 review migration in the intended Supabase environment. Set both server variables below and restart the matching API. Deploy the web assets and service worker together. Android needs a build containing the new screens. Existing clients can ignore the additional analytics field.

```dotenv
CROPWATCH_FIELDLENS_REVIEW=1
CROPWATCH_FIELDLENS_PATTERNS=1
```

The new flag defaults to off. Setting it to `0` removes the monthly comparison data and write route after restart. The previous review feature, bundled guides, standard staff work requests and stored decisions remain available independently. A missing comparison RPC leaves the other analytics panels usable. The API flag does not revoke database privileges. To freeze direct writes as well, revoke execute on `public.cw_save_fieldlens_plan(text,text,integer)` and `cropwatch_private.save_fieldlens_plan(text,text,integer)` from `authenticated`. Preserve review and audit history.

### Access and conflicts

Only active administrators get `fieldlensPatterns` in the web and mobile analytics responses. It is excluded from the CSV. The server accepts a choice and revision at `PUT /analytics/fieldlens/:key` under either API prefix. The database recomputes the comparison using both months, the area, the normalized crop, the sign and both counts. The key identifies that snapshot. Changed counts require a fresh decision. Prior decisions stay in the audit trail. Case links use the usual access checks and are refreshed from current assignments. A lost response can be retried with the same choice and revision by the same administrator. Conflicting edits return HTTP 409. Choose **Refresh analytics** before deciding again.

### Verify Phase 3

Run the Phase 1 and Phase 2 checks below. The review browser pilot also covers Phase 3, including error recovery, language switching, the case handoff and staff privacy. Use the following optional component pilot from the repository root after installing the mobile dependencies. Its renderer and React run in a temporary directory outside the app.

```sh
qa_dir=$(mktemp -d)
npm install --prefix "$qa_dir" --no-audit --no-fund react@19.3.0 react-test-renderer@19.3.0
NODE_PATH="$qa_dir/node_modules" node pilots/qa/fieldlens-mobile-check.cjs
```

The component pilot substitutes device services and API responses. Before a release, exercise the migration and both clients on staging with separate accounts. Check camera permissions, notification delivery, account switching, opening a visit from the analytics screen, return navigation and reconnecting on a physical Android device.

## Phase 2 · Staff photo review

### Use the review workflow

1. A farmer submits the normal report. The observation stays editable in Phase 1. Staff see the original text and, when the saved line still matches a Phase 1 question, a highlighted excerpt with the answer. A report without a prompt still works.
2. The assigned technician starts the investigation. If another view would help, choose **Request another photo** in the web review panel or in Android case actions. Edit the proposed message as needed and send it through the regular information request. The shortcut preserves existing drafts. On Android, finish or clear any draft text and attachments before using the shortcut.
3. The farmer opens the case and replies. On the web, expand **Attachments (optional)** and choose **Take a photo** for the AR guide. On Android use **FieldLens · AR framing**. Gallery, ordinary camera, video and text-only replies remain available. A reply returns to the existing review stage.
4. Staff can compare an original with a farmer reply, select a different pair, or review a single photo. The default pair uses the first report photo and the newest reply containing a photo when available. Open a photo for the full view. Neither the overlay nor an automatic classification is added to the evidence.
5. Only the assigned technician can record the final review during **Under Investigation** or **Verified**. Choose leaf marks, holes, yellowing, drooping, or inconclusive or mixed. Confirm once. A recorded review stays linked to the selected images and the original incident. This does not change the case status, count as an assessment, establish a cause, notify the farmer or publish an advisory.
6. Administrators see the staff review and an additional **FieldLens · Reviewed signs** panel under **Report analytics**. It covers the two most recent completed calendar months in Philippine time, independently of the rolling report filter. Each municipality, crop, sign and month needs five distinct reporting farmers. Repeat submissions count once per group. Inconclusive reviews, rejected cases, unlocated reports and the current partial month are excluded. An empty panel is expected for a new installation. Counts indicate reporting activity. They do not measure disease prevalence.

### Activation and rollback

Apply [the additive review migration](../supabase/migrations/20261216042408_cropwatch_fieldlens_review.sql) after the existing CropWatch migrations in the target Supabase project. Deploy the matching web/API code with `CROPWATCH_FIELDLENS_REVIEW=1` on the server and distribute a new Android build from the same revision. Keep service credentials on the server. The Android app reads the capability from the case response. No mobile environment flag is required. The previous APK can still use ordinary case actions.

The application flag defaults to off. Setting it to `0` and restarting the server removes the new API write route and optional case and analytics data. Phase 1 remains available. The flag does not remove stored reviews or database grants. If a database-level write freeze is needed, revoke execute on both `public.cw_record_fieldlens(uuid,text,text[])` and `cropwatch_private.record_fieldlens(uuid,text,text[])` from `authenticated`. Preserve the evidence and audit history.

### Access and reliability

The web and Android clients use the same session-checked case routes. Only authorized staff receive the review, through the existing case read. The review endpoint accepts a sign and one or two case-local image references. PostgreSQL checks the active session, current assignment, case stage, source and ownership. The review table is read-only for authenticated users under row-level security. The privileged write routine is in the private schema. The server never issues a public storage URL. Android requests protected images with the session token and disables image caching in this panel.

Photo references support both older incident photos and staged media. Staff attachments and videos are ineligible. Duplicate references and matching staged file digests are rejected. Re-encoded images and legacy photos with different IDs can still depict the same view. The technician should check that each image adds useful evidence. An identical save can be retried. A conflicting save returns a conflict. Deleting a linked image removes its review from future counts. Phase 2 requires a connection for access checks and saving. It does not alter the offline farmer queue.

### Verify Phase 2

Run these in addition to the Phase 1 checks below. Use disposable fixtures and keep the browser tests sequential. The review pilot and role pilot share loopback port 3092.

```sh
node --test test/field-tools.test.js test/fieldlens-review.test.js
python pilots/qa/fieldlens-review-check.py
```

The database tests replay migrations in PGlite. The API tests exercise both route prefixes with a simulated database client. The browser pilot uses fixture responses. Before releasing, check real device camera permissions, photo retry, request notifications, a reply after reconnecting, staff-only review visibility after reassignment, and comparison on a low-memory Android device. Use a staging project with separate farmer, technician and administrator accounts.

## Phase 1 · Farmer reports

This change belongs to the standard farmer incident report on web and Android. It leaves Bantay conversations, staff case actions, upload limits, report access and the earlier AI and sensor retirement migration in place. No API keys, new columns, server jobs or data migrations are required.

## Use the feature

1. Start a report and enter an observation of at least ten characters in the existing observation field. Dictated text uses the same input. Try “Naay mga mantsa sa dahon sa humay.” The optional question follows the interface language. Choose **Add to observation** to keep the answer, then check the combined text before submission. Unadded text is temporary. The question and answer are ordinary editable report text visible to the usual authorized readers.
2. Add a local JPEG, PNG or WebP. The app checks light and detail on a small local preview. It never rejects a photo for a poor score. A plain or shaded surface may produce a misleading hint. If the preview is unavailable, continue with the regular attachment controls. On Android, preview a saved local image to recheck it after reopening a draft.
3. On the web, choose **Take a photo**, expand **FieldLens · AR framing** and download the [marker](../public/assets/fieldlens-marker.svg). On Android choose **FieldLens · AR framing** from the photo step. Use a printed copy of marker 23, or show it on another screen. Keep the square and white border fully in view, with the subject to the right at the same depth. The guide is a projected grid, separate from the photo. It has no scale calibration. It works best with a flat stationary target, without glare or a steep camera angle. Moving leaves and shifted markers can invalidate repeat comparisons.
4. Use **Retake** or **Keep photo**. If the browser or Android System WebView does not support the camera, the normal camera and file chooser remain available. Web camera access requires HTTPS or localhost and permission. Android uses its existing camera permission.

## Model and data handling

The shared question selector uses 72 authored examples and a weighted five-neighbor vote over word and character TF-IDF vectors. It covers leaf marks, holes, yellowing and drooping. Weak matches, mixed signs and some negations lead to a general question. These examples and thresholds are illustrative. They have no field accuracy guarantee. Have local speakers and technicians evaluate prompt relevance on previously unseen reports before expanding the vocabulary.

FieldLens does not identify disease or recommend treatment. The camera and text checks run locally. Only the normal report text and selected attachments enter the existing draft and submission flow. The existing speech service can still receive audio when the user chooses dictation. The new code sends no images or notes to a separate AI service. The attachment image may include the physical marker, never the virtual grid. No personal or farm identifier is encoded in the marker.

The detector is adapted from [js-aruco2 2.0.0](https://github.com/damianofalcioni/js-aruco2) under the MIT license retained in the source. The website loads it when the AR guide opens. The service worker caches it with the report shell for offline use. Android uses an isolated, locally supplied WebView document. Its HTTPS base is a reserved .invalid origin, with no remote camera page. Keep the bundled source synchronized with the web camera by running `node scripts/build-fieldlens-camera.js` after changes to the detector, projection or marker. The tests check this automatically.

## Verification and release

With dependencies installed via `npm ci` in the root and mobile directories, run these from the repository root.

```sh
node --test --test-concurrency=2 test/*.test.js
node scripts/build-fieldlens-camera.js --check
python pilots/qa/fieldlens-check.py ./captures
python pilots/qa/offline-web-check.py ./captures
cd mobile
node node_modules/typescript/bin/tsc --noEmit
node node_modules/expo/bin/cli export --platform android
```

The Python pilots use Playwright with Chromium. Set CROPWATCH_CHROMIUM to the browser executable and run them one at a time on loopback port 3091. The FieldLens pilot simulates video and the WebView message bridge. An Expo export verifies JavaScript bundling. It does not produce an installable APK.

Before release, use an Android preview build with the project’s normal push configuration on a physical device. Check permission denial, app backgrounding and camera recovery, portrait and landscape alignment, local and restored photo hints, camera plus video attachments, and a queued report after a restart. Verify the farmer and assigned technician see the same approved text and clean image. Test with a second account to confirm isolation. For rollout, update the web assets and service worker together and release Android through the existing build process. For rollback, restore the prior web release and Android build. FieldLens additions already accepted by the farmer remain ordinary report text.
