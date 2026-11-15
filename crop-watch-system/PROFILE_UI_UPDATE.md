# CropWatch profile and interface update

Prepared 8 November 2026. This update starts from the delivered Contact and Communication release, including the two migration corrections you successfully applied in Supabase. No production database or Render deployment was accessed during this task.

## Install in your existing project

1. Keep a copy of your current working project and commit any changes you want to keep.
2. Merge the files from this ZIP's `crop-pest-monitoring-system` folder into your repository. Keep your existing local `.env`, Git history, and Render environment variables. The ZIP excludes credentials, `.git`, dependencies and test services.
3. In your **CropWatch Supabase project → SQL Editor → New query**, paste and run the entire file `supabase/migrations/20261108051628_cropwatch_profiles_roles_and_interface.sql` **once**, from `begin;` through `commit;`. This is the new sixth migration. Your first five migrations must already be installed. **Do not rerun those five or delete their records.**
4. Check that the new profile table and functions exist using `docs/PROFILE_UPDATE_CHECK.sql` (a read-only query). Success verifies schema presence, not live application behavior.
5. Stop your local dev server before `npm.cmd ci` to avoid the Windows Sharp DLL lock you encountered previously. Then run `npm.cmd test` and `npm.cmd run dev` separately. No new packages were added.
6. Commit and push the merged code to your existing GitHub repository and deploy through your existing Render service. Existing environment variable names, start command, Facebook settings, and callback URLs remain valid.
7. Test your own Farmer, Technician and Administrator accounts on the deployed site, including picture upload, a custom issue, account changes, notifications and mobile map loading. A role change ends the affected account's sessions: sign in again to reach the new dashboard.

The migration creates the private `cropwatch-profile-pictures` bucket automatically (5 MB, WebP storage). Accepted JPG/PNG/WebP uploads are decoded, stripped of original metadata, cropped on the server to 512 × 512 WebP, and delivered through authenticated application URLs. Keep the Supabase global Storage limit at least 20 MB for the existing case videos. No new environment variables, Meta setup, storage keys, SMS providers or paid services are required.

If this installation already has a bucket named `cropwatch-profile-pictures`, its configuration must match the private 5 MB/WebP configuration; the migration validates this and stops without committing if it differs. It never deletes the bucket or its contents. This migration is intended to run once. Do not bypass unexpected errors by dropping existing objects.

## Changes

| Requested area | Implemented behavior |
| --- | --- |
| Registration | Wider desktop information section, balanced form width, compact two-column fields where space permits, one column on narrow phones; removed the phone helper paragraph. |
| Farmer report list | Removed All My Reports and My Reply Needed buttons; retained search, status guidance, notifications and direct links to reports needing replies. |
| Incident form | Category select with pest, disease, Not sure and Others; custom text required only for Others, cleared on category change, validated in browser/server/Postgres, saved and shown in details. Existing crop-specific issue examples, three steps, drafts, review, receipt and retry keys retained. |
| Inbox | Refresh and Mark all as read share an aligned action group for every role. Existing read/unread behavior remains persistent. |
| Profile text | Removed the two specified explanatory paragraphs and country-code placeholder. Existing phone normalization accepts Philippine 09/639/+639 formats and valid saved international numbers. |
| Staff case lists | All reports is the first tab and default list. Staff-action dashboard links still reach the authorized work queue. Concise next-step text: Record findings or update the report status. |
| Map | Street tiles start automatically on each visit. Removed Philippines/Caraga/Geographic-map switching controls and Retry street map. Bounded automatic recovery, reconnection recovery and a Reload map action handle failures. Verified approximate barangay markers, filters, clustering, attribution, unmatched list entries and mobile sheets remain. |
| Manage accounts | Farmer, Technician and Administrator choices; explicit confirmation and reason; server- and database-authorized changes; audited updates and session revocation. The last active Administrator cannot be deactivated/demoted; access changes are serialized with a transaction advisory lock. Technicians with open assignments must be reassigned first. Removed contact editing/list payload from this screen. |
| Report details | Removed separate Case Contacts section. Reporting Farmer identity/phone appears in report facts; Technician and assigning Administrator identity/phone appears in Assignment. All identities link to authorized shared profiles; missing contacts have a fallback. Farmers receive assignment identity without internal remarks. |
| Upload controls | Clear Add photos or videos action throughout; removed Choose existing files helper wording. File selection, multiple attachments, previews, progress, retries, original media limits and private evidence policies remain. |
| Staff Communication | Removed its separate case panel. There were no dedicated Staff Communication navigation entries or page routes in this source. Report-specific messages remain under Case actions and in the timeline, with attachments/notifications; existing outstanding work requests can still be answered. No historical messages or shared RPC infrastructure was deleted. |
| Notifications/language | Rounded read/unread notification cards; menus fit mobile screens. Language selector has a styled single-choice list, correct selected state and persisted preference; Profile's language control stays synchronized. New core Farmer strings have Filipino/Cebuano entries pending fluent-speaker review. |
| Profile | `/profile` is the owner's editable page; `/profiles/<user-id>` is a permission-checked shared page. Header, role, default avatar/picture, About, preferences and existing password/Facebook controls are retained. Shared views omit email, sign-in controls and private preferences. Old `/account` links redirect to `/profile`, retaining query strings for existing authentication callbacks. |
| Mobile navigation | Role-specific Dashboard/Report/My Reports or Queue/Map/Manage Users shortcuts moved from the top of More options into the header profile dropdown; duplicated primary shortcuts are hidden in More. Desktop navigation retains its layout and gains the Profile label. |
| Responsive consistency | Shared compact button grids, wrapping text, keyboard focus, smaller phone headings, comfortable touch targets, dialog scroll/focus return and reduced-motion support. |

## Security and data retention

- Reuses existing profile IDs, account preferences, reports and assignment relationships. No users/reports/migrations were reset, and the first five migrations retain their current definitions.
- Profile data is not a public directory. Active Administrators can view profiles through their authorized management role. Other users need ownership or an existing case relationship they can currently access. Reassignment removes a former Technician's access unless a different currently authorized case with the same person still permits it.
- Public signup remains Farmer-only. Profile edits ignore role fields. Administrator mutations are service-only RPCs checked against active database roles; direct authenticated requests cannot execute them or update profile roles.
- Avatar storage has restrictive policies denying direct anonymous/authenticated access, including interference from unrelated permissive policies. Server routes check the viewer before every download. The private profile-picture table is outside the Data API and has RLS with no ordinary-client grants.
- Public profile/assignment RPCs use invoker wrappers; privileged projections live in the private schema and check the current session and case access. Shared responses exclude email and storage paths.
- Replacing/removing a picture removes the database reference first/atomically, then attempts Storage cleanup. If Storage cleanup fails, a private unreferenced object may remain; it is inaccessible through profile URLs. No automatic deletion of unrelated files is performed. A response lost during save is checked before cleanup to avoid removing a committed picture.
- Separate report-specific messages remain internal to authorized staff; Farmer updates and replies retain existing visibility rules. There is no new email, SMS or push channel.

## Testing and remaining checks

See `PROFILE_UI_TEST_RESULTS.md` for tests actually performed and their limits. The exact new migration and all RLS/Storage policies are included in the project. No live CropWatch database mutation, live Facebook login, production email delivery, Render deploy or production Storage verification was performed here. Physical Android/iOS phones and assistive technology still need owner checks. Filipino/Cebuano wording remains proposed until reviewed by fluent Farmers/MAO personnel.
