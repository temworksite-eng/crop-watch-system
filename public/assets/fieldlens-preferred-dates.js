import { deadlineData, deadlineCopy, deadlineSummary } from './fieldlens-deadline-guide.js';
import { weekdayId, weekdayName, weekdayDate, dateRequestPrompt, suggestionTiming, dateRequestCopy, recoveryOptions, rankDates } from './fieldlens-date-request.js';

// Farmer-only projection. Phase 38's single-day farmer response stays unchanged.
export function preferredData(data) {
  const snapshot=deadlineData(data,'farmer',true);
  const {due,requestRevision}=data || {};
  if (!snapshot || !Number.isInteger(requestRevision) || requestRevision<0 || requestRevision>2147483647 ||
      typeof due!=='string' || !/^\d{4}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) ||
      new Date(due).toISOString().slice(0,10)!==due) return null;
  return {...snapshot,due,requestRevision};
}

export function preferredModel(data,plan) {
  const result=preferredData(data);
  if (!result) throw new Error('Invalid farmer schedule.');
  const item=plan?.dateRequest;
  if (!plan?.preferredDates || !item?.request || item.revision!==result.requestRevision ||
      ['due','today','visitRevision','feedbackRevision','revision'].some(key=>plan[key]!==result[key])) return null;
  const days=result.days.map(d=>({...d,count:d.confirmed+d.proposed+d.plans+d.followups}));
  // Keep the picker chronological. Rank only dates allowed by the Phase 39 form.
  const skipped=item.suggestionCompare?[item.date,item.alternative]:
    item.freshDates && item.reply?[item.date,item.reply.date]:[];
  const options=days.filter(day=>item.choices.includes(day.date) && !skipped.includes(day.date));
  const suggestions=item.elapsed?recoveryOptions(item,days,plan.due):
    item.suggestionCompare?rankDates(options,plan.due):
    options.slice().sort((a,b)=>a.count-b.count ||
    Math.abs(Date.parse(a.date)-Date.parse(plan.due))-Math.abs(Date.parse(b.date)-Date.parse(plan.due)) ||
    Date.parse(a.date)-Date.parse(b.date)).slice(0,3);
  return {days,suggestions,asOf:result.asOf,fresh:!!item.freshDates && !!item.reply};
}

