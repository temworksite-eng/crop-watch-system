import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tr } from '../public/assets/i18n.js';
import { createGuideIndex, fromGuide, guideNote, investigationSource, questionTopic,
  sourceSearch, sourcePassage } from '../public/assets/guide-search.js';
import { resources } from '../public/assets/resource-catalog.js';
import { answerQuestion } from '../src/routes/bantay.js';
import { guidePassage, relevantGuide } from '../src/assistant/knowledge.js';
import { knowledgeInput } from '../src/routes/knowledge.js';
import { investigationSummary } from '../public/assets/fieldlens-investigations.js';
import { randomUUID } from 'node:crypto';

const library = createGuideIndex(resources,tr);
const questions = [
  ['Brown spots on rice leaves','rice-leaf-symptoms'],
  ['May batik sa dahon ng palay','rice-leaf-symptoms'],
  ['Naay buslot ang dahon sa mais','corn-fall-armyworm'],
  ['Gidunot ang bunga sa kakaw','cacao-pod-changes'],
  ['May dilaw na dahon sa niyog','coconut-palm-observations'],
  ['Nalalanta ang saging','banana-plant-symptoms'],
  ['Nangalaya ang kamatis','vegetable-crop-symptoms'],
  ['Tunnels in sweet potatoes','sweetpotato-feeding-signs'],
  ['What does hopperburn look like?','rice-field-scouting'],
];

test('browser, Android and Bantay rank the same multilingual guide and use existing references', async ()=>{
  const data = async file=>JSON.parse(await readFile(new URL('../mobile/assets/'+file+'.json',import.meta.url)));
  const content=await data('content');
  const copy=new Map((await data('copy')).map(row=>[row[0],row]));
  const mobile=createGuideIndex(content.resources,(value,lang)=>copy.get(value)?.[lang==='fil'?1:2] || value);
  assert.deepEqual(content.resources,resources);
  for (const [question,slug] of questions) {
    for (const index of [library,mobile]) {
      const [best]=index.search(question);
      assert.equal(best.guide.slug,slug,question);
      assert.equal(best.section,guidePassage(question).section);
      assert.equal(index.passage(question).guide.slug,slug);
      assert.ok(best.guide.sources.length);
      for (const text of [fromGuide,guideNote,...best.guide.sections[best.section]]) {
        assert.ok(copy.has(text));
        assert.notEqual(tr(text,'ceb'),text);
        assert.notEqual(tr(text,'fil'),text);
      }
    }
  }
});
test('crop and topic filters, partial words and empty searches stay deterministic',()=>{
  assert.deepEqual(library.search('').map(item=>item.guide),resources);
  assert.equal(library.search('rice',{crop:'Corn'}).length,0);
  assert.equal(library.search('palay',{topic:'Pests'})[0].guide.slug,'rice-field-scouting');
  assert.equal(library.search('armywo')[0].guide.crop,'Corn');
  assert.deepEqual(library.search('zzzzzz'),[]);
  assert.equal(library.search('',{crop:'Rice'}).length,2);
  assert.equal(library.search('cassava').some(x=>x.guide.crop==='Root crops'),false);
});
test('ambiguous symptoms and unlisted crops never borrow a diagnosis or a previous crop',()=>{
  for(const text of ['spots','brown spots on leaves','yellow leaves','rice or corn','naay buslot','a wilted plant']){
    assert.equal(guidePassage(text),null,text);
  }
  assert.equal(relevantGuide('buslot sa dahon',[{question:'mais'}]).crop,'Corn');
  assert.equal(relevantGuide('saging',[{question:'mais'}]).crop,'Banana');
  assert.equal(relevantGuide('mango spots',[{question:'mais'}]),undefined);
  assert.equal(relevantGuide('kamoteng kahoy',[{question:'kamote'}]),undefined);
  assert.equal(relevantGuide('yellow leaves',[{question:'rice'},{question:'mango'}]),undefined);
});
test('Bantay cites a verbatim localized passage during quota outages and avoids sending private context', async()=>{
  const config={token:'fixture',account:'a'.repeat(32)};
  let calls=0;
  const service={rpc:async()=>{calls++;return {data:false};}};
  for(const [lang,question] of [['en',questions[0][0]],['fil',questions[1][0]],['ceb',questions[2][0]]]){
    const answer=await answerQuestion({question,config,service});
    const {guide,section}=guidePassage(question);
    assert.equal(answer.links[1].href,'/knowledge/'+guide.slug);
    assert.ok(answer.message.includes(tr(guide.sections[section][1],lang)));
    assert.ok(answer.message.length<=1000);
    assert.equal(answer.title,'CropWatch guide');
  }
  assert.equal(calls,3);
  for (const fields of [{question:'yellow leaves'}, {question:'Mango leaves have spots'},
    {question:'rice spray dosage'}, {question:'Does corn need treatment? My phone is +639123456789'},
    {question:'rice spots',caseId:'case'}, {question:'corn holes',thread:'private'}]) {
    const result=await answerQuestion({...fields,config,service});
    assert.notEqual(result.title,'AI guidance');
  }
  assert.equal(calls,3);
});
test('only the selected public section and question reach the provider and unsafe replies fall back',async t=>{
  const question='My corn leaves have holes.';
  const {guide,section}=guidePassage(question);
  const args={question, config:{token:'fixture',account:'a'.repeat(32)},service:{rpc:async()=>({data:true})},
    history:[{question:'private previous turn',answer:'private report notes',title:'AI guidance'}]};
  let response='Are several leaves affected? This extra sentence must be omitted.';
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++;
    const messages=JSON.parse(options.body).messages;
    assert.equal(messages.length,2);
    assert.ok(messages[0].content.includes(guide.sections[section][1]));
    assert.ok(!messages[0].content.includes(guide.sections[1-section][1]));
    assert.doesNotMatch(options.body,/private previous turn|private report notes/);
    assert.equal(messages[1].content,question);
    return Response.json({result:{response}});
  });
  const safe=await answerQuestion(args);
  assert.equal(safe.title,'AI guidance');
  assert.match(safe.message,/Are several leaves affected\?/);
  assert.doesNotMatch(safe.message,/extra sentence/);
  for(response of ['How much should you spray?','Can you open https://untrusted.invalid?','Definite disease.','Should I call +639123456789?']){
    const reply=await answerQuestion(args);
    assert.equal(reply.title,'CropWatch guide');
    assert.ok(reply.message.includes(guide.sections[section][1]));
  }
  assert.equal(calls,5);
});


