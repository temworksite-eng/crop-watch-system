import { preferredModel, visitFreeModel } from './fieldlens-preferred-dates.js';
import { dateRequestBody } from './fieldlens-date-request.js';
import { deadlineModel } from './fieldlens-deadline-guide.js';
import { resolutionModel, resolutionRequest, resolutionSteps } from './fieldlens-visit-resolution.js';

// Shared language, transitions and request lifecycle for the two clients.
const copy={
  title:['Visit feedback','Tugon sa pagbisita','Tubag sa pagbisita'],
  help:['Optional. The farmer, assigned technician and administrators can see this feedback. The visit record stays unchanged.',
    'Opsyonal. Makikita ito ng magsasaka, nakatalagang tekniko at mga administrador. Mananatili ang tala ng pagbisita.',
    'Opsyonal. Makita kini sa mag-uuma, giatas nga teknisyan ug mga administrador. Dili mausab ang rekord sa pagbisita.'],
  choose:['What happened?','Ano ang nangyari?','Unsay nahitabo?'],
  change:['Change your response','Baguhin ang tugon mo','Usba ang imong tubag'],
  confirmed:['Visit took place','Natuloy ang pagbisita','Nadayon ang pagbisita'],
  follow_up:['Follow-up requested','Humiling ng follow-up','Nangayo og follow-up'],
  request:['I need a follow-up','Kailangan ko ng follow-up','Kinahanglan ko og follow-up'],
  wrong_date:['Date is incorrect','Mali ang petsa','Sayop ang petsa'],
  not_visited:['Visit did not happen','Hindi natuloy ang pagbisita','Wala madayon ang pagbisita'],
  empty:['No farmer feedback yet','Wala pang tugon ang magsasaka','Wala pay tubag ang mag-uuma'],
  farmer:['Farmer feedback','Tugon ng magsasaka','Tubag sa mag-uuma'],
  pending:['Awaiting review','Para sa pagsusuri','Angay susihon'],
  seen:['Technician acknowledged','Natanggap ng tekniko','Nadawat sa teknisyan'],
  meaning:['Acknowledgment confirms receipt only. The concern may still need follow-up.',
    'Patunay lang ito na natanggap ang tugon. Maaaring kailangan pa ng follow-up.',
    'Pamatuod lang kini nga nadawat ang tubag. Mahimong kinahanglan pa og follow-up.'],
  send:['Send feedback','Ipadala ang tugon','Ipadala ang tubag'],
  acknowledge:['Acknowledge request','Kumpirmahin ang pagtanggap','Kumpirmaha ang pagdawat'],
  withdraw:['Withdraw feedback','Bawiin ang tugon','Bawia ang tubag'],
  confirm:['Send this update to the other participant?','Ipadala ang pagbabagong ito sa kausap?','Ipadala kini nga kausaban sa kauban?'],
  refresh:['Refresh feedback','I-refresh ang tugon','I-refresh ang tubag'],
  loading:['Checking feedback…','Sinusuri ang tugon…','Gisusi ang tubag…'],
  saving:['Sending…','Ipinapadala…','Gipadala…'],
  error:['Could not load feedback. Try again.','Hindi makuha ang tugon. Subukan muli.','Dili makuha ang tubag. Sulayi pag-usab.'],
  uncertain:['Save not confirmed. Refresh before trying again.',
    'Hindi tiyak kung naipadala. I-refresh muna bago subukan muli.','Dili sigurado kung napadala. I-refresh una sa dili pa mosulay pag-usab.'],
  conflict:['Feedback changed. Refresh and review it again.',
    'Nagbago ang tugon. I-refresh at suriin muli.','Nausab ang tubag. I-refresh ug susiha pag-usab.'],
  stale:['Refresh the visit to see its current record.','I-refresh ang pagbisita para makita ang kasalukuyang tala.','I-refresh ang pagbisita aron makita ang bag-ong rekord.'],
};

export function feedbackCopy(lang) {
  const index=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(copy).map(([key,text])=>[key,text[index]]));
}