const labels={
  find:['Dates without visits','Mga petsang walang pagbisita','Mga petsa nga walay pagbisita'],
  earlier:['Before deadline only','Bago ang takda lang','Sa dili pa ang takda lang'],
  matches:['Matching dates','Mga tugmang petsa','Mga petsang angay'],
  pageBack:['Previous dates','Mga nakaraang opsyon','Miaging mga kapilian'],
  pageNext:['More dates','Iba pang opsyon','Dugang mga kapilian'],
  shortlistHint:['Shortlist up to three dates across pages and filters. Only you can see them. Closing the finder clears the list.',
    'Pumili ng hanggang tatlong petsa sa mga pahina at filter. Ikaw lang ang makakakita. Mawawala ang listahan kapag isinara ang paghahanap.',
    'Pili og hangtod tulo ka petsa sa mga pahina ug filter. Ikaw ra ang makakita. Mawala ang lista kon sirad-an ang pagpangita.'],
  findEarlier:['Find earlier dates','Maghanap ng mas maagang petsa','Pangita og mas sayong petsa'],
  findLighter:['Find lighter dates','Maghanap ng petsang mas kaunti ang gawain','Pangita og petsa nga mas gamay ang buluhaton'],
  searchHelp:['Earlier dates have no extra tasks. Lighter dates have fewer tasks and can be later.',
    'Walang dagdag na gawain sa mas maagang petsa. Maaaring mas huli ang petsang mas kaunti ang gawain.',
    'Walay dugang nga buluhaton sa mas sayong petsa. Mahimong mas ulahi ang petsa nga mas gamay ang buluhaton.'],
  lightHelp:['Fewer tasks than your reference. Dates before the deadline come first, then the lightest days. Your filters still apply.',
    'Mas kaunti ang gawain kaysa sa batayan. Mauuna ang mga petsa bago ang takda, saka ang may pinakakaunting gawain. Gamit pa rin ang mga filter mo.',
    'Mas gamay ang buluhaton kaysa sa basihan. Una ang mga petsa sa wala pa ang takda, dayon ang may pinakagamay nga buluhaton. Gigamit gihapon ang imong mga filter.'],
  noLighter:['No other matching date has fewer tasks. Try a busier reference or adjust your filters.',
    'Walang ibang tugmang petsa na mas kaunti ang gawain. Pumili ng batayang mas maraming gawain o baguhin ang mga filter.',
    'Walay laing tukmang petsa nga mas gamay ang buluhaton. Pagpili og basihan nga mas daghan ang buluhaton o usba ang mga filter.'],
  zeroTasks:['Your reference already has zero tasks. Choose another reference or look for earlier dates.',
    'Walang gawain sa batayang petsa. Pumili ng ibang batayan o maghanap ng mas maagang petsa.',
    'Walay buluhaton sa petsang basihan. Pagpili og laing basihan o pangita og mas sayong petsa.'],
  backToList:['Back to shortlist','Bumalik sa listahan','Balik sa lista'],
  earlyHelp:['Other dates before your reference with no extra tasks. Your filters still apply. Earliest first.',
    'Ibang petsa bago ang batayan na walang dagdag na gawain. Gamit pa rin ang mga filter mo. Pinakamaaga muna.',
    'Ubang petsa sa wala pa ang basihan nga walay dugang nga buluhaton. Gigamit gihapon ang imong mga filter. Labing sayo una.'],
  noEarlier:['No other date fits. Try a later reference or go back to matches and adjust your filters.',
    'Walang ibang tugmang petsa. Pumili ng mas huling batayan o bumalik sa mga tugma at baguhin ang mga filter.',
    'Walay laing petsa nga mohaom. Pili og mas ulahi nga basihan o balik sa mga tugma ug usba ang imong mga filter.'],
  referenceTitle:['Compare against a date','Ihambing sa isang petsa','Itandi sa usa ka petsa'],
  referenceHint:['Tap a date to compare your other options. Tap it again to clear. Your request stays unchanged.',
    'Pumili ng petsa para ihambing ang iba. Pindutin ulit para alisin. Hindi magbabago ang kahilingan mo.',
    'Pili og petsa aron itandi ang uban. Pislita pag-usab aron tangtangon. Dili mausab ang imong hangyo.'],
  referenceLabel:['Reference date','Batayang petsa','Basihang petsa'],
  soonerOne:['1 day earlier','1 araw na mas maaga','1 ka adlaw nga mas sayo'],
  soonerMany:['{n} days earlier','{n} araw na mas maaga','{n} ka adlaw nga mas sayo'],
  laterOne:['1 day later','1 araw na mas huli','1 ka adlaw nga mas ulahi'],
  laterMany:['{n} days later','{n} araw na mas huli','{n} ka adlaw nga mas ulahi'],
  equalTasks:['Same task count','Parehong bilang ng gawain','Parehong gidaghanon sa buluhaton'],
  extraOne:['1 more task','1 dagdag na gawain','1 ka dugang nga buluhaton'],
  extraMany:['{n} more tasks','{n} dagdag na gawain','{n} ka dugang nga buluhaton'],
  fewerOne:['1 fewer task','1 bawas na gawain','1 ka buluhaton nga mas gamay'],
  fewerMany:['{n} fewer tasks','{n} bawas na gawain','{n} ka buluhaton nga mas gamay'],
  addDate:['Shortlist','Idagdag sa listahan','Idugang sa lista'],
  removeDate:['Remove','Alisin','Kuhaa'],
  reviewDates:['Compare dates','Ihambing ang pinili','Itandi ang gipili'],
  browseDates:['Back to matches','Bumalik sa mga tugma','Balik sa mga tugma'],
  clearDates:['Clear shortlist','I-clear ang listahan','Hawani ang lista'],
  priorityTitle:['Shortlist priorities','Mga priyoridad sa listahan','Mga prayoridad sa lista'],
  soonest:['Earliest date','Pinakamaaga','Pinakasayo'],
  lightest:['Fewest tasks','Pinakakaunting gawain','Pinakagamay nga buluhaton'],
  nearest:['Closest to deadline','Pinakamalapit sa takdang petsa','Pinakaduol sa takdang petsa'],
  priorityPool:['Matching saved dates','Tugmang mga petsang na-save','Mga petsang gitipigan nga motakdo'],
  priorityEarly:['Dates before the deadline come first.','Uunahin ang mga petsa bago ang takdang petsa.','Unahon ang mga petsa sa wala pa ang takdang petsa.'],
  priorityLate:['All matching dates are past the deadline.','Lampas sa takdang petsa ang lahat ng tugma.','Lapas sa takdang petsa ang tanang tugma.'],
  priorityNone:['No saved dates match. Go back to matches to adjust your filters.',
    'Walang tugma sa mga na-save. Bumalik sa mga tugma para baguhin ang mga filter.',
    'Walay gitipigan nga motakdo. Balik sa mga tugma aron usbon ang mga filter.'],
  priorityTie:['Same task count. The earlier date wins the tie.','Pareho ang dami ng gawain. Inuna ang mas maagang petsa.','Pareho ang gidaghanon sa buluhaton. Giuna ang mas sayo nga petsa.'],
  backups:['Show backup dates','Ipakita ang ibang petsa','Ipakita ang ubang petsa'],
  hideBackups:['Hide backup dates','Itago ang ibang petsa','Tagoa ang ubang petsa'],
  backupDate:['Backup date','Alternatibong petsa','Alternatibong petsa'],
  backupPrev:['Previous backup','Nakaraan','Miagi'],
  backupNext:['Next backup','Susunod','Sunod'],
  backupNone:['No other unsaved dates match your filters.',
    'Wala nang ibang petsang hindi pa na-save na tugma sa mga filter.',
    'Wala nay laing petsa nga wala pa gitipigan nga motakdo sa mga filter.'],
  backupDelta:['Compared with the best match','Kumpara sa pinakaangkop na petsa','Itandi sa labing angay nga petsa'],
  backupHelp:['Unsaved dates in priority order. Dates before the deadline come first.',
    'Mga petsang hindi pa na-save ayon sa priyoridad. Nauuna ang mga petsa bago ang takdang petsa.',
    'Mga petsa nga wala pa gitipigan sumala sa prayoridad. Unahon ang mga petsa sa wala pa ang takdang petsa.'],
  checkSchedule:['Check all matching dates','Suriin ang lahat ng tugmang petsa','Susiha ang tanang petsang motakdo'],
  hideSchedule:['Hide schedule comparison','Itago ang paghahambing sa iskedyul','Tagoa ang pagtandi sa iskedyul'],
  scheduleCount:['Matching dates in 31 days','Mga tugmang petsa sa loob ng 31 araw','Mga petsang motakdo sulod sa 31 ka adlaw'],
  scheduleSaved:['Your shortlist already has the best match for this priority.',
    'Nasa listahan mo na ang pinakaangkop na petsa para sa priyoridad na ito.',
    'Naa na sa imong lista ang labing angay nga petsa alang niini nga prayoridad.'],
  scheduleBest:['Best match across all dates','Pinakaangkop sa lahat ng petsa','Labing angay sa tanang petsa'],
  savedPick:['Compared with your shortlist pick','Kung ihahambing sa napili sa listahan','Itandi sa napili sa lista'],
  savedLate:['All matching saved dates are past the deadline.',
    'Lampas sa takdang petsa ang lahat ng tugmang petsang na-save.',
    'Lapas sa takdang petsa ang tanang gitipigan nga petsa nga motakdo.'],
  savedNone:['No saved dates match these filters.','Walang na-save na petsang tugma sa mga filter.','Walay gitipigan nga petsa nga motakdo sa mga filter.'],
  prioritySet:['Set as reference','Gawing batayan','Himoang basihanan'],
  swapFull:['Your shortlist is full. Replace a date to save another.',
    'Puno na ang listahan. Palitan ang isang petsa para makapagdagdag.',
    'Puno na ang lista. Ilisi ang usa ka petsa aron makadugang.'],
  swapOpen:['Add by replacing','Idagdag sa pamamagitan ng pagpapalit','Idugang pinaagi sa pag-ilis'],
  swapTitle:['Add to shortlist','Idagdag sa listahan','Idugang sa lista'],
  swapHelp:['Choose a date to remove. Differences show how the new date compares with each saved date. Your draft stays unchanged.',
    'Piliin ang aalisin. Inihahambing ang bagong petsa sa bawat nasa listahan. Hindi magbabago ang draft mo.',
    'Pilia ang tangtangon. Gitandi ang bag-ong petsa sa matag petsa sa lista. Dili mausab ang imong draft.'],
  swapReference:['Replacing the reference clears it.','Maaalis ang batayang petsa kapag pinalitan.','Mawala ang basihang petsa kon ilisan.'],
  swapReplace:['Replace','Palitan','Ilisi'],
  swapCancel:['Cancel replacement','Kanselahin ang pagpapalit','Kanselaha ang pag-ilis'],
  swapUndo:['Undo replacement','Ibalik ang pinalitang petsa','Ibalik ang giilisang petsa'],
  swapDone:['Shortlist updated','Na-update ang listahan','Na-update ang lista'],
  fullList:['Remove a date to add another.','Mag-alis ng petsa para makapagdagdag.','Kuhaa ang usa ka petsa aron makadugang.'],
  otherFilter:['Outside current filters','Labas sa mga filter','Gawas sa mga filter'],
  removedDates:['Your schedule changed. Dates that no longer qualify were removed.',
    'Nagbago ang iskedyul mo. Inalis ang mga petsang hindi na puwede.',
    'Nausab ang imong iskedyul. Gikuha ang mga petsa nga dili na pwede.'],
  closest:['Closest matching dates','Mga pinakamalapit na tugmang petsa','Labing duol nga mga petsang angay'],
  closestPair:['Closest','Pinakamalapit','Labing duol'],
  nearEarlier:['Earlier','Mas maaga','Mas sayo'],
  nearLater:['Later','Mas huli','Mas ulahi'],
  browseHelp:['Browse matches before or after your selection, nearest first. Shortlist up to three without changing your pick.',
    'Tingnan ang mga tugma bago o pagkatapos ng pinili mo, pinakamalapit muna. Maglista ng hanggang tatlo nang hindi binabago ang pinili mo.',
    'Tan-awa ang mga tugma sa wala pa o human sa imong gipili, labing duol una. Ilista ang hangtod tulo nga dili mausab ang imong gipili.'],
  nearNext:['More nearby dates','Iba pang malapit na petsa','Ubang duol nga petsa'],
  nearBack:['Previous nearby dates','Mga naunang malapit na petsa','Miaging duol nga mga petsa'],
  closestHelp:['Nearest match on each side of your selection, using your filters. Choosing a date only updates the draft.',
    'Pinakamalapit na tugma bago at pagkatapos ng pinili mo, ayon sa mga filter. Draft lang ang mababago kapag pumili ka.',
    'Labing duol nga tugma sa wala pa ug human sa imong gipili, sumala sa mga filter. Ang draft ra ang mausab kon mopili ka.'],
  noneBefore:['No earlier match','Walang mas maagang tugma','Walay mas sayong tugma'],
  noneAfter:['No later match','Walang mas huling tugma','Walay mas ulahing tugma'],
  noOtherMatch:['No other match in these 31 days. Check your filters or choose another date.',
    'Walang ibang tugma sa 31 araw na ito. Suriin ang mga filter o pumili ng ibang petsa.',
    'Walay laing tugma niining 31 ka adlaw. Susiha ang mga filter o pagpili og laing petsa.'],
  showSelected:['Find my selected date','Hanapin ang pinili kong petsa','Pangitaa ang akong gipiling petsa'],
  adjustSelected:['Adjust filters and show date','Baguhin ang mga filter at ipakita ang petsa','Usba ang mga filter ug ipakita ang petsa'],
  resultPage:['Page {page} of {pages}','Pahina {page} sa {pages}','Panid {page} sa {pages}'],
  visitExcluded:['Dates with visits stay out of these results. Your choice is unchanged.',
    'Hindi kasama rito ang mga petsang may pagbisita. Hindi nagbago ang pinili mo.',
    'Dili apil dinhi ang mga petsa nga adunay pagbisita. Wala mausab ang imong gipili.'],
  requestExcluded:['The finder skips dates already used in this request or a previous response. Your choice is unchanged.',
    'Hindi kasama ang mga petsang nagamit sa kahilingang ito o sa dating tugon. Hindi nagbago ang pinili mo.',
    'Dili apil ang mga petsa nga gigamit sa hangyo o sa miaging tubag. Wala mausab ang imong gipili.'],
  filterIdeas:['Filter suggestions','Mga mungkahing filter','Mga sugyot nga filter'],
  filterHelp:['Choose a change to see matching dates. Your selected date and deadline stay the same.',
    'Pumili ng pagbabago para makita ang mga tugmang petsa. Hindi magbabago ang pinili mong petsa at ang takda.',
    'Pagpili og kausaban aron makita ang mga petsa nga mohaom. Dili mausab ang imong gipiling petsa ug ang takda.'],
  addWeekday:['Add {day}','Idagdag ang {day}','Idugang ang {day}'],
  raiseLimit:['Raise task limit to {n}','Itaas ang limitasyon sa {n} gawain','Ipataas ang limitasyon sa {n} ka buluhaton'],
  allowLater:['Include dates after the deadline','Isama ang mga petsa pagkatapos ng takda','Ilakip ang mga petsa human sa takda'],
  undoFilters:['Undo filter changes','Ibalik ang dating mga filter','Ibalik ang miaging mga filter'],
  maxTasks:['Maximum other tasks','Pinakamaraming iba pang gawain','Kinadaghanang ubang buluhaton'],
  unlimited:['No limit','Walang limitasyon','Walay limitasyon'],
  oneDate:['1 date','1 petsa','1 ka petsa'],
  dateCount:['{n} dates','{n} petsa','{n} ka petsa'],
  noUnderLimit:['No matching day is within your task limit. Raise it or choose No limit.',
    'Walang tugmang araw sa limitasyon mo sa gawain. Itaas ito o piliin ang Walang limitasyon.',
    'Walay adlaw nga mohaom sa imong limitasyon sa buluhaton. Ipataas kini o pilia ang Walay limitasyon.'],
  weekdays:['Preferred weekdays','Mga gustong araw','Mga gustong adlaw'],
  anyDay:['Any day','Kahit anong araw','Bisan unsang adlaw'],
  weekHint:['Choose one or more days. Counts show matching dates on your schedule only.',
    'Pumili ng isa o higit pang araw. Bilang lang ito ng tugmang petsa sa iyong iskedyul.',
    'Pili og usa o daghang adlaw. Ihap lang kini sa mga petsa nga mohaom sa imong iskedyul.'],
  noWeekdays:['No dates match those weekdays. Try another day or choose Any day.',
    'Walang petsang tugma sa mga araw na ito. Subukan ang ibang araw o piliin ang Kahit anong araw.',
    'Walay petsa nga mohaom nianang mga adlawa. Sulayi ang laing adlaw o pilia ang Bisan unsang adlaw.'],
  matchHelp:['No confirmed or proposed visits on your CropWatch schedule. Days before the deadline come first, then fewer other tasks and earlier dates.',
    'Walang kumpirmado o mungkahing pagbisita sa iskedyul mo sa CropWatch. Una ang bago ang takda, saka ang mas kaunting gawain at mas maagang petsa.',
    'Walay gikumpirma o gisugyot nga pagbisita sa imong iskedyul sa CropWatch. Una ang sa dili pa ang takda, dayon ang mas gamay og buluhaton ug mas sayo nga petsa.'],
  noEarly:['No matching dates before the deadline. Turn off this filter to include later days.',
    'Walang tugma bago ang takda. Alisin ang filter para isama ang mga susunod na araw.',
    'Walay angay sa dili pa ang takda. Tangtanga ang filter aron maapil ang sunod nga mga adlaw.'],
  noMatches:['No matches in these 31 days. You can still choose a date manually.',
    'Walang tugma sa 31 araw na ito. Maaari ka pa ring pumili ng petsa.',
    'Walay angay niining 31 ka adlaw. Makapili gihapon ka og petsa.'],
  outsideFilter:['Your selected date is outside this filter. Your choice is unchanged.',
    'Hindi sakop ng filter ang pinili mong petsa. Hindi nagbago ang pinili mo.',
    'Wala sa filter ang imong gipiling petsa. Wala mausab ang imong gipili.'],
  approval:['If approved','Kung aaprubahan','Kon aprobahan'],
  proposal:['If requested and approved','Kung hihilingin at aaprubahan','Kon hangyoon ug aprobahan'],
  move:['New deadline','Bagong takda','Bag-ong takda'],
  workload:['Your other tasks','Iba mo pang gawain','Uban nimong buluhaton'],
  visitCheck:['You have a visit on this date. Check the time before deciding.',
    'May pagbisita ka sa petsang ito. Suriin ang oras bago magpasya.',
    'May pagbisita ka niining petsaha. Susiha ang oras una mohukom.'],
  proposalCheck:['A visit is proposed for this date. Check your availability.',
    'May mungkahing pagbisita sa petsang ito. Tingnan kung puwede ka.',
    'May gisugyot nga pagbisita niining petsaha. Susiha kon bakante ka.'],
  approveChange:['Approving moves the official deadline.','Babaguhin ng pag-apruba ang takda.','Mausab ang takda kon aprobahan.'],
  compareOffer:['Compare suggested date','Ihambing ang mungkahing petsa','Itandi ang gisugyot nga petsa'],
  otherDays:['Other dates','Iba pang petsa','Ubang petsa'],
  alternatives:['Other dates before the deadline come first, then fewer tasks and earlier days. You can still choose manually.',
    'Una ang bago ang takda, saka ang may mas kaunting gawain at mas maagang petsa. Maaari ka pa ring pumili.',
    'Una ang sa dili pa ang takda, dayon ang mas gamay og buluhaton ug mas sayo nga petsa. Makapili gihapon ka.'],
  sameLoad:['Same number of tasks as on the due date','Pareho ang bilang ng gawain sa takdang petsa','Pareho ang gidaghanon sa buluhaton sa takdang petsa'],
  oneMore:['1 more task than on the due date','1 gawain ang dagdag kumpara sa takdang petsa','1 ka buluhaton ang labaw kay sa takdang petsa'],
  oneFewer:['1 fewer task than on the due date','1 gawain ang bawas kumpara sa takdang petsa','1 ka buluhaton ang kulang kay sa takdang petsa'],
  more:['{n} more tasks than on the due date','{n} gawain ang dagdag kumpara sa takdang petsa','{n} ka buluhaton ang labaw kay sa takdang petsa'],
  fewer:['{n} fewer tasks than on the due date','{n} gawain ang bawas kumpara sa takdang petsa','{n} ka buluhaton ang kulang kay sa takdang petsa'],
  outside:['Outside the 31-day schedule','Wala sa 31 araw na iskedyul','Gawas sa 31 ka adlaw nga iskedyul'],
  compare:['Compare my dates','Ihambing ang mga petsa ko','Itandi ang akong mga petsa'],
  fresh:['Other dates to consider','Iba pang petsang mapagpipilian','Ubang petsa nga kapilian'],
  exclusions:['These suggestions skip your last request and the date you declined. You can still choose either manually if eligible.',
    'Hindi kasama ang huli mong hiniling at ang tinanggihan mo. Maaari mo pa ring piliin ang mga ito kung puwede pa.',
    'Wala giapil ang ulahi nimong gihangyo ug ang imong gibalibaran. Mahimo gihapon nimong pilion kini kon pwede pa.'],
  title:['Suggested dates','Mga mungkahing petsa','Mga gisugyot nga petsa'],
  why:['Fewest other tasks over the next 31 days, starting today. Ties favor dates closest to the deadline, then earlier dates.',
    'Pinakakaunting ibang gawain sa 31 araw mula ngayon. Kung tabla, uunahin ang malapit sa takdang petsa, saka ang mas maaga.',
    'Pinakagamay og ubang buluhaton sa 31 ka adlaw sugod karon. Kon patas, unahon ang duol sa takdang petsa, dayon ang mas sayo.'],
  scope:['Only your CropWatch tasks are counted. Check your availability before sending.',
    'Mga gawain mo lang sa CropWatch ang binilang. Tiyaking puwede ka bago ipadala.',
    'Imong mga buluhaton ra sa CropWatch ang giihap. Siguroha nga bakante ka una ipadala.'],
  deadline:['Official deadline','Takdang petsa','Takdang petsa'],
  error:['Could not compare dates. Retry or choose a date below.',
    'Hindi maihambing ang mga petsa. Subukang muli o pumili sa ibaba.',
    'Dili matandi ang mga petsa. Sulayi pag-usab o pagpili sa ubos.'],
};

