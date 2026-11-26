# CropWatch Build 10 release handover

26 November 2026, Philippine time. Core web and Android Build 10 acceptance is complete based on the owner's reported tests and the recorded automated/hosted evidence. This is the signed preview/pilot release. Optional AI suggestions remain gated by field evaluation, physical sensors need calibrated hardware acceptance, and the second-phone push test remains paused.

## Frozen release identity

- Application: CropWatch Caraga 2.1.1, Android build 10, package `ph.cropwatch.caraga`.
- Website: https://cropwatch-caraga.onrender.com
- Release files: https://chatgpt.com/space/page_722b598f8fa481919363abb04b4dcae0
- Planned release tag: `v2.1.1-build10` in the private repository. The documentation PR is ready for review; merging it and creating the final tag are pending explicit owner approval. Automatic approval review blocked the immediate default-branch merge because it may trigger deployment.
- APK: `CropWatch_Caraga_2.1.1_Build10_Preview.apk`, 65,440,894 bytes.
- APK SHA-256: `1a83c0376c58f9effe175d2a8cef8a777685e7df022721f740dd0b7d3a8262b6`.
- Preview signing certificate SHA-256: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`.
- The same compatible signer and storage namespace preserve in-place updates from the verified Build 9 preview. Preserve existing app data and drafts.

The runtime source imported on main at 3ef93ec matches the verified source from e17b297. Later acceptance/handover commits change documentation and verification records, not runtime behavior. All 72 Node tests, Android TypeScript and signed APK checks passed for that runtime. All 15 public deployment checks passed on build 10, and all 20 repository migration versions were recorded in Supabase.

## Accepted behavior

The owner confirmed website registration/confirmation, recovery and Facebook login; Android registration/email receipt and Build 10 Facebook session completion; offline text/photo recovery and online draft sync; the complete three-role shared-case workflow and stated access restrictions; and search/filters, scoped dashboards, approximate map, same-period analytics and website CSV. The owner then reported the remaining module, device, alert and operational checks complete.

Owner reports establish operator acceptance, not independent agent observation. Email-authentication values, restore logs and signing-backup files were not supplied to the agent. Retain operator evidence privately; do not put private keys, auth links, tokens, passwords or private case media in Git or chat.

## Handover and operation

Keep the signed APK, its checksum, the tagged source, database/private-media backups and signing credentials under operator control. Source ZIPs exclude environment files, private keys and Firebase client configuration; preserve the existing project configuration separately. The Expo-managed signer differs from this preview signer and must not be substituted for an in-place update without a separate data-preserving migration plan.

Use the pilot with the accepted roles and features. Keep a short issue log containing build, role, screen/action, expected/actual result and a redacted screenshot or reference when needed. Apply future fixes on a branch and rerun the relevant tests; increment Android build numbers for new APKs. CI is not currently configured, so the local test evidence must not be described as a passing GitHub Actions run.

Monitor Render health/errors and the two Supabase delivery schedules/queues during the pilot. Keep the existing secrets and scoped worker authentication. Do not rerun historical migrations or rotate working credentials merely to finalize this release. Review leaked-password protection and other recorded account-level advisories as part of ongoing security maintenance.

For rollback, redeploy a reviewed known-good web source and preserve database/private-media data. Android version codes prevent ordinary downgrades: provide a higher-version corrective APK signed with the compatible key. Do not uninstall the app or restore over production as a rollback test. Rehearse recovery only in an isolated target.

Public app-store submission and a change of signing lineage are separate distribution work. This handover does not publish an app-store listing or enable the field-gated features.