const note={id:randomUUID(),op:'submit',title:'Rice spots after rain',crop:'Rice',topic:'Crop Health',language:'en',
  summary:'Take a photo showing the spots on affected leaves and compare nearby rows.',
  url:'https://caraga.da.gov.ph/field-guide',publisher:'Local agriculture office',scope:'Caraga',
  rights:'office',proof:'Original office guidance',published:'2026-03-12',expires:'2027-02-12'};

test('office proposals require complete metadata and explicit, scoped review actions',()=>{
  const {op,...fields}=note;
  assert.deepEqual(knowledgeInput({...note,state:'approved',actor:'a'}),fields);
  for (const invalid of [{id:1},{language:'es'},{topic:'unlisted'},{proof:''},{published:'2026-02-30'},
    {rights:'open',url:''},{url:'https://da.gov.ph.example.net/'},{url:'javascript:alert()'},
    {url:'https://da.gov.ph@elsewhere.com/'},{summary:'Spray pesticide on leaves immediately.'},
    {summary:'Call 09123456789 for details.'},{title:'CW-1234567'},{title:'Two\nlines'},{op:'approve',reason:'Checked',revision:1}])
    assert.throws(()=>knowledgeInput({...note,...invalid}),{status:422});
  assert.equal(knowledgeInput({...note,url:''}).url,'');
  const decision={op:'approve',id:note.id,reason:'Checked',checked:true,revision:1};
  assert.equal(knowledgeInput(decision).checked,true);
});