export function preferredCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return {...deadlineCopy(lang),...Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]]))};
}

function loadDifference(c,due,offered) {
  const difference=due && offered?offered.count-due.count:null;
  return difference===null?'':difference===0?c.sameLoad:
    difference===1?c.oneMore:difference===-1?c.oneFewer:
    (difference>0?c.more:c.fewer).replace('{n}',String(Math.abs(difference)));
}

// The offer and deadline may fall outside the schedule. A missing workload
// is unknown, never zero. Both rows come from one farmer-only snapshot.
export function offerRows(result,plan,lang,date) {
  const item=plan?.dateRequest;
  if (!item?.suggestionCompare || !item.request || !result) return [];
  const c=preferredCopy(lang),copy=dateRequestCopy(lang);
  const due=result.days.find(d=>d.date===plan.due);
  const offered=result.days.find(d=>d.date===item.alternative);
  const note=loadDifference(c,due,offered);
  return [
    {title:c.deadline+' · '+date(plan.due),summary:due?deadlineSummary(c,due):c.outside,note:''},
    {title:copy.offered+' · '+date(item.alternative),summary:offered?deadlineSummary(c,offered):c.outside,note},
  ];
}

export function preferredRows(result,plan,selected,lang,date) {
  const c=preferredCopy(lang),item=plan.dateRequest;
  const targets=item.suggestionCompare?[[c.selected,selected]]:[[c.deadline,plan.due],[dateRequestCopy(lang).pending,item.state==='pending'?item.date:null],
    [c.selected,selected]];
  return targets.flatMap(([title,value])=>{
    const row=result.days.find(d=>d.date===value);
    return row?[{title:title+' · '+date(value),summary:deadlineSummary(c,row)}]:[];
  });
}

