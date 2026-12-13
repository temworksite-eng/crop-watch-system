import { randomBytes, randomUUID } from 'node:crypto';
import { mutationData, HttpError } from '../errors.js';
import { normalizePhone, phoneHelp } from '../contact.js';
import { validateMedia, MAX_VIDEO_BYTES } from '../media.js';
import { stageValidatedMedia } from '../routes/media.js';
import { answerQuestion } from '../routes/bantay.js';
import { humanRequest, reportRequest, reportHelp } from './knowledge.js';
import { observationFrom, startDraft, advanceDraft, checkDraft, reportHash } from './report.js';

const choice = (title,payload) => ({ content_type:'text',title,payload });
const stop = choice('Cancel','cancel');
const assistant = choice('Back to Bantay','assistant');
const connect = choice('Connect account','link');
const report = choice('Report a problem','report');
const help = choice('Talk to staff','human');
const status = choice('My reports','reports');
const guide = choice('Crop guides','knowledge');
const threads = choice('Conversations','threads');
const phoneConsent = 'To submit or contact staff as a guest, CropWatch needs a contact number. This demonstration stores it privately with your Messenger identity for case follow-up. Use practice data. Choose Agree to continue or cancel.';
const guestInfo = 'Bantay · Automated CropWatch demonstration. This practice Page has no official DA affiliation. Ask about crops, report a problem or request a technician here. Use practice data only. Type “link” for optional account access. Type “remember” to keep two crop questions for follow-ups for up to 24 hours of inactivity. “Forget” clears them.';

function options(context) {
  if (!context.actor) return [report,help,connect,guide];
  const common = [threads,choice('Account settings', 'settings')];
  if (context.role !== 'farmer') return [choice('Report queue','reports'),guide,...common];
  return [report,status,help,...common];
}

async function guestPrincipal(service,id) {
  // Only use the database-reserved random ID. A retry must recover that same banned principal.
  const { data,error } = await service.auth.admin.createUser({
    id,email:'guest-'+id+'@messenger.invalid',password:randomBytes(32).toString('hex'),
    ban_duration:'876000h',app_metadata:{cropwatch_guest:true},
    user_metadata:{full_name:'Messenger guest ' + id.slice(0,6)},
  });
  const user = error ? (await service.auth.admin.getUserById(id)).data?.user : data.user;
  if (user?.id !== id || user.app_metadata?.cropwatch_guest !== true || !(Date.parse(user.banned_until)>Date.now())) {
    throw new HttpError(503,'Guest enrollment could not be verified.');
  }
}

export async function fetchAttachment(item, fetcher = fetch) {
  const url = URL.parse(item?.payload?.url ?? '');
  const invalid = () => new HttpError(422,'Send a JPG, PNG, WebP, MP4 or WebM attachment directly in Messenger.');
  if (!url || !['image','video','file'].includes(item.type) || url.protocol !== 'https:' || url.port ||
      url.username || url.password || !/^[a-z0-9.-]+\.(fbcdn\.net|fbsbx\.com)$/.test(url.hostname)) throw invalid();
  const res = await fetcher(url, { redirect:'error', signal:AbortSignal.timeout(12000) });
  if (!res.ok || !res.body) throw invalid();
  const mimetype = res.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const limit = mimetype?.startsWith('image/') ? 5*1024*1024 : MAX_VIDEO_BYTES;
  if (Number(res.headers.get('content-length'))>limit) {
    await res.body.cancel();
    throw invalid();
  }
  const parts = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size>limit) throw invalid();
    parts.push(part);
  }
  return validateMedia({mimetype,size,buffer:Buffer.concat(parts,size)});
}

async function evidence(service,c,files) {
  const { draft,human } = c.state;
  if (c.role!=='farmer' || !c.hasPhone || (!draft && !(human && c.thread))) {
    return {state:c.state,message:'Start a report or contact staff before sending evidence. Files are only saved to a selected destination.',choices:options(c)};
  }
  const scope = draft?.submission_key ?? randomUUID();
  const media = [...(draft?.media ?? [])];
  if (files.length+media.length>(draft?6:1)) return {state:c.state,message:draft?'Attach up to six files per report.':'Send one photo per office message.'};
  try {
    for (const item of files) {
      const file = await fetchAttachment(item);
      if (!draft && file.contentType!=='image/webp') throw new HttpError(422,'Use a report for video. Conversations accept one photo.');
      const saved = await stageValidatedMedia({service},c.actor,scope,draft?.incident ?? null,'Field evidence.'+file.extension,file);
      if (!media.includes(saved.id)) media.push(saved.id);
    }
  } catch (error) {
    return {state:c.state, message:error.status===422 || error.status===413 ? error.message : 'Upload incomplete. Resend this attachment to retry.'};
  }
  if (!draft) return { action:'photo',state:c.state,scope,media,text:'',message:'Photo shared with the office.',choices:[assistant] };
  return draftTurn(advanceDraft({...draft,media}));
}

