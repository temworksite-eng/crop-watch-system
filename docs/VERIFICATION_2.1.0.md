# CropWatch 2.1.0 verification

## Confirmed here

| Check | Result |
| --- | --- |
| Input archive and baseline | Audited the attached 2.0.1 Source(3). Baseline 36/36 Node tests, TypeScript passed. |
| Final Node tests | 44 passed and 0 failed via `npm test -- --test-concurrency=1`. Includes original regressions, camera copy and framing, private research lifecycle, signed station/replay, station maintenance, advisory/quiet hours and lost upload response. |
| SQL migration compatibility | Nine byte-identical historical migrations. All five new migrations applied and replayed in an isolated PostgreSQL fixture with simulated Supabase schemas. |
| APK source checks | `npm --prefix mobile run check`. Native Expo/React Native Android build and Hermes bundle compiled. ARM64 and x86-64 are packaged. |
| Web camera and responsiveness | Chromium checks at 320, 360, 375, 390, 430 and 820 CSS pixels. The sign-in screenshot matched after a reload. A fake camera device supplied test frames only to exercise browser capture, preview, attachment handoff and Cebuano camera-unavailable fallback. Technician station rendering used a separately scoped test fixture. |
| Gateway | Two Python tests covered a matching HMAC vector, persistent order, full spool, simulator separation and incomplete acknowledgement. HTTP and SQL tests verified signature binding, replay window, measurement validation, rotation, alerts and maintenance. |
| Dependency audit | Server `npm audit --omit=dev --audit-level=high` reported 0 vulnerabilities at the time of this build. |
| Analytics performance | PGlite on synthetic Administrator cohorts. Two combined analytics queries ran nine times per volume. The 2,000-report median/max were 99.8/456.7 ms and the 20,000-report median/max were 940.4/1158.2 ms. These are local measurements, not hosted capacity. |
| Model | Artifact and evaluation hashes checked. Provenance and measured failure are in the model card. The approved output policy for this artifact is abstention. |

## APK

`ph.cropwatch.caraga`, version 2.1.0 and version code 4, compiled with Expo 58, JDK 21 and Android SDK 37.0. The artifact's preview signature uses the Expo template certificate. The release embeds only the regular HTTPS backend origin, with the local HTTP option disabled and Firebase/Expo provider credentials absent.

APK SHA-256 `52fe2d86812ef32d9e769d9ae831e4c0db711aae067139900fc202b5fa29141c`. Compare the package you install. Check signing compatibility when upgrading an existing installation.

## Open acceptance gates

The software Android emulator stalled during startup in this environment, before installation. No Android device screenshots or physical phone acceptance are available from this run. The four supplied captures are Chromium screenshots of the real web components using isolated test data or the public sign-in page.

The local fixtures cover application logic and database permissions. A real hosted CropWatch staging database, Auth sessions, private Storage, the appropriate Expo/Firebase credentials and physical device acceptance remain open. No live notifications, real sensor readings or Philippine field predictions were verified. Production remained untouched. Use [the field checklist](ADVANCED_ACCEPTANCE.md) to record those results.