export function preferredOption(result,value,date) {
  const row=result?.days.find(day=>day.date===value);
  return date(value)+(row?' ('+row.count+')':'');
}

// Pending dates and unsent drafts share one preview. Never use a one-day
// staff lookup or a different person's counts as a private comparison.
export function requestImpact(state,lang,date) {
  const {followup:plan,preferred:selected,comparison,guide,guideNotice,comparisonNotice}=state;
  const item=plan?.dateRequest;
  if (!item?.requestImpact || comparisonNotice==='stale' || guideNotice==='stale') return null;
  const proposing=!!selected && item.suggest;
  if (selected ? (!(item.request || proposing) || !item.choices.includes(selected))
      : item.state!=='pending') return null;
  const target=selected || item.date;
  const c=preferredCopy(lang),timing=suggestionTiming(target,plan.due,dateRequestCopy(lang));
  if (!timing || target<plan.today || Date.parse(target)>Date.parse(plan.today)+30*86400000) return null;
  const rows=item.request?comparison?.days:item.keep && guide?.best?guide.days:null;
  const current=rows?.find(d=>d.date===plan.due);
  const next=rows?.find(d=>d.date===target);
  const calendar=day=>item.preferredWeekdays?weekdayDate(day,lang,date(day)):date(day);
  const warning=next?.confirmed?c.visitCheck:next?.proposed?c.proposalCheck:'';
  return {
    title:proposing?c.proposal:c.approval,
    from:c.deadline+' · '+calendar(plan.due),
    to:c.move+' · '+calendar(target),
    timing,
    workload:next?c.workload+' · '+(current?current.count+' → '+next.count:next.count):'',
    difference:next?(current?loadDifference(c,current,next):c.deadline+' · '+c.outside):'',
    warning,
  };
}