const requests=['follow_up','wrong_date','not_visited'];
const responses=['confirmed',...requests];
export function feedbackActions(role) {
  return role==='farmer'?[...responses,'withdraw']:role==='technician'?['acknowledge']:[];
}

export function canGiveFeedback(visit) {
  return !!visit?.active && visit.state==='completed' && !!visit.day && visit.day<=visit.today;
}

export function feedbackLabel(summary,lang) {
  if (!responses.includes(summary?.response)) return '';
  const c=feedbackCopy(lang);
  return [c.farmer,c[summary.response],requests.includes(summary.response)?(summary.seen?c.seen:c.pending):'']
    .filter(Boolean).join(' · ');
}

export function feedbackModel(data,visit,role) {
  const {day,visitRevision,revision,response,submitted,acknowledged}=data;
  const requested=requests.includes(response);
  const active=responses.includes(response);
  if (!canGiveFeedback(visit) || !['farmer','technician','administrator'].includes(role) ||
      !Number.isSafeInteger(visitRevision) || visitRevision<1 || !Number.isSafeInteger(revision) || revision<0 ||
      (revision===0 ? response!==null || submitted!==null :
        (!active && response!=='withdraw') || !Number.isFinite(Date.parse(submitted))) ||
      (acknowledged!==null && (!requested || !Number.isFinite(Date.parse(acknowledged)) ||
        Date.parse(acknowledged)<Date.parse(submitted)))) throw new Error('Invalid visit feedback.');
  if (day!==visit.day || visitRevision!==visit.revision) return null;
  const farmer=role==='farmer';
  return {revision,visitRevision,response,active,requested,submitted,acknowledged,
    choices:farmer?responses.filter(value=>value!==response):[],
    withdraw:farmer && active,acknowledge:role==='technician' && requested && !acknowledged};
}

export function feedbackRequest(model,action) {
  if (!model || !(model.choices.includes(action) || (action==='withdraw' && model.withdraw) ||
      (action==='acknowledge' && model.acknowledge))) return null;
  return {action,visitRevision:model.visitRevision,revision:model.revision};
}

