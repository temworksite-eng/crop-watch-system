import { roleRequired } from '../middleware/session.js';
import { HttpError, mutationData } from '../errors.js';
import { isCalendarDate, isUuid } from '../validation.js';
import { sessionId } from './mobile.js';
import { resourceCrops, resourceTopics } from '../../public/assets/resource-catalog.js';
import { advisoryText, sourceFields, sourcePath, sourceError, sourceLanguages, rightsOptions } from '../../public/assets/knowledge-sources.js';
import { questionTopic, sourcePassage } from '../../public/assets/guide-search.js';

const official=/^https:\/\/(?:[a-z0-9-]+\.)*(?:gov\.ph|irri\.org|fao\.org)\/[^\s\\]*$/;
const restricted=/https?:|www\.|@|\bCW-\d|(?:\d[ -]?){9}|\b(?:diagnos\w*|confirmed|spray\w*|pesticid\w*|pestisid\w*|fungicid\w*|herbicid\w*|insecticid\w*|dose|dosage|gamot|lason|kemikal|treatment|mg|ml)\b/i;
const valid=(value,max,min=1)=>typeof value==='string' && value.trim().length>=min &&
  value.length<=max && !/[\x00-\x08\x0b-\x1f\x7f]/.test(value);
function invalid() { throw new HttpError(422,sourceError); }

export function knowledgeInput(body) {
  const {op,id,revision,checked,reason,advisory}=body || {};
  if (!isUuid(id)) invalid();
  if (op==='submit') {
    const {language,crop,topic,rights}=body;
    if (!resourceCrops.includes(crop) || !resourceTopics.includes(topic) ||
        typeof language!=='string' || typeof rights!=='string' ||
        !Object.hasOwn(sourceLanguages,language) || !Object.hasOwn(rightsOptions,rights)) invalid();
    const fields={id,language,crop,topic,rights};
    for (const [name,[,max]] of Object.entries(sourceFields)) {
      const value=body[name];
      if (!valid(value,max,name==='url'?0:name==='summary'?20:3)) invalid();
      if (name!=='summary' && /[\t\r\n]/.test(value)) invalid();
      fields[name]=value.trim();
    }
    if (!isCalendarDate(fields.published) || !isCalendarDate(fields.expires) ||
        fields.published<'1900-01-01' || fields.published>=fields.expires ||
        ((fields.url || rights!=='office') && !official.test(fields.url)) ||
        [fields.title,fields.publisher,fields.scope,fields.summary].some(text=>restricted.test(text))) invalid();
    return fields;
  }
  if (!Number.isInteger(revision) || revision<1 || revision>2147483646) invalid();
  if (op==='draft') {
    if (!valid(advisory,900,10) || restricted.test(advisory)) invalid();
    return {id,revision,advisory:advisory.trim()};
  }
  if (!['approve','return','retire'].includes(op) || !valid(reason,300,3) || (op==='approve' && checked!==true)) invalid();
  return {id,revision,reason:reason.trim(),checked:checked===true};
}

async function call(service,op,a={},req) {
  if (!service) throw new HttpError(503,'Reviewed sources are unavailable. The field guides are still here.');
  const params={p_actor:req?.actor.id ?? null,p_session:req ? sessionId(req.authSession.token,'Sign in again to continue.') : null,op,a};
  const request=service.rpc('cw_fieldlens_knowledge',params);
  // An unavailable optional index must not stall a guide answer or the bulletin board.
  const reply=await (request.abortSignal && ['catalog','count','desk'].includes(op)
    ? request.abortSignal(AbortSignal.timeout(2000)) : request);
  if (reply.error?.code==='42501') throw new HttpError(403,'Check your source review permissions.');
  if (reply.error?.code==='CW409') throw new HttpError(409,'Refresh the source list and check its current status.');
  if (reply.error?.code==='22023') invalid();
  return mutationData(reply);
}

export async function knowledgeDrafts(service,req) {
  const {items,today}=await call(service,'desk',{},req);
  return items.filter(row=>row.state==='approved' && row.expires>=today && row.advisory)
    .map(row=>({id:row.id,title:row.title,crop:row.crop,reference:row.url,message:advisoryText(row),expires:row.expires}));
}

export function registerKnowledge(router,requireSession,service,limit,readLimit) {
  const staff=roleRequired('technician','administrator');
  router.get(sourcePath,readLimit,async(req,res)=>res.json({items:await call(service,'catalog')}));
  router.get(sourcePath+'/desk',requireSession,staff,async(req,res)=>res.json(await call(service,'desk',{},req)));
  router.post(sourcePath+'/desk',requireSession,staff,limit,async(req,res)=>{
    const a=knowledgeInput(req.body);
    if (req.body.op!=='submit' && req.actor.role!=='administrator') throw new HttpError(403,'Administrator access required.');
    res.json(await call(service,req.body.op,a,req));
  });
}

// No user text or identifiers cross the database boundary for retrieval or counts.
export async function consultOffice(service,text,lang,hit) {
  const topic=questionTopic(text,lang);
  if (hit && topic.crop==='Other') topic.crop=hit.guide.crop;
  const [rows]=await Promise.all([
    hit ? call(service,'catalog') : [],
    call(service,'count',{...topic,covered:!!hit}).catch(()=>{}),
  ]);
  return sourcePassage(rows,text,lang,hit?.guide.crop);
}
