# CropWatch profile and UI verification

8 November 2026. All test accounts, messages, reports, images and videos below were fictional disposable data in an isolated test environment. No live CropWatch user records were changed.

## Automated results

`npm test`: **23 passed, 0 failed, 0 skipped**. The actual six SQL migrations execute in PGlite PostgreSQL with Auth/Storage fixtures. The suite includes existing authentication, report, case workflow and privacy tests plus new tests for:

- Administrator-only promotion, rejection of self-promotion/direct mutations, revocation of old sessions, recorded audit changes and prevention of removal of the last active Administrator.
- Authorized shared profiles and private contacts/avatars; unrelated-user denial; loss of case-based access after reassignment; no shared email/storage path fields; private Storage guards.
- Farmer-visible assignment identity without internal assignment remarks; unauthorized assignment projection denied.
- Others custom text validation and database check; failed submission rolls back; existing categories remain supported.
- Removed list controls/default All reports and retained next-step guidance.
- Automatic street-layer initialization, error state, in-place reload and attribution/network settings.
- Existing registration/confirmation validation, workflow transactions, scoped notifications, deduplication, media count/size/format constraints, real image/video decode checks, and persistent language strings.

JavaScript syntax checks passed. Git diff whitespace check passed with CRLF-aware checking. Original hero files, dependency manifests and the five prior migration definitions were compared with the starting project; preserved. The fifth migration in that starting project includes the two corrections the owner already applied successfully.

## Real application HTTP checks

Eight groups passed using official Supabase Auth and PostgREST executables against the six migrations, SMTP capture and a controlled private Storage adapter. This exercises real application endpoints, tokens, session cookies, Postgres policies and transactions. The adapter is **not hosted Supabase Storage**.

1. Two distinct public signups, required phone/password confirmation, Farmer-only registration, email confirmation, valid/invalid sign-in, sign-out, session reread and password recovery.
2. Actual HTTP PNG/MP4/WebM staging, deliberate one-time upload failure and retry, duplicate protection, report receipt, authenticated evidence download and video byte ranges.
3. Assessments, case messages/requests/replies, Farmer information replies, correct notification recipients and durable read/unread/deduplication.
4. Cross-case raw Data API, notification, contact and attachment denial; reassignment revokes case-specific access.
5. Required phone validation, profile updates and language persistence.
6. Private avatar upload failure/retry, save, 512×512 WebP decoding, authorized shared profile/image access, unrelated-user rejection, invalid-file rejection and removal. Ordinary profile PATCH cannot elevate role.
7. Others saved through the actual submission endpoint; role-change confirmation, permission rejection, promotion/downgrade, dashboard redirect and last-Administrator guard through HTTP.
8. Existing expanded `test:supabase` script passed in the same isolated configuration and cleaned its own temporary fixtures.

## Browser checks

- Owner Profile and Administrator account directory checked at **320, 360, 375, 390, 430, 768, 1024 and 1280 px**; no settled horizontal overflow.
- Homepage, sign-in, registration, Knowledge Center and coverage checked at 320/375/768/1280 widths; Farmer dashboard/reports/details/inbox at 375; Administrator dashboard/details/inbox/map and Technician dashboard/queue/details/profile/inbox/map at 320/375/768/1280. One initial dashboard measurement during loading overflowed briefly; its settled recheck passed.
- 200% root text on 375 px: registration and Technician dashboard, queue, detail, profile, inbox and map passed overflow checks.
- Desktop registration displayed two field columns at sufficient width, with a wider left information panel; phones remained one column.
- Farmer submitted an Others report through the unchanged three-step form with a PNG and MP4; receipt **CW-1009** appeared. Detail displayed the exact custom issue and both private attachments. Custom text became required for Others and cleared/disabled when switching away.
- Device draft saved, refreshed and restored custom issue/location/text. Unuploaded attachments were explicitly shown for reselection and then submitted successfully.
- Profile picture selected, previewed, uploaded, displayed and survived page reload. Technician phone edit returned saved feedback; private shared profile omitted email/security/edit controls. Report names/avatars linked to the authorized profile.
- Header language menu switched English/Filipino with stable radio values; Cebuano profile UI was inspected. Stored language and original user content remained intact. New translations still require human review.
- Three role shortcuts appeared in the mobile profile dropdown; top primary shortcut strip disappeared. Escape closed dropdowns. Administrator dialog showed all three roles, confirmation/reason and no phone editor. Native dialog keyboard support and map sheet close/focus behavior checked.
- Notification popup items had 14 px rounded borders, bounded mobile width and distinct unread state; inbox Refresh sits with Mark all as read.
- Monitoring initialized street tiles automatically; simulated unavailable tiles produced a clear Reload map/list fallback without geographic switch controls. Approximate barangay area opened in a short mobile sheet with report links. Live external tile availability in the owner's browser remains an owner check.
- Original hero remained the only motion background; reduced-motion check showed it paused with no source. Existing hero preservation test passed.
- No CropWatch JavaScript errors observed in the application-filtered browser log. Browser-extension telemetry errors and deliberate failed-tile/upload tests were excluded from this claim.

## Not verified here

- Live CropWatch Supabase Auth, database advisors, deployed Storage behavior, existing production records, real inbox delivery, Facebook login or Render logs/deployment: the connected account did not grant access to that project/repository.
- Physical phones/tablets, iOS/Safari camera libraries/codecs, actual screen readers or concurrent role changes on hosted PostgreSQL. The last-Administrator transaction lock was implemented; sequential protections and permission/session outcomes were tested.
- Translation fluency: Filipino/Cebuano entries are proposed wording for review, not approved official agricultural advice. Agricultural resource text was not automatically translated.
- Production orphan cleanup after a failed avatar-object removal. An unreferenced picture can remain private if Storage deletion fails; no automatic purge was added.
