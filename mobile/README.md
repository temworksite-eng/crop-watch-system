# CropWatch Caraga for Android

For 2.1.1 and Android Build 11, see [the staging deployment and signing guide](../docs/RELEASE_2.1.1.md) and [the release verification matrix](../docs/VERIFICATION_2.1.1.md).

For the 2.0.1 source and Android build, see [the release guide](../docs/ANDROID_AND_RENDER_RELEASE.md) and [current verification](../docs/VERIFICATION_2.0.1.md).

CropWatch 2.0 is an Expo SDK 58 and React Native 0.88 application for the existing CropWatch website and Supabase project. Its Android application ID is `ph.cropwatch.caraga`. Expo configuration includes an iOS bundle identifier for future testing.

Start with [the release guide](../docs/MOBILE_RELEASE.md) and confirm that the deployment returns the public configuration at `/api/mobile/config`.

## Install dependencies and check the application

From this directory, using Node 24:

```sh
npm ci
npm run check
npx expo install --check
npm run bundle:android
```

The last command produces a JavaScript bundle. The build commands below produce an installable Android package.

## Build an APK

With Android Studio, a configured Android SDK, JDK 21 with Java 17 available to Gradle toolchains, and a phone or an emulator:

```sh
npx expo prebuild --platform android
npx expo run:android --variant release
```

The generated APK is under `android/app/build/outputs/apk/release/`. Use the Android Studio or Expo signing workflow for distribution.

The supplied preview was built with Gradle 9.4.1, JDK 21, a Java 17 toolchain, Android SDK 37.0, Build Tools 37.0.0 and 36.0.0, NDK 27.1.12297006, and CMake 3.22.1. To build just the APK after prebuild, run `./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64` from `android/`, or use `gradlew.bat` on Windows. The preview uses a test signing key.

For an internal APK from the Expo account of the project owner:

```sh
npx eas-cli login
npx eas-cli init
npx eas-cli build --platform android --profile preview
```

If EAS requests a change to the dynamic configuration, set `CROPWATCH_EAS_PROJECT_ID` in the build environment or set your public project UUID as `extra.eas.projectId` in `app.config.js`. The `production` profile generates an Android App Bundle for Play distribution. `EXPO_PUBLIC_CROPWATCH_ORIGIN` defaults to the current Render website and can be set to a staged Express deployment. Stage and production use different local draft vault namespaces.

Use Expo Go only for quick UI testing where its modules are available. A configured development or standalone build is required for remote push on Android. Expo documentation covers [installable APK builds](https://docs.expo.dev/build-reference/apk/) and [Android FCM setup](https://docs.expo.dev/push-notifications/fcm-credentials/).

## Local emulator

For a test-only emulator build, set `EXPO_PUBLIC_CROPWATCH_ORIGIN=http://10.0.2.2:3000` and `CROPWATCH_LOCAL_HTTP=1` before prebuilding. Configure the local Express origin and an isolated Supabase test project. Credentials are configured exclusively on the backend. Use an HTTPS origin for staging and release builds and leave the local-only flag unset.

## Using offline reporting

1. Sign in online before field work. Create a report, or open a draft from **Report**.
2. Choose a crop, date and approximate barangay. Describe the concern and attach photos or videos if available.
3. Review the report. Offline submissions enter **Waiting to upload**. Leave the app open or reopen it after reconnecting. **Submitted** is shown only when the backend returns a case reference.
4. If a transfer fails, open the saved report to see which attachments remain. Completed files are reused when possible. A partially transferred file starts again from the beginning.
5. Use **Sync draft to my account** to take a snapshot of an unfinished report. On a second device, use **Check synced drafts**. Files are kept on their original device until uploaded. Fields and attachment names can be synced before those uploads. Both devices’ edits are kept when a conflict is detected. Compare the versions or keep your device copy until ready to replace it.

The browser sees submitted cases and the persistent inbox. Browser form drafts use the existing browser storage. The mobile app supports English, Filipino and Cebuano, email/password sign-in and configured Facebook sign-in returning through `cropwatch://auth/facebook`. Password recovery uses the existing website.