function draftTurn({draft,message}) {
  // Bind the button to the exact review. A correction or new upload invalidates old buttons.
  const review=draft.ready ? randomUUID() : null;
  return {state:{draft,review},message,choices:review ? [choice('Confirm submission','submit:'+review),stop] : [stop]};
}

function begin(intent, text) {
  if (intent==='human') return {
    action:'handoff', state:{human:true}, text:text || 'I would like to speak with an agricultural technician.',
    message:'Your request is in the office inbox. Messages here now go to staff. Choose Back to Bantay to resume automated guidance.',
    choices:[assistant],
  };
  return draftTurn(advanceDraft(startDraft(text)));
}

async function respond(service,config,c,action,text,attachments) {
  const {state} = c;
  const buttons = options(c);
  const typed = action==='text' ? text.trim() : '';
  const legacy = name => ({action:'legacy',legacy:name,text,offer:randomBytes(32).toString('hex')});
  if (c.limited) return {state};
  if (c.actor && !c.role) return legacy('unlink');
  if (action.startsWith('confirm:')) return legacy(action);
  if (action==='assistant' || /^(?:back to )?bantay$/i.test(typed)) {
    return {state:{},clearThread:true,message:'Bantay · Automated guidance is active. Ask about a crop or a report.',choices:buttons};
  }
  if (action==='cancel' || /^(cancel|stop|kansela)$/i.test(typed)) {
    return {state:{},clearThread:true,message:'Canceled. Your next question goes to Bantay.',choices:buttons};
  }
  if (action==='unlink' && c.actor && !c.guest) return legacy('unlink');
  if (action==='menu') return {state, message:state.human ? 'Office conversation active. Choose Back to Bantay to ask a private question.' : guestInfo,
    choices:state.human ? [assistant,threads] : buttons};
  if (action==='settings' && c.role==='farmer') return {state, message:'Account and case updates. This preference also applies to CropWatch.',
    choices:[c.guest?connect:choice('Disconnect','unlink'),choice('Updates on','updates-on'),choice('Updates off','updates-off'),assistant]};
  if (action==='settings' && c.role) return {state,message:'Use your CropWatch profile for notification preferences.',choices:[choice('Disconnect','unlink'),assistant]};
  if (['updates-on','updates-off'].includes(action) && c.role==='farmer') {
    return { action:'updates',enabled:action==='updates-on',state,message:action==='updates-on'?'Case updates enabled during allowed messaging windows.':'Case updates switched off.',choices:buttons };
  }
  if (action==='link' || /^link$/i.test(typed)) {
    if (c.actor && !c.guest) return {state,message:'Your CropWatch account is connected.',choices:buttons};
    return {action:'link',state,offer:randomBytes(32).toString('hex'),
      message:'Optional account access adds your dashboard, maps, report history, private conversations, profile and notifications. Sign in or register, review any guest transfer and confirm in this chat within 15 minutes.'};
  }
  if (c.actor && (['threads','question','update'].includes(action) || action.startsWith('thread:'))) return legacy(action);
  if (action==='attachment') return evidence(service,c,attachments);
  if (typed && !state.draft && !state.awaiting && !state.human && !c.actor && /\b(?:report|submit)\b/i.test(typed) && typed.length>500) {
    return {state,message:'Use “report” to start, then add a description of up to 2,000 characters.'};
  }
  if (state.human) {
    if (action==='text' && c.thread) return legacy('text');
    return {state,message:'This conversation is with the office. Return to Bantay to use automated tools.',choices:[assistant,threads]};
  }
  if (/^forget$/i.test(typed)) {
    const {history,remember,...rest}=state;
    return {state:rest,message:'Bantay cleared the saved guidance context. Your reports and office conversations stay in CropWatch.',choices:buttons};
  }
  if (/^remember$/i.test(typed)) return {state:{...state,remember:true},message:'Bantay will remember the last two crop questions and replies for follow-ups. Type “forget” to clear them. Avoid personal details.',choices:buttons};
  if (state.awaiting==='consent') {
    if (action!=='agree' && !/^agree$/i.test(typed)) return {state,message:phoneConsent,choices:[choice('Agree','agree'),stop]};
    return {state:{...state,awaiting:'phone'},message:'Enter a contact number for the agriculture office. ' + phoneHelp,choices:[stop]};
  }
  if (state.awaiting==='phone') {
    const phone=normalizePhone(typed);
    if (!phone) return {state,message:phoneHelp,choices:[stop]};
    await guestPrincipal(service,c.guestKey);
    if (state.intent==='human') return {action:'guest',phone,state:{awaiting:'handoff'},message:'Your contact was saved. Confirm to notify the office.',choices:[help,stop]};
    return {...begin('report',state.observation),action:'guest',phone};
  }
  if (state.draft) {
    if (action.startsWith('submit:') && action!=='submit:'+state.review) {
      const turn=draftTurn(advanceDraft(state.draft));
      turn.message='This review changed. Please check the current details.\n'+turn.message;
      return turn;
    }
    if ((action==='submit:'+state.review || /^confirm(?: submission)?$/i.test(typed)) && state.draft.ready) {
      const input=checkDraft(state.draft);
      return {action:'submit',review:state.review,report:input,media:state.draft.media,hash:reportHash(input,state.draft.media),state:{},choices:buttons};
    }
    return draftTurn(advanceDraft(state.draft,typed));
  }
  if (/^reply CW-\d+$/i.test(typed) && c.role==='farmer') {
    const facts=mutationData(await service.rpc('cw_bantay_cases',{p_actor:c.actor,p_reference:typed.slice(6).toUpperCase(),p_filter:'all'}));
    const item=facts.cases[0];
    if (item?.status!=='Needs More Information') return {state,message:'There is no open request for this reference in your reports.'};
    return draftTurn(advanceDraft(startDraft('',item)));
  }
  const wantsStaff = action==='human' || humanRequest.test(typed);
  const wantsReport = action==='report' || (reportRequest.test(typed) && !reportHelp.test(typed));
  if ((wantsStaff || wantsReport) && (!c.actor || c.role==='farmer')) {
    const intent=wantsStaff?'human':'report';
    const observation=observationFrom(typed,state.history);
    if (!c.actor) return { state:{awaiting:'consent',intent,observation}, message:phoneConsent,choices:[choice('Agree','agree'),stop,connect] };
    if (!c.hasPhone) return { state,message:'Add a phone number to your CropWatch profile to continue.',path:'/profile?required=phone' };
    return begin(intent,wantsStaff?typed:observation);
  }
  if (action==='knowledge') return {state,message:'Tell me the crop, what you see and when it started. I can help you document observations.',path:'/knowledge',choices:buttons};
  if (/^(hi|hello|good day|maayong adlaw|kumusta)[!. ]*$/i.test(typed)) return {state,message:guestInfo,choices:buttons};
  const question=action==='reports'?(c.role==='administrator'?'Check new reports':'Check my reports'):typed;
  if (!question || question.length>500) return {state,message:'Ask a question of up to 500 characters or choose an action.',choices:buttons};
  const actor=c.actor?{id:c.actor,role:c.role}:null;
  const answer=await answerQuestion({config,service,actor,question,history:state.history, messenger:true});
  const update=answer.title==='CropWatch records' && answer.message.includes('Needs More Information') && c.role==='farmer';
  const history=state.remember && (answer.title==='AI guidance' || answer.title==='CropWatch guide')
    ? [...(state.history??[]),{question,answer:answer.message,title:answer.title}].slice(-2) : [];
  const guideLink=answer.links?.find(item=>item.href.startsWith('/knowledge/'));
  const cases=answer.links?.filter(item=>item.href.startsWith('/incidents/')).map(item=>item.href.slice(11));
  const context = state.remember ? {remember:true,history} : {};
  return { state:context,...(cases?.length?{cases}:{}),message:'Bantay · CropWatch demo · '+(answer.title||'Automated guidance')+'\n'+answer.message+
    (update?'\nType “reply CW-…” with your reference to add details and evidence.':''),
    path:guideLink?.href,choices:buttons };
}

export async function assistedEvent(service,config,event) {
  const {page,psid,id,time,action,text,attachments}=event;
  const args={p_page:page,p_psid:psid,p_event:id};
  const context=mutationData(await service.rpc('cw_messenger_context',args));
  if (!context) return;
  const turn=await respond(service,config,context,action,text,attachments);
  const apply=p_turn=>service.rpc('cw_messenger_turn',{...args,p_at:time,p_revision:context.revision,p_role:context.role,p_turn});
  if (event.managed) {
    delete turn.choices;
    if (turn.action === 'link') turn.message = 'Sign in or register, then confirm your account in this chat within 15 minutes.';
  } else if (turn.message && !turn.message.startsWith('Bantay') && turn.action!=='handoff' && turn.action!=='photo') {
    turn.message='Bantay · CropWatch demo\n'+turn.message;
  }
  const result=await apply(turn);
  if (result.error && ['22023','42501','P0002','CW409'].includes(result.error.code) &&
      !result.error.message.includes('conversation changed')) {
    // A stale selection or closed request should not block the relay behind it.
    return mutationData(await apply({state:{},clearThread:true,message:'That action could not be completed. Check your reports or start again.',choices:options(context)}));
  }
  return mutationData(result);
}