test('office search shares aliases, keeps crop and language boundaries and handles unknown crops',()=>{
  assert.equal(sourceSearch([note],'may batik sa dahon ng palay')[0].id,note.id);
  assert.deepEqual(sourceSearch([note],'spots',{crop:'Corn'}),[]);
  assert.equal(sourcePassage([note],'rice spots','fil','Rice'),undefined);
  assert.equal(sourcePassage([note],'rice','en','Rice'),undefined);
  assert.equal(sourcePassage([note],'rice spots','en','Rice').id,note.id);
  assert.equal(investigationSource([note],'Palay','spots','en').id,note.id);
  assert.equal(investigationSource([note],'Palay','holes','en'),null);
  assert.equal(investigationSource([note],'Corn','spots','en'),null);
  assert.deepEqual(questionTopic('naay buslot sa mais','ceb'),{crop:'Corn',subject:'hole',lang:'ceb'});
  assert.deepEqual(questionTopic('a private name','en'),{crop:'Other',subject:'other',lang:'en'});
});

test('Bantay quotes reviewed evidence without sending staff content, chat or case identifiers to a model or counter', async()=>{
  const calls=[];
  const service={rpc:async(name,params)=>{
    calls.push({name,params});
    return {data:params.op==='catalog'?[note]:{}};
  }};
  const input={office:true,actor:{role:'farmer'},service,config:{token:'fixture'},question:'Brown spots on rice leaves'};
  const answer=await answerQuestion(input);
  assert.equal(answer.links[1].href,'/knowledge?source='+note.id);
  assert.ok(answer.message.includes(note.summary) && answer.message.includes(note.publisher));
  assert.ok(!answer.message.includes(note.proof));
  assert.deepEqual(calls.map(c=>c.params.op),['catalog','count']);
  assert.deepEqual(calls[1].params,{p_actor:null,p_session:null,op:'count',a:{crop:'Rice',subject:'spot',lang:'en',covered:true}});
  calls.length=0;
  await answerQuestion({...input,thread:randomUUID()});
  await answerQuestion({...input,question:'what pesticide can I spray on rice?'});
  await answerQuestion({...input,question:'rice spots call 09123456789'});
  assert.equal(calls.length,0);
  await answerQuestion({...input,question:'spots on my mango leaves'});
  assert.equal(calls[0].params.a.covered,false);
  const fallback=await answerQuestion({...input,service:{rpc:async()=>{throw Error('offline');}}});
  assert.equal(fallback.links[1].href,'/knowledge/rice-leaf-symptoms');
});

test('a short follow-up uses the previous crop without saving or forwarding the previous turn',async()=>{
  const calls=[];
  const service={rpc:async(_name,params)=>{
    calls.push(params);
    return {data:params.op==='catalog'?[note]:{}};
  }};
  const answer=await answerQuestion({office:true,actor:{role:'farmer'},service,
    question:'More spots today',history:[{question:'Rice in my private field',answer:'private details'}]});
  assert.equal(answer.links[1].href,'/knowledge?source='+note.id);
  assert.deepEqual(calls[1].a,{subject:'spot',crop:'Rice',lang:'en',covered:true});
  assert.doesNotMatch(JSON.stringify(calls),/private/);
});

test('field summary uses only selected observations, sample and guide and leaves existing notes alone',()=>{
  const entry={day:'2026-01-01',notes:'',inspected:'12',affected:'3',sign:'spots',extent:'patch',evidence:'different',followup:''};
  const guide=resources.find(row=>row.slug==='rice-leaf-symptoms');
  for (const lang of ['en','fil','ceb']) {
    const text=investigationSummary(entry,[{notes:'private report'}],'spots',guide,v=>tr(v,lang));
    assert.ok(text.includes('3 / 12 (25%)') && text.includes(tr(guide.title,lang)));
    assert.ok(text.split('\n').length>=3);
    assert.ok(!text.includes('private report'));
  }
  for (const change of [{notes:'My own summary'},{affected:'20'},{sign:''}])
    assert.equal(investigationSummary({...entry,...change},[],'',guide,tr),'');
});
