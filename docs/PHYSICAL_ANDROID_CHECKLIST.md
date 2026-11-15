# CropWatch physical Android acceptance

Use project-signed staging builds, a matching Supabase staging schema, test accounts for all three roles, and a low-cost Android phone plus a recent Android phone where available. Use only test records. Record the APK version, Android version, device model, network condition, and outcome for each task.

| Area | Check and expected result |
|---|---|
| Upgrade | Install over the existing preview with the matching signing certificate. Confirm encrypted drafts and the existing session remain account-scoped. Check a separate clean install. |
| Sign-in and recovery | Register a Farmer, confirm email, sign in, restart, then use the hosted password recovery and sign in with the replacement password. Verify suspension and session revocation stop case access. |
| Farmer report | Record a crop and barangay, use Others with required text, add photos and videos, review details, submit, confirm one reference, and open it on the website. |
| Small screens | At 320, 360, 375, 390 and 430 dp and a tablet, try long crop, diagnosis and place names, Filipino and Cebuano labels, Android keyboard appearance, and large text. Check focus visibility, readable inputs and all five destinations. |
| Offline and retry | Toggle airplane mode mid-report and mid-upload, restart, recover the encrypted draft, and verify resumption and one confirmed report. Simulate a lost server response and compare the resulting reference across both clients. Reopen conflicting drafts on two devices. |
| File selection | Select multiple files, inspect sizes, preview, replace and remove. Compare original and optional compressed output for size, time, colour and symptom visibility. Deny camera permission. Verify gallery fallback and private case media authorization. |
| Technician | Open a new assignment, record an assessment, request information, receive the Farmer reply, release an update, verify the case and record a structured finding. Reassign and confirm the original Technician loses case, attachment, profile and research access. |
| Administrator | Assign and reassign, review audit and analytics, test role promotion confirmation, suspension and restore, and confirm the last active Administrator remains protected. Toggle configured research/pilot availability. |
| Inbox and map | Compare unread count, read filters and refresh. Open case and map links under each role. Verify catalogue markers show approximate places, unmatched reports appear in the list, and revoked case links are unavailable. |
| Push | Confirm both FCM V1 and Expo configuration. Enable permission on a physical Android phone. Trigger assignment, reassignment, information request, Farmer reply, status change and authorized update. Test denied permission, disabled preference, deduplication, invalid token cleanup, lock-screen content and open after reassignment. |
| Analytics | Compare SQL stage results for a 30/90/365-day cohort against both clients. Inspect CSV quoting, role scope, verification separation and suppressed small municipalities. |
| Sensor pilot | Collect a physical reading, compare it to a reference instrument, disconnect the gateway, resume in order without duplicate readings, compare web and app views, and revoke the gateway credential. |
| AI research | Verify optional consent, visibility, withdrawal, ordinary report submission without consent, and disabled inference. A validated test model needs specialist evaluation before extended testing. |
| Camera guide | Try whole plant, upper and lower leaf, stem, fruit or grain, nearby plants and ruler framing. Test camera permission, dark, overbright and blurred test conditions, retake, keep, and ordinary capture fallback. Compare photo clarity and time against ordinary capture. |

Record which checks were observed on the physical device. Emulator and isolated database checks establish a separate verification record.
