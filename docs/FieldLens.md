# FieldLens

## Phase 65 · Ranked backup dates

CropWatch 2.1.75 and Android Build 90 help a farmer or the assigned technician find another follow-up date when the best match does not work. Backups use the viewer’s private schedule and the priority chosen in Phase 63.

### Find another day

1. Open **Home → After visits → Date requests** for an eligible planned follow-up. Choose **Compare my dates** as the farmer or **Compare follow-up dates** as the assigned technician.
2. In **Dates without visits**, save two or three eligible days. Choose **Compare dates** and a priority, then **Check all matching dates → Show backup dates**.
3. **Next backup** and **Previous backup** move through the remaining days. Each card compares the day and task count with the best match across the 31-day schedule. It also shows the distance from the official deadline. If no other unsaved day matches, return to the results and adjust your filters.
4. Choose **Shortlist** to add a backup to two saved dates. On a full list, **Add by replacing** shows which saved day would be removed and what would change. Cancel, or replace one date and use **Undo replacement** if needed.
5. A saved backup is only a comparison option. Choose **Use** to change the draft. Sending a request or suggestion still requires confirmation. Only an approved farmer request moves the official deadline.

For example, your deadline is June 15 and your closest match is June 13 with three tasks. The next available day before the deadline is June 10 with one task. The backup card shows three days earlier, two fewer tasks and five days before the deadline.

### Ranking and safeguards

- The finder excludes the best match, all saved dates, confirmed or proposed visits and dates excluded by the current request. Weekday, task and deadline filters apply across every page.
- Days before the deadline come first. **Earliest date** uses chronological order. **Fewest tasks** puts lighter days first within each group and breaks ties with the earlier day. **Closest to deadline** starts with the nearest earlier day, then shows later days in chronological order. Late backups are marked. **Before deadline only** excludes them.
- Changing priorities restarts at the first backup. Hiding the comparison, leaving the shortlist, editing it or refreshing the schedule closes backup browsing. Controls for a previous date cannot save a different day. The selection, task counts and backups stay local. Administrators retain read-only access. Existing rice-study protections are unchanged.
- Enable `CROPWATCH_FIELDLENS_BACKUP_DATES=1` with Phase 64 and its prerequisites. Eligible visit responses include `backupDates: true`. Build 89 ignores the extra flag. This release needs no new endpoint, migration or backfill.
- To roll back, set only the new flag to `0`, redeploy and reopen the visit. Check that Phase 64 still shows the best match and Phase 62 replacement and undo still work.
- Run `node --test test/fieldlens-visit-backup-dates.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-backup-dates` and `python pilots/qa/fieldlens-visit-backup-dates-check.py` with project dependencies and `CROPWATCH_CHROMIUM` set to Chrome or Chromium.

## Phase 64 · Check all matching dates

CropWatch 2.1.74 and Android Build 89 let farmers and assigned technicians check whether a date outside their private shortlist fits their chosen priority better. The check uses the same 31-day schedule as the finder, including results on other pages.

### Compare and save a match

1. In **Home → After visits → Date requests**, open an eligible planned follow-up. Choose **Compare my dates** as the farmer or **Compare follow-up dates** as the assigned technician.
2. Open **Dates without visits**, save two or three options and select **Compare dates**. Choose **Earliest date**, **Fewest tasks** or **Closest to deadline**.
3. Select **Check all matching dates**. The panel counts all eligible matches and compares the best day with the shortlist pick. If the best match is already saved, the panel confirms it. If filters hide every saved option but other days still match, the panel shows the wider result on its own.
4. With two dates saved, choose **Shortlist** to add the result. With three, choose **Add by replacing**, review the differences and choose the date to remove or cancel. **Undo replacement** restores the old list and any removed reference. **Hide schedule comparison** closes this comparison.
5. Saving a date leaves the draft and deadline alone. Choose **Set as reference** for further comparisons or **Use** to edit the draft. Sending a request or suggestion still requires confirmation. Only an approved farmer request moves the deadline.

For example, your deadline is June 15. The saved dates are June 16 and June 18. With **Closest to deadline**, the wider search finds June 13 with two tasks. The result shows how much earlier it is and how the workload differs. You can add it as the third date without sending anything.

### Rules and privacy

- All three priorities favor days before the deadline. If every matching date is late, the panel warns you. When task counts tie, the earlier day wins. Weekdays, task limits, exclusions, confirmed visits and proposed visits apply across all pages. If no dates match, return to the results to adjust filters.
- Each viewer sees only their own snapshot. An administrator’s view stays read-only. New recommendations are recalculated after schedule and filter changes. A button for an obsolete pick cannot add a different day. Switching priority closes any open replacement preview.
- No shortlist, priority or private workload is submitted. No additional network request, database migration, backfill or research data is needed. Existing rice-study protections stay in effect.
- Enable `CROPWATCH_FIELDLENS_SCHEDULE_PRIORITY=1` with Phase 63 and its prerequisites. Eligible visit responses include `schedulePriority: true`. Build 88 ignores the new field.
- For rollback, set only the new flag to `0`, redeploy and reopen the visit. Check that the wider comparison is hidden while shortlist priorities and replacement still work.
- Run `node --test test/fieldlens-visit-schedule-priority.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-schedule-priority` and `python pilots/qa/fieldlens-visit-schedule-priority-check.py` with project test dependencies and `CROPWATCH_CHROMIUM` set to Chrome or Chromium.

## Phase 63 · Shortlist priorities

CropWatch 2.1.73 and Android Build 88 help a farmer or the assigned technician choose a reference date from a private shortlist. The comparison uses the viewer’s current schedule and applies the same rules on both platforms.

### Compare your options

1. Open **Home → After visits → Date requests** for an eligible planned follow-up. Choose **Compare my dates** as the farmer or **Compare follow-up dates** as the assigned technician.
2. Under **Dates without visits**, shortlist two or three dates and open **Compare dates**. The priorities panel counts saved dates that still match your filters. If none match, use **Back to matches** to change the filters.
3. Choose **Earliest date** (the default), **Fewest tasks** or **Closest to deadline**. Days before the deadline take priority in every mode. If every match falls after it, a warning appears. Ties on workload go to the earlier day.
4. Review the day, task count and distance from the deadline. If you already chose a different reference, the panel also shows how the proposed day compares with it. Select **Set as reference** to use it for earlier or lighter searches. Return to the shortlist to see priorities again.
5. A reference only affects comparisons. **Use** changes the draft. Sending a request or suggestion still requires separate confirmation. Only an approved farmer request moves the official deadline.

For example, with a June 15 deadline, June 10 has three tasks, June 13 has one and June 16 has none. Earliest picks June 10. Fewest tasks and closest to deadline both pick June 13 because a day before the deadline is available. If only June 16 matches your filters, the panel warns that it is late.

### Integration and privacy

- The panel rechecks current eligibility, weekday and task limits, visit conflicts and request exclusions. Phase 62 replacement and undo recalculate the result. The chosen priority stays inside the open finder. A changed recommendation invalidates its previous reference button.
- Farmers and assigned technicians use separate schedule snapshots. Administrators retain the read-only view. No preference, workload or shortlist is sent with a request. Existing rice-study rules are unchanged.
- Enable `CROPWATCH_FIELDLENS_SHORTLIST_PRIORITY=1` with Phase 62 and its prerequisites. Eligible responses include `shortlistPriority: true`. Build 87 ignores the extra field. No database change, backfill or new endpoint is required.
- To roll back, set only the new flag to `0`, redeploy and reopen the visit. Check that the priorities panel is hidden and Phase 62 replacement, comparison and confirmation still work.
- Run `node --test test/fieldlens-visit-shortlist-priority.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-shortlist-priority` and `python pilots/qa/fieldlens-visit-shortlist-priority-check.py` with the project test dependencies and `CROPWATCH_CHROMIUM` set to Chrome or Chromium.

## Phase 62 · Replace a shortlisted date

CropWatch 2.1.72 and Android Build 87 let farmers and assigned technicians replace a saved option without first removing it. The three-date limit, draft date and official deadline stay in place.

### Replace and undo

1. Open **Home → After visits → Date requests** on an eligible planned follow-up. Farmers can open **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or the replacement comparison.
2. Choose **Dates without visits** and shortlist three eligible days. Look for **Add by replacing** on a different result. It works in the main results, **Closest matching dates** and the earlier and lighter searches from a reference date.
3. Review the proposed addition, its workload and timing against the official deadline. Each **Replace** button names the saved date you would remove. The differences show how much earlier or later the proposed addition is and how its task count differs. Saved dates outside the active filters are marked.
4. Choose the date to replace or tap **Cancel replacement**. Replacing the reference clears it and ends its active comparison. **Undo replacement** restores the prior three dates and the removed reference unless you chose another valid reference.
5. A new replacement supersedes the previous undo. Editing or clearing the shortlist, refreshing the schedule or closing the finder clears replacement history. Filter changes close the preview. **Undo filter changes** and **Undo replacement** are independent.
6. Tap **Use** to change the draft. Confirm a request or suggestion separately. Only an approved farmer request moves the official deadline.

**Example.** Your shortlist contains January 21, 22 and 23. You are considering January 20 instead of January 23. The preview shows that January 20 is three days earlier and compares the task counts. Replacing January 23 leaves the date in your picker alone.

### Privacy, verification and rollback

- Only visible eligible matches can be added. Confirmed and proposed visits, excluded requests and previously excluded responses remain out of results. The preview and undo stay in the open finder. No staff access, study eligibility, request payload or storage changes are needed.
- Set `CROPWATCH_FIELDLENS_SHORTLIST_SWAP=1` with Phase 61 and its prerequisites. Eligible visit responses include `shortlistSwap: true`. Build 86 ignores that field. No new endpoint, database migration or backfill is required.
- To roll back, set only the new flag to `0`, redeploy and reopen the visit. Check that a full shortlist again requires removing an option first, and that Phase 61 browsing and existing requests still work.
- Run `node --test test/fieldlens-visit-shortlist-swap.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-shortlist-swap` and `python pilots/qa/fieldlens-visit-shortlist-swap-check.py` with project test dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for browser checks.

## Phase 61 · Browse and shortlist nearby dates

CropWatch 2.1.71 and Android Build 86 extend Phase 60 so a farmer or assigned technician can compare more than the closest pair without changing a draft.

### Browse nearby dates

1. On **Home → After visits → Date requests**, open an eligible planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or the replacement comparison.
2. Pick a date. In **Dates without visits**, open **Closest matching dates**. If reviewing your shortlist, return to **Back to matches** first.
3. **Closest** shows the nearest available match on either side. **Earlier** and **Later** each show a count for the full filtered 31-day schedule. A direction appears only when there are matches. Use **More nearby dates** and **Previous nearby dates** to browse three at a time, nearest first. The main result page stays in place.
4. Use **Shortlist** or **Remove** to update the same three private slots as the main results. Saving an option leaves your selected date unchanged. Open **Compare dates** to review the shortlist, choose a reference or look for an earlier or lighter alternative.
5. Tap **Use** to change the draft and see that date in the main results. Check the deadline and workload, then confirm or cancel as usual. Only an approved farmer request moves the official deadline.

**Example.** You selected January 24. The first three earlier matches are January 23, 22 and 21. Open **More nearby dates** to shortlist January 20. Now switch to **Later** to compare January 25. Both dates can be shortlisted while January 24 remains selected.

### Filters, privacy and release

- Earlier and later are relative to the selected day. Deadline text still refers to the official deadline. Weekdays, task limits, deadline filters and existing visit and request exclusions apply on every page. Editing a filter returns to the closest pair. Refresh recalculates the list and removes newly ineligible saved dates.
- The shortlist stays in the open finder. Closing the finder clears it. Administrators receive no private workloads or browsing controls. The rice study, assignments, permissions and existing submissions are unchanged. No new endpoint, migration or backfill is needed.
- Enable `CROPWATCH_FIELDLENS_BROWSE_NEARBY=1` with Phase 60 and its prerequisites. Eligible responses include `browseNearby: true`. Build 85 ignores that field. To roll back, set only the new flag to `0`, redeploy, reopen the visit and verify the Phase 60 pair and main shortlist still work.
- Run `node --test test/fieldlens-visit-browse-nearby.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-browse-nearby` and `python pilots/qa/fieldlens-visit-browse-nearby-check.py` with the project test dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for browser checks.

## Phase 60 · Closest matching dates

CropWatch 2.1.70 and Android Build 85 let farmers and assigned technicians compare the nearest matching day before and after a selected follow-up date. This is optional and works even when the selected day has a visit or is hidden by filters.

### Compare nearby days

1. Open **Home → After visits → Date requests** on an eligible planned follow-up. Use **Compare my dates**, **Compare suggested date** or **Compare replacement dates** as a farmer. Assigned technicians can use **Compare follow-up dates** or the replacement comparison.
2. Choose a date in the picker and open **Dates without visits**. If reviewing a shortlist or its alternatives, use **Back to matches** first.
3. Open **Closest matching dates**. The search checks all 31 days on your own schedule. You may see one result on each side, one side only or no other match. Each result shows the difference in days and task count from your selection, the number of other tasks and the timing relative to the official deadline.
4. Tap **Use** on a match to update the draft and jump to its page. The shortlist, filters and any existing **Undo filter changes** step stay intact. Use the regular picker to change your mind. Review the confirmation before sending a request or suggestion. Only an approved request moves the deadline.
5. If no alternatives fit, check your weekday, maximum task and deadline filters. The Phase 59 lookup still helps you find your original selection. Neither tool can add a conflicting visit date to the matches.

**Example.** A farmer selects Tuesday, January 5. A visit is proposed for Tuesday, Monday is the pending request and Wednesday is the deadline. If the remaining days qualify, the comparison shows Sunday, January 3 and Thursday, January 7. The latter is two days after the selection and one day after the deadline.

### Privacy, verification and rollback

- The comparison uses the same private schedule as the open finder. It skips the selection itself, confirmed and proposed visits, the official deadline and any dates excluded by the current request or a prior response. It respects all current filters, independently of rank or page. Refresh the schedule to recalculate matches. Stale visits require a fresh comparison.
- The client keeps the comparison in the open form. Administrators receive no comparison controls or private workloads. There are no changes to rice-study eligibility, assignments, confirmation rules, storage or request payloads.
- Set `CROPWATCH_FIELDLENS_NEARBY_DATES=1` with Phase 59 and its prerequisites enabled. Eligible visit responses include `nearbyDates: true`. Build 84 ignores this field. No migration, backfill or additional endpoint is required.
- To roll back, set just this flag to `0`, redeploy and reopen the visit. Verify the Phase 59 lookup, Phase 58 filter suggestions and existing requests.
- Run `node --test test/fieldlens-visit-nearby-dates.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-nearby-dates` and `python pilots/qa/fieldlens-visit-nearby-dates-check.py` with the project test dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for the browser check.

## Phase 59 · Find my selected date

CropWatch 2.1.69 and Android Build 84 help farmers and assigned technicians return to a date they have already picked. The finder can show its page, preview the filters needed to include it, or explain why a visit or request rule excludes it.

### Locate a date

1. Open **Home → After visits → Date requests** on an eligible planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. Pick a date from the full picker or tap **Use** on a result. Open **Dates without visits**. While comparing a shortlist or searching for earlier or lighter dates, tap **Back to matches** to return to this view.
3. If the date matches on another page, tap **Find my selected date**. CropWatch jumps to its ranked page without changing filters or replacing an existing undo step. On the web, keyboard focus moves to the selected result. No shortcut appears when the date is already visible.
4. If filters hide the date, check the selected day, timing against the official deadline, proposed changes and destination page. Tap **Adjust filters and show date** to apply only what is needed. This can add a weekday, raise the maximum to the date’s task count or include dates after the deadline. Any matching dates and their order are recalculated across the full 31 days.
5. **Undo filter changes** restores your prior filters and page where available. Your selected date and shortlist remain in place. A manual filter edit or closing the finder clears undo. A later adjustment replaces the previous undo step.
6. If the date has a confirmed or proposed visit or belongs to an excluded request or response, the finder explains why it stays out of results. Review the full date picker before continuing. A search never changes the official deadline or sends a request. Only an approved farmer request moves the deadline.

**Example.** You picked Sunday, January 24 with three other tasks. Your filters show only Fridays before a January 6 deadline with no other tasks. The preview lists all three changes and says the selected date is 18 days after the deadline. You can inspect the result, undo the changes or keep browsing.

### Privacy and release checks

- Only the viewer’s private schedule is used. **Refresh schedule** rebuilds the lookup from current counts, visit conflicts and the latest ranking. Refresh a stale visit before continuing. No filter state or private workload is added to the request. Administrator access and existing rice-study protections are unchanged.
- Enable `CROPWATCH_FIELDLENS_LOCATE_DATE=1` with Phase 58 and its prerequisites active. Eligible visit responses include `locateDate: true`. Build 83 ignores the new field. No endpoint, database migration or backfill is needed.
- For rollback, set only this flag to `0`, redeploy and reopen the visit. Check the Phase 58 suggestions, existing filters, manual choices and saved requests.
- Run `node --test test/fieldlens-visit-locate-date.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-locate-date` and `python pilots/qa/fieldlens-visit-locate-date-check.py` with the project test dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for the browser check.

## Phase 58 · Filter suggestions

CropWatch 2.1.68 and Android Build 83 help farmers and assigned technicians find a date when their filters leave no matches. Up to three suggestions show what would change, how many dates would match, and the first result with its timing against the official deadline.

### Try a suggestion

1. Open **Home → After visits → Date requests** on an eligible planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. Open **Dates without visits**. Try **Before deadline only**, a low **Maximum other tasks** and a weekday with zero matches. If another eligible date exists, **Filter suggestions** offers ways to include it.
3. Check the preview. CropWatch can add a weekday, raise the limit just enough, include dates after the deadline, or combine necessary changes. It prioritizes keeping an active deadline filter, then fewer changes, smaller workload increases and earlier dates. It skips changes that would relax a working suggestion further.
4. Tap a suggestion to see the results from page one. It changes only the listed filters. It never fills or clears the selected date. **Undo filter changes** restores the previous filters while keeping your current date and shortlist. Changing a filter manually or closing the finder clears undo. A new suggestion replaces the last undo step.
5. **Find earlier dates** and **Find lighter dates** also show suggestions when filters hide every qualifying option. The reference date, comparison rules and shortlist exclusions still apply. If no date can meet those rules, try another reference.
6. Tap **Use** or open the full date picker to choose a date. Check its timing and confirm a request or suggestion separately. Only a technician approving a farmer request moves the deadline.

**Example.** You prefer Sundays with no other tasks before January 6. January 3 has two tasks, Friday January 1 has none and January 17 is the first free Sunday after the deadline. CropWatch can offer **Add Friday**, **Raise task limit to 2** or **Include dates after the deadline**. The last option shows that January 17 is 11 days late.

### Privacy and release checks

- Suggestions use only the viewer’s existing 31-day schedule. Confirmed or proposed visits, the official deadline and request exclusions remain ineligible. Workload counts reflect recorded tasks. They do not estimate hours. Suggestions do not imply that another person is available.
- **Refresh schedule** recomputes the previews. A stale comparison requires a fresh visit. The filters and undo history stay in the open finder. They are never included in a saved request. Administrator access remains read-only. Existing rice-study exclusions and approval rules remain in force.
- Enable `CROPWATCH_FIELDLENS_FILTER_SUGGESTIONS=1` with Phase 57 and its prerequisites active. Eligible visit responses include `filterSuggestions: true`. Build 82 ignores this field. No new endpoint, Supabase migration or backfill is required.
- To roll back, set only this flag to `0`, redeploy and reopen the visit. Verify the Phase 57 workload filter, earlier and lighter date comparisons, manual date picker and saved requests.
- Run `node --test test/fieldlens-visit-filter-suggestions.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-filter-suggestions` and `python pilots/qa/fieldlens-visit-filter-suggestions-check.py` with the usual project dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for the browser check.

## Phase 57 · Maximum other tasks

CropWatch 2.1.67 and Android Build 82 let farmers and assigned technicians filter visit-free follow-up dates by their own workload. The number beside each limit shows how many dates would match. CropWatch counts recorded tasks. It cannot estimate hours of work or another person's availability.

### Choose a workload limit

1. Open **Home → After visits → Date requests** and an eligible planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. Open **Dates without visits**. **Maximum other tasks** starts at **No limit**. Choose **0** for a day with no other recorded tasks, **1** for at most one, or a higher limit. Alongside 0, 1 and 2, CropWatch offers the higher counts found on your eligible dates. A limit includes days exactly at that number.
3. Pick weekdays or turn on **Before deadline only**. The counts beside the limits reflect both filters. Weekday counts reflect the deadline and workload limit. All counts cover the full 31-day comparison. Results still exclude confirmed and proposed visits, the deadline and dates ineligible for this request.
4. Check the three dates on each page. Changing the limit returns to the first page. Dates before the deadline come first, then fewer tasks and earlier dates within each group. If the limit rules out every remaining date, raise it or choose **No limit**.
5. Shortlist up to three dates. **Compare dates** keeps saved dates visible and marks those outside the current filters. **Find earlier dates** and **Find lighter dates** respect your limit, even when you choose a busier reference. Use **Back to matches** to change the limit.
6. Check the timing against the official deadline before confirming. Filters never fill or clear the picker. You can still choose a date manually, including one outside the limit. Only an approved request moves the deadline.

**Example.** Five Sundays have 0, 1, 0, 3 and 0 other tasks. Selecting **0** leaves three Sundays. A shortlisted Sunday with three tasks stays available as a reference, while the one-task Sunday is excluded from both searches.

### Privacy, refresh and release

- **Refresh schedule** updates counts and keeps the chosen limit. Closing the finder clears the filters and shortlist. A stale schedule requires a fresh visit. Recheck your existing selection if its workload changes.
- Only the viewer's existing private schedule is used. The limit stays in the open form and is never sent with a request. Administrators retain their read-only view. Existing permissions, protected rice-study exclusions and revision checks apply.
- Set `CROPWATCH_FIELDLENS_DATE_TASK_LIMIT=1` with Phase 56 and its prerequisites active. Eligible visit responses include `dateTaskLimit: true`. Build 81 ignores it. No new API, Supabase migration or backfill is required.
- For rollback, set only this flag to `0`, redeploy and reopen the visit. Verify that the Phase 56 searches, date picker and saved requests still work.
- Run `node --test test/fieldlens-visit-task-limit.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-task-limit` and `python pilots/qa/fieldlens-visit-task-limit-check.py` with the project test dependencies. Set `CROPWATCH_CHROMIUM` to Chrome or Chromium for browser checks.

## Phase 56 · Find lighter dates

CropWatch 2.1.66 and Android Build 81 let farmers and assigned technicians find days with fewer personal tasks than a shortlisted reference. A lighter day can be earlier or later. CropWatch counts recorded tasks and cannot estimate how long they will take or whether another person is available.

### Compare workloads

1. Open **Home → After visits → Date requests** and an eligible planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. In **Dates without visits**, set any weekday and **Before deadline only** filters. Shortlist two or three dates, tap **Compare dates** and choose a reference with some tasks.
3. Tap **Find lighter dates**. CropWatch searches the entire private 31-day schedule, skipping the shortlist, confirmed or proposed visits, the deadline and dates excluded by the request. Only days with strictly fewer tasks qualify. Dates before the deadline come first. Within each group, days with the fewest tasks come first, with earlier dates breaking ties. Browse three results at a time.
4. Each highlighted comparison uses your reference. **Use** shows timing against the official deadline. For example, January 31 with one task is seven days later and two tasks lighter than January 24 with three tasks. It is still 25 days after a January 6 deadline. Turn on **Before deadline only** to exclude it.
5. Change the reference or switch directly to **Find earlier dates** for earlier options with the same or fewer tasks. A zero-task reference has no lighter dates. **Back to shortlist** returns to comparison. **Back to matches** restores your original page and filters.
6. **Shortlist** adds a result for comparison. When three dates are saved, remove one to make room or use a result directly. Only **Use** or the date picker changes the selection. Check the impact and confirm a request or suggestion separately. Only a technician approving a farmer request moves the deadline.

### Privacy and release checks

- **Refresh schedule** recalculates counts and removes newly booked dates from the search. Check any existing selection before submitting. Losing the reference or retaining fewer than two valid dates ends the search. Refresh a stale visit before continuing.
- Each person sees only their own schedule. The search stays in the open form. Closing the finder clears it. Administrators keep their read-only view. Existing rice-study exclusions, approvals, revisions, notifications and request bodies are unchanged.
- Enable `CROPWATCH_FIELDLENS_LIGHTER_DATES=1` with Phase 55 and its prerequisites. Eligible web and Android visit responses include `lighterDates: true`. Build 80 ignores this capability. No new endpoint, migration or backfill is required.
- To roll back, set only this flag to `0`, redeploy and reopen the visit. Verify that **Find earlier dates**, the picker and existing requests still work.
- Run `node --test test/fieldlens-visit-lighter.test.js`, `python pilots/qa/fieldlens-visit-lighter-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-lighter` with the usual test dependencies. On a test phone, update Build 80 in place, check drafts, switch references, compare a later result, refresh the schedule, cancel the prompt and verify both the request and deadline.

## Phase 55 · Find earlier dates

CropWatch 2.1.65 and Android Build 80 help farmers and assigned technicians find an earlier follow-up date with no more CropWatch tasks than their reference date. The search checks all 31 days in your personal comparison, including options on other pages.

### Try the search

1. From **Home → After visits → Date requests**, open a planned follow-up. As a farmer, use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. An assigned technician can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. Open **Dates without visits**. Shortlist two or three dates, tap **Compare dates** and choose one as your reference.
3. Tap **Find earlier dates**. The earliest matches appear first, three at a time. Each match must fall strictly before the reference, have no more personal tasks, satisfy your weekday and deadline filters, and have no confirmed or proposed visits. Dates already on the shortlist are skipped.
4. The highlighted line compares a result with the reference. The **Use** button shows its timing against the official deadline. These dates can differ. Check the impact before deciding.
5. Tap **Shortlist** to add a result and return to comparison. With three dates already saved, use a result directly or choose **Back to shortlist** to remove a date first. **Back to matches** restores the original filters and page. An empty search lets you switch references or adjust the filters.
6. Only **Use** or the full date picker fills the date field. Browsing leaves the current selection unchanged. Confirm a request or suggestion through the usual process. A technician still needs to approve a farmer request to move the deadline.

**Example.** Your deadline is January 6 and the reference is January 24. A January 10 option with the same number of tasks is 14 days earlier than the reference and still four days after the deadline. Turn on **Before deadline only** to exclude that date.

### Privacy, refresh and compatibility

- **Refresh schedule** recalculates matches from the current private comparison. A date with a new visit drops out. Losing the reference or having fewer than two valid shortlisted dates closes the search. A stale comparison requires a fresh visit. Check any date already selected in the picker before continuing.
- The search uses the same scope and exclusions as the Phase 51 finder. It never fetches the other person's schedule or stores searches. Administrators remain read-only, and existing protected rice-study exclusions apply.
- Set `CROPWATCH_FIELDLENS_EARLIER_DATES=1` with Phase 54 and its prerequisites active. Eligible web and mobile visit responses include `earlierDates: true`. Build 79 ignores this field. No Supabase migration, backfill or new endpoint is required.
- To roll back, set only `CROPWATCH_FIELDLENS_EARLIER_DATES=0`, redeploy and reopen the visit. Reference comparisons, shortlists, manual choices and saved requests remain available.

### Verify

Run `node --test test/fieldlens-visit-earlier.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-earlier` and `python pilots/qa/fieldlens-visit-earlier-check.py`. The browser check uses Playwright with `CROPWATCH_CHROMIUM` pointing to Chrome or Chromium. On a designated non-rice case, check all three roles, paging, changing the reference, a schedule refresh and cancellation.

## Phase 54 · Compare against a reference date

CropWatch 2.1.64 and Android Build 79 let a farmer or assigned technician compare two or three shortlisted follow-up dates. Choose a reference to see how much earlier or later the other dates are and how many more or fewer CropWatch tasks you have on each one.

### Try a comparison

