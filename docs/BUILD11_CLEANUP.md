# Build 11 cleanup candidate

The owner requested removal of AI features and sensor/gateway features from web and Android. The owner subsequently confirmed that the existing design must stay, including decorative videos, glass effects and fonts. This candidate preserves those presentation files and retains ordinary report photos, video attachments, maps and the remaining core features.

## Retained

Accounts, registration/recovery, configured Facebook return, profiles and private pictures; incident forms, evidence capture and uploads, encrypted offline drafts and account sync; shared Farmer/Administrator/Technician workflow, assignment, clarification, verified findings, resolution and closure; role-scoped dashboards, report filters, approximate maps, analytics and website CSV; English/Filipino/Cebuano, resources, advisories, support, Activity Inbox, quiet hours and configured browser/Android push.

## Removed

AI photo suggestions, research consent/review, analysis queues, model artifacts, training/evaluation scripts, leaf-detection overlays; sensor/gateway collection, station screens, station staff/credentials/alerts, module toggles and active server routes. Unused camera-classification dependencies and obsolete pilot documentation, generated audit screenshots and old patch files are removed. Ordinary camera/gallery/video capture and optional JPEG compression remain.

The new forward migration revokes API execution for the named retired function overloads. Historical private records and all earlier migrations remain. No production records are deleted. Operational push and maintenance code remains where still used by retained features.

## Verification so far

- All 69 current Node tests pass, including report/media RLS, current assignment changes, case workflows, push queues, support/advisories, encrypted draft recovery and lost-response retries.
- Android TypeScript passes.
- Removed browser imports resolve, retained language controls have Filipino/Cebuano copy, and the forward migration is repeatable with retired API grants revoked.
- Original web/native design files, decorative videos and font files are restored. Existing hero behavior has its original regression check.
- Chromium checks pass for camera capture/retake and attachment handoff, encrypted photo/text recovery, frozen report replay after a lost response, Cebuano camera fallback, responsive sign-in widths, all three role views, assignment/account controls, staff-only assessments, and the report map. Offline service-worker/cache isolation and two-photo submission recovery pass with local API fixtures.
- Signed APK verification passes: package `ph.cropwatch.caraga`, version 2.1.1/build 11, compatible preview signer, target SDK 36, arm64-v8a/x86_64, 16 KiB ZIP/ELF alignment, Firebase resources, HTTPS/backup restrictions, Facebook callback marker and bundled-credential scan.
- The APK contains the retained field-video/animation configuration and excludes the retired station/photo-analysis UI strings checked in the bundle. Size: 52,586,758 bytes; SHA-256: `d9b8f160278e9c2ac66bd777fde5790c633cf9294796cbd66ff7fc107900509b`.
- The offline updater rejected an incomplete base and reconstructed the exact signed APK in Chromium without external network requests.
- Build 11 is not yet deployed or accepted on the owner's phone.

Build 10's previous owner-operated acceptance remains historical evidence; it does not establish that this changed candidate has passed device acceptance. The second-phone push test remains paused. No public app-store release or signing change is included.