export function impactPrompt(plan,selected,action,preview,lang,date) {
  const c=dateRequestCopy(lang);
  const original=dateRequestPrompt(c,action,plan,selected,date);
  if (!preview || !['accept','request','suggest'].includes(action)) return original;
  const item=plan.dateRequest;
  return [
    action==='accept'?preferredCopy(lang).approveChange:preview.title,
    item.suggestionCompare && c.offered+' · '+date(item.alternative),
    selected && item.state==='pending' && c.pending+' · '+date(item.date),
    preview.from,preview.to+' · '+preview.timing,preview.workload,preview.warning,
    action==='suggest' && item.previous?.date===selected && c.repeatWarning,
    action==='suggest'?c.offerHelp:action==='request'?c.help:'',c.confirm,
  ].filter(Boolean).join('\n');
}

// Preserve the workload-ranked page for Use. Browse the same filtered rows
// by calendar distance from the pick, independently of ordinary result paging.
function nearbyMatches(base,matches,open,browseFilter) {
  if (!open) return {base,open,options:[]};
  const earlier=[],later=[];
  for (const [index,row] of matches.entries()) {
    if (row.date===base.date) continue;
    const page=Math.floor(index/3)+1;
    const key=['nearby',base.date,base.count,row.date,row.count,page].join('-');
    const prior=row.date<base.date;
    (prior?earlier:later).push({row,page,key,earlier:prior});
  }
  earlier.sort((a,b)=>b.row.date.localeCompare(a.row.date));
  later.sort((a,b)=>a.row.date.localeCompare(b.row.date));
  const pair=[earlier[0],later[0]].filter(Boolean);
  if (!browseFilter) return {base,open,options:pair};
  const side=browseFilter.nearSide==='earlier' && earlier.length?'earlier':
    browseFilter.nearSide==='later' && later.length?'later':'closest';
  const list=side==='earlier'?earlier:side==='later'?later:pair;
  const pages=Math.max(1,Math.ceil(list.length/3));
  const requested=Number.isSafeInteger(browseFilter.nearPage)?browseFilter.nearPage:1;
  const page=Math.max(1,Math.min(pages,requested));
  const browse={side,page,pages,earlier:earlier.length,later:later.length};
  return {base,open,browse,options:list.slice((page-1)*3,page*3)};
}

/**
 * @param {ReturnType<typeof visitFreeModel>} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 */
export function nearbyRows(finder,c,lang,date,due) {
  const near=finder?.nearby;
  if (!near || !due) return null;
  const day=row=>weekdayDate(row.date,lang,date(row.date));
  const timing=dateRequestCopy(lang);
  const b=near.browse;
  const rows=near.options.map(({row,key})=>({
    ...(b?{saved:finder.shortlist.some(s=>s.date===row.date),day:day(row)}:{}),
    key,...(finder.swap?{value:row.date}:{}),label:c.use+' '+day(row),
    difference:referenceDifference(row,near.base,c),
    detail:c.tasks+' · '+row.count+' · '+suggestionTiming(row.date,due,timing),
  }));
  const note=!rows.length?c.noOtherMatch:(b && b.side!=='closest') || rows.length===2?'':near.options[0].earlier?c.noneAfter:c.noneBefore;
  const browse=b && rows.length?{
    ...b,full:finder.shortlist.length===3,
    pageText:c.resultPage.replace('{page}',String(b.page)).replace('{pages}',String(b.pages)),
    modes:[{key:'closest',label:c.closestPair},{key:'earlier',label:c.nearEarlier+' · '+b.earlier},
      {key:'later',label:c.nearLater+' · '+b.later}].filter(m=>m.key==='closest'||b[m.key]),
  }:null;
  return {open:near.open,...(browse?{browse}:{}),title:c.selected+' · '+day(near.base)+' · '+c.tasks+' · '+near.base.count,rows,note};
}

function filterChanges(row,due,before,chosen,limit) {
  const day=weekdayId(row.date);
  const add=chosen.length && !chosen.includes(day)?day:null;
  const raise=limit!==null && row.count>limit?row.count:null;
  const later=before && row.date>due;
  return {add,raise,later,date:row.date,steps:Number(add!==null)+Number(raise!==null)+Number(later)};
}

function filterChangeLabel(add,raise,later,c,lang) {
  return [
    later && c.allowLater,
    add!==null && c.addWeekday.replace('{day}',weekdayName(add,lang)),
    raise!==null && c.raiseLimit.replace('{n}',String(raise)),
  ].filter(Boolean).join(' + ');
}

function adjustedFilters(before,chosen,limit,add,raise,later) {
  return {before:before && !later,weekdays:add===null?chosen:[...chosen,add],limit:raise ?? limit};
}

function matchesFilters(row,{before,weekdays,limit},due) {
  return (!before || row.date<due) && (!weekdays.length || weekdays.includes(weekdayId(row.date))) &&
    (limit===null || row.count<=limit);
}

// Resolve the current pick against this snapshot, even when other days match.
// Only display filters may change. The date picker and visit exclusions are independent.
function locateSelection(row,eligible,matches,due,before,chosen,limit,page) {
  if (!eligible.includes(row)) return {row};
  const {add,raise,later,steps}=filterChanges(row,due,before,chosen,limit);
  const next=steps?adjustedFilters(before,chosen,limit,add,raise,later):null;
  const list=next?rankDates(eligible.filter(d=>matchesFilters(d,next,due)),due,31):matches;
  const index=list.indexOf(row);
  if (index<0) return null;
  const target=Math.floor(index/3)+1;
  if (!steps && page===target) return null;
  const pages=Math.ceil(list.length/3);
  const key=['locate',row.date,add,raise,Number(later),target,pages].join('-');
  return {row,key,next,target,pages,add,raise,later};
}