1. From **Home → After visits → Date requests**, open a planned follow-up. Farmers can use **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. Assigned technicians can use **Compare follow-up dates** or **Compare replacement dates** on a pending request.
2. Open **Dates without visits**. Use **Shortlist** to keep two or three dates, then tap **Compare dates**. Existing filters and manual date selection still work.
3. Under **Compare against a date**, tap one date. The highlighted reference shows your task count. Each other option shows the time and task difference relative to that date. Tap another to switch, or tap the reference again to clear it.
4. To fill the date field, use the separate **Use** button on the option you want or choose a date manually. The original deadline, request preview and approval process stay in place. Check the deadline impact before confirming.

**Example.** If Tuesday has three other tasks and Thursday has one, choosing Tuesday as the reference shows Thursday as **2 days later · 2 fewer tasks**. The deadline comparison in **If approved** still uses the official deadline. The task count is personal and cannot establish the other person’s availability.

### Refresh and privacy

- **Back to matches** preserves a reference across filters and pages. A successful **Refresh schedule** recalculates differences. Removing the reference, losing its eligibility or dropping below two dates clears it. A stale schedule hides the comparison until you reopen the visit.
- The reference stays in the open form and disappears when you close the finder, clear the shortlist or leave the visit. It is never sent with the date request. No new data is collected, and administrators remain read-only without access to personal schedules. Existing protected rice-study exclusions apply.
- Enable `CROPWATCH_FIELDLENS_DATE_REFERENCE=1` with Phase 53 and its prerequisites active. Eligible visit responses on both API roots include `dateReference: true`. Build 78 ignores this field. No new endpoint, Supabase migration or backfill is required.
- For rollback, set only `CROPWATCH_FIELDLENS_DATE_REFERENCE=0`, redeploy and reopen the visit. The original shortlist and all existing saved requests remain available.

### Verify

Run `node --test test/fieldlens-visit-reference.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-reference` and `python pilots/qa/fieldlens-visit-reference-check.py`. The browser check uses Playwright with `CROPWATCH_CHROMIUM` pointing to a Chrome or Chromium executable. On a designated non-rice test case, check all three roles, a changed reference, an unchanged date field, a schedule refresh and cancellation.

## Phase 53 · Compare shortlisted dates

CropWatch 2.1.63 and Android Build 78 let farmers and assigned technicians compare up to three possible follow-up dates from the same visit, even when those dates appear on different pages. A shortlist stays private to the open form. Adding a date does not send a request, reserve a visit or change a deadline.

### Compare options

1. Open **Home → After visits → Date requests** and choose a planned follow-up. As the farmer, open **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. As the assigned technician reviewing a pending request, use **Compare follow-up dates** or **Compare replacement dates**.
2. Turn on **Dates without visits** and tap **Shortlist** under a match. Use **More dates**, **Preferred weekdays** or **Before deadline only** to find other options. At three dates, choose **Remove** before adding a different one.
3. Tap **Compare dates**. Each option shows its weekday, task counts and how far it falls before or after the current deadline. Earlier-than-deadline dates come first, followed by later dates. Within each group, dates with fewer tasks appear first, with ties ordered by date. A label identifies dates outside the current filters.
4. Choose **Back to matches** to keep browsing. **Remove** drops one date and **Clear shortlist** drops all of them. These controls leave the date field unchanged. Closing **Dates without visits** or reopening the visit clears the shortlist.
5. To fill the date field, tap **Use** on a date or select an eligible date manually. Review the impact before confirming. A farmer request still needs technician approval. A technician suggestion still needs a fresh request from the farmer. The administrator view stays read-only.

**Example.** Shortlist a Tuesday before the deadline, then show only Thursdays and shortlist a Thursday with fewer tasks. Compare both dates and check the timing before choosing. The count describes your own CropWatch tasks. Confirm the other person’s availability separately.

### Refresh, privacy and rollback

- **Refresh schedule** rechecks shortlisted dates against the current personal schedule. Dates with a new confirmed or proposed visit drop out of the shortlist. A notice explains the change. Review any date already in the picker before continuing. A stale comparison requires a fresh visit.
- The existing Phase 51 exclusions and rice-study protections still apply. Only the private 31-day comparison supplies matches. No shortlist is stored on the server, sent to another person, added to the submission payload or queued for offline replay.
- Set `CROPWATCH_FIELDLENS_DATE_SHORTLIST=1` with Phase 52 and its prerequisites enabled. Eligible web and mobile visit responses include `dateShortlist: true`. Older clients ignore the flag. No Supabase migration or backfill is needed.
- For rollback, set only `CROPWATCH_FIELDLENS_DATE_SHORTLIST=0`, redeploy and reopen the visit. Existing weekday filters, manual choices and saved requests remain available.

### Verify

Run `node --test test/fieldlens-visit-shortlist.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-shortlist` and `python pilots/qa/fieldlens-visit-shortlist-check.py`. The browser script uses Playwright and reads `CROPWATCH_CHROMIUM` for a custom Chrome or Chromium executable. Check a non-rice test visit with all three roles, including a filter change, a refreshed schedule, cancellation, a confirmed request or suggestion and flag rollback.

## Phase 52 · Preferred weekdays

CropWatch 2.1.62 and Android Build 77 let a farmer or assigned technician find follow-up dates that fit particular days of the week. For example, a farmer who can travel on Tuesdays and Sundays can see both days together, then narrow the list to dates before the deadline. A match only describes that person's CropWatch schedule. Check availability with the other person before making plans.

### Find a date

1. From **Home → After visits → Date requests**, open a planned follow-up. Farmers can also start from a visit or the suggested date review.
2. As the farmer, choose **Compare my dates**, **Compare suggested date** or **Compare replacement dates**. As the assigned technician with a pending request, choose **Compare follow-up dates** or **Compare replacement dates**.
3. Open **Dates without visits**. Under **Preferred weekdays**, tap one or more days. Each count shows how many dates match that day within the next 31 calendar days including today, in Philippine time. **Before deadline only** updates all seven counts. Other tasks can still fall on those dates.
4. Browse three matches at a time. Tap a weekday again to deselect it, or choose **Any day** to clear all weekday selections. Changing a filter starts at the first page and keeps any date already in the picker. Use the full date picker for another eligible day. Closing the filter clears the weekday choices.
5. Review the weekday, date and impact before confirming. If the schedule is stale, refresh the visit. A farmer request or technician suggestion still needs the existing review process. Only the assigned technician approving a farmer request moves the deadline through this workflow. Filtering never books a visit.

### Privacy and compatibility

- Only the person viewing their own validated Phase 51 comparison sees weekday counts. The filter runs in memory on the device. It sends no weekday choices, creates no records and adds no schedule requests. Existing exclusions for visits, previous choices, deadline dates and protected rice reports still apply.
- Pending requests in the date review list and the Phase 50 impact preview show weekday names in English, Filipino or Cebuano. Administrators retain read-only access without private filters, workloads or approval buttons.
- Enable `CROPWATCH_FIELDLENS_PREFERRED_WEEKDAYS=1` with Phase 51 and its prerequisites active. Both API roots advertise `preferredWeekdays: true` on eligible responses. Build 76 ignores this field. No Supabase migration or backfill is needed.
- To roll back, set only `CROPWATCH_FIELDLENS_PREFERRED_WEEKDAYS=0`, redeploy, then reopen the visit and refresh the date list. The previous date finder, full picker and saved requests continue to work.

### Verify

Run `node --test test/fieldlens-visit-weekdays.test.js`, `node pilots/qa/fieldlens-mobile-check.cjs --visit-weekdays` and `python pilots/qa/fieldlens-visit-weekdays-check.py`. For browser checks, install Playwright and point `CROPWATCH_CHROMIUM` at Chromium or Chrome. Use designated non-rice test reports for phone checks. Test a pending request, two weekdays, an empty filter, a manual choice, cancellation and a stale refresh. Confirm that each role sees only its own allowed information.

## Phase 51 · Find dates without visits

CropWatch 2.1.61 and Android Build 76 add two optional filters to the existing date comparisons. They help farmers and assigned technicians look for a follow-up day with no confirmed or proposed visits on their own CropWatch schedule. Other tasks can still fall on that day. Always check personal availability before sending.

### Try the filters

1. Open **Home → After visits → Date requests** and open a planned follow-up. A farmer can also start from a visit or **Suggested dates → Review suggestion**.
2. As a farmer, tap **Compare my dates**, **Compare suggested date** or **Compare replacement dates**, depending on the current request. As the assigned technician reviewing a pending request, use **Compare follow-up dates** or **Compare replacement dates**.
3. Turn on **Dates without visits**. Use **More dates** and **Previous dates** to browse three options at a time. Choose **Before deadline only** for days strictly earlier than the official deadline. Turn it off to include later days. Tap **Dates without visits** again for the original shortcuts.
4. Pick an option to fill the date field and review the Phase 50 impact preview. You can also select any eligible day manually. If your selected date falls outside the filter, it stays selected and a message explains why. Changing the filter, browsing and canceling a confirmation never send a request.
5. The farmer sends a preference for approval. A technician's alternative still requires a new farmer request. Only the assigned technician's approval changes the deadline through this request workflow.

**Example.** A farmer has a confirmed visit on Tuesday and a proposed visit on Wednesday. Both days disappear from these shortcuts. Thursday with one recovery update can still appear. The technician can see different matches because each comparison uses only the viewer’s own tasks. Administrators keep the read-only Phase 50 timing view without these private filters.

### Match rules and privacy

- The window covers today through 30 days ahead in Philippine time. Exclude the official deadline, a pending request, the current suggestion and its original request, and relevant declined dates. A pass through the remaining dates keeps only those with zero confirmed and zero proposed visits. Dates before the deadline come first, then fewer other tasks, then earlier dates.
- A deadline that is today or has already passed has no earlier eligible matches. Turn off **Before deadline only** to check later days. If no day qualifies in the full window, use the original comparison and manual picker.
- The feature works in English, Filipino and Cebuano. No location, external calendar or other participant’s schedule is consulted. Filtering uses the existing private snapshot locally. There is no new request to the server when switching filters or pages. No selection, preference or visit is saved automatically.
- Refresh the schedule after changes. Refresh feedback if a revision is stale or the Philippine date has changed. If comparison is unavailable, the filters stay hidden. A temporary lookup failure still permits manual selection. Existing authorization and rice-study protections apply.

### Release controls and verification

- Set `CROPWATCH_FIELDLENS_VISIT_FREE_DATES=1` with Phase 50 and its prerequisites enabled. No migration or backfill is required. The existing resolution and date-request responses on both API roots include `visitFreeDates` for eligible farmers and assigned technicians. The lists, schedule responses, request bodies and approval endpoints are unchanged.
- To roll back set only `CROPWATCH_FIELDLENS_VISIT_FREE_DATES=0`, deploy and refresh the visit. The Phase 50 preview, schedule comparisons and original shortcuts remain available. Build 75 ignores the extra property.
- Run `node --test test/fieldlens-visit-free-dates.test.js`, `python pilots/qa/fieldlens-visit-free-dates-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-free-dates`. On a designated non-rice test report check the two schedules, empty results, pagination, a manually chosen visit day, cancellation, an expired preference and read-only administrator access.

## Phase 50 · Date request impact preview

CropWatch 2.1.60 and Android Build 75 show what a follow-up date change would mean before anyone commits to it. Open **Home → After visits → Date requests**. Eligible pending requests show the number of days before or after the official deadline, alongside the existing waiting time and review priority. Open a report to see **If approved**. The preview works in English, Filipino and Cebuano.

| Role | What to check |
|---|---|
| Farmer | Open **Manage request** or choose a preferred date on a planned follow-up. Use **Compare my dates**, **Compare suggested date** or **Compare replacement dates** where offered. Try another day in the picker. Clear it to see the pending request again. |
| Assigned technician | Open **Review date request**. Use **Compare follow-up dates** to see your workload. Selecting an alternative previews what would happen **If requested and approved**. Clear the alternative to return to the pending decision. |
| Administrator | Open **View request** for the official date, proposed date and difference. This preview is read-only and contains no personal workload comparison. |

For example, a farmer requests January 2 instead of January 5. The preview shows **3 days before deadline**. If the farmer has no other tasks on January 5 and one on January 2, **Your other tasks · 0 → 1** shows that difference. A confirmed or proposed visit on the new day prompts a time check. This is a same-day reminder. CropWatch does not infer an actual time conflict or check external calendars.

- Workloads are optional. A farmer and a technician each see only their own comparison, excluding this follow-up. The earlier single-day administrative lookup is unchanged. Home displays timing only.
- Eligible days run from today through 30 days ahead in Philippine time. If the current deadline is outside that range, the preview shows only the new day's known count and identifies the missing comparison. An expired preference cannot be approved. Use Phase 48 to choose a replacement.
- Review the dates before confirming. **Go back** or cancel to keep editing. Sending or changing a request, withdrawing it, declining a suggestion or proposing an alternative leaves the deadline intact. **Accept requested date** changes the deadline and planner through the existing revision-checked workflow. Previewing sends no notification and reserves no visit.
- A temporary schedule error leaves calendar timing and the manual picker available. Refresh feedback after a stale response, another person's update or midnight. The existing role, assignment and rice-study exclusions apply.

### Release controls and verification

- Set `CROPWATCH_FIELDLENS_REQUEST_IMPACT=1` with Phase 49 and its prerequisites enabled. No migration, backfill or new endpoint is needed. Both API roots expose the optional `requestImpact` flag on the Phase 47 list and eligible visit responses. Existing authorized schedules load on demand. The client computes the preview locally and keeps all counts out of submissions.
- For rollback set only `CROPWATCH_FIELDLENS_REQUEST_IMPACT=0` and redeploy. Refresh the report. The Phase 49 suggestion comparison and original manual controls remain available. Build 74 ignores the new property.
- Run `node --test test/fieldlens-visit-request-impact.test.js`, `python pilots/qa/fieldlens-visit-request-impact-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-request-impact`. Verify a canceled draft, an accepted change, the read-only view, privacy, a stale schedule and an earlier client. Use dedicated test accounts and a non-rice case.

## Phase 49 · Suggested date comparison

CropWatch 2.1.59 and Android Build 74 help a farmer check a technician’s suggestion before replying. Open **Home → After visits → Suggested dates**. Each suggestion shows how many calendar days it falls before or after the official follow-up deadline. The **Available**, **Today** and **Passed** filters use Philippine dates. Refresh the report after midnight or another person’s update.

### Compare and respond as a farmer

1. Choose **Review suggestion** and open **Compare suggested date**. The comparison shows your other CropWatch tasks on the official deadline and on the suggested day. It counts confirmed and proposed visits, follow-ups and recovery updates. It excludes the current follow-up.
2. Check the difference. For example, if the deadline has three other tasks and the proposed day has one, the suggestion has two fewer tasks. **Outside the 31-day schedule** means the day falls outside today through 30 days ahead. CropWatch leaves the difference blank if either count is unavailable. Check your availability before responding.
3. Choose **Use suggested date**, one of the three **Other dates**, or another eligible day in the picker. The three shortcuts skip the official deadline, the original request and the technician’s suggestion. They favor days before the deadline, then fewer tasks, then earlier dates. A passed suggestion cannot be selected.
4. Review the technician’s suggestion, your selected date, the difference in days and the unchanged deadline in the confirmation. **Request a different date** sends a preference for technician approval. Cancel to keep the draft. Clear the selection to **Decline suggestion** instead.

**Assigned technicians** can review timing and a replacement request through the existing approval workflow. **Administrators** can inspect suggestion timing and the recorded decision. Neither role sees the farmer’s comparison. The lists, visit and comparison support English, Filipino and Cebuano. No automatic reply, reminder, visit booking or change to the weekly planner occurs.

### Release controls and verification

- Set `CROPWATCH_FIELDLENS_SUGGESTION_COMPARE=1` with Phase 48 and its prerequisites enabled. No database migration or backfill is required. The server adds `suggestionCompare` to the existing suggested dates response and forms with an active technician suggestion. The farmer loads the private Phase 41 schedule only on demand. Both API roots retain the existing authorization, revision and rice-study checks.
- If the schedule changed, refresh feedback before sending. A temporary comparison failure still allows the original date picker. To roll back, set only `CROPWATCH_FIELDLENS_SUGGESTION_COMPARE=0` and redeploy. Refresh the visit to verify that **Compare my dates** and the previous suggestion workflow remain available. No records need to change.
- Run `node --test test/fieldlens-visit-suggestion-compare.test.js`, `python pilots/qa/fieldlens-visit-suggestion-compare-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-suggestion-compare`. Verify visibility for each role, a passed date, an unavailable schedule, cancellation, a stale revision and a confirmed request.

## Phase 48 · Expired request recovery

In CropWatch 2.1.58 and Android Build 73, open **Home → After visits → Date requests → Date passed**. Open the report to see the official follow-up deadline beside the expired preference. The screens are available in English, Filipino and Cebuano.

**Waiting** counts days since the farmer sent the latest request. **Requested date passed** counts days since the date they wanted. For example, if you requested Friday on Tuesday and open the report on Saturday, you have waited four days and the date passed yesterday. CropWatch uses the Philippine calendar. Refresh an open report after midnight or after another person changes it.

### Recover a pending request

| Role | Options |
|---|---|
| Farmer | Select **Compare replacement dates**, choose a suggestion or pick another eligible day, then confirm **Change requested date**. Clear the selection to withdraw the request instead. |
| Assigned technician | Select **Compare replacement dates** to check your own workload. Choose a day and confirm **Keep deadline and suggest date**, or clear the choice and use **Keep current deadline**. An expired date cannot be approved. |
| Administrator | Use **View expired request** to inspect timing, the official deadline and any earlier decline. This view is read-only and does not show either person's schedule. |

Each comparison uses only your own CropWatch tasks for today and the next 30 days. Up to three options appear. Days before the deadline come first. Within each group, days with fewer tasks rank higher, then earlier dates. If the deadline is today or has passed, all remaining choices are marked **After deadline**. The shortcuts skip the official deadline and the last declined date. You can still choose a previously declined day manually if eligible. A technician who repeats it sees a warning.

Selecting a day only fills the form. Review the dates before confirming. A technician suggestion still requires a new farmer request and approval to move the deadline. No comparison reserves a visit or sends a notification. If a schedule is stale, refresh feedback before sending. If comparison is unavailable, the original picker remains available. The original access checks, revision checks, rice-study exclusions and planner rules still apply.

### Release controls and verification

- Set `CROPWATCH_FIELDLENS_EXPIRED_REQUESTS=1` with Phase 47 and its prerequisites enabled. No migration or backfill is needed. Both API roots reuse the private Phase 47 list and visit responses, the technician deadline guide and the farmer preferred dates. The server adds `expiredRequests` to the review list and to eligible expired pending forms. Build 72 ignores the added field.
- To roll back, set only `CROPWATCH_FIELDLENS_EXPIRED_REQUESTS=0` and redeploy. Refresh the report. Verify that **Date passed** and **Review today** still work and that the original date controls appear. No stored data needs to change.
- Run `node --test test/fieldlens-visit-expired-requests.test.js`, `python pilots/qa/fieldlens-visit-expired-requests-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-expired-requests`. Check that the two age labels can differ, the previous decline is preserved, cancel makes no change, and a confirmed replacement leaves the original deadline in place.

## Phase 47 · Review today

CropWatch 2.1.57 and Android Build 72 add **Home → After visits → Date requests → Review today**. This online filter helps farmers, assigned technicians and administrators find pending follow-up requests that still have time for a decision. The list and visit guidance are available in English, Filipino and Cebuano.

### Which requests need attention?

| Label | Meaning |
|---|---|
| **Last day to approve** | The farmer requested today. The technician can still approve it today, even if the official deadline has passed. |
| **Deadline overdue** | The official deadline has passed and the requested day is still ahead. |
| **Deadline today** | The official deadline is today and the farmer requested a later eligible date. |

The list puts requests for today first. Within each group it sorts by the earliest official deadline and then the longest wait. The total covers all pages. Expand the first three rows to see up to 15 per page. Opening a visit and returning restores the filter and page.

- **Sent today** means the farmer submitted the latest request today. Wait time counts calendar days since that submission in Philippine time. A change to the requested date restarts the count. Refresh an open visit after midnight or after someone acts.
- **Review today** is part of **Pending**. Counts can overlap with **After a decline**. The earlier declined date stays visible beside the latest request when relevant. **Date passed** still shows expired preferences. They cannot be approved. Decisions, withdrawals, superseded plans, reassigned cases and protected rice-study reports do not appear in this filter.
- The latest request must be within the existing approval window of today through 30 days ahead. A farmer who asked for a later date and whose deadline is still ahead can find the request under **Pending**.

### What each role can do

- **Farmers** can open **Manage request**, check the current deadline, change the requested day or withdraw the request. The deadline stays in effect while the technician reviews it.
- **Assigned technicians** can choose **Review date request**, check the dates against their workload and use the existing approval, keep or alternative controls. The technician shortcut still avoids the previous declined date. A manual repeat still shows the warning.
- **Administrators** can choose **View request** to inspect the timing and decision status. This view is read-only. It does not reveal personal workloads.

Viewing or filtering the list sends no messages and changes no deadlines. Only the existing confirmed actions can update a request. An approved change moves the follow-up deadline in the weekly planner. It does not book a field visit.

### Release controls and verification

- Apply `supabase/migrations/20261220143225_cropwatch_fieldlens_date_review.sql` after Phase 46. The two stable service-only functions read existing scoped records and sort before paging. No new table or backfill is required.
- Enable `CROPWATCH_FIELDLENS_DATE_REVIEW=1` with Phase 46 and its prerequisites enabled. Eligible roles receive `fieldlensDateReview` in `/work-summary`. Pending visit forms receive `dateReview` to show timing and guidance. Both `/api` and `/api/mobile` serve `GET /fieldlens/date-review?filter=urgent&page=1`. Other filters are `pending`, `replacements`, `expired` and `decisions`. Responses are private and uncached.
- To roll back, set only `CROPWATCH_FIELDLENS_DATE_REVIEW=0` and redeploy. Confirm that the new route returns 404 and Phase 46 still shows pending requests and earlier declines. Keep the functions and existing records. A stale client can fall back to the Phase 46 inbox when the new route is unavailable.
- Run `node --test test/fieldlens-visit-date-review.test.js`, `node --test --test-name-pattern="Phase 47" test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-date-review-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-date-review`. The `--visit-date-alternative` scenario also checks role guidance on the visit itself.

## Phase 46 · Requests after a decline

CropWatch 2.1.56 and Android Build 71 help farmers and staff recognize a new request after the farmer declined a suggested date. Open **Home → After visits → Date requests → After a decline**. The filter and visit details work online in English, Filipino and Cebuano.

### Find the latest request

1. A farmer who declines a suggestion can still compare dates in **Declined dates**. Once they send a new request, the pending request replaces the entry in **Declined dates**. It appears under both **Pending** and **After a decline**. These counts overlap. The official deadline stays in effect.
2. Compare **Previously declined**, **Requested** and **Official deadline**. An earlier decline is context for this plan. If the farmer now wants that day, the list says **Previously declined, now requested**. The new preference takes priority. **Date passed** continues to identify pending dates that can no longer be approved.
3. Open the visit to see the latest decline time and the current request. The list uses the earlier of the deadline and requested day, then the longest wait. It counts all eligible requests before showing 15 per page. Returning from the report restores the filter and page.

### Act on the request

- **Farmers** can use **Manage request** to change or withdraw their own request. Choosing a previously declined day remains possible when it is eligible.
- **Assigned technicians** can use **Review date request → Compare follow-up dates**. The alternative shortcut skips the last declined day, the pending preference and the official deadline. It ranks eligible days by fewest other tasks, then by proximity to the requested day, then by earlier date. Selecting the previously declined day manually shows a warning in the form and confirmation. Cancel to leave the request pending. An eligible date the farmer now requests can still be approved directly.
- **Administrators** can use **View request** for read-only review. Staff cannot see the farmer’s private task counts. Opening a report, comparing dates and selecting a draft send nothing.

Only the latest decline on the same active visit, feedback and plan can accompany a later pending request. The link disappears on withdrawal, a decision, changed plan, completion or reassignment. It can reappear if the farmer requests another day on that same plan. The list shows only current requests. Protected rice cases are excluded. The Phase 39 approval flow still controls deadline changes.

### Release controls and verification

- Apply `supabase/migrations/20261220141125_cropwatch_fieldlens_replacement_requests.sql` after Phase 45. It adds two stable service-only functions over existing records. No backfill, new table or write endpoint is required.
- Set `CROPWATCH_FIELDLENS_REPLACEMENT_REQUESTS=1` with Phase 45 and its dependencies on. Eligible roles receive `fieldlensReplacementRequests` in `/work-summary`. Under both `/api` and `/api/mobile`, the new read is `GET /fieldlens/replacement-requests?filter=replacements&page=1`. Other filters are `pending`, `expired` and `decisions`. The original `/fieldlens/date-inbox` stays available for earlier clients.
- The visit form uses `previousDecline` only when all request and plan revisions match. A missing optional lookup leaves the original form usable. The list returns private, uncached responses. Reconnect and refresh after offline changes.
- For rollback, set only `CROPWATCH_FIELDLENS_REPLACEMENT_REQUESTS=0` and redeploy. Confirm the new route returns 404 and the ordinary request inbox and Phase 45 replies remain available. Keep the migration and existing replies.
- Run `node --test test/fieldlens-visit-replacement-requests.test.js`, `node --test --test-name-pattern="Phase 46" test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-replacement-requests-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-replacement-requests`. The `--visit-date-alternative` scenario also covers the technician shortcut, warnings, cancellation and approval controls.

## Phase 45 · Declined date follow-up

CropWatch 2.1.55 and Android Build 70 add **Home → After visits → Declined dates**. The list brings together current Phase 44 replies so farmers and staff can find a follow-up without opening each decision. The official deadline remains in force. The list and comparison work online in English, Filipino and Cebuano.

### Find a declined date

- **All declines** shows current declined suggestions on active plans, ordered by the earliest official deadline. Ties put the most recent reply first. **Overdue** means the official deadline has passed. **Next 7 days** includes today through six days from today in Philippine time. The date the farmer declined does not determine urgency.
- Each row shows the declined date, the official deadline, the original request and the reply time. Counts cover all pages. Expand the first three rows to see up to 15 per page. Open the report or jump to the visit. Return to the list to continue from the same filter and page.
- Farmers see their own reports and crop names. Technicians see their current assignments. Administrators can review the replies on accessible plans without changing them. Staff rows omit the crop. The list contains no names, photos, notes, location details or private workload counts.

### Compare other options

1. As the farmer, choose **Review other dates** and then **Compare my dates** in the visit follow-up. **Other dates to consider** lists three eligible dates from today through the next 30 days. It skips the official deadline, your previous request and the date you declined.
2. The comparison uses only your own CropWatch workload. Dates with fewer tasks come first. Ties favor the date closest to the deadline, then the earlier date. If the original request or declined day still suits you, you can select it manually if eligible.
3. Select a date to fill the picker. Review and confirm **Request a different date** to send it to your technician. Comparing dates or opening the report sends nothing. The prior decline leaves this list when a new request replaces it. The original deadline stays until the technician approves a change.
4. Assigned technicians use **Review follow-up** to check the current plan before acting. Administrators use **View reply**. The existing **Date requests** and **Suggested dates** views remain available.

Only entries matching the current visit, feedback, plan and request revisions appear. An ordinary keep, unanswered suggestion, superseded reply, reassigned case, completed plan or protected rice-study case is excluded. Refresh after a change. If offline, reconnect before reviewing current records.

### Release controls and verification

- Apply `supabase/migrations/20261220134552_cropwatch_fieldlens_declined_dates.sql` after Phase 44. It adds two stable service-only lookup functions over existing records. No new tables or backfill are needed.
- Enable `CROPWATCH_FIELDLENS_DECLINED_DATES=1` with Phase 44 and its prerequisites active. Eligible Home roles see `fieldlensDeclinedDates` in `/work-summary`. Both `/api` and `/api/mobile` support `GET /fieldlens/declined-dates?filter=declined&page=1` with filters `declined`, `late` and `soon`. The endpoint uses session identity and returns uncached private responses. The existing visit form advertises `freshDates` only to a farmer with a current decline.
- To roll back, set only `CROPWATCH_FIELDLENS_DECLINED_DATES=0` and redeploy. Keep the functions and existing records. Verify that the new route returns 404, the previous comparison returns and Phase 44 replies remain under **Date requests → Decisions**.
- Run `node --test test/fieldlens-visit-declined-dates.test.js`, `node --test --test-name-pattern="Phase 45" test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-declined-dates-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-declined-dates`. The `--visit-suggestion-reply` scenario also checks the Android comparison after declining.

