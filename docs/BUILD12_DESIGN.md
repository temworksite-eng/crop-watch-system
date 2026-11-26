# Build 12 design revision

Build 12 retains CropWatch's green palette, glass panels, fonts, decorative field video, private report photos/video, report maps and existing workflows. It builds on the accepted Build 11 release. AI/photo-analysis and sensor/gateway features remain removed.

## Changed screens

- Android Home and authentication use the original field-motion video without a full dark overlay. A small light caption keeps the welcome text readable. Motion respects the existing Field animation preference, reduced-motion setting, background state and power saver.
- Home overview cards use larger vector icons, tabular totals, subtle borders and shadows. Cards and action groups adapt between one, two and three columns according to available width and font scaling.
- Android sign-in and registration use themed icon fields and an integrated text-only Show/Hide control. Existing Facebook, email confirmation and recovery behavior is retained.
- Android Monitoring map now uses Leaflet street tiles, clustering, labelled places, pan/zoom and Philippines/report-fit controls. Only authorized reports with catalog-matched approximate coordinates become pins. Native code loads account data; the map receives display fields without credentials. Offline and tile-error states retain the reports list.
- Web profile settings use two independent vertical columns, keeping browser alerts directly below account preferences. Header spacing follows measured height; the bell panel stays within the viewport. Analytics actions wrap and password fields suppress Edge's duplicate reveal icon.
- The web hero scales typography and spacing to the viewport. On short narrow screens, Scroll to explore appears before the action group so it remains visible without reducing browser zoom.

## Notification preference

One control turns device/browser alerts on and off. An account-specific saved preference survives reopening and sign-out. Sign-out still revokes the active delivery registration. On the next authorized session, an opted-in account can renew registration without another permission prompt. Explicit OFF persists and token rotation cannot reactivate it. Registration failures preserve the preference and can recover on reconnect. Browser/Android permissions and quiet hours still govern delivery.

## Deployment

No new SQL, Supabase project, Firebase client, notification keys or signing credentials are required. Deploy this source to the existing Render service. `/version.json` must report Android build 12. Android requires a new signed APK because the real map adds the native WebView module; a JavaScript-only update is insufficient.

Update the installed Build 11 preview in place with the compatible Build 12 preview. Preserve the existing app and drafts if Android declines the update. Do not uninstall it to work around signing errors. Keep the existing private configuration outside source archives.

## Verification

The 70-test Node suite and Android TypeScript check pass. Chromium fixtures cover browser preference persistence, sign-out recovery, account isolation, failed registration and durable OFF. The layout fixture covers 320×568 through 1920×1080 and short landscape windows, profile/alert placement, header panel bounds, authentication and analytics. The actual mobile map HTML loads public street tiles and safely opens a scoped fixture report; popup text is escaped. Existing role-workflow, camera/gallery, encrypted-draft and offline checks are recorded with the release evidence.

Native device acceptance remains necessary for the new video composition, WebView gestures and keyboard/font scaling. Test notification ON after closing/reopening, then explicit OFF, on the installed Build 12 app. The second-phone notification test remains paused. This revision does not publish to an app store.
