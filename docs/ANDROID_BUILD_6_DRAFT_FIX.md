# Android 2.1.1 build 6: saved draft attachment fix

The reported same-phone failure happened after saving a report on the device and reopening it for submission. The encrypted media metadata survived, but asynchronous filesystem work could race with moving, cleanup or uploading.

Changes:
- Await the encrypted photo write before moving the file.
- Await the move into document storage before returning success or cleaning up.
- Await the decrypted scratch write before invoking upload or preview.
- Increment Android versionCode from 5 to 6; keep app version 2.1.1.
- Preserve the known public Expo project ID as the default, with the existing environment override.
- Add regression coverage for deferred writes/moves, native move failure and scratch lifetime during uploads.

Validation:
- Seven focused media and queue tests passed.
- TypeScript check passed.
- Original missing-await variants fail the regression tests.
- Android Hermes bundle exported successfully.
- Physical installation and offline save/reopen/reconnect/submit still require a device test.

Existing missing attachments cannot be recreated by this change. Keep the saved text and replace a missing attachment from the gallery.

Build configuration: use the same ph.cropwatch.caraga package and preview signing certificate documented in the earlier 2.1.1 verification. A separately installed app signed with another certificate cannot be updated with this preview certificate. Do not uninstall an app to resolve a signature mismatch while it still holds local drafts.

This source ZIP includes the matching mobile/google-services.json and local builds use it by default. Git ignores this file; for EAS builds supply it as a file environment variable named CROPWATCH_GOOGLE_SERVICES_FILE, or otherwise make it available to the build. This change does not alter the previously built APK. Firebase service account keys, Expo access tokens, Supabase secrets and .env files must never be bundled into the APK.

The local native build uses Android SDK 37.0, build tools 37.0.0, JDK 21 and NDK 27.1.12297006. Metro uses two workers and Gradle one worker to control build memory. The preview APK disables code minification and resource shrinking after optimizer instability in this environment; this increases APK size. The source retains Expo defaults. The generated Android project is excluded from the source archive, consistent with Expo prebuild.

The second-phone push test remains paused at the user's request.

Native build completed successfully. APK alignment and v2 signature checks passed.

APK SHA-256: `934771f8588b905c549793e52e4bf89b176e18efe8f4f75c4ad879b70a75d4c7`

Signing certificate SHA-256: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`. This matches the preview certificate in the supplied 2.1.1 verification. ABIs: arm64-v8a and x86_64. Package: ph.cropwatch.caraga, version 2.1.1, build 6, minimum SDK 24, target SDK 36.
