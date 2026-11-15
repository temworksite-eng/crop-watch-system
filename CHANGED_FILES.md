# Files changed in the Profile and UI update

## 2.0.1 additions and updates

| File | Change |
|---|---|
| `.env.example` | Updated |
| `START_HERE.md` | Updated |
| `docs/AI_RESEARCH.md` | Added |
| `docs/ANALYTICS_METHODS.md` | Added |
| `docs/ANDROID_AND_RENDER_RELEASE.md` | Added |
| `docs/EDGE_AND_CAMERA.md` | Added |
| `docs/PHASES_B_F_ARCHITECTURE.md` | Added |
| `docs/PHYSICAL_ANDROID_CHECKLIST.md` | Added |
| `docs/SENSOR_PILOT.md` | Added |
| `docs/VERIFICATION_2.0.1.md` | Added |
| `docs/WEBSITE_MOBILE_PARITY.md` | Added |
| `mobile/README.md` | Updated |
| `mobile/app.config.js` | Updated |
| `mobile/assets/caraga-map.json` | Added |
| `mobile/assets/content.json` | Added |
| `mobile/assets/copy.json` | Added |
| `mobile/package-lock.json` | Updated |
| `mobile/package.json` | Updated |
| `mobile/src/Analytics.tsx` | Added |
| `mobile/src/App.tsx` | Updated |
| `mobile/src/Case.tsx` | Updated |
| `mobile/src/CaseFields.tsx` | Added |
| `mobile/src/Content.tsx` | Added |
| `mobile/src/Files.tsx` | Updated |
| `mobile/src/Home.tsx` | Added |
| `mobile/src/Icons.tsx` | Added |
| `mobile/src/Map.tsx` | Added |
| `mobile/src/ModuleSettings.tsx` | Added |
| `mobile/src/PhotoTools.tsx` | Added |
| `mobile/src/Report.tsx` | Updated |
| `mobile/src/Stations.tsx` | Added |
| `mobile/src/Workspace.tsx` | Updated |
| `mobile/src/contracts.ts` | Updated |
| `mobile/src/copy.tsx` | Added |
| `mobile/src/ui.tsx` | Updated |
| `pilots/ai/evaluate.py` | Added |
| `pilots/sensor/gateway.py` | Added |
| `public/assets/case.js` | Updated |
| `public/assets/field-tools.css` | Added |
| `public/assets/field-tools.js` | Added |
| `public/assets/monitoring.js` | Updated |
| `public/assets/report.js` | Updated |
| `public/assets/usability.css` | Updated |
| `public/assets/workspace.js` | Updated |
| `public/privacy.html` | Updated |
| `render.push.example.yaml` | Added |
| `scripts/benchmark-field-analytics.js` | Added |
| `scripts/sync-mobile-content.js` | Added |
| `src/app.js` | Updated |
| `src/config.js` | Updated |
| `src/errors.js` | Updated |
| `src/routes/accounts.js` | Updated |
| `src/routes/field-tools.js` | Added |
| `src/routes/mobile.js` | Updated |
| `src/routes/report-filters.js` | Updated |
| `supabase/migrations/20261115185404_cropwatch_field_tools.sql` | Added |
| `test/field-tools.test.js` | Added |

## Earlier changes

See PROFILE_UI_UPDATE.md for behavior and setup. No new dependencies; package.json and package-lock.json are unchanged. The new migration is 20261108051628_cropwatch_profiles_roles_and_interface.sql.

```text
 M CROPWATCH_REVISION_NOTES.md
 M README.md
 M UPGRADE.md
 M docs/INTERFACE_TRANSLATIONS.tsv
 M public/assets/admin.js
 M public/assets/auth.js
 M public/assets/caraga-map.js
 M public/assets/case.js
 M public/assets/i18n.js
 M public/assets/locale.js
 M public/assets/map-basemap.js
 M public/assets/media-picker.js
 M public/assets/overview.js
 M public/assets/report-guidance.js
 M public/assets/report.js
 M public/assets/settings.js
 M public/assets/site.js
 M public/assets/translations.js
 M public/assets/workspace.js
 M public/coverage.html
 M public/error.html
 M public/forgot-password.html
 M public/index.html
 M public/knowledge-resource.html
 M public/knowledge.html
 M public/privacy.html
 M public/register.html
 M public/reset-password.html
 M public/sign-in.html
 M public/terms.html
 M public/workspace.html
 M src/app.js
 M src/contact.js
 M src/routes/accounts.js
 M src/routes/auth.js
 M src/routes/incidents.js
 M src/validation.js
 M test/database.test.js
 M test/usability.test.js
?? PROFILE_UI_TEST_RESULTS.md
?? PROFILE_UI_UPDATE.md
?? docs/PROFILE_UPDATE_CHECK.sql
?? public/assets/profiles.js
?? public/assets/refinement.css
?? src/routes/profiles.js
?? supabase/migrations/20261108051628_cropwatch_profiles_roles_and_interface.sql
?? test/profile-refinement.test.js
```
