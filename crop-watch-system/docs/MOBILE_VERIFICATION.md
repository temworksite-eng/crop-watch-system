# CropWatch 2.0 verification

| Check | Result |
| --- | --- |
| Root `npm test` | 33 passed. This includes the website regressions, migration SQL and RLS, mobile bearer isolation, public Supabase key validation, draft conflict handling, queue recovery, push worker behavior, and the bundled area catalog. |
| Mobile `npm run check` | Passed TypeScript checking. |
| Expo Android JavaScript export | Passed. Metro compiled the Android JavaScript bundle. |
| Isolated integration with Supabase Auth, PostgREST 16.5 and PostgreSQL 17.11 | Passed with representative Farmer, Technician, Administrator, unrelated Farmer, and second Technician accounts. Tested both the six-migration baseline and the complete uploaded migration history. |
| Isolated media | Uploaded a real image and a short real MP4 through the Express routes using a test Storage adapter. Verified reusing a staged file, attachment association, byte-range video response, and cross-account denial. |
| Offline queue logic | Passed interrupted file transfer, reuse of completed files, receipt recovery, stale revision detection, and a conflicting submission on another device in the automated queue tests. |
| Push | Passed lease, token invalidation, provider-response handling with fixtures, private payload shape, and server-side notification routing. Device delivery requires Expo, Firebase and a configured APK. |
| Standalone Android APK | `:app:assembleRelease` succeeded. Android signature verification passed. The APK includes the native launcher and JavaScript bundle, targets Android API 36, supports Android API 24 or later, and contains ARM64 and x86-64 libraries. Its configuration points to the HTTPS Render origin. The preview uses an Android test signing key. |
| Android emulator | The standalone APK installed and launched on an Android 11 x86-64 emulator. The CropWatch sign-in screen rendered. The emulator displayed an Android system responsiveness dialog during the run. |
| Physical Android | Physical phone acceptance and push delivery tests are pending. |
| Hosted services | The public Render health endpoint responded successfully. No live migration or deployment was performed. The hosted Supabase schema, Storage, and push credentials still require staging verification. |

With real isolated Supabase Auth, a new account began as Farmer even when a role was supplied to registration. A local SMTP server delivered the test confirmation link. Password sign-in worked after the link was opened. The session refresh and the old session’s rejection after a role change both passed.

A report submitted through the mobile API with a custom suspected issue appeared through the website’s authenticated route. A report sent through the website’s submission route appeared in the mobile API. Another Farmer could not read the report or its evidence. The Administrator assigned and reassigned it. The Technician started an investigation, requested information, recorded an assessment and released an update. The Farmer reply appeared in the case timeline, and the staff-only assessment stayed private. The previous Technician’s case and notification access disappeared on reassignment.

The queue tests use the same report-queue code as the application. They model interruptions at the upload and response boundaries. A device run is needed to verify native file picking, encrypted file persistence across app restarts, media playback, foreground/background behavior, and connectivity transitions with Android.

The source archive includes exact migrations, locked dependencies, and the [release sequence](MOBILE_RELEASE.md). The original website remains independently deployable. Push starts disabled. Android signing and Firebase setup belong to the staging or production project owner.

The SHA-256 checksum of `CropWatch_Caraga_2.0_Android_Preview.apk` is `603ac8468358cc4e94b4195b810d146484b9482cfef04c3264e16a86accd7d72`.
