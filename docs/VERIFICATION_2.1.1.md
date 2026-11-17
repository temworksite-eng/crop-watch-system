# CropWatch 2.1.1 release verification

Release candidate 2.1.1, Android build 5, November 17, 2026. The local web shells were served at `http://127.0.0.1:3090` and `http://127.0.0.1:3091`. Google Chrome for Testing Headless Shell 157.0.8103.78 exercised the actual website assets with disposable API fixtures. There is no hosted staging URL for this verification. ADB detected zero connected devices. The available Supabase connection listed no CropWatch staging project. There was no physical station, Expo/FCM project configuration, or organization signing key.

“Local test” refers to actual code running against the documented fixture. For hosted or physical gates it is narrower than “Verified working.”

| Requirement | Website | Android APK | Shared Backend | Evidence or open gate |
| --- | --- | --- | --- | --- |
| Existing identity and session | Local protected routes | Type-checked existing Auth | Local cookie, bearer and active-session checks | Run staging Auth persistence, expiry and sign-out with each role |
| Farmer registration and verification | Local validation | Form retained | Local role and registration coverage | Registered email and confirmation still require staging mail |
| Password recovery | Routes and PKCE checked locally | First-party browser flow | Existing recovery routes | Check real staging reset link and return to app |
| Optional Facebook | Local PKCE tests | Optional native OAuth callback absent | Existing gated provider | Meta credentials and consent needed for expanded app parity |
| Role dashboards and work queues | Existing local route tests | Type checked | Local role-specific counts | Compare actual staging dashboards with three identities |
| Report fields, Others and area | Local browser fixture | Type checked and queue tests | Local validation and receipt SQL | Compare one real submission across clients |
| Multiple private photos and videos | Local preview and stored photo | Local queue tests, physical pending | Local decode, Storage fixture and RLS checks | Hosted private URL access and real Android camera/video pending |
| Reports and search | Local route and coverage tests | Existing filters | Local scoped SQL and query fixtures | Search own and inaccessible report on staging |
| Case detail, timeline and contacts | Existing scoped screen | Type checked | Local reassignment and private profile tests | Retest with actual Auth/Storage accounts |
| Requests, replies and case updates | Existing web workflow | Existing role controls | Local SQL transaction and events tests | Staging cross-client actions pending |
| Assignment and reassignment | Existing Admin actions | Existing Admin actions | Local authorization and audit | Staging case reassignment access and contact verification |
| Verified finding and impact | Existing form | Type checked | Local scoped finding tests | Compare verified result and analytics across clients |
| Admin accounts, revocation and audit | Protected routes | Existing native UI | Local role-change and last-active-Admin tests | Hosted sessions and final device coverage pending |
| Profile and preferences | Browser push, quiet hours and alerts controls added | Existing settings | Local account rules | Enrollment and cross-device profile check pending |
| Resources, privacy and terms | Local HTTP tests | Existing native screens | Same catalog | Field-language review pending |
| Five destinations and responsive design | Browser at 320/360/375/390/430/820 px | Expo compilation targets build 5 | Scoped data | Need physical keyboard, font scaling, TalkBack, safe areas, landscape and tablet |
| Approximate monitoring map | Report, station and alert modes | Report, station and alert modes | Local location and scope tests | Match genuine sparse station/case data across clients |
| Persistent Activity Inbox | Existing inbox and authenticated tap route | Existing inbox | Local protected routing and events | Check authorized deep links and scope changes on staging |
| AI entry and crop notice | Local reporting form exercised | New native report panel type checked | Scoped rice-only offer | Field model needed for supported suggestions |
| In-form per-photo consent | Local capture and retained consent tested | Local queue mapping and type check | Local atomic SQL tests | Verify actual media/consent from each staging client |
| Attachment linkage and duplicate protection | Local lost receipt and linked request | Local queue tests | Local consent idempotency and case scoping | Hosted retry with private Storage pending |
| Trained rice candidates | Research study only | Same server rules | Versioned weights and checksums | Both failed the declared gates |
| Per-class metrics and rejection | Documented research results | Same outcomes | Held-out benchmark and independent OOD check | Independent Philippine samples for supported classes unavailable |
| Decoded input and quality | Browser fake-camera and fallback | Native checks type checked | Local Sharp corrupt/dark input tests | Physically compare focus, orientation, light and crop framing |
| Supported matches and alternatives | Blocked | Blocked | Current research worker abstains | Need passing independent field benchmark and staged model |
| Offline analysis and restart | Local restore and queue simulation | Local attachment and intent recovery tests | Existing idempotent queue with new receipt keys | Physical Android restart and temporary hosted failure pending |
| Analysis cancellation and retry | Request and job controls | Native job controls type checked | Lease cancellation/retry SQL tested | Exercise running job and reconnect on staging |
| Technician confirmations and history | Case review controls | Case review controls | Local review/audit tests | Supported match review and cross-client history require field model and staging |
| Separate Farmer, AI and Technician sections | Implemented | Implemented | Separate case and research records | Local tests show no verified finding created by AI |
| Consent withdrawal and research separation | Withdraw control | Withdraw control | Local in-flight cancellation and replay checks | Hosted race checks and actual attachment permissions pending |
| Model rollout, rollback, timeouts and quotas | Admin settings | Admin settings | Local model pause and quota paths | Hosted approved worker still needed |
| Privacy-safe AI export and monitoring | Existing operations aggregate | Existing summary | Scoped aggregates without photos in exports | Real model events and actual dataset validation needed |
| On-device AI | N/A | Excluded by quality gate | Research worker is server-side | Validate matched Android artifact before enabling |
| HTTPS browser camera and fallback | Browser fake capture, unavailable path tested | N/A | Shares report attachment validation | Real HTTPS deployment and camera denial/recovery pending |
| Android camera and fallback | N/A | Native permission recheck and gallery | Shares report attachment validation | Physical Android camera and permission tests pending |
| Live light, blur, framing and distance hints | Browser guide | Native guide | Local frame fixture | Device comparison needed. Relative framing is heuristic. |
| Symptom overlays and spatial AR | Blocked | Blocked | Green region highlighting only | Need validated symptom segmentation and physical platform measurements |
| Station registration and assignment | Admin controls | Native Admin controls | Local explicit station grant and audit | Test independent named assignment and revoke on hosted users |
| Secure signed sensor ingestion | Client views | Client views | Local replay, order, signature and range tests | Physical gateway and hosted transport pending |
| Calibration and sensor limitations | Displays measured and unavailable fields | Displays measured and unavailable fields | BME280 adapter and catalog | Physical instrument comparison and commissioning pending |
| Station history, health, stale cache and map | Local browser station fixture | Type checked | Same measurements and scope | Real station readings and placement pending |
| Sensor alert lifecycle | Staff controls | Staff controls | Local threshold, acknowledgement and recovery | Field sensor plus both clients required |
| Gateway buffering, outage and restart | N/A | N/A | 2/2 local simulator and spool tests | Run hardware disconnect and ordered resync |
| Gateway credential rotation and audit | Scoped status | Scoped status | Local signed-key rotation tests | Field gate pending |
| Android push registration and lifecycle | N/A | Expo wiring type checked | Local device and token tests | Staging Firebase FCM V1, EAS project and Android phone required |
| Browser push subscription and lifecycle | Browser controls and service worker | N/A | Web Push SQL and provider adapter. Local simulated provider tests. | Configure matched VAPID keys and supported HTTPS browser. Live appearance pending. |
| Inbox, quiet hours, retry and privacy | Browser UI and target route | Expo UI and target route | Local quiet hours, retry, subscription revoke and alert privacy tests | Observe real foreground, background and terminated receipt as applicable |
| Web encrypted drafts and media | Local export/reload and offline cached shell tests | N/A | Shared versioned draft contract | Test hosted Storage during reconnect and normal browser setup |
| Android encrypted drafts and caches | N/A | Existing vault and updated intent | Local queue and role isolation tests | Need physical app kill, low-storage and airplane mode tests |
| Resumable media, progress and failures | Shared chunk upload path | Chunk upload path | Local real HTTP and isolated private Storage tests | Real interrupted browser and Android large upload acceptance |
| Duplicate submission, version conflicts and receipt | Local browser replay | Local function and queue tests | Local revision/confirmation and privacy tests | Real mixed-client concurrency pending |
| English, Filipino and Cebuano | Shared copy, Cebuano camera fallback tested | Shared copy and types | Stored language preference | Full localization and field review pending |
| Analytics, filters, export and disclosure | Web charts and CSV source | Native analytics summaries | Local known-input, suppression and CSV tests | Compare real staging datasets and access |
| Operational analytics | Browser push outcomes added | Same scoped values | Existing events, dates and aggregates | No actual hosted AI, push or sensor observations |
| Scaling, retention, backups and archive | Scoped views | Scoped summaries | Daily export, retention and prior synthetic load report | Hosted query plan, backup restore and archive evidence pending |
| External warehouse and forecasting | Conditional, unavailable | Conditional, unavailable | Local aggregate export | No selected warehouse or threshold evidence. Forecast data unavailable. |
| Supabase policies and forward migrations | Cookie routes tested | Bearer-only rules tested | Local PGlite applied migrations and permissions | Hosted Auth/Storage policy rehearsal pending |
| Signed native release and install | Version endpoint tested locally | Signed APK build 5 verified structurally | Same release source | APK checksum and signature below. Physical installation pending. |
| Screenshots and acceptance evidence | Six local Chromium captures | No physical device captures | Logs and fixtures | Remaining cross-platform gates below |
| Production rollout | No production change | Preview candidate | Production untouched | Staging acceptance and owner authorization required |
| Requested technology exclusions | Express | React Native and Expo | Supabase | Native rewrite, Xamarin, Capacitor, VR and 5G-as-feature excluded |

