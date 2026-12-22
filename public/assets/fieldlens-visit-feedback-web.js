import { api, confirmAction, dateText, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { backupComparison, scheduleComparison, shortlistPriority, shortlistReplacements, nearbyRows, selectedDateHint, filterSuggestionRows, taskLimitOptions, dateSearchHelp, referenceDifference, referenceRows, finderDescription, impactPrompt, requestImpact, offerRows, preferredCopy, preferredOption, preferredRows } from './fieldlens-preferred-dates.js';
import { weekdayName, weekdayDate, suggestionTiming, expiredText, recoveryOptions, recoveryLabel, alternativeOption, reviewText, dateRequestCopy, dateRequestLabel } from './fieldlens-date-request.js';
import { deadlineCopy, deadlineOption, deadlineSummary } from './fieldlens-deadline-guide.js';
import { feedbackController, feedbackCopy } from './fieldlens-visit-feedback.js';
import { resolutionCopy, resolutionLabel, resolutionPrompt, resolutionRequest, resolutionSteps } from './fieldlens-visit-resolution.js';

function guideMarkup({guide,guideNotice:notice,followup:m,due,preferred},c,role) {
  if (!m.deadlineGuide || notice==='hidden') return '';
  if (notice==='stale' || notice==='loading') return '<small role="status">'+safe(c[notice])+'</small>';
  const action=guide?c.refresh:m.plan?c.compare:c.show;
  const button='<button type="button" class="button outline" data-compare>'+safe(action)+'</button>';
  if (!guide) return (notice?'<small role="status">'+safe(c[notice])+'</small>':'')+button;
  const {best,days,asOf}=guide;
  const selected=best && days.find(day=>day.date===due && day!==best);
  const row=(day,title)=>`<strong>${safe([title,dateText(day.date)].filter(Boolean).join(' · '))}</strong>
    <span>${safe(deadlineSummary(c,day))}</span>`;
  return `<div class="deadline-guide" role="group" aria-label="${safe(m.plan?c.compare:c.show)}">
    <small>${safe(c[role])}</small>
    <div role="status">${row(best || days[0],best?(due===best.date?c.selected:c.best):'')}
      ${selected?row(selected,c.selected):''}</div>
    ${best && !preferred && best.date!==due?'<button type="button" class="button outline" data-suggested>'+safe(c.use+' '+dateText(best.date))+'</button>':''}
    <small>${safe(c.updated+' · '+dateText(asOf,'time'))}</small>${button}
  </div>`;
}

function finderMarkup({finder:f,preferred,followup},lang,draft) {
  if (!f) return '';
  const c=preferredCopy(lang),timing=dateRequestCopy(lang);
  const refs=referenceRows(f,c,lang,dateText);
  const ideas=filterSuggestionRows(f,c,lang,dateText,followup.due);
  const hint=selectedDateHint(f,c,lang,dateText,followup.due);
  const near=nearbyRows(f,c,lang,dateText,followup.due);
  const backup=backupComparison(f,c,lang,dateText,followup.due);
  const schedule=scheduleComparison(f,c,lang,dateText,followup.due);
  const priority=shortlistPriority(f,c,lang,dateText,followup.due);
  const swap=shortlistReplacements(f,c,lang,dateText,followup.due);
  const fullHelp=swap?c.swapFull:c.fullList;
  function replacement(source,day) {
    const offer=swap?.offers.find(o=>o.source===source && o.value===day);
    if (!offer) return '';
    if (!offer.active) return `<button type="button" class="button quiet" data-finder="${safe(offer.key)}"
      aria-label="${safe(c.swapOpen+' · '+offer.day)}">${safe(c.swapOpen)}</button>`;
    return `<div class="shortlist-swap" role="group" aria-label="${safe(c.swapTitle)}">
      <strong tabindex="-1">${safe(c.swapTitle+' · '+offer.day)}</strong>
      <small>${safe(offer.detail)}</small>
      <small>${safe(c.swapHelp)}</small>
      ${swap.choices.map(choice=>`<button type="button" class="button outline" data-finder="${safe(choice.key)}">
        ${safe(choice.label)}<span>${safe(choice.detail)}</span>
      </button>`).join('')}
      <button type="button" class="button quiet" data-finder="cancelSwap" data-return="${safe(offer.key)}">${safe(c.swapCancel)}</button>
    </div>`;
  }
  const toggle=(key,label,on,compact)=>`<button type="button" data-finder="${key}"
    aria-pressed="${on}" class="button ${on?'primary':'outline'}" aria-label="${safe(label)}">${compact?
      `<span class="weekday-full">${safe(label)}</span><span class="weekday-short">${safe(compact)}</span>`:safe(label)}</button>`;
  return `<div class="visit-free-dates">
    ${toggle('toggle',c.find,f.active)}
    ${f.active?`${f.earlier?.active?'':'<small>'+safe(c.matchHelp)+'</small>'}
      ${f.reviewing?'':toggle('before',c.earlier,f.before)}
      ${f.taskLimit && !f.reviewing?`<label class="field">${safe(c.maxTasks)}
        <select data-task-limit>
          ${taskLimitOptions(f.taskLimit,c).map(option=>`<option value="${option.value}" ${f.taskLimit.value===option.value?'selected':''}>${safe(option.label)}</option>`).join('')}
        </select>
      </label>`:''}
      ${f.reviewing && f.taskLimit?.value?`<small>${safe(c.maxTasks+' · '+f.taskLimit.value)}</small>`:''}
      ${!f.reviewing && f.weekdays?`<div class="weekday-options" role="group" aria-label="${safe(c.weekdays)}">
        <strong>${safe(c.weekdays)}</strong>
        <small>${safe(c.weekHint)}</small>
        <div class="weekday-grid">
          ${toggle('any',c.anyDay,!f.weekdays.some(d=>d.selected))}
          ${f.weekdays.map(d=>{
            const name=weekdayName(d.id,lang);
            return toggle('day'+d.id,name+' · '+d.count,d.selected,name.slice(0,3)+' · '+d.count);
          }).join('')}
        </div>
      </div>`:''}
      ${f.earlier?.active?'':`<strong role="status">${safe(finderDescription(f,c))}</strong>`}
      ${hint?`<div class="selected-date-hint">
        <strong>${safe(hint.title)}</strong>
        <small role="status">${safe(hint.detail)}</small>
        ${hint.key?`<button type="button" class="button outline" data-finder="${safe(hint.key)}">${safe(hint.label)}</button>`:''}
      </div>`:''}
      ${!hint && !f.reviewing && f.outside?'<small role="status">'+safe(c.outsideFilter)+'</small>':''}
      ${near?`<div class="nearby-dates">
        <button type="button" class="button outline" data-finder="nearby" aria-expanded="${near.open}">${safe(c.closest)}</button>
        ${near.open?`<div class="nearby-options" role="group" aria-label="${safe(c.closest)}">
          <strong>${safe(near.title)}</strong>
          <small>${safe(near.browse?c.browseHelp:c.closestHelp)}</small>
          ${near.browse?`<div class="nearby-modes" role="group" aria-label="${safe(c.closest)}">
            ${near.browse.modes.map(m=>toggle('browse-'+m.key,m.label,near.browse.side===m.key)).join('')}
          </div>`:''}
          ${near.note?`<small role="status">${safe(near.note)}</small>`:''}
          ${near.browse?.full?`<small role="status">${safe(fullHelp)}</small>`:''}
          ${near.rows.map(row=>{
            const use=`<button type="button" class="button outline" data-finder="${safe(row.key)}" ${draft?'disabled':''}>
              ${safe(row.label)}<span>${safe(row.difference)}</span><span>${safe(row.detail)}</span>
            </button>`;
            if (!near.browse) return use;
            const replace=replacement('near',row.value);
            if (replace) return `<div class="nearby-option">${use}${replace}</div>`;
            const label=row.saved?c.removeDate:c.addDate;
            return `<div class="nearby-option">
              ${use}
              <button type="button" class="button quiet" data-finder="pin-${safe(row.key)}" aria-pressed="${row.saved}"
                aria-label="${safe(label+' · '+row.day)}" ${!row.saved && near.browse.full?'disabled':''}>${safe(label)}</button>
            </div>`;
          }).join('')}
          ${near.browse?.pages>1?`<div class="nearby-pages">
            <small role="status">${safe(near.browse.pageText)}</small>
            <button type="button" class="button quiet" data-finder="browse-back" ${near.browse.page===1?'disabled':''}>${safe(c.nearBack)}</button>
            <button type="button" class="button quiet" data-finder="browse-next" ${near.browse.page===near.browse.pages?'disabled':''}>${safe(c.nearNext)}</button>
          </div>`:''}
        </div>`:''}
      </div>`:''}
      ${f.shortlist?.length?`<div class="shortlist-actions">
        ${toggle('review',f.reviewing?c.browseDates:c.reviewDates+' · '+f.shortlist.length+' / 3',f.reviewing)}
        <button type="button" class="button quiet" data-finder="clear">${safe(c.clearDates)}</button>
      </div>`:''}
      ${swap?.message?`<div class="shortlist-changed">
        <small role="status">${safe(swap.message)}</small>
        <button type="button" class="button quiet" data-finder="undoSwap">${safe(c.swapUndo)}</button>
      </div>`:''}
      ${priority?`<section class="shortlist-priority" aria-label="${safe(c.priorityTitle)}">
        <strong>${safe(c.priorityTitle)}</strong>
        <small>${safe(priority.summary)}</small>
        ${priority.modes.length?`<div class="shortlist-actions" role="group" aria-label="${safe(c.priorityTitle)}">
          ${priority.modes.map(mode=>toggle(mode.key,mode.label,mode.active)).join('')}
        </div>`:''}
        <div role="status" aria-atomic="true">
          ${priority.result?`<strong>${safe(priority.result)}</strong>`:''}
          <small class="${priority.late?'priority-late':''}">${safe(priority.reason)}</small>
          ${priority.difference?`<small>${safe(priority.difference)}</small>`:''}
          ${!priority.key && priority.action?`<strong>${safe(priority.action)}</strong>`:''}
        </div>
        ${priority.key?`<button type="button" class="button outline" data-finder="${safe(priority.key)}">${safe(priority.action)}</button>`:''}
        ${schedule?`<div class="schedule-comparison">
          ${toggle('checkSchedule',schedule.label,schedule.open)}
          ${schedule.open?`<div role="status" aria-atomic="true">
            <small>${safe(schedule.summary)}</small>
            <strong>${safe(schedule.title)}</strong>
            ${schedule.detail?`<span>${safe(schedule.detail)}</span>`:''}
            ${schedule.difference?`<small>${safe(schedule.difference)}</small>`:''}
            ${schedule.reason?`<small class="${schedule.late?'priority-late':''}">${safe(schedule.reason)}</small>`:''}
          </div>`:''}
          ${schedule.add?`<button type="button" class="button outline" data-finder="${safe(schedule.add)}">${safe(schedule.labelAdd)}</button>`:
            schedule.day?replacement('schedule',schedule.day):''}
          ${backup?backup.total?`<div class="backup-dates">
            ${toggle('backups',backup.label,!!backup.page)}
            ${backup.page?`<small>${safe(c.backupHelp)}</small>
              <div role="status" aria-atomic="true">
                <small>${safe(backup.title)}</small>
                <strong tabindex="-1">${safe(backup.day)}</strong>
                <span class="${backup.late?'priority-late':''}">${safe(backup.detail)}</span>
                <small>${safe(backup.difference)}</small>
              </div>
              ${backup.add?`<button type="button" class="button outline" data-finder="${safe(backup.add)}">${safe(backup.labelAdd)}</button>`:
                replacement('backup',backup.value)}
              ${backup.total>1?`<div class="shortlist-actions">
                <button type="button" class="button outline" data-finder="backupPrev" ${backup.page===1?'disabled':''}>${safe(c.backupPrev)}</button>
                <button type="button" class="button outline" data-finder="backupNext" ${backup.page===backup.total?'disabled':''}>${safe(c.backupNext)}</button>
              </div>`:''}`:''}
          </div>`:`<small>${safe(c.backupNone)}</small>`:''}
        </div>`:''}
      </section>`:''}
      ${refs.length?`<div class="date-reference" role="group" aria-label="${safe(c.referenceTitle)}">
        <strong>${safe(c.referenceTitle)}</strong>
        <small>${safe(c.referenceHint)}</small>
        <div aria-live="polite" aria-atomic="true">
          ${refs.map(row=>`<button type="button" class="button ${row.active?'primary':'outline'}"
            data-finder="${row.key}" aria-pressed="${row.active}">
            ${safe(row.label)}${row.detail?`<span>${safe(row.detail)}</span>`:''}
          </button>`).join('')}
        </div>
      </div>`:''}
      ${f.earlier?`<div class="earlier-dates">
        ${toggle('earlier',f.earlier.active && !f.earlier.lighter?c.backToList:c.findEarlier,f.earlier.active && !f.earlier.lighter)}
        ${f.earlier.lighter!==undefined?toggle('lighter',f.earlier.lighter?c.backToList:c.findLighter,f.earlier.lighter):''}
        <small>${safe(dateSearchHelp(f.earlier,c))}</small>
        ${f.earlier.active?`<strong role="status">${safe(finderDescription(f,c))}</strong>`:''}
      </div>`:''}
      ${ideas.length?`<div class="filter-ideas" role="group" aria-label="${safe(c.filterIdeas)}">
        <strong>${safe(c.filterIdeas)}</strong>
        <small>${safe(c.filterHelp)}</small>
        ${ideas.map(idea=>`<button type="button" class="button outline" data-finder="${safe(idea.key)}">
          ${safe(idea.label)}<span>${safe(idea.detail)}</span>
        </button>`).join('')}
      </div>`:''}
      ${f.canUndo?`<button type="button" class="button quiet" data-finder="undoFilters">${safe(c.undoFilters)}</button>`:''}
      ${f.removed?`<small role="status">${safe(c.removedDates)}</small>`:''}
      ${f.earlier?.active && f.shortlist.length===3 && f.rows.length?'<small>'+safe(fullHelp)+'</small>':''}
      ${f.shortlist && !f.reviewing?`<small>${safe(f.shortlist.length===3?fullHelp:c.shortlistHint)}</small>`:''}
      ${f.rows.map(row=>{
        const day=f.weekdays?weekdayDate(row.date,lang,dateText(row.date)):dateText(row.date);
        const summary=f.reviewing?deadlineSummary(c,row)+' · '+suggestionTiming(row.date,followup.due,timing):
          c.tasks+' · '+row.count+' · '+recoveryLabel(row,followup,timing);
        const use=`<button type="button" data-free-date="${row.date}"
          class="button ${preferred===row.date?'primary':'outline'}" aria-pressed="${preferred===row.date}" ${draft?'disabled':''}>
          ${safe(c.use+' '+day)}<span>${safe(summary)}</span>
        </button>`;
        if (!f.shortlist) return use;
        const saved=f.shortlist.some(entry=>entry.date===row.date);
        const label=saved?c.removeDate:c.addDate;
        return `<div class="shortlist-row">
          ${f.reviewing && f.filteredOut.includes(row.date)?`<small>${safe(c.otherFilter)}</small>`:''}
          ${f.earlier?.active?`<strong class="earlier-difference">${safe(referenceDifference(row,f.earlier.base,c))}</strong>`:''}
          ${use}
          ${replacement('main',row.date) || `<button type="button" class="button quiet" data-shortlist="${row.date}" aria-pressed="${saved}"
            aria-label="${safe(label+' · '+day)}" ${!saved && f.shortlist.length===3?'disabled':''}>${safe(label)}</button>`}
        </div>`;
      }).join('')}
      ${(!f.reviewing || f.earlier?.active) && f.pages>1?`<div class="finder-pages">
        <button type="button" data-finder="back" class="button quiet" ${f.page===1?'disabled':''}>${safe(c.pageBack)}</button>
        <button type="button" data-finder="next" class="button quiet" ${f.page===f.pages?'disabled':''}>${safe(c.pageNext)}</button>
      </div>`:''}`:''}
  </div>`;
}

function preferredMarkup(state,lang,draft) {
  const {comparison:result,comparisonNotice:notice,followup:m,preferred}=state;
  if (!m.preferredDates || !m.dateRequest?.request || notice==='hidden') return '';
  const c=preferredCopy(lang),compare=m.dateRequest.suggestionCompare;
  const recovery=(m.dateRequest.elapsed || compare) && dateRequestCopy(lang);
  const action=compare?c.compareOffer:recovery?recovery.recover:c.compare;
  const button='<button type="button" class="button outline" data-compare-preferred>'+
    safe(result?c.refresh:action)+'</button>';
  if (!result) return (notice?'<small role="status">'+safe(c[notice])+'</small>':'')+
    (notice==='loading' || notice==='stale'?'':button);
  const rows=preferredRows(result,m,preferred,lang,dateText);
  return `<div class="preferred-dates" role="group" aria-label="${safe(action)}">
    ${compare?`<div role="status">${offerRows(result,m,lang,dateText).map(row=>
      '<strong>'+safe(row.title)+'</strong><span>'+safe(row.summary)+'</span>'+
      (row.note?'<small>'+safe(row.note)+'</small>':'')).join('')}</div>`:''}
    ${finderMarkup(state,lang,draft)}
    ${state.finder?.active?'':`<strong>${safe(compare?c.otherDays:recovery?recovery.recover:result.fresh?c.fresh:c.title)}</strong>
    <small>${safe(compare?c.alternatives:recovery?recovery.ranked:c.why)}</small>
    ${result.fresh?'<small>'+safe(c.exclusions)+'</small>':''}
    <div class="preferred-options">${result.suggestions.map(row=>
      `<button type="button" class="button ${preferred===row.date?'primary':'outline'}" data-use-date="${row.date}"
        aria-pressed="${preferred===row.date}" ${draft?'disabled':''}>
        ${safe(c.use+' '+dateText(row.date))}<span>${safe(c.tasks+' · '+row.count)}</span>
        ${recovery?'<span>'+safe(recoveryLabel(row,m,recovery))+'</span>':''}</button>`).join('')}</div>`}
    <div role="status">${rows.map(row=>'<strong>'+safe(row.title)+'</strong><span>'+safe(row.summary)+'</span>').join('')}</div>
    <small>${safe(c.scope)}</small><small>${safe(c.updated+' · '+dateText(result.asOf,'time'))}</small>
    ${button}
  </div>`;
}

function dateRequestMarkup(state,lang,comparisonGuide) {
  const {followup:m,preferred,picked,step,due,guide,comparison}=state;
  const c=dateRequestCopy(lang),item=m.dateRequest;
  if (!item) return m.dateRequestUnavailable?'<small role="status">'+safe(c.error)+'</small>':'';
  const draft=!!(picked || step || due);
  const preview=requestImpact(state,lang,dateText);
  const impact=preview?`<div class="request-impact" data-request-impact role="status">
    <strong>${safe(preview.title)}</strong>
    <small>${safe(preview.from)}</small><b>${safe(preview.to)}</b>
    <span>${safe(preview.timing)}</span>
    ${preview.workload?'<small>'+safe(preview.workload)+'</small><small>'+safe(preview.difference)+'</small>':''}
    ${preview.warning?'<strong>'+safe(preview.warning)+'</strong>':''}
  </div>`:'';
  const load=item.accept && guide?.days.find(row=>row.date===item.date);
  const option=alternativeOption(item,guide),g=deadlineCopy(lang);
  const recovery=item.suggest && guide?.best?recoveryOptions(item,guide.days,m.due):[];
  const chosen=item.suggest && preferred && guide?.days.find(day=>day.date===preferred);
  const button=(action,label,disabled=false)=>item[action]?
    `<button type="button" class="button ${['accept','request'].includes(action)?'primary':'outline'}"
      data-date-action="${action}" ${draft || disabled || state.comparisonNotice==='stale' || ((item.elapsed || item.requestImpact) && state.guideNotice==='stale')?'disabled':''}>${safe(label)}</button>`:'';
  return `<div class="deadline-guide date-request" role="group" aria-label="${safe(c.title)}">
    <h3>${safe(c.title)}</h3>
    ${item.state!=='none'?`<div role="status">
      <strong>${safe(dateRequestLabel(c,m,dateText))}</strong>
      <small>${safe(dateText(item.updated,'time'))}</small></div>`:''}
    ${item.timing?`<div role="status"><strong>${safe(reviewText(item.timing,c))}</strong>
      ${item.timing.reason?'<small>'+safe(item.keep?c.reviewTechnician:item.request?c.reviewFarmer:c.reviewAdmin)+'</small>':''}</div>`:''}
    ${item.elapsed?`<b>${safe(expiredText(item.elapsed,c))}</b>
      <strong>${safe(preferredCopy(lang).deadline+' · '+dateText(m.due))}</strong>
      <small>${safe(item.request?c.recoverFarmer:item.suggest?c.recoverTech:item.keep?c.keep:c.reviewAdmin)}</small>`:
      item.expired?'<b>'+safe(c.expired)+'</b>':''}
    ${(item.request && !item.alternative) || item.state==='pending'?'<small>'+safe(c.help)+'</small>':''}
    ${load?'<span>'+safe(deadlineSummary(deadlineCopy(lang),load))+'</span>':''}
    ${draft?'<small>'+safe(c.draft)+'</small>':''}
    ${item.previous?`<div class="date-offer" role="status">
      <strong>${safe(c.previous+' · '+dateText(item.previous.date))}</strong>
      <small>${safe(dateText(item.previous.declinedAt,'time'))}</small>
      <small>${safe(item.previous.date===item.date?(item.request?c.mineAgain:c.changedMind):c.different)}</small>
    </div>`:''}
    ${item.reply?`<div class="date-offer" role="status">
      <small>${safe(c.pending+' · '+dateText(item.date))}</small>
      <strong>${safe((item.request?c.declinedByYou:c.declined)+' · '+dateText(item.reply.date))}</strong>
      <small>${safe(dateText(item.reply.declinedAt,'time'))}</small>
    </div>`:''}
    ${item.alternative?`<div class="date-offer" role="status">
      <small>${safe(c.pending+' · '+dateText(item.date))}</small>
      <strong>${safe(c.offered+' · '+dateText(item.alternative))}</strong>
      ${item.suggestionCompare?'<small>'+safe([item.alternative===m.today?c.today:'',
        suggestionTiming(item.alternative,m.due,c)].filter(Boolean).join(' · '))+'</small>':''}
      <small>${safe(item.alternative<m.today?c.passed:item.request?c.farmerOffer:c.offerHelp)}</small>
      ${item.request && item.choices.includes(item.alternative) && preferred!==item.alternative?
        '<button type="button" class="button outline" data-use-offer '+(draft?'disabled':'')+'>'+safe(c.useOffer)+'</button>':''}
      ${button('decline',c.decline,!!preferred)}
      ${item.decline && preferred?'<small>'+safe(c.clearOffer)+'</small>':''}
    </div>`:''}
    ${item.request?`<label class="field">${safe(c.date+(comparison?' ('+deadlineCopy(lang).tasks+')':''))}
      <select data-preferred ${draft?'disabled':''}><option value="">${safe(resolutionCopy(lang).date)}</option>
      ${item.choices.map(day=>`<option value="${day}" ${preferred===day?'selected':''}>${safe(preferredOption(comparison,day,dateText))}</option>`).join('')}
      </select></label>`:''}
    ${!item.suggest || !preferred?impact:''}
    ${button('request',item.withdraw?c.replace:c.request,!preferred)}
    ${button('withdraw',c.withdraw,!!preferred)}
    ${item.accept || item.keep ? `<div class="date-decisions">
      ${button('accept',c.accept,!!preferred)}${button('keep',c.keep,!!preferred)}
    </div>` : ''}
    ${comparisonGuide}
    ${preferredMarkup(state,lang,draft)}
    ${item.suggest?`<div class="date-offer" role="group" aria-label="${safe(c.alternative)}">
      <small>${safe(preferred?c.clearOffer:c.offerHelp)}</small>
      ${item.elapsed && !guide && !state.guideNotice?
        '<button type="button" class="button outline" data-compare>'+safe(c.recover)+'</button>':''}
      <label class="field">${safe(c.alternative+(guide?' ('+g.tasks+')':''))}
        <select data-alternative ${draft?'disabled':''}><option value="">${safe(resolutionCopy(lang).date)}</option>
          ${item.choices.map(day=>`<option value="${day}" ${preferred===day?'selected':''}>${safe(preferredOption(guide,day,dateText))}</option>`).join('')}
        </select></label>
      ${chosen?'<small role="status">'+safe(deadlineSummary(g,chosen))+'</small>':''}
      ${item.previous && preferred===item.previous.date?'<strong role="alert">'+safe(c.repeatWarning)+'</strong>':''}
      ${preferred?impact:''}
      ${button('suggest',c.suggest,!preferred)}
      ${finderMarkup(state,lang,draft)}
      ${!state.finder?.active && recovery.length?`<strong>${safe(c.recover)}</strong><small>${safe(c.ranked)}</small>
        <div class="preferred-options">${recovery.map(row=>
          `<button type="button" class="button ${preferred===row.date?'primary':'outline'}" data-recovery-date="${row.date}"
            aria-pressed="${preferred===row.date}" ${draft?'disabled':''}>
            ${safe(g.use+' '+dateText(row.date))}<span>${safe(g.tasks+' · '+row.count)}</span>
            <span>${safe(recoveryLabel(row,m,c))}</span></button>`).join('')}</div>`:''}
      ${!state.finder?.active && item.previous && option && preferred!==option.date?'<small>'+safe(c.skipPrevious)+'</small>':''}
      ${!state.finder?.active && option && preferred!==option.date?`<small>${safe(c.lightest)}</small>
        <button type="button" data-use-alternative class="button outline" ${draft?'disabled':''}>
          ${safe(g.use+' '+dateText(option.date)+' · '+g.tasks+' · '+option.count)}</button>`:''}
    </div>`:''}
  </div>`;
}

function followupMarkup(state,role) {
  const lang=getLanguage(),c=resolutionCopy(lang),g=deadlineCopy(lang);
  const {followup:m,followupNotice,step,due,picked}=state;
  if (!m) return followupNotice?'<small role="status">'+safe(c[followupNotice])+'</small>':'';
  const button=(key,enabled,primary=false)=>
    `<button class="button ${primary?'primary':'outline'}" type="button" data-resolution="${key}" ${enabled && !state.preferred?'':'disabled'}>${safe(c[key])}</button>`;
  return `<div class="visit-day"><h3>${safe(c.title)}</h3>
    <strong role="status">${safe(resolutionLabel(m,lang,dateText))}</strong>
    ${m.step?'<span>'+safe((m.stage==='reopened'?c.previous+' · ':'')+c[m.step])+'</span>':''}
    <small>${safe(dateText(m.updated,'time'))}</small>
    <small>${safe(m.resolve?c.reply:c.help)}</small>
    ${dateRequestMarkup(state,lang,m.dateRequest?.keep ? guideMarkup(state,g,role) : '')}
    ${m.report?button('report',!step && !due,true):''}
    ${!m.plan && !m.dateRequest?.keep?guideMarkup(state,g,role):''}
    ${m.plan?`<b>${safe(c.choose)}</b>
      <div class="visit-hours">${resolutionSteps.map(key=>
        `<button class="button ${step===key?'primary':'outline'}" type="button" data-step="${key}" ${state.preferred?'disabled':''} aria-pressed="${step===key}">${safe(c[key])}</button>`).join('')}</div>
      ${m.dateRequest?.keep?'':guideMarkup(state,g,role)}
      <label class="field">${safe(c.due+(state.guide?' ('+g.tasks+')':''))}<select data-deadline ${state.preferred?'disabled':''}>
        <option value="">${safe(c.date)}</option>
        ${m.dates.map((day,i)=>`<option value="${day}" ${due===day?'selected':''}>${safe(deadlineOption(state.guide,i,dateText(day)))}</option>`).join('')}
      </select></label>
      ${button('plan',!!resolutionRequest(m,'plan',step,due),true)}`:''}
    ${m.resolve?button('resolve',!picked,true):''}
    ${m.reopen?button('reopen',!picked):''}
  </div>`;
}

export function mountVisitFeedback(root,path,visit,role,life,lock) {
  const listen={signal:life};
  let state;
  const controller=feedbackController(visit,role,
    (signal,body,kind)=>api(path+'/'+kind,{signal,...(body?{method:'PUT',body}:{})}),
    next=>{state=next;draw();},lock);
  const button=(action,text,style='outline',attrs='')=>
    `<button class="button ${style}" type="button" data-feedback="${action}" ${attrs}>${safe(text)}</button>`;
  function draw() {
    if (!root.isConnected || life.aborted || !state) return;
    const c=feedbackCopy(getLanguage());
    const {model:m,picked,notice}=state;
    if (notice==='hidden') {root.remove();return;}
    const summary=m?.active?c.farmer+' · '+c[m.response]:c.empty;
    const status=m?.acknowledged?c.seen+' · '+dateText(m.acknowledged,'time'):c.pending;
    const body=m?`<strong role="status">${safe(summary)}</strong>
      ${m.active?'<small>'+safe(dateText(m.submitted,'time'))+'</small>':''}
      ${m.requested?'<b>'+safe(status)+'</b>'+(state.followup?'':'<small>'+safe(c.meaning)+'</small>'):''}
      ${followupMarkup(state,role)}
      ${m.choices.length?`<span>${safe(m.active?c.change:c.choose)}</span>
        <div class="visit-hours">${m.choices.map(key=>button(key,c[key==='follow_up'?'request':key],
          picked===key?'primary':'outline', 'aria-pressed="'+(picked===key)+'"'+(state.preferred?' disabled':''))).join('')}</div>
        ${button('send',c.send,'primary',picked?'':'disabled')}`:''}
      ${m.withdraw?button('withdraw',c.withdraw,'outline',picked || state.preferred?'disabled':''):''}
      ${m.acknowledge?button('acknowledge',c.acknowledge,'primary'):''}`:
      '<p role="status">'+safe(c[notice])+'</p>';
    root.innerHTML=`<h3>${safe(c.title)}</h3><small>${safe(c.help)}</small>${body}
      ${['loading','saving','stale'].includes(notice)?'':button('refresh',c.refresh,'quiet')}`;
  }
  root.onchange=event=>{
    if (event.target.matches('[data-task-limit]') && !root.disabled) {
      controller.changeFinder('limit',event.target.value);
      root.querySelector('[data-task-limit]')?.focus({preventScroll:true});return;
    }
    if (event.target.matches('[data-preferred],[data-alternative]') && !root.disabled) {
      controller.selectPreferred(event.target.value);
      root.querySelector('[data-preferred],[data-alternative]')?.focus({preventScroll:true});return;
    }
    if (!event.target.matches('[data-deadline]') || root.disabled) return;
    controller.selectDue(event.target.value);
    root.querySelector('[data-deadline]')?.focus({preventScroll:true});
  };
  root.onclick=async event=>{
    if (root.disabled) return;
    const pin=event.target.closest('[data-shortlist]');
    if (pin && !pin.disabled) {
      const value=pin.dataset.shortlist;
      controller.changeFinder('shortlist',value);
      const same=Array.from(root.querySelectorAll('[data-shortlist]')).find(el=>el.dataset.shortlist===value);
      (same || root.querySelector('[data-finder="review"],[data-free-date],[data-finder="toggle"]'))?.focus({preventScroll:true});
      return;
    }
    const filter=event.target.closest('[data-finder]');
    if (filter && !filter.disabled) {
      const action=filter.dataset.finder;
      controller.changeFinder(action);
      if (action==='backupNext' || action==='backupPrev') {
        root.querySelector('.backup-dates [role="status"] strong')?.focus();
        return;
      }
      if (action.startsWith('save-backup-')) {
        (root.querySelector('[data-finder="backups"]') || root.querySelector('[data-finder="checkSchedule"]'))?.focus();
        return;
      }
      if (action.startsWith('save-match-')) {
        root.querySelector('[data-finder="checkSchedule"]')?.focus();
        return;
      }
      if (action.startsWith('anchor-')) {
        root.querySelector('.date-reference [aria-pressed="true"]')?.focus();
        return;
      }
      if (action.startsWith('swap-') || action.startsWith('replace-') || ['cancelSwap','undoSwap'].includes(action)) {
        const next=action==='cancelSwap'?'[data-finder="'+filter.dataset.return+'"]':
          action==='undoSwap'?'[data-finder="review"]':action.startsWith('swap-')?'.shortlist-swap strong':'[data-finder="undoSwap"]';
        root.querySelector(next)?.focus();
        return;
      }
      const same=root.querySelector('[data-finder="'+action+'"]:not(:disabled)');
      const changed=action.startsWith('locate-') || action.startsWith('nearby-')?root.querySelector('[data-free-date][aria-pressed="true"]'):
        action.startsWith('adjust-')?root.querySelector('[data-finder="undoFilters"]'):
        action==='undoFilters'?root.querySelector('.selected-date-hint button,.filter-ideas button'):null;
      const paging=action==='browse-next' || action==='browse-back';
      const target=paging?root.querySelector('.nearby-option button'):same || changed;
      (target || root.querySelector('[data-free-date],[data-finder="toggle"]'))?.focus({preventScroll:!paging && !action.startsWith('nearby-')});
      return;
    }
    const match=event.target.closest('[data-free-date]');
    if (match && !match.disabled && state.finder?.rows.some(row=>row.date===match.dataset.freeDate)) {
      controller.selectPreferred(match.dataset.freeDate);
      root.querySelector('[data-preferred],[data-alternative]')?.focus();
      return;
    }
    const use=event.target.closest('[data-use-offer],[data-use-alternative]');
    if (use && !use.disabled) {
      const item=state.followup?.dateRequest;
      const day=item?.suggest?alternativeOption(item,state.guide)?.date:item?.alternative;
      if (day) controller.selectPreferred(day);
      root.querySelector('[data-preferred],[data-alternative]')?.focus();return;
    }
    const dateAction=event.target.closest('[data-date-action]');
    if (dateAction && !dateAction.disabled) {
      const action=dateAction.dataset.dateAction;
      const send=controller.prepareDateRequest(action);
      if (!send) return;
      const lang=getLanguage();
      const message=impactPrompt(state.followup,state.preferred,action,requestImpact(state,lang,dateText),lang,dateText);
      const label=dateAction.textContent;
      if (await confirmAction(label,message,label) && root.isConnected && !root.disabled) await send();
      return;
    }
    if (event.target.closest('[data-compare-preferred]')) {
      await controller.comparePreferred();
      if (root.isConnected && !life.aborted && document.activeElement===document.body)
        root.querySelector('[data-use-date],[data-compare-preferred]')?.focus({preventScroll:true});
      return;
    }
    const suggestion=event.target.closest('[data-use-date]');
    if (suggestion && !suggestion.disabled && state.comparison?.suggestions.some(d=>d.date===suggestion.dataset.useDate)) {
      controller.selectPreferred(suggestion.dataset.useDate);
      root.querySelector('[data-preferred]')?.focus();return;
    }
    const recovery=event.target.closest('[data-recovery-date]');
    if (recovery && !recovery.disabled && state.followup?.dateRequest?.suggest && state.guide?.best &&
        recoveryOptions(state.followup.dateRequest,state.guide.days,state.followup.due).some(row=>row.date===recovery.dataset.recoveryDate)) {
      controller.selectPreferred(recovery.dataset.recoveryDate);
      root.querySelector('[data-alternative]')?.focus();return;
    }
    if (event.target.closest('[data-compare]')) {
      await controller.compareDates();
      if (root.isConnected && !life.aborted && document.activeElement===document.body)
        (root.querySelector('[data-recovery-date]') || root.querySelector('[data-suggested],[data-compare]'))?.focus({preventScroll:true});
      return;
    }
    if (event.target.closest('[data-suggested]') && state.guide?.best) {
      controller.selectDue(state.guide.best.date);
      root.querySelector('[data-deadline]')?.focus();return;
    }
    const control=event.target.closest('[data-step],[data-resolution]');
    if (control) {
      if (root.disabled || control.disabled) return;
      const {step,resolution}=control.dataset;
      if (step) {
        controller.selectStep(step);
        root.querySelector('[data-step="'+step+'"]')?.focus({preventScroll:true});return;
      }
      const send=controller.prepareFollowup(resolution);
      if (!send) return;
      const c=resolutionCopy(getLanguage());
      const message=resolutionPrompt(c,resolution,state.followup,state.step,state.due,dateText);
      if (await confirmAction(c[resolution],message,c[resolution]) && root.isConnected && !root.disabled) await send();
      return;
    }
    const target=event.target.closest('[data-feedback]');
    if (!target || target.disabled || root.disabled) return;
    const action=target.dataset.feedback;
    if (action==='refresh') return controller.refresh();
    if (state.model?.choices.includes(action)) {
      controller.choose(action);
      root.querySelector('[data-feedback="'+action+'"]')?.focus({preventScroll:true});return;
    }
    const send=controller.prepare(action);
    if (!send) return;
    const c=feedbackCopy(getLanguage());
    const message=action==='send'?c[state.picked]+' · '+c.confirm:action==='acknowledge'?c.meaning:c.confirm;
    if (await confirmAction(c[action],message,c[action]) && root.isConnected && !root.disabled) await send();
  };
  const refresh=()=>{if (root.isConnected && !document.hidden) void controller.refresh();};
  window.addEventListener('cropwatch:language',draw,listen);
  document.addEventListener('visibilitychange',refresh,listen);
  window.addEventListener('pageshow',e=>{if (e.persisted) refresh();},listen);
  life.addEventListener('abort',controller.dispose,{once:true});
  void controller.refresh();
}