/**
 * @param {ReturnType<typeof visitFreeModel>} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 */
export function selectedDateHint(finder,c,lang,date,due) {
  const link=finder?.locator;
  if (!link || !due) return null;
  const {row}=link;
  const title=c.selected+' · '+weekdayDate(row.date,lang,date(row.date));
  const timing=suggestionTiming(row.date,due,dateRequestCopy(lang));
  if (!link.key) {
    const detail=[row.confirmed && c.confirmed+' · '+row.confirmed,row.proposed && c.proposed+' · '+row.proposed,
      row.confirmed || row.proposed?c.visitExcluded:c.requestExcluded].filter(Boolean).join(' · ');
    return {title,detail,label:'',key:''};
  }
  const page=c.resultPage.replace('{page}',String(link.target)).replace('{pages}',String(link.pages));
  const change=filterChangeLabel(link.add,link.raise,link.later,c,lang);
  return {title,detail:[timing,change,page].filter(Boolean).join(' · '),
    key:link.key,label:link.next?c.adjustSelected:c.showSelected};
}

// Every proposal starts with a real candidate. Only these three filters may
// change. Visit, request, shortlist and reference exclusions are already applied.
function suggestFilters(pool,due,before,chosen,limit,earliestFirst) {
  const changes=pool.map(row=>filterChanges(row,due,before,chosen,limit)).sort((a,b)=>Number(a.later)-Number(b.later) || a.steps-b.steps ||
    (a.raise || 0)-(b.raise || 0) || a.date.localeCompare(b.date));

  const ideas=[];
  for (const {add,raise,later,steps} of changes) {
    // Skip duplicates and changes that go further than another working option.
    if (!steps || ideas.some(i=>(!i.later || later) && (i.add===null || i.add===add) &&
        (i.raise===null || (raise!==null && i.raise<=raise)))) continue;
    const next=adjustedFilters(before,chosen,limit,add,raise,later);
    const rows=pool.filter(row=>matchesFilters(row,next,due));
    const first=earliestFirst?rows.sort((a,b)=>a.date.localeCompare(b.date))[0]:rankDates(rows,due,1)[0];
    // An old button cannot apply a different proposal after a schedule refresh.
    const key=['adjust',add,raise,Number(later),first.date,rows.length].join('-');
    ideas.push({key,add,raise,later,next,first:first.date,count:rows.length});
    if (ideas.length===3) break;
  }
  return ideas;
}

/**
 * @param {ReturnType<typeof visitFreeModel>} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 * @returns {Array<{key:string,label:string,detail:string}>}
 */
export function filterSuggestionRows(finder,c,lang,date,due) {
  if (!due || !finder?.adjustments?.length) return [];
  const timing=dateRequestCopy(lang);
  return finder.adjustments.map(({key,add,raise,later,count,first})=>{
    const label=filterChangeLabel(add,raise,later,c,lang);
    const total=count===1?c.oneDate:c.dateCount.replace('{n}',String(count));
    return {key,label,detail:total+' · '+date(first)+' · '+suggestionTiming(first,due,timing)};
  });
}

// Filter a validated, private 31-day snapshot. The original picker remains
// chronological and is the only source of dates that can be submitted.
export function visitFreeModel(plan,comparison,guide,filter,selected) {
  const item=plan?.dateRequest;
  if (!item?.visitFreeDates) return null;
  const days=item.request?comparison?.days:item.suggest && guide?.best?guide.days:null;
  if (!Array.isArray(days) || days.length!==31) return null;
  const excluded=[plan.due,item.previous?.date,item.alternative,item.reply?.date];
  if (item.alternative || item.reply || item.state==='pending') excluded.push(item.date);
  const eligible=days.filter(d=>d.confirmed===0 && d.proposed===0 &&
    item.choices.includes(d.date) && !excluded.includes(d.date));
  const before=!!filter?.before;
  const inRange=eligible.filter(d=>!before || d.date<plan.due);
  const chosen=item.preferredWeekdays && Array.isArray(filter?.weekdays)?filter.weekdays:[];
  // Each count previews its own filter while respecting the other two.
  const byDay=inRange.filter(d=>!chosen.length || chosen.includes(weekdayId(d.date)));
  const limit=item.dateTaskLimit && Number.isSafeInteger(filter?.limit) && filter.limit>=0?filter.limit:null;
  const withinLimit=d=>limit===null || d.count<=limit;
  const weekdays=item.preferredWeekdays?[1,2,3,4,5,6,0].map(id=>({
    id,selected:chosen.includes(id),count:inRange.filter(d=>withinLimit(d) && weekdayId(d.date)===id).length,
  })):null;
  const matches=rankDates(byDay.filter(withinLimit),plan.due,31);
  // Retain the chosen ceiling even when the refreshed workload no longer includes it.
  let taskLimit;
  if (item.dateTaskLimit) {
    const values=new Set([0,1,2,...eligible.map(d=>d.count)]);
    if (limit!==null) values.add(limit);
    taskLimit={value:limit===null?'':String(limit),empty:!!byDay.length && !matches.length,
      options:[{value:'',count:byDay.length},...[...values].sort((a,b)=>a-b).map(n=>({
        value:String(n),count:byDay.filter(d=>d.count<=n).length,
      }))]};
  }
  // Keep only date keys in the open form. Rebuild workloads from the current
  // private schedule, independently of the page and the active filters.
  const saved=Array.isArray(filter?.saved)?filter.saved:[];
  const shortlist=item.dateShortlist?rankDates(eligible.filter(d=>saved.includes(d.date)),plan.due,3):null;
  const reviewing=!!(shortlist?.length && filter?.reviewing);
  const canCompare=item.dateReference && shortlist?.length>=2;
  const reference=canCompare && shortlist.find(row=>row.date===filter?.reference);
  // Scan all filtered dates, including other pages. Do not overwrite the
  // original page, picker, reference or deadline when exploring alternatives.
  const earlier=reviewing && reference && item.earlierDates;
  const searching=!!(earlier && filter?.earlierPage && (!filter.lighter || item.lighterDates));
  const lighter=searching && !!filter.lighter;
  const inSearch=row=>!saved.includes(row.date) && (lighter
    ? row.count<reference.count
    : row.date<reference.date && row.count<=reference.count);
  let options=matches;
  if (searching) {
    // Lighter dates retain the deadline-first ranking across the whole schedule.
    options=matches.filter(inSearch);
    if (!lighter) options.sort((a,b)=>a.date.localeCompare(b.date));
  }
  const canAdjust=item.filterSuggestions && filter && (!reviewing || searching);
  const adjustments=canAdjust && !options.length
    ? suggestFilters(searching?eligible.filter(inSearch):eligible,plan.due,before,chosen,limit,searching && !lighter)
    : [];
  const pages=Math.max(1,Math.ceil(options.length/3));
  const page=Math.min((searching?filter.earlierPage:filter?.page) || 1,pages);
  const pick=item.locateDate && filter && !reviewing && selected && item.choices.includes(selected)
    ? days.find(d=>d.date===selected):null;
  const locator=pick && locateSelection(pick,eligible,matches,plan.due,before,chosen,limit,page);
  const rows=reviewing && !searching?shortlist:filter?options.slice((page-1)*3,page*3):[];
  const nearby=pick && item.nearbyDates?nearbyMatches(pick,matches,filter.nearby===pick.date,item.browseNearby && shortlist?filter:null):null;
  const priority=reviewing && canCompare && !searching && item.shortlistPriority
    ? prioritize(shortlist.filter(row=>matches.includes(row)),plan.due,filter.priority):null;
  const schedule=priority && item.schedulePriority && matches.length
    ? compareSchedule(priority,matches,shortlist,plan.due,filter.checkSchedule):null;
  const backups=item.backupDates && schedule?.best
    ? backupDates(schedule.best,matches,shortlist,plan.due,filter.backupPage):null;
  const swap=filter && item.shortlistSwap && shortlist?.length===3
    ? shortlistOptions(rows,nearby,shortlist,filter,eligible,schedule,backups):null;
  return {active:!!filter,before,page,pages,total:matches.length,available:eligible.length,
    ...(priority?{priority}:{}),...(schedule?{schedule}:{}),...(backups?{backups}:{}),
    ...(locator?{locator}:{}),
    ...(nearby?{nearby}:{}),...(swap?{swap}:{}),
    ...(canAdjust?{adjustments,canUndo:!!filter.undo}:{}),
    ...(taskLimit?{taskLimit}:{}),
    ...(earlier?{earlier:{active:searching,...(item.lighterDates?{lighter}:{}),base:reference,total:searching?options.length:0}}:{}),
    ...(canCompare?{reference:reference?.date || ''}:{}),
    ...(shortlist?{shortlist,reviewing,removed:!!filter?.removed,
      filteredOut:shortlist.filter(row=>!matches.includes(row)).map(row=>row.date)}:{}),
    ...(weekdays?{weekdays,noWeekdays:!!chosen.length && !!inRange.length && !byDay.length}:{}),
    outside:!!selected && !matches.some(d=>d.date===selected),
    rows};
}