## Measured here

- The untouched 2.1.0 source passed 44 Node tests, the mobile type check and 2 gateway tests.
- The 2.1.1 Node suite passed 47 tests, with three new focused regression tests and expanded analysis, station and origin coverage. TypeScript passed and Expo exported the Android Hermes bundle. The Express and Android runtime dependency audits reported zero vulnerabilities after pinning Expo fingerprint's minimatch dependency to the patched 11.0.1. A clean lockfile install passed. [Advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249)
- The two combined analytics queries ran nine times per synthetic isolated volume. At 2,000 reports the median and maximum were 84.2 and 142.1 ms. At 20,000 reports they were 979.0 and 1,543.8 ms. This is a local PGlite comparison. Hosted capacity, query plans and restore still need an operational test.
- Both browser test scripts exercised the actual renders and service worker. They verified camera capture with a fake camera, missing-camera fallback in Cebuano, non-overflow at six widths, zero pixel difference across a static sign-in reload, station stale-state display, encrypted IndexedDB recovery, lost receipt replay, consent attached to the correct photo, an offline refresh, persistent queue and fresh-tab isolation. The API and identities were fixtures. No hardware or provider is claimed.
- Both research samples and unsupported field examples were licensed, checked against source hashes and never included as raw photos. Version 2 abstained on all 24 supported holdout photos and 20/24 external unsupported photos. It failed the preregistered comparison and remains out of the runtime.
- All fourteen older migrations match the 2.1.0 archive exactly. The three additions were applied and replayed in isolated SQL tests. The final release version endpoint returned `{"version":"2.1.1","androidBuild":5}` on a local Express server.

