# Setup review

Current review, 26 November 2026, Philippine time. GitHub and Supabase access work. The hosted database lists all 20 repository migrations, including the advisory/support schema and security/index correction. Render reports version 2.1.1, Android build 10. Both push schedules are active. Browser worker version 4 accepted the approved test in one attempt and retained its registration, and the owner confirmed desktop display in normal Edge. No Android test delivery was queued. Other browsers and actual phone receipt have separate acceptance records. The second-phone push test remains paused.

The Expo dashboard screenshot supplied by the owner shows an FCM V1 service account for Firebase project `cropwatch-caraga` under Android package `ph.cropwatch.caraga`. Its managed upload keystore has a different certificate from the installed Build 9 preview. Preserve both credentials and the installed app. A future update must use the compatible signer or follow a separately planned migration that protects drafts. Do not uninstall the app to resolve a signing error.

The owner confirmed SMTP enabled, working password recovery, website Farmer registration/email confirmation and website Facebook sign-in. Android registration sends email, but messages arrive in Gmail Spam. Adding and saving `cropwatch://auth/facebook` in Supabase Redirect URLs resolved the initial website fallback: the live diagnostic passes both destinations and Facebook now returns to Android. Build 10 permits Facebook's harmless callback fragment marker through the existing PKCE exchange. The owner confirmed the update and Facebook sign-in now work; the regression and all 72 tests pass. Keep all five HTTPS callbacks and the Site URL. See FACEBOOK_SETUP.md. Mail sender authentication/inbox placement remains open.

The hosted role and feature rollback scripts passed against CropWatch. They cover case ownership, staff assignment and revocation, the case lifecycle through closure, structured findings, analytics scope, saved preferences, inbox updates, quiet hours, targeted advisories and support. Test records and queued deliveries were rolled back. These database checks do not establish actual email, provider consent, browser banner, camera or physical Android behavior. See the [current connected verification and remaining gates](VERIFICATION_2.1.1.md#connected-release-review).

The latest main commit 3ef93ec imports the verified Build 10 source. Its tree matches the verified release source, and all 15 public deployment checks pass on the live build 10. Use [the current finalization checklist](FINALIZATION_CHECKLIST.md) for remaining feature and recovery gates.

Historical setup notes follow. Their earlier access and deployment blockers have been superseded by the current review.

Candidate build 7 was reconciled against the supplied main export at commit `8084b0318d2bad1b6a10f86fee5a5e1a30137fec`. The 308 exported files have the same content as the reviewed ZIP after line-ending normalization. The reviewed ZIP also supplies the Git-ignored Android Firebase client file used by the existing preview APK. The assembled preview APK was verified as `ph.cropwatch.caraga` with version code 7 and the supplied Firebase client resources. Expo FCM V1 credentials still need account-side verification. See [build 7 verification and remaining acceptance](VERIFICATION_2.1.1.md#android-build-7-candidate).

## Reviewed build 6 source

- The included `mobile/google-services.json` matches Android package `ph.cropwatch.caraga` and Firebase project `cropwatch-caraga`. Local builds use it automatically; `CROPWATCH_GOOGLE_SERVICES_FILE` overrides it. The file is ignored by Git, so an EAS build needs the file supplied in its build environment.
- Android push also needs a matching FCM v1 service-account credential configured securely with Expo. That private credential must never be included in the source archive or APK. The existing Expo credential cannot be verified from this source.
- The previously built build 6 APK does not include this Firebase configuration. Adding it to source does not change an existing APK.
- The draft attachment fix still requires a real-device save, restart, reconnect and submit test. Existing missing attachments need to be selected again.
- The research AI model failed its documented release gates and is not ready for production suggestions. Independent evaluation and deployment setup remain needed.
- Sensor features need physical hardware, calibration and field checks. Hosted backup/restore, permissions and other release checks remain in docs/VERIFICATION_2.1.1.md and docs/RELEASE_ACCEPTANCE.md; actual completion may have changed since those documents.
- Preview signing is not production signing. Preserve local drafts if an update is rejected due to a signing mismatch.

## Source review: 19 November 2026

- The model artifacts were converted to CRLF line endings in the supplied archive, breaking their recorded SHA-256 integrity checks and server module startup. Their original LF bytes were recovered; both hashes now match the model card. `.gitattributes` prevents Git from changing those model files. The release gate remains closed.
- The Android and web Caraga catalogs contained the same data with differing line endings. Both now match byte for byte, and Git is configured to preserve LF.
- The uploaded root package manifest has the same scripts and dependency versions as this source; it was not substituted for the existing manifest and lockfile. The Admin SDK service-account credential is deliberately excluded from this archive.
- Mobile TypeScript passed. Sequential Node tests initially passed 49 of 50; after normalizing the catalog, the previously failing mobile test file passed all 6 tests. The complete suite was not rerun after this final data-only correction. Physical, hosted and field checks remain open.