## Phase 44 · Farmer replies to suggested dates

CropWatch 2.1.54 and Android Build 69 let farmers decline a technician’s suggestion without changing the official follow-up deadline. The reply clears that suggestion from **Suggested dates** for everyone. The existing request and the technician’s decision remain available under **Date requests → Decisions**. This works in English, Filipino and Cebuano.

### Reply to a suggestion

1. As the farmer, open **Home → After visits → Suggested dates**. Open **Review suggestion** for a current date or **Choose another date** for a past one. You can also open the report’s visit follow-up directly.
2. Compare the official deadline, the date you requested and the technician’s suggestion. **Use suggested date** fills the picker for a new request. A date that has passed cannot be selected.
3. If the suggestion does not work for you, choose **Decline suggestion**. If you already selected a preferred date, clear it with **Choose a date** first. Review both dates in the confirmation. Cancel to leave everything as it was, or confirm to notify the assigned technician.
4. The visit shows **You declined the suggestion**, the date and the reply time. The original deadline still applies, even if overdue. You can still use **Compare my dates** and send a separate request. The weekly planner changes only when the deadline itself changes.

### Review the outcome

- Assigned technicians and administrators can open the existing report or **Home → After visits → Date requests → Decisions**. **Farmer declined the suggestion** identifies the date and reply time. Staff cannot decline on the farmer’s behalf.
- An ordinary decision to keep a deadline has no suggestion to decline. A new request, revised plan or feedback, reassignment or completion retires the old reply from the current view. An unanswered suggestion stays open. The app does not infer a reply from silence.
- A new request still needs technician approval through Phase 39. Declining neither schedules nor cancels a field visit. If a save is uncertain or the decision has changed, refresh feedback before acting again.

### Privacy, release and rollback

- Apply `supabase/migrations/20261220132425_cropwatch_fieldlens_suggestion_reply.sql` after Phase 43. It adds a private reply table and service-only functions. No backfill is needed. The existing session, assignment, active-plan, owner and rice-study protections apply. Clients have no direct table access.
- Set `CROPWATCH_FIELDLENS_SUGGESTION_REPLY=1` with the Phase 43 prerequisites enabled. The resolution and date request reads return `canDeclineSuggestion` only for an eligible farmer with an active suggestion. A matching `suggestionReply` contains the suggested date and the time of decline. If the optional read fails, earlier controls remain available.
- Under both `/api` and `/api/mobile`, use `PUT /incidents/:id/visit/resolution/suggestion-reply` with action `decline`, the offered date and the current visit, feedback, plan and request revisions. A successful reply advances the request revision, preserves the plan and original decision, records one audit event and queues one generic field visit notice. Exact retries do not repeat those effects. Stale writes return 409 for a still-accessible, changed decision.
- To roll back, set only `CROPWATCH_FIELDLENS_SUGGESTION_REPLY=0` and redeploy. Keep the migration and recorded replies. The reply route returns 404. Earlier apps can still review active suggestions and submit new requests. Declined dates stay out of the active inbox.

### Verification

Run `node --test test/fieldlens-visit-suggestion-reply.test.js`, `node --test --test-name-pattern="Phase 44" test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-suggestion-reply-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-suggestion-reply`. Use synthetic cases to check cancellation, repeat taps, stale requests, past suggestions, both staff views, unchanged deadlines and a subsequent request.

## Phase 43 · Suggested dates

CropWatch 2.1.53 and Android Build 68 bring the current Phase 42 suggestions together in **Home → After visits → Suggested dates**. You can also switch between **Date requests** and **Suggested dates**. A suggestion leaves the official deadline in place. It does not reserve a visit, change the weekly planner or send a notification.

### Find a date and act on it

- **Available** includes today and future suggestions, soonest first. **Today** shows the subset for the current Philippine date. **Passed** lists past suggestions with the most recent first. The counts cover all pages. Each row shows the suggestion, the official deadline and the original request. A passed suggestion and an overdue deadline are separate conditions.
- **Farmers** choose **Review suggestion → Use suggested date** to fill the date picker. Use **Compare my dates** to check your own schedule. You can choose a different date or leave the current deadline in place. Confirm **Request a different date** to send a new request for technician approval. For a past suggestion, **Choose another date** opens the visit where you can pick a new date.
- **Assigned technicians** use **Review follow-up** to open the current plan. When a farmer sends a new request, it leaves Suggested dates and appears in **Date requests → Pending**. Review the request there. Approval changes the deadline through the existing Phase 39 workflow.
- **Administrators** use **View decision** for read-only review. All roles can open the full report. Return to the list to continue from the previous filter and page.

The list is available online in English, Filipino and Cebuano. It starts with three rows and expands to 15 per page. Use **Refresh list** or, for technicians, **Refresh priorities** to check for changes. Reconnect if offline. The visit form always loads the current decision and checks its revision before updating it.

### Privacy and release controls

- The list includes only accessible, active follow-up plans that still match the visit, feedback, plan and kept request revisions. A keep without a suggestion is omitted. Reassignment, replacement, closure and completion retire stale entries. The existing rice, palay and humay study exclusions apply before counting or paging. Only farmers see the crop in this list. Staff see report references. The endpoint omits names, notes, photos, locations and private workload details.
- Apply `supabase/migrations/20261220102455_cropwatch_fieldlens_date_suggestions.sql` before activation. It adds a stable, service-only lookup and wrapper over existing records. No tables, writes, data backfill or new device permissions are required.
- Enable `CROPWATCH_FIELDLENS_DATE_SUGGESTIONS=1` with Phase 42 and its prerequisites active. Eligible roles discover `fieldlensDateSuggestions` in `/work-summary`. Both `/api` and `/api/mobile` serve `GET /fieldlens/date-suggestions?filter=available&page=1`. The filters are `available`, `today` and `passed`. No write route exists. Access comes from the signed-in session. Responses are private and uncached.
- To roll back, set only `CROPWATCH_FIELDLENS_DATE_SUGGESTIONS=0` and redeploy. Keep the migration and existing data. Refresh Home and verify that both routes return 404 and **Date requests → Decisions** still opens Phase 42 suggestions. Older apps can continue using that path.

### Verification

Run `node --test test/fieldlens-visit-date-suggestions.test.js` and `node --test --test-name-pattern="Phase 43" test/field-tools.test.js`. The browser check is `python pilots/qa/fieldlens-visit-date-suggestions-check.py`. The Android component check is `node pilots/qa/fieldlens-mobile-check.cjs --visit-date-suggestions`. Use synthetic cases for cross-role checks. Confirm the deadline changes only after approval, and that an ordinary keep, an outdated decision and a protected study case never appear.

## Phase 42 · Technician date alternatives

CropWatch 2.1.52 and Android Build 67 let the assigned technician keep a follow-up deadline and suggest another date in the same decision. The farmer chooses whether to make a new request. The official deadline stays in the weekly planner until the technician approves a change. English, Filipino and Cebuano are supported online.

### Reviewing a request

1. As the assigned technician, open **Home → After visits → Date requests → Pending → Review date request**. An expired preference is also available under **Date passed**.
2. Choose **Compare follow-up dates** to load your own Phase 38 workload. **Alternative date** shows the other task counts for eligible dates. The shortcut ranks the fewest other tasks first, then the date nearest the farmer’s request, then the earlier date. Review availability before deciding. You can select a date manually without opening the comparison.
3. Pick an alternative from today through 30 days ahead in Philippine time. The official deadline and the farmer’s requested date are excluded. Choose **Keep deadline and suggest date**, review both dates and confirm. Canceling leaves the request pending.
4. To accept the original preference, keep the deadline without a suggestion, report completion or change the plan separately, first clear the alternative using **Choose a date**. Clear any separate step or deadline draft before preparing an alternative.

### Responding to a suggestion

- **Farmers** open **Date requests → Decisions** and choose the kept decision. The visit shows the original request, retained deadline and technician’s suggestion. **Use suggested date** fills the preferred-date picker. **Compare my dates** checks the farmer’s own Phase 41 workload. The farmer can choose another day or leave the decision as it stands. Choosing a date does not send it.
- Confirm **Request a different date** to create a new pending request. The technician can accept, keep or suggest again. Only approval updates the official deadline through Phase 35. No additional field visit is booked.
- **Administrators** can inspect the three dates from the decision without changing them. Neither party sees the other person’s task counts.
- A past suggestion remains labeled on the current decision and cannot be selected. A new request, superseding plan or feedback, reassignment or completion retires the old suggestion from view. Refresh feedback after a conflict, a date change or an uncertain save.

### Privacy and rollout

Apply `20261220095502_cropwatch_fieldlens_date_alternative.sql` after Phase 41. Set `CROPWATCH_FIELDLENS_DATE_ALTERNATIVE=1` with the Phase 41 prerequisites and both the farmer and technician Home panels enabled. A pending request advertises `dateAlternative: true` to its assigned technician. Eligible kept decisions include `alternative` in the existing resolution and date request reads. Clients with the earlier interface can still make and decide ordinary requests.

The private, uncached `PUT /incidents/:id/visit/resolution/date-alternative` is available under `/api` and `/api/mobile`. It requires a technician session, contact details, the suggested date and the current visit, feedback, plan and request revisions. The database uses Phase 39’s checks for case access, participant status, current assignment and non-rice eligibility. Rice, palay, humay and blank crops stay excluded. The decision, generic notice, audit event and suggestion commit together. An exact retry creates no duplicate notification. An unavailable optional read can fall back to Phase 39. A failed suggestion is never retried as an ordinary keep.

For rollback, set only `CROPWATCH_FIELDLENS_DATE_ALTERNATIVE=0` and redeploy. Keep the private table, functions and existing decisions. Refresh feedback and verify the new PUT route returns 404 under both API paths. Check the Phase 39 controls, Phase 40 inbox, Phase 41 farmer comparison and weekly planner.

### Verification

Use designated accounts and a non-rice report with a planned follow-up. Check cancellation, a changed request while the technician has a draft, successful suggestion, farmer comparison, resubmission, staff approval and the read-only administrator view. Confirm that the planner moves only on approval.

Automated checks include `test/fieldlens-visit-date-alternative.test.js`, Phase 42 in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-date-alternative-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-date-alternative`.

## Phase 41 · Farmer date assistant

CropWatch 2.1.51 and Android Build 66 help farmers choose a preferred follow-up date using their own CropWatch schedule. The comparison is optional, online and available in English, Filipino and Cebuano.

### Choosing a date

1. Open a planned follow-up through **Home → After visits**. For a pending request, choose **Date requests → Pending → Manage request**. You can also open the visit from the report.
2. Under **Follow-up date request**, choose **Compare my dates**. The three suggestions rank eligible dates by the fewest other tasks. Ties favor the date closest to the official deadline, then the earlier calendar date.
3. Tap **Use** to fill in **Preferred date**, or choose another date from the list. The number in parentheses counts other tasks on that date. Check the breakdown for your selection. The official deadline and any pending preference also have breakdowns when they fall within the comparison period.
4. Review the date and confirm **Request a different date** or **Change requested date**. Choosing a suggestion, refreshing the comparison and canceling the confirmation all leave the request unchanged.

The picker covers today through 30 days ahead in Philippine time. It skips the official deadline and any outstanding requested date. A preference that has already passed can be replaced. To withdraw a pending request, clear the picker first. **Refresh schedule** updates counts while keeping an eligible selection. If the plan or request changed, refresh feedback before continuing. The manual picker remains available if the optional comparison cannot load.

### Reading the counts

| Included | Excluded |
|---|---|
| Your proposed and confirmed visits, other planned visit follow-ups and outstanding shared recovery updates when enabled | The follow-up being edited, other farmers’ work, technician-only field checks, closed cases, stale assignments, rice, palay, humay and blank crops |

A zero means no other qualifying tasks were found in CropWatch. Check travel, personal availability and any work outside the app before sending. The suggestion does not reserve time. A date request leaves the official deadline unchanged until the assigned technician accepts it.

**Technicians** review the request in the Phase 40 inbox, use the Phase 38 comparison of their own commitments and accept it or keep the current deadline through Phase 39. **Administrators** retain read-only oversight. Neither role receives the farmer’s comparison. The weekly planner uses only the official deadline.

### Privacy and release

Apply `20261220054641_cropwatch_fieldlens_preferred_dates.sql` after Phase 40. Set `CROPWATCH_FIELDLENS_PREFERRED_DATES=1` with the existing Phase 40 prerequisites and the farmer Home panel enabled. Eligible farmer resolution and date request responses advertise `preferredDates: true`. The comparison uses a separate, uncached `GET /incidents/:id/visit/resolution/preferred-dates` under `/api` and `/api/mobile`. The original Phase 38 single-day farmer check is unchanged.

The database checks the active farmer, session, case access and planned follow-up. The response contains dates, task counts and revision metadata. The clients check the Philippine date, deadline and visit, feedback, plan and request revisions before offering suggestions. No new tables, stored preferences, notifications or changes to research records are introduced. Phase 39 validates submissions again.

To roll back, set only `CROPWATCH_FIELDLENS_PREFERRED_DATES=0` and redeploy. Refresh feedback. Verify both comparison routes return 404, the new button disappears, and manual requests, **Check the due date**, the inbox and weekly planner still work. Keep the read-only functions.

### Verification

Use an assigned non-rice report with an active plan. Compare and cancel a choice, send a request, change it and withdraw it. Confirm the technician sees the pending preference in **Date requests** without seeing the farmer’s counts. Accept a new request and verify the weekly planner updates. Check stale responses and access after reassignment.

Automated coverage includes `test/fieldlens-visit-preferred-dates.test.js`, Phase 41 in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-preferred-dates-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-preferred-dates`.

## Phase 40 · Follow-up date request inbox

CropWatch 2.1.50 and Android Build 65 bring the current Phase 39 requests together on **Home → After visits → Date requests**. Open the inbox online in English, Filipino or Cebuano. It loads on demand and makes no changes to reports or deadlines.

### Which list to use

| Filter | What it shows |
|---|---|
| **Pending** | Requests awaiting a technician’s decision, including preferred dates that have passed. The earlier of the official deadline and the requested date determines the order, then the oldest request comes first. |
| **Date passed** | The subset of pending requests whose preferred date is earlier than today in the Philippines. A date requested for today is still current. |
| **Decisions** | The latest accepted or retained date on each active plan, newest decision first. An accepted date is shown once as the official deadline. When a deadline is kept, the requested alternative appears separately. |

The **Official deadline** drives the weekly planner and the Phase 38 workload comparison. The farmer’s requested date is a preference. **Past due** refers to the official deadline. **Date passed** refers to the preference. These conditions can occur independently. The three filter counts include all matching reports before pagination. The first two overlap.

- **Farmers** see their own reports and crop names. Select **Manage request** to review, change or withdraw the request, including replacing a date that has passed.
- **Assigned technicians** select **Review date request** to compare other tasks for the requested date. Accept a valid request or keep the current deadline on the visit form. An expired preference cannot be accepted.
- **Administrators** select **View request** to inspect the visit and its status. The administrator view is read-only.

Choose a decision to inspect its plan. **Open report** opens the full case. Use Back to return to the selected filter and page. Expand the first three results to see up to 15 per page. If the last item on a page disappears, the inbox returns to the last available page. Use **After visits** to return to all open follow-ups. Other visit planning tools remain available if this list fails to load.

### Scope and privacy

The inbox shows the current request on a still-planned follow-up. A replacement supersedes the previous entry. Withdrawal, a separate plan revision, completed work, changed feedback or reassignment removes the old entry on refresh. This list is not a history of past requests. Reopening a concern requires a new plan.

The service checks the signed-in session, role, current access, original assignment, visit revision, acknowledged feedback revision and plan revision. It uses the Phase 35 eligibility rules, excluding inactive participants, closed reports, rice, palay, humay and blank crops. No study assignments, participant names, feedback text, contact details, photos, or technician notes are included. The inbox adds no notifications or stored tasks. The Phase 39 form rechecks access and revisions before committing any action.

### Rollout and rollback

Apply `20261220052659_cropwatch_fieldlens_date_inbox.sql` after Phase 39. Set `CROPWATCH_FIELDLENS_DATE_INBOX=1` with Phase 39 and the corresponding Home panel enabled. The work summary advertises `fieldlensDateInbox` for eligible roles. The private, uncached `GET /fieldlens/date-inbox` endpoint is available under both `/api` and `/api/mobile`. It accepts `filter=pending`, `filter=expired` or `filter=decisions` and a positive `page`, defaulting to pending and page 1. Role and account come from the session.

To roll back, set only `CROPWATCH_FIELDLENS_DATE_INBOX=0` and redeploy. Retain the read-only functions and existing plans. Refresh Home. Verify both inbox routes return 404, the entry disappears and the original **After visits** list, weekly planner and Phase 39 request controls still work.

### Verification

Use designated test accounts with an active non-rice report and a planned follow-up. Submit a request on Android, open it from the technician inbox on the web and compare the requested date. Verify that withdrawal removes it. Keep a new request’s deadline and inspect **Decisions**. Accept a fresh request and check the updated deadline on both platforms. Confirm that reporting completion removes the decision from the inbox.

Automated coverage includes `test/fieldlens-visit-date-inbox.test.js`, Phase 40 in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-date-inbox-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-date-inbox`.

## Phase 39 · Follow-up date requests

CropWatch 2.1.49 and Android Build 64 let a farmer ask for a different deadline on a shared visit follow-up. The existing deadline remains in effect until the technician changes it. Asking for a date does not schedule another visit or change the completed visit. English, Filipino and Cebuano are supported online.

### Using a date request

Open a planned follow-up from **Home → After visits**, **Weekly planner** or **Visit schedule → Open follow-ups**. On the completed visit, look under **Visit feedback → Visit follow-up**. The technician must have acknowledged the concern and shared a plan.

| Role | Action |
|---|---|
| Farmer | Choose **Preferred date** and confirm **Request a different date**. Pick from today through 30 days ahead in Philippine time, excluding the current deadline and any pending date. Use **Change requested date** to replace a pending request or **Withdraw date request** to cancel just the request. Reset the picker to **Choose a date** before withdrawing or editing feedback. |
| Assigned technician | Check the requested date against the current deadline. **Compare follow-up dates** shows the other tasks on the requested date and the usual Phase 38 suggestion. Confirm **Accept requested date** to move the deadline and retain the step, or **Keep current deadline** to give the farmer a decision without changing the plan. |
| Administrator | Read the requested date and decision on the report. Check the official deadline in the weekly planner. The administrator cannot submit or decide a request. |

- Changing or withdrawing a request preserves the original plan. The weekly planner and workload count only the official deadline. Approval uses the same transaction as the existing plan update. The next step and farmer confirmation workflow stay intact.
- A request whose date has passed cannot be accepted. The farmer may replace or withdraw it. A technician can keep the current deadline or use **Share plan** to make a separate revision. Clear any draft plan edits before deciding on a request.
- A new plan revision, completion, changed feedback or reassignment retires the previous request from view. Use **Refresh feedback** after someone acts or the Philippine date changes. A stale decision requires a refresh. If a save is uncertain, check the current state before trying again.
- The other participant receives a generic field-visit alert on a committed change. No additional visit is booked. The comparison and administrator view are read-only.

### Privacy and compatibility

The private table stores a single current request per case, with visit, feedback, plan and request revisions. Row-level security is enabled. Direct client table access is denied. Only the service role among API roles can call the new functions. They verify the active account, session, permission, original assignment and matching completed visit. The Phase 35 view excludes closed cases, inactive participants, blank crops, rice, palay and humay. Requests do not read or modify research allocations.

No additional text, photos, location or contact details are collected. Withdrawing clears the preferred date. Alert content and audit details omit the date. Repeating a committed request does not send a duplicate notification. Older apps can continue to use manual planning. A manual revision supersedes any pending date request.

### Deployment and rollback

Apply `20261220050754_cropwatch_fieldlens_date_request.sql` after Phase 38. Enable `CROPWATCH_FIELDLENS_DATE_REQUEST=1` with Phase 38 and the corresponding role’s Home panel enabled. Eligible planned resolutions include `dateRequest`. The dedicated authenticated `GET` and `PUT` endpoints are `/incidents/:id/visit/resolution/date-request` under `/api` and `/api/mobile`. Writes require a contact number and all four current revisions. If the optional lookup is unavailable, the existing plan remains usable.

To roll back, set only `CROPWATCH_FIELDLENS_DATE_REQUEST=0` and redeploy. Keep the private table and functions. Verify that the dedicated routes return 404, date request controls disappear after refresh and Phase 38 comparisons and manual plan updates remain available. Existing deadlines and decisions are retained.

### Verification

Use designated test accounts and a non-rice report. Request a new date on Android, inspect it on the web, withdraw it, and test a stale decision. Request again and confirm that the week changes only on acceptance. Verify the retained-date response, read-only administrator view, normal completion and farmer confirmation.

Automated cases are in `test/fieldlens-visit-date-request.test.js`, the Phase 39 section of `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-date-request-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-date-request`.

## Phase 38 · Compare follow-up dates

CropWatch 2.1.48 and Android Build 63 let technicians compare their other scheduled work before sharing or changing a visit follow-up plan. The comparison runs on demand in English, Filipino or Cebuano. It uses the current Philippine date.

### From a completed visit

Open **Home → After visits** or select a planned follow-up in **Weekly planner**. Open the visit and look under **Visit feedback → Visit follow-up**. A technician must have acknowledged a farmer's request for help or report of a visit problem.

| Role | Action | What changes |
|---|---|---|
| Assigned technician | Choose **Compare follow-up dates** on a new, planned or reopened concern. Check the suggested date against your selected date. The due-date picker shows the number of other tasks for each of the 31 eligible dates. | **Use** followed by the date fills the draft only. Select a step, choose **Share plan** and confirm to send. A manual date works even if the comparison is unavailable. |
| Farmer | Choose **Check the due date** on a shared plan. | See your own other work that day across eligible reports. You can still change or withdraw feedback. |
| Administrator | Choose **Check the due date** on a shared plan. | See a read-only count of the assigned technician’s other work that day. |

Each confirmed or proposed visit, other planned follow-up, unfinished field check and pending recovery update counts once. Checks and recovery work follow their feature settings. Field checks are visible only to staff. The current follow-up is excluded even when rescheduling. Several tasks on one report may count separately here, while the weekly planner groups them on one card. A farmer or administrator sees only the shared day, including a past due date.

The suggestion is the earliest day with the fewest other tasks from today through six days ahead. It cannot account for travel, duration or personal availability. It never reserves time. Use **Refresh schedule** for a fresh count. If the date, visit, feedback or plan has changed, refresh feedback before continuing. The existing plan confirmation and revision checks still apply. Reporting a step completed removes it from the comparison. A reopened concern can receive a new plan.

### Privacy and release

The service checks the signed-in session, role, case access, current assignment and active participants. It excludes closed or superseded work and rice, palay, humay and blank crops before counting. No study allocations, case identifiers, contact details or text enter the comparison response. The comparison creates no records or notifications. It is online only and the response is private and uncached.

Apply `20261220044313_cropwatch_fieldlens_deadline_guide.sql` after Phase 37. Enable `CROPWATCH_FIELDLENS_DEADLINE_GUIDE=1` with the Phase 37 prerequisites and the corresponding role's Home panel. Eligible resolution responses advertise `deadlineGuide: true`. Authenticated clients request `GET /incidents/:id/visit/resolution/dates` under `/api` or `/api/mobile` without query parameters. Older clients can keep using their existing routes.

For rollback set only `CROPWATCH_FIELDLENS_DEADLINE_GUIDE=0` and redeploy. Verify the comparison route returns 404, the button disappears after refresh and manual planning, the weekly planner and **After visits** still work. Keep the additive database functions and all visit records.

### Verification

Use designated test accounts and a non-rice report. Compare two dates, cancel sharing and check that nothing was sent. Share a plan, verify the same due date on Android and the web, and compare the farmer and administrator views. Report completion and check that the farmer still controls resolution.

Automated scenarios are in `test/fieldlens-visit-deadline-guide.test.js`, the Phase 38 section of `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-deadline-guide-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-deadline-guide`.

## Phase 37 · Visit follow-up deadlines in the weekly planner

CropWatch 2.1.47 and Android Build 62 show the due dates of unfinished visit follow-ups next to existing weekly work. Open **Home → Weekly planner** on the web or Android. English, Filipino and Cebuano are supported.

| View | What it shows |
|---|---|
| **All tasks** | Scheduled visits, applicable field checks, recovery work and dated visit follow-ups. Different tasks for one report on the same day share a card. |
| **Visit follow-ups** | Only active plans shared by the technician after acknowledging a farmer’s concern. Day counts are recalculated for this filter. |
| **After visits** | The Phase 36 list, including requests awaiting acknowledgment or a plan, plans beyond the displayed week and work awaiting farmer confirmation. |

### Using deadlines

1. Choose **Past due**, **Today** or one of the next six days. Dates use Philippine time. Totals count distinct reports before pagination. A report can appear on more than one day. Past due combines earlier dates and puts the earliest deadline first.
2. Select a follow-up to open the completed visit. Farmers can check when to expect a next step. Technicians can review or revise their plan and report the step after doing the work. Administrators can monitor progress. A deadline is separate from a visit appointment and carries no appointment time or check-in.
3. After a technician reports completion, the deadline leaves the planner on refresh. The farmer can confirm resolution or request more help in **After visits**. A reopened concern needs a new plan before it has a deadline again. Changing or withdrawing feedback retires the old plan.
4. Expand the first three reports to see up to 15 per page. Returning from a report restores the selected filter, day and page. Switching filters keeps the day and starts on page one. Refresh after someone acts. The planner also checks on return to the foreground and at Philippine midnight.
5. If the extended service is unavailable, **All tasks** can show the original planner with a warning. A failed **Visit follow-ups** request offers retry or **All tasks**. An error never fills the filtered list with unrelated work.

### Privacy, rollout and rollback

Both views use the current session, role, case access and active assignment. Follow-ups must match the original completed visit and latest acknowledged feedback. Reassigned or closed cases, inactive participants, rice, palay, humay and blank crops are excluded before counting. Farmer views exclude staff-only field checks. The new query reads no study allocations. The planner adds no task records, notifications, GPS or photos and exposes no feedback text, step choice or contact details.

Apply `20261220042159_cropwatch_fieldlens_visit_deadlines.sql` after Phase 36. Set `CROPWATCH_FIELDLENS_VISIT_DEADLINES=1` with review, visits, feedback, resolution, post-visit tasks, the weekly planner and the role’s Home panel enabled. The work summary then advertises `fieldlensVisitDeadlines`. The authenticated `GET /fieldlens/visit-deadlines` route accepts `day=-1` through `6`, positive `page` and `filter=all` or `filter=deadlines` under both `/api` and `/api/mobile`. The original `/fieldlens/week` route and database functions remain available for older clients.

Use designated test accounts on an active non-rice report. Share a plan due today on the web, verify it in both Android planner views, move its date, report completion and confirm the handoff to **After visits**. Check that the administrator sees the same schedule without gaining write access. Automated coverage includes `test/fieldlens-visit-deadlines.test.js`, the Phase 37 scenario in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-deadlines-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-deadlines`.

To roll back, set only `CROPWATCH_FIELDLENS_VISIT_DEADLINES=0` and redeploy. Retain the database functions and visit records. Refresh Home and verify the new endpoints return 404 while **Weekly planner** and **After visits** still work.

## Phase 36 · Post-visit tasks on Home

In CropWatch 2.1.46 and Android Build 61, open **After visits** in your Home panel to see which completed visits still need attention. The list works online in English, Filipino and Cebuano. Select the task to open the visit or **Open report** to read the case. Opening either link leaves the record unchanged.

| Home panel | What to check |
|---|---|
| Farmer action center | **Your turn** shows steps the technician has reported completing. Open the visit and decide whether your concern is resolved. Choose **I still need help** if it needs more work. **With technician** shows progress on your other open concerns. |
| Today’s priorities | **Your turn** includes requests awaiting acknowledgment, plans to share, reopened concerns and steps to carry out. **With farmer** shows steps awaiting farmer confirmation. |
| Admin follow-up desk | **With technician** and **With farmer** show who acts next. The administrator can review progress and overdue counts. Only the original participants can change the follow-up. |

### Reading the list