// Both comparisons use the same deadline and tie rules. Preserve the input
// order so checking a wider pool cannot reorder any results or saved dates.
const priorities=['soonest','lightest','nearest'];
function priorityOrder(a,b,due,mode) {
  const late=a.date>due;
  if (late!==(b.date>due)) return late?1:-1;
  if (mode==='lightest' && a.count!==b.count) return a.count-b.count;
  const chronological=a.date.localeCompare(b.date);
  return mode==='nearest' && !late?-chronological:chronological;
}

function prioritize(saved,due,preference) {
  const mode=priorities.includes(preference)?preference:priorities[0];
  const early=saved.filter(row=>row.date<due);
  const pool=early.length?early:saved.slice();
  pool.sort((a,b)=>priorityOrder(a,b,due,mode));
  const [pick,next]=pool;
  // A stale recommendation must never switch the reference to a new winner.
  const key=pick?['anchor',mode,due,...pool.map(row=>row.date+'-'+row.count)].join('-'):'';
  return {mode,pick,key,modes:priorities.map(id=>'priority-'+id),matching:saved.length,late:!!pick && !early.length,
    tie:mode==='lightest' && !!next && next.count===pick.count};
}

/**
 * @param {ReturnType<typeof visitFreeModel> | undefined} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 */
export function shortlistPriority(finder,c,lang,date,due) {
  const p=finder?.priority;
  if (!p || !due) return null;
  const {mode,pick,key,matching,tie,late}=p;
  const day=pick?weekdayDate(pick.date,lang,date(pick.date)):'';
  const reference=finder.shortlist?.find(row=>row.date===finder.reference);
  const active=!!pick && pick===reference;
  const summary=c.priorityPool+' · '+matching+' / '+finder.shortlist?.length;
  const deadlineLabel=late?(finder.schedule?c.savedLate:c.priorityLate):c.priorityEarly;
  const reason=pick?[deadlineLabel,tie && c.priorityTie].filter(Boolean).join(' '):
    (finder.schedule?c.savedNone:c.priorityNone);
  const result=pick?[day,c.tasks+' · '+pick.count,suggestionTiming(pick.date,due,dateRequestCopy(lang))].join(' · '):'';
  const difference=pick && reference && !active
    ? [c.referenceLabel,date(reference.date),referenceDifference(pick,reference,c)].join(' · '):'';
  return {summary,reason,result,difference,late,key:active?'':key,
    action:pick?(active?c.referenceLabel:c.prioritySet)+' · '+day:'',
    modes:pick || finder.schedule?p.modes.map(key=>({key,label:c[key.slice(9)],active:key==='priority-'+mode})):[]};
}

// Bind every action to the visible result, mode and saved set. A stale press
// cannot add a different date after a refresh, filter change or replacement.
function compareSchedule(priority,matches,shortlist,due,open) {
  const best=open?prioritize(matches,due,priority.mode):null;
  const extra=best?.pick && best.pick.date!==priority.pick?.date?best.pick:null;
  const token=extra?[priority.mode,due,extra.date,extra.count,
    ...shortlist.map(row=>row.date+'-'+row.count)].join('-'):'';
  return {best,extra,token,add:token && shortlist.length<3?'save-match-'+token:''};
}

/**
 * @param {ReturnType<typeof visitFreeModel> | undefined} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 */
export function scheduleComparison(finder,c,lang,date,due) {
  if (!finder?.schedule || !due) return null;
  const {best,extra,add}=finder.schedule;
  const saved=finder.priority?.pick;
  const day=extra?weekdayDate(extra.date,lang,date(extra.date)):'';
  return {open:!!best,label:best?c.hideSchedule:c.checkSchedule,
    summary:c.scheduleCount+' · '+finder.total,
    title:extra?c.scheduleBest+' · '+day:c.scheduleSaved,
    detail:extra?[c.tasks,extra.count,suggestionTiming(extra.date,due,dateRequestCopy(lang))].join(' · '):'',
    difference:extra && saved?[c.savedPick,date(saved.date),referenceDifference(extra,saved,c)].join(' · '):'',
    reason:extra?[best?.late?c.priorityLate:c.priorityEarly,best?.tie && c.priorityTie].filter(Boolean).join(' '):'',
    late:!!best?.late,day:extra?.date,add,labelAdd:c.addDate+' · '+day};
}

