# CropWatch website and Android feature inventory

For the connected project's current verification and remaining gates, see [Connected release review](VERIFICATION_2.1.1.md#connected-release-review). Historical baseline entries follow.

Statuses in the baseline column describe the supplied 2.0 project. The release verification notes record which additions were exercised.

| Feature | Android baseline | Planned Android and shared changes |
|---|---|---|
| Email sign-in and session recovery | Complete | Redesign sign-in, add suspended/session messaging and safe retries |
| Farmer registration and email confirmation | Complete | Redesign registration and confirmation guidance |
| Forgot and reset password | Missing | Use the existing first-party browser recovery flow and return to native sign-in |
| Facebook authentication and identity linking | Website-only | Existing optional browser PKCE/cookie flow needs a separate native OAuth integration and callback registration |
| Farmer, Technician, Administrator dashboards | Partially implemented | Use live role-specific summaries, work queues, and recent reports |
| Three-step report and Others | Complete | Preserve draft, validation, location catalog and submission contracts |
| Saved drafts, offline queue, retry, conflicts | Complete | Surface states and progress and preserve idempotency |
| Camera, picker, media preparation | Partially implemented | Add permissions, photo inspection, optional compression, and photo framing |
| Reports, details, status and communication | Complete | Update layout with separate suspected and verified sections and timeline |
| Assignment, reassignment, case evidence | Complete | Preserve existing server actions and access checks |
| Inbox and notification records | Partially implemented | Add read filters, refresh and authorized reference numbers |
| Push delivery | Blocked by credentials and device validation | Finish configuration, status feedback, and physical Android checklist |
| Authorized approximate map | Missing | Native Caraga map, filters, selected-report sheet and accessible list |
| Profile, picture and contact | Partially implemented | Premium layout, picture removal, and scoped profiles |
| Shared language and notification preferences | Partially implemented | Use stored account preferences and localize core navigation and form entry points |
| Knowledge Center and public advisories | Missing | Render the existing resources catalog natively |
| Privacy and terms | Missing | Render the published legal text and preserve official links |
| Account management and audit | Complete | Preserve Administrator confirmation, server safeguards, audit and revocation |
| Legacy reporting-area administration and Facebook account linking | Website-only | Legacy area setup concerns older records and uses the existing desktop workflow. Facebook linking uses the existing browser OAuth session. |
| Report CSV export | Website-only | Retain the authenticated staff download, including the existing 500-row limit. Analytics summaries are readable on mobile. |
| Authorized analytics | Missing | Shared aggregations, staff charts and sanitized website CSV |
| Pilot IoT dashboards and provisioning | Blocked by hardware | Shared station management, restricted readings, ordered gateway uploads |
| AI-assisted research | Blocked by data and field validation | Consent, case-scoped research records and evaluation tooling |
| Photography guide | Missing | Native camera overlay and website capture instructions |
| Large-scale analytics infrastructure | Blocked by workload evidence | Benchmark PostgreSQL and document migration triggers |

## 2.0.1 source status

| Feature | Status | Release behavior |
|---|---|---|
| Core role workflows, media access and report tracking | Complete | Real React Native screens reuse current Express routes, Supabase accounts and case policies. Device acceptance is tracked separately. |
| Offline drafts and ordinary media selection | Complete | Local encrypted drafts, progress, explicit replacement and compression, and stable submission receipts use the existing queue. |
| Approximate monitoring map and Activity Inbox | Complete | Android uses bundled Caraga geometry and authorized report data. A card beneath the map presents the selected report, and a list provides an accessible alternative. Inbox items reopen through a fresh authorization check. |
| Shared account and profile settings | Complete | Update profile and contact, change or remove the profile picture, change the password, manage account alerts, and select an interface language. |
| Filipino and Cebuano localization | Partially implemented | Core navigation, form controls, and many existing labels have language support. New field-tool details and resource articles use English where translations are unavailable. |
| Password recovery | Website-only | Android provides a recovery screen and opens the site's signed, browser-bound PKCE reset flow. |
| Facebook and legacy area administration | Website-only | The optional Facebook sign-in and linking use browser PKCE. Earlier reporting-area administration remains on the existing web page. |
| Knowledge Center, privacy and terms | Complete | Native screens use the current website resource catalog and published policy text. |
| Report and analytics CSV export | Website-only | Browser handles authorized file downloads. Android presents the same aggregate data and reads case records in the app. |
| Analytics and structured Technician findings | Complete | Shared SQL functions, role-scoped web and mobile views, and separate suspected and verified categories. |
| Physical Android push delivery | Blocked by credentials and device testing | Provider routing, preferences, queue and receipt processing are implemented. No physical-device receipt was observed. |
| Physical IoT station | Blocked by hardware and field validation | Station administration, database rules, gateway spool and client displays are available for staging. |
| AI suggestions | Blocked by data and field validation | The case-scoped research interface and classifier evaluation are implemented. Model inference remains disabled. |
| Optional camera framing | Partially implemented | Native capture, framing, retake and quality checks are implemented behind a setting. Low-cost-phone and Technician evidence-quality comparisons remain pending. |
| Separate big-data infrastructure | Blocked by measured need | PostgreSQL is measured at two synthetic volumes. A scaling decision requires hosted workload evidence. |