## Signed Android artifact

The final Gradle `:app:assembleRelease` run succeeded with Expo's offline bundler. Package `ph.cropwatch.caraga`, version `2.1.1`, version code `5`, min SDK `24`, target SDK `36`, native ABIs `arm64-v8a` and `x86_64`. Alignment and APK Signature Scheme v2 passed. The template preview signing certificate matches the supplied 2.1.0 preview.

- APK SHA-256 `45fa5035a9f657f1a420ab3917979b647e90a9b95d78f124cca818f139f558cd`
- Signing certificate SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`
- Embedded API origin `https://cropwatch-caraga.onrender.com`. Stage-specific EAS/FCM and origin settings require a staging rebuild. Installation and physical verification remain open.

## Hosted and physical acceptance sequence

1. Confirm the HTTPS staging origin and `/version.json`. Install the matching signed APK. Record manufacturer, model, Android version, installed build number and signing certificate. Use three independently verified test accounts on the same Supabase project.
2. Submit a Farmer report with a photo and supported video on the website. Open the case and private attachments on Android, compare reference, status and timeline. Try the case using a second Farmer. Reassign the case as Administrator and repeat as the former Technician.
3. Exercise eligible consent and a private attachment worker job from both clients. Try decoded low-quality media, unsupported crop, a lost response and a queued request after restart. Verify allowed withdrawal, cancellation and the unchanged verified finding. Add positive suggestion and Technician confirmation, correction and rejection once a model meets the field gate.
4. Begin a large Android attachment upload, toggle airplane mode, restart the APK and reconnect. Repeat for a browser after re-authentication and confirm chunks resume, media stays private, the receipt is unique, and earlier client changes do not overwrite a newer server revision.
5. Commission a calibrated BME280 or other documented adapter. Capture a real reading, verify its times, unit, quality, graph, alert, analytics and assignment scope on web and Android. Disconnect, buffer, restart and resynchronize in order.
6. Receive a real browser push and one physical Android background notification. Check permissions, quiet hours in Philippine time, suspension and reassignment, generic lock-screen content and authenticated destinations. Capture provider ticket or acceptance and the received alert separately.
7. On supported web and Android devices, deny and grant camera access, adjust landscape, lighting and focus, retake, switch guidance mode and try ordinary camera and gallery. Complete localized screen-reader, keyboard and text-scaling checks before a public rollout.
