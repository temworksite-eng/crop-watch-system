# Build 10 Android update

26 November 2026, Philippine time. Build 10 fixes a callback handler that silently discarded Facebook returns containing the harmless `#_=_` marker. Existing PKCE verification and rejection of implicit token fragments remain in place. The owner confirmed that the Build 10 update and Facebook sign-in now work. This closes the owner-operated native Facebook acceptance check; other workflows retain their separate acceptance requirements.

## Install the compatible preview update

1. Download **CropWatch Build 10 Android Update.zip** from [CropWatch Caraga Release Files](https://chatgpt.com/space/page_722b598f8fa481919363abb04b4dcae0) and extract it on your computer.
2. Open `Make-Build10-APK.html` in normal Edge or Chrome. Click **Choose File** and select the complete `CropWatch_Caraga_2.1.1_Build9_Preview.apk` saved on your computer. After verification, click **Save Build 10 APK**.
3. Transfer the saved APK to your phone and choose **Update** over the installed CropWatch app. Keep the existing installation and drafts if Android refuses the update; do not uninstall it.
4. Start a fresh **Continue with Facebook** attempt from the app. Verify that it returns to CropWatch and opens the correct account's dashboard. Report any error text without sharing callback URLs, codes or tokens.

The helper works locally and checks both input and output hashes. It recreates the already signed APK; it does not generate a signing key. It was tested in Chromium using only a loopback document request, with external requests blocked. An incomplete APK was rejected, and the downloaded file matched the verified signed artifact byte for byte. The Cloud browser's administration policy blocks file URLs, so its browser test served the unchanged HTML on loopback; no browser policies were changed.

## Verified artifact

- App version: 2.1.1. Android version code: 10. Package: `ph.cropwatch.caraga`.
- APK size: 65,440,894 bytes. ABIs: arm64-v8a and x86_64.
- APK SHA-256: `1a83c0376c58f9effe175d2a8cef8a777685e7df022721f740dd0b7d3a8262b6`.
- Signing certificate SHA-256: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`, matching Build 9 and the earlier previews.
- Required Build 9 input SHA-256: `6beadfe56f4b8755a673c296bad8276ec5e3a44f715d8be91b3b6cce38122fc0`.

A full local Gradle `:app:assembleRelease` completed with the existing preview keystore. APK v2 signature, ZIP integrity, 16 KiB ZIP/ELF alignment, release manifest and native deep-link declarations, Firebase client resources, bundled credential checks and the corrected marker in the Hermes bundle passed. All 72 Node tests and Android TypeScript checks passed. The source/API metadata uses build 10; the live Render deployment still reports build 9 pending source review and deployment.

The package, storage namespace and compatible preview signer are preserved. Keep the different Expo-managed signing credential unchanged. The callback correction requires no new SQL migration, Facebook secret or VAPID rotation. The second-phone push test remains paused. Gmail inbox placement and other physical acceptance gates are separate from this update.