// No offline replay. A confirmation can send only the revision the user saw.
export function feedbackController(visit,role,request,render,lock) {
  let current,model,picked,saving=false,disposed=false;
  let followup,step,due,followupNotice,guide,guideNotice,preferred;
  let comparison,comparisonNotice,filter=null;
  const finder=()=>guideNotice==='stale' || comparisonNotice==='stale'?null:
    visitFreeModel(followup,comparison,guide,filter,preferred);
  function resetReplacement() {
    if (filter) { filter.swapKey=null;filter.swapUndo=null;filter.backupPage=0; }
  }
  function refreshShortlist() {
    if (!filter?.saved?.length) return;
    const list=finder()?.shortlist;
    if (!list) return;
    filter.removed=list.length<filter.saved.length;
    filter.saved=list.map(row=>row.date);
    if (list.length<2 || !filter.saved.includes(filter.reference)) filter.reference=null;
    if (!filter.reference) filter.earlierPage=0;
    if (!list.length) filter.reviewing=false;
  }
  const display=notice=>render({model,picked,notice,followup,step,due,followupNotice,guide,guideNotice,preferred,
    comparison,comparisonNotice,finder:finder()});
  async function load(body,isFollowup=false) {
    if (disposed || saving) return;
    current?.abort();
    current=new AbortController();
    const {signal}=current;
    const previous=model;
    model=null;picked=null;saving=!!body;
    followup=null;step='';due='';followupNotice=null;
    guide=null;guideNotice=null;preferred='';
    comparison=null;comparisonNotice=null;filter=null;
    if (saving) lock(true);
    display(saving?'saving':'loading');
    try {
      if (isFollowup) {
        const kind=body.action==='decline'?'resolution/suggestion-reply':
          body.action==='suggest'?'resolution/date-alternative':
          body.requestRevision===undefined?'resolution':'resolution/date-request';
        const data=await request(signal,body,kind);
        if (signal.aborted) return;
        followup=resolutionModel(data,previous,visit,role);
        if (followup) model=previous;
      } else {
        const data=await request(signal,body,'feedback');
        if (signal.aborted) return;
        model=feedbackModel(data,visit,role);
        if (model?.acknowledged && data.resolutionEnabled===true) {
          followupNotice='loading';display(null);
          try {
            const next=await request(signal,undefined,'resolution');
            if (signal.aborted) return;
            followup=resolutionModel(next,model,visit,role);
            followupNotice=followup?null:'stale';
          } catch (error) {
            if (signal.aborted) return;
            if (error.status===401) throw error;
            followupNotice=error.status===404?null:error.status===403?'stale':'error';
          }
        }
      }
      display(model?null:'stale');
    } catch (error) {
      if (signal.aborted) return;
      model=null;
      display(isFollowup && [403,404].includes(error.status)?'conflict':
        [401,403,404].includes(error.status)?'hidden':error.status===409?'conflict':body?'uncertain':'error');
    } finally {
      if (body) {saving=false;if (!disposed) lock(false);}
    }
  }
  return {
    refresh:()=>load(),
    choose(value) {
      if (!model?.choices.includes(value) || disposed || saving) return;
      if (preferred) return;
      picked=picked===value?null:value;display(null);
    },
    async compareDates() {
      if (disposed || saving || !followup?.deadlineGuide || guideNotice==='loading') return;
      const {signal}=current;
      if (role==='technician') resetReplacement();
      guide=null;guideNotice='loading';display(null);
      try {
        const data=await request(signal,undefined,'resolution/dates');
        if (signal.aborted) return;
        guide=deadlineModel(data,role,followup);
        guideNotice=guide?null:'stale';
        if (role==='technician') refreshShortlist();
      } catch (error) {
        if (signal.aborted) return;
        if ([401,403].includes(error.status)) {
          model=null;followup=null;display('hidden');return;
        }
        guideNotice=error.status===404?'hidden':error.status===409 && (followup?.dateRequest?.elapsed || followup?.dateRequest?.requestImpact)?'stale':'error';
      }
      display(null);
    },
    async comparePreferred() {
      if (disposed || saving || role!=='farmer' || !followup?.preferredDates || !followup.dateRequest?.request ||
          ['loading','hidden','stale'].includes(comparisonNotice)) return;
      const {signal}=current;
      resetReplacement();
      comparison=null;comparisonNotice='loading';display(null);
      try {
        const data=await request(signal,undefined,'resolution/preferred-dates');
        if (signal.aborted || !followup) return;
        comparison=preferredModel(data,followup);
        comparisonNotice=comparison?null:'stale';
        refreshShortlist();
      } catch (error) {
        if (signal.aborted || !followup) return;
        if ([401,403].includes(error.status)) {
          model=null;followup=null;display('hidden');return;
        }
        comparisonNotice=error.status===404?'hidden':error.status===409?'stale':'error';
      }
      display(null);
    },
    changeFinder(action,value='') {
      const current=finder();
      if (!current || disposed || saving) return;
      const browse=current.nearby?.browse;
      const nearbyPin=browse && action.startsWith('pin-nearby-')
        ? current.nearby.options.find(option=>'pin-'+option.key===action):null;
      const schedulePin=current.schedule?.add && current.schedule.add===action?current.schedule.extra:null;
      const backup=current.backups;
      const backupPin=backup?.add && backup.add===action?backup.row:null;
      if (action==='toggle') filter=filter?null:{before:false,page:1};
      else if (!filter) return;
      else if (action==='backups' && backup?.total) filter.backupPage=backup.page?0:1;
      else if (action==='backupPrev' && backup?.page>1) filter.backupPage=backup.page-1;
      else if (action==='backupNext' && backup?.page && backup.page<backup.total) filter.backupPage=backup.page+1;
      else if (current.swap && action.startsWith('swap-')) {
        if (!current.swap.offers.some(offer=>offer.key===action)) return;
        filter.swapKey=action;
        display(null);
        return;
      }
      else if (action==='cancelSwap' && current.swap?.pending) filter.swapKey=null;
      else if (action.startsWith('replace-') && current.swap?.pending) {
        const choice=current.swap.choices.find(option=>option.key===action);
        if (!choice) return;
        const saved=current.shortlist.map(d=>d.date);
        const removed=choice.row.date,added=current.swap.pending.row.date;
        const reference=current.reference===removed?removed:null;
        filter.backupPage=0;
        filter.swapUndo={saved,removed,added,reference};
        filter.saved=saved.map(day=>day===removed?added:day);
        filter.removed=false;
        if (reference) { filter.reference=null;filter.earlierPage=0; }
      }
      else if (action==='undoSwap' && current.swap?.undo) {
        const {saved,reference}=current.swap.undo;
        filter.saved=saved;
        filter.backupPage=0;
        if (!filter.reference || !saved.includes(filter.reference)) {
          filter.reference=reference;
          filter.earlierPage=0;
        }
        filter.swapUndo=null;
      }
      else if (action==='nearby' && current.nearby) {
        filter={...filter,nearby:current.nearby.open?null:preferred,nearSide:'closest',nearPage:1};
      }
      else if (browse && action.startsWith('browse-')) {
        const side=action.slice(7);
        if (side==='next' && browse.page<browse.pages) filter.nearPage=browse.page+1;
        else if (side==='back' && browse.page>1) filter.nearPage=browse.page-1;
        else if (side==='closest' || (side==='earlier' && browse.earlier) || (side==='later' && browse.later)) {
          filter={...filter,nearSide:side,nearPage:1};
        } else return;
      }
      else if (action.startsWith('nearby-')) {
        // Revalidate against the latest private schedule, selection and filters.
        const choice=current.nearby?.options.find(option=>option.key===action);
        if (!choice || picked || step || due) return;
        preferred=choice.row.date;
        filter={...filter,nearby:null,page:choice.page};
      }
      else if (action==='undoFilters' && current.canUndo) {
        filter={...filter,...filter.undo,undo:null,earlierPage:current.earlier?.active?1:0};
      }
      else if (current.locator?.key && action===current.locator.key) {
        const {next,target}=current.locator;
        const {before,weekdays,limit,page}=filter;
        filter={...filter,...next,page:target,undo:next?{before,weekdays,limit,page}:filter.undo};
      }
      else if (action.startsWith('adjust-')) {
        const idea=current.adjustments?.find(row=>row.key===action);
        if (!idea) return;
        const {before,weekdays,limit,page}=filter;
        filter={...filter,...idea.next,undo:{before,weekdays,limit,page},page:1,earlierPage:current.earlier?.active?1:0};
      }
      else if (action==='checkSchedule' && current.schedule) filter.checkSchedule=!current.schedule.best;
      else if (current.shortlist && (nearbyPin || schedulePin || backupPin || (action==='shortlist' && current.rows.some(row=>row.date===value)))) {
        if (nearbyPin) value=nearbyPin.row.date;
        if (schedulePin) value=schedulePin.date;
        if (backupPin) value=backupPin.date;
        const saved=current.shortlist.map(row=>row.date);
        if (saved.includes(value)) filter.saved=saved.filter(day=>day!==value);
        else if (saved.length<3) filter.saved=[...saved,value];
        else return;
        resetReplacement();
        if (filter.saved.length<2 || !filter.saved.includes(filter.reference)) filter.reference=null;
        filter.earlierPage=0;
        filter.removed=false;
        if (!filter.saved.length) filter.reviewing=false;
      }
      else if ((current.priority?.pick || current.schedule) && current.priority.modes.includes(action)) {
        if (filter.backupPage) filter.backupPage=1;
        filter.priority=action.slice('priority-'.length);
      }
      else if (current.priority?.pick && current.priority.key===action) {
        filter.reference=current.priority.pick.date;
      }
      else if (current.reviewing && current.reference!==undefined &&
          current.shortlist.some(row=>'reference-'+row.date===action)) {
        const date=action.slice('reference-'.length);
        filter.reference=current.reference===date?null:date;
        filter.earlierPage=filter.reference && current.earlier?.active?1:0;
      }
      else if (current.earlier && (action==='earlier' || (action==='lighter' && current.earlier.lighter!==undefined))) {
        const lighter=action==='lighter';
        const closing=current.earlier.active && !!current.earlier.lighter===lighter;
        filter={...filter,lighter:lighter && !closing,earlierPage:closing?0:1};
      }
      else if (action==='review' && current.shortlist?.length) filter={...filter,reviewing:!current.reviewing,earlierPage:0};
      else if (action==='clear' && current.shortlist?.length) filter={...filter,checkSchedule:false,saved:[],reference:null,earlierPage:0,removed:false,reviewing:false,swapUndo:null};
      else if (current.earlier?.active && action==='next' && current.page<current.pages) filter.earlierPage=current.page+1;
      else if (current.earlier?.active && action==='back' && current.page>1) filter.earlierPage=current.page-1;
      else if (current.reviewing) return;
      else if (action==='limit' && current.taskLimit?.options.some(option=>option.value===value)) {
        filter={...filter,undo:null,limit:value===''?null:Number(value),page:1};
      }
      else if (action==='before') filter={...filter,undo:null,before:!filter.before,page:1};
      else if (current.weekdays && (action==='any' || /^day[0-6]$/.test(action))) {
        const chosen=current.weekdays.filter(d=>d.selected).map(d=>d.id);
        const id=Number(action.slice(3));
        const weekdays=action==='any'?[]:chosen.includes(id)?chosen.filter(day=>day!==id):[...chosen,id];
        filter={...filter,undo:null,weekdays,page:1};
      }
      else if (action==='next' && current.page<current.pages) filter.page=current.page+1;
      else if (action==='back' && current.page>1) filter.page=current.page-1;
      else return;
      if (filter) {
        filter.swapKey=null;
        if (!filter.reviewing || !filter.checkSchedule || filter.earlierPage) filter.backupPage=0;
      }
      // Re-rank from the closest pair when the search criteria change.
      if (filter?.nearby && (['limit','before','any','undoFilters'].includes(action) ||
          /^day[0-6]$/.test(action) || action.startsWith('adjust-') ||
          (action.startsWith('locate-') && current.locator?.next))) {
        filter.nearSide='closest';
        filter.nearPage=1;
      }
      display(null);
    },
    selectPreferred(value) {
      const item=followup?.dateRequest;
      if (disposed || saving || picked || step || due || !(item?.request || item?.suggest) ||
          (value && !item.choices.includes(value))) return;
      if (filter && preferred!==value) { filter.nearby=null;filter.swapKey=null; }
      preferred=value;display(null);
    },
    prepareDateRequest(action) {
      const snapshot=followup,choice=preferred;
      const impact=snapshot?.dateRequest?.requestImpact;
      const viewed=role==='farmer'?comparison:guide;
      const stale=()=>comparisonNotice==='stale' || ((snapshot?.dateRequest?.elapsed || impact) && guideNotice==='stale') ||
        (impact && viewed!==(role==='farmer'?comparison:guide));
      if (disposed || saving || picked || step || due || stale()) return null;
      const body=dateRequestBody(snapshot,action,choice);
      if (!body) return null;
      return ()=>{
        if (snapshot===followup && preferred===choice && !picked && !step && !due && !stale())
          return load(body,true);
      };
    },
    selectStep(value) {
      if (disposed || saving || preferred || !followup?.plan || !resolutionSteps.includes(value)) return;
      step=step===value?'':value;display(null);
    },
    selectDue(value) {
      if (disposed || saving || preferred || !followup?.plan || (value && !followup.dates.includes(value))) return;
      due=value;display(null);
    },
    prepareFollowup(action) {
      const snapshot=followup,choice=step,deadline=due;
      if (disposed || saving || picked || preferred || (action==='report' && (step || due))) return null;
      const body=resolutionRequest(snapshot,action,choice,deadline);
      if (!body) return null;
      return ()=>{
        if (snapshot===followup && step===choice && due===deadline && !picked && !preferred) return load(body,true);
      };
    },
    prepare(action) {
      const snapshot=model;
      const selection=picked;
      if (preferred || (action!=='send' && picked)) return null;
      const body=feedbackRequest(model,action==='send'?picked:action);
      if (!body || disposed || saving) return null;
      return ()=>{if (snapshot===model && selection===picked) return load(body);};
    },
    dispose(){disposed=true;current?.abort();},
  };
}