- **All open** combines Phase 34 requests awaiting review with Phase 35 follow-ups. The counts cover all eligible reports before pagination. A report appears once. Confirmed visits without a concern, withdrawals and resolved concerns are omitted. Reopening a concern puts it back with the technician.
- Farmer confirmations come first on the farmer’s list. Staff see overdue plans first, then plans due today, reopened requests, pending reviews, requests needing plans, future plans and steps awaiting confirmation. Earlier deadlines come first within a group, then earlier updates. **Overdue plans** counts only unfinished steps with deadlines before today in the Philippines. The date under a report reference is the completed visit date.
- The first three cards are visible. **Show all on this page** expands up to 15 reports. Use **Next** or **Previous** to change pages. Returning from a report refreshes the saved filter and page. Use **Back to list** for the original Home list and **Weekly planner**. The original totals and planner dates are unchanged.
- Refresh after another person acts. The panel checks again on return to the foreground and at Philippine midnight. A failed read offers refresh and a way back to the usual list. Nothing is queued offline.

### Access, release and rollback

The read-only query uses existing feedback and resolution records. It checks the active session, role, report access, current original assignment, participants and visit revisions. Closed or reassigned reports, inactive participants, rice, palay, humay and blank crops stay out of cards and counts. The task response omits names, contact details, notes, feedback choices, selected steps, locations and photos. Only the farmer sees crop names in this list. No task table, automated messages or study changes are introduced.

Apply `20261220040248_cropwatch_fieldlens_visit_tasks.sql` after Phase 35. Enable `CROPWATCH_FIELDLENS_VISIT_TASKS=1` with review, visits, visit feedback, visit resolution and the appropriate Home panel enabled. The farmer panel also requires next steps. The weekly planner is optional. The work summary advertises `fieldlensVisitTasks` only to eligible roles. The authenticated route is `GET /fieldlens/visit-tasks?filter=all&page=1` under both `/api` and `/api/mobile`. Filters are `all`, `technician` and `farmer`. It loads only when opened.

Verify with designated test accounts on an active non-rice case. Send a request, acknowledge it, share a plan, report completion, confirm and reopen. Check Home after each action across both apps. Verify the administrator view and that a withdrawal removes the task. Automated checks include `test/fieldlens-visit-tasks.test.js`, the Phase 36 scenario in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-tasks-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-tasks`.

For rollback set only `CROPWATCH_FIELDLENS_VISIT_TASKS=0` and redeploy. Keep the functions and all visit records. Verify the task routes return 404, Home no longer offers **After visits** on refresh and normal lists, weekly planning and visit feedback still work.

## Phase 35 · Visit follow-up and farmer confirmation

CropWatch 2.1.45 and Android Build 60 help farmers and technicians follow a concern after acknowledgment. A technician shares the next step and a deadline. After the technician reports doing the work, the farmer decides whether the concern is resolved. Administrators can monitor progress. The workflow works online in English, Filipino and Cebuano.

### From feedback to resolution

1. As the farmer, open a **completed** visit on an active non-rice report. Send a follow-up request, an incorrect date or a missed visit through **Visit feedback**. Simple confirmations require no follow-up.
2. As the assigned technician, open **Visit schedule → Awaiting review**. Review the feedback and acknowledge it. An acknowledged request moves to **Open follow-ups**. Previously acknowledged concerns on eligible cases also appear there.
3. In **Visit follow-up**, choose **Contact the farmer**, **Review visit records** or **Consult the office**. Choose a due date from today through 30 days ahead, in Philippine time. Tap **Share plan** and confirm. A plan describes intended work. It does not contact anyone on your behalf or schedule another visit.
4. To revise a plan before reporting completion, select a step and a date and confirm the change. To discard a selection, tap the selected step again and reset the date to **Choose a date**, or refresh feedback.
5. After carrying out the step, select **Report step completed** and confirm. The request stays open under **Awaiting farmer confirmation**. If the button is disabled, clear any unsubmitted plan changes first.
6. As the farmer, review the reported step and choose **My concern is resolved** or **I still need help**. Confirm the choice. You can reopen a resolved concern from the same report while eligible. The technician then shares a new plan. If you have selected a different feedback response, deselect it or refresh feedback before confirming.
7. Use **Refresh feedback** for current details or **Refresh visits** for an updated schedule. If a save is uncertain or another person changed the request, refresh and review it before trying again.

**Open follow-ups** shows the total and the number of overdue plans within the signed-in account’s scope. Past-due plans appear first, then requests needing a plan, plans by deadline and steps awaiting farmer confirmation. The filters count all authorized rows before paging in groups of 15. A resolved concern leaves this filter. The normal schedule and report retain the result. Administrators can read these updates without changing them.

### Data boundaries

- New or withdrawn feedback retires the old plan. A new acknowledgment starts a fresh follow-up. The database validates the account, session, current assignment, completed visit, feedback revision and plan revision. A retry of the same committed action does not duplicate the alert.
- Reassignment, inactive participants and closure remove access. Rice, palay, humay and blank crops remain excluded from details and counts. No study records, visit dates, completion decisions, findings, evidence or recovery plans are modified.
- The private table stores the current step, deadline, stage, update time and revisions. The other participant receives a generic visit notification. This feature collects no free text, GPS or photos. Audit events and alerts omit the selected step, deadline and feedback.
- Existing clients can keep using the Phase 34 feedback workflow. A follow-up lookup failure leaves the base feedback controls and schedule available. An open schedule or detail screen is a snapshot. Refresh it after another user acts or the Philippine date changes.

### Rollout, verification and rollback

Apply `20261220034215_cropwatch_fieldlens_visit_resolution.sql` after Phase 34. Set `CROPWATCH_FIELDLENS_VISIT_RESOLUTION=1` with review, visits and visit feedback enabled. The authenticated `GET` and `PUT` routes use `/incidents/:id/visit/resolution` under `/api` and `/api/mobile`. Writes require a contact number and all three current revisions. The schedule accepts `filter=resolution`. The flag leaves prior phases independently configurable.

Use designated test accounts and a non-rice test case. Share a plan on the web, verify it on Android, report the work, confirm as the farmer and reopen it. Check the read-only administrator view and verify that changing feedback invalidates the plan. Automated coverage includes `test/fieldlens-visit-resolution.test.js`, the Phase 35 scenario in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-resolution-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-resolution`.

To roll back, set only `CROPWATCH_FIELDLENS_VISIT_RESOLUTION=0` and redeploy. Retain the database objects and plans. Verify that the resolution endpoints return 404, the open filter disappears on refresh and Phase 34 feedback still works.

## Phase 34 · Post-visit feedback

CropWatch 2.1.44 and Android Build 59 add **Visit feedback** to completed field visits. A farmer can confirm the visit, ask for help or flag a mistake. The assigned technician can acknowledge requests. Administrators have a read-only view. Feedback works online in English, Filipino and Cebuano.

### Send or review feedback

1. Open a report with a completed visit, or go to **FieldLens · Visit schedule → Visit completed** and choose the report. The **Visit feedback** panel appears under **FieldLens · Field visit** when the case and original assignment are still active.
2. As the farmer, select **Visit took place**, **I need a follow-up**, **Date is incorrect** or **Visit did not happen**. Tap the selection again to deselect it. Choose **Send feedback** and confirm. You can send a different response later or use **Withdraw feedback** and confirm. Changing feedback replaces the previous response and resets its acknowledgment.
3. Use **Awaiting review** on the visit schedule to see unresolved requests for acknowledgment, oldest first. The count covers all accessible pages. Confirmations, withdrawals and acknowledged responses stay out of that count. Tap the filter again to return to all visits.
4. As the technician, open a request and select **Acknowledge request** after reviewing it. Confirm to send a receipt to the farmer. Administrators and farmers can see the acknowledgment time. Use **Refresh feedback** or **Refresh visits** after a change.
5. An acknowledgment means the technician received the request. Any follow-up work, date correction or investigation still needs separate action. The farmer’s feedback never edits the visit, field log, report outcome, evidence or recovery plan.

### Privacy and integration

- The visit must be completed with the same technician and assignment date. A closed report, reassignment or inactive participant removes feedback access. Rice, palay, humay and blank crops are excluded from the panel, feedback summaries and pending totals. The original visit history remains available under its existing rules.
- No GPS, photos or free text are collected. The current response and its revision are kept in a private table. Withdrawal replaces the response with a withdrawal marker. Generic notices go to the other participant. Notification text and audit events omit the selected response.
- Explicit confirmation is required on both clients. A different revision invalidates the old action. A retry of the last successful request will not send a duplicate alert. If saving is uncertain, refresh and review the response before trying again.
- Date-only visits work without a time agreement or check-in. The Phase 33 panel remains available for confirmed visits today. Completion switches the report to feedback. Staff still record Phase 9 findings separately.

### Enable and verify

Apply `20261220031944_cropwatch_fieldlens_visit_feedback.sql` after Phase 33. Enable `CROPWATCH_FIELDLENS_VISIT_FEEDBACK=1` with review and visits enabled. Both `/api` and `/api/mobile` support authenticated `GET` and `PUT` at `/incidents/:id/visit/feedback`. Writes require a contact number and the current visit and feedback revisions. The existing schedule accepts `filter=feedback` with 15 rows per page. Optional feedback lookup failures leave the base schedule available.