// Work only with the viewer's filtered snapshot. The best match remains
// separate even when it has not been added to the shortlist.
function backupDates(best,matches,shortlist,due,requested) {
  const options=matches.filter(row=>row!==best.pick && !shortlist.includes(row));
  const total=options.length;
  const page=Number.isInteger(requested) && requested>0?Math.min(total,requested):0;
  const row=page?options.sort((a,b)=>priorityOrder(a,b,due,best.mode))[page-1]:null;
  const token=row?[best.mode,due,best.pick.date,best.pick.count,page,row.date,row.count,
    ...shortlist.map(saved=>saved.date+'-'+saved.count)].join('-'):'';
  return {page,total,row,base:best.pick,token,add:token && shortlist.length<3?'save-backup-'+token:''};
}

/**
 * @param {ReturnType<typeof visitFreeModel> | undefined} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 */
export function backupComparison(finder,c,lang,date,due) {
  if (!finder?.backups || !due) return null;
  const {page,total,row,base,add}=finder.backups;
  const day=row?weekdayDate(row.date,lang,date(row.date)):'';
  return {page,total,add,label:page?c.hideBackups:c.backups+' · '+total,
    title:c.backupDate+' · '+page+' / '+total,
    value:row?.date,day,late:!!row && row.date>due,
    detail:row?[c.tasks,row.count,suggestionTiming(row.date,due,dateRequestCopy(lang))].join(' · '):'',
    difference:row?[c.backupDelta,date(base.date),referenceDifference(row,base,c)].join(' · '):'',
    labelAdd:c.addDate+' · '+day};
}

// Only visible, eligible results can start a replacement.
function shortlistOptions(rows,nearby,shortlist,filter,eligible,schedule,backups) {
  const offers=[];
  function add(source,row) {
    if (shortlist.some(d=>d.date===row.date)) return;
    const key=['swap',source,row.date,row.count].join('-');
    offers.push({source,row,key});
  }
  for (const row of rows) add('main',row);
  if (nearby?.browse) for (const option of nearby.options) add('near',option.row);
  if (schedule?.extra) offers.push({source:'schedule',row:schedule.extra,key:'swap-schedule-'+schedule.token});
  if (backups?.row) offers.push({source:'backup',row:backups.row,key:'swap-backup-'+backups.token});
  const pending=offers.find(o=>o.key===filter.swapKey);
  const choices=pending?shortlist.map(row=>({row,key:['replace',pending.key,row.date,row.count].join('-')})):[];
  const previous=filter.swapUndo;
  const undo=previous && previous.saved.every(date=>eligible.some(d=>d.date===date)) &&
    shortlist.some(d=>d.date===previous.added)?previous:null;
  return {offers,pending,choices,undo};
}

/**
 * @param {ReturnType<typeof visitFreeModel>} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 * @param {string | undefined} due
 * @returns {{offers:Array<{source:string,key:string,value:string,day:string,active:boolean,detail:string}>,
 *   choices:Array<{key:string,label:string,detail:string}>,message:string}|null}
 */
export function shortlistReplacements(finder,c,lang,date,due) {
  const swap=finder?.swap;
  if (!swap || !due) return null;
  const day=value=>weekdayDate(value,lang,date(value));
  const timing=dateRequestCopy(lang);
  const offers=swap.offers.map(({row,source,key})=>({
    source,key,value:row.date,day:day(row.date),active:swap.pending?.key===key,
    detail:c.tasks+' · '+row.count+' · '+suggestionTiming(row.date,due,timing),
  }));
  const choices=swap.choices.map(({row,key})=>({
    key,label:c.swapReplace+' '+day(row.date),
    detail:[referenceDifference(swap.pending.row,row,c),finder.filteredOut?.includes(row.date) && c.otherFilter,
      finder.reference===row.date && c.swapReference].filter(Boolean).join(' · '),
  }));
  const message=swap.undo?c.swapDone+' · '+date(swap.undo.removed)+' → '+date(swap.undo.added):'';
  return {offers,choices,message};
}

export function referenceDifference(row,base,c) {
  const amount=(n,one,many)=>Math.abs(n)===1?one:many.replace('{n}',String(Math.abs(n)));
  const days=(Date.parse(row.date)-Date.parse(base.date))/86400000;
  const tasks=row.count-base.count;
  const timing=days<0?amount(days,c.soonerOne,c.soonerMany):amount(days,c.laterOne,c.laterMany);
  const load=tasks===0?c.equalTasks:tasks<0?amount(tasks,c.fewerOne,c.fewerMany):amount(tasks,c.extraOne,c.extraMany);
  return timing+' · '+load;
}

// Differences are relative to one shortlisted day, never to the official deadline.
// Recompute from the viewer's current snapshot instead of caching task counts.
/**
 * @param {ReturnType<typeof visitFreeModel> | undefined} finder
 * @param {ReturnType<typeof preferredCopy>} c
 * @param {string} lang
 * @param {(day:string)=>string} date
 */
export function referenceRows(finder,c,lang,date) {
  if (!finder?.reviewing || finder.reference===undefined || !finder.shortlist) return [];
  const base=finder.shortlist.find(row=>row.date===finder.reference);
  return finder.shortlist.map(row=>{
    const label=weekdayDate(row.date,lang,date(row.date));
    const active=row===base;
    let detail='';
    if (base && !active) {
      detail=referenceDifference(row,base,c);
    } else if (active) detail=c.referenceLabel+' · '+c.tasks+' · '+row.count;
    return {key:'reference-'+row.date,label,active,detail};
  });
}

/** @param {NonNullable<NonNullable<ReturnType<typeof visitFreeModel>>['taskLimit']>} limit */
export function taskLimitOptions(limit,c) {
  return limit.options.map(({value,count})=>({
    value,label:(value || c.unlimited)+' · '+(count===1?c.oneDate:c.dateCount.replace('{n}',String(count))),
  }));
}

export function dateSearchHelp(search,c) {
  if (search.lighter) return c.lightHelp;
  return !search.active && search.lighter!==undefined?c.searchHelp:c.earlyHelp;
}

export function finderDescription(result,c) {
  if (result.earlier?.active) {
    if (!result.earlier.total && result.earlier.lighter) return result.earlier.base.count?c.noLighter:c.zeroTasks;
    if (!result.earlier.total) return c.noEarlier;
    const start=(result.page-1)*3+1;
    return c.matches+' · '+start+'–'+(start+result.rows.length-1)+' / '+result.earlier.total;
  }
  if (result.reviewing) return c.reviewDates+' · '+result.shortlist.length+' / 3';
  if (result.taskLimit?.empty) return c.noUnderLimit;
  if (result.noWeekdays) return c.noWeekdays;
  if (!result.total) return result.before && result.available?c.noEarly:c.noMatches;
  const first=(result.page-1)*3+1;
  return c.matches+' · '+first+'–'+(first+result.rows.length-1)+' / '+result.total;
}
