# Website and Android — Build 11 candidate

Both clients use the same accounts, role permissions, incident records, case events and private Storage. The original visual design, fonts, field videos and glass effects remain. All functions below are retained; camera, permissions and push presentation depend on the device/browser.

| Feature | Website | Android |
|---|---|---|
| Farmer signup, email/password, configured Facebook | Yes | Yes, returns through mobile callback |
| Recovery and confirmation | HTTPS account callbacks | Opens existing account callbacks |
| Profile, private picture, contacts and languages | Yes | Yes |
| Report form, camera/gallery, photo/video attachments | Yes | Yes |
| Saved drafts and queued reporting | Encrypted browser vault, active page retry | Encrypted device vault, open-app retry |
| Account draft sync and version conflict handling | Existing draft API/recovery | Explicit sync and server-draft recovery |
| Review, assignment, clarification, investigation, finding, resolution, closure | Role scoped | Same shared workflow |
| Reports, filters, dashboards, approximate maps, analytics | Role scoped; CSV on website | Role scoped; analytics, no CSV button |
| Advisories, support, resources and Activity Inbox | Yes | Yes |
| Quiet hours and configured alerts | Browser Web Push | Expo/FCM push |
| AI analysis/research and sensor/gateway modules | Removed | Removed |

Current automated coverage includes database/session/media permissions, report retries, quiet hours, scoped support/advisories and browser rendered flows. Previous Build 10 device acceptance is owner-reported; Build 11 still needs an update test on the owner's actual phone. The second-phone push test is paused. See [Build 11 verification](BUILD11_CLEANUP.md).
