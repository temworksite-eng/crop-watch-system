# CropWatch Caraga 2.0.1 release guide

## Source and staging deployment

1. Copy the supplied source over a clean copy of the current repository. Keep the existing server environment and the current website origin.
2. Run `npm ci` and `npm test` from the project root. Run `npm ci` and `npm run check` from `mobile`.
3. Compare the staging schema with the prerequisites in [the baseline mobile release guide](MOBILE_RELEASE.md). The required base includes the existing 2.0 draft and push migration `20261114151350_cropwatch_mobile_drafts_and_push.sql`. The historically optional `20261108093000` migration can be present.
4. Run only [20261115185404_cropwatch_field_tools.sql](../supabase/migrations/20261115185404_cropwatch_field_tools.sql) on the matching staging project. It creates field preferences, human findings, station data and research records plus associated authorization and reporting functions. It initializes three release controls in the paused state. After setting the corresponding deployment variables, an Administrator can open Module settings to enable an approved pilot.
5. Deploy the Express source to staging. Exercise both clients with separate staging Farmer, Technician and Administrator accounts. Use [the acceptance checklist](PHYSICAL_ANDROID_CHECKLIST.md).
6. Roll out the migration and backend in that order when staging passes. An earlier APK can continue to use the existing routes during the transition. The new APK needs the updated Express service for field tools, research, mappings and analytics.

## Environment variables

| Variable | Location | Use |
|---|---|---|
| `CROPWATCH_SENSOR_PILOT` | Express | Set to `1` when the intended station, gateway and staging validation are ready. Admins can pause the station module. |
| `CROPWATCH_AI_RESEARCH_CONSENT` | Express | Set to `1` only after the consent and privacy review. Enables optional consent collection. The release contains no inference model. |
| `CROPWATCH_PHOTO_GUIDE` | Express | Set to `1` when enabling the Android camera guide for a pilot. The ordinary camera and picker are available independently. |
| `CROPWATCH_PUSH_ENABLED` | Express and Render cron job | Existing push switch. Set to `1` only after configuring Expo Push Security and FCM V1 in the intended build. |
| `EXPO_PUSH_ACCESS_TOKEN` | Express and Render cron job | Existing server-only Expo Push Security token. Keep it out of the mobile environment. |
| `CROPWATCH_EAS_PROJECT_ID` | Expo build | Existing public EAS project UUID for push-enabled APKs. |
| `CROPWATCH_GOOGLE_SERVICES_FILE` | Expo build | Existing path to Firebase's Android application configuration file. This is distinct from the private FCM service-account key. |
| `EXPO_PUBLIC_CROPWATCH_ORIGIN` | Expo build | Existing public HTTPS Express origin. The supplied preview defaults to the user's Render origin. |
| `CROPWATCH_LOCAL_HTTP` | Local emulator only | Existing boolean guard for isolated localhost development. Leave off for delivered APKs. |
| `CROPWATCH_GATEWAY_ORIGIN` | Gateway | HTTPS origin of the CropWatch Express deployment. |
| `CROPWATCH_STATION_ID` | Gateway | Provisioned station UUID. |
| `CROPWATCH_STATION_TOKEN` | Gateway | Private credential issued by the Administrator. |

Keep the existing Supabase URL, publishable key and secret key in the Express and worker settings. Only the publishable configuration reaches the client. Keep the existing website password recovery redirects and the staging mobile confirmation URL `<origin>/auth/mobile-confirmation` in Supabase Auth. Native recovery guidance opens the existing browser session because its signed recovery ticket and PKCE verifier are browser-bound.

## Compile a new Android APK

Use Node 24, JDK 21, Android SDK Platform 37.0, Build Tools 36.0.0 and 37.0.0, Android Platform Tools, NDK 27.1.12297006 and CMake 3.22.1. Set `JAVA_HOME` and the Android SDK location. Accept the SDK component licenses. Builds use Expo SDK 58 and the locked React Native dependencies.

Run in the `mobile` directory using PowerShell.

```powershell
npm.cmd ci
npm.cmd run check
npx.cmd expo prebuild --platform android --clean --no-install
cd android
.\gradlew.bat :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,x86_64
```

The APK is at `mobile/android/app/build/outputs/apk/release/app-release.apk`. Verify its install signature with `apksigner verify --print-certs`. A preview produced by the generated template uses Expo's debug key. Version 2.0.1 uses the same package ID `ph.cropwatch.caraga` and increments the version code to 3. Verify the installed certificate before an upgrade. On a mismatch, preserve the existing installation and synchronize important drafts before arranging a build signed with the original project key.

For an Expo-managed preview, configure the intended project and run `eas build --platform android --profile preview` using the intended signing credentials. Use the production profile and organization-controlled key for Play distribution. Keep signing files and credentials outside Git.

## Expo and Firebase

1. Link the Expo project that owns the staging Android app. Set `CROPWATCH_EAS_PROJECT_ID` before generating the APK.
2. Register `ph.cropwatch.caraga` with Firebase. Provide its Android application configuration to Expo through `CROPWATCH_GOOGLE_SERVICES_FILE`.
3. Enable Firebase Cloud Messaging V1. Use Expo EAS credentials to add the restricted Android FCM V1 service-account credential to the project. Keep the private service-account key in Expo credentials.
4. Enable Expo Push Security and issue an access token for the Express deployment and worker. Set `EXPO_PUSH_ACCESS_TOKEN` on those services, then `CROPWATCH_PUSH_ENABLED=1`. Build and install a new Android APK with the project configuration.
5. Opt into Android alerts in Profile and accept the permission. Deliver the six event types to a physical Android device using staging cases. Check case access on open and generic lock-screen wording.

[Expo push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/) · [FCM V1 credentials](https://docs.expo.dev/push-notifications/fcm-credentials/) · [Expo tickets and receipts](https://docs.expo.dev/push-notifications/sending-notifications/) · [Local Android release builds](https://docs.expo.dev/guides/local-app-production/)

## Render delivery job

Create a Node Cron Job from the same repository revision as the Express service. Start with schedule `*/1 * * * *`, build `npm ci --omit=dev`, and command `npm run push:deliver`. Use the same HTTPS `APP_ORIGIN` and Supabase project as the web instance. Add the existing four required server variables `APP_ORIGIN`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` and the two push variables above. Use Node 24.22.1. The job claims persisted events, stores Expo tickets, checks receipts on later invocations, and revokes rejected tokens. Multiple workers use row leases. Provider timeouts can be retried and matching collapse identifiers reduce duplicate tray alerts. Inbox records and case access remain authoritative.

A config example is included in [render.push.example.yaml](../render.push.example.yaml). Render cron is a separate running service. Configure it only in a staging or intended release deployment.

[Render Cron Jobs](https://render.com/docs/cronjobs)