On a designated non-rice test report, request follow-up from Android. Check the pending list on the web, acknowledge as technician and refresh on Android. Check that the administrator sees the receipt without controls. Change the feedback to a date concern, confirm the new pending request and withdraw it. Verify the completed visit remains unchanged. Automated checks are in `test/fieldlens-visit-feedback.test.js`, the Phase 34 case in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-feedback-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-feedback`.

To roll back, set only `CROPWATCH_FIELDLENS_VISIT_FEEDBACK=0` and redeploy. Retain the table, view, functions and existing data. Verify that both feedback routes return 404 and the normal visit schedule still works.

## Phase 33 · Visit-day check-ins

CropWatch 2.1.43 and Android Build 58 add **Visit check-in** to an active, confirmed visit **on its scheduled day in Philippine time**. The feature works online in English, Filipino and Cebuano. A Phase 32 time agreement is optional.

### Share a visit update

1. Open **Home → Weekly planner → Today**, **Visit schedule** or the report. Look for **FieldLens · Field visit**. If the report was open overnight, choose **Refresh visit**.
2. Choose your status. Farmers can choose **Ready**. The assigned technician can choose **On the way** or **Arrived**. Both can choose **Running late** or **Can’t meet today**.
3. Select **Share update**. Selecting a status alone sends nothing. Tap it again to deselect it. A saved update appears beside your role with a Philippine time stamp. The other participant receives a general visit notification.
4. Choose **Refresh check-in** to check the other person’s status. Both participants and authorized administrators can read the updates. Administrators have no editing controls. The visit schedule and today’s planner show the latest shared statuses when refreshed.
5. To withdraw your status, use **Clear my update** and confirm. The other participant’s update stays visible. If a save is uncertain or the report changed, refresh before trying again.

Updates are self-reported. CropWatch records no GPS coordinates for a check-in and makes no attendance determination. A delay or inability to meet leaves the appointment intact. Use the existing date and time controls to change plans. **Mark visit completed** remains a separate technician action. Completion, cancellation, a new date or a new assignment retires the old check-ins. Opening the visit again after midnight shows the current day’s eligibility.

### Privacy, integration and rollback

- The same study exclusion as the date assistant and time agreement applies to rice, palay, humay and blank crops. Server and database checks cover the visit, schedule and planner. No study scores, evidence, research exports or report outcomes change.
- The private table keeps the latest update for each side of a visit, including a revision for a withdrawn update. Earlier confirmations cannot be reused. Notifications and audit records omit the selected status. No free text, names, travel routes or location fields are accepted.
- Apply `20261220025734_cropwatch_fieldlens_visit_checkins.sql` after Phase 32. Enable `CROPWATCH_FIELDLENS_VISIT_CHECKIN=1` with review and visits enabled. Time agreements, the date assistant and planner keep their own flags. Earlier apps can continue using the date workflow.
- Both `/api` and `/api/mobile` serve authenticated `GET` and `PUT` at `/incidents/:id/visit/checkin`. Writes require a contact number, the visit revision and the sender’s update revision. Simultaneous updates from different participants are independent. Retrying an identical update after losing its receipt sends no extra notice. Summary queries cover at most 15 visible reports. If the optional query fails, the base visit list remains available.
- To roll back, set only `CROPWATCH_FIELDLENS_VISIT_CHECKIN=0` and redeploy. Retain the migration and data. Verify that both check-in routes return 404 and that visits, time coordination and the planner still work.

### Verify a test visit

Use a designated non-rice test report with a confirmed date today. Share **Ready** on Android and **On the way** on the web. Verify both updates on the report and after refreshing the planner. Confirm the administrator can only read them. Clear one status and verify the other remains. Confirm that a separate future visit and a rice report have no check-in controls. Automated coverage includes `test/fieldlens-visit-checkin.test.js`, the Phase 33 database scenario in `test/field-tools.test.js`, `pilots/qa/fieldlens-visit-checkin-check.py` and `pilots/qa/fieldlens-mobile-check.cjs --visit-checkin`.

## Phase 32 · Visit time coordination

CropWatch 2.1.42 and Android Build 57 add an optional **Visit time** section to confirmed field visits. The web and Android versions support English, Filipino and Cebuano. A time agreement requires an internet connection. Existing date-only visits and older clients keep working.

### Agree on a time

1. Open a visit from **Home → Weekly planner**, **Visit schedule** or a report. Use **Compare visit dates** to review other dates if needed. The date must be confirmed before time controls appear.
2. Either the farmer or the assigned technician can select a window and choose **Propose time**. The four windows are **8–10 AM**, **10 AM–noon**, **1–3 PM** and **3–5 PM**, Philippine time. Only windows that have not started can be proposed or accepted.
3. The other participant can **Accept time** or propose a different window. Selecting an alternative disables acceptance of the original proposal. Tap the selected alternative again to deselect it. Sending a new proposal requires the other participant’s approval.
4. Check **Time agreed** in the report, visit schedule or weekly planner. Administrators can review times. They cannot propose, accept or clear them.
5. Choose **Clear time** and confirm to remove an outstanding proposal or a future agreement. The date stays confirmed. To replace an agreed time, clear it first. Use the normal visit actions to change the date, cancel or complete the visit.

On a conflict or an uncertain network result, select **Refresh time** before trying again. If the date changed, use **Refresh visit**. The schedule and planner keep their original dates and links when timing information is unavailable. Recheck the report before traveling.

### Scheduling and privacy

A proposal does not reserve a window. The system checks for other active, agreed windows for the proposer. Acceptance checks both people under transaction locks. Concurrent edits use both the visit revision and the time revision. Repeating an identical request after a lost response does not create another notification. The check covers eligible CropWatch visits only. Confirm travel, meeting details and outside commitments separately.

The time belongs to a specific confirmed visit revision and current assignment. A date change, cancellation, completion, transfer, inactive participant or closed report removes it from active scheduling. Rice, palay, humay and blank crop labels are excluded before display and overlap checks. Time coordination does not inspect research membership or change study records. It never changes a report’s status or closes a work request.

Each saved change records an audit event and sends the other participant a generic visit update through the existing notification system. No time, location or other report details are added to push previews. Time records are private, guarded by row-level security and accessed through backend functions that validate the session and case permissions. No offline writes are queued.

### Deployment and verification

Apply `20261220023055_cropwatch_fieldlens_visit_time.sql` and set `CROPWATCH_FIELDLENS_VISIT_TIME=1`. Review and field visits must be enabled. The date assistant and weekly planner keep their own switches. Both `/api` and `/api/mobile` serve authenticated `GET` and `PUT` requests at `/incidents/:id/visit/time`. Writes require a contact number and the current revisions. The schedule and planner request time summaries for at most 15 visible reports at a time.

To roll back, set only `CROPWATCH_FIELDLENS_VISIT_TIME=0` and redeploy. Keep the table, view, functions and saved agreements. Confirm the time routes return 404 and normal scheduling works. Before reopening the feature, recheck visits that changed during the rollback.

Run `node --test test/fieldlens-visit-time.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-time-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-time` with the project QA dependencies. Include the original visit workflow, weekly planner, visit date assistant and study exclusion checks.

## Phase 31 · Visit date assistant

CropWatch 2.1.41 and Android Build 56 add **Compare visit dates** to **FieldLens · Field visit**. Open a visit from **Home → Weekly planner**, the visit schedule or a report. The comparison loads only when opened. It works online in English, Filipino and Cebuano.

| Role | Whose other visits count | What you can do |
|---|---|---|
| Farmer | Your visits on other eligible reports, including visits with different technicians | Compare a proposed or confirmed visit with alternatives. Select a preferred day and choose **Request another date**. Select **No preference** to restore confirmation of a valid proposal. |
| Technician | Your current assignments | Check the farmer’s preference and other dates. Select a day, review the form and choose **Propose date**. A new proposal still requires farmer confirmation. |
| Administrator | Other eligible visits for the technician assigned to the report | Review the comparison on a proposed, confirmed or change-requested visit. This view is read-only. |

### Read the comparison

- Counts show other **confirmed** and **proposed** visits separately. A proposed or confirmed date within the window shows its existing workload. A farmer’s valid preference is shown separately even when it falls outside the first week.
- The assistant ranks up to three alternatives from today through the following six Philippine calendar days. It puts the fewest total visits first, then the fewest confirmed visits, then the earliest date. It skips the current appointment and avoids duplicating the preferred day. **Show all alternative dates** lists every eligible date from today through 30 days ahead.
- Counts cover active non-rice reports only. A zero count does not guarantee availability. Check timing and travel separately. Several visits on one day may be appropriate. The ranking uses these counts and dates only.
- Choosing a suggestion fills the existing field. Only the normal Phase 7 actions save a change or notify another person. The form retains its existing permissions, date rules, revision checks and confirmation workflow.
- **Refresh comparison** requests new counts. If the visit changed or the Philippine day rolled over, use **Refresh visit**. Leaving the app closes the comparison. If the comparison cannot load, the original visit controls remain usable.

### Privacy and deployment

The new authenticated read route is `GET /incidents/:id/visit/dates` under both `/api` and `/api/mobile`. It accepts no query overrides. The server supplies the account and session. The database verifies access to the target and each counted report. Closed cases, inactive participants, superseded assignments, cancelled or completed visits and dates under change request do not contribute to the counts. Rice, palay, humay and blank crop labels are excluded from both the target and the totals. The functions do not read study membership or treatment arms.

The private, uncached response contains date counts, role, visit revision, Philippine date and snapshot time. It includes no other report IDs, names, locations or messages. Nothing is saved offline. Apply `20261220020709_cropwatch_fieldlens_visit_guide.sql` before setting `CROPWATCH_FIELDLENS_VISIT_GUIDE=1`. Keep review and visits enabled. The weekly planner is an entry point and can be switched independently.

To roll back, set only `CROPWATCH_FIELDLENS_VISIT_GUIDE=0` and redeploy. Keep both service-only read functions in place. Verify that both comparison routes return 404 and ordinary visits still work. Run `node --test test/fieldlens-visit-guide.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-visit-guide-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --visit-guide` with the project QA dependencies. Include the existing visit and planner scenarios.

## Phase 30 · Weekly planner

CropWatch 2.1.40 and Android Build 55 add **Weekly planner** to each role’s existing Home panel. The planner works online in English, Filipino and Cebuano. It opens on demand. The original lists remain the starting view.

| Role | Open from | Dated work shown |
|---|---|---|
| Farmer | Farmer action center | Proposed or confirmed visits and shared recovery tasks on the farmer’s own reports. A past appointment links to the visit form to request another date. |
| Technician | Today’s priorities | Proposed and confirmed visits, open field follow-ups and pending farmer recovery updates on current assignments. |
| Administrator | Admin follow-up desk | The same types of scheduled work across authorized active assignments. |

### Plan the week

Select **Past due**, **Today** or one of the following six calendar days. Dates use Philippine time, even if the phone is in another time zone. The count on each button is the number of distinct reports in that group, calculated before paging. A report with work on two days appears on both. Several checks with the same due date share one link and a multiplier. Past due groups all outstanding earlier dates, oldest first.

Choose a task to open its existing case section or **Open report** for the full record. Case access is checked again. Opening a link never changes a record, sends a message or accepts a date. Return from a case to restore the selected day and page. The first three reports are shown by default. Expand to see up to 15, then use **Next** or **Previous**. Select **Back to list** for undated work, including farmer questions, requests for new dates, urgent updates and assignment review.

The day selector is relative to today. At Philippine midnight, or after returning to the foreground, the planner refreshes and **Today** follows the new date. Refresh manually after a change. If a request fails, retry or return to the role’s ordinary list. A partial coverage message appears when a relevant source is off.

### Access and data protection

Only active accounts and current assignments on open reports are eligible. Transfers invalidate earlier assignments. Old dates disappear on rescheduling. Completed and cancelled visits, finished checks, superseded plans and updates already sent do not count. Staff-only field checks never affect farmer totals. Rice, palay, humay and blank crop labels are excluded before counting, independent of research participation. The planner never reads study arms or enrollment.

The private, uncached response contains calendar counts, report IDs and references, dated reason codes, multiplicities and snapshot metadata. No names, notes, locations, photos or messages are included. The planner adds no offline records, permissions, reminders or automatic decisions.

### Deploy, verify and roll back

Apply `20261220013822_cropwatch_fieldlens_week.sql` before enabling `CROPWATCH_FIELDLENS_WEEK=1`. The additive functions are read-only and restricted to the backend service. Keep FieldLens review and the appropriate role panel enabled. Visits, investigations and recovery follow their own switches. A role needs at least one applicable dated source. Work summaries expose `fieldlensWeek` only to eligible roles.

Both API roots support `GET /fieldlens/week?day=0&page=1`. Day −1 is past due and days 0 through 6 begin today. The server supplies the actor, session, role and enabled sources. The database rechecks these access boundaries. To roll back, set only `CROPWATCH_FIELDLENS_WEEK=0` and redeploy. Keep the read functions in place. Confirm the planner route disappears and all three original panels still work.

Run `node --test test/fieldlens-week.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-week-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --week` with the project QA dependencies. Include the Phase 26, 28 and 29 panel checks when changing shared navigation.

## Phase 29 · Admin follow-up desk

CropWatch 2.1.39 and Android Build 54 add **Home → FieldLens · Admin follow-up desk** for active administrators. The same panel appears on the web dashboard. It works online in English, Filipino and Cebuano. It brings together report intake, assignments, visits, field investigations and recovery updates. The farmer action center, technician priorities and administrator analytics remain separate.

### Using the desk

- **Needs attention** starts with recovery updates where the farmer requested help or reported worse conditions. Reports assigned to an unavailable technician come next, followed by overdue items, items due today and undated work. Undated work includes submitted reports awaiting review, reports under review, requests for a new visit date and other recovery updates awaiting review.
- **Next 7 days** covers tomorrow through the seventh day after today, inclusive, in Philippine time. It includes confirmed visits, proposals awaiting confirmation, scheduled field follow-ups and farmer recovery updates due in that window. A request to reschedule replaces the old appointment date.
- Each report appears once. A report with work in both periods stays under **Needs attention** with all its eligible links. The numbers on the tabs count reports. A multiplier such as **× 2** means two field follow-ups are due on the same day. A recent completed visit without a matching field check appears only within the existing Phase 9 recording window.
- Select a reason to open the corresponding case section or **Open report** to read the record. Access is checked again. Opening a link never reassigns the case, sends messages or marks anything done. Verify the case and use its existing controls. For all cases, use **Review Reports**.
- The desk shows three reports initially. Expand to see up to 15, then use the page controls. Returning from a case restores the selected view and refreshes. Use **Refresh list** after a change. The panel checks again on foregrounding or a new Philippine calendar day.

### Scope and safeguards

Only the current assignment and latest recovery revision can create follow-up work. Completed or cancelled appointments cannot appear as upcoming visits. Finished or withdrawn recovery plans and finished checks do not generate tasks. Reassignment invalidates old visit, investigation and recovery items. The desk does not rank staff or provide a diagnosis.

Reports with rice, palay, humay or a blank crop label are excluded before counting, regardless of study settings. No study enrollment or study arm is consulted. The private, uncached response contains report IDs, references, reason codes, dates, counts and snapshot metadata. Names, locations, photos, message content and private notes stay out of the list. Nothing is stored for offline use or added to exports.

### Deployment and verification

Apply `20261220011010_cropwatch_fieldlens_admin_desk.sql` before enabling `CROPWATCH_FIELDLENS_ADMIN_DESK=1` with `CROPWATCH_FIELDLENS_REVIEW=1`. The two additive functions are read-only and restricted to the service role. The database checks the administrator, session and case access. Visits, investigations and recovery follow their individual switches. If a source is disabled, the panel indicates limited coverage. Intake and assignment review remain available even if all three are off.

Only administrator work summaries advertise `fieldlensAdminDesk`. The web and mobile API roots serve `GET /fieldlens/admin-desk?filter=action&page=1`. The upcoming view uses `filter=waiting`. The backend supplies identity, session and enabled sources. A failed read offers retry without hiding the ordinary report list.

Run `node --test test/fieldlens-admin-desk.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-admin-desk-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --admin-desk` with the existing QA dependencies. Include the Phase 26 and 28 checks when changing the shared list. To roll back, disable only `CROPWATCH_FIELDLENS_ADMIN_DESK` and redeploy. Verify that both desk routes return 404 and that the earlier role-specific lists still require sign-in. The additive functions can stay in place.

## Phase 28 · Farmer action center

CropWatch 2.1.38 and Android Build 53 bring Phase 25’s next steps together on **Farmer Home → FieldLens · Farmer action center**. The panel works online in English, Filipino and Cebuano. Each card identifies one report by crop and reference. Select a task to open its existing case form or choose **Open report** to read the record. Opening a link never sends a reply, confirms a visit or updates a plan.

- **To do** lists requests for more information first, including office requests before assignment. Next come visit proposals, past visit dates needing rescheduling and shared recovery tasks, earliest date first. Use the existing reply guide, visit form or recovery plan to act.
- **Scheduled & sent** shows confirmed visits today or later, requests awaiting a new visit date and updates awaiting review. A withdrawn date is never shown as an appointment. If a report also needs action, all its links appear together under **To do**. Counts are reports, not tasks.
- The first three cards are visible. Use **Show all on this page** to see up to 15, then **Next** or **Previous**. Returning from a report restores the view and checks again. Use **Refresh list** after a change. The server uses Philippine calendar days. The panel refreshes on return to the foreground and at the next Philippine midnight.
- **My Reports** remains the full record. The action center omits rice, palay, humay and blank crop names before counting or paging, regardless of enrollment or study settings. It never reads study assignments. Closed cases, earlier assignments, inactive technicians’ appointments and tasks, completed or cancelled visits, and finished or withdrawn plans do not create work.

### Enable, verify and roll back

Apply `20261220005117_cropwatch_fieldlens_farmer_actions.sql` first. This adds two read-only functions with execution restricted to the service role. No existing records change. The private function checks the active farmer and session and limits results to that farmer’s reports. Responses include references, crops, report IDs, action codes, calendar dates, counts and snapshot metadata. Messages, notes, photos and identity details stay out of this list.

Set `CROPWATCH_FIELDLENS_FARMER_ACTIONS=1` with `CROPWATCH_FIELDLENS_REVIEW=1` and `CROPWATCH_FIELDLENS_NEXT_STEPS=1`. Visits and recovery follow their own flags. If either is off, the list explains that coverage is partial. An unavailable snapshot shows a retry option. The ordinary report list, technician priorities and administrator trends are independent.

Both API roots expose `GET /fieldlens/farmer-actions?filter=action&page=1` and the `waiting` filter. Only farmer work summaries advertise `fieldlensFarmerActions`. Both clients use the shared list model, restrict destinations to existing farmer sections and recheck case access. The response is private and uncached. No new notifications, background jobs, device permissions or offline case records are created.

Run `node --test test/fieldlens-farmer-actions.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-farmer-actions-check.py`, and `node pilots/qa/fieldlens-mobile-check.cjs --farmer-actions` with the project QA dependencies. Also run the Phase 25 next-step checks on both clients. To disable Phase 28, set only `CROPWATCH_FIELDLENS_FARMER_ACTIONS=0` and redeploy. Check that the route disappears on both API roots and that per-report next steps still work. The additive functions can stay in place.

## Phase 27 · Admin evidence trends

CropWatch 2.1.37 and Android Build 52 add **Report analytics → FieldLens · Evidence trends** for administrators. Choose 30, 90 or 365 days in **Reporting period** and open the panel. It loads only when opened. The two date ranges are inclusive and shown in Philippine time. **View example** uses fictional numbers without making a request. **Show office results** returns to the current data. Use **Refresh trends** after a change. Web and Android support English, Filipino and Cebuano.

### Interpret the comparison

Each period contains the selected number of full days. The later period ends ten calendar days before today. The nine full intervening days allow seven days to receive a reply and two more days for a recorded technician action. This gives requests on the last day the same time to produce outcomes as requests on the first. The earlier period immediately precedes the later one. Each request belongs to the period when it was sent, even if its reply comes after that period.

| Measure | How to read it |
|---|---|
| Farmer replied within 7 days | Of eligible requests, the share answered by the reporting farmer within 168 hours. A later request blocks a reply from being paired with an earlier one. |
| Median reply time | Median elapsed hours for those matched replies. The median is withheld if either period has no matching replies. |
| Technician action within 48 hours of reply | Of those matched replies, the share followed on the same case by a technician assessment, released update, new request, verification, resolution or rejection within 48 hours. Staff chat and read receipts do not count. |
| Another request within 7 days | Of eligible requests, the share followed by another eligible request on the same report within 168 hours. The next request can cover a different topic. |

Changes subtract earlier from later. A move from 60% to 80% is an increase of 20 percentage points. Reply time changes use hours. Compare the denominators and review the **Evidence dashboard** for remaining gaps before revising a question. These historical measures cannot establish model impact, notification delivery or individual staff performance.

Phase 23 uses a different time window. Its repeat measure counts cases, while Phase 27 counts requests. The two panels can legitimately differ. Phase 24’s case brief, Phase 25’s farmer steps and Phase 26’s technician priorities continue to guide work on individual reports. This comparison makes no case changes, sends no messages and exposes no case links.

### Privacy and access

Only active administrators with a valid session can request trends. The database uses farmer-visible technician requests moving a case from Under Investigation to Needs More Information and the next matching farmer clarification. It excludes Rice, Palay and Humay regardless of study settings. No research participation, study allocation, photos or message content is returned. There are no individual, area or custom date filters.

Each nonempty outcome group and its complement need at least five distinct farmers in each period. Repeated activity from one farmer cannot satisfy that threshold. If either period is ineligible, both values for that measure are withheld. Hiding the reply measure also hides the median and follow-up rate. A protected comparison is different from a measured zero. Closing the panel, going offline or changing the period clears its data. It stays out of printed reports and CSV exports.

### Deployment and checks

1. Apply `supabase/migrations/20261220001852_cropwatch_fieldlens_trends.sql` on the linked project. Only the backend service may execute `cw_fieldlens_trends`. This additive read function changes no stored reports.
2. Set `CROPWATCH_FIELDLENS_TRENDS=1` and redeploy with the existing Phase 23 evidence settings enabled. The evidence, reply assistant, replies, coach and review switches remain prerequisites. To roll back, disable only the trends switch and redeploy. Retain the additive database function.
3. Check the administrator-only `fieldlensTrends` analytics flag and the read-only `/api/analytics/fieldlens/trends` and `/api/mobile/analytics/fieldlens/trends` routes. The only parameter is `days`, defaulting to 90. Without sign-in the enabled routes return 401. Disabled routes return 404.
4. Run `node --test test/fieldlens-trends.test.js test/fieldlens-evidence.test.js`, `node --test --test-name-pattern="Phase 27" test/field-tools.test.js`, `python pilots/qa/fieldlens-trends-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --trends` with the established QA dependencies. Set `CROPWATCH_TRENDS_PREVIEW` to a local folder for optional synthetic browser screenshots.
5. On a test phone update Build 51 in place. Check the example and office results, change periods, reconnect and switch accounts. Verify administrators see the new panel and the farmer and technician experiences stay separate. Use designated test accounts and isolated records for changes.

## Phase 26 · Technician daily priorities

CropWatch 2.1.36 and Android Build 51 add **FieldLens · Today’s priorities** to the technician dashboard on the web and **Home** on Android. English, Filipino and Cebuano are available. Connect to see current assignments. The ordinary report, investigation, visit and recovery lists remain available independently.

### Work through the list

1. Choose **Your work** for cases that need your attention or have scheduled work. Choose **Waiting for farmer** for cases with only pending replies, confirmations or farmer recovery updates. Each count represents distinct reports. A case with both types appears once in **Your work** with the waiting reason alongside the other reasons.
2. The first three reports are visible. Choose **Show all on this page** to see up to 15, then **Next** to continue. The server ranks the full assignment list before paging.
3. Open a reason to go to case actions, visits, field investigation or the recovery plan. **Open case brief** opens the Phase 24 summary where enabled. Otherwise use **Open report**. Opening a link leaves the record and any draft unchanged. Review the original evidence and use the existing controls to record an action.
4. Return to the list to see remaining tasks. Use **Refresh priorities** for a fresh read. Check the update time before acting. The list refreshes on foregrounding and at the change of Philippine calendar day. Reconnect if offline. A failed read offers retry. When only some sources are enabled, the panel indicates limited coverage.

### Ordering and access

| Order | Reason |
|---|---|
| 1 | Latest recovery update requests help or reports worse conditions |
| 2–3 | Past due, then today’s confirmed visits, missing field checks after completed visits and dated investigation follow-ups |
| 4 | Rescheduling requested, farmer replied to the current technician question or another recovery update needs review |
| 5 | Upcoming confirmed visits or dated follow-ups |
| Waiting | Farmer question, proposed visit or recovery task still awaiting the farmer |

The earliest task determines the report’s position. Ties use due date with undated tasks last, then oldest outstanding event and case ID. Matching checks on one due day share a link and count. The Phase 9 window for recording a check after a completed visit applies. **Farmer replied** describes a matching exchange while under investigation. It makes no claim about whether anyone has read it. Opening a record never acknowledges a reply. A later question supersedes that exchange.

Only the active assigned technician can fetch this snapshot. Assignment time, active profiles and case status are checked on the server. Eligible cases are Assigned, Under Investigation, Needs More Information and Verified, subject to the normal rules for each action. Transfers invalidate previous tasks. Rice, Palay and Humay stay excluded before counting regardless of study settings. Phase 23 administrator metrics, Phase 25 farmer next steps and study records are unchanged. There is no diagnosis, model call, automated reminder, private note, photo, offline queue copy or export of this list.

### Deployment and regression checks

- Apply `supabase/migrations/20261219235622_cropwatch_fieldlens_priorities.sql` before enabling `CROPWATCH_FIELDLENS_PRIORITIES=1`. Keep `CROPWATCH_FIELDLENS_REVIEW=1`. Visits, investigations, recovery, guided replies and the case brief follow their own switches and prerequisites. Disable only the priorities flag and redeploy to remove the panel and routes. The additive read functions can remain.
- The server advertises availability to technicians via `/work-summary`. Both `GET /api/fieldlens/priorities` and `GET /api/mobile/fieldlens/priorities` take `filter=action` or `filter=waiting` and a positive page number. The server supplies the actor, session and enabled sources. Only the backend service can execute the database functions.
- Run `node --test --test-name-pattern="Phase 26|priority" test/field-tools.test.js test/fieldlens-priorities.test.js`, then the full suite. For browser and React screen checks run `python pilots/qa/fieldlens-priorities-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --priorities` with the existing QA dependencies. Use `CROPWATCH_PRIORITIES_PREVIEW` for optional browser screenshots.
- Verify on a test phone by updating Build 50 in place, signing in as a designated technician and opening a non-rice case with multiple reasons. Complete one task and check the others remain. Check Back, reconnect, account switching, large text and TalkBack. Use isolated test records for transfer and role changes. Confirm ordinary access to rice reports and the absence of rice in both new lists.

## Phase 25 · Farmer next steps

CropWatch 2.1.35 and Android Build 50 add the farmer next steps panel.

Sign in as the reporting farmer and open **My Reports → a report → FieldLens · Your next steps**. The panel brings together the current question, visit and recovery task on that report. It works in English, Filipino and Cebuano on web and Android. It stays out of print and disappears when there is nothing to show.

### Responding to a request

- **Reply to MAO** opens the existing reply form. The panel shows the most recent valid request while a reply is needed. An administrator can ask a question before assignment. For an eligible technician request, Phase 21 still provides its checklist and photo guidance in the form. If the question cannot be matched, check the original timeline before replying.
- **Review the proposed date** opens the Phase 7 visit controls. Confirm the date or ask to reschedule there. A missed date offers rescheduling. A pending reschedule displays the farmer’s preferred date if supplied. Confirmed visits remain visible for reference.
- **Review task and update** opens the Phase 11 recovery plan. Check the technician’s instructions and use the normal review and send steps. After submission, the panel shows that the update awaits review. The plan retains its Phase 12 history and summary.

Questions come first, followed by actions in date order. Confirmed visits and submitted updates appear below pending actions. Dates use Philippine calendar days from the server. Opening a link does not submit an answer, change a visit or replace a draft. If a read fails or a change cannot be confirmed, use the corresponding visit or recovery controls to refresh before retrying. Refresh the case to see changes made by other people.

### Access and rollout

Both case APIs and clients check the reporting farmer and the case status. Eligible states are **Assigned**, **Under Investigation**, **Needs More Information** and **Verified**. All Rice, Palay and Humay reports remain excluded even when the study is switched off. The panel uses the current farmer-visible records in memory. It adds no external model calls, offline copy, staff-only notes, new notification, database migration or write endpoint. The Phase 24 technician brief and Phase 23 administrator dashboard keep their own access rules.

1. Set `CROPWATCH_FIELDLENS_NEXT_STEPS=1` with `CROPWATCH_FIELDLENS_REVIEW=1`, restart the server and open a report in an updated client. The existing visits, recovery and guided-reply flags continue to control those features separately.
2. To disable the panel, set only `CROPWATCH_FIELDLENS_NEXT_STEPS=0`, restart and reopen the report. It defaults to off.
3. Run `node --test test/fieldlens-next.test.js test/fieldlens-replies.test.js`, `python pilots/qa/fieldlens-next-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --next` using the QA dependencies below. On a test phone, check source jumps with enlarged text, start a reply, confirm a visit, send a recovery update, then finish the reply. Repeat with a changed assignment and a protected rice case.

## Phase 24 · Technician case brief

CropWatch 2.1.34 and Android Build 49 add the technician case brief.

Open an assigned report online and look for **FieldLens · Case brief** below the case heading. On Android, tap **Open brief** to expand the records. The web panel starts open. Both clients support English, Filipino and Cebuano.

- **Open report** jumps to the farmer’s original observation and attachments. Each excerpt is limited to 140 characters. Photo counts use the Phase 2 farmer photos attributed to that report or reply. Videos and staff uploads do not increase those counts.
- **Open request** and **Open reply** jump to the corresponding timeline entries. **Earlier replies** includes attributable older farmer responses. If the technician has asked a new question, the brief shows the topics awaiting a reply and keeps previous answers separate.
- **Still to check** highlights requested details for which the Phase 21–22 rules found no matching mention. An earlier farmer observation can supply a clue, but only a photo attached to the current reply counts toward a request for a new photo. Unrecognized questions need manual review. Before any exchange, the Phase 20 checks can highlight missing report details. Always inspect the originals. A match cannot establish that an answer is accurate or a photo is useful.
- **Review in case actions** opens the existing workflow for a matched pair. The brief leaves drafts, review decisions, case status and notifications unchanged. Verified cases keep their existing read-only reply comparison.
- **Open visit** goes to the Phase 7 visit controls when available. The brief uses the same visit read and reflects date changes. After a failed refresh or scheduling conflict, use **Refresh visit** to get the current date. Refresh the case to check for new replies or changes of assignment.

### Access and rollout

The web and mobile case APIs set `fieldlens.caseBrief` only for the assigned technician on **Assigned**, **Under Investigation**, **Needs More Information** and **Verified** cases. Both clients check the assignment and status again. Rice, Palay and Humay are always excluded, including when the study switch is off. No enrollment, study arm, administrator analytics, private staff notes or other cases are used to build the brief.

The brief uses the loaded case and visit in memory. It adds no database migration, external model call, offline copy, print section or analytics export. It runs independently of the Phase 23 administrator dashboard.

1. Set `CROPWATCH_FIELDLENS_CASE_BRIEF=1` with `CROPWATCH_FIELDLENS_REVIEW=1`, `CROPWATCH_FIELDLENS_COACH=1`, `CROPWATCH_FIELDLENS_REPLIES=1` and `CROPWATCH_FIELDLENS_REPLY_ASSISTANT=1`. The visit section uses the existing `CROPWATCH_FIELDLENS_VISITS=1` setting.
2. Restart the server and reopen the case in an updated client. The switch defaults to off. To roll back, set only `CROPWATCH_FIELDLENS_CASE_BRIEF=0`, restart and reload.
3. Run `node --test test/fieldlens-brief.test.js test/fieldlens-replies.test.js`, `python pilots/qa/fieldlens-brief-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --brief` with the QA dependencies below. On a phone, use a test corn report with two replies and a visit. Check each jump after changing text size, preserve an unsent draft, refresh the visit and confirm that a protected rice report has no brief.

## Phase 23 · Admin evidence dashboard

CropWatch 2.1.33 and Android Build 48 add the admin evidence dashboard.

On the web or Android, sign in as an administrator and open **Report analytics → FieldLens · Evidence dashboard**. The panel loads on demand. Choose 30, 90 or 365 days in **Reporting period** and reopen the panel to see that period. **Refresh evidence** reads the current data. **View example** shows fictional results without contacting the server. Choose **Show office results** to return to live data. English, Filipino and Cebuano are supported.

### Reading the numbers

- **Requests answered** counts technician requests sent during the selected period that received a matching reply from the reporting farmer. The denominator is all eligible requests sent during that period, including pending requests. Phase 21 pairing checks the roles, farmer visibility, investigation status transitions and time order. Staff notes do not interrupt a pair. A newer request prevents an older one from claiming the same reply.
- **Median reply time** measures elapsed hours between each matched request and its reply. **Replies within 24 hours** uses only matched replies as its denominator. These measures describe time since a request was recorded. They cannot establish when someone read a notification.
- **Cases with repeat requests** counts cases with at least two eligible requests in the selected period, divided by cases with at least one. A second request may be about a different topic.
- **Remaining evidence gaps** checks the latest answered round on each case still under investigation. The request must fall in the selected period. Each bar shows how many cases still lack the requested detail out of those asked about that topic. A case can appear in several bars. The Phase 20–22 checks consider earlier farmer text, even before the period, and photos the reporting farmer attached to this specific reply. They exclude unknown questions. A language cue can be incomplete or incorrect. Read the case before drawing conclusions.

The dashboard uses ordinary case history, including eligible exchanges before rollout. It does not track who used a suggestion or measure the effect of enabling FieldLens. No new messages, research labels, decisions or notifications are created.

### Privacy and rollout

The server always excludes Rice, Palay and Humay, even if the study switch is later turned off. It does not read study participation or group assignment. The database checks an active administrator and session. Only the backend service can call the snapshot function. It processes eligible text in memory and returns aggregate measures to the apps. No farmer names, case references, messages, individual times, photos or account identifiers appear in the dashboard response.

Each nonempty side of a displayed fraction needs at least five distinct farmers. This includes the complementary group that could be inferred by subtraction. A dash means the measure has no sample or is withheld. A visible zero has a qualifying denominator. The panel clears on close or period change, stays out of printed summaries and adds nothing to either CSV export.

1. Apply `supabase/migrations/20261218095232_cropwatch_fieldlens_evidence.sql` before activation. It adds a read-only service function and a partial index. It does not change existing case rows or storage policies.
2. Enable `CROPWATCH_FIELDLENS_EVIDENCE=1` with `CROPWATCH_FIELDLENS_REVIEW=1`, `CROPWATCH_FIELDLENS_COACH=1`, `CROPWATCH_FIELDLENS_REPLIES=1` and `CROPWATCH_FIELDLENS_REPLY_ASSISTANT=1`. Restart the server and reopen analytics in the updated clients. Set just the evidence switch to `0` and restart to disable the panel.
3. Run `node --test test/fieldlens-evidence.test.js test/fieldlens-replies.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-evidence-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --evidence` with the QA dependencies below. On a test phone, check large text, reconnection, account changes and the distinction between live and example data.

## Phase 22 · Technician follow-up assistant

CropWatch 2.1.32 and Android Build 47 add the technician follow-up assistant.

In **Case actions → FieldLens · Latest reply**, the assigned technician can compare a request with the farmer’s response and draft a shorter follow-up. The assistant works in English, Filipino and Cebuano on the web and Android.

### Review a reply and draft a follow-up

1. Open an **Under Investigation** case after the reporting farmer has replied to a technician’s **Request more information**. Read the original question and reply, then check the photos. The assistant uses the latest valid Phase 21 pair. A newer request replaces the previous pair.
2. Check the five supported topics where requested. These cover plant part, visible change, extent, timing and a new photo. **Mention found** refers to the latest reply. **Mentioned in the report** and **Mentioned in an earlier reply** tell you where else to look. **Attached** counts a farmer photo linked to this specific reply through Phase 2. An older photo cannot stand in for a new one.
3. Select only the questions you still need. No question is selected by default. The assistant skips topics with an existing mention and leaves unfamiliar requests for manual review. A mention can be incomplete or mistaken. Read the original evidence and use the regular request editor for anything the checklist missed.
4. Choose **Draft follow-up**. Review and edit the message under **Request more information**. Only the normal send button contacts the farmer. Finish an existing draft or recover a pending send before drafting another request. A successful send starts a fresh Phase 21 reply round.

For example, a technician asks how many rows are affected, when the farmer first noticed the change and whether they can attach a photo. The farmer replies “Two rows” with a new photo. If there is no earlier timing mention, the only suggested follow-up is “When did you first notice it?”

### Availability and privacy

The web and mobile case APIs require the active assignment, the investigation status and a farmer-visible technician request with a subsequent reply from the reporting farmer. The assistant uses the Phase 20 evidence checks and Phase 21 topic rules on the device. It checks only the farmer’s submitted description, symptoms and attributable clarifications for earlier mentions. Staff notes, record timestamps and study responses never supply answers. The checklist does not verify facts, diagnose a case, send a message, or create research labels. The ordinary case editor handles draft storage, retries and sending.

Enable `CROPWATCH_FIELDLENS_REPLY_ASSISTANT=1` with `CROPWATCH_FIELDLENS_REVIEW=1`, `CROPWATCH_FIELDLENS_COACH=1` and `CROPWATCH_FIELDLENS_REPLIES=1`. Restart the server and reload the case in an updated client. While the Phase 13 study is enabled, every Rice, Palay and Humay case is excluded regardless of enrollment. Administrators retain their existing workflow. Verified cases retain the read-only Phase 21 comparison.

The flag defaults to off. Set it to `0`, restart and reload to turn off only the assistant. No database migration, model download or new device permission is needed.

### Verification

Run `node --test test/fieldlens-replies.test.js test/fieldlens-coach.test.js test/fieldlens-review.test.js`, `python pilots/qa/fieldlens-replies-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --replies` with the QA dependencies below. For a device check, use a test corn case, edit the suggested request before sending, and verify the farmer sees only the new request. Repeat with an existing unsent draft, a complete reply, a transferred case, and a protected rice case.

## Phase 21 · Guided farmer replies

CropWatch 2.1.31 and Android Build 46 add guided replies to the case workflow.

Farmers can use **FieldLens · Reply guide** when the case is waiting for their response to a technician. The technician's message stays visible above the regular reply editor. The guide recognizes Phase 20 requests and looks for common questions about plant parts, visible changes, extent, timing and photos in English, Filipino and Cebuano. Read the original message for details the checklist might miss. A question outside the supported topics gets a manual review reminder.

### Answering a request

1. Open the case marked **Needs More Information** and choose **Reply to MAO** on the web or scroll to **Case actions** on Android. Type the response in your own words. Mention a quantity with a unit if asked how widespread the problem is. If you cannot tell, say so.
2. The checklist updates as you type. Use the existing camera or gallery if a new photo would help. Only photos attached to this reply count. Local photo checks reuse the Phase 1 light and detail hints. Inspect the view and focus yourself. Video needs manual review. You can remove or replace a photo before sending.
3. Send using the usual case action, even if a hint remains. The guide never sends a reply, changes a case decision or invents an observation. Normal message length, attachment, connection and retry requirements still apply.

### Reviewing a reply

The current assigned technician sees **FieldLens · Latest reply** during investigation or verification. Compare the original request with the farmer's response. The web link opens that response in the timeline. On Android the technician can open the linked image directly. The checklist considers only this reply and its Phase 2 farmer photos. The Phase 20 review continues to consider the whole case. **Mention found** is a language cue. **Attached** confirms the presence of an image. Neither establishes accuracy, image quality or that the technician's question was fully answered.

CropWatch pairs the newest technician request and the following farmer clarification using the case's ordered action history, roles, visibility and status transitions. A newer request supersedes a previous round. Administrator requests, incomplete legacy actions and unrelated replies keep the regular case workflow. Submitted messages and attachments use the existing case API. Checklist state and photo hints are computed on the device and never become research labels, case fields or extra uploads.

### Enable and test

With the Phase 2 review and Phase 20 coach enabled, set `CROPWATCH_FIELDLENS_REPLIES=1` and restart the server with the updated clients. This flag defaults to off. Reset it to `0` and reload cases to remove the guide without changing the underlying history. No database migration is required. When the Phase 13 rice study is on, the server excludes both sides of every rice, palay or humay case regardless of participation. The study, administrator access and Phase 19 plan are unchanged.

Run `node --test test/fieldlens-replies.test.js test/fieldlens-coach.test.js test/fieldlens-review.test.js`, `python pilots/qa/fieldlens-replies-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --replies` with the QA dependencies below. On a test phone, check gallery and camera permissions, removal and replacement, interrupted uploads, and sending an incomplete answer without a photo.

## Phase 20 · Farmer evidence coach

CropWatch 2.1.30 and Android Build 45 add the evidence coach to report and case review.

The final report review on web and Android offers an optional checklist in English, Filipino and Cebuano. The coach checks for mentions of the affected plant part, a visible change and how widespread the change is. It combines local word and quantity rules with the Phase 1 question model. It ignores CropWatch's own question text and reads answers the farmer added to the observation. A mention can be incomplete or describe something the farmer did not see. Farmers and technicians should check the actual report.

### Farmer workflow

- Choose **Edit observation** to return to the original description. The checklist updates while you type or use the existing voice input. Add only what you observed. You can submit or queue any report that meets the usual requirements, even with every suggestion outstanding.
- **Add a photo** or **Review attachments** returns to the existing camera, gallery and removal controls. Local photos reuse the Phase 1 brightness and detail checks. These can flag a dark or very bright photo or suggest checking focus. Smooth surfaces can give a low detail warning. Videos, unreadable images and attachments with no local copy need manual inspection.
- An eligible saved draft can be reopened offline in the existing verified browser tab or the Android account. Android checks restored local photos one at a time with its temporary decrypted file handler. The coach never downloads a remote attachment for analysis. The normal draft, queue and receipt protections still apply.

### Technician workflow

The assigned technician sees **Evidence review** on an assigned case or one under investigation. The checklist reads the submitted observation, symptoms, the reporting farmer's replies and the Phase 2 farmer photo list. It excludes staff notes. **Attached** confirms that a farmer photo is listed. Use the existing photo viewer to assess it.

During investigation, select missing details and choose **Draft evidence request**. Edit the text in **Case actions** before sending. Drafting preserves existing text, attachments and pending requests. Only the normal send action contacts a farmer. There is no automatic case decision, diagnosis, label, extra upload or analytics event. The checklist, photo hints and selected items stay on the device. Edits and requests follow the ordinary report and case storage rules.

### Research protection and release

- With `CROPWATCH_FIELDLENS_STUDY=1`, both sides of the coach exclude every report classified by Phase 13 as rice, palay or humay, regardless of enrollment or group. Offline report review also excludes these crops. No study lookup is needed for coaching. Study questions, consent, first reviews, research results and the Phase 19 plan are unchanged. Administrator access stays unchanged.
- Deploy the matching server, web assets and Android client. Set `CROPWATCH_FIELDLENS_REVIEW=1` and `CROPWATCH_FIELDLENS_COACH=1` and restart the server. No Phase 20 migration or new service is required. The flag defaults to off. To roll back, set it to `0` and restart. Refresh open pages and reconnect Android so cached session capabilities update. Older clients ignore the added capability.
- Run `node --test test/fieldlens-coach.test.js test/fieldlens-review.test.js`, `python pilots/qa/fieldlens-coach-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --coach` with the QA dependencies below. Use the Android device acceptance pass to check camera and gallery photo replacement, offline encrypted drafts, queue recovery, long translations and manual technician sending on a test account.

## Phase 19 · Rice pilot readiness and decision support

CropWatch 2.1.29 and Android Build 44 add pilot readiness to the research dashboard.

Administrators on the web or Android can open **Report analytics → FieldLens · Research validation → 13 · Rice questions → Pilot readiness** while online. The plan covers the same office-wide, all-dates population as the Phase 18 rice results. The usual reporting-period filter does not narrow the sample. Farmers and technicians continue to use Phase 13 consent, assignment and first review. This feature cannot assign participants, change live questions, close cases or promote a model.

### Plan or rehearse

1. To rehearse, select **Try sample dashboard** before opening **Pilot readiness**. All study values and the sample plan are fictional. Preview changes locally, then use **Discard changes** or **Return to live results**. Sample plans cannot be saved or exported.
2. For a live study, agree on the design, permissions, recruitment, analysis and sample size with the study lead. Select **Plan the study** or **Edit plan**. Enter the target number of distinct farmers with a first review in **each** group, the estimated percentage of volunteers who will reach first review, and the expected percentage of standard-question reviewed reports needing another contact for missing evidence. The last two inputs take whole percentages from 1 to 100. The target accepts 20 to 1,000,000 farmers. Twenty is the minimum for the existing cluster interval calculation. The office must assess statistical power separately.
3. **Preview plan** estimates volunteers per group by rounding the target divided by expected review coverage up to the next whole volunteer. It multiplies the assumed standard contact rate by 0.8 to illustrate the planned ceiling. For example, a target of 40, expected coverage of 80% and a standard rate of 25% yield 50 volunteers per group and a 20% model contact ceiling. Actual random assignment and follow-through can differ. Changing these estimates never changes observed outcomes.
4. **Save office plan** updates the shared plan only after preview. The current revision and last change time in UTC appear in the panel. Agree on targets before recruitment. Keep the rationale for any later changes in the study protocol. CropWatch retains the current plan only. A retry of the same revision and values is safe after an uncertain save. If another admin saved a different plan, refresh and compare before editing again.
5. Use **Refresh** for updated outcomes after reviews, withdrawals or a plan change. Closing, refreshing, changing studies, changing reporting period or leaving the screen discards the local preview. A save already received by the server may finish. Refresh after reconnecting to verify the saved revision.

### Read the comparison

Only the all-language Phase 13 result contributes to the readiness check. Both arms need a reviewed submission from at least five distinct farmers before their reviewed counts appear. Repeated submissions count toward report outcomes while each farmer counts once toward their group's target. There is no participant list, location filter or reconstruction of withheld language counts. The ordinary research results remain available via **Back to rice results**.

| Observed measure | Comparison | Goal |
|---|---|---|
| Missing evidence | One minus the model contact rate divided by the standard contact rate. Each rate uses reviewed submissions. Required inspections remain separate from missing evidence. | At least 20% relative reduction |
| Completion | Model submissions per start minus standard submissions per start, in percentage points | At least −2 percentage points |
| Submission time | Model median seconds minus standard median seconds using the existing Phase 13 medians, including offline waits | At most +30 seconds |

Threshold checks use counts before display rounding. A zero observed standard contact rate leaves the relative change undefined. The planned rate never replaces it. When reviews remain, the panel checks two extremes assuming all outstanding submissions eventually receive reviews. One counts every pending standard submission and no pending model submission as needing evidence. The other reverses the assignment. This checks sensitivity to missing reviews. It supplies no probability or confidence interval.

The assessment flags a missing plan, insufficient distinct farmers, outstanding reviews, a zero baseline and missing per-group intervals. Interval estimates reuse Phase 13's approximate 95% farmer-cluster method and require nonzero variation. They are separate estimates for each group. They do not quantify uncertainty in the relative reduction. Check the available language groups, withdrawals, selection effects and uncertainty with staff even when all three observed goals are met. Results and goals are descriptive. No recommendation activates a model.

### Rollout and verification

- Apply `supabase/migrations/20261218074800_cropwatch_fieldlens_pilot.sql` before enabling `CROPWATCH_FIELDLENS_PILOT=1`. Keep `CROPWATCH_FIELDLENS_REVIEW`, `CROPWATCH_FIELDLENS_STUDY` and `CROPWATCH_FIELDLENS_RESEARCH` at `1`. Phase 19 defaults to off. Disable its flag and redeploy to hide the planner and remove the write route while retaining the saved plan and older features.
- Both `/api` and `/api/mobile` use the administrator research GET for a private, noncached snapshot. The pilot adds one independent service-only plan read and the released all-group reviewed farmer counts. A temporary plan outage preserves the study cards. Denied access blocks the request. `PUT /analytics/fieldlens/research/pilot` accepts exactly `revision`, `target`, `retention` and `baseline`. The server checks session and role again in the database and serializes updates. Direct table access is revoked. The existing CSV and print summary omit plan assumptions and distinct reviewed counts.
- Run `node --test test/fieldlens-pilot.test.js test/fieldlens-research.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-research-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --research` using the dependencies below. On a test deployment, check a web save and Android refresh, stale simultaneous edits, the numeric keyboard and large text, loss of connectivity, account switching, and withdrawal below the release threshold.

## Phase 18 · Integrated research validation dashboard

CropWatch 2.1.28 and Android Build 43 add this dashboard. An administrator can open **Report analytics → FieldLens · Research validation** online on web and Android. It shows five studies with their own units, release rules and time windows. The ordinary reporting-period filter does not limit the pilot data. Changing that filter closes the panel and clears its results. The dashboard has no effect on farmer questions, case decisions, advisory publication, technician assignments or model deployment.

### Try the dashboard

1. Expand the panel. Each study shows its status and any released coverage. Select a study for counts, comparison bars and interpretation. **Refresh** fetches current results and clears the historical replay. Times on the dashboard use UTC. Counts can change as participants withdraw or staff complete reviews.
2. **Try sample dashboard** replaces the view with clearly marked, fictional data. Switch between the five studies or switch languages. This exercise runs locally, creates no permission receipt and cannot be exported. **Return to live results** requests fresh study data.
3. For **Pattern replay**, choose **City or municipality**, pick an area and select **Review permission**. Check the comparison months and the longer period of records, then confirm only if authorized. This uses the existing Phase 15 procedure and creates its ordinary permission receipt. Switching studies, refreshing or closing clears these results. A new run requires a new confirmation. Use the original Phase 15 panel for crop, month and individual group inspection.
4. **Export research CSV** appears when there are eligible live aggregates. Confirm **Save refreshed CSV** and, on Android, select a private folder. The server checks access again and rebuilds the export. A withdrawal between display and export may change the file or make it unavailable. Delete downloaded copies in line with the office retention process. The app cannot recall a saved file.

### Interpreting evidence

| Study | What the comparison measures | When results appear |
|---|---|---|
| 13 · Rice questions | Standard versus model-selected questions. Missing-evidence contacts divided by reviewed submissions, completion per start, required inspections, time, and held-out question agreement. | Five distinct farmers per arm at each stage. Language breakdowns follow the Phase 13 suppression rules. The three pilot targets are goals. A zero baseline has no relative reduction. |
| 14 · Repeat photos | Comparable and aligned shares over the same reviewed sets, uncertain ratings and median time. The time difference uses paired differences. | Reviewed sets from at least five distinct farmers. Unsure responses remain in the denominator. |
| 15 · Pattern replay | Monthly count and seasonal share rules on common eligible groups. The support rate includes only flags with a later field verdict. Missed and unscored groups are shown separately. | Explicit permission, sufficient group history and eligible subsequent field checks. A group may have no verdict. |
| 16 · Photo matches | Usefulness of Phase 8 retrieval versus the latest same-sign review on the same clear pairs. | Five distinct farmers with clear rated reports. Uncertain pairs are excluded. A shared suggestion contributes to both methods. |
| 17 · Independent review | Original reviewer agreement across paired examples and later-farmer agreement with the final labels. Reviewers' votes survive administrator decisions. | Progress is available to the office. Evaluation waits for all votes and decisions and the Phase 13 minimum of 30 distinct farmer codes with at least two training labels. |

**Study off** means a source or dependency is disabled. **Awaiting evidence** includes samples below the privacy floor. **Partial results** indicates that a stage is incomplete. **Unavailable** signals a retrieval error. A dash indicates a missing or inapplicable measure. Separate studies may include the same farmers, so do not add their sample sizes together.

The Phase 13 missing-evidence intervals use the existing approximate 95% farmer-cluster calculation, which needs at least 20 reviewed farmers per arm and nonzero variation. Model scores use a 95% Wilson score interval (z = 1.96) on the number of correct choices out of distinct held-out farmers, one earliest eligible observation per farmer. Those intervals describe each score separately. They do not test differences between models, account for tuning or show that a model improved outcomes. Repeated reports, photo pairs and area groups are not treated as independent farmers. No overall accuracy score combines the five studies.

### Access, export and rollout

- Enable `CROPWATCH_FIELDLENS_RESEARCH=1` with `CROPWATCH_FIELDLENS_REVIEW=1` after deploying matching code. The new flag defaults to off. Existing study flags still apply independently. Phase 18 reuses the Phase 13–17 migrations, identities and service-only procedures. It adds no schema, storage bucket, background task or new permission for client database roles.
- Both `/api` and `/api/mobile` expose administrator-only GET paths `/analytics/fieldlens/research` and `/analytics/fieldlens/research/export`. They reject arbitrary filters and use private, no-store responses. The standard analytics endpoint advertises availability without fetching research data. A denied session blocks the whole response. A study outage leaves the others usable. The four independent reads can complete at slightly different times.
- The dedicated export uses fixed English headers, generated UTC time, phase, study, status, language, comparison, metric, numerator, denominator, value, unit, bounds and interval method. Percentages are on a 0–100 scale, `pp` means percentage points, `s` means seconds and empty cells are unavailable. Rows without released results carry status only. Incomplete independent reviews, replay results, identifiers, examples, raw labels and photos stay out of the file. The ordinary CSV and print summary omit the research dashboard.
- Turn off the new flag and redeploy to remove the dashboard and export while retaining all prior workflows. Test with `node --test test/fieldlens-research.test.js test/field-tools.test.js`, `python pilots/qa/fieldlens-research-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --research` using the QA dependencies below. For device acceptance, verify the Android folder picker, cancellation, account switching, offline transition, study withdrawal, empty data and a fresh export on a test account.

## Phase 17 · Independent question review

CropWatch 2.1.27 and Android Build 42 add this optional, online staff workflow. It brings the Phase 13 independent label check into the web and Android apps. It asks which follow-up question would have helped for a rice observation. Farmers keep their existing report, permissions and study choices. No review sends a question to a farmer or changes a case, advisory, assignment or live model.

### Try a review

1. Open **FieldLens · Independent question review** under **Review Reports** on the web, or **Assignments** (technician) or **Case records** (administrator) on Android. **Try a fictional example** lets you practice without saving. Close the panel to clear the current example. Choose **Refresh** to check for work completed elsewhere.
2. **Administrator** — Choose **Add example**. Use only a separately authorized, de-identified observation from before any question or answer. Enter the observation language and 10–400 characters of text. Give older observations a lower unique chronological number. Assign a random code per farmer and reuse it for that farmer's other observations. Both numbers range from 1 to 999999. Choose two distinct active technicians, check the preview and select **Confirm and assign**. Duplicate numbers for order and duplicate normalized observations are rejected.
3. **Technicians** — Work separately without discussing the example. Open an assignment and choose one of five questions in the observation language or **No further question**. **Save final choice** removes it from your queue. Each technician sees only their pending examples. The other review, farmer code, other reviewer's identity and model prediction stay hidden. A saved choice cannot be changed.
4. **Administrator** — Open a paired example. Before both reviews arrive, only the count is shown for the responses. Matching choices become final automatically. For **Needs a decision**, read both choices and save the best option, which can differ from both. The original votes remain available. A stale or conflicting action requires a refresh.

### Reading the comparison

- Independent agreement counts equal first and second choices across all pairs, before any decisions. The model comparison waits for both reviews on every example and a decision on every difference.
- The server derives the Phase 1 topic and Phase 13 length band on the approved text. It runs the same coded evaluator as `scripts/validate-fieldlens-study.js`. Only the earliest example for each farmer code contributes. At least 30 distinct codes are required. The first 80% (rounded down) must supply at least 24 training examples with two or more final labels.
- On the later farmers, each score counts exact matches to the final choice over the same denominator. The three approaches are a standard generic question, the Phase 1 selector and trial multinomial logistic regression. The trial uses the topic, length band and observation language. Weights are discarded after evaluation.
- The results describe this set of examples and reviewers. They cannot establish crop diagnosis accuracy or farmer benefit. Incorrect farmer codes or ordering can bias the comparison. Enter the full approved set before interpreting results. Adding or removing an example changes eligibility and can change the split.

### Data handling and activation

Remove names, contact details, places, identifiers, questions and replies **before** entering any text. Automated checks reject some common identifiers but cannot guarantee de-identification. The office must verify permission and redaction. Never paste a live report, upload photos or put a code-to-identity key into CropWatch. This workflow does not import cases or inherit a Phase 13 consent decision.

The private table retains approved text, codes, reviewer assignments and decisions. For a withdrawal, find each affected example using the office's separate records and select **Remove example → Delete example and reviews**. Removal includes both labels and any decision. Deleting an assigned technician's profile also removes the linked examples. For an incorrect entry or an unavailable reviewer, remove the example and repeat approval and both reviews if still authorized. There is no automatic link to a farmer account or a live-study withdrawal.

Apply [the question review migration](../supabase/migrations/20261218060701_cropwatch_fieldlens_question_review.sql) after Phase 16. Deploy the matching server and clients. With `CROPWATCH_FIELDLENS_REVIEW=1` and `CROPWATCH_FIELDLENS_STUDY=1`, set `CROPWATCH_FIELDLENS_QUESTION_REVIEW=1` and restart. The new flag defaults to off. Turning it off and restarting hides the panel and disables its endpoints while retaining saved examples. Staff use `/fieldlens/question-review` and `/fieldlens/question-review/:id` under `/api` and `/api/mobile`. Review content stays out of offline queues, exports and the web print view.

Run `node --test test/fieldlens-question-review.test.js test/fieldlens-study.test.js test/field-tools.test.js` for protocol, SQL and API coverage. With the browser and React test dependencies described below, run `python pilots/qa/fieldlens-question-check.py` and `node pilots/qa/fieldlens-mobile-check.cjs --questions` for the synthetic staff workflows.

## Phase 16 · Photo-match validation

CropWatch 2.1.26 and Android Build 41 add **FieldLens · Photo-match study**. It asks which suggested field check an assigned technician finds useful. It compares the first Phase 8 result with an earlier review chosen by crop, recorded sign and recency. The study is optional and works online on web and Android. It never publishes an advisory, edits a review, trains a model, notifies a farmer or changes a case decision.

### Try the study

1. **Farmer** — Open a submitted report. Allow ordinary **FieldLens · Comparison permission** first. Open **Photo-match study** and read its separate invitation. Choose **I agree · Join for this report** to participate. Skipping the study leaves ordinary comparison available. Each report needs its own permission.
2. **Farmer withdrawal** — Select **Leave study and erase linked ratings** in the same panel. This keeps the report, the ordinary comparison permission and ordinary feedback. Withdrawing ordinary comparison also ends study participation, including from older clients. Re-enabling ordinary comparison does not rejoin the study. A withdrawal on the current report or either selected earlier report removes the whole linked pair from the results.
3. **Assigned technician** — Open an active assignment, review its actual evidence and record a specific visible sign in **Photo review**. Expand **Photo-match study**. Use **Try a fictional example** to practice without a rating request. Choose **Find blinded suggestions** for the live study. Do this before ordinary comparison to reduce the chance of recognizing an example. Read the sign, the type of evidence and the question for each suggestion. Rate each as **Useful**, **Not useful** or **Unsure** for your next field check. **Save final ratings** records both together. If the response is lost, use **Refresh study** to check the saved state. Only one submission per current report is accepted while that rating exists.
4. **Administrator** — Open **Report analytics → FieldLens · Photo-match study**. Choose **Try a fictional example** or **View study results**. Results cover all participating dates independently of the surrounding reporting period. Each method shows the useful count and percentage over the same set of reports. The counts below show how often just one method helped, both helped or neither helped. Identical suggestions are a subset of the clear pairs. Close the panel to clear the display.

### Eligibility and interpretation

- Protocol `match-v1` reuses Phase 8's pool of up to ten recent eligible reviews for the same crop and assigned technician. Both farmer accounts must be active. The current report needs a Phase 2 review with a specific sign. Each candidate must have been reviewed and verified before the current report was created. We exclude the current farmer's other reports. The account is a proxy for a farm. Separate accounts might still refer to the same farm.
- Both permissions must be active on every participating report before image processing. Both methods see the same eligible evidence. Missing or low-quality images prevent a paired comparison. We skip duplicate files, repeated candidate evidence and near-identical copies of the current photos. At least two distinct earlier reports must remain. No rating is requested if either method has no qualifying suggestion.
- Phase 8 ranks by its existing MobileNetV3 image similarity and sign adjustment. The simple rule selects the most recently reviewed eligible report with the same visible sign. It does not rank by visual similarity. Both use the same Phase 2 recorded photos. Changes to the unsaved photo selector do not change the study.
- A server key determines the display order for each current report. No method name, score, prior rating, earlier report ID, photo, location, notes or other farmer's name is sent to the rater. An identical **visible summary** receives one rating for both methods, even if different reports produced it. Technicians might infer a method from the sign or recognize an earlier review. The study measures the usefulness of the displayed suggestions, not the ability to diagnose disease from images.
- A pair with any **Unsure** response is excluded from both percentages. Results stay hidden until reports from five distinct current farmers have clear ratings. The denominator counts reports, so a participant can contribute more than one. Ratings cover cases where both methods could suggest a check and a technician responded. They cannot establish performance on all reports, the proportion of reports matched, or clinical accuracy. Practice figures are fictional.

### Activation and privacy

Apply [the match study migration](../supabase/migrations/20261217032700_cropwatch_fieldlens_match_study.sql) after Phase 15. Enable `CROPWATCH_FIELDLENS_MATCH_STUDY=1` alongside `CROPWATCH_FIELDLENS_REVIEW=1` and `CROPWATCH_FIELDLENS_COMPARISON=1` for an approved pilot. Deploy the matching clients and server. The flag defaults to off. Disabling it and restarting hides the controls and routes. The withdrawal trigger remains active, so withdrawing ordinary permission still removes study ratings. Previous FieldLens features keep their existing flags.

Both API prefixes use the same authenticated handlers. Under `/api` and `/api/mobile`, farmers read and update `/incidents/:id/match-study`, technicians POST there and PUT to its `/ratings` subpath, and administrators GET `/analytics/fieldlens/match-study`. Study data is excluded from normal exports and print summaries. The server checks session, role, current assignment, permissions and evidence again after inference and before saving. It authenticates the pair with a session-bound key. The two restricted tables store permission state and revisions, report links, paired votes, the shared-card flag, protocol and timestamps. They store no images, embeddings, similarity scores or observation text. The ordinary Phase 8 feedback and Phase 13–15 research records remain separate.

### Local checks

Use synthetic reports and the existing local QA setup. Tests include the actual Phase 8 model on bundled sample images. These tests verify behavior and privacy controls. They do not demonstrate an improvement in real field work.

```sh
node --test --test-concurrency=2 test/*.test.js
python pilots/qa/fieldlens-match-check.py
node pilots/qa/fieldlens-mobile-check.cjs --matches
cd mobile
npm run check
npm run bundle:android
```

## Phase 15 · Private pattern replay

CropWatch 2.1.25 and Android Build 40 add **FieldLens · Private pattern replay**. The last step in the original eight-week pilot asks whether changes in local reporting are useful for staff review. It compares the existing Phase 3 monthly rule with a simple seasonal baseline using Phase 2 reviews and subsequent Phase 9 field checks. This is an administrator-only retrospective evaluation on web and Android. It never schedules visits, creates advisories, sends alerts, changes reports or trains a production model.

### Try it

1. Sign in online as an administrator and open **Report analytics → FieldLens · Private pattern replay**. Start with **Try fictional data**. This example runs on the device without requesting report history or recording permission. The four invented groups illustrate a disagreement between the rules, a coverage gap and a matching field check. Their percentages are examples only.
2. For an authorized pilot, first verify office permission for the area, dates and use of historical records. Select a city or municipality, choose **Review permission**, check the full record period and choose **Confirm and run replay**. Confirmation is an administrator attestation. The app cannot independently establish permission. A new run needs a fresh confirmation, including after a failed request.
3. Open **Crop and planting period** to focus on one crop and an inclusive range of review months based on the office calendar. Filters work locally on the released groups. They leave each group's earlier comparison months and following checks fixed. They do not infer planting dates. Use **Reset filters** for the complete replay.
4. **Inspect a group** to compare the count, seasonal share and following month's evidence. A dash means missing or suppressed history. A month with no eligible reviews gives no estimate. **Clear results** or close the panel when finished. Changing the overall analytics period reloads the page's data and clears the replay. Replay windows are independent of the standard 30, 90 and 365 day analytics filters.

Farmers keep the normal incident, consent and follow-up workflows. Assigned technicians continue their regular photo reviews and field investigations. Neither role has access to the replay. Phase 8 comparison permission and the separate Phase 13 and 14 research records are never used for this evaluation. Use existing office processes to decide whether further investigation is appropriate.

### Protocol and limitations

- Protocol `seasonal-v1` uses Philippine calendar months. It reserves the last complete month for field checks and evaluates the 12 complete months immediately before it. Twelve earlier months supply the baselines. For example, in December 2026 the replay evaluates November 2025 through October 2026, using records from November 2024 through November 2026. No partial month enters the evaluation.
- One group is a review month, municipality, trimmed case-insensitive crop name and specific visible sign. Count a farmer once per group. Exclude rejected incidents, mixed reviews and unlocated cases. Current case status is used, so the replay cannot reconstruct changes since month-end. Each displayed sign count requires at least five distinct farmers. Missing or smaller comparison groups never become zeros.
- **Monthly count** flags at least twice as many reviewed farmers with this sign as the preceding calendar month. **Seasonal share** compares the fraction of distinct reviewed farmers with this sign among all farmers with a conclusive review for that crop and area against the same month one year earlier. It flags at least twice the earlier fraction using unrounded values. A farmer with multiple signs counts once in the denominator. To limit coverage gaps, both seasonal months require at least one conclusive crop review in each of days 1–7, 8–14, 15–21 and 22–month end. This is a coverage check and cannot account for every missed visit, outreach campaign or shift in planting dates.
- **Following month's field checks** uses the first eligible check per farmer on a linked incident. Observation and entry must both be in that following month. Unchecked photos, mixed findings and late backfills do not count. Five distinct farmers must have eligible checks. A strict majority with the same visible sign and consistent photo evidence provides support. A strict majority differing from the sign or photo evidence gives a different result. Ties and too few checks remain unscored.
- Only groups eligible for **both** rules contribute to the comparison cards. Each rule shows its workload, the fraction supported among flags with a verdict, unscored flags and supported groups it left unflagged. A missing verdict cannot count as a negative result. Field visits are selective and agreement supports a visible sign only. These results cannot establish disease incidence, an outbreak, a causal effect or predictive accuracy. Compare monthly workload with staff capacity and examine missing coverage before considering any change to the live rules.

### Privacy and activation

Apply [the replay migration](../supabase/migrations/20261217025025_cropwatch_fieldlens_replay.sql) after Phase 14. Enable `CROPWATCH_FIELDLENS_REPLAY=1` only for the intended pilot. Existing review, patterns, visits and investigations flags must also be enabled. Deploy the matching server and clients. Disable the replay flag and restart to hide the panel and unregister the endpoint. Existing analytics and plans remain available.

The ordinary analytics response for administrators supplies dates only. An explicit `POST /analytics/fieldlens/replay` under either `/api` or `/api/mobile` validates the administrator, active session, area, protocol, current window and permission. The service-only procedure returns aggregates without names, case IDs, notes or photos. Each successful query creates a private receipt with a run ID, administrator, area, through month, protocol and timestamp. Receipts remain until removed by the office or the associated profile is deleted. No results are stored in that table, client caches, normal exports or the web print summary.

### Local checks

Use the Playwright and React harnesses described below. Tests use synthetic records. No production enrollment or historical replay is needed.

```sh
node --test --test-concurrency=2 test/*.test.js
python pilots/qa/fieldlens-replay-check.py
node pilots/qa/fieldlens-mobile-check.cjs --replay
cd mobile
npm run check
npm run bundle:android
```

## Phase 14 · AR repeat-photo validation

CropWatch 2.1.24 and Android Build 39 add **FieldLens · Repeat photos**. The study asks whether the Marker 23 grid helps a farmer photograph the same plant area twice. The pilot is optional, works for any crop with an active assignment, and has its own consent. It uses the Phase 1 camera and the existing case, session and assignment controls. Joining the rice question study, allowing photo comparison across cases and participating in this pilot are independent choices.

### Try the three roles

1. **Farmer** — open an assigned report in **My reports**. Open **Optional · Compare camera guides**. Read the invitation and prepare [Marker 23](../public/assets/fieldlens-marker.svg) on paper or a second screen. Keep it flat, next to the leaf on the left, at the same depth. Keep it in place for all three captures. Avoid people, addresses and other identifying details. Choose **I agree · Start photo set** to enroll this case.
2. **Farmer** — take one plain reference photo. Pull the phone away and try to match the same view for each of two repeats. The server chooses the order of ordinary and marker-guided capture. The guided view works even if the grid fails to appear. Use **Retake** before keeping a frame, or **Start photos over** to redo the whole set. Check all three before choosing **Send photo set**. All three must be distinct camera photos. Use **Refresh** to check the result of an interrupted upload. **Withdraw from this study** followed by **Erase study entry** removes this set, including any saved ratings, even after closure. The incident and its attachments stay intact.
3. **Assigned technician** — open **FieldLens · Repeat photos** in the reports list or Android **Assignments**. The queue lists up to 20 sets nearest expiry. Open a case to compare each repeat with the same reference. Use **Larger photos** to inspect detail. Consider the same plant area, angle, focus and scale. Rate each repeat **Yes**, **No** or **Unsure**, then **Save both ratings** once. Follow ordinary case procedures for any assessment or clarification.
4. **Administrator** — open **Review Reports** on web or **Case records** on Android, expand **FieldLens · Repeat photos** and refresh. The entire result stays hidden until at least five distinct active farmers have reviewed sets. Administrators see only pooled results, without participant lists, locations or images. Withdrawing an entry can suppress results again.

### How to read the results

- Protocol `framing-v1` uses one set per case. The same reference and stationary marker apply to both repeats. The server randomizes capture order and independently shuffles technician presentation as A and B. The review response omits method, timing, fit and order. The image itself can still give clues. This compares access to the live grid while keeping the physical marker in both conditions.
- Each method's **Comparable** rate is the number rated yes divided by all reviewed sets. No and unsure have separate counts. The paired breakdown counts both yes, only ordinary yes, only guided yes and neither yes. Each case contributes once. Multiple cases from one farmer can contribute. Completed-set results can miss abandonment and selection effects. Five farmers is a disclosure threshold. Pilot results alone cannot establish effectiveness.
- The server checks each repeat with the same Phase 1 detector and grid geometry on its sanitized preview. **Marker and grid fit** requires one visible Marker 23 with a valid on-screen grid. Both misses and successes appear in the denominator. Preview compression can affect detection. Fit describes framing and cannot establish plant identity, damage, disease or distance.
- **Median capture time** runs from the camera becoming ready to the shutter press for the kept frame. Retakes during that opening count. Camera startup, closed attempts, the reference, final review and upload are excluded. The client reports 1 ms to 30 minutes per repeat. The paired difference is the median of guided minus ordinary within each set. A negative value means less time with guidance.

### Data handling and rollout

Access requires an active account, session and case permission. Enrollment, upload and review require an active assignment on an Assigned, Under Investigation, Needs More Information or Verified case. Reassignment invalidates the previous set for review, including transfers back to the same person. A technician can only review their original assignment. Older case actions, notifications, report queues, plans, advisories, cross-case permissions and Phase 13 training data are unchanged.

Unsent images stay in memory while the case is open. A brief disconnect can be retried on the same screen after access is checked again. Closing the case or restarting the app discards unsent photos. Opening, enrolling, sending, reviewing and withdrawing require connectivity. The service accepts three bounded JPEGs, strips metadata and saves only small JPEG previews in the private trial table. The reference and repeats stay out of report files and offline storage. The service removes previews at review or withdrawal and denies review after seven days. The migration schedules hourly cleanup if `pg_cron` is available. Otherwise arrange periodic execution of `select cropwatch_private.expire_framing();` as the database owner. Queue and summary reads also purge expired previews. Trial identifiers, case and assignment links, protocol, ordering, timestamps, fit flags, timings and ratings remain until withdrawal or deletion of linked records.

Apply [the framing migration](../supabase/migrations/20261217021234_cropwatch_fieldlens_framing.sql) after Phase 13. Deploy the server, web assets, worker and matching Android client. Set `CROPWATCH_FIELDLENS_FRAMING=1` with `CROPWATCH_FIELDLENS_REVIEW=1` and restart for the pilot. The new flag defaults to off. Disabling it hides the study and stops its routes. Keep a separate withdrawal channel available during downtime. Each client uses the same routes under `/api` and `/api/mobile`. The staff center uses `GET /fieldlens/framing`. Case reads, enrollment, withdrawal, upload and rating use `GET`, `PUT` and multipart `POST` on `/incidents/:id/framing`.

### Local checks

Use the browser and React harness prerequisites below. The camera fixtures exercise the real detector and Android WebView document with synthetic images. Test a physical low-cost Android phone separately in glare, with movement, a missing marker, denied camera access and interrupted connectivity. Confirm ordinary non-study reports, case transitions and withdrawal with the pilot office before interpreting field results.

```sh
node --test --test-concurrency=2 test/*.test.js
node scripts/build-fieldlens-camera.js --check
python pilots/qa/fieldlens-check.py /path/to/captures
python pilots/qa/fieldlens-framing-check.py
node pilots/qa/fieldlens-mobile-check.cjs --framing
cd mobile
npm run check
npm run bundle:android
```

## Phase 13 · Human-in-the-loop machine learning and research validation

CropWatch 2.1.23 and Android Build 38 add the **FieldLens · Rice question study**. It is an optional, separately consented experiment on the existing web and Android workflows. It asks whether one model-selected question reduces the proportion of reports requiring another contact for missing evidence. The test model never selects a live question, publishes guidance, changes a case, grants access or sends notifications.

### Try the three roles

1. **Farmer**. Start a new online report for Rice, Palay or Humay. In the observation step, before typing or dictating, open **Optional · How the study works** and read the invitation. Continue normally to skip it. To participate in this report, choose **I agree · Join for this report**, type at least ten characters and choose **Show my question**. The question and answer remain optional. **Add to observation** uses the Phase 1 editable text flow. Skipping the study leaves Phase 1 available.
2. **Farmer control**. Remove an entry while the draft is open or open **My reports → FieldLens · Rice question study** and confirm erasure of all study entries including unfinished drafts and their linked ratings. This leaves ordinary drafts, reports, photos, submitted answers and Phase 8 permissions intact. Discarding a draft alone leaves an unfinished study start for completion measurement. A network failure may hide a successful write. Refresh to confirm the outcome.
3. **Assigned agricultural technician**. Open the submitted rice report under **Assignments**. At first review, consider the original evidence before any replies. Record sufficient evidence, another contact required for missing evidence or a mandatory inspection only. For the second choice, identify the best question for the original note or choose **No further question**. Save once. Use ordinary case actions for requests, visits and assessments. The study records a judgment about the need for contact, not verified delivery of a message.
4. **Administrator**. Open **Case records** on Android or **Review Reports** on the web and expand the study. Refresh after new reviews. Results are pooled across eligible locations. The study has no municipality filter. For a one-office pilot, invite only the agreed cohort in an isolated pilot environment.

### Protocol and interpretation

- Protocol `rice-v1` randomizes each farmer to a fixed general question or the existing Phase 1 selector. It reuses the same group across consenting drafts while at least one entry remains. Each draft needs its own consent. The question request freezes one topic, language and pre-answer length band (under 40, 40–99 or 100+ characters). A neutral fallback is valid. Technician responses omit group assignment, though the report can reveal the prompt.
- A study entry links to its report by owner and existing submission key. Ordinary submission, retries and offline queues do not wait on a study write. A study question requires connectivity. After an offline restart the regular workflow is available. A skipped question or an offline continuation can lead to a difference between assignment and exposure. Interpret group results by assignment. A recorded question means the server issued it, not that the farmer read or answered it.
- The private table stores account and draft identifiers, assignment to a group, protocol, timing, coded predictors, reviewer and choices. There is no second copy of free text, audio, location or media. Research uses neither the Phase 8 photo store nor an external AI provider. The service-only RPC validates the active session and role. Reassignment or withdrawal invalidates pending reviews. Ratings disappear on withdrawal. Historical aggregate results can change. No persistent weights or training export are created.
- Live, descriptive counts include unfinished starts. Completion is submissions divided by starts. Median seconds run from online enrollment to receipt, including interruptions and offline waits. Allow equivalent follow-up time before comparing completion. The primary rate is missing-evidence contacts required divided by all reviewed reports. Required inspections have a separate category. Relative reduction is undefined when the standard group has zero missing-evidence reviews. A dash indicates no estimate. The original pilot targets are 20% relative reduction, at most 2 percentage points lower completion and at most 30 additional median seconds.
- Both arms need at least five distinct farmers for starts, submissions and reviewed metrics separately. Language comparisons appear only when every represented language meets both review thresholds. Nondegenerate 95% intervals use farmer-clustered standard errors from at least 20 reviewed farmers per arm being estimated. These approximate intervals and minimums are not a power calculation. Agree on sample size, reporting rules, permissions, retention and stop conditions with the office before enrolling people.
- The evaluation compares a fixed question, Phase 1 and an L2-regularized multinomial logistic regression against the technician’s preferred question, including the option to skip. Only the original topic, language and length band enter the model. The first rated question per farmer is retained in chronological order. The most recent fifth is held out by farmer. Live training drops ratings unavailable at the cutoff. At least 30 distinct farmers, 24 usable earlier examples and two different training labels are required. This exploratory agreement measure is separate from the primary outcome. A lower error in this replay does not authorize a change to farmer guidance.

### Independent label check

For a separate offline calibration, have two technicians independently review approved, de-identified, pre-answer examples. Give each a random numeric subject code and keep submissions from that farmer under the same code. The command accepts a local JSON array of coded records. Keep personal data, raw reports and the file itself out of Git. An example of the format follows.

```json
[{"order":1,"subject":102,"lang":"ceb","topic":"spots","detail":"short","first":"spots","second":"none","resolution":"spots"}]
```

Use a unique positive integer for chronological `order`, a positive integer for `subject`, `en`, `fil` or `ceb` for language, and `short`, `medium` or `long` for the pre-answer band. Topic is the original model suggestion, one of `spots`, `holes`, `yellow`, `wilt` and `other`. Reviewers can also select `none`. Leave resolution absent until differences are adjudicated. The tool reports independent agreement and withholds the model comparison if any disagreement remains. The live single-review pilot does not give another technician access to the case.

### Activation and verification

Apply [the study migration](../supabase/migrations/20261217012630_cropwatch_fieldlens_study.sql) after the existing migration history. Deploy matching server, web assets, worker and Android client. Enable `CROPWATCH_FIELDLENS_STUDY=1` and `CROPWATCH_FIELDLENS_REVIEW=1` in the pilot environment and restart. The new flag defaults to off. Other FieldLens flags stay independent. Refresh sessions to discover availability. Both clients share the authenticated study API under `/api` and `/api/mobile`. The settings and summary path is `/fieldlens/study`, draft participation uses `/fieldlens/study/drafts/:key`, and first review uses `/incidents/:id/study`.

Run the following with development dependencies, Playwright, a Chromium executable and the React test harness described in Phase 3. The offline calibration command additionally needs a separately approved local file.

```sh
node --test --test-concurrency=2 test/*.test.js
python pilots/qa/fieldlens-study-check.py
node pilots/qa/fieldlens-mobile-check.cjs --study
node scripts/validate-fieldlens-study.js /path/to/coded-examples.json
cd mobile
npm run check
npm run bundle:android
```

On a physical phone, verify consent, language changes, reconnecting, account changes, cross-device review, withdrawal and ordinary non-pilot submissions. Keep existing staff oversight in all workflows. For rollback turn off the study flag and restart. This also disables self-service withdrawal, so arrange a separate office withdrawal path during downtime. Keep existing case history intact.

## Phase 12 · Recovery summary

CropWatch 2.1.22 and Android Build 37 add **Recovery summary** to the Phase 11 plan. Open **My reports**, **Assignments** or **Case records**, choose a report and expand the summary. The same information is available in English, Filipino and Cebuano.

- **Next step** identifies who needs to act and shows the due date while the farmer owes an update. A request for help or worsening conditions calls for prompt review. Closing a plan leaves the case status unchanged.
- **Farmer updates** shows the total in the current plan and its five most recent observations, oldest first. Each bar represents the fraction affected in that sample, from zero to 100%. An omitted count is labeled. Zero is a valid count. Earlier shared entries remain in the full history.
- **Change in the last two counts** appears only when the two latest updates answer count tasks with equal sample sizes. For example, 8 affected out of 25 followed by 3 out of 25 produces −5 out of 25. Compare only observations of the same plants made the same way. Counts cannot confirm recovery or identify a cause.
- Finishing, withdrawing or changing the assignment separates plans. A finished or withdrawn plan can still be reviewed on the same assignment. A new task after closure starts a fresh summary. The summary excludes private checks, contact details and free-text instructions.

This is a read-only view of the existing authorized Phase 11 response. It requires no new migration, flag, permission or notification. Keep the existing recovery prerequisites enabled. Deploy the web assets and service worker together. Build 36 retains the original plan screens. The Phase 11 browser and Android pilots below now also check the summary, samples, translations and completion.

## Phase 11 · Field action plans and recovery tracking

CropWatch 2.1.21, Android Build 36, includes Phase 11. It builds on Phase 10 at `6233af7` (2.1.20, Build 35).

### Follow a report from task to review

1. **Assigned technician** — Open an assigned report and find **FieldLens · Recovery plan**. Expand **Before sharing a task** to check the farmer’s observations, photo review, open work, advisory responses and any comparison question. Review the visit, area conditions and guide when relevant. The latest field check for this assignment can suggest a task. Saving another check updates the context while preserving a task already being written.
2. Choose **Create recovery plan**. Ask the farmer to compare the same plants, check nearby plants, take another photo from the same angle or count affected plants. Pick a due date from today through the next 30 days in Philippine time. Write instructions in 3–400 characters. Review and confirm. Keep names, contact details and internal findings out of shared messages.
3. **Farmer** — Open the report from **My reports** or the inbox. Choose **Send field update**. Select **Looks better**, **No visible change**, **Looks worse**, **Hard to tell** or **I need help**. Describe the change and optionally provide both counts. Inspect 1–10,000 plants and enter the number affected, including zero. Review and confirm. The update records text and counts. Use the existing report or conversation tools to share a photo. Contact the technician directly for urgent help.
4. **Assigned technician** — Review the reply and any previous farmer sample from this plan. Compare percentages only when the same plants and method were used. Send the next task or choose **Complete plan** with a review for the farmer. **Withdraw plan** requires a reason and is available before or after a reply. Earlier entries stay in the shared history. Completing a plan leaves the incident, visit and investigation follow-ups unchanged. It does not establish a diagnosis or certify recovery.

### Find work and protect case information

Open **FieldLens · Recovery follow-up** above the report list on the web or in **My reports**, **Assignments** or **Case records** on Android. The list shows 15 accessible reports per page. It prioritizes requests for help and worsening conditions, then past-due farmer updates, then due date. Filters use the latest plan state for each report. A new plan on that report keeps earlier shared entries in its history. A completed or withdrawn plan and a change of assignment each start a new sample comparison history.

Only the reporting farmer can reply. Only the assigned technician can share, withdraw or complete a task. Administrators can read shared history. A report must have an active farmer and technician and be Assigned, Under Investigation, Needs More Information or Verified. After a transfer, the previous open task becomes inactive. The incoming technician can start a new plan. Other case states make the plan read-only. The technician’s private check notes, comparison identities and staff-only context are excluded from shared entries.

Each change creates one inbox notice for the other participant and an audit entry. Push delivery follows existing settings and uses fixed preview text. Past-due indicators are calculated on refresh. There is no scheduled reminder service. The screens support English, Filipino and Cebuano and leave user text unchanged.

Connect to read and update a plan. Existing offline report and investigation drafts remain separate. A failed save can be retried while the editor stays open. Repeating the same latest change does not create another entry or notification. If another person edited the plan, copy any unsent text before choosing **Refresh plan** and review the current task before resubmitting.

### Deploy and verify

1. Apply [the recovery migration](../supabase/migrations/20261216171629_cropwatch_fieldlens_recovery.sql) after Phase 10. It adds a private event table and a service-only RPC. The database checks session, current role, report access, assignment and revision. Existing reports need no conversion.
2. Deploy the Android and browser push workers with the updated `src/push-preview.js`, then apply [the FieldLens push migration](../supabase/migrations/20261216174147_cropwatch_fieldlens_push.sql). Only new field visit and recovery notices enter the queues. Existing session, preference and case access checks still apply. The preview excludes report details, instructions and notes.
3. Deploy the matching server and web assets. Keep the existing FieldLens switches, including knowledge, in place. Enable `CROPWATCH_FIELDLENS_RECOVERY=1` with `CROPWATCH_FIELDLENS_REVIEW=1`, `CROPWATCH_FIELDLENS_VISITS=1` and `CROPWATCH_FIELDLENS_INVESTIGATIONS=1`. Restart the server. The new switch defaults to off. To disable access, set it to `0` and restart. Preserve the table and its history.
4. Build and sign an updated Android client with a new version code. Build 35 predates these screens. Both clients use `GET /fieldlens/recovery` and `GET` or `PUT /incidents/:id/recovery` under `/api` and `/api/mobile` respectively.
5. Run `node --test --test-concurrency=2 test/*.test.js`, `python pilots/qa/fieldlens-recovery-check.py` and the Android component pilot under **Verify Phase 3**. The recovery browser pilot uses Chromium, synthetic sessions, a local database and the real investigation and recovery routes. With the component pilot’s `NODE_PATH` set, run `CROPWATCH_RECOVERY_ANDROID=1 python pilots/qa/fieldlens-recovery-check.py` to submit both farmer updates through the Android component and mobile API. This test uses simulated native controls. For the hosted database, run [the recovery acceptance check](../pilots/qa/hosted-recovery-rollback.sql) as one transaction including the final rollback. It uses synthetic accounts and discards all entries and queued notifications. From `mobile`, run `npm run check` and `CI=1 npm run bundle:android`.
6. Before release, test with separate accounts on a staging server and a physical Android device. Start from a field check, share a task on the web, respond on Android, open the notification, review a second sample and finish. Check a device reconnect, a reassignment, administrator read-only access and an older client. Verify the report status and visit history remain unchanged.

## Phase 10 · Agricultural Knowledge Intelligence

CropWatch 2.1.20, Android Build 35, includes Phase 10. It builds on the Phase 9 release at `229ffaa` (2.1.19, Build 34).

### Find evidence on the web and Android

- Open **Knowledge Center**. Try **Naay buslot ang dahon sa mais**, **May batik sa dahon ng palay** or **Brown spots on rice leaves**. Combine a crop and topic filter. Open the cited section to read the full guide and references. The Android app includes all ten guides offline. The office catalog and external publications require a connection.
- On supported browsers and Android, use **Dictate search** or **Dictate question**. Review or edit the transcript, then choose **Search Resources** on the web or **Send** in Bantay. Android filters the library as you type. Limits are 100 characters for search and 500 for Bantay. Speech recognition uses the current interface language and the device or browser speech service. That service may process audio online. CropWatch does not upload these recordings to its report dictation service. Type if the microphone or language is unavailable.
- Signed-in users can ask Bantay in English, Filipino or Cebuano. A source is guidance for an observation. It cannot confirm a cause. Check its date and geographic scope, then ask a qualified technician to assess the field. Farmers can open the report form from the answer.
- On a Phase 9 field check, select a sign for a guide. A matching reviewed office note appears when available in the interface language. Select a date, affected area and photo comparison. While the notes are empty, **Draft case summary** prepares an editable summary with sample counts when provided, a suggested next step and guide attribution. Review it after any changes to the check. The technician controls saving and submission. The existing assignment, photo review, visit, field log, device draft and follow-up rules still apply.

### Propose, approve and withdraw a source

1. A technician or administrator opens **Knowledge Center** and **Knowledge source review**, then **Propose a source**. Enter a short original observation note, language, crop, topic, publisher, publication date, scope, permission record and review date. Use a review date after today and at most 366 days ahead. Dates follow Philippine time.
2. Office originals may omit a link. For licensed or permitted material, provide an official HTTPS publication on a government, IRRI or FAO domain. Keep license or permission evidence in the private record. Never copy confidential descriptions, add identifying information, or recommend chemical products and doses. The application stores the submitted text and link. It does not scrape a publication or validate its license automatically.
3. A **different administrator** checks the publication, rights, accuracy, language, dates and local applicability. Enter a reason and confirm those checks before choosing **Approve source**. Alternatively select **Return for changes** with a reason. The author can revise as a new submission with a new identifier. Each decision records the actor, revision and time. Concurrent changes require a refresh.
4. The current approved material appears in the online library. Retirement with a reason or expiry removes it from subsequent catalog reads, new answers and new advisory imports. Retire a superseded item separately. Already opened pages and existing advisories need separate review. The public projection excludes permission records, staff identities, draft text and decision history.
5. For an approved source the administrator can edit **Staff draft** and choose **Save staff draft**. A technician with author permissions uses **Agricultural advisories**, **Create advisory**, then **Reviewed staff draft**. This copies title, crop, text, attribution, link and expiry into the existing editor. Check the target area, category, date and wording. Normal draft saving, independent publication review and delivery controls still apply. Saving a staff draft sends no notification.

### How search and Bantay work

`public/assets/guide-search.js` is shared by the browser, Android and API. It uses multilingual crop names and observation concepts, prefix matches, section evidence and inverse document frequency. No embedding subscription is needed. A named crop takes priority. A follow-up can reuse the previous crop. Mixed or unsupported crops and ambiguous symptoms avoid a specific answer. Catalog matching cannot verify agronomic accuracy.

Bantay checks private records, safety and workflow requests before general guide retrieval. A local office quote requires a matching crop, language and specific observation term. The quote includes the title, publisher, date, applicable area and a link. Office material stays out of model prompts and saved chat history. Otherwise Bantay quotes the bundled passage. The existing optional AI service can add a short question based on the public passage, current question, role and language instructions. Previous messages and case records stay out of that prompt. Linked cases, conversations and detected contact details bypass generation. Avoid entering private details in new questions. Provider errors, exhausted quota and unsafe replies leave local guidance available.

Administrators can open **Frequent questions and knowledge gaps**. It shows signed-in general Bantay requests grouped by crop, topic and language for this calendar month and the preceding two. A gap means no matching guide was retrieved. Counts measure requests, including repeats. They do not measure incidence, disease risk or diagnosis quality. The counter stores monthly totals in fixed categories without raw messages, identifiers, locations, photos, audio or case text. Existing opt-in chat history remains separate.

### Release and checks

Apply [the additive migration](../supabase/migrations/20261216151719_cropwatch_fieldlens_knowledge.sql) after Phase 9, then set `CROPWATCH_FIELDLENS_KNOWLEDGE=1` on the matching server. Keep existing flags for advisories and investigations. Issue the matching Android build. The new flag defaults to off. Turning it off and restarting disables online office sources, analytics and review routes while retaining audit records and the bundled guides. The RPC is service-only. Staff actions check a current session and active role again in PostgreSQL. The web and Android APIs share routes under `/api/fieldlens/knowledge` and `/api/mobile/fieldlens/knowledge`.

Run `node --test --test-concurrency=2 test/*.test.js`, `python pilots/qa/fieldlens-knowledge-check.py`, `python pilots/qa/knowledge-desk-check.py` and `python pilots/qa/fieldlens-review-check.py`. The desk pilot uses an isolated database, synthetic sessions and simulated speech. Run the Android component pilot documented below. In `mobile` run `npm run check` and `CI=1 npm run bundle:android`. Before rollout, test microphone permission, recognition in each language, offline guides, authenticated review and links on a phone. Have local agricultural staff review the guidance and translations.

On 16 December 2026, eight of twelve external references returned PDF content. PhilRice PalayCheck, the PhilRice field guide and the IRRI rice diagnostic guide returned HTTP 503. The coconut standard returned HTTP 403. These four citations remain readable with the links marked unavailable. Recheck the URLs in `guide-search.js` before restoring them. The earlier missing PhilRootcrops publication was removed from both catalogs. Connectivity does not establish rights, currency or applicability. No office publication was automatically approved.


## Phase 9 · Intelligent field investigation

### Prepare a field check

Open **Assignments** on Android or the technician’s report list on the web. Expand **FieldLens · Investigation follow-ups**. The same list is available to administrators in **Case records**. The list includes active assignments with a confirmed or completed visit awaiting a field check and any dated follow-ups from recorded checks. Filter by open, past due, due today, upcoming or completed. Tasks are sorted by due date, with 15 per page. Open a report to see the actual evidence. An upcoming visit can be reviewed before the appointment. Record observations only after inspecting the field.

On an assigned report, open **FieldLens · Field investigation** and choose **Record field check**. Administrators can read recorded checks and outcomes. Farmers cannot see the staff log. The assigned technician can add a check on an active case. A change of technician removes the previous assignment’s tasks from the queue. Its existing entries remain read-only in the report for authorized staff.

| Earlier feature | How to use it during the investigation |
| --- | --- |
| Phase 1 farmer question | Read the original question and answer in the visit summary. The field sign also suggests a question in English, Filipino or Cebuano. |
| Phase 2 photo review | Compare the reviewed sign with what you see. A different sign prompts a check of whether the same plants were examined. |
| Phase 3 field work | Read outstanding requests for the assigned technician. Use **Complete work request** under case actions for the official response. |
| Phase 4 area conditions | Open **Area conditions** to check the municipality’s weather and satellite information on demand. An unavailable source does not block field notes. |
| Phases 5 and 6 advisories | Review the titles and farmer responses linked to this report. The investigation does not change published advice or advisory totals. |
| Phase 7 visit schedule | A check records a link to a confirmed or completed visit on the same day and assignment. Other checks can be recorded on different days. Continue to use visit controls for scheduling and farmer confirmation. |
| Phase 8 comparison | Select a match under **Photo review**. Its field question appears in the investigation while selected. Clearing results or changing views removes it. Comparisons are optional and still require permission. |

### Record what changed

1. Select the date in Philippine time. You can record one entry per assignment per day from the later of the assignment date and 30 days ago through today. The form shows the nearest earlier observation for comparison.
2. Choose a sign and the affected area. Optionally enter how many plants you inspected (1–10,000) and how many of those were affected (0 through the total). Use the displayed percentage only for that sample. Describe differences in sampling area or method in your notes.
3. Compare the field evidence with this report’s photos and add up to 600 characters of staff notes. A different sign, a change in extent or different sampling may call for another check.
4. Review the suggested action. A mixed sign or disagreement with a specific photo review suggests office review. Missing or inconsistent images suggest asking for photos. Unclear, widespread or increasing extent suggests checking the field again. Otherwise the guidance suggests monitoring. **Use suggestion** fills the editable next-step selector. The rules never diagnose disease, choose a sign or send a request.
5. Optionally set a follow-up date between the observation date and 30 days from today. Confirm the check after reviewing all fields. Recorded observations cannot be edited. A dated follow-up creates a task in the staff list. An undated suggestion stays in the history. The log never sends a notification, books a visit, changes report status or marks work complete.

### Follow up and recover

Open a dated entry and choose **Record outcome**. Describe what was done in up to 400 characters and confirm. The current technician can complete each reminder once. The observation, original due date and timestamped outcome stay together. A completed reminder leaves the open queue. Other reminders on the same report remain independent. Closing a case or ending an assignment removes its reminders from the active queue.

Start the investigation while connected. Use **Save field draft** before leaving the screen. Both clients can retain a draft during an interruption. An open Android editor shows only the technician’s own input while disconnected. Reconnect to reopen a case and recheck access before submitting. Only field inputs enter the encrypted account-and-report draft. The summary, peer comparison, photos and other staff notes are excluded. Drafts can be restored for up to 14 days on that device while the same assignment and day are still eligible. Failed submissions due to network or server errors attempt to preserve a draft. No background submission occurs. Outcome text requires a connection and can be retried from the open form.

If a response is lost, retry the same entry or refresh the investigation to check its history. Identical writes produce a single audit event. Conflicting writes do not replace the original. Review the latest assignment and history if the app reports a conflict.

### Deployment and validation

The completed [Phase 9 migration](../supabase/migrations/20261216120226_cropwatch_fieldlens_investigations.sql) replaces the unreleased local draft. Apply it once after Phase 8 to a database without the draft. Recreate a disposable test database if it already has the original draft. Keep the Phase 1–8 features enabled for the full experience. The server exposes the feature only with all three settings below.

```dotenv
CROPWATCH_FIELDLENS_REVIEW=1
CROPWATCH_FIELDLENS_VISITS=1
CROPWATCH_FIELDLENS_INVESTIGATIONS=1
```

CropWatch 2.1.19 (Android Build 34) includes Phase 9. Build 33 contains Phase 8. Turn off the investigations flag and restart the service to hide the feature, remove its web and mobile routes and retain recorded data. No changes to earlier flags are required. The private table uses RLS with no direct client grants. The service-only functions validate the active session and role, check assignment and serialize writes with transfers. The list excludes raw notes, outcomes, farmer details and peer evidence. Audit details contain only the report ID and observation date.

Run `node --test test/fieldlens-investigations.test.js test/field-tools.test.js` for the rules and the API-to-database handoff. Run `python pilots/qa/fieldlens-review-check.py` for the browser workflow and the Android component pilot described below. Test installation, airplane mode, reopening a saved draft and access after reassignment on physical devices before rollout.

## Phase 8 · Intelligent case comparison

### Compare a report

1. A farmer opens a submitted report on the web or Android. Under **FieldLens · Comparison permission**, read the explanation and choose **Allow comparison**. Permission starts off for every report. It covers this report and its farmer reply photos. Either farmer can choose **Withdraw permission** at any time. This removes linked ratings and prevents future comparisons. It preserves the report, evidence, review and permission audit trail.
2. The assigned technician opens **FieldLens · Photo review** on an active report and selects one or two photos. A recorded review retains its original selection. Choose **Compare selected photos**. Both reports must have permission, active farmer accounts and the same currently assigned technician. The open case must be Assigned, Under Investigation, Needs More Information or Verified.
3. FieldLens searches the ten most recently reviewed eligible **other** reports for the same crop, ignoring case and surrounding spaces. Each needs a verification timestamp, Verified, Resolved or Closed status, and a Phase 2 review with a specific sign. Inconclusive reviews are excluded. An empty result is normal until these conditions are met.
4. The first match appears under **Similar reviewed cases**. Use **Choose a reviewed case** to inspect up to five matches. Each shows the matching photo in the open report, a similarity score, the earlier reviewed sign, whether the review used two views or a reply, and a field question. Select **Useful match** or **Not useful** to rate it. Compare again to reload ratings. A new rating replaces that technician’s previous rating for this pair of reports. **Clear results** hides the comparison.
5. Check the actual evidence before recording a sign. A different angle, an information request or a field visit may help. A comparison never selects a sign, records a diagnosis, changes a status, sends a message or schedules a visit. Low detail, poor light, insufficient similarity and unavailable photos have separate guidance. Refresh the case after a change of assignment or access.

### How it fits earlier phases

- Phase 1 questions in English, Filipino and Cebuano and the original photo quality checks are reused. Synced offline reports become eligible after submission, consent and assignment. Comparison requires a connection and uses no offline case cache.
- Phase 2 provides the selected farmer evidence and the reviewed sign. Only original report photos and farmer clarification images qualify. Staff attachments and videos are excluded. A search never changes an unsaved review.
- The Phase 3 office follow-up and Phase 4 area conditions remain available through their usual screens. Open field work and linked Phase 5–6 advisory responses can prompt extra checks on the current case. The Phase 7 visit controls remain separate. No comparison score or rating enters the monthly counts, published notices, outcome totals, work actions, schedules or notifications.

### Matching and privacy

The server runs the [MobileNetV3 Small feature extractor](../src/fieldlens/model/README.md) locally in a worker. It compares 576-dimensional normalized image features by cosine similarity, using the strongest pair of views for each report. It excludes scores below 0.75 and near-identical scores of 0.9999 or above. Duplicate matching files are suppressed. To break close rankings, a matching Phase 2 sign adds 0.05 to ranking priority. Without a recorded sign, a matching saved Phase 1 question adds 0.02 instead. The displayed score omits this adjustment. The thresholds are experimental. Backgrounds, framing, lighting and the center crop can all affect retrieval. The score is not a probability of disease.

Photos stay in existing private storage. The server processes them in memory on demand, without training, sending them to a model provider or creating a persistent vector index. The client receives no candidate photo, link, ID, farmer name, location, observation text, diagnosis or storage path. Rating handles are bound to the session, selected views and current eligible set. Authorization is rechecked after inference and before saving feedback. Already displayed results cannot be recalled remotely. Refresh or clear them before sharing a screen.

### Operation and validation

Apply [the additive comparison migration](../supabase/migrations/20261216105303_cropwatch_fieldlens_comparison.sql) after Phase 7. Install the pinned server dependencies with `npm ci --omit=dev` and ship the model directory with the API. Set `CROPWATCH_FIELDLENS_REVIEW=1` and `CROPWATCH_FIELDLENS_COMPARISON=1` on the server. Deploy matching web assets and build Android from the same revision. The flag defaults to off. Turn it off and restart to suspend comparisons and hide the controls while preserving permissions and ratings. The comparison RPC is restricted to the server role.

Both API prefixes support farmer `GET` and `PUT /incidents/:id/comparison` with a permission revision, technician `POST /incidents/:id/comparison` with selected views, and `PUT /incidents/:id/comparison/feedback` with those views, the result key and a boolean rating. Comparisons are limited to eight requests per minute per technician and two concurrent searches per process. A missing RPC, unreadable private file or worker failure leaves ordinary review available.

With development dependencies installed, run the following from the repository root, plus the Android component pilot described below.

```sh
node --test --test-concurrency=2 test/*.test.js
node scripts/validate-fieldlens-comparison.js
python pilots/qa/fieldlens-review-check.py
cd mobile
npm run check
npm run bundle:android
```

The retrieval check uses six pairs of website photos at different sizes to compare first and top-five results with a fixed order. It tests the image pipeline only. Before general use, review top-five relevance with technicians on separately approved, de-identified field cases held out by farm and time. Compare against crop and sign filters, measure latency and track whether extra evidence requests decrease. Validate the consent wording with local speakers. Test permission withdrawal, transfers, reply photos and network recovery on a physical Android phone and staging accounts. Do not seed production with pilot reports.

## Phase 7 · Field visits

### Arrange a visit

1. **Technician** — Open an assigned report, find **FieldLens · Field visit**, choose a day and tap **Propose date**. Choose today or one of the next 30 days in Philippine time. The farmer receives a case notification. Schedule the time and meeting point separately through report conversations.
2. **Farmer** — Open the report from the inbox or **My reports**. Choose **Confirm visit** to accept the proposed day. To request a change, optionally select a different preferred date and choose **Request another date**. A preference is a suggestion. Select **No preference** to enable confirmation of the original date again before sending a request.
3. **Technician** — Review any preferred date and propose a different day. The farmer must confirm every new proposal. Use **Cancel visit** to withdraw a pending or confirmed visit. You can propose again after cancellation.
4. **After the visit** — On or after the confirmed day, the assigned technician chooses **Mark visit completed** and confirms the action. Record assessments, evidence, verification and completion of any office work request through the existing case actions. The schedule tracks one visit per report and retains its completed state.

### Track visits

Open **FieldLens · Visit schedule** on the web report list or the Android report, assignment or case list. Select a count or choose **Visit status**. Each row opens the original report. The schedule uses its own filters. **Past due** includes outstanding visits whose planned day has passed and overlaps the individual status counts. A past proposal needs a new date before confirmation.

Administrators have a read-only view across reports. Farmers see their own visits. Technicians see visits for their current assignments. A transfer or ending the case makes a pending agreement inactive. A replacement technician needs a new proposal and confirmation. Refresh the schedule or visit to see changes made elsewhere. A conflicting save requires a refresh. If the network drops, retry the same choice to recover a lost receipt without sending a second notification.

Visits work on assigned reports before an advisory exists. Phase 1 reports and synced offline submissions enter this workflow after assignment. Staff can check Phase 2 photo reviews and Phase 4 conditions in the same case. A Phase 3 comparison or field work request can lead staff to that case. Phase 5 advisories with Phase 6 linked follow-ups open the same reports. Scheduling has no effect on reviews, monthly counts, approvals, advisory responses or report status.

### Operation and verification

Apply [the visit migration](../supabase/migrations/20261216094603_cropwatch_fieldlens_visits.sql) after the current migrations. Enable `CROPWATCH_FIELDLENS_VISITS=1` with `CROPWATCH_FIELDLENS_REVIEW=1`. The visits flag defaults to off. A web deployment and Android build from this revision are needed to display the controls. Visit reads and updates require a connection. The existing offline reporting queue remains separate.

Both API prefixes support `GET /fieldlens/visits?filter=all&page=1` and `GET` or `PUT /incidents/:id/visit`. The list returns up to 15 reports at a time. A write takes an action, the displayed revision and a date when applicable. Access, assignment, status, dates and revision are checked again inside the database. Each successful change records an audit event and one case inbox notice. External previews contain no visit date, address or farmer details.

Disable the flag and restart to hide the UI and remove the routes while preserving data. This leaves authenticated database RPC permissions intact. Revoking execute on both visit RPC functions also disables direct RPC calls. A missing RPC produces a visit-specific retry message while case actions remain available.

Verify with `node --test test/fieldlens-visits.test.js test/field-tools.test.js` and the Android and browser pilots below. In a test environment, try proposing before publication, requesting a new day, confirming, transferring the case, and completing the visit after a fresh confirmation. Check the admin schedule and the original report status after each change.

## Phase 6 · Advisory follow-up

### Farmers

Open a published Phase 5 message in **Agricultural advisories**. In **FieldLens · Field check**, choose **I saw the sign**, **I did not see the sign** or **I am unsure**, then select **Save field check**. A check is optional. It records a response to this advisory without submitting a report, changing case status or sending a notification. One farmer has one response per advisory. Reopen it to see or revise the answer until the advisory closes.

If you saw the sign or are unsure, you can choose an existing report. Saving a link shares your answer with the staff who have access to that case. Select **No linked report** and save to remove the link. Choosing **I did not see the sign** also removes a previous link when saved. Neither change deletes your report.

If you need a new report, save your answer first and choose **Open report form**. A new form starts with the advisory's crop and municipality. A saved web draft takes priority and keeps its own values. Check the address and date, add your own observation, and use the usual Phase 1 prompts, camera tools and offline queue. Once the report has synced, return to the advisory, refresh, select its reference and save again. Linking always requires your choice. The picker includes only your submitted, non-rejected reports for the same municipality and crop, ignoring case and surrounding spaces. Submission must be at or after publication. The observation period must include or follow the Philippine publication date.

### Technicians and administrators

- Open **Agricultural advisories**. Technicians can expand **FieldLens · Assigned follow-ups** even without permission to publish. Only currently assigned linked cases appear. Open a reference to view the farmer's answer in the Phase 2 photo review panel. Reassignment changes who can open this context. Use the normal evidence request, photo review and verification actions.
- Administrators can expand **FieldLens · Advisory outcomes** and choose a published advisory. The panel shows how many linked cases have a photo review and how many are resolved or closed. Staff can inspect Phase 4 area conditions for the selected municipality. Phase 3 comparisons continue to count eligible technician reviews only. A farmer response alone cannot increase a comparison or verify a finding.
- The total number of responding farmers appears for administrators at five distinct respondents. A breakdown appears after expiry or archiving only when every nonempty answer category has at least five farmers. A withheld value is unknown to the viewer. Individual unlinked responses never appear in staff results. Linked cases are separately visible through existing case permissions. The counts describe participation and case handling. They cannot establish crop prevalence or the effect of an advisory.

### Operation and verification

Apply [the follow-up migration](../supabase/migrations/20261216090953_cropwatch_fieldlens_followups.sql) after Phase 5. Enable `CROPWATCH_FIELDLENS_FOLLOWUPS=1` alongside review, patterns and advisories. Leave context enabled for live area conditions. Deploy the worker with the web assets and build Android from the same revision. The flag defaults to off. A missing follow-up RPC leaves the earlier advisory board and reporting flows available. Disabling the flag hides the new data and removes the API write route after restart. It preserves existing links, cases, publications and the database grants. To block direct RPC access as well, revoke execute from authenticated on both follow-up functions.

The web and mobile API prefixes share `GET /field-tools/advisories`, `GET /field-tools/advisories/:id` and `PUT /field-tools/advisories/:id/follow-up`. The write accepts an observation, optional report UUID and the last saved revision. A repeated identical request after a lost receipt returns the existing response. A conflicting edit returns HTTP 409. Refresh the check before deciding whether to overwrite a newer answer. Field checks need a connection. Offline reports retain their previous behavior.

Run the full Node test suite, the browser pilots below and the Android component pilot. Before releasing, test the new Android build with a farmer and two technicians on a staging project. Exercise a report submitted offline, a change of assignment, an expired advisory and a second device editing the same answer. Avoid publishing test advisories to actual subscribers.

## Phase 5 · Reviewed local advisories

### From observations to an approved message

1. **Set up staff access.** In **Agricultural advisories → Publishing permissions and categories**, an administrator grants a technician drafting access and another technician review access covering the same municipality. The reviewer can also draft. A person cannot approve their own advisory. Check that an appropriate category such as Crop health is enabled.
2. **Choose a comparison.** An administrator opens **Report analytics → FieldLens · Monthly comparisons**, inspects the reviewed sign and evidence, and saves an office follow-up. The two complete months must each have five distinct farmers as in Phase 3. The optional request supports Rice, Corn, Coconut, Banana, Cacao, Vegetables and Root crops, ignoring case. This prevents copying free-form farmer input into shared messages. For an unmatched crop or missing comparison, authorized staff can still write an ordinary advisory.
3. **Request a draft.** Choose **Request local advisory** and confirm. Saving a follow-up alone sends nothing. A technician with a grant covering the municipality can now open **Agricultural advisories → FieldLens · Local advisories**. Use **Refresh requests** to load recent changes. This is a shared staff queue. It does not send an individual technician a notification. The administrator can track progress in the same panel.
4. **Check the evidence.** The staff panel identifies the municipality, standard crop, Phase 2 reviewed sign, and review months. Open **FieldLens · Area conditions** to compare the current PAGASA forecast and the Phase 4 monthly satellite maps and outlook. These data can change while the office reviews the message. They stay outside the saved text. The visible sign comes from aggregate photo reviews and does not establish a cause or outbreak.
5. **Prepare the draft.** Choose English, Filipino or Cebuano and a category. The preview uses a fixed observation prompt for the reviewed sign, reusing the Phase 1 question. It asks for a dated photo and links to PAGASA. No external text generator, private report, counts or model predictions enter the draft. Choose **Save local draft**, then **Edit advisory** to check the wording, priority, dates and references. The target municipality and crop stay fixed. Keep case details and personal information out of text and attachments.
6. **Review and release.** The author selects **Submit for review**. A different authorized technician opens the request, checks the text, attachments, current conditions and dates, then returns it or approves publication. Existing scheduling, archiving and notification rules apply. Only the approved farmer-facing content goes to subscribers. An administrator can manage permissions and archive a message but cannot approve it.
7. **Read the result.** Farmers choose **Agricultural advisories → Your advisory area** and save their municipality and optional barangay. Approved notices for their area appear in the board and inbox. Open a notice to read it, bookmark it and check current conditions. On Android the board is available from Home. On the web it is in the workspace navigation. The optional conditions panel needs a connection and can fail independently.

### Access and recovery

The new private requests are stored separately from published advisories. The request operation rechecks the saved revision and comparison in the database. A pending request expires at the next Philippine calendar month and disappears if either count or the saved plan changes. Request the new comparison explicitly after saving a new decision. A linked draft keeps its original provenance and uses the normal review lifecycle. If two technicians try to save at once, one draft wins. Refresh to check its status. Repeating the same successful request or retrying the same draft ID does not create another advisory.

The request queue omits farmer identities, photos, report text, case links and counts. Only administrators receive the comparison key. The draft author and an authorized reviewer can see the linked staff context while reviewing. The database rechecks grant coverage and active sessions. Existing audit events record editing, approval and publication. The new request and draft events link the office decision and advisory. Data from these screens are excluded from the offline report cache.

### Release and verification

Apply [the local advisory migration](../supabase/migrations/20261216082452_cropwatch_fieldlens_advisories.sql) after the Phase 2 and Phase 3 migrations. Deploy the API, web client and worker together. Set `CROPWATCH_FIELDLENS_ADVISORIES=1` with review and patterns enabled. Keep `CROPWATCH_FIELDLENS_CONTEXT=1` for area conditions. Refresh the session on a matching Android build. The feature defaults to off. Turning it off and restarting hides the board, requests and advisory inbox entries in the clients. It preserves stored requests, publications, queued schedules and existing database permissions. To suspend planned publication, archive pending items before disabling the feature.

Run the full Node suite and the browser and Android pilots described below. Test a staged release with an administrator, two distinct technicians and farmers subscribed inside and outside the target area. Verify the inbox link, push delivery on a physical device, revoked access, attachment handling, return to draft and scheduled release. Do not publish test messages to real farmers.

## Phase 4 · Area conditions

### Open the panel

- On the web, choose a city or municipality in a report and continue to **Observations and evidence**. On Android, choose the location in **Incident details**. Open **FieldLens · Area conditions** under the field guide. The location comes from the report. An old draft with only a legacy area needs a current location to show this panel.
- Technicians and administrators can open the same panel during staff photo review. The maps stay separate from evidence and never count as report photos. The weather is the current forecast, even on a case reported earlier.
- In **Report analytics**, a Phase 3 review group selects its city or municipality. Opening a different group resets the panel. Staff can also browse all 73 public areas without needing an eligible review group. Changing this picker leaves the comparison and office decision alone.
- **Refresh conditions** reloads the panel. English, Filipino and Cebuano controls surround the original PAGASA text. Reporting, guides, photo selection, review and follow-up work independently of the data sources. The panel requires a connection. It never adds fields to a draft, submission or review.

### Read the sources

[The PAGASA Farm Weather Forecast](https://www.pagasa.dost.gov.ph/agri-weather#farm-weather-forecast) shows the forecast area and validity in Philippine time. A row can cover much of the country. The server looks for a matching city, province, Caraga, Mindanao or national row in that order. It withholds expired, unrecognized or ambiguous bulletins. Check PAGASA directly for current official warnings. Cloud cover, rain and wind across a forecast area can differ from conditions at one farm.

The two maps cover the same full Philippine calendar months used in Phase 3. They estimate the Normalized Difference Vegetation Index (NDVI) from the NASA EOSDIS [Global Imagery Browse Services](https://nasa-gibs.github.io/gibs-api-docs/) Terra MODIS monthly layer `MODIS_Terra_L3_NDVI_Monthly`. Each month links to NASA Worldview. Darker greens indicate more green vegetation. Grey cells lack usable data. Colours change at 0.40, 0.60 and 0.75. These are display intervals. Forest, crop growth, cloud, harvest and changes in coverage can all affect the difference between months. Verify field conditions in person. The panel cannot identify a disease, estimate yield or establish that a weather event caused damage.

The calculation uses a fixed regional WMS grid with 256 by 384 cells from 124.75° to 126.75° E and 7.75° to 10.75° N. The code clips cell centres to CropWatch's [indicative boundaries](../public/assets/geography/SOURCES.txt) from NAMRIA and PSA via OCHA and James Faeldon, licensed [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/legalcode). The [NASA colour table](https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_L3_NDVI.xml) provides bin midpoints stored in ten-thousandths in `src/fieldlens/data/ndvi-legend.json`. The values are estimates from rendered imagery. The source hides nonpositive or missing values. Coverage is the fraction of cells with opaque, recognized colours. A mean and map require at least eight usable cells and 65% coverage. If a monthly composite is missing or still unpublished, its month stays in place with no value.

### How the outlook is tested

Each municipality has a separate experimental greenness model. It predicts next calendar month using satellite history through the most recently completed month. For example, in December it uses observations through November to predict January. It does not use private reports or estimate pest outbreaks.

The model starts at the historical median for the target month. A one-variable ridge regression learns how much recent deviation from local monthly medians persists. It needs the latest observation, at least two usable deviations across three months, at least three earlier years for each seasonal estimate and at least 48 training examples. No missing month is interpolated.

For each of the last 36 target months the model trains only on information through two months before that target. It needs 24 comparable historical predictions and lower mean absolute error than each of three alternatives on those same months. The alternatives are the latest known observation, the same month last year and the historical average for that month. The displayed error uses NDVI units. Individual forecasts can miss by more. The comparisons measure retrospective performance on satellite imagery. Independent farm observations and agronomist validation would be needed for crop-specific use.

The bundled archive runs from January 2014 to November 2026. April 2025 is missing. For the January 2027 outlook, 48 of 73 areas qualified across 33 comparable months. The other 25 failed the accuracy check. Replaying the entire eligibility decision at each earlier forecast date from December 2025 through November 2026 produced 451 comparable predictions in 54 areas.

| Method | Mean absolute error in the replay |
| --- | ---: |
| Local model | 0.02119 |
| Latest observation | 0.02262 |
| Same month last year | 0.02541 |
| Historical monthly average | 0.02352 |

The replay gives each eligible area and month equal weight. It uses the current archive, so it cannot account for publication delays or later data revisions. The figures describe this snapshot only. Rerun the validation when the archive changes.

### Operation and rollback

The read-only route is available at `GET /api/fieldlens/context/:code` and `GET /api/mobile/fieldlens/context/:code` for signed-in farmers, technicians and administrators. It validates the ten-digit municipality code against CropWatch's directory. There is no database migration, new permission, API key or scheduled job. Phase 2 and Phase 3 still use their existing migrations and flags. Phase 4 defaults to enabled. Set `CROPWATCH_FIELDLENS_CONTEXT=0` and restart the API to stop this route and its upstream requests. An older or disabled API leaves the optional panel unavailable.

Only opening or refreshing the panel requests context. The server downloads a single public PAGASA page and fixed regional NASA images. Neither source receives the selected code, the user's account, farm coordinates, photographs or report contents. Opening a source link separately contacts that site. The server shares requests, bounds provider downloads to one megabyte and six seconds, and caches public inputs in memory for up to 30 minutes for weather or six hours for imagery. Failed requests retry on demand after two minutes. The web worker caches the display code and excludes the responses.

The packaged history and two associated PNG files are in `src/fieldlens/data`. After a month rolls over, the API checks NASA on demand for up to six newer completed months. Refresh the packaged archive at least every six months to retain uninterrupted validation history. Longer gaps can suppress the outlook. Run the following from the repository root, replacing the month with the latest published full month. The optional second argument is a directory of original regional PNGs named YYYY-MM-01.png. Without it the script downloads the monthly archive from GIBS.

```sh
node scripts/build-fieldlens-history.js 2026-11
node scripts/validate-fieldlens-outlook.js
node --test --test-concurrency=2 test/*.test.js
python pilots/qa/fieldlens-check.py /tmp/cropwatch-fieldlens
python pilots/qa/fieldlens-review-check.py
(cd mobile && npm run check && npm run bundle:android)
```

Review gaps and scores before committing updated data. Ship the API, web assets and worker together. Use the Android component check described in Phase 3. A new Android build is needed for phone testing.

## Phase 3 · Monthly comparisons and field visits

### How the office uses the comparison

1. An administrator opens **Report analytics → FieldLens · Monthly comparisons** on the web or Android. The panel compares the two most recent complete calendar months in Philippine time, independent of the 30, 90 or 365 day report filter. Select a municipality, crop and visible sign under **Review group**.
2. The counts come from the Phase 2 technician reviews. Each farmer counts once per group per review month. Both months must have at least five distinct farmers. A missing group can reflect too few reviews. Never interpret it as zero cases. The calculation excludes rejected cases, missing municipalities, mixed or inconclusive signs and the current partial month.
3. **Review rise** appears when the recent count is at least double the earlier count. A change from five to ten qualifies. A change from four to ten stays hidden. This rule measures reporting activity. Changes in outreach, access and review delays can affect it. It cannot establish prevalence, predict an outbreak or diagnose a crop.
4. Choose **Check reporting coverage**, **Prepare a field visit** or **Keep monitoring**, then **Save follow-up**. The decision belongs to the office. The database records its author, time and revision. Saving leaves case status, assignments, notifications and advisories unchanged.
5. A saved visit shows up to five recently reviewed, open, assigned cases from the newer month. Open a case and inspect the report, Phase 1 answer and Phase 2 evidence. Use **Request field work** in case actions to send a separate staff request. The assigned technician can reply using the existing work completion action. Closed, resolved and unassigned cases do not appear in the visit list.
6. Farmers and staff can open **FieldLens · Field guide** while composing a report or reviewing photos. Both apps use the bundled Knowledge Center in English, Filipino or Cebuano. For rice, a recorded sign takes priority over the prompt when choosing a guide. Unrecognized crop names get the general report checklist. Reading a guide does not edit the report. External references need a connection.

### Enable or roll back

Apply [the comparison migration](../supabase/migrations/20261216051118_cropwatch_fieldlens_patterns.sql) after the Phase 2 review migration in the intended Supabase environment. Set both server variables below and restart the matching API. Deploy the web assets and service worker together. Android needs a build containing the new screens. Existing clients can ignore the additional analytics field.

```dotenv
CROPWATCH_FIELDLENS_REVIEW=1
CROPWATCH_FIELDLENS_PATTERNS=1
```

The new flag defaults to off. Setting it to `0` removes the monthly comparison data and write route after restart. The previous review feature, bundled guides, standard staff work requests and stored decisions remain available independently. A missing comparison RPC leaves the other analytics panels usable. The API flag does not revoke database privileges. To freeze direct writes as well, revoke execute on `public.cw_save_fieldlens_plan(text,text,integer)` and `cropwatch_private.save_fieldlens_plan(text,text,integer)` from `authenticated`. Preserve review and audit history.

### Access and conflicts

Only active administrators get `fieldlensPatterns` in the web and mobile analytics responses. It is excluded from the CSV. The server accepts a choice and revision at `PUT /analytics/fieldlens/:key` under either API prefix. The database recomputes the comparison using both months, the area, the normalized crop, the sign and both counts. The key identifies that snapshot. Changed counts require a fresh decision. Prior decisions stay in the audit trail. Case links use the usual access checks and are refreshed from current assignments. A lost response can be retried with the same choice and revision by the same administrator. Conflicting edits return HTTP 409. Choose **Refresh analytics** before deciding again.

### Verify Phase 3

Run the Phase 1 and Phase 2 checks below. The review browser pilot also covers Phase 3, including error recovery, language switching, the case handoff and staff privacy. Use the following optional component pilot from the repository root after installing the mobile dependencies. Its renderer and React run in a temporary directory outside the app.

```sh
qa_dir=$(mktemp -d)
npm install --prefix "$qa_dir" --no-audit --no-fund react@19.3.0 react-test-renderer@19.3.0
NODE_PATH="$qa_dir/node_modules" node pilots/qa/fieldlens-mobile-check.cjs
```

The component pilot substitutes device services and API responses. Before a release, exercise the migration and both clients on staging with separate accounts. Check camera permissions, notification delivery, account switching, opening a visit from the analytics screen, return navigation and reconnecting on a physical Android device.

## Phase 2 · Staff photo review

### Use the review workflow

1. A farmer submits the normal report. The observation stays editable in Phase 1. Staff see the original text and, when the saved line still matches a Phase 1 question, a highlighted excerpt with the answer. A report without a prompt still works.
2. The assigned technician starts the investigation. If another view would help, choose **Request another photo** in the web review panel or in Android case actions. Edit the proposed message as needed and send it through the regular information request. The shortcut preserves existing drafts. On Android, finish or clear any draft text and attachments before using the shortcut.
3. The farmer opens the case and replies. On the web, expand **Attachments (optional)** and choose **Take a photo** for the AR guide. On Android use **FieldLens · AR framing**. Gallery, ordinary camera, video and text-only replies remain available. A reply returns to the existing review stage.
4. Staff can compare an original with a farmer reply, select a different pair, or review a single photo. The default pair uses the first report photo and the newest reply containing a photo when available. Open a photo for the full view. Neither the overlay nor an automatic classification is added to the evidence.
5. Only the assigned technician can record the final review during **Under Investigation** or **Verified**. Choose leaf marks, holes, yellowing, drooping, or inconclusive or mixed. Confirm once. A recorded review stays linked to the selected images and the original incident. This does not change the case status, count as an assessment, establish a cause, notify the farmer or publish an advisory.
6. Administrators see the staff review and an additional **FieldLens · Reviewed signs** panel under **Report analytics**. It covers the two most recent completed calendar months in Philippine time, independently of the rolling report filter. Each municipality, crop, sign and month needs five distinct reporting farmers. Repeat submissions count once per group. Inconclusive reviews, rejected cases, unlocated reports and the current partial month are excluded. An empty panel is expected for a new installation. Counts indicate reporting activity. They do not measure disease prevalence.

### Activation and rollback

Apply [the additive review migration](../supabase/migrations/20261216042408_cropwatch_fieldlens_review.sql) after the existing CropWatch migrations in the target Supabase project. Deploy the matching web/API code with `CROPWATCH_FIELDLENS_REVIEW=1` on the server and distribute a new Android build from the same revision. Keep service credentials on the server. The Android app reads the capability from the case response. No mobile environment flag is required. The previous APK can still use ordinary case actions.

The application flag defaults to off. Setting it to `0` and restarting the server removes the new API write route and optional case and analytics data. Phase 1 remains available. The flag does not remove stored reviews or database grants. If a database-level write freeze is needed, revoke execute on both `public.cw_record_fieldlens(uuid,text,text[])` and `cropwatch_private.record_fieldlens(uuid,text,text[])` from `authenticated`. Preserve the evidence and audit history.

### Access and reliability

The web and Android clients use the same session-checked case routes. Only authorized staff receive the review, through the existing case read. The review endpoint accepts a sign and one or two case-local image references. PostgreSQL checks the active session, current assignment, case stage, source and ownership. The review table is read-only for authenticated users under row-level security. The privileged write routine is in the private schema. The server never issues a public storage URL. Android requests protected images with the session token and disables image caching in this panel.

Photo references support both older incident photos and staged media. Staff attachments and videos are ineligible. Duplicate references and matching staged file digests are rejected. Re-encoded images and legacy photos with different IDs can still depict the same view. The technician should check that each image adds useful evidence. An identical save can be retried. A conflicting save returns a conflict. Deleting a linked image removes its review from future counts. Phase 2 requires a connection for access checks and saving. It does not alter the offline farmer queue.

### Verify Phase 2

Run these in addition to the Phase 1 checks below. Use disposable fixtures and keep the browser tests sequential. The review pilot and role pilot share loopback port 3092.

```sh
node --test test/field-tools.test.js test/fieldlens-review.test.js
python pilots/qa/fieldlens-review-check.py
```

The database tests replay migrations in PGlite. The API tests exercise both route prefixes with a simulated database client. The browser pilot uses fixture responses. Before releasing, check real device camera permissions, photo retry, request notifications, a reply after reconnecting, staff-only review visibility after reassignment, and comparison on a low-memory Android device. Use a staging project with separate farmer, technician and administrator accounts.

## Phase 1 · Farmer reports

This change belongs to the standard farmer incident report on web and Android. It leaves Bantay conversations, staff case actions, upload limits, report access and the earlier AI and sensor retirement migration in place. No API keys, new columns, server jobs or data migrations are required.

## Use the feature

1. Start a report and enter an observation of at least ten characters in the existing observation field. Dictated text uses the same input. Try “Naay mga mantsa sa dahon sa humay.” The optional question follows the interface language. Choose **Add to observation** to keep the answer, then check the combined text before submission. Unadded text is temporary. The question and answer are ordinary editable report text visible to the usual authorized readers.
2. Add a local JPEG, PNG or WebP. The app checks light and detail on a small local preview. It never rejects a photo for a poor score. A plain or shaded surface may produce a misleading hint. If the preview is unavailable, continue with the regular attachment controls. On Android, preview a saved local image to recheck it after reopening a draft.
3. On the web, choose **Take a photo**, expand **FieldLens · AR framing** and download the [marker](../public/assets/fieldlens-marker.svg). On Android choose **FieldLens · AR framing** from the photo step. Use a printed copy of marker 23, or show it on another screen. Keep the square and white border fully in view, with the subject to the right at the same depth. The guide is a projected grid, separate from the photo. It has no scale calibration. It works best with a flat stationary target, without glare or a steep camera angle. Moving leaves and shifted markers can invalidate repeat comparisons.
4. Use **Retake** or **Keep photo**. If the browser or Android System WebView does not support the camera, the normal camera and file chooser remain available. Web camera access requires HTTPS or localhost and permission. Android uses its existing camera permission.

## Model and data handling

The shared question selector uses 72 authored examples and a weighted five-neighbor vote over word and character TF-IDF vectors. It covers leaf marks, holes, yellowing and drooping. Weak matches, mixed signs and some negations lead to a general question. These examples and thresholds are illustrative. They have no field accuracy guarantee. Have local speakers and technicians evaluate prompt relevance on previously unseen reports before expanding the vocabulary.

FieldLens does not identify disease or recommend treatment. The camera and text checks run locally. Only the normal report text and selected attachments enter the existing draft and submission flow. The existing speech service can still receive audio when the user chooses dictation. The new code sends no images or notes to a separate AI service. The attachment image may include the physical marker, never the virtual grid. No personal or farm identifier is encoded in the marker.

The detector is adapted from [js-aruco2 2.0.0](https://github.com/damianofalcioni/js-aruco2) under the MIT license retained in the source. The website loads it when the AR guide opens. The service worker caches it with the report shell for offline use. Android uses an isolated, locally supplied WebView document. Its HTTPS base is a reserved .invalid origin, with no remote camera page. Keep the bundled source synchronized with the web camera by running `node scripts/build-fieldlens-camera.js` after changes to the detector, projection or marker. The tests check this automatically.

## Verification and release

With dependencies installed via `npm ci` in the root and mobile directories, run these from the repository root.

```sh
node --test --test-concurrency=2 test/*.test.js
node scripts/build-fieldlens-camera.js --check
python pilots/qa/fieldlens-check.py ./captures
python pilots/qa/offline-web-check.py ./captures
cd mobile
node node_modules/typescript/bin/tsc --noEmit
node node_modules/expo/bin/cli export --platform android
```

The Python pilots use Playwright with Chromium. Set CROPWATCH_CHROMIUM to the browser executable and run them one at a time on loopback port 3091. The FieldLens pilot simulates video and the WebView message bridge. An Expo export verifies JavaScript bundling. It does not produce an installable APK.

Before release, use an Android preview build with the project’s normal push configuration on a physical device. Check permission denial, app backgrounding and camera recovery, portrait and landscape alignment, local and restored photo hints, camera plus video attachments, and a queued report after a restart. Verify the farmer and assigned technician see the same approved text and clean image. Test with a second account to confirm isolation. For rollout, update the web assets and service worker together and release Android through the existing build process. For rollback, restore the prior web release and Android build. FieldLens additions already accepted by the farmer remain ordinary report text.
