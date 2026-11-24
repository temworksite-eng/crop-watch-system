# Setup review

Build 9 retains the Build 7 and 8 preview signer. The new advisory and support features require `20261124172100_cropwatch_bulletins.sql` on the matching Supabase project before the web deployment. Render last reported Build 7. The GitHub connector returned 404 and the connected Supabase account did not list CropWatch. See the [Build 9 verification](VERIFICATION_2.1.1.md#build-9-release-candidate).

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
