// Render real screen components with in-memory API, link and native control substitutes.
// Run with a matching React and react-test-renderer on NODE_PATH (docs/FieldLens.md).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const React = require('react');
const Test = require('react-test-renderer');
const { act } = React;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const mobile = createRequire(path.resolve(__dirname, '../../mobile/package.json'));
const babel = id => mobile('@babel/' + id);
const origin = 'https://fieldlens.example';
const group = {key:'a'.repeat(32),crop:'Rice',area:'Butuan',areaCode:'1630400000',sign:'spots',previous:5,current:10,flagged:true,
  earlier:'2026-10',recent:'2026-11',choice:null,revision:0,cases:[]};
const record = {fieldlensAdvisories:true,counts:{total:4,waiting:1,verified_cases:1,has_area:1,has_observed_date:3},
  timing:{first_average:null,first_median:null,resolution_average:null,resolution_median:null},reassignments:0,
  groups:[],geography:[],fieldlens:[],fieldlensPatterns:[group,{...group,crop:'Corn',area:'Bayugan',areaCode:'1600301000',key:'b'.repeat(32),current:6,flagged:false}]};
const contexts = [];
const localRequests = [], localDrafts = [];
const brief = {id:'fixture-brief',area:group.areaCode,crop:'Rice',sign:'spots',earlier:group.earlier,recent:group.recent,
  state:'requested',requestedAt:'fixture',advisoryId:null};
let target, chosen, sentPlan, refreshed=false, attempts=0;
let keyboardDismissals = 0;
const modules = {
  'react':React, 'react/jsx-runtime':require('react/jsx-runtime'),
  'expo-crypto':{randomUUID:()=> 'fixed-draft'},
  '../../public/assets/fieldlens-advisories.js':require('../../public/assets/fieldlens-advisories.js'),
  '../../public/assets/fieldlens-followups.js':require('../../public/assets/fieldlens-followups.js'),
  '../../public/assets/fieldlens-comparison.js':require('../../public/assets/fieldlens-comparison.js'),
  '../../public/assets/fieldlens-visits.js':require('../../public/assets/fieldlens-visits.js'),
  'expo-image':{Image:'photo'},
  './VoiceNote':{VoiceNote:'voice',VoiceQuery:'voice-query'},
  '../../public/assets/knowledge-sources.js':require('../../public/assets/knowledge-sources.js'),
  '../../public/assets/guide-search.js':require('../../public/assets/guide-search.js'),
  './Help':{Support:'support'},
  './Icons':{Icon:'icon'},
  './Files':{Files:'files'},
  '../../public/assets/location-data.js':require('../../public/assets/location-data.js'),
  'react-native':{Keyboard:{dismiss:()=>{keyboardDismissals++;}},Pressable:'pressable',View:'view',Image:'image',Linking:{openURL:async url=>{target=url;}}},
  './copy':{useCopy:()=>x=>x,useDates:()=>x=>x,CopyLanguage:React.createContext('en')},
  './Typography':{Text:'text'},
  '../assets/caraga.json':mobile('./assets/caraga.json'),
  '../../public/assets/fieldlens-environment.js':require('../../public/assets/fieldlens-environment.js'),
  '../assets/content.json':mobile('./assets/content.json'),
  '../../public/assets/fieldlens-review.js':require('../../public/assets/fieldlens-review.js'),
  '../../public/assets/fieldlens-plans.js':require('../../public/assets/fieldlens-plans.js'),
  '../../public/assets/fieldlens.js':require('../../public/assets/fieldlens.js'),
  './ui':{Busy:'busy',Button:'button',Card:'card',Select:'select',Message:'message',Badge:'badge',Title:'title',
    Page:'page',Skeleton:'skeleton',Field:'field',ActionGrid:'action-grid',colors:{},s:{},errorText:e=>e.message,
    useResource:()=>({data:record,refresh:()=>{refreshed=true;}})},
  './api':{origin,apiUrl:x=>origin+x, api:async(owner,url,options)=>{
    if (url.startsWith('/fieldlens/context/')) {
      contexts.push({owner,url});
      if (contexts.length===1) throw Error('Temporary failure');
      const code=url.split('/').at(-1);
      return {code,area:code==='1630400000'?'Butuan':'Bayugan', weather:owner==='farmer'?{
        area:'Caraga',forecast:'Showers',wind:'Light',lowland:'20–32',upland:'18–24',humidity:'42–85',
        wetness:'0–3',issued:new Date().toISOString(),expires:new Date(Date.now()+3600000).toISOString()}:null,
        vegetation:{ observations:['2026-10','2026-11'].map(month=>({month,mean:0.7,coverage:92,image:'data:image/png;base64,YQ=='})),
          outlook:{month:'2027-01',months:33,baseline:0.019,...(owner==='farmer'
            ?{value:0.75,error:0.015}:{reason:'accuracy',error:0.024})} }};
    }
    if (url.endsWith('/advisory')) { localRequests.push({owner,url,options}); return; }
    if (url==='/field-tools/advisories') {
      localDrafts.push({owner,options});
      if (localDrafts.length===1) throw Error('retry draft');
      return {id:options.body.id};
    }
    attempts++;
    if (attempts===1) throw Error('retry');
    if (attempts===3) throw Object.assign(Error('stale'),{status:409});
    sentPlan={owner,url,options};
    return {pattern:{...group,choice:options.body.choice,revision:1,decided_at:'fixture',
      cases:[{id:'test-case',reference_number:'CW-QA',status:'Under Investigation'}]}};
  }},
};
function screen(name) {
  const source = fs.readFileSync(mobile.resolve('./src/'+name+'.tsx'),'utf8');
  const result = babel('core').transformSync(source,{configFile:false,babelrc:false,filename:'screen.tsx',plugins:[
    [babel('plugin-transform-typescript'),{isTSX:true}],[babel('plugin-transform-react-jsx'),{runtime:'automatic'}],
    babel('plugin-transform-modules-commonjs')]});
  const exports = {};
  new Function('require','exports',result.code)(id=>{assert.ok(modules[id],id);return modules[id];},exports);
  return exports;
}
const copy=new Map(mobile('./assets/copy.json').map(([key,fil,ceb])=>[key,{fil,ceb}]));
modules['./copy'].translate=(value,lang)=>copy.get(value)?.[lang] || value;
modules['../../public/assets/fieldlens-visit-time.js']=require('../../public/assets/fieldlens-visit-time.js');
modules['./VisitTime']=screen('VisitTime');
modules['../../public/assets/fieldlens-visit-checkin.js']=require('../../public/assets/fieldlens-visit-checkin.js');
modules['./VisitCheckin']=screen('VisitCheckin');
modules['../../public/assets/fieldlens-date-request.js']=require('../../public/assets/fieldlens-date-request.js');
modules['../../public/assets/fieldlens-preferred-dates.js']=require('../../public/assets/fieldlens-preferred-dates.js');
modules['../../public/assets/fieldlens-deadline-guide.js']=require('../../public/assets/fieldlens-deadline-guide.js');
modules['../../public/assets/fieldlens-visit-feedback.js']=require('../../public/assets/fieldlens-visit-feedback.js');
modules['../../public/assets/fieldlens-visit-resolution.js']=require('../../public/assets/fieldlens-visit-resolution.js');
modules['./VisitFeedback']=screen('VisitFeedback');
modules['./KnowledgeDesk']=screen('KnowledgeDesk');
const {ContentPage}=screen('Content');
modules['./FieldContext']=screen('FieldContext');
modules['./FieldFollowups']=screen('FieldFollowups');
const {FieldAdvisories}=screen('FieldAdvisories');
const replay=modules['../../public/assets/fieldlens-replay.js']=require('../../public/assets/fieldlens-replay.js');
const replayText=modules['../../public/assets/fieldlens-replay-copy.js']=require('../../public/assets/fieldlens-replay-copy.js');
modules['./FieldReplay']=screen('FieldReplay');
const matches=modules['../../public/assets/fieldlens-match-study.js']=require('../../public/assets/fieldlens-match-study.js');
modules['./MatchStudy']=screen('MatchStudy');
const questions=modules['../../public/assets/fieldlens-question-review.js']=require('../../public/assets/fieldlens-question-review.js');
const qCopy=modules['../../public/assets/fieldlens-question-copy.js']=require('../../public/assets/fieldlens-question-copy.js');
modules['./QuestionReview']=screen('QuestionReview');
const research=require('../../public/assets/fieldlens-research.js');
const dashboardCopy=modules['../../public/assets/fieldlens-research-copy.js']=require('../../public/assets/fieldlens-research-copy.js');
modules['../../public/assets/fieldlens-research-session.js']=require('../../public/assets/fieldlens-research-session.js');
modules['expo-file-system']={Directory:{}};
modules['./ResearchDashboard']=screen('ResearchDashboard');
const evidence=modules['../../public/assets/fieldlens-evidence.js']=require('../../public/assets/fieldlens-evidence.js');
modules['./EvidenceDashboard']=screen('EvidenceDashboard');
const trends=modules['../../public/assets/fieldlens-trends.js']=require('../../public/assets/fieldlens-trends.js');
modules['./EvidenceTrends']=screen('EvidenceTrends');
const {Analytics}=screen('Analytics');
modules['../../public/assets/fieldlens-study.js']=require('../../public/assets/fieldlens-study.js');
modules['./FieldLens']=screen('FieldLens');
modules['./FieldStudy']=screen('FieldStudy');
const {FieldLens,FieldGuide}=modules['./FieldLens'];
const coach=modules['../../public/assets/fieldlens-coach.js']=require('../../public/assets/fieldlens-coach.js');
modules['./device']={};
modules['./PhotoTools']={};
modules['./evidence-coach']=screen('evidence-coach');
const replies=modules['../../public/assets/fieldlens-replies.js']=require('../../public/assets/fieldlens-replies.js');
modules['./ReplyGuide']=screen('ReplyGuide');
const caseBrief=modules['../../public/assets/fieldlens-brief.js']=require('../../public/assets/fieldlens-brief.js');
modules['./CaseBrief']=screen('CaseBrief');
const nextSteps=modules['../../public/assets/fieldlens-next.js']=require('../../public/assets/fieldlens-next.js');
modules['./FarmerSteps']=screen('FarmerSteps');
const {Report}=screen('Report');
modules['./FieldComparison']=screen('FieldComparison');
const {FieldLensReview}=screen('FieldLensReview');
async function exercise() {
  let instance;
  const mount=async (Component,props)=>act(()=>{instance=Test.create(React.createElement(Component,props));});
  const unmount=async ()=>act(()=>instance.unmount());
  const items=name=>instance.root.findAllByType(name);
  const find=(name,label)=>items(name).find(e=>e.props.label===label)?.props;
  const button=label=>find('button',label);
  const select=(label,value)=>act(async()=>find('select',label).onChange(value));
  const press=label=>act(async()=>{await button(label).onPress();});
  if(['--visit-backup-dates','--visit-schedule-priority','--visit-shortlist-priority','--visit-shortlist-swap','--visit-browse-nearby','--visit-nearby-dates','--visit-locate-date','--visit-filter-suggestions','--visit-task-limit','--visit-lighter','--visit-earlier','--visit-reference','--visit-shortlist','--visit-weekdays','--visit-free-dates','--visit-request-impact','--visit-suggestion-compare','--visit-expired-requests','--visit-date-request','--visit-preferred-dates','--visit-date-alternative','--visit-suggestion-reply'].includes(process.argv[2])){
    const {FieldVisit}=screen('FieldVisits');
    let activate,error,reads=0,confirm=true,writes=[],prompt,newVisit;
    const extraTasks=i=>['--visit-backup-dates','--visit-schedule-priority','--visit-shortlist-priority','--visit-shortlist-swap','--visit-browse-nearby','--visit-nearby-dates','--visit-locate-date','--visit-filter-suggestions'].includes(process.argv[2])?(i===3?2:i===10?1:i===24?3:0):
      process.argv[2]==='--visit-task-limit'?(i===24?3:i===10?1:0):
      process.argv[2]==='--visit-lighter' && i===24?2:0;
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>{prompt=message;if(confirm)options[1].onPress();}};
    const visit={today:'2027-01-02',day:'2027-01-01',state:'completed',revision:3,active:true};
    const stamp='2027-01-01T01:00:00Z';
    const feedback={day:visit.day,visitRevision:3,revision:2,submitted:stamp,response:'follow_up',
      acknowledged:stamp,resolutionEnabled:true};
    let record={day:visit.day,visitRevision:3,feedbackRevision:2,revision:1,stage:'planned',today:visit.today,
      due:visit.today,step:"contact",updated:stamp,deadlineGuide:true};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      if(path.endsWith('/feedback')){assert.ok(!options.method);return feedback;}
      if(path.endsWith('/resolution/preferred-dates')){
        assert.equal(role,'farmer');assert.ok(!options.method);reads++;
        if(error)throw Object.assign(new Error(),{status:error});
        return {...record,role,requestRevision:record.dateRequest.revision,asOf:'2027-01-02T00:00:00Z',
          days:Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10),
            confirmed:i===1 || i===newVisit?1:0,proposed:0,followups:extraTasks(i),checks:0,plans:0}))};
      }
      if(path.endsWith('/resolution/dates')){
        assert.ok(!options.method);reads++;
        if(error)throw Object.assign(new Error(),{status:error});
        const dates=role==='technician'?Array.from({length:31},(_,i)=>
          new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10)):[record.due];
        return {...record,role,asOf:'2027-01-02T00:00:00Z',days:dates.map((date,i)=>({
          date,confirmed:i===0?1:0,proposed:0,followups:1+extraTasks(i),checks:role==='farmer'?0:1,plans:0,
        }))};
      }
      if(path.endsWith('/suggestion-reply')){
        assert.equal(role,'farmer');assert.equal(options.method,'PUT');
        assert.deepEqual(options.body,{action:'decline',date:record.alternative,requestRevision:2,
          visitRevision:3,feedbackRevision:2,revision:1});
        if(error)throw Object.assign(new Error(),{status:error});
        writes.push(options.body.action);
        record.suggestionReply={date:record.alternative,declinedAt:stamp};
        record.freshDates=true;
        delete record.alternative;delete record.canDeclineSuggestion;
        record.dateRequest.revision++;
        return record;
      }
      if(path.endsWith('/date-alternative')){
        const body=options.body;
        assert.equal(role,'technician');assert.equal(options.method,'PUT');assert.equal(body.action,'suggest');
        assert.equal(body.requestRevision,record.dateRequest.revision);assert.equal(body.revision,record.revision);
        if(error)throw Object.assign(new Error(),{status:error});
        writes.push(body.action);
        record.alternative=body.date;
        record.dateRequest={...record.dateRequest,state:'kept',revision:body.requestRevision+1,updated:stamp};
        return record;
      }
      if(path.endsWith('/date-request')){
        delete record.alternative;
        assert.equal(options.method,'PUT');
        const body=options.body,previous=record.dateRequest;
        assert.equal(body.visitRevision,3);assert.equal(body.feedbackRevision,2);
        assert.equal(body.revision,record.revision);assert.equal(body.requestRevision,previous.revision);
        writes.push(body.action);
        if(error)throw Object.assign(new Error(),{status:error});
        record.dateRequest={state:{request:'pending',withdraw:'withdrawn',keep:'kept',accept:'accepted'}[body.action],
          date:body.action==='withdraw'?null:body.date||previous.date,revision:previous.revision+1,updated:stamp};
        if(body.action==='accept'){record.due=previous.date;record.revision++;}
      } else assert.equal(path,'/incidents/report/visit/resolution');
      return record;
    };
    const show=role=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',feedback:true}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    const send='Request a different date',withdraw='Withdraw date request';
    const accept='Accept requested date',keep='Keep current deadline',field='Preferred date';
    await show('farmer');assert.ok(!button(send));await unmount();
    record.dateRequest={state:'none',revision:0,date:null,updated:null};
    if(['--visit-backup-dates','--visit-schedule-priority','--visit-shortlist-priority','--visit-shortlist-swap'].includes(process.argv[2])){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
        browseNearby:true,nearbyDates:true,locateDate:true,filterSuggestions:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const near='Closest matching dates';
      const alt='Alternative date (Other tasks)',chosen='2027-01-26';
      async function open(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await select(role==='farmer'?picker:alt,chosen);await press(toggle);
      }
      const monday='Monday, 2027-01-25',friday='Friday, 2027-01-22';
      const add='Add by replacing · '+friday,replace='Replace '+monday,undo='Undo replacement';
      const cancel='Cancel replacement',review='Compare dates · 3 / 3';
      async function full(role){
        await open(role);await press(near);await press('Earlier · 21');
        for(const label of [monday,'Sunday, 2027-01-24','Saturday, 2027-01-23'])await press('Shortlist · '+label);
        await press('More nearby dates');
      }
      await full('farmer');assert.ok(!button(add) && button('Shortlist · '+friday).disabled);await unmount();
      record.shortlistSwap=true;
      if(process.argv[2]==='--visit-backup-dates'){
        const check='Check all matching dates',browse='Show backup dates · 24',hide='Hide backup dates';
        const more='Next backup',prev='Previous backup',close='Closest to deadline';
        const first='Saturday, 2027-01-02',third='Sunday, 2027-01-03',fifth='Tuesday, 2027-01-05';
        const swap=day=>'Add by replacing · '+day;
        record.shortlistPriority=true;
        record.schedulePriority=true;
        await full('farmer');await press(review);await press(check);assert.ok(!button(browse));await unmount();
        record.backupDates=true;
        await show('administrator');assert.ok(!button(check) && !button(browse));await unmount();
        for(const role of ['farmer','technician']){
          const early=role==='farmer'?first:third;
          await full(role);await press(review);await press(monday);await press(check);await press(browse);
          assert.ok(button(hide).selected && button(prev).disabled && button(swap(fifth)));
          await press(swap(fifth));
          const stale=button(replace).onPress;
          await press(more);await act(async()=>{stale();});
          assert.ok(button(swap('Thursday, 2027-01-07')) && !button(undo) && !button(replace));
          await press(close);assert.ok(button(prev).disabled && button(swap(early)));
          await press(more);await press(prev);await press(swap(early));await press(cancel);
          assert.ok(button(monday).selected);
          await press(swap(early));await press(replace);
          assert.ok(!button(monday) && button(browse) && button(undo));
          await press(undo);assert.ok(button(monday).selected && button(browse));
          await press('Remove · 2027-01-23');await press('Show backup dates · 25');
          const addBackup='Shortlist · '+early;
          const old=button(addBackup).onPress;
          await press(hide);await act(async()=>{old();});assert.ok(button('Show backup dates · 25'));
          await press('Show backup dates · 25');await press(addBackup);
          assert.ok(button(browse) && !button(addBackup));
          assert.equal(find('select',role==='farmer'?picker:alt).value,chosen);assert.deepEqual(writes,[]);
          await unmount();
        }
        await full('technician');await press(review);await press(check);await press(close);await press(browse);
        await press(swap(third));await press(replace);
        await press(items('button').find(x=>x.props.label.startsWith('Use Sunday, 2027-01-03 · Other tasks · 2')).props.label);
        assert.equal(find('select',alt).value,'2027-01-03');
        confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
        confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
        assert.equal(record.alternative,'2027-01-03');assert.equal(record.due,'2027-01-06');
        await unmount();
        console.log('Android Phase 65 backup dates, pagination, stale controls, undo and suggestion confirmation passed.');
        return;
      }
      if(process.argv[2]==='--visit-schedule-priority'){
        const check='Check all matching dates',hide='Hide schedule comparison',close='Closest to deadline';
        const first='Saturday, 2027-01-02',third='Sunday, 2027-01-03',fifth='Tuesday, 2027-01-05';
        const swap=day=>'Add by replacing · '+day;
        record.shortlistPriority=true;
        await full('farmer');await press(review);assert.ok(button(close) && !button(check));await unmount();
        record.schedulePriority=true;
        await show('administrator');assert.ok(!button(check));await unmount();
        for(const role of ['farmer','technician']){
          const best=role==='farmer'?first:third;
          await full(role);await press(review);await press(monday);await press(check);
          assert.ok(button(hide).selected && button(swap(best)));
          await press(swap(best));
          const stale=button(replace).onPress;
          await press(close);await act(async()=>{stale();});
          assert.ok(button(swap(fifth)) && !button(undo) && !button(replace));
          await press(swap(fifth));await press(cancel);assert.ok(button(monday).selected);
          await press(swap(fifth));await press(replace);
          assert.ok(!button(monday) && !button(swap(fifth)) && button(undo));
          await press(undo);assert.ok(button(monday).selected && button(swap(fifth)));
          await press('Remove · 2027-01-23');
          const addMatch='Shortlist · '+fifth;
          const old=button(addMatch).onPress;
          await press(hide);await act(async()=>{old();});assert.ok(button('Back to matches') && button(check));
          await press(check);await press('Fewest tasks');assert.ok(button('Shortlist · '+best));
          await press(close);await press(addMatch);
          assert.ok(button('Remove · 2027-01-05') && !button(addMatch));
          assert.equal(find('select',role==='farmer'?picker:alt).value,chosen);assert.deepEqual(writes,[]);
          await unmount();
        }
        await full('technician');await press(review);await press(check);await press(swap(third));await press(replace);
        await press(items('button').find(x=>x.props.label.startsWith('Use Sunday, 2027-01-03 · Other tasks · 2')).props.label);
        assert.equal(find('select',alt).value,'2027-01-03');
        confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
        confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
        assert.equal(record.alternative,'2027-01-03');assert.equal(record.due,'2027-01-06');
        await unmount();
        console.log('Android Phase 64 all matching dates, isolated schedules, stale actions, undo and confirmation passed.');
        return;
      }
      if(process.argv[2]==='--visit-shortlist-priority'){
        const soon='Earliest date',light='Fewest tasks',closest='Closest to deadline';
        const set='Set as reference · Saturday, 2027-01-23';
        await full('farmer');await press(review);assert.ok(!button(soon));await unmount();
        record.shortlistPriority=true;
        await show('administrator');assert.ok(!button(soon) && !button(set));await unmount();
        for(const role of ['farmer','technician']){
          await full(role);await press(review);
          assert.ok(button(soon).selected && button(set));
          const stale=button(set).onPress;
          await press(light);await act(async()=>{stale();});
          assert.ok(button(light).selected && button(set));
          await press(set);assert.ok(button('Saturday, 2027-01-23').selected);
          await press(closest);assert.ok(button(closest).selected && !button(set));
          await press('Find earlier dates');assert.ok(!button(soon));
          await press('Back to matches');
          await press('Before deadline only');await press(review);
          assert.ok(!button(soon));await press('Back to matches');await press('Before deadline only');
          await press(review);await press(monday);await press(light);
          assert.ok(button(set));await press('Back to matches');
          await press('Earlier · 21');await press('More nearby dates');await press(add);await press(replace);
          await press(review);assert.ok(button('Set as reference · '+friday));
          await press(undo);assert.ok(button(monday).selected && button(set));
          assert.equal(find('select',role==='farmer'?picker:alt).value,chosen);assert.deepEqual(writes,[]);
          await unmount();
        }
        await full('technician');await press(review);await press(set);
        await press(items('button').find(x=>x.props.label.startsWith('Use Saturday, 2027-01-23 · Other tasks · 2')).props.label);
        assert.equal(find('select',alt).value,'2027-01-23');
        confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
        confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
        assert.equal(record.alternative,'2027-01-23');assert.equal(record.due,'2027-01-06');
        await unmount();
        console.log('Android Phase 63 priority modes, privacy, stale action, filters, replacement undo and suggestion passed.');
        return;
      }
      await show('administrator');assert.ok(!button(near) && !button(undo));await unmount();
      await full('farmer');await press(add);assert.ok(button(replace));
      const stale=button(replace).onPress;
      await press(cancel);await act(async()=>{stale();});
      assert.ok(!button(undo) && button(add));
      await press(review);await press(monday);await press('Back to matches');
      await press(add);await press(replace);
      assert.ok(button('Remove · '+friday));assert.ok(button(undo));
      assert.equal(find('select',picker).value,chosen);assert.deepEqual(writes,[]);
      await press(review);assert.ok(!button('Find earlier dates'));await press(undo);
      assert.ok(button('Find earlier dates') && button('Remove · 2027-01-25'));
      await press('Back to matches');await press(add);await press(replace);
      await select(limit,'0');assert.ok(button(undo));await press(undo);
      assert.equal(find('select',limit).value,'0');assert.equal(find('select',picker).value,chosen);
      await select(limit,'');await press('Earlier · 21');await press('More nearby dates');
      await press(add);const old=button(replace).onPress;
      newVisit=20;await press('Refresh schedule');await act(async()=>{old();});
      assert.ok(!button(undo) && !button(replace) && !button(add));assert.deepEqual(writes,[]);
      error=409;await press('Refresh schedule');assert.ok(!button(toggle));error=null;
      await unmount();newVisit=undefined;
      await full('technician');await press(add);await press(replace);
      assert.equal(find('select',alt).value,chosen);assert.deepEqual(writes,[]);
      await press('Use '+friday);assert.equal(find('select',alt).value,'2027-01-22');
      await press(undo);assert.equal(find('select',alt).value,'2027-01-22');
      confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
      confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-22');assert.equal(record.due,'2027-01-06');
      await unmount();
      console.log('Android Phase 62 replacement, capacity, undo, reference, stale, cancel and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-browse-nearby'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
        nearbyDates:true,locateDate:true,filterSuggestions:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const before='Before deadline only';
      const near='Closest matching dates';
      const alt='Alternative date (Other tasks)',chosen='2027-01-26';
      async function open(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await select(role==='farmer'?picker:alt,chosen);await press(toggle);
      }
      const earlier='Earlier · 21',later='Later · 6',next='More nearby dates',back='Previous nearby dates';
      const pin=label=>'Shortlist · '+label,remove=label=>'Remove · '+label;
      const mon='Monday, 2027-01-25',fri='Friday, 2027-01-22',wed='Wednesday, 2027-01-27';
      await open('farmer');await press(near);
      assert.ok(button('Use '+mon) && !button(earlier) && !button(pin(mon)));await unmount();
      record.browseNearby=true;
      await show('administrator');assert.ok(!button(near));await unmount();
      await open('farmer');await press(near);await press(earlier);
      assert.ok(button(back).disabled && button(pin(mon)));
      const old=button(pin(mon)).onPress;
      await press(next);assert.ok(button(pin(fri)));
      await act(async()=>{old();});assert.ok(!button('Compare dates · 1 / 3'));
      await press(pin(fri));await press(back);await press(pin(mon));
      await press(later);await press(pin(wed));
      assert.ok(button('Shortlist · Thursday, 2027-01-28').disabled);
      await press('Compare dates · 3 / 3');assert.ok(!button(near));
      await press('Back to matches');assert.ok(button(remove(wed)));
      await press(remove(wed));await press(earlier);assert.ok(button(remove(mon)));
      newVisit=23;await press('Refresh schedule');
      assert.ok(!button(remove(mon)) && button('Compare dates · 1 / 3'));
      assert.equal(find('select',picker).value,chosen);
      await press(next);await select(limit,'0');assert.ok(button('Closest').selected);
      await press(before);assert.ok(!button(later));
      assert.deepEqual(writes,[]);await press(near);await press(near);
      assert.ok(button('Closest').selected);await select(picker,'');assert.ok(!button(near));
      error=409;await press('Refresh schedule');assert.ok(!button(toggle));error=null;await unmount();
      newVisit=undefined;await open('technician');await press(near);await press(earlier);
      await press(next);await press(pin(fri));assert.equal(find('select',alt).value,chosen);
      await press('Use '+fri);assert.equal(find('select',alt).value,'2027-01-22');
      assert.ok(button('Remove · 2027-01-22'));assert.ok(button(accept).disabled);
      confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
      confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-22');assert.equal(record.due,'2027-01-06');
      await unmount();
      console.log('Android Phase 61 paging, shared shortlist, capacity, refresh, filter reset, roles and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-nearby-dates'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
        locateDate:true,filterSuggestions:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const add=day=>'Shortlist · 2027-01-'+day,undo='Undo filter changes',before='Before deadline only';
      const adjust='Adjust filters and show date',near='Closest matching dates';
      const alt='Alternative date (Other tasks)',chosen='2027-01-26';
      async function open(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await select(role==='farmer'?picker:alt,chosen);await press(toggle);
      }
      const prev='Use Monday, 2027-01-25',next='Use Wednesday, 2027-01-27';
      await open('farmer');assert.ok(!button(near));await unmount();
      record.nearbyDates=true;
      await show('administrator');assert.ok(!button(near) && !button(toggle));await unmount();
      await open('farmer');await press(near);
      assert.ok(button(prev) && button(next));assert.equal(find('select',picker).value,chosen);
      await press(near);assert.ok(!button(prev));await press(near);
      const stale=button(prev).onPress;
      newVisit=23;await press('Refresh schedule');
      assert.ok(!button(prev) && button('Use Sunday, 2027-01-24'));
      await act(async()=>{stale();});assert.equal(find('select',picker).value,chosen);
      await press(next);assert.equal(find('select',picker).value,'2027-01-27');
      assert.ok(button(add('27')) && !button(prev));await press(add('27'));
      await press('Compare dates · 1 / 3');assert.ok(!button(near));await press('Back to matches');
      await select(picker,chosen);await select(limit,'0');await press(before);await press(near);
      assert.ok(button('Use Saturday, 2027-01-02') && !button(next));
      await press(adjust);assert.ok(button(undo) && button(next));await press(next);
      await press(undo);assert.equal(find('select',picker).value,'2027-01-27');
      assert.equal(find('select',limit).value,'0');assert.deepEqual(writes,[]);
      await select(picker,'');assert.ok(!button(near));
      error=409;await press('Refresh schedule');assert.ok(!button(near) && !button(toggle));
      error=null;newVisit=undefined;await unmount();
      await open('technician');await press(near);await press(prev);
      assert.equal(find('select',alt).value,'2027-01-25');assert.ok(button(add('25')));
      assert.ok(button(accept).disabled);assert.deepEqual(writes,[]);
      confirm=false;await press('Keep deadline and suggest date');assert.deepEqual(writes,[]);
      confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-25');assert.equal(record.due,'2027-01-06');
      assert.ok(!button(near));await unmount();
      console.log('Android Phase 60 closest dates, filters, stale refresh, undo, confirmation and roles passed.');
      return;
    }
    if(process.argv[2]==='--visit-locate-date'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
        filterSuggestions:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const add=day=>'Shortlist · 2027-01-'+day,undo='Undo filter changes',before='Before deadline only';
      const adjust='Adjust filters and show date',jump='Find my selected date';
      const alt='Alternative date (Other tasks)',chosen='2027-01-26';
      async function open(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await select(role==='farmer'?picker:alt,chosen);await press(toggle);
      }
      await open('farmer');assert.ok(!button(jump) && !button(adjust));await unmount();
      record.locateDate=true;
      await show('administrator');assert.ok(!button(toggle) && !button(jump));await unmount();
      await open('farmer');assert.ok(button(jump));await press(jump);
      assert.ok(button(add('26')) && !button(undo) && !button(jump));
      await press(add('26'));await press('Any day');await press(add('02'));
      await press('Saturday · 5');await select(limit,'0');await press(before);
      assert.ok(button(adjust) && !button(jump));
      await press(adjust);assert.ok(button('Remove · 2027-01-26') && button(undo));
      assert.equal(find('select',limit).value,'3');assert.equal(find('select',picker).value,chosen);
      await press('Previous dates');await press(jump);assert.ok(button(undo));
      await press(undo);assert.equal(find('select',limit).value,'0');assert.ok(button(adjust));
      await press('Compare dates · 2 / 3');assert.ok(!button(adjust));
      await press('Back to matches');assert.ok(button(adjust));
      newVisit=24;await press('Refresh schedule');assert.ok(!button(adjust) && !button(jump));
      assert.equal(find('select',picker).value,chosen);assert.equal(reads,3);
      await select(picker,'2027-01-12');assert.ok(button(adjust));await press(adjust);
      await select(limit,'0');assert.ok(!button(undo));await select(picker,'');assert.ok(!button(adjust));
      error=409;await press('Refresh schedule');assert.ok(!button(toggle));error=null;await unmount();
      newVisit=undefined;await open('technician');await select(limit,'2');await press(adjust);
      assert.equal(find('select',limit).value,'5');assert.ok(button(add('26')));
      await press(undo);assert.equal(find('select',alt).value,chosen);assert.deepEqual(writes,[]);
      assert.ok(button(accept).disabled);await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,chosen);assert.equal(record.due,'2027-01-06');
      assert.ok(!button(jump) && !button(adjust));await unmount();
      console.log('Android Phase 59 selected date, direct page, combined changes, undo, refresh and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-filter-suggestions'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,dateTaskLimit:true,
        due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const add=day=>'Shortlist · 2027-01-'+day,review='Compare dates · 2 / 3';
      const undo='Undo filter changes',later='Include dates after the deadline',before='Before deadline only';
      async function open(role,pair=false){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await press(toggle);await press('Tuesday · 4');
        if(pair){
          await press(add('05'));await press('More dates');await press(add('26'));
          await select(picker,'2027-01-12');
        }
        await select(limit,role==='farmer'?'0':'2');await press(before);
      }
      await open('farmer');assert.ok(!button(later) && !has('Filter suggestions'));await unmount();
      record.filterSuggestions=true;
      await show('administrator');assert.ok(!button(toggle) && !button(later));await unmount();
      await open('farmer',true);
      assert.ok(has('Filter suggestions') && button('Add Saturday') && button(later));
      await press('Raise task limit to 2');assert.equal(find('select',limit).value,'2');
      assert.ok(button('Remove · 2027-01-05') && button(undo));
      await press(undo);assert.equal(find('select',limit).value,'0');assert.ok(button(later));
      await press(review);await press('Tuesday, 2027-01-26');await press('Find lighter dates');
      assert.ok(!button('Raise task limit to 2') && button(later));
      await press(later);assert.ok(button(add('19')) && !button(add('12')));
      await press(undo);await press('Find earlier dates');await press('Add Saturday');
      assert.ok(button(add('02')) && button(undo));await press(undo);
      await press('Back to matches');assert.ok(button('Raise task limit to 2'));
      await press(later);await press('Refresh schedule');
      assert.ok(button(undo) && button(add('19')));assert.equal(find('select',picker).value,'2027-01-12');
      await press(undo);newVisit=17;await press('Refresh schedule');
      assert.ok(!button(later) && button('Add Saturday'));assert.equal(find('select',picker).value,'2027-01-12');
      await press('Add Saturday');await select(limit,'1');assert.ok(!button(undo));
      await press(toggle);await press(toggle);assert.ok(!button(undo) && !button(review));
      error=409;await press('Refresh schedule');assert.ok(!button(toggle));error=null;await unmount();
      newVisit=undefined;await open('technician');
      assert.ok(button('Add Sunday') && !button('Add Saturday') && button('Raise task limit to 4'));
      assert.ok(!button(accept).disabled);await press(later);
      assert.ok(button(add('19')) && !button(add('12')));
      const use=items('button').find(x=>x.props.label.startsWith('Use Tuesday, 2027-01-19 · Other tasks · 2')).props.label;
      await press(use);await press(undo);assert.ok(button(accept).disabled);
      assert.deepEqual(writes,[]);await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-19');assert.equal(record.due,'2027-01-06');
      assert.ok(!button(undo));await unmount();
      console.log('Android Phase 58 filter suggestions, undo, privacy, earlier and lighter, refresh and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-task-limit'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,lighterDates:true,due:'2027-01-06',
        dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',limit='Maximum other tasks',picker='Preferred date (Other tasks)';
      const add=day=>'Shortlist · 2027-01-'+day,compare='Compare dates · 2 / 3',ref='Tuesday, 2027-01-26';
      const control=()=>find('select',limit);
      async function open(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await press(toggle);
      }
      await open('farmer');assert.ok(!control());await unmount();
      record.dateTaskLimit=true;
      await show('administrator');assert.ok(!button(toggle) && !control());await unmount();
      await open('farmer');assert.equal(control().value,'');
      await press('Tuesday · 4');
      assert.deepEqual(control().options.map(o=>o.label),['No limit · 4 dates','0 · 2 dates','1 · 3 dates','2 · 3 dates','3 · 4 dates']);
      await press(add('05'));await press('More dates');await press(add('26'));
      await select(picker,'2027-01-12');await select(limit,'0');
      assert.ok(button('Tuesday · 2') && button(add('19')) && !button(add('12')));
      assert.equal(find('select',picker).value,'2027-01-12');
      await press(compare);assert.ok(!control() && has('Maximum other tasks · 0'));
      await press(ref);await press('Find lighter dates');
      assert.ok(button(add('19')) && !button(add('12')));
      await press('Find earlier dates');assert.ok(button(add('19')) && !button(add('12')));
      await press('Back to matches');assert.equal(control().value,'0');
      await press('Before deadline only');assert.equal(control().options[0].label,'No limit · 1 date');
      await press('Before deadline only');await select(limit,'1');
      newVisit=10;await press('Refresh schedule');
      assert.equal(control().value,'1');assert.ok(!button(add('12')) && button('Tuesday · 2'));
      assert.equal(find('select',picker).value,'2027-01-12');assert.equal(reads,3);
      await press(toggle);await press(toggle);assert.equal(control().value,'');assert.ok(!button(compare));
      error=409;await press('Refresh schedule');assert.ok(!control());error=null;await unmount();
      await open('technician');await press('Tuesday · 4');await select(limit,'0');
      assert.ok(has('No matching day is within your task limit. Raise it or choose No limit.'));
      assert.ok(!button(add('05')) && button('Tuesday · 0') && !button(accept).disabled);
      await select(limit,'2');assert.ok(button(add('05')) && button(add('19')) && !button(add('12')));
      const use=items('button').find(x=>x.props.label.startsWith('Use Tuesday, 2027-01-19 · Other tasks · 2')).props.label;
      await press(use);await select(limit,'0');assert.ok(button(accept).disabled);
      assert.deepEqual(writes,[]);await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-19');assert.equal(record.due,'2027-01-06');
      assert.ok(!control());await unmount();
      console.log('Android Phase 57 workload limit, scope, search, refresh, manual choice and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-lighter'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,earlierDates:true,due:'2027-01-06',
        dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',picker='Preferred date (Other tasks)',findEarlier='Find earlier dates';
      const add=day=>'Shortlist · 2027-01-'+day,back='Back to shortlist',ref='Tuesday, 2027-01-26';
      async function openPair(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await press(toggle);await press('Tuesday · 4');await press(add('05'));await press('More dates');
        await press(add('26'));await press('Compare dates · 2 / 3');assert.ok(!button(findEarlier));await press(ref);
      }
      const lighter='Find lighter dates';
      await openPair('farmer');assert.ok(button(findEarlier) && !button(lighter));await unmount();
      record.lighterDates=true;
      await show('administrator');assert.ok(!button(toggle) && !button(lighter));await unmount();
      await openPair('farmer');
      assert.ok(has('Earlier dates have no extra tasks. Lighter dates have fewer tasks and can be later.'));
      await press(lighter);
      assert.ok(has('14 days earlier · 2 fewer tasks') && has('7 days earlier · 2 fewer tasks'));
      assert.equal(find('select',picker).value,'');assert.equal(reads,2);
      await press('Tuesday, 2027-01-05');
      assert.ok(has('Your reference already has zero tasks. Choose another reference or look for earlier dates.'));
      await press(ref);await press(findEarlier);assert.ok(button(lighter) && !button(findEarlier));
      await press(lighter);await press('Use Tuesday, 2027-01-12 · Other tasks · 0 · 6 days after deadline');
      newVisit=10;await press('Refresh schedule');assert.ok(!button(add('12')) && button(add('19')));
      assert.equal(find('select',picker).value,'2027-01-12');
      await press(back);await press('Back to matches');await press('Any day');await press('Compare dates · 2 / 3');
      await press(lighter);await press('More dates');await press('Previous dates');await press(add('02'));
      assert.ok(button(lighter));await press(lighter);assert.ok(button(add('07')).disabled);
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('Tuesday, 2027-01-12'));
      newVisit=24;await press('Refresh schedule');assert.ok(!button(lighter) && !button(back));
      assert.equal(find('select',picker).value,'2027-01-12');await unmount();
      newVisit=undefined;await openPair('farmer');await press(lighter);error=409;await press('Refresh schedule');
      assert.ok(!button(back) && button('Change requested date').disabled);error=null;await unmount();
      await openPair('technician');await press(lighter);
      assert.ok(has('14 days earlier · 2 fewer tasks') && !button(accept).disabled);
      const use=items('button').find(x=>x.props.label.startsWith('Use Tuesday, 2027-01-12 · Other tasks · 2')).props.label;
      await press(use);assert.ok(button(accept).disabled);assert.deepEqual(writes,[]);
      confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-12');assert.equal(record.due,'2027-01-06');
      assert.ok(!button(back));await unmount();
      console.log('Android Phase 56 lighter dates, filters, capacity, refresh, stale and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-earlier'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,dateReference:true,due:'2027-01-06',
        dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',picker='Preferred date (Other tasks)',findEarlier='Find earlier dates';
      const add=day=>'Shortlist · 2027-01-'+day,back='Back to shortlist',ref='Tuesday, 2027-01-26';
      async function openPair(role){
        await show(role);await press(role==='farmer'?'Compare my dates':'Compare follow-up dates');
        await press(toggle);await press('Tuesday · 4');await press(add('05'));await press('More dates');
        await press(add('26'));await press('Compare dates · 2 / 3');assert.ok(!button(findEarlier));await press(ref);
      }
      await openPair('farmer');assert.ok(!button(findEarlier));await unmount();
      record.earlierDates=true;
      await show('administrator');assert.ok(!button(toggle) && !button(findEarlier));await unmount();
      await openPair('farmer');await press(findEarlier);
      assert.ok(has('14 days earlier · Same task count') && has('7 days earlier · Same task count'));
      assert.equal(find('select',picker).value,'');assert.equal(reads,2);
      await press('Tuesday, 2027-01-05');assert.ok(!button(add('12')) && !button(add('19')));
      await press(ref);await press('Use Tuesday, 2027-01-12 · Other tasks · 0 · 6 days after deadline');
      newVisit=10;await press('Refresh schedule');assert.ok(!button(add('12')) && button(add('19')));
      assert.equal(find('select',picker).value,'2027-01-12');
      await press(back);await press('Back to matches');await press('Any day');await press('Compare dates · 2 / 3');
      await press(findEarlier);await press('More dates');await press('Previous dates');await press(add('02'));
      assert.ok(button(findEarlier));await press(findEarlier);assert.ok(button(add('07')).disabled);
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('Tuesday, 2027-01-12'));
      newVisit=24;await press('Refresh schedule');assert.ok(!button(findEarlier) && !button(back));
      assert.equal(find('select',picker).value,'2027-01-12');await unmount();
      newVisit=undefined;await openPair('farmer');await press(findEarlier);error=409;await press('Refresh schedule');
      assert.ok(!button(back) && button('Change requested date').disabled);error=null;await unmount();
      await openPair('technician');await press(findEarlier);
      assert.ok(has('14 days earlier · Same task count') && !button(accept).disabled);
      const use=items('button').find(x=>x.props.label.startsWith('Use Tuesday, 2027-01-12 · Other tasks · 2')).props.label;
      await press(use);assert.ok(button(accept).disabled);assert.deepEqual(writes,[]);
      confirm=true;await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.alternative,'2027-01-12');assert.equal(record.due,'2027-01-06');
      assert.ok(!button(back));await unmount();
      console.log('Android Phase 55 earlier dates, filters, capacity, refresh, stale and suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-reference'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,dateShortlist:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',picker='Preferred date (Other tasks)',title='Compare against a date';
      const add=day=>'Shortlist · 2027-01-'+day,remove=day=>'Remove · 2027-01-'+day;
      const review=n=>'Compare dates · '+n+' / 3',tue='Tuesday, 2027-01-05',sat='Saturday, 2027-01-02';
      async function openPair(){
        await show('farmer');await press('Compare my dates');await press(toggle);
        await press(add('02'));await press(add('05'));await press(review(2));
      }
      await openPair();assert.ok(!has(title) && !button(tue));await unmount();
      record.dateReference=true;
      await show('administrator');assert.ok(!button(toggle) && !has(title));await unmount();
      await openPair();assert.ok(has(title));await press(tue);
      assert.ok(button(tue).selected && has('3 days earlier · Same task count'));
      assert.equal(find('select',picker).value,'');assert.equal(reads,2);
      await press(sat);assert.ok(button(sat).selected && has('3 days later · Same task count'));
      await press('Use Tuesday, 2027-01-05 · Other tasks · 0 · 1 day before deadline');
      await press(sat);assert.ok(!button(sat).selected);await press(tue);
      await press('Back to matches');await press('More dates');await press(add('08'));await press(review(3));
      assert.ok(button(tue).selected && has('3 days earlier · Same task count'));
      assert.equal(find('select',picker).value,'2027-01-05');
      newVisit=3;await press('Refresh schedule');
      assert.ok(!button(tue) && has(title) && !button(sat).selected && !has('3 days earlier · Same task count'));
      await press(sat);await press(remove('08'));assert.ok(!has(title));
      await press('Clear shortlist');assert.equal(find('select',picker).value,'2027-01-05');
      confirm=false;await press('Change requested date');assert.ok(prompt.includes(tue) && !prompt.includes('Reference date'));
      newVisit=undefined;await unmount();await openPair();await press(sat);
      error=409;await press('Refresh schedule');assert.ok(!has(title) && button('Change requested date').disabled);
      error=null;await unmount();
      await show('technician');await press('Compare follow-up dates');await press(toggle);
      await press(add('03'));await press(add('05'));await press(review(2));await press(tue);
      assert.ok(has('Reference date · Other tasks · 2') && has('2 days earlier · Same task count'));
      assert.ok(!button(accept).disabled);assert.deepEqual(writes,[]);
      const use=items('button').find(x=>x.props.label.startsWith('Use Sunday, 2027-01-03 · Other tasks · 2')).props.label;
      await press(use);confirm=true;await press('Keep deadline and suggest date');
      assert.deepEqual(writes,['suggest']);assert.equal(record.alternative,'2027-01-03');assert.equal(record.due,'2027-01-06');
      assert.ok(!has(title));await unmount();
      console.log('Android Phase 54 relative comparisons, private previews, refresh, confirmation and rollback passed.');
      return;
    }
    if(process.argv[2]==='--visit-shortlist'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        preferredWeekdays:true,due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',picker='Preferred date (Other tasks)',back='Back to matches';
      const add=day=>'Shortlist · 2027-01-'+day,remove=day=>'Remove · 2027-01-'+day;
      const review=n=>'Compare dates · '+n+' / 3';
      await show('farmer');await press('Compare my dates');await press(toggle);assert.ok(!button(add('05')));await unmount();
      record.dateShortlist=true;
      await show('administrator');assert.ok(!button(toggle) && !button(add('05')) && !button(review(1)));await unmount();
      await show('farmer');await press('Compare my dates');await press(toggle);
      await press(add('05'));await press('More dates');await press(add('08'));await press(add('09'));
      assert.ok(button(add('10')).disabled && button(remove('08')).selected);
      assert.equal(find('select',picker).value,'');assert.equal(reads,2);
      await press('Tuesday · 4');await press(review(3));
      assert.ok(!button('More dates') && !button('Any day') && has('Outside current filters'));
      await press(remove('08'));assert.ok(!button(remove('08')));
      await press(back);assert.ok(button('Tuesday · 4').selected && button(remove('05')));
      newVisit=3;await press('Refresh schedule');
      assert.ok(has('Your schedule changed. Dates that no longer qualify were removed.'));
      await press(review(1));assert.ok(button(remove('09')) && !button(remove('05')));
      await press('Use Saturday, 2027-01-09 · Other tasks · 0 · 3 days after deadline');
      await press('Clear shortlist');assert.equal(find('select',picker).value,'2027-01-09');
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('Saturday, 2027-01-09'));
      await press('Any day');await press(add('02'));await press(toggle);await press(toggle);
      assert.ok(!button(review(1)));await press(add('02'));error=409;await press('Refresh schedule');
      assert.ok(!button(review(1)) && button('Change requested date').disabled);
      error=null;await unmount();
      await show('technician');await press('Compare follow-up dates');await press(toggle);
      await press(add('03'));await press(review(1));await press(remove('03'));assert.ok(!button(back));
      await press(add('03'));await press(review(1));
      const use=items('button').find(x=>x.props.label.startsWith('Use Sunday, 2027-01-03 · Other tasks · 2')).props.label;
      assert.ok(use.includes('3 days before deadline'));await press(use);
      assert.ok(button(accept).disabled);assert.deepEqual(writes,[]);confirm=true;
      await press('Keep deadline and suggest date');assert.deepEqual(writes,['suggest']);
      assert.equal(record.due,'2027-01-06');assert.equal(record.alternative,'2027-01-03');assert.ok(!button(toggle));
      await unmount();console.log('Android Phase 53 shortlist, filters, schedule changes, stale, manual, approval and rollback checks passed.');
      return;
    }
    if(process.argv[2]==='--visit-weekdays'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,visitFreeDates:true,
        due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',early='Before deadline only',any='Any day',picker='Preferred date (Other tasks)';
      await show('farmer');await press('Compare my dates');await press(toggle);
      assert.ok(!button(any));await unmount();
      record.preferredWeekdays=true;
      await show('administrator');
      assert.ok(has('New deadline · Monday, 2027-01-04') && !button(toggle) && !button(any));await unmount();
      await show('farmer');await press('Compare my dates');await press(toggle);
      assert.ok(button(any).selected);await press('More dates');await press('Tuesday · 4');
      assert.ok(has('Matching dates · 1–3 / 4'));assert.ok(!button(any).selected);
      await press('Thursday · 4');assert.ok(has('Matching dates · 1–3 / 8'));
      await press(early);assert.ok(button('Thursday · 0').selected && button('Tuesday · 1').selected);
      await press('Use Tuesday, 2027-01-05 · Other tasks · 0 · Before deadline');
      await press('Tuesday · 1');assert.ok(has('No dates match those weekdays. Try another day or choose Any day.'));
      assert.equal(find('select',picker).value,'2027-01-05');await press(any);
      assert.ok(has('Matching dates · 1–2 / 2'));assert.equal(reads,2);
      await select(picker,'2027-01-03');assert.ok(has('Your selected date is outside this filter. Your choice is unchanged.'));
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('Sunday, 2027-01-03'));
      error=409;await press('Refresh schedule');assert.ok(!button(any) && button('Change requested date').disabled);
      error=null;await unmount();
      await show('technician');await press('Compare follow-up dates');await press(toggle);
      await press('Thursday · 4');await press(toggle);await press(toggle);assert.ok(button(any).selected);
      await press('Thursday · 4');await press('Use Thursday, 2027-01-07 · Other tasks · 2 · After deadline');
      const suggest='Keep deadline and suggest date';
      await press(suggest);assert.ok(prompt.includes('Thursday, 2027-01-07'));assert.deepEqual(writes,[]);
      confirm=true;await press(suggest);assert.deepEqual(writes,['suggest']);assert.equal(record.due,'2027-01-06');
      assert.equal(record.alternative,'2027-01-07');assert.ok(!button(toggle));await unmount();
      console.log('Android Phase 52 private weekdays, counts, role limits, resets, stale handling and confirmation passed.');
      return;
    }
    if(process.argv[2]==='--visit-free-dates'){
      Object.assign(record,{dateReview:true,preferredDates:true,dateAlternative:true,requestImpact:true,
        due:'2027-01-06',dateRequest:{state:'pending',revision:1,date:'2027-01-04',updated:stamp}});
      const toggle='Dates without visits',early='Before deadline only';
      await show('farmer');await press('Compare my dates');
      assert.ok(has('If approved') && !button(toggle));await unmount();
      record.visitFreeDates=true;
      await show('administrator');assert.ok(has('If approved') && !button(toggle));await unmount();
      await show('farmer');assert.ok(!button(toggle));
      await press('Compare my dates');await press(toggle);
      assert.ok(has('Matching dates · 1–3 / 28') && button('Previous dates').disabled);
      assert.ok(!button('Use 2027-01-03 · Other tasks · 1 · Before deadline'));
      await press('More dates');assert.ok(has('Matching dates · 4–6 / 28'));
      await press('Previous dates');await press(early);
      assert.ok(has('Matching dates · 1–2 / 2'));assert.ok(!button('More dates'));
      await press('Use 2027-01-05 · Other tasks · 0 · Before deadline');
      const picker='Preferred date (Other tasks)';
      assert.equal(find('select',picker).value,'2027-01-05');
      await select(picker,'2027-01-03');
      assert.ok(has('Your selected date is outside this filter. Your choice is unchanged.'));
      assert.ok(has('You have a visit on this date. Check the time before deciding.'));
      await press(toggle);assert.equal(find('select',picker).value,'2027-01-03');
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('2027-01-03'));
      error=409;await press('Refresh schedule');assert.ok(!button(toggle) && button('Change requested date').disabled);
      error=null;await unmount();
      await show('technician');await press('Compare follow-up dates');await press(toggle);
      await press(early);assert.ok(has('Matching dates · 1–2 / 2'));
      await press('Use 2027-01-03 · Other tasks · 2 · Before deadline');
      assert.ok(button(accept).disabled && has('If requested and approved'));
      const suggest='Keep deadline and suggest date';
      await press(suggest);assert.deepEqual(writes,[]);
      confirm=true;await press(suggest);
      assert.deepEqual(writes,['suggest']);assert.equal(record.due,'2027-01-06');
      assert.equal(record.alternative,'2027-01-03');assert.ok(!button(toggle));await unmount();
      console.log('Android Phase 51 scoped filters, navigation, draft, manual override, stale, rollback and technician suggestion passed.');
      return;
    }
    if(process.argv[2]==='--visit-request-impact'){
      record.dateReview=true;record.preferredDates=true;record.dateAlternative=true;
      record.dateRequest={state:'pending',revision:1,date:'2027-01-03',updated:stamp};
      const heading='If approved',proposal='If requested and approved';
      await show('technician');assert.ok(!has(heading));await unmount();
      record.requestImpact=true;
      await show('administrator');assert.ok(has(heading) && has('1 day after deadline'));
      assert.ok(!button(accept) && !button(keep) && !button('Compare my dates'));await unmount();
      await show('farmer');assert.ok(has(heading));assert.equal(reads,0);
      await press('Compare my dates');assert.ok(has('Your other tasks · 0 → 1'));
      assert.ok(has('You have a visit on this date. Check the time before deciding.'));
      await select('Preferred date (Other tasks)','2027-01-05');
      assert.ok(has('3 days after deadline') && has('Your other tasks · 0 → 0'));
      confirm=false;await press('Change requested date');assert.ok(prompt.includes('2027-01-05'));
      assert.ok(prompt.includes('2027-01-02'));assert.deepEqual(writes,[]);await unmount();
      await show('technician');error=409;await press('Compare follow-up dates');
      assert.ok(!has(heading) && button(accept).disabled);error=null;await press('Refresh feedback');
      await press('Compare follow-up dates');assert.ok(has('Your other tasks · 3 → 2'));
      const picker='Alternative date (Other tasks)';
      await select(picker,'2027-01-04');assert.ok(has(proposal) && button(accept).disabled);
      await press('Keep deadline and suggest date');assert.ok(prompt.includes(proposal));
      await select(picker,'');assert.ok(has(heading));await press(accept);
      assert.ok(prompt.includes('Approving moves the official deadline.') && prompt.includes('2027-01-03'));
      assert.deepEqual(writes,[]);confirm=true;await press(accept);
      assert.deepEqual(writes,['accept']);assert.equal(record.due,'2027-01-03');
      assert.ok(!has(heading));await unmount();
      console.log('Android Phase 50 pending request, private comparison, draft, admin, cancellation, stale and acceptance passed.');
      return;
    }
    if(process.argv[2]==='--visit-suggestion-compare'){
      const compare='Compare suggested date',use='Use suggested date',decline='Decline suggestion';
      record.dateRequest={state:'kept',revision:2,date:'2027-01-04',updated:stamp};
      record.alternative='2027-01-03';record.preferredDates=true;record.canDeclineSuggestion=true;
      record.due='2027-01-06';
      await show('farmer');assert.ok(!button(compare) && button('Compare my dates'));await unmount();
      record.suggestionCompare=true;
      for(const role of ['administrator','technician']){
        await show(role);assert.ok(has('3 days before deadline'));
        assert.ok(!button(compare) && !button(use) && !button(decline));await unmount();
      }
      assert.equal(reads,0);
      await show('farmer');error=503;await press(compare);
      assert.ok(button(compare) && button(use) && button(decline));error=null;await press(compare);
      assert.equal(find('select','Preferred date (Other tasks)').value,'');
      assert.ok(has('1 more task than on the due date'));
      assert.ok(has('Official deadline · 2027-01-06'));
      assert.ok(has('Technician suggested · 2027-01-03'));
      for(const day of ['03','04','06'])assert.ok(!items('button').some(x=>x.props.label.startsWith('Use 2027-01-'+day)));
      await press('Use 2027-01-05 · Other tasks · 0 · Before deadline');
      assert.ok(button(decline).disabled);confirm=false;await press(send);
      for(const day of ['03','05','06'])assert.ok(prompt.includes('2027-01-'+day));
      assert.deepEqual(writes,[]);await press(use);await press(send);
      assert.ok(prompt.includes('3 days before deadline'));
      await unmount();
      record.alternative='2027-01-01';await show('farmer');await press(compare);
      assert.ok(!button(use) && has('Outside the 31-day schedule'));
      assert.ok(!has('1 more task than on the due date'));
      await unmount();
      record.alternative='2027-01-03';await show('farmer');await press(compare);await press(use);
      confirm=true;await press(send);assert.equal(record.dateRequest.date,'2027-01-03');
      assert.equal(record.due,'2027-01-06');assert.ok(!button(compare));assert.deepEqual(writes,['request']);
      await unmount();
      console.log('Android Phase 49 date comparison, privacy, fallback, draft, passed dates, confirmation and request passed.');
      return;
    }
    if(process.argv[2]==='--visit-suggestion-reply'){
      record.dateRequest={state:'kept',revision:2,date:'2027-01-04',updated:stamp};
      record.alternative='2027-01-03';record.preferredDates=true;
      const decline='Decline suggestion',use='Use suggested date';
      await show('farmer');assert.ok(!button(decline) && button(use));await unmount();
      record.canDeclineSuggestion=true;
      for(const role of ['administrator','technician']){
        await show(role);assert.ok(!button(decline) && !button(use));await unmount();
      }
      await show('farmer');await press(use);assert.ok(button(decline).disabled);
      await select(field,'');assert.ok(!button(decline).disabled);
      confirm=false;await press(decline);assert.deepEqual(writes,[]);
      assert.ok(prompt.includes('2027-01-02') && prompt.includes('2027-01-03'));
      confirm=true;error=409;await press(decline);assert.ok(!button(decline));
      error=null;await press('Refresh feedback');await press(decline);
      assert.deepEqual(writes,['decline']);assert.equal(record.due,visit.today);
      assert.ok(has('You declined the suggestion · 2027-01-03'));assert.ok(!button(decline) && !button(use));
      assert.ok(find('select',field));await press('Compare my dates');
      assert.ok(has('Other dates to consider'));
      const choices=find('select','Preferred date (Other tasks)').options;
      for(const day of ['2027-01-03','2027-01-04']){
        assert.ok(choices.some(o=>o.value===day));
        assert.ok(!items('button').some(b=>b.props.label.startsWith('Use '+day)));
      }
      await press('Use 2027-01-05 · Other tasks · 0');
      assert.ok(!button(send).disabled);assert.deepEqual(writes,['decline']);await unmount();
      for(const role of ['administrator','technician']){
        await show(role);assert.ok(has('Farmer declined the suggestion · 2027-01-03'));
        assert.ok(!button(decline) && !button(send));await unmount();
      }
      delete record.suggestionReply;record.alternative='2026-12-31';record.canDeclineSuggestion=true;
      await show('farmer');assert.ok(button(decline) && !button(use));await unmount();
      console.log('Android Phase 44 decline, confirmation, draft, stale reply, unchanged deadline, roles and rollback passed.');
      return;
    }
    if(process.argv[2]==='--visit-expired-requests'){
      const recover='Compare replacement dates',suggest='Keep deadline and suggest date',replace='Change requested date';
      record.due='2027-01-05';record.dateAlternative=true;record.preferredDates=true;record.dateReview=true;
      record.previousDecline={date:'2027-01-03',declinedAt:stamp};
      const reset=()=>{record.dateRequest={state:'pending',revision:4,date:'2027-01-01',updated:stamp};};
      reset();
      await show('technician');assert.ok(!button(recover) && !button(accept));await unmount();
      record.expiredRequests=true;
      await show('administrator');assert.ok(!button(recover) && !button(keep) && !button(replace));
      assert.ok(has('Requested date passed yesterday'));await unmount();
      for(const role of ['farmer','technician']){
        reset();await show(role);
        const farmer=role==='farmer',action=farmer?replace:suggest;
        const other=farmer?withdraw:keep,field=farmer?'Preferred date (Other tasks)':'Alternative date (Other tasks)';
        assert.ok(has('Waiting since yesterday') && has('Requested date passed yesterday'));
        assert.ok(button(other) && !button(accept) && button(action).disabled);
        await press(recover);
        assert.equal(find('select',field).value,'');
        assert.ok(!button('Use 2027-01-03 · Other tasks · 2 · Before deadline'));
        await press('Use 2027-01-04 · Other tasks · '+(farmer?0:2)+' · Before deadline');
        assert.ok(button(other).disabled);assert.equal(find('select',field).value,'2027-01-04');
        confirm=false;await press(action);
        for(const day of ['2027-01-01','2027-01-04','2027-01-05'])assert.ok(prompt.includes(day));
        assert.equal(writes.length,farmer?0:1);
        confirm=true;await press(action);assert.equal(record.due,'2027-01-05');
        assert.equal(farmer?record.dateRequest.date:record.alternative,'2027-01-04');
        assert.ok(!button(recover));await unmount();
      }
      assert.deepEqual(writes,['request','suggest']);assert.equal(reads,2);
      console.log('Android Phase 48 expired requests, roles, suggestions, selection, cancellation, send and flag rollback passed.');
      return;
    }
    if(process.argv[2]==='--visit-date-alternative'){
      const suggest='Keep deadline and suggest date',use='Use suggested date';
      record.dateRequest={state:'pending',revision:1,date:'2027-01-04',updated:stamp};
      await show('technician');assert.ok(!button(suggest));assert.ok(button(keep));await unmount();
      record.dateAlternative=true;record.preferredDates=true;
      record.previousDecline={date:'2027-01-03',declinedAt:stamp};
      record.dateRequest.revision=4;record.dateReview=true;
      await show('technician');assert.ok(has('Previously declined · 2027-01-03'));
      assert.ok(has('Deadline today · Waiting since yesterday'));
      assert.ok(has('Check availability before deciding. A requested date that has passed cannot be approved.'));
      await press('Compare follow-up dates');
      assert.ok(!button('Use 2027-01-03 · Other tasks · 2'));
      await press('Use 2027-01-05 · Other tasks · 2');
      await select('Alternative date (Other tasks)','2027-01-03');
      const warning='The farmer previously declined this date. Check with them before suggesting it again.';
      assert.ok(has(warning));confirm=false;await press(suggest);assert.ok(prompt.includes(warning));
      assert.deepEqual(writes,[]);await unmount();
      record.dateRequest.date='2027-01-03';
      await show('technician');assert.ok(has('The farmer now requests this date. Review the new request.'));
      assert.ok(!button(accept).disabled);await unmount();
      await show('administrator');assert.ok(!button(keep) && !button(suggest));
      assert.ok(has('View only. The assigned technician decides this request.'));await unmount();
      await show('farmer');assert.ok(has('You have now requested this date.'));
      assert.ok(has('Your technician needs to approve the change. You can still change or withdraw your request.'));
      await unmount();
      delete record.dateReview;delete record.previousDecline;confirm=true;
      record.dateRequest={state:'pending',revision:1,date:'2027-01-04',updated:stamp};
      await show('technician');assert.ok(button(suggest).disabled);
      const alt='Alternative date',picker=alt+' (Other tasks)';
      assert.equal(find('select',alt).options.length,30);
      await press('Review visit records');assert.ok(find('select',alt).disabled);await press('Review visit records');
      await press('Compare follow-up dates');
      // The technician has one follow-up and one field check that day.
      const recommended='Use 2027-01-03 · Other tasks · 2';
      await press(recommended);assert.equal(find('select',picker).value,'2027-01-03');
      assert.ok(button(keep).disabled && button(accept).disabled && button('Report step completed').disabled);
      confirm=false;await press(suggest);assert.deepEqual(writes,[]);
      confirm=true;error=409;await press(suggest);assert.ok(!button(suggest));
      error=null;await press('Refresh feedback');await select(alt,'2027-02-01');await press(suggest);
      const label='Technician suggested · 2027-02-01';
      assert.ok(has(label));assert.equal(record.due,visit.today);await unmount();
      await show('administrator');assert.ok(has(label));assert.ok(!button(use) && !button(suggest));await unmount();
      await show('farmer');assert.ok(has(label));await press(use);assert.equal(find('select',field).value,'2027-02-01');
      await press('Compare my dates');assert.ok(has('Selected date · 2027-02-01'));
      assert.deepEqual(writes,['suggest']);await press(send);assert.ok(!has(label));await unmount();
      await show('technician');await press(accept);assert.equal(record.due,'2027-02-01');await unmount();
      assert.deepEqual(writes,['suggest','request','accept']);
      console.log('Android Phase 42 alternative, cancellation, conflict, farmer review, admin read-only, rollback and approval passed.');
      return;
    }
    if(process.argv[2]==='--visit-preferred-dates'){
      record.preferredDates=true;
      const compare='Compare my dates',choice='Use 2027-01-04 · Other tasks · 0';
      await show('farmer');assert.equal(reads,0);
      error=503;await press(compare);assert.ok(button(compare));assert.ok(find('select',field));
      error=null;await press(compare);assert.equal(reads,2);
      const picker=field+' (Other tasks)';
      assert.equal(find('select',picker).options.length,31);
      assert.equal(find('select',picker).value,'');assert.ok(button(send).disabled);
      await press(choice);assert.equal(writes.length,0);assert.equal(find('select',picker).value,'2027-01-04');
      assert.ok(has('Selected date · 2027-01-04'));assert.ok(has('Official deadline · 2027-01-02'));
      confirm=false;await press(send);assert.equal(writes.length,0);
      await press('Refresh schedule');assert.equal(find('select',picker).value,'2027-01-04');
      confirm=true;await press(send);assert.ok(button(withdraw));assert.equal(record.due,visit.today);
      await press(compare);assert.ok(!button(choice));assert.ok(has('Requested date · 2027-01-04'));
      await select(picker,'2027-02-01');assert.ok(has('Selected date · 2027-02-01'));
      await press('Change requested date');assert.equal(record.dateRequest.date,'2027-02-01');
      error=404;await press(compare);assert.ok(!button(compare));assert.ok(button(withdraw));
      error=null;await press(withdraw);await unmount();
      for(const user of ['administrator','technician']){
        await show(user);assert.ok(!button(compare));await unmount();
      }
      record.preferredDates=false;await show('farmer');assert.ok(!button(compare));assert.ok(find('select',field));
      await unmount();assert.deepEqual(writes,['request','request','withdraw']);
      console.log('Android Phase 41 ranking, refresh, manual choice, request, change, withdrawal, roles and rollback passed.');
      return;
    }
    await show('farmer');assert.ok(button(send).disabled);
    assert.ok(!find('select',field).options.some(x=>x.value===visit.today));
    await select(field,'2027-01-04');assert.ok(button('Withdraw feedback').disabled);
    confirm=false;await press(send);assert.equal(writes.length,0);
    confirm=true;await press(send);assert.ok(button(withdraw));assert.ok(!button(accept));
    await select(field,'2027-01-05');await press('Change requested date');
    await press(withdraw);assert.ok(has('Date request withdrawn'));
    await select(field,'2027-01-03');await press(send);await unmount();
    await show('administrator');assert.ok(has('Requested date · 2027-01-03'));
    for(const label of [accept,keep,withdraw,send])assert.ok(!button(label));
    await unmount();await show('technician');
    await press('Compare follow-up dates');assert.equal(reads,1);
    await press('Review visit records');assert.ok(button(accept).disabled);await press('Review visit records');
    await press(keep);assert.ok(has('Technician kept the original deadline · 2027-01-02'));
    assert.equal(record.due,visit.today);await unmount();
    await show('farmer');await select(field,'2027-01-06');await press(send);await unmount();
    await show('technician');error=409;await press(accept);assert.ok(!button(accept));
    error=null;await press('Refresh feedback');await press(accept);
    assert.ok(has('New deadline confirmed · 2027-01-06'));assert.equal(record.due,'2027-01-06');
    assert.equal(record.revision,2);assert.ok(button('Report step completed'));
    await act(async()=>activate('active'));assert.ok(!button(accept));await unmount();
    assert.deepEqual(writes,['request','request','withdraw','request','keep','request','accept','accept']);
    console.log('Android Phase 39 change, withdrawal, comparison, keep, accept, conflict and role boundaries passed.');
    return;
  }
  if(process.argv[2]==='--visit-deadline-guide'){
    const {FieldVisit}=screen('FieldVisits');
    let activate,error,reads=0,confirm=true,writes=[];
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>{if(confirm)options[1].onPress();}};
    const visit={today:'2027-01-02',day:'2027-01-01',state:'completed',revision:3,active:true};
    const stamp='2027-01-01T01:00:00Z';
    const feedback={day:visit.day,visitRevision:3,revision:2,submitted:stamp,response:'follow_up',
      acknowledged:stamp,resolutionEnabled:true};
    let record={day:visit.day,visitRevision:3,feedbackRevision:2,revision:0,stage:'open',today:visit.today,
      due:null,step:null,updated:stamp,deadlineGuide:false};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      if(path.endsWith('/feedback')){assert.ok(!options.method);return feedback;}
      if(path.endsWith('/resolution/dates')){
        assert.ok(!options.method);reads++;
        if(error)throw Object.assign(new Error(),{status:error});
        const dates=role==='technician'?Array.from({length:31},(_,i)=>
          new Date(Date.UTC(2027,0,2+i)).toISOString().slice(0,10)):[record.due];
        return {...record,role,asOf:'2027-01-02T00:00:00Z',days:dates.map((date,i)=>({
          date,confirmed:i===0?1:0,proposed:0,followups:1,checks:role==='farmer'?0:1,plans:0,
        }))};
      }
      assert.equal(path,'/incidents/report/visit/resolution');
      if(options.method==='PUT'){
        const body=options.body;
        assert.equal(body.visitRevision,3);assert.equal(body.feedbackRevision,2);
        assert.equal(body.revision,record.revision);writes.push(body);
        if(!error)record={...record,revision:body.revision+1,...(body.action==='plan'?{step:body.step,due:body.due}:{}),
          stage:{plan:'planned',report:'reported',resolve:'resolved',reopen:'reopened'}[body.action]};
      }
      if(error)throw Object.assign(new Error(),{status:error});
      return record;
    };
    const show=role=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',feedback:true}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    const compare='Compare follow-up dates';
    await show('technician');assert.ok(!button(compare));assert.equal(reads,0);await unmount();
    record.deadlineGuide=true;
    await show('technician');assert.equal(reads,0);
    await press('Contact the farmer');await select('Due date','2027-01-02');
    error=503;await press(compare);assert.ok(has('Schedule unavailable. Try again.'));
    assert.equal(find('select','Due date').value,'2027-01-02');
    assert.ok(!button('Share plan').disabled);
    error=null;await press(compare);assert.ok(has('Suggested date · 2027-01-03'));
    assert.ok(has('Selected date · 2027-01-02'));
    const field=find('select','Due date (Other tasks)');
    assert.equal(field.options.length,32);assert.match(field.options[31].label,/\(2\)/);
    await press('Use 2027-01-03');assert.equal(find('select','Due date (Other tasks)').value,'2027-01-03');
    await press('Refresh schedule');assert.equal(reads,3);
    confirm=false;await press('Share plan');assert.equal(writes.length,0);
    confirm=true;await press('Share plan');assert.equal(writes.length,1);
    assert.equal(writes[0].due,'2027-01-03');assert.ok(!button('Refresh schedule'));
    await unmount();
    for(const role of ['farmer','administrator']){
      await show(role);await press('Check the due date');
      assert.ok(!button('Use 2027-01-03') && !button('Share plan') && !find('select','Due date'));
      assert.equal(items('text').some(x=>String(x.props.children).includes('Field checks')),role==='administrator');
      await act(async()=>activate('active'));assert.ok(!button('Refresh schedule'));await unmount();
    }
    assert.equal(writes.length,1);assert.equal(reads,5);
    console.log('Android Phase 38 schedule, draft preservation, three roles, confirmation and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-resolution'){
    const {FieldVisit,VisitSchedule}=screen('FieldVisits');
    let activate,error,reads=0,confirm=true,writes=[];
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>{if(confirm)options[1].onPress();}};
    const visit={today:'2027-01-02',day:'2027-01-01',state:'completed',revision:3,active:true};
    const stamp='2027-01-01T01:00:00Z';
    const feedback={day:visit.day,visitRevision:3,revision:2,submitted:stamp,response:'follow_up',
      acknowledged:stamp,resolutionEnabled:false};
    let record={day:visit.day,visitRevision:3,feedbackRevision:2,revision:0,stage:'open',today:visit.today,
      due:null,step:null,updated:stamp};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      if(path.endsWith('/feedback')){assert.ok(!options.method);return feedback;}
      assert.equal(path,'/incidents/report/visit/resolution');
      if(options.method==='PUT'){
        const body=options.body;
        assert.equal(body.visitRevision,3);assert.equal(body.feedbackRevision,2);
        assert.equal(body.revision,record.revision);writes.push(body);
        if(!error)record={...record,revision:body.revision+1,...(body.action==='plan'?{step:body.step,due:body.due}:{}),
          stage:{plan:'planned',report:'reported',resolve:'resolved',reopen:'reopened'}[body.action]};
      }else reads++;
      if(error)throw Object.assign(new Error(),{status:error});
      return record;
    };
    const show=role=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',feedback:true}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    await show('technician');assert.equal(reads,0);await unmount();
    feedback.resolutionEnabled=true;
    await show('technician');assert.ok(has('Waiting for a plan'));assert.ok(button('Share plan').disabled);
    await press('Contact the farmer');assert.ok(button('Share plan').disabled);
    await select('Due date','2027-01-03');
    confirm=false;await press('Share plan');assert.equal(writes.length,0);
    confirm=true;await press('Share plan');
    assert.deepEqual(writes.at(-1),{action:'plan',step:'contact',due:'2027-01-03',revision:0,visitRevision:3,feedbackRevision:2});
    await press('Review visit records');assert.ok(button('Report step completed').disabled);
    await press('Review visit records');error=409;await press('Report step completed');
    assert.ok(!button('Report step completed'));
    error=null;await press('Refresh feedback');await press('Report step completed');
    assert.ok(has('Awaiting farmer confirmation'));assert.ok(!button('My concern is resolved'));
    await unmount();await show('administrator');
    assert.ok(has('Awaiting farmer confirmation'));
    for(const action of ['Share plan','My concern is resolved','I still need help','Report step completed'])assert.ok(!button(action));
    await unmount();await show('farmer');await press('Date is incorrect');
    assert.ok(button('My concern is resolved').disabled);await press('Date is incorrect');
    await press('My concern is resolved');assert.ok(has('Farmer confirmed resolution'));
    await press('I still need help');assert.ok(has('Farmer needs more help'));
    const before=reads;await act(async()=>activate('active'));assert.equal(reads,before+1);
    error=503;await press('Refresh feedback');assert.ok(button('Withdraw feedback'));
    error=404;await press('Refresh feedback');assert.ok(button('Withdraw feedback'));
    assert.ok(button('Refresh visit'));await unmount();
    const item={id:'report',day:visit.day,state:'completed',ref:'CW-35',crop:'Corn',
      visitFeedback:{response:'follow_up',seen:true},visitResolution:{...record,stage:'planned',due:visit.day}};
    modules['./ui'].useResource=()=>({data:{counts:{},items:[item],total:1,feedbackPending:0,resolutionCount:1,resolutionLate:1},refresh(){}});
    let opened;
    await mount(VisitSchedule,{owner:'administrator',open:id=>{opened=id;}});
    await press('FieldLens · Visit schedule');
    const queue='Open follow-ups (1) · Overdue (1)';
    await press(queue);assert.ok(button(queue).selected);
    await press('2027-01-01 · CW-35 · Corn · Visit completed · Farmer feedback · Follow-up requested · Technician acknowledged · Step planned · Overdue · 2027-01-01');
    assert.equal(opened,'report');await unmount();
    console.log('Android follow-up, deadline, roles, acknowledgment, confirmation, reopening, review queue and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-feedback'){
    const {FieldVisit,VisitSchedule}=screen('FieldVisits');
    let activate,error,reads=0,confirm=true,writes=[];
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>{if(confirm)options[1].onPress();}};
    const visit={today:'2027-01-02',day:'2027-01-01',state:'completed',revision:3,active:true};
    let record={day:visit.day,visitRevision:3,revision:0,submitted:null,response:null,acknowledged:null};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      assert.equal(path,'/incidents/report/visit/feedback');
      if(options.method==='PUT'){
        const body=options.body;
        assert.equal(body.visitRevision,3);
        assert.equal(body.revision,record.revision);
        writes.push(body);
        const stamp='2027-01-01T01:00:00Z';
        if(!error)record={...record,revision:body.revision+1,...(role==='technician'?{acknowledged:stamp}:
          {response:body.action,submitted:stamp,acknowledged:null})};
      }else reads++;
      if(error)throw Object.assign(new Error(),{status:error});
      return record;
    };
    const show=(role,feedback=true)=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',feedback}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    await show('technician',false);assert.equal(reads,0);await unmount();
    await show('farmer');
    assert.ok(button('Send feedback').disabled);assert.ok(!button('Acknowledge request'));
    await press('I need a follow-up');confirm=false;await press('Send feedback');assert.equal(writes.length,0);
    confirm=true;await press('Send feedback');
    assert.deepEqual(writes.at(-1),{action:'follow_up',revision:0,visitRevision:3});
    assert.ok(has('Awaiting review'));
    await unmount();await show('administrator');
    assert.ok(has('Farmer feedback · Follow-up requested'));
    assert.ok(!button('Acknowledge request'));assert.ok(!button('Withdraw feedback'));
    await unmount();await show('technician');assert.ok(!button('Send feedback'));
    error=409;await press('Acknowledge request');assert.ok(!button('Acknowledge request'));
    error=null;await press('Refresh feedback');await press('Acknowledge request');
    assert.ok(record.acknowledged);assert.ok(!button('Acknowledge request'));
    await unmount();await show('farmer');await press('Visit did not happen');
    assert.ok(button('Withdraw feedback').disabled);await press('Send feedback');
    assert.equal(record.acknowledged,null);assert.ok(has('Awaiting review'));
    await press('Withdraw feedback');assert.ok(has('No farmer feedback yet'));
    const before=reads;await act(async()=>activate('active'));assert.equal(reads,before+1);
    error=503;await press('Refresh feedback');assert.ok(button('Refresh feedback'));
    error=404;await press('Refresh feedback');assert.ok(!button('Refresh feedback'));
    assert.ok(button('Refresh visit'));
    await unmount();visit.state='confirmed';await show('farmer');assert.ok(!button('Refresh feedback'));await unmount();
    const item={id:'report',day:visit.day,state:'completed',ref:'CW-34',crop:'Corn',
      visitFeedback:{response:'wrong_date',seen:false}};
    modules['./ui'].useResource=()=>({data:{counts:{},items:[item],total:1,feedbackPending:1},refresh(){}});
    let opened;
    await mount(VisitSchedule,{owner:'administrator',open:id=>{opened=id;}});
    await press('FieldLens · Visit schedule');
    await press('Awaiting review (1)');assert.ok(button('Awaiting review (1)').selected);
    await press('2027-01-01 · CW-34 · Corn · Visit completed · Farmer feedback · Date is incorrect · Awaiting review');
    assert.equal(opened,'report');
    await unmount();
    console.log('Android post-visit feedback, confirmation, conflict, acknowledgment, withdrawal, schedule and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-checkin'){
    const {FieldVisit}=screen('FieldVisits');
    let activate,error,reads=0,writes=[];
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>options[1].onPress()};
    modules['./api'].ApiError=class extends Error {};
    const visit={today:'2027-01-01',day:'2027-01-01',state:'confirmed',revision:2,active:true};
    let record={day:visit.day,asOf:'2027-01-01T01:00:00Z',visitRevision:2,farmer:null,technician:null};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      assert.equal(path,'/incidents/report/visit/checkin');
      if(options.method==='PUT'){
        const body=options.body;
        assert.equal(body.visitRevision,2);
        assert.equal(body.revision,record[role]?.revision||0);
        writes.push(body);
        if(!error)record={...record,[role]:{revision:body.revision+1,status:body.status,updated:record.asOf}};
      }else reads++;
      if(error)throw Object.assign(new modules['./api'].ApiError(),{status:error});
      return record;
    };
    const show=(role,checkin=true)=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',checkin}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    await show('technician',false);assert.equal(reads,0);await unmount();
    await show('farmer');
    assert.ok(button('Share update').disabled);assert.ok(!button('Arrived'));
    await press('Ready');assert.equal(writes.length,0);await press('Share update');
    assert.deepEqual(writes.at(-1),{status:'ready',revision:0,visitRevision:2});
    assert.ok(has('Farmer · Ready · 09:00 PHT'));
    await unmount();await show('technician');assert.ok(!button('Ready'));
    await press('On the way');error=409;await press('Share update');assert.ok(!button('Share update'));
    error=null;await press('Refresh check-in');await press('Arrived');await press('Share update');
    assert.ok(has('Technician · Arrived · 09:00 PHT'));
    await unmount();await show('administrator');
    assert.ok(has('Farmer · Ready · 09:00 PHT'));
    for(const label of ['Clear my update','Share update','Ready','Running late'])assert.ok(!button(label));
    await unmount();await show('farmer');await press('Clear my update');
    assert.equal(record.farmer.status,'clear');assert.equal(record.technician.status,'arrived');
    const before=reads;await act(async()=>activate('active'));assert.equal(reads,before+1);
    error=503;await press('Refresh check-in');assert.ok(button('Refresh check-in'));
    error=404;await press('Refresh check-in');assert.ok(!button('Refresh check-in'));
    assert.ok(button('Request another date'));assert.ok(button('Refresh visit'));
    await unmount();visit.day='2027-01-02';await show('farmer');assert.ok(!button('Refresh check-in'));await unmount();
    const {VisitSchedule}=screen('FieldVisits');
    const item={id:'report',day:visit.today,state:'confirmed',ref:'CW-33',crop:'Corn',
      visitTime:{state:'agreed',slot:13,offeredBy:null},visitCheckin:{technician:'arrived'}};
    modules['./ui'].useResource=()=>({data:{counts:{},items:[item],total:1},refresh(){}});
    let opened;
    await mount(VisitSchedule,{owner:'administrator',open:id=>{opened=id;}});
    await press('FieldLens · Visit schedule');
    await press('2027-01-01 · CW-33 · Corn · Visit confirmed · Time agreed · 1–3 PM · Technician · Arrived');
    assert.equal(opened,'report');
    await unmount();
    console.log('Android visit check-in, privacy, conflict, clear, admin, schedule and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-time'){
    const {FieldVisit}=screen('FieldVisits');
    let activate,error,reads=0,writes=[];
    modules['react-native'].AppState={addEventListener:(_,fn)=>{activate=fn;return {remove(){}};}};
    modules['react-native'].Alert={alert:(_,message,options)=>options[1].onPress()};
    modules['./api'].ApiError=class extends Error {};
    const visit={today:'2026-12-30',day:'2027-01-01',state:'confirmed',revision:2,active:true};
    let record={day:visit.day,asOf:'2026-12-30T17:00:00Z',revision:0,visitRevision:2,state:'unset',offeredBy:null,slot:null};
    modules['./ui'].useResource=()=>({data:{visit},refresh(){}});
    modules['./api'].api=async(role,path,options)=>{
      assert.equal(path,'/incidents/report/visit/time');
      if(options.method==='PUT'){
        const body=options.body;
        assert.equal(body.visitRevision,2);
        assert.equal(body.revision,record.revision);
        writes.push(body);
        if(!error) record={...record,revision:record.revision+1,slot:body.slot,
          state:{offer:'offered',agree:'agreed',clear:'cleared'}[body.action],offeredBy:body.action==='offer'?role:null};
      }else reads++;
      if(error)throw Object.assign(new modules['./api'].ApiError(),{status:error});
      return record;
    };
    const show=(role,time=true)=>act(async()=>{
      instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'report',time}));
    });
    const has=copy=>items('text').some(x=>x.props.children===copy);
    await show('technician',false);assert.equal(reads,0);await unmount();
    await show('technician');
    assert.ok(button('Propose time').disabled);
    await press('8–10 AM');assert.equal(writes.length,0);await press('Propose time');
    assert.deepEqual(writes.at(-1),{action:'offer',slot:8,revision:0,visitRevision:2});
    assert.ok(!button('Accept time'));assert.ok(has('Waiting for a reply'));
    await unmount();await show('farmer');
    assert.ok(button('Accept time'));await press('1–3 PM');assert.ok(button('Accept time').disabled);
    await press('Propose time');assert.equal(record.slot,13);assert.ok(!button('Accept time'));
    await unmount();await show('technician');
    error=409;await press('Accept time');assert.ok(!button('Accept time'));assert.ok(button('Refresh time'));
    error=null;await press('Refresh time');await press('Accept time');
    assert.equal(record.state,'agreed');assert.ok(has('Time agreed · 1–3 PM'));
    await unmount();await show('administrator');
    assert.ok(has('Time agreed · 1–3 PM'));
    for(const label of ['Clear time','Propose time','Accept time'])assert.ok(!button(label));
    await unmount();await show('farmer');
    await press('Clear time');assert.equal(record.state,'cleared');
    const before=reads;await act(async()=>activate('active'));assert.equal(reads,before+1);
    error=503;await press('Refresh time');assert.ok(button('Refresh time'));
    error=404;await press('Refresh time');assert.ok(!button('Refresh time'));
    assert.ok(button('Request another date'));assert.ok(button('Refresh visit'));
    await unmount();
    const {VisitSchedule}=screen('FieldVisits');
    const item={id:'report',day:visit.day,state:'confirmed',ref:'CW-32',crop:'Corn',
      visitTime:{state:'agreed',slot:13,offeredBy:null}};
    modules['./ui'].useResource=()=>({data:{counts:{},items:[item],total:1},refresh(){}});
    let opened;
    await mount(VisitSchedule,{owner:'administrator',open:id=>{opened=id;}});
    await press('FieldLens · Visit schedule');
    await press('2027-01-01 · CW-32 · Corn · Visit confirmed · Time agreed · 1–3 PM');
    assert.equal(opened,'report');
    await unmount();
    console.log('Android visit time selection, reply, conflict, agreement, clear, admin, schedule and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-guide'){
    const {FieldVisit}=screen('FieldVisits');
    let appState;
    modules['react-native'].AppState={addEventListener:(_,fn)=>{appState=fn;return {remove(){}};}};
    modules['./api'].ApiError=class extends Error {};
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,loading:!data,refresh(){}};
    };
    const today='2026-12-30',asOf='2026-12-29T16:10:00Z';
    const days=Array.from({length:31},(_,i)=>({date:new Date(Date.UTC(2026,11,30+i)).toISOString().slice(0,10),
      confirmed:i===0?2:0,proposed:i===1?1:0}));
    for(const role of ['technician','farmer','administrator']){
      const farmer=role==='farmer',admin=role==='administrator';
      const visit={today,active:true,revision:3,state:farmer?'proposed':'requested',day:today,preferred:farmer?null:days[30].date};
      let reads=0,write,withdrawn=false;
      modules['./api'].api=async(owner,path,options)=>{
        assert.equal(owner,role);
        if(path.endsWith('/dates')){
          assert.equal(path,'/incidents/case/visit/dates');
          assert.ok(!options.method);reads++;
          if(withdrawn)throw Object.assign(new modules['./api'].ApiError(),{status:404});
          return {days,role,revision:3,asOf,today};
        }
        assert.equal(path,'/incidents/case/visit');
        if(options.method==='PUT') write=options.body;
        return {visit:write?{...visit,revision:4,state:farmer?'requested':'proposed'}:visit};
      };
      const show=guide=>act(async()=>{
        instance=Test.create(React.createElement(FieldVisit,{profile:{id:role,role},id:'case',guide}));
      });
      await show(false);
      assert.ok(!button('Compare visit dates'));await unmount();
      await show(true);
      assert.equal(reads,0);
      await press('Compare visit dates');assert.equal(reads,1);
      const option='2027-01-01 · Confirmed 0 · Proposed 0';
      if(admin){
        assert.equal(items('select').length,0);assert.ok(!button(option));
        assert.ok(items('text').some(x=>x.props.children===option));
      }else{
        const field=farmer?'Preferred date (optional)':'Visit date';
        assert.equal(find('select',field).value,visit.preferred||'');
        if(!farmer)assert.ok(button('2027-01-29 · Confirmed 0 · Proposed 0'));
        await press(option);assert.equal(find('select',field).value,days[2].date);
        if(farmer)assert.ok(button('Confirm visit').disabled);
      }
      await press('Show all alternative dates');
      assert.equal(!!button('2027-01-29 · Confirmed 0 · Proposed 0'),!admin);
      assert.equal(write,undefined);
      await act(()=>appState('background'));
      assert.ok(button('Compare visit dates'));
      withdrawn=true;
      await press('Compare visit dates');
      assert.ok(!button('Compare visit dates'));
      if(!admin){
        await press(farmer?'Request another date':'Propose date');
        assert.deepEqual(write,{day:days[2].date,revision:3,action:farmer?'reschedule':'propose'});
      }
      await unmount();
    }
    console.log('Android visit date guide, role scope, selection, explicit save, background reset and flag passed.');
    return;
  }
  if(['--visit-date-suggestions','--visit-declined-dates'].includes(process.argv[2])){
    const declines=process.argv[2]==='--visit-declined-dates';
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    modules['./api'].ApiError=class extends Error {};
    const {Priorities}=screen('Priorities');
    const show=async props=>act(async()=>{instance=Test.create(React.createElement(Priorities,props));});
    modules['react-native'].AppState={addEventListener:()=>({remove(){}})};
    modules['./ui'].useResource=(load,deps)=>{
      const [state,write]=React.useState({});
      const [tick,refresh]=React.useState(0);
      React.useEffect(()=>{
        const ctl=new AbortController();
        load(ctl.signal).then(data=>{if(!ctl.signal.aborted)write({data});},error=>{if(!ctl.signal.aborted)write({error});});
        return ()=>ctl.abort();
      },[...deps,tick]);
      return {...state,refresh(){refresh(v=>v+1)}};
    };
    for(const role of ['farmer','technician','administrator']){
      let open,requests=0,error=0,shrink=false;
      const c=shared.priorityCopy('en',role),t=shared.visitTaskCopy('en',role);
      const base={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',page:1};
      const id='00000000-0000-4000-8000-000000000029';
      modules['./api'].api=async(owner,path)=>{
        assert.equal(owner,role);
        if(path.startsWith(shared.priorityPath(role)))return {...base,counts:{action:0,waiting:0},items:[]};
        if(path.startsWith('/fieldlens/visit-tasks?filter='))return {...base,role,filter:'all',items:[],
          counts:{all:0,technician:0,farmer:0,overdue:0}};
        if(path.startsWith('/fieldlens/date-inbox?filter='))return {...base,role,filter:'pending',items:[],
          counts:{pending:0,expired:0,decisions:0}};
        assert.ok(path.startsWith(declines?'/fieldlens/declined-dates?filter=':'/fieldlens/date-suggestions?filter='));requests++;
        if(error)throw Object.assign(new modules['./api'].ApiError(),{status:error});
        const params=new URLSearchParams(path.split('?')[1]);
        const filter=params.get('filter'),page=Number(params.get('page'));
        const counts=declines?{declined:shrink?1:16,late:1,soon:shrink?0:2}:{available:shrink?1:16,today:1,passed:2};
        const items=Array.from({length:Math.min(15,counts[filter]-(page-1)*15)},(_,j)=>{
          if(declines){
            const index=(page-1)*15+j+(filter==='soon'?1:0);
            return {id:id.slice(0,-2)+String(29+j),ref:'CW-'+page+'-'+j,crop:'Corn',declinedAt:base.asOf,
              requested:'2026-12-17',suggested:'2026-12-18',due:!index?'2026-12-19':index<3?'2026-12-21':'2026-12-28'};
          }
          const suggested=filter==='passed'?'2026-12-18':!j && page===1?base.today:'2026-12-21';
          return {id:id.slice(0,-2)+String(29+j),ref:'CW-'+page+'-'+j,
            crop:'Corn',updated:base.asOf,state:'kept',due:'2026-12-22',requested:'2026-12-19',suggested};
        });
        return {...base,page,role,filter,counts,items};
      };
      const i=declines?shared.declinedCopy('en'):shared.dateInboxCopy('en',true);
      const all=declines?'All declines':'Available';
      const props={owner:role,role,dateInbox:true,dateSuggestions:true,declinedDates:declines,visitTasks:true,week:true,refreshVersion:0,open:(...args)=>{open=args;}};
      const has=copy=>items('text').some(x=>String(x.props.children).includes(copy));
      await show(props);await press(t.title);assert.equal(requests,0);
      await press('Date requests');assert.ok(button('Pending (0)'));
      await press(i.title);assert.ok(button(all+' (16)').selected);
      if(declines){
        assert.ok(has('Official deadline · 2026-12-19'));assert.ok(has('Requested · 2026-12-17'));
        assert.ok(has('Declined · 2026-12-18'));
        await press('Overdue (1)');assert.ok(button('Overdue (1)').selected);
        await press('Next 7 days (2)');assert.ok(has('Official deadline · 2026-12-21'));
        await press(role==='technician'?i.review:role==='farmer'?i.manage:i.view);
        assert.equal(open[1],'case-visit');assert.equal(open[2].task,'soon');
      }else{
        assert.ok(has('Official deadline · 2026-12-22'));assert.ok(has('Requested · 2026-12-19'));
        assert.ok(has('Suggested · 2026-12-20 · Today'));
        await press('Today (1)');assert.ok(button('Today (1)').selected);
        await press('Passed (2)');assert.ok(has('Suggested · 2026-12-18 · Passed'));
        await press(role==='technician'?i.review:role==='farmer'?i.another:i.view);
        assert.equal(open[1],'case-visit');assert.equal(open[2].task,'passed');
      }
      await press(all+' (16)');await press(c.more);await press(c.next);
      await press(role==='technician'?i.review:role==='farmer'?i.manage:i.view);
      assert.equal(open[0],id);assert.equal(open[2].page,2);assert.equal(open[2].task,declines?'declined':'available');
      await unmount();await show({...props,initial:open[2]});
      assert.ok(button(c.previous));assert.ok(button(all+' (16)').selected);
      await press(t.title);assert.ok(button(t.all+' (0)'));await press(c.back);assert.ok(button(c.week));
      await unmount();
      for (const code of [403,404]) {
        error=code;
        await show({...props,initial:open[2]});
        assert.ok(button(t.all+' (0)'));assert.ok(!button(i.title));assert.ok(button('Date requests'));
        await press('Date requests');assert.ok(button('Pending (0)'));await unmount();
      }
      error=503;
      await show({...props,initial:open[2]});
      assert.ok(items('message').some(m=>m.props.text===i.error));
      error=0;await press(c.refresh);
      assert.ok(button(c.previous));assert.ok(has('CW-2-0'));
      shrink=true;await press(c.refresh);
      assert.ok(has('CW-1-0'));assert.ok(!button(c.previous));assert.ok(button(all+' (1)').selected);
      await unmount();
      const before=requests;
      await show({...props,initial:open[2],dateSuggestions:declines,declinedDates:false});
      assert.ok(button(c.action+' (0)'));await press(t.title);assert.ok(!button(i.title));assert.ok(button('Date requests'));
      assert.equal(requests,before);await unmount();
    }
    console.log(declines?'Android Phase 45 declined dates, roles, filters, paging, retry and rollback passed.':
      'Android Phase 43 suggested dates, official deadlines, filters, decisions, links, restoration, 403, 404, 503, retry, disappearing page and rollback passed.');
    return;
  }
  if(['--visit-date-inbox','--visit-replacement-requests','--visit-date-review'].includes(process.argv[2])){
    const review=process.argv[2]==='--visit-date-review';
    const replacements=review || process.argv[2]==='--visit-replacement-requests';
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    const {Priorities}=screen('Priorities');
    modules['react-native'].AppState={addEventListener:()=>({remove(){}})};
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,refresh(){}};
    };
    for(const role of ['farmer','technician','administrator']){
      let open,requests=0;
      const c=shared.priorityCopy('en',role),t=shared.visitTaskCopy('en',role);
      const base={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',page:1};
      const id='00000000-0000-4000-8000-000000000029';
      modules['./api'].api=async(owner,path)=>{
        assert.equal(owner,role);
        if(path.startsWith(shared.priorityPath(role)))return {...base,counts:{action:0,waiting:0},items:[]};
        if(path.startsWith('/fieldlens/visit-tasks?filter='))return {...base,role,filter:'all',items:[],
          counts:{all:0,technician:0,farmer:0,overdue:0}};
        assert.ok(path.startsWith(review?'/fieldlens/date-review?filter=':
          replacements?'/fieldlens/replacement-requests?filter=':'/fieldlens/date-inbox?filter='));requests++;
        const params=new URLSearchParams(path.split('?')[1]);
        const filter=params.get('filter'),page=Number(params.get('page'));
        const counts={pending:review?17:16,expired:1,decisions:2,...(replacements?{replacements:16}:{}),...(review?{urgent:16}:{})};
        const items=Array.from({length:Math.min(15,counts[filter]-(page-1)*15)},(_,j)=>{
          const state=filter==='decisions'?(j?'accepted':'kept'):'pending';
          if(review && state==='pending' && filter!=='expired' && (filter==='urgent' || j || page>1)){
            const stamp='2026-12-19T15:59:59Z';
            return {id:id.slice(0,-2)+String(29+j),ref:'CW-'+page+'-'+j,crop:'Corn',state,updated:stamp,
              due:j?'2026-12-20':'2026-12-22',requested:j?'2026-12-21':'2026-12-20',
              previousDecline:{date:j?'2026-12-21':'2026-12-23',declinedAt:stamp}};
          }
          return {id:id.slice(0,-2)+String(29+j),ref:'CW-'+page+'-'+j,
            crop:'Corn',updated:base.asOf,state,due:'2026-12-22',
            ...(replacements && !review && state==='pending'?{previousDecline:{date:j?'2026-12-21':'2026-12-23',declinedAt:base.asOf}}:{}),
            requested:state==='accepted'?'2026-12-22':!j && page===1?'2026-12-19':'2026-12-21'};
        });
        return {...base,page,role,filter,counts,items};
      };
      const i=shared.dateInboxCopy('en');
      const props={owner:role,role,dateInbox:true,visitTasks:true,week:true,refreshVersion:0,
        dateSuggestions:replacements,declinedDates:replacements,replacementRequests:replacements,dateReview:review,open:(...args)=>{open=args;}};
      const has=copy=>items('text').some(x=>String(x.props.children).includes(copy));
      await mount(Priorities,props);await press(t.title);assert.equal(requests,0);
      await press(i.title);assert.ok(button(review?'Pending (17)':'Pending (16)').selected);
      assert.ok(has('Official deadline · 2026-12-22'));assert.ok(has('Requested · 2026-12-19 · Date passed'));
      await press('Date passed (1)');assert.ok(button('Date passed (1)').selected);
      await press('Decisions (2)');assert.ok(button(i.accepted) && button(i.kept));
      await press(i.kept);assert.equal(open[1],'case-visit');assert.equal(open[2].task,'decisions');
      const list=review?'Review today (16)':replacements?'After a decline (16)':'Pending (16)';
      await press(list);
      if(review){
        assert.ok(has('Last day to approve · Waiting since yesterday'));
        assert.ok(has('Deadline today · Waiting since yesterday'));
      }
      if(replacements){
        assert.ok(has('Previously declined · 2026-12-23'));
        assert.ok(has('Previously declined, now requested · 2026-12-21'));
      }
      await press(c.more);await press(c.next);
      await press(role==='technician'?i.review:role==='farmer'?i.manage:i.view);
      assert.equal(open[0],id);assert.equal(open[2].page,2);assert.equal(open[2].task,review?'urgent':replacements?'replacements':'pending');
      await unmount();await mount(Priorities,{...props,initial:open[2]});
      assert.ok(button(c.previous));assert.ok(button(list).selected);
      await press(t.title);assert.ok(button(t.all+' (0)'));await press(c.back);assert.ok(button(c.week));
      await unmount();
      const before=requests;
      await mount(Priorities,{...props,initial:open[2],dateInbox:replacements,replacementRequests:review,dateReview:false});
      assert.ok(button(c.action+' (0)'));await press(t.title);assert.equal(!!button(i.title),replacements);
      assert.equal(requests,before);await unmount();
    }
    console.log(review?'Android Phase 47 review order, roles, timing, deadlines, paging and rollback passed.':
      replacements?'Android Phase 46 filters, roles, new preference, links, restoration and rollback passed.':
      'Android Phase 40 date requests, official deadlines, filters, decisions, links, restoration and rollback passed.');
    return;
  }
  if(process.argv[2]==='--visit-tasks'){
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    const {Priorities}=screen('Priorities');
    modules['react-native'].AppState={addEventListener:()=>({remove(){}})};
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,refresh(){}};
    };
    for(const role of ['farmer','technician','administrator']){
      let open;
      const c=shared.priorityCopy('en',role),t=shared.visitTaskCopy('en',role);
      const base={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',page:1};
      const id='00000000-0000-4000-8000-000000000029';
      modules['./api'].api=async(owner,path)=>{
        assert.equal(owner,role);
        if(path.startsWith(shared.priorityPath(role)))return {...base,counts:{action:0,waiting:0},items:[]};
        assert.ok(path.startsWith('/fieldlens/visit-tasks?filter='));
        const params=new URLSearchParams(path.split('?')[1]);
        const filter=params.get('filter'),page=Number(params.get('page'));
        const counts={all:17,farmer:1,technician:16,overdue:1};
        const items=Array.from({length:Math.min(15,counts[filter]-(page-1)*15)},(_,i)=>{
          const stage=filter==='farmer'||(filter==='all' && i===1)?'reported':!i && page===1?'planned':'pending';
          return {id:id.slice(0,-2)+String(29+i).padStart(2,'0'),ref:'CW-'+page+'-'+i,
            stage,crop:'Corn',day:'2026-12-17',due:stage==='planned'?'2026-12-19':null};
        });
        return {...base,page,role,filter,counts,items};
      };
      const props={owner:role,role,visitTasks:true,week:true,refreshVersion:0,open:(...args)=>{open=args;}};
      await mount(Priorities,props);
      assert.ok(button(c.week));await press(t.title);
      assert.ok(button(t.all+' (17)').selected);
      assert.ok(items('button').some(b=>b.props.label?.includes(c.past)));
      await press(t.farmer+' (1)');
      await press(role==='farmer'?t.confirm:t.reported);
      assert.equal(open[0],id);assert.equal(open[1],'case-visit');assert.equal(open[2].task,'farmer');
      await press(t.technician+' (16)');
      await press(c.more);await press(c.next);
      await press(role==='technician'?t.review:t.pending);
      assert.equal(open[2].page,2);assert.equal(open[2].task,'technician');
      await unmount();await mount(Priorities,{...props,initial:open[2]});
      assert.ok(button(c.previous));assert.ok(button(t.technician+' (16)').selected);
      await press(c.back);assert.ok(button(c.week));assert.ok(button(c.action+' (0)'));
      await unmount();
      await mount(Priorities,{...props,initial:open[2],visitTasks:false});
      assert.ok(!button(t.title) && button(c.action+' (0)'));
      await unmount();
    }
    console.log('Android post-visit tasks, all roles, deadline, paging, links, Back and disabled flag passed.');
    return;
  }
  if(process.argv[2]==='--visit-deadlines'){
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    const {Priorities}=screen('Priorities');
    modules['react-native'].AppState={addEventListener:()=>({remove(){}})};
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,refresh(){}};
    };
    for(const role of ['farmer','technician','administrator']){
      let open,down=false;
      const c=shared.priorityCopy('en',role), t=shared.visitTaskCopy('en',role);
      const base={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',page:1};
      modules['./api'].api=async(owner,path)=>{
        assert.equal(owner,role);
        if(path.startsWith(shared.priorityPath(role)))return {...base,counts:{action:0,waiting:0},items:[]};
        if(path.startsWith(shared.visitTasksPath))return {...base,role,filter:'all',counts:{all:0,technician:0,farmer:0,overdue:0},items:[]};
        const legacy=path.startsWith(shared.weekPath);
        assert.ok(legacy || path.startsWith(shared.deadlinePath));
        if(down && !legacy)throw Object.assign(new Error('offline source'),{status:503});
        const query=new URLSearchParams(path.split('?')[1]);
        const offset=Number(query.get('day')),onlyDeadlines=query.get('filter')==='deadlines';
        const days=Array.from({length:8},(_,i)=>({date:i?'2026-12-'+(19+i):null,count:i<2?1:0}));
        const date=days[offset+1].date || '2026-12-18';
        const codes=[...(!legacy?['visitDeadline']:[]),...(!onlyDeadlines?[role==='farmer'?'photo':'updateDue']:[])];
        return {...base,offset,days,...(!legacy?{role,onlyDeadlines}:{}),
          items:days[offset+1].count?[{id:'id',ref:'CW-1',reasons:codes.map(code=>({code,date,count:1}))}]:[]};
      };
      const props={owner:role,role,week:true,deadlines:true,visitTasks:true,refreshVersion:0,open:(...args)=>{open=args;}};
      const find=label=>items('button').find(b=>b.props.label?.startsWith(label+' · '))?.props.label;
      const due=role==='technician'?c.visitDeadline:c.monitorDeadline;
      const ordinary=role==='farmer'?c.photo:role==='technician'?c.waiting+' · '+c.updateDue:c.updateDue;
      await mount(Priorities,props);
      await press(c.week);
      assert.ok(button(c.allWork).selected && find(due) && find(ordinary));
      await press(c.deadlineOnly);assert.ok(button(c.deadlineOnly).selected && !find(ordinary));
      await press(c.past+' (1)');
      assert.ok(find(due).includes(c.past));
      await press(find(due));assert.equal(open[1],'case-visit');
      assert.equal(open[2].day,-1);assert.equal(open[2].only,true);
      await unmount();await mount(Priorities,{...props,initial:open[2]});
      assert.ok(button(c.deadlineOnly).selected && button(c.past+' (1)').selected);
      await press('Mon 21 (0)');assert.ok(items('message').some(m=>m.props.text===c.deadlineEmpty));
      await press(c.today+' (1)');down=true;await press(c.allWork);
      assert.ok(find(ordinary) && !find(due));
      assert.ok(items('message').some(m=>m.props.text===c.deadlineMissing));
      await press(t.title);assert.ok(button(t.all+' (0)'));
      await unmount();await mount(Priorities,{...props,initial:open[2],deadlines:false});
      assert.ok(button(c.week));await press(c.week);
      assert.ok(!button(c.deadlineOnly) && find(ordinary));
      await unmount();
    }
    console.log('Android extended planner for all roles, mixed work, scope, visit links, Back, fallback and rollback passed.');
    return;
  }
  if(process.argv[2]==='--week'){
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    const {Priorities}=screen('Priorities');
    modules['react-native'].AppState={addEventListener:()=>({remove(){}})};
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,refresh(){}};
    };
    for(const role of ['farmer','technician','administrator']){
      let open;
      const c=shared.priorityCopy('en',role), farmer=role==='farmer';
      const snapshot={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',page:1};
      modules['./api'].api=async(owner,path)=>{
        assert.equal(owner,role);
        if(path.startsWith(shared.priorityPath(role)))return {...snapshot,counts:{action:0,waiting:0},items:[]};
        assert.ok(path.startsWith('/fieldlens/week?day='));
        const offset=Number(path.split('=')[1].split('&')[0]);
        const days=Array.from({length:8},(_,i)=>({date:i?'2026-12-'+(19+i):null,count:i<=2?1:0}));
        const date=days[offset+1].date || '2026-12-18';
        const code=offset===1?(farmer?'photo':'check'):farmer?(offset<0?'missed':'confirmed'):'visit';
        return {...snapshot,offset,days,items:days[offset+1].count?[{id:'id',ref:'CW-1',reasons:[{code,date,count:1}]}]:[]};
      };
      const props={owner:role,role,week:true,refreshVersion:0,open:(...args)=>{open=args;}};
      await mount(Priorities,props);
      await press(c.week);
      assert.ok(button(c.today+' (1)').selected);
      await press(c.past+' (1)');
      const action=label=>items('button').find(b=>b.props.label?.startsWith(label+' · ')).props.label;
      await press(action(farmer?c.missed:c.visit));
      assert.equal(open[1],'case-visit');assert.equal(open[2].day,-1);
      await press('Mon 21 (1)');
      await press(action(farmer?c.photo:c.check));
      assert.equal(open[1],farmer?'case-recovery':'case-investigation');
      assert.equal(open[2].day,1);
      await unmount();
      await mount(Priorities,{...props,initial:open[2]});
      assert.ok(button('Mon 21 (1)').selected);
      await press('Sat 26 (0)');
      assert.ok(items('message').some(m=>m.props.text===c.weekEmpty));
      await press(c.back);assert.ok(button(c.week));
      await unmount();
      await mount(Priorities,{...props,initial:open[2],week:false});
      assert.ok(!button(c.week) && button(c.action+' (0)'));
      await unmount();
    }
    console.log('Weekly planner across Android roles, past due, day selection, case links, Back and flag passed.');
    return;
  }
  if(['--priorities','--farmer-actions','--admin-desk'].includes(process.argv[2])){
    const farmer=process.argv[2]==='--farmer-actions', office=process.argv[2]==='--admin-desk';
    const role=office?'administrator':farmer?'farmer':'technician', owner=office?'admin':farmer?'farmer':'tech';
    const shared=modules['../../public/assets/fieldlens-priorities.js']=require('../../public/assets/fieldlens-priorities.js');
    const {Priorities}=screen('Priorities');
    let active,open,loads=0,removed=false;
    modules['react-native'].AppState={addEventListener:(_,fn)=>{active=fn;return {remove:()=>{removed=true;}};}};
    const snapshot={today:'2026-12-20',asOf:'2026-12-19T23:01:00Z',counts:{action:4,waiting:1},page:1,brief:true};
    const c=shared.priorityCopy('en',role);
    modules['./api'].api=async(owner,path)=>{
      assert.equal(owner,office?'admin':farmer?'farmer':'tech');loads++;
      assert.ok(path.startsWith((office?'/fieldlens/admin-desk':farmer?'/fieldlens/farmer-actions':'/fieldlens/priorities')+'?filter='));
      const waiting=path.includes('waiting');
      return {...snapshot,items:Array.from({length:waiting?1:4},(_,i)=>({id:'id'+i,ref:'CW-'+i,
        reasons:office?(waiting?[{code:'visit',date:'2026-12-21',count:1}]:
          [{code:'help',date:null,count:1},{code:'reschedule',date:null,count:1},
            {code:'check',date:snapshot.today,count:2},{code:'transfer',date:null,count:1}]):
          farmer?(waiting?[{code:'submitted',date:null}]:[{code:'question',date:null},
          {code:'newDate',date:null},{code:'photo',date:snapshot.today}]):
          (waiting?['answerDue']:['help','reschedule','reply']).map(code=>({code,date:null,count:1}))}))};
    };
    modules['./ui'].useResource=(load,deps)=>{
      const [data,write]=React.useState();
      React.useEffect(()=>{load(new AbortController().signal).then(write);},deps);
      return {data,refresh:()=>{refreshed=true;}};
    };
    await mount(Priorities,{owner,role,open:(...args)=>{open=args;},refreshVersion:0});
    const first=farmer?c.question:c.help;
    assert.equal(items('button').filter(b=>b.props.label===first).length,3);
    await press(c.more);
    assert.equal(items('button').filter(b=>b.props.label===first).length,4);
    if(farmer){
      assert.equal(button(c.brief),undefined);
      const photo=items('button').find(b=>b.props.label?.startsWith(c.photo)).props.label;
      await press(photo);assert.equal(open[1],'case-recovery');
    }
    if(office){
      assert.equal(button(c.brief),undefined);
      const check=items('button').find(b=>b.props.label?.startsWith(c.check+' × 2')).props.label;
      await press(check);assert.equal(open[1],'case-investigation');
    }
    for(const [key,source] of office?[['help','recovery'],['reschedule','visit'],['transfer','actions'],['open','report']]:
        farmer?[['newDate','visit'],['question','actions'],['open','report']]:
        [['help','recovery'],['reschedule','visit'],['reply','actions'],['brief','brief']]){
      await press(c[key]);assert.deepEqual(open,['id0','case-'+source,{filter:'action',page:1,expanded:true}]);
    }
    await press(c.waiting+' (1)');
    assert.equal(button(first),undefined);
    if(office){
      const visit=items('button').find(b=>b.props.label?.startsWith(c.visit)).props.label;
      await press(visit);assert.equal(open[1],'case-visit');
    }else await press(farmer?c.submitted:c.waiting+' · '+c.answerDue);
    assert.equal(open[2].filter,'waiting');
    await act(()=>active('active'));assert.equal(loads,3);
    await press(c.refresh);assert.equal(refreshed,true);
    await unmount();assert.equal(removed,true);
    console.log(role,'Android priorities, links, filters, expansion, foreground refresh and cleanup passed.');
    if(!office)return;
  }
  if(['--coach','--replies','--brief','--next','--admin-desk'].includes(process.argv[2])){
    // Exercise the real CaseView actions. Substitute only unrelated sections and the API.
    for(const name of ['expo-video','./FieldFraming','./field-recovery','./FieldComparison','./FieldInvestigations',
      './FieldVisits','./Home','./Map','./sync'])modules[name]={};
    modules['../../public/assets/fieldlens-recovery.js']=require('../../public/assets/fieldlens-recovery.js');
    modules['./FieldLensReview']={FieldLensReview:'review'};
    modules['./CaseFields']={CaseFields:'case-fields'};
    modules['./ui'].StatusPill='status';
  }
  if(process.argv[2]==='--admin-desk'){
    modules['./FieldInvestigations']={FieldInvestigations:'investigation'};
    modules['./FieldVisits']={FieldVisit:'visit'};
    modules['./field-recovery']={RecoveryPlan:'recovery'};
    const {CaseView}=screen('Case');
    const data={incident:{id:'case',farmer_id:'farmer',crop:'Corn',status:'Under Investigation',
      location:{label:'Butuan'},description:'Spots on the leaves.'},actions:[],findings:[],people:[],photos:[],
      attachments:[],history:[],fieldlens:{enabled:true,recovery:true,visits:true,investigations:true}};
    let detail;
    modules['./ui'].useResource=()=>detail;
    modules['./api'].api=async(_,url)=>{assert.ok(url.startsWith('/media/stage?scope='));return {items:[]};};
    for(const section of ['actions','investigation','visit','recovery','report']){
      const props={profile:{id:'admin',role:'administrator'},online:true,id:'case',refreshVersion:0,source:'case-'+section};
      detail={loading:true};
      await mount(CaseView,props);
      detail={data};
      await act(()=>instance.update(React.createElement(CaseView,props)));
      const offsets=[];
      items('page')[0].props.scrollRef.current={scrollTo:o=>offsets.push(o.y)};
      const title=section==='actions'?'Case actions':section==='report'?'Farmer’s observation':null;
      const target=title?items('card').find(n=>n.props.title===title):
        items('view').find(n=>n.props.onLayout && n.findAllByType(section).length);
      target.props.onLayout({nativeEvent:{layout:{y:420}}});
      assert.deepEqual(offsets,[408],section);
      await unmount();
    }
    console.log('Android administrator case destinations after access checks passed.');
    return;
  }
  if(process.argv[2]==='--next'){
    modules['../../public/assets/fieldlens-investigations.js']=require('../../public/assets/fieldlens-investigations.js');
    modules['./FieldVisits']=screen('FieldVisits');
    modules['./field-recovery']=screen('field-recovery');
    const {CaseView}=screen('Case');
    const c=nextSteps.nextCopy('en');
    const request={id:'q',actor_id:'tech',actor_role:'technician',action_type:'request_info',visibility:'farmer',
      status_before:'Under Investigation',status_after:'Needs More Information',message:'When did this start?'};
    const data={incident:{id:'case',farmer_id:'farmer',crop:'Corn',location:{label:'Butuan'},
      status:request.status_after,description:'Spots on the leaves.'},people:[],history:[],findings:[],
      photos:[],attachments:[],actions:[request],fieldlens:{enabled:true,replies:true,visits:true,recovery:true,nextSteps:true}};
    const today='2026-12-18';
    const visit={state:'proposed',active:true,day:'2026-12-21',revision:1,today};
    const task={action:'share',task:'count',current:true,message:'Check two rows.',due:today,revision:1,recorded:today};
    const plan={state:'waiting',assignment:'active',revision:1,today,due:today,items:[task],active:true};
    const appointment={data:{visit}};
    let recovery={data:plan},detail={data};
    const writes=[];
    modules['./ui'].useResource=(_,deps)=>deps[1]==='/incidents/case/recovery'?recovery:
      deps.length===2 && deps[1]==='case'?appointment:detail;
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(owner,'farmer');
      if(url.startsWith('/media/stage?scope='))return {items:[]};
      const body=options.body;
      writes.push(body.action);
      if(url==='/incidents/case/visit'){
        if(body.action==='reschedule')throw Object.assign(new Error('Unable to confirm this change'),{status:503});
        assert.deepEqual(body,{action:'confirm',day:null,revision:1});
        return {visit:{...visit,revision:2,state:'confirmed'}};
      }
      if(url==='/incidents/case/recovery'){
        assert.equal(body.message,'No new spots.');
        if(writes.length===2)throw Object.assign(new Error('Task changed'),{status:409});
        return {...plan,state:'review',revision:2,items:[{...body,revision:2,current:true,recorded:today},task]};
      }
      assert.equal(url,'/incidents/case/actions');
      assert.equal(body.message,'Yesterday morning.');
      return {};
    };
    const props={profile:{id:'farmer',role:'farmer'},id:'case',online:true,refreshVersion:0};
    const update=async changes=>act(()=>instance.update(React.createElement(CaseView,{...props,...changes})));
    const card=title=>items('card').find(e=>e.props.title===title);
    const panel=()=>card(c.title);
    const text=()=>panel().findAllByType('text').flatMap(n=>n.props.children);
    const draft=()=>find('field','Message or reason');
    // Home opens a specific section, even when case access resolves later.
    for(const [source,title] of [['case-actions','Case actions'],['case-visit','FieldLens · Field visit'],
        ['case-recovery','FieldLens · Recovery plan']]){
      detail={loading:true};
      await mount(CaseView,{...props,source});
      detail={data};
      await update({source});
      let target;
      items('page')[0].props.scrollRef.current={scrollTo:args=>{target=args.y;}};
      const node=source==='case-actions'?card(title):items('view').find(v=>v.props.onLayout &&
        v.findAllByType('card').some(n=>n.props.title===title));
      node.props.onLayout({nativeEvent:{layout:{y:412}}});
      assert.equal(target,400);
      await unmount();
    }
    await mount(CaseView,props);
    assert.ok(text().includes(request.message) && text().includes(task.message));
    await act(()=>draft().onChangeText('Yesterday morning.'));
    const offsets=[];
    items('page')[0].props.scrollRef.current={scrollTo:args=>offsets.push(args.y)};
    const wrapper=title=>items('view').find(v=>v.props.onLayout && v.findAllByType('card').some(n=>n.props.title===title));
    const layout=(node,y)=>node.props.onLayout({nativeEvent:{layout:{y}}});
    layout(wrapper('FieldLens · Recovery plan'),640);
    layout(wrapper('FieldLens · Field visit'),1120);
    layout(card('Case actions'),2080);
    for(const label of [c.taskLink,c.confirm,'Reply to MAO'])await press(label);
    assert.deepEqual(offsets,[628,1108,2068]);
    assert.equal(writes.length,0);
    await press('Confirm visit');
    assert.ok(text().some(value=>value.includes('Visit confirmed')) && !button(c.confirm));
    async function sendUpdate(){
      await press('Send field update');
      await select('What changed since the last check?','same');
      await act(()=>find('field','What did you notice?').onChangeText('No new spots.'));
      await press('Review and share');
      await press('Send field update');
    }
    await sendUpdate();
    assert.ok(text().includes(c.retry) && !text().includes(task.message));
    recovery={loading:true};await update({});
    assert.ok(text().includes(c.checking));
    recovery={data:plan};await update({});
    await sendUpdate();
    assert.ok(text().includes(c.submitted) && !button(c.taskLink));
    assert.equal(draft().value,'Yesterday morning.');
    assert.deepEqual(writes,['confirm','update','update']);
    await press('Request another date');
    assert.equal(writes.at(-1),'reschedule');
    assert.ok(text().includes(c.retry) && !text().some(value=>value.includes('Visit confirmed')));
    assert.equal(draft().value,'Yesterday morning.');
    for(const changes of [{profile:{...props.profile,id:'other'}},{online:false},{id:'other'}]){
      await update(changes);assert.ok(!panel());
    }
    for(const state of [{data,loading:true},{data,error:'forbidden'},{data:{...data,incident:{...data.incident,crop:'Palay'}}},
      {data:{...data,fieldlens:{...data.fieldlens,nextSteps:false}}}]){
      detail=state;await update({});assert.ok(!panel());
    }
    await unmount();
    console.log('Android farmer next steps, source jumps, visit, task conflict, recovery update, draft and privacy passed.');
    return;
  }
  if(process.argv[2]==='--brief'){
    modules['./FieldVisits']=screen('FieldVisits');
    modules['./FieldInvestigations']={OfflineCheck:'offline-check'};
    const {CaseView}=screen('Case');
    const c=caseBrief.briefCopy('en');
    const profile={id:'tech',role:'technician'};
    const active='Under Investigation',waiting='Needs More Information';
    const request={id:'q',actor_role:'technician',actor_id:'tech',visibility:'farmer',action_type:'request_info',
      created_at:'2026-12-01T12:01:00Z',status_before:active,status_after:waiting,message:'When? How many rows?'};
    const reply={id:'a',actor_role:'farmer',actor_id:'farmer',visibility:'farmer',action_type:'clarify',
      created_at:'2026-12-02T12:01:00Z',status_before:waiting,status_after:active,message:'Two rows.'};
    const data={incident:{id:'case',farmer_id:'farmer',crop:'Corn',location:{label:'Butuan'},status:active,
      description:'Yellow leaves.',observed_on:'2026-11-30'},assignment:{technician_id:'tech'},
      fieldlens:{enabled:true,coach:true,replies:true,replyAssistant:true,caseBrief:true,visits:true,views:[]},
      people:[],photos:[],attachments:[],actions:[reply,request],findings:[],history:[
        {actor_role:'farmer',changed_by:'farmer',from_status:waiting,created_at:'2026-11-30T12:01:00Z',remarks:'Near the path.'}]};
    const visit={day:'2026-12-22',today:'2026-12-18',active:true,state:'confirmed',revision:1};
    let resource={data:{visit}},detail={data},writes=0;
    modules['./ui'].useResource=(_,deps)=>deps[1]==='case' && deps.length===2?resource:detail;
    modules['./api'].api=async(owner,url,options)=>{
      if(url.startsWith('/media/stage?scope='))return {items:[]};
      assert.equal(url,'/incidents/case/visit');
      assert.equal(options.method,'PUT');
      writes++;
      if(writes===2)throw Object.assign(new Error('Rescheduled'),{status:409});
      return {visit:{...visit,day:options.body.day,state:'proposed',revision:2}};
    };
    const props={profile,id:'case',online:true,refreshVersion:0};
    const update=async changes=>act(()=>instance.update(React.createElement(CaseView,{...props,...changes})));
    const cards=title=>items('card').filter(e=>e.props.title===title);
    const summary=()=>cards(c.title)[0].findAllByType('text').map(n=>n.props.children).flat();
    await mount(CaseView,props);
    assert.ok(summary().includes(c.time) && summary().includes('Visit confirmed · 2026-12-22'));
    assert.ok(!button(c.original));
    await press(c.show);
    assert.ok(summary().includes(reply.message));
    await select('Action','request_info');
    const draft=()=>find('field','Message or reason');
    await act(()=>draft().onChangeText('Keep this unsent request.'));
    const scrolls=[];
    items('page')[0].props.scrollRef.current={scrollTo:args=>scrolls.push(args.y)};
    const layout=(item,y)=>item.props.onLayout({nativeEvent:{layout:{y}}});
    layout(cards(c.report)[0],1200);
    layout(cards('Case actions')[0],1800);
    const timeline=cards('Case timeline')[0];
    layout(timeline,3100);
    const rows=timeline.findAllByType('view').filter(n=>n.props.onLayout);
    rows.forEach((row,index)=>layout(row,100+index*150));
    layout(items('view').find(n=>n.props.onLayout && n.findAllByType('card').some(card=>card.props.title==='FieldLens · Field visit')),900);
    await press(c.original);await press(c.seeRequest);await press(c.seeReply);await press(c.seeVisit);
    await press(c.actions);
    assert.deepEqual(scrolls,[1188,3338,3188,888,1788]);
    await press(c.older+' (1)');
    assert.ok(summary().includes('Near the path.'));
    await act(()=>cards(c.title)[0].findAllByType('button').filter(n=>n.props.label===c.seeReply)[1].props.onPress());
    assert.equal(scrolls.at(-1),3488);
    assert.equal(draft().value,'Keep this unsent request.');
    assert.equal(writes,0);
    await select('Visit date','2026-12-24');await press('Propose date');
    assert.equal(writes,1);
    assert.ok(summary().includes('Awaiting farmer confirmation · 2026-12-24'));
    await select('Visit date','2026-12-25');await press('Propose date');
    assert.equal(writes,2);
    assert.ok(summary().includes('Field visits are temporarily unavailable.'));
    assert.ok(!summary().includes('Awaiting farmer confirmation · 2026-12-24'));
    resource={loading:true};await update({});
    assert.ok(summary().includes('Loading visit…') && !button(c.seeVisit));
    resource={error:'offline'};await update({});
    assert.ok(summary().includes('Field visits are temporarily unavailable.') && button(c.seeVisit));
    resource={data:{visit:null}};await update({});
    assert.ok(!button(c.seeVisit));
    await press(c.hide);
    assert.equal(draft().value,'Keep this unsent request.');
    assert.ok(!button(c.original));
    for(const changes of [{id:'different'},{profile:{...profile,id:'other'}},{online:false}]){
      await update(changes);assert.equal(cards(c.title).length,0);
    }
    for(const next of [{data,loading:true},{data,error:'denied'},{data:{...data,incident:{...data.incident,crop:'Palay'}}},
      {data:{...data,fieldlens:{...data.fieldlens,caseBrief:false}}}]){
      detail=next;await update({});assert.equal(cards(c.title).length,0);
    }
    await unmount();
    console.log('Mobile case brief, source jumps, visit updates, access and study exclusions passed.');
    return;
  }
  if(process.argv[2]==='--replies'){
    const farmer={id:'farmer',role:'farmer'},tech={id:'tech',role:'technician'};
    const active='Under Investigation',waiting='Needs More Information';
    const request={id:'request',actor_role:'technician',actor_id:'tech',visibility:'farmer',action_type:'request_info',
      created_at:'2026-12-01T12:01:00Z',status_before:active,status_after:waiting,
      message:'When did it start? How many rows? Send a photo.'};
    const data={incident:{id:'case',farmer_id:farmer.id,crop:'Corn',location:{label:'Butuan'},status:waiting,
      description:'Brown marks on leaves in two rows yesterday.'},assignment:{technician_id:'tech'},
      fieldlens:{enabled:true,replies:true},people:[],photos:[],attachments:[],actions:[request],findings:[],history:[]};
    const updates=[],uploads=[];
    modules['./ui'].useResource=()=>({data,refresh:()=>{refreshed=true;}});
    modules['./device'].eraseFile=()=>{};
    modules['./sync'].uploadFile=async(owner,key,file,id)=>{
      assert.equal(owner,'farmer');assert.equal(id,'case');
      uploads.push(file.id);return 'photo-id';
    };
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(owner,'farmer');
      if(url.startsWith('/media/stage?scope='))return {items:[]};
      assert.equal(url,'/incidents/case/actions');
      updates.push(options.body);
    };
    const c=replies.replyCopy('en');
    const {CaseView}=screen('Case');
    const props={id:'case',online:true,refreshVersion:0};
    const text=()=>items('text').map(e=>e.props.children);
    const files=()=>items('files')[0].props;
    await mount(CaseView,{...props,profile:farmer});
    assert.ok(text().includes(c.guide));
    assert.equal(text().filter(line=>line===c.check).length,3);
    assert.ok(text().includes(c.timeHint));
    assert.equal(find('select','Action').value,'clarify');
    const refresh=async version=>act(()=>instance.update(React.createElement(CaseView,{...props,profile:farmer,refreshVersion:version})));
    await act(()=>find('field','Message or reason').onChangeText('Earlier reply draft.'));
    data.fieldlens.replies=false;
    await refresh(1);
    assert.equal(find('field','Message or reason').value,'Earlier reply draft.');
    data.fieldlens.replies=true;
    data.actions=[{...request,id:'next-request'}];
    await refresh(2);
    assert.equal(find('field','Message or reason').value,'');
    const answer='Three rows.';
    await act(()=>find('field','Message or reason').onChangeText(answer));
    assert.equal(text().filter(line=>line===c.found).length,1);
    const photo={id:'new',type:'image/png',name:'new.png',local:true};
    await act(()=>files().onBusyChange(true));
    assert.equal(button('Send case update').disabled,true);
    await act(async()=>{
      files().onPhotoCheck('new',modules['../../public/assets/fieldlens.js'].photoTips.dark);
      await files().change([photo]);
      files().onBusyChange(false);
    });
    assert.ok(text().includes(c.attached) && text().includes(c.dark));
    await act(async()=>files().change([{id:'video',type:'video/mp4',local:true}]));
    assert.ok(text().includes(c.video) && !text().includes(c.attached) && !text().includes(c.dark));
    await act(async()=>files().change([photo]));
    assert.deepEqual(uploads,[]);assert.deepEqual(updates,[]);
    assert.equal(button('Send case update').disabled,false);
    await press('Send case update');
    assert.deepEqual(uploads,['new']);assert.equal(updates.length,1);
    assert.deepEqual(updates[0],{action:'clarify',action_key:'fixed-draft',message:answer,recommendations:'',
      technician_id:'',related_action_id:null,media_ids:['photo-id']});
    assert.ok(refreshed);
    await unmount();
    data.incident.status=active;
    data.actions.unshift({id:'reply',actor_role:'farmer',actor_id:'farmer',action_type:'clarify',visibility:'farmer',
      status_before:waiting,status_after:active,created_at:'2026-12-02T12:01:00Z',message:answer});
    data.attachments.push({id:'photo-id',action_id:'reply',content_type:'image/png',original_name:photo.name});
    data.fieldlens.views=[{ref:'media/photo-id',actionId:'reply',reply:true}];
    await mount(CaseView,{...props,profile:tech});
    assert.ok(text().includes(c.review) && text().includes(c.attached));
    assert.ok(!button(c.followUp));
    assert.equal(text().filter(line=>line===c.check).length,1);
    assert.ok(button('Open new.png'));
    await unmount();
    Object.assign(data.fieldlens,{coach:true,replyAssistant:true});
    await mount(CaseView,{...props,profile:tech});
    assert.ok(text().includes(c.inReport) && text().includes(c.noGaps));
    assert.ok(!button(c.followUp));
    await unmount();
    data.incident.description='Yellow leaves.';
    data.actions[1].message+=' Which part? Which variety?';
    const techProps={...props,profile:tech};
    const updateCase=async version=>act(()=>instance.update(React.createElement(CaseView,{...techProps,refreshVersion:version})));
    await mount(CaseView,techProps);
    assert.ok(text().includes(c.assistant) && text().includes(c.manualReview));
    assert.ok(text().includes(c.inReport) && text().includes(c.attached));
    assert.ok(button(c.followUp).disabled);
    await press(c.timeAsk);
    assert.ok(button(c.timeAsk).selected && !button(c.followUp).disabled);
    await press(c.timeAsk);
    assert.ok(button(c.followUp).disabled);
    await press(c.timeAsk);
    data.actions[0]={...data.actions[0],id:'new-reply'};
    data.fieldlens.views[0].actionId='new-reply';
    await updateCase(1);
    assert.ok(!button(c.timeAsk).selected && button(c.followUp).disabled);
    await press(c.timeAsk);
    await act(async()=>files().change([photo]));
    assert.ok(button(c.followUp).disabled);
    await press(c.followUp);
    const message=()=>find('field','Message or reason');
    assert.equal(message().value,'');
    await act(async()=>files().change([]));
    await select('Action','assessment');
    await act(()=>find('field','Recommendations (optional)').onChangeText('Keep these notes.'));
    assert.ok(button(c.followUp).disabled);
    await act(()=>find('field','Recommendations (optional)').onChangeText(''));
    await press(c.followUp);
    assert.equal(find('select','Action').value,'request_info');
    assert.equal(message().value,c.request+' '+c.timeAsk);
    assert.ok(text().includes(c.ready));
    const edited=message().value+' Please check your notes.';
    await act(()=>message().onChangeText(edited));
    await press(c.timeAsk);
    assert.ok(button(c.followUp).disabled);
    await press(c.followUp);
    assert.equal(message().value,edited);
    assert.equal(updates.length,1);
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(owner,tech.id);
      if(url.startsWith('/media/stage?scope='))return {items:[]};
      assert.equal(url,'/incidents/case/actions');
      updates.push(options.body);
    };
    await press('Send case update');
    assert.equal(updates.length,2);
    assert.deepEqual(updates[1],{action:'request_info',action_key:'fixed-draft',message:edited,
      recommendations:'',technician_id:'',related_action_id:null,media_ids:[]});
    await unmount();
    data.fieldlens.study=true;
    modules['./FieldStudy'].StudyReview='study-review';
    await mount(CaseView,{...props,profile:tech});
    assert.ok(!text().includes(c.review));
    assert.ok(!button(c.followUp));
    assert.equal(items('study-review').length,1);
    await unmount();
    data.incident.status=waiting;
    data.actions=[request];data.fieldlens={enabled:true};
    await mount(CaseView,{...props,profile:farmer});
    assert.ok(text().includes(request.message) && !text().includes(c.guide));
    assert.equal(find('field','Message or reason').editable,true);
    await unmount();
    console.log('Android guided reply, technician follow-up, selection reset, draft protection, edited send, photo checks, study exclusion and fallback passed.');
    return;
  }
  if(process.argv[2]==='--coach'){
    const fields={province_code:'1630400000',municipality_code:'1630400000',barangay_name:'Ampayon',
      crop:'Corn',description:'Something is different.',observed_on:'2024-01-01'};
    const draft={id:'draft',fields,status:'saved',files:[],version:0};
    const sent=[],edits=[],scans=[];
    const props={owner:'farmer',online:false,coach:'non-rice',draft,queue:async d=>sent.push(d),edit:async d=>edits.push(d)};
    const text=()=>items('text').map(e=>e.props.children);
    const c=coach.coachCopy('en');
    const review=async p=>{await mount(Report,p);await press('Continue');await press('Continue');};
    for(const options of [{coach:undefined},{draft:{...draft,attempted:true}},
      {coach:'all',draft:{...draft,fields:{...fields,crop:'Humay'}}},
      {online:true,coach:'non-rice',draft:{...draft,fields:{...fields,crop:'Rice'}}}]){
      await review({...props,...options});
      assert.ok(button(options.online?'Submit report':'Queue report'));
      assert.equal(button(c.edit),undefined);await unmount();
    }
    await review(props);
    assert.ok(text().includes(c.title) && text().includes(c.photoAsk));
    await press('Queue report');assert.deepEqual(sent,[draft]);await unmount();

    const files=[{id:'local',name:'dark.jpeg',type:'image/jpeg',local:true},
      {id:'remote',name:'saved.jpeg',type:'image/jpeg'},
      {id:'clip',name:'field.mp4',type:'video/mp4',local:true}];
    modules['./device'].withPlainFile=async(owner,file,work)=>{
      assert.equal(owner,'farmer');scans.push(file.id);return work({uri:'temporary'});
    };
    modules['./PhotoTools'].checkLocalPhoto=async uri=>{
      assert.equal(uri,'temporary');return modules['../../public/assets/fieldlens.js'].photoTips.dark;
    };
    await review({...props,online:true,draft:{...draft,files}});
    for(const line of [c.dark,c.manual,c.video,c.changeAsk,c.partAsk,c.extentAsk])assert.ok(text().includes(line),line);
    await press(c.manage);
    assert.equal(items('files')[0].props.fieldLens,true);
    await press('Continue');
    await press(c.edit);
    assert.ok(text().includes(c.partAsk));
    const description='Yellow spots on leaves in 2 rows.';
    await act(async()=>items('voice')[0].props.change(description));
    assert.equal(text().includes(c.partAsk),false);
    assert.deepEqual(edits,[{fields:{...fields,description}}]);
    await press('Continue');await press('Continue');
    assert.equal(text().filter(t=>t===c.found).length,3);
    assert.deepEqual(scans,['local']);
    await press('Submit report');
    assert.deepEqual(sent[1],{...draft,files,fields:{...fields,description}});await unmount();

    const {TechnicianCoach}=modules['./evidence-coach'];
    const data={incident:{id:'case',description:'Yellow leaves.',status:'Under Investigation'},
      fieldlens:{enabled:true,coach:true,views:[]},assignment:{technician_id:'tech'}};
    const requests=[];
    const tech={data,profile:{role:'technician',id:'tech'},canDraft:true,occupied:false,onDraft:t=>requests.push(t)};
    await mount(TechnicianCoach,tech);
    assert.ok(button(c.draft).disabled);
    await press(c.extentAsk);assert.deepEqual(requests,[]);
    await press(c.draft);assert.deepEqual(requests,[c.request+' '+c.extentAsk]);
    await unmount();
    await mount(TechnicianCoach,{...tech,occupied:true});
    await press(c.photoAsk);assert.ok(button(c.draft).disabled);
    await press(c.draft);assert.equal(requests.length,1);
    await unmount();
    await mount(TechnicianCoach,{...tech,profile:{id:'other',role:'technician'}});
    assert.equal(text().includes(c.staff),false);
    await unmount();
    // Confirm the prepared request reaches the existing case editor.
    modules['./ui'].useResource=()=>({data:{...data,incident:{...data.incident,crop:'Corn',location:{label:'Butuan'}},
      people:[],attachments:[],photos:[],findings:[],history:[],actions:[]},refresh:()=>{refreshed=true;}});
    const updates=[];
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(owner,'tech');
      if(url.startsWith('/media/stage?scope='))return {items:[]};
      assert.equal(url,'/incidents/case/actions');
      updates.push(options.body);
    };
    const {CaseView}=screen('Case');
    await mount(CaseView,{profile:tech.profile,id:'case',online:true,refreshVersion:0});
    await press(c.extentAsk);
    await press(c.draft);
    const message=find('field','Message or reason');
    assert.equal(find('select','Action').value,'request_info');
    assert.equal(message.value,c.request+' '+c.extentAsk);
    assert.equal(message.editable,true);
    const revised=message.value+' Please include nearby rows.';
    await act(()=>message.onChangeText(revised));
    assert.equal(button(c.draft).disabled,true);
    assert.deepEqual(updates,[]);
    await press('Send case update');
    assert.equal(updates.length,1);
    assert.equal(updates[0].action,'request_info');
    assert.equal(updates[0].message,revised);
    assert.ok(refreshed);
    await unmount();
    console.log('Android coach, optional edits, local photos, queued submission, study exclusion and technician request passed.');
    return;
  }
  if(process.argv[2]==='--trends'){
    const c=trends.trendsCopy('en'),calls=[];
    const props={owner:'admin',admin:true,online:true,openCase:()=>{}};
    const text=()=>items('text').flatMap(x=>x.children).join(' ');
    modules['./api'].api=async(owner,path,options)=>{
      assert.equal(owner,'admin');assert.ok(options.signal && !options.method);
      calls.push(path);
      if(calls.length===1)throw Error('private message');
      if(path.endsWith('days=30'))return {...trends.trendsExample(30),reply:null,follow:null,repeat:null};
      return {...trends.trendsExample(90),repeat:null};
    };
    await mount(Analytics,props);assert.ok(!button(c.title));await unmount();
    record.fieldlensEvidence=true;record.fieldlensTrends=true;
    for(const patch of [{admin:false},{online:false}]){
      await mount(Analytics,{...props,...patch});assert.ok(!button(c.title));await unmount();
    }
    await mount(Analytics,props);
    assert.ok(button(evidence.evidenceCopy('en').title));
    assert.deepEqual(calls,[]);
    await press(c.title);
    assert.ok(text().includes(c.failure) && !text().includes('private message'));
    await press(c.refresh);
    assert.ok(text().includes('+20 percentage points') && text().includes('-6.5 hours') && text().includes(c.hidden));
    await press(c.example);
    assert.ok(text().includes(c.practice) && text().includes('-10 percentage points'));
    assert.equal(calls.length,2);
    await press(c.back);assert.ok(!text().includes(c.practice));
    await select('Reporting period','30');
    assert.ok(!text().includes('36 / 45'));
    await press(c.title);assert.ok(text().includes(c.limited));
    await press(c.close);assert.ok(!text().includes(c.limited));
    assert.deepEqual(calls,[90,90,90,30].map(days=>trends.trendsPath+'?days='+days));
    await unmount();console.log('Android evidence trends, roles, periods, examples, privacy and retries passed.');return;
  }
  if(process.argv[2]==='--evidence'){
    const c=evidence.evidenceCopy('en');
    const props={owner:'admin',admin:true,online:true,openCase:()=>{}};
    const text=()=>items('text').flatMap(x=>x.children).join(' ');
    const calls=[];
    modules['./api'].api=async(owner,path,options)=>{
      assert.equal(owner,'admin');
      assert.ok(options.signal && !options.method);
      calls.push(path);
      if(calls.length===1)throw Error('private message');
      if(path.endsWith('days=30'))return {days:30,state:'limited'};
      return {...evidence.evidenceExample(90),medianHours:8};
    };
    await mount(Analytics,props);
    assert.ok(!button(c.title));
    await unmount();
    record.fieldlensEvidence=true;
    for(const patch of [{admin:false},{online:false}]){
      await mount(Analytics,{...props,...patch});
      assert.ok(!button(c.title));
      await unmount();
    }
    await mount(Analytics,props);
    assert.deepEqual(calls,[]);
    await press(c.title);
    assert.ok(text().includes(c.failure) && !text().includes('private message'));
    await press(c.refresh);
    assert.ok(text().includes('8 hours') && text().includes('12 / 24') && text().includes(c.privacy));
    await press(c.example);
    assert.ok(text().includes(c.practice) && text().includes('12.5 hours'));
    assert.equal(calls.length,2);
    await press(c.back);
    assert.ok(!text().includes(c.practice) && text().includes('8 hours'));
    await select('Reporting period','30');
    assert.ok(!text().includes('8 hours'));
    await press(c.title);
    assert.ok(text().includes(c.limited) && !text().includes('12 / 24'));
    assert.deepEqual(calls,[90,90,90,30].map(days=>evidence.evidencePath+'?days='+days));
    await press(c.close);
    assert.ok(!text().includes(c.limited));
    await unmount();
    console.log('Android admin evidence, retries, period changes, privacy, practice, offline and role guards passed.');
    return;
  }
  if(process.argv[2]==='--research'){
    const c=dashboardCopy.researchCopy('en');
    const props={owner:'admin',admin:true,online:true,openCase:()=>{}};
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    const mock=research.researchExample(true), path=research.researchPath;
    const p=require('../../public/assets/fieldlens-pilot-copy.js').pilotCopy('en');
    const snapshot={...mock,sample:false,asOf:'2026-12-18T09:00:00Z'};
    delete snapshot.history;
    const calls=[],written=[],plans=[];
    snapshot.pilot={state:'ok',data:{revision:0}};
    let failed=true;
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(owner,'admin');
      calls.push(url);
      if(failed){failed=false;throw Error('retry');}
      if(url===path)return snapshot;
      if(url===path+'/pilot'){
        assert.equal(options.method,'PUT');
        plans.push(options.body);
        if(plans.length===1)throw Error('network');
        if(plans.length>2)throw Object.assign(Error('conflict'),{status:409});
        snapshot.pilot.data={...options.body,revision:1,updated:'2026-12-18T09:10:00Z'};
        return snapshot.pilot.data;
      }
      if(url===path+'/export')return {csv:'metric,value'};
      assert.equal(url,replay.replayPath);
      assert.deepEqual(options.body,replay.replayRequest('1630400000',mock.replay.data.through));
      return replay.practiceReplay(mock.replay.data.through);
    };
    modules['expo-file-system'].Directory.pickDirectoryAsync=async()=>({
      createFile(name,type){
        assert.match(name,/^cropwatch-research-.*\.csv$/);
        assert.equal(type,'text/csv');
        return {write:csv=>written.push(csv)};
      },
    });
    record.fieldlensResearch=true;
    await mount(Analytics,props);
    await press(c.title);
    assert.ok(texts().includes(c.loadError));
    await press(c.retry);
    assert.ok(texts().includes('10 / 40 (25.0%)'));
    await press(p.open);
    assert.ok(texts().includes(p.noPlan));
    await press(p.create);
    await press(p.previewPlan);
    assert.ok(texts().includes(p.invalid));
    const fill=(label,value)=>act(()=>find('field',label).onChangeText(value));
    await fill(p.target,'48');await fill(p.retention,'75');await fill(p.baseline,'20');
    await press(p.previewPlan);
    assert.ok(texts().includes('32 / 48') && texts().includes('64') && texts().includes('16%'));
    assert.equal(plans.length,0);
    await press(p.savePlan);assert.ok(texts().includes(p.retryPlan));
    await press(p.savePlan);assert.ok(texts().includes(p.saved));
    assert.deepEqual(plans[0],{target:48,baseline:20,retention:75,revision:0});
    assert.deepEqual(plans[0],plans[1]);
    await press(p.editPlan);await fill(p.target,'50');await press(p.previewPlan);
    await press(p.savePlan);assert.ok(texts().includes(p.conflict) && !button(p.savePlan));
    assert.equal(plans.length,3);
    assert.equal(calls.filter(x=>x===path).length,2);
    calls.length=0;
    await press(c.demo);
    await press(p.open);
    assert.ok(texts().includes('32 / 40') && texts().includes(p.couldChange));
    await press(p.editPlan);await fill(p.target,'20');await press(p.previewPlan);
    assert.ok(!button(p.savePlan) && texts().includes('32 / 20'));
    await press(p.back);
    assert.ok(texts().includes(c.example) && !button(c.export));
    await press('14 · '+c.framing);
    assert.ok(texts().includes('16 / 20 (80.0%)'));
    await press('15 · '+c.replay);
    assert.ok(texts().includes(c.supported) && !button(c.r.run));
    assert.equal(calls.length,0);
    await press(c.live);
    await press(c.r.area);
    await select(c.r.area,'1630400000');
    await press(c.r.confirm);
    await press(c.cancel);
    assert.equal(calls.length,1);
    await press(c.r.confirm);
    await press(c.r.run);
    assert.ok(texts().includes(c.supported));
    await press('16 · '+c.matches);
    assert.ok(texts().includes('16 / 24 (66.7%)'));
    await press('17 · '+c.labels);
    assert.ok(texts().includes('26 / 32 (81.3%)'));
    await press(c.export);
    await press(c.saveCsv);
    assert.deepEqual(written,['metric,value']);
    assert.ok(texts().includes(c.exported));
    await press(c.title);await unmount();
    for(const options of [{admin:false},{online:false}]){
      await mount(Analytics,{...props,...options});
      assert.ok(!button(c.title));await unmount();
    }
    delete record.fieldlensResearch;
    await mount(Analytics,props);assert.ok(!button(c.title));await unmount();
    console.log('Android research dashboard, studies, privacy, replay confirmation, practice and CSV passed.');
    return;
  }
  if(process.argv[2]==='--questions'){
    const c=qCopy.questionCopy('en'),base=questions.reviewRoot;
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    const people=[{id:'one',full_name:'Reviewer A'},{id:'two',full_name:'Reviewer B'}];
    const note='Small spots on lower rice leaves.';
    const spot=questions.questionOptions('en',c).find(x=>x.value==='spots').label;
    const open=async owner=>{
      await mount(modules['./QuestionReview'].QuestionReview,{owner,admin:owner==='administrator'});
      await press(c.title);
    };
    let tries=0,exists=false,voted=false,resolution=null;
    modules['./api'].api=async(owner,path,{method,body})=>{
      tries++;
      if(tries===1)throw Error('Temporary failure');
      if(path==='/technicians')return {technicians:people};
      const admin=owner==='administrator';
      if(method==='PUT'){
        if(path===base){
          assert.ok(admin);
          assert.deepEqual(body,{action:'approve',approved:true,order:3,subject:7,lang:'en',note,one:'one',two:'two'});
          exists=true;
        }else{
          assert.equal(path,base+'/sample');
          if(!admin){assert.deepEqual(body,{action:'label',choice:'spots'});voted=true;}
          else if(!resolution){assert.deepEqual(body,{action:'resolve',choice:'none'});resolution='none';}
          else{assert.deepEqual(body,{action:'erase',received:2,resolution});exists=false;}
        }
        return {};
      }
      const row={id:'sample',lang:'en'};
      if(path===base+'/sample')return admin?{...row,note,order:3,subject:7,one:'Reviewer A',two:'Reviewer B',
        first:'none',second:'spots',received:2,resolution}:{...row,note};
      assert.equal(path,base);
      if(!admin)return {items:exists&&!voted?[row]:[]};
      return {items:exists?[{...row,order:3,state:resolution?'resolved':voted?'disputed':'waiting'}]:[],
        summary:{total:30,subjects:30,pending:voted?0:1,paired:voted?30:29,agreements:29,unresolved:voted&&!resolution?1:0,
          evaluation:resolution&&exists?{train:24,test:6,fixed:1,current:3,candidate:4}:null}};
    };
    await open('administrator');
    assert.ok(texts().includes(c.failure));
    await press(c.retry);
    await press(c.new);
    await press(c.preview);
    assert.ok(texts().includes(c.invalid));
    for(const [label,value] of [[c.order,'3'],[c.subject,'7'],[c.note,note]])
      await act(()=>find('field',label).onChangeText(value));
    await select(c.one,'one');await select(c.two,'two');
    await press(c.preview);await press(c.edit);await press(c.preview);await press(c.approve);
    assert.ok(exists && texts().includes(c.approved));
    await unmount();
    await open('technician');
    const before=tries;
    await press(c.practice);await press(c.none);await press(c.finishPractice);
    assert.equal(tries,before);
    await press(c.open);
    assert.ok(texts().includes(note) && !texts().includes('Reviewer A') && button(c.submit).disabled);
    await press(spot);await press(c.submit);
    assert.ok(voted && texts().includes(c.empty));
    await unmount();
    await open('administrator');
    assert.ok(!texts().includes(c.current));
    await press(c.open);
    assert.ok(texts().includes(spot) && texts().includes(c.none) && button(c.resolve).disabled);
    await press(c.none);await press(c.resolve);
    assert.ok(texts().includes('4 / 6 (66.7%)'));
    await press(c.open);
    assert.ok(!button(c.resolve) && texts().includes(c.final));
    await press(c.erase);await press(c.cancel);await press(c.erase);await press(c.confirmErase);
    assert.ok(!exists && texts().includes(c.deleted));
    await unmount();
    console.log('Android independent review, practice, approval, retry, decisions and results passed.');
    return;
  }
  if(process.argv[2]==='--matches'){
    const c=matches.studyText('en'),calls=[],base='/incidents/sample';
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    const panel=modules['./MatchStudy'].MatchStudy;
    const open=async role=>{
      await mount(panel,{role,owner:role,base});
      await press(c.title);
    };
    let allowed=false,rated=false;
    modules['./api'].api=async(owner,path,{method,body})=>{
      calls.push({owner,path,method,body});
      if(owner==='farmer'){
        assert.equal(path,base+'/match-study');
        if(method==='PUT'){
          assert.equal(body.comparisonRevision,3);
          allowed=body.allowed;
        }
        return {enabled:true,allowed,revision:allowed?1:0,comparisonRevision:3};
      }
      if(owner==='technician'){
        if(method==='PUT'){
          assert.equal(path,base+'/match-study/ratings');
          assert.deepEqual(body,{key:'opaque',votes:['yes','unsure']});
          rated=true;
          throw Error('reply lost');
        }
        return rated?{state:'rated'}:{state:'ready',key:'opaque',cards:matches.practice('technician').cards};
      }
      assert.equal(path,'/analytics/fieldlens/match-study');
      return {...matches.practice('administrator'),sample:false};
    };
    await open('farmer');
    await press(c.join);
    assert.ok(texts().includes(c.on));
    await press(c.leave);
    assert.ok(texts().includes(c.off));
    await unmount();
    await open('technician');
    const before=calls.length;
    await press(c.example);
    assert.equal(button(c.practice).disabled,true);
    await press(c.yes);
    await act(()=>items('button').filter(b=>b.props.label===c.no)[1].props.onPress());
    await press(c.practice);
    assert.ok(texts().includes(c.practiced));
    assert.equal(calls.length,before);
    await press(c.start);
    assert.ok(!texts().includes(c.ai) && !texts().includes('opaque'));
    await press(c.yes);
    assert.equal(button(c.submit).disabled,true);
    await act(()=>items('button').filter(b=>b.props.label===c.unsure)[1].props.onPress());
    await press(c.submit);
    assert.ok(texts().includes(c.error));
    await press(c.refresh);
    assert.ok(texts().includes(c.rated));
    await unmount();
    const props={owner:'admin',admin:true,online:true,openCase:()=>{}};
    record.fieldlensMatchStudy=true;
    await mount(Analytics,props);
    await press(c.title);await press(c.totals);
    assert.ok(texts().includes('8 / 12 (66.7%)') && texts().includes('7 / 12 (58.3%)'));
    await unmount();
    for(const override of [{admin:false},{online:false},{}]){
      if(!Object.keys(override).length)delete record.fieldlensMatchStudy;
      await mount(Analytics,{...props,...override});
      assert.equal(button(c.title),undefined);
      await unmount();
    }
    console.log('Android match opt-in, withdrawal, masked suggestions, practice, retry and private analytics passed.');
    return;
  }
  if(process.argv[2]==='--replay'){
    const c=replayText.replayCopy('en'),period=replay.replayWindow(),area='1630400000';
    record.fieldlensReplay=period;
    const props={owner:'admin',admin:true,online:true,openCase:()=>{}};
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    const calls=[];
    modules['./api'].api=async(owner,path,{method,body})=>{
      calls.push({owner,path,method,body});
      if(calls.length===1)throw Error('connection lost');
      if(calls.length===2)return replay.practiceReplay(period.through);
      if(calls.length===3)return replay.evaluateReplay([],period.through);
      throw Object.assign(Error('period changed'),{status:409});
    };
    await mount(Analytics,props);
    await press(c.title);
    assert.equal(button(c.confirm).disabled,true);
    await press(c.practice);
    assert.ok(texts().includes(c.example));
    assert.ok(texts().includes('1 / 2 (50.0%)'));
    assert.ok(texts().includes('2 / 2 (100.0%)'));
    await select(c.inspect,'3');
    assert.ok(texts().includes(c.gap));
    await press(c.focus);
    await select(c.from,period.through);
    assert.ok(texts().includes('1 / 1 (100.0%)'));
    await select(c.through,period.from);
    assert.ok(texts().includes(c.filtered));
    await press(c.reset);
    assert.ok(texts().includes('1 / 2 (50.0%)'));
    await press(c.close);
    await select(c.area,area);
    await press(c.confirm);
    assert.ok(texts().includes(c.permission));
    await press(c.cancel);
    assert.equal(calls.length,0);
    await press(c.confirm);
    await press(c.run);
    assert.ok(texts().includes(c.error));
    await press(c.retry);
    assert.equal(calls.length,1);
    await press(c.run);
    assert.deepEqual(calls[1],{owner:'admin',path:replay.replayPath,method:'POST',body:replay.replayRequest(area,period.through)});
    assert.ok(!texts().includes(c.example));
    await select(c.inspect,'1');
    assert.ok(texts().includes(c.different));
    await press(c.close);
    await press(c.confirm);
    await press(c.run);
    assert.ok(texts().includes(c.empty));
    await press(c.close);
    await press(c.confirm);
    await press(c.run);
    assert.ok(texts().includes(c.stale));
    await press(c.retry);
    assert.ok(refreshed);
    await unmount();
    for(const role of [{admin:false},{online:false}]){
      await mount(Analytics,{...props,...role});
      assert.ok(!button(c.title));
      await unmount();
    }
    delete record.fieldlensReplay;
    await mount(Analytics,props);
    assert.ok(!button(c.title));
    await unmount();
    console.log('Private Android replay, practice, authorization, field results, retry, empty and hidden states passed.');
    return;
  }
  if(process.argv[2]==='--framing'){
    const shared=modules['../../public/assets/fieldlens-framing.js']=require('../../public/assets/fieldlens-framing.js');
    modules['./GuidedCamera']={GuidedCamera:'camera'};
    modules['./fieldlens-camera']={marker:'<svg/>'};
    modules['react-native-svg']={SvgXml:'svg'};
    let permission=false;
    modules['expo-image-picker']={requestCameraPermissionsAsync:async()=>({granted:permission})};
    const {FramingCase,FramingCenter}=screen('FieldFraming');
    const c=shared.framingCopy('en'), trial='first',expires=new Date(Date.now()+3600000).toISOString();
    const memory={};
    let entry={state:'ready'},attempts=0,decision,opened;
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    modules['./api'].api=async(owner,path,{body,method})=>{
      if(path===shared.framingRoot){
        if(owner==='tech') return {items:[{id:'report',ref:'CW-Test',expires}]};
        return {farmers:6,pairs:8,ordinary:{aligned:3,yes:3,unsure:1,ms:3200},guided:{aligned:6,yes:5,unsure:2,ms:4700},
          both:2,neither:2,deltaMs:900};
      }
      assert.equal(path,'/incidents/report/framing');
      if(owner==='tech'){
        if(method==='GET') return {state:'review',trial,expires,images:['ref','a','b']};
        decision=body;
        return {state:'done'};
      }
      if(body?.action==='start') {
        assert.deepEqual(body,shared.enrollment);
        entry={state:'capture',guidedFirst:false,trial};
      }
      if(method==='POST'){
        assert.deepEqual(Object.fromEntries(body.entries()),{trial,referencePhoto:'ref',ordinaryPhoto:'ordinary',
          guidedPhoto:'guided',ordinary:'1234',guided:'2345'});
        if(++attempts===1) throw Error('offline');
        entry={state:'waiting',trial,expires,aligned:false};
      }
      if(body?.action==='withdraw')entry={state:'ready'};
      return entry;
    };
    const start=async(Component,props)=>act(async()=>{instance=Test.create(React.createElement(Component,props));});
    await start(FramingCase,{memory,owner:'farm',id:'report'});
    assert.ok(!button(c.join));
    await press(c.about);
    await press(c.marker);
    assert.equal(items('svg').length,1);
    await press(c.join);
    await press(c.take);
    assert.ok(texts().includes(c.camera));
    permission=true;
    for(const [key,ms] of [['ref',500],['ordinary',1234],['guided',2345]]){
      await press(c.take);
      const camera=items('camera')[0].props;
      assert.equal(camera.framing.guided,key==='guided');
      await act(()=>camera.save(key,ms));
    }
    assert.equal(items('photo').length,3);
    await press(c.submit);
    assert.equal(items('photo').length,3);
    assert.ok(texts().includes(c.error));
    await unmount();
    await start(FramingCase,{memory,owner:'farm',id:'report'});
    assert.equal(items('photo').length,3);
    await press(c.submit);
    assert.equal(items('photo').length,0);
    assert.ok(texts().includes(c.miss));
    assert.equal(memory.current,undefined);
    await unmount();
    await start(FramingCenter,{owner:'tech',open:id=>{opened=id;}});
    await press(c.title);
    await press('CW-Test · '+c.expires+' '+expires);
    assert.equal(opened,'report');
    await unmount();
    await start(FramingCase,{memory,owner:'tech',id:'report'});
    assert.equal(items('photo').length,4);
    assert.ok(items('photo').every(el=>el.props.cachePolicy==='none'));
    assert.doesNotMatch(texts(),/ordinary|guided/i);
    await press(c.large);
    assert.ok(button(c.side));
    await select(c.pair+' A','yes');
    assert.equal(button(c.save).disabled,true);
    await select(c.pair+' B','no');
    await press(c.save);
    assert.deepEqual(decision,{action:'rate',trial,a:'yes',b:'no'});
    assert.equal(items('photo').length,0);
    await unmount();
    await start(FramingCenter,{owner:'admin',open:()=>{}});
    await press(c.title);
    assert.match(texts(),/5 \/ 8 \(62.5%\)/);
    assert.match(texts(),/0.9 s/);
    await unmount();
    await start(FramingCase,{memory,owner:'farm',id:'report'});
    await press(c.withdraw);
    await press(c.cancel);
    assert.equal(entry.state,'waiting');
    await press(c.withdraw);
    await press(c.erase);
    assert.equal(entry.state,'ready');
    await unmount();
    console.log('Android repeat photos, permission denial, retry, review, results and erasure passed.');
    return;
  }
  if(process.argv[2]==='--study'){
    const {StudyReport,StudyCenter,StudyReview}=modules['./FieldStudy'];
    const mount=async(Component,props)=>act(async()=>{instance=Test.create(React.createElement(Component,props));});
    const {studyCopy}=modules['../../public/assets/fieldlens-study.js'];
    const c=studyCopy('en');
    const rows=[], trial='one';
    let description='',saved,withdrawn=false;
    modules['./api'].api=async(owner,path,{body,method})=>{
      rows.push({owner,path,body});
      if(path==='/fieldlens/study/drafts/draft'){
        if(method==='GET') return {};
        if(body.action==='join') return {trial};
        assert.deepEqual(body,{action:'show',lang:'en',trial,topic:'spots',detail:'short'});
        return {trial,question:'other'};
      }
      if(path==='/fieldlens/study'){
        if(owner==='administrator') return {groups:[],evaluation:null};
        if(body?.action==='withdraw')withdrawn=true;
        return {count:withdrawn?0:1};
      }
      assert.equal(owner,'tech');
      assert.equal(path,'/incidents/report/study');
      if(!body) return {trial,assignment:'a'};
      saved=body;
      return {done:true};
    };
    const props={owner:'farmer',id:'draft',crop:'Rice',description,change:text=>{description=text;}};
    await mount(StudyReport,props);
    assert.ok(!button(c.join));
    await press(c.about);
    await press(c.join);
    assert.equal(button(c.show).disabled,true);
    await act(async()=>{instance.update(React.createElement(StudyReport,{...props,description:'Small brown spots on rice leaves'}));});
    await press(c.show);
    const answer=find('field','Which part of the plant looks different?');
    assert.ok(answer);
    await act(()=>answer.onChangeText('Top leaves.'));
    await press('Add to observation');
    assert.match(description,/Top leaves/);
    assert.doesNotMatch(JSON.stringify(rows),/Top leaves|brown spots/);
    await unmount();
    await mount(StudyReview,{owner:'tech',id:'report'});
    assert.equal(button(c.save).disabled,true);
    await select(c.result,'missing');
    await select(c.best,'spots');
    await press(c.save);
    assert.deepEqual(saved,{action:'review',trial,assignment:'a',best:'spots',outcome:'missing'});
    assert.ok(!button(c.save));
    await unmount();
    await mount(StudyCenter,{owner:'administrator',farmer:false});
    await press(c.title);
    assert.ok(JSON.stringify(instance.toJSON()).includes(c.pending));
    await unmount();
    await mount(StudyCenter,{owner:'farmer',farmer:true});
    await press(c.title);
    await press(c.erase);
    assert.equal(withdrawn,false);
    await press(c.confirm);
    assert.ok(withdrawn && !button(c.erase));
    await unmount();
    console.log('Android pilot consent, fixed question, private answer, review, reporting floor and withdrawal passed.');
    return;
  }
  if (process.argv[2]==='--recovery-local') {
    // Share the disposable recovery-fixture database with the browser pilot.
    const [port,id,step]=process.argv.slice(3);
    assert.match(port,/^\d{1,5}$/);
    assert.match(id,/^[a-f0-9-]{36}$/);
    assert.ok(['worse','better','finished'].includes(step));
    modules['../../public/assets/fieldlens-investigations.js']=require('../../public/assets/fieldlens-investigations.js');
    modules['../../public/assets/fieldlens-recovery.js']=require('../../public/assets/fieldlens-recovery.js');
    const {RecoveryPlan}=screen('field-recovery');
    const path='/incidents/'+id+'/recovery';
    const api=async(owner,url,{method='GET',body}={})=>{
      assert.equal(owner,'farmer');
      assert.equal(url,path);
      const response=await fetch('http://127.0.0.1:'+port+'/api/mobile'+url,{
        method,headers:{'X-QA-Role':owner,'Content-Type':'application/json'},body:JSON.stringify(body),
        signal:AbortSignal.timeout(10000),redirect:'error',
      });
      assert.equal(response.status,200);
      const data=await response.json();
      assert.ok(!data.baseline && !JSON.stringify(data).includes('PRIVATE CHECK'));
      return data;
    };
    let pending;
    modules['./api'].api=(...args)=>(pending=api(...args));
    const plan=await api('farmer',path);
    modules['./ui'].useResource=()=>({data:plan});
    await mount(RecoveryPlan,{profile:{id:'farmer',role:'farmer'},data:{incident:{id,crop:'Rice'},actions:[]}});
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    assert.ok(!button('Withdraw plan') && !button('Before sharing a task · Staff only'));
    if(step==='finished'){
      assert.equal(plan.state,'finished');
      assert.match(texts(),/Reviewed with the farmer during the visit/);
      assert.ok(!button('Send field update'));
      await press('Recovery summary');
      assert.match(texts(),/The technician completed this plan/);
      assert.match(texts(),/-5 \/ 25/);
      assert.match(texts(),/8 \/ 25/);
      assert.doesNotMatch(texts(),/PRIVATE CHECK/);
      await press('Earlier shared entries (4)');
      assert.match(texts(),/More leaves have spots/);
    } else {
      const first=step==='worse',affected=first?'8':'3';
      assert.match(texts(),first?/Count the same plants/:/Count those same plants again/);
      const change=(label,value)=>act(()=>find('field',label).onChangeText(value));
      await press('Send field update');
      await select('What changed since the last check?',step);
      await change('What did you notice?',first?'More leaves have spots.':'Fewer plants have new spots.');
      await change('Plants inspected','25');
      await change('Plants affected',affected);
      await press('Review and share');
      await act(async()=>{
        button('Send field update').onPress();
        assert.ok(pending);
        await pending;
      });
      assert.ok(texts().includes(affected+' / 25'));
      if(!first) assert.match(texts(),/Previous farmer sample/);
      await press('Recovery summary');
      assert.match(texts(),first?/should review this update promptly/:/-5 \/ 25/);
      const current=await api('farmer',path);
      assert.equal(current.revision,plan.revision+1);
      assert.equal(current.items[0].change,step);
    }
    await unmount();
    console.log('Android farmer screen and mobile API passed:',step);
    return;
  }
  {
    const guide=modules['../assets/content.json'].resources.find(row=>row.slug==='corn-fall-armyworm');
    await mount(ContentPage,{type:'resources',online:false});
    await act(()=>find('field','Search crop resources').onChangeText('Naay buslot ang dahon sa mais'));
    await press(guide.title);
    assert.equal(items('title')[0].props.title,guide.title);
    await press('Back to Knowledge Center');
    assert.ok(button(guide.title));
    await unmount();
    await mount(ContentPage,{type:'resources',initialGuide:guide.slug,online:false});
    assert.equal(items('title')[0].props.title,guide.title);
    await unmount();
  }
  {
    const oldApi=modules['./api'].api;
    const row={id:'fixture',title:'Inspect rice spots',crop:'Rice',topic:'Crop Health',language:'en',
      scope:'Caraga',publisher:'Office',summary:'Examine leaves with spots and record the date.',published:'2025-01-01',
      expires:'2027-01-01',url:'',rights:'office',proof:'Test record',revision:1,state:'pending',history:[]};
    const requests=[];
    modules['./api'].publicRequest=async()=>({items:row.state==='approved'?[row]:[]});
    modules['./api'].api=async(owner,url,options)=>{
      assert.equal(url,'/fieldlens/knowledge/desk');
      if (options?.method==='POST') {
        const {body}=options;
        assert.equal(owner,'admin');
        requests.push(body);
        if (body.op==='approve') {assert.equal(body.checked,true);row.state='approved';}
        else if (body.op==='draft') row.advisory=body.advisory;
        row.revision++;
        return {id:row.id};
      }
      return {today:'2026-12-01',items:[{...row}],counts:[{lang:'en',crop:'Rice',subject:'spot',questions:6,gaps:1}]};
    };
    await mount(ContentPage,{type:'resources',online:true,profile:{id:'admin',role:'administrator',fieldlensKnowledge:true}});
    assert.ok(items('voice-query').some(item=>item.props.limit===100));
    await press('Knowledge source review');
    await press('Propose a source');
    for (const field of items('select').filter(x=>x.props.label==='Crop')) {
      assert.ok(field.props.options.every(option=>option.value!=='All crops'));
    }
    await press('Cancel');
    await press('Frequent questions and knowledge gaps');
    assert.ok(items('text').some(item=>String(item.props.children).includes('Gaps')));
    await press('Pending review · '+row.title);
    await act(()=>find('field','Review reason').onChangeText('Verified original source'));
    assert.ok(button('Approve source').disabled);
    await press('I checked the source, permission, dates, language and local applicability.');
    assert.equal(button('Approve source').disabled,false);
    await press('Approve source');
    await press('Approved · '+row.title);
    await act(()=>find('field','Staff draft').onChangeText('Record the first day you see spots.'));
    await press('Save staff draft');
    assert.deepEqual(requests.map(x=>x.op),['approve','draft']);
    assert.equal(row.advisory,'Record the first day you see spots.');
    await unmount();
    await mount(ContentPage,{type:'resources',initialGuide:row.id,online:true,profile:{role:'farmer',fieldlensKnowledge:true}});
    assert.equal(button('Knowledge source review'),undefined);
    assert.ok(items('text').some(item=>item.props.children===row.summary));
    await unmount();
    modules['./api'].api=oldApi;
    delete modules['./api'].publicRequest;
  }
  const props={owner:'admin',online:true,admin:true,openCase:id=>{chosen=id;}};
  await mount(Analytics,props);
  assert.equal(items('badge')[0].props.warm,true);
  assert.equal(contexts.length,0);
  await press('FieldLens · Area conditions');
  assert.ok(items('message').some(e=>e.props.text.includes('continue without')));
  await press('Refresh conditions');
  assert.deepEqual(contexts.at(-1),{owner:'admin',url:'/fieldlens/context/1630400000'});
  assert.equal(items('image').length,2);
  assert.ok(items('text').some(e=>String(e.props.children).includes('did not beat')));
  await press('Check PAGASA');
  assert.equal(target,'https://www.pagasa.dost.gov.ph/agri-weather#farm-weather-forecast');
  await select('Review group','1');
  assert.equal(items('badge')[0].props.warm,false);
  assert.equal(items('image').length,0);
  await press('FieldLens · Area conditions');
  assert.equal(contexts.at(-1).url,'/fieldlens/context/1600301000');
  await select('City or municipality','1630400000');
  assert.equal(contexts.at(-1).url,'/fieldlens/context/1630400000');
  await select('Review group','0');
  assert.ok(button('Save follow-up').disabled);
  assert.equal(button('Request local advisory'),undefined);
  await select('Office follow-up','visit');
  assert.ok(!button('Save follow-up').disabled);
  await press('Save follow-up');
  assert.ok(items('message').some(e=>e.props.text==='retry'));
  await press('Save follow-up');
  assert.deepEqual(sentPlan,{owner:'admin',url:'/analytics/fieldlens/'+group.key,options:{method:'PUT',body:{choice:'visit',revision:0}}});
  assert.ok(button('Save follow-up').disabled);
  await press('Request local advisory');
  await press('Cancel');
  assert.equal(localRequests.length,0);
  await press('Request local advisory');
  await press('Confirm request');
  assert.deepEqual(localRequests,[{owner:'admin',url:'/analytics/fieldlens/'+group.key+'/advisory',
    options:{method:'POST',body:{revision:1,confirmed:true}}}]);
  await press('CW-QA · Under Investigation');
  assert.equal(chosen,'test-case');
  await select('Office follow-up','monitor');
  await press('Save follow-up');
  assert.ok(button('Save follow-up').disabled);
  await press('Refresh analytics');
  assert.equal(refreshed,true);
  await unmount();
  for (const role of [{admin:false},{online:false}]) {
    await mount(Analytics,{...props,...role});
    assert.equal(button('Save follow-up'),undefined);
    await unmount();
  }
  const panel={owner:'tech',entries:[brief],names:new Map([[group.areaCode,'Butuan']]),categories:['Crop health'],
    open:id=>{chosen=id;},refresh:()=>{}};
  await mount(FieldAdvisories,{...panel,author:false});
  assert.equal(button('Save local draft'),undefined);
  await unmount();
  await mount(FieldAdvisories,{...panel,author:true});
  await press('FieldLens · Area conditions');
  assert.deepEqual(contexts.at(-1),{owner:'tech',url:'/fieldlens/context/1630400000'});
  await select('Message language','ceb');
  await press('Save local draft');
  assert.ok(items('message').some(e=>e.props.text==='retry draft'));
  await press('Save local draft');
  assert.equal(chosen,'fixed-draft');
  assert.deepEqual(localDrafts[0],localDrafts[1]);
  assert.match(localDrafts[0].options.body.message,/mantsa/);
  assert.equal(localDrafts[0].options.body.brief,brief.id);
  await unmount();
  // Open the actual board as the author, the independent reviewer and a farmer.
  const resource=modules['./ui'].useResource;
  modules['./FieldAdvisories']={FieldAdvisories};
  modules['./Icons']={Icon:'icon'};
  modules['expo-document-picker']={};
  let approved=false;
  modules['react-native'].Alert={alert:(title,message,buttons)=>buttons[1].onPress()};
  const {BulletinBoard}=screen('Bulletins');
  const originalApi=modules['./api'].api;
  {
    const reviewed={id:'office',title:'Rice leaf notes',message:'Document changes. Reference · Local office',
      crop:'Rice',reference:'https://caraga.da.gov.ph/',expires:'2027-01-01'};
    modules['./ui'].useResource=(_load,deps)=>({data:deps.length===2?undefined:
      {items:[],permissions:[{scope:'region'}],knowledge:[reviewed],categories:['Crop Health']},refresh:()=>{}});
    await mount(BulletinBoard,{owner:'tech',role:'technician',changeId:()=>{},openCase:()=>{}});
    await press('Create advisory');
    await select('Reviewed staff draft',reviewed.id);
    assert.equal(find('field','Announcement').value,reviewed.message);
    assert.equal(find('field','Official reference').value,reviewed.reference);
    assert.equal(find('select','Crop').value,'Rice');
    await unmount();
    modules['./ui'].useResource=resource;
  }
  {
    // Exercise the actual dictation hook with a synthetic Android speech service.
    let phrase='batik sa palay',result='',locale='',permission='granted';
    modules['./FieldDevice']={fieldDevice:{speechAvailable:()=>true,dictate:async lang=>{locale=lang;return phrase;}}};
    modules['react-native'].Platform={OS:'android'};
    modules['react-native'].PermissionsAndroid={request:async()=>permission,PERMISSIONS:{},RESULTS:{GRANTED:'granted'}};
    const {VoiceQuery}=screen('VoiceNote');
    await mount(modules['./copy'].CopyLanguage.Provider,{value:'fil',children:
      React.createElement(VoiceQuery,{value:'May',change:text=>{result=text;},limit:100})});
    const dictate=()=>act(async()=>{items('pressable')[0].props.onPress();});
    await dictate();
    assert.equal(locale,'fil-PH');assert.equal(result,'May batik sa palay');
    phrase='x'.repeat(101);result='';
    await dictate();
    assert.equal(result,'');
    assert.equal(items('message')[0].props.text,'Shorten the question and try again.');
    permission='denied';
    await dictate();
    assert.equal(result,'');
    assert.match(items('message')[0].props.text,/microphone access/);
    await unmount();
  }
  let submittedCheck,seed,openedCase,retries=0;
  const check={closed:false,revision:0,observation:null,report:null,reports:[{id:'case-1',reference_number:'CW-6',observed_on:'2026-12-16'}]};
  modules['./api'].api=async(owner,url,options)=>{
    if(url==='/field-tools/advisories/fixed-draft/follow-up'){
      assert.equal(owner,'farmer');
      assert.equal(options.method,'PUT');
      if (++retries===1) throw Error('Temporary error');
      if (retries===3) throw Object.assign(Error('Conflict'),{status:409});
      submittedCheck=options.body;
      return {followup:{...check,...submittedCheck,revision:1,updatedAt:'fixture'}};
    }
    if(url==='/field-tools/advisories/fixed-draft/approve'){
      assert.equal(owner,'independent');
      assert.deepEqual(options.body,{revision:2,confirmed:true});
      approved=true;
      return;
    }
    return originalApi(owner,url,options);
  };
  for(const [owner,role,state] of [['author','technician','draft'],['independent','technician','review'],['farmer','farmer','published']]){
    const item={...localDrafts[0].options.body,id:'fixed-draft',area_code:brief.area,state,revision:2,
      editable:state==='draft',reviewable:state==='review',authority:'Fixture staff'};
    modules['./ui'].useResource=(_load,deps)=>({data:deps.length===2?{item,followup:role==='farmer'?check:undefined}:
      {items:[item],categories:['Crop health'],fieldlens:role==='farmer'?undefined:[{...brief,state,advisoryId:item.id}]},refresh:()=>{}});
    await mount(BulletinBoard,{owner,role,id:item.id,changeId:()=>{},startReport:fields=>{seed=fields;},openCase:id=>{openedCase=id;}});
    assert.equal(!!button('Submit for review'),owner==='author');
    assert.equal(!!button('Approve publication'),owner==='independent');
    assert.equal(!!button('Bookmark'),owner==='farmer');
    assert.equal(items('card').some(c=>c.props.title==='FieldLens · Local advisories'),role!=='farmer');
    if(owner==='independent') await press('Approve publication');
    if(owner==='farmer') {
      assert.ok(approved);
      assert.ok(button('Save field check').disabled);
      await press('I did not see the sign');
      assert.equal(button('Open report form'),undefined);
      await press('I saw the sign');
      await press('Open report form');
      assert.deepEqual(seed,{crop:'Rice',province_code:brief.area,municipality_code:brief.area});
      await select('Link a report (optional)','case-1');
      await press('Save field check');
      assert.ok(items('message').some(e=>e.props.text==='Temporary error'));
      await press('Save field check');
      assert.deepEqual(submittedCheck,{observation:'seen',report:'case-1',revision:0});
      assert.ok(button('Save field check').disabled);
      await press('View linked report');
      assert.equal(openedCase,'case-1');
      await press('I am unsure');
      await press('Save field check');
      assert.ok(button('Save field check').disabled);
      assert.ok(items('message').some(e=>e.props.text==='Conflict'));
      await press('FieldLens · Area conditions');
      assert.deepEqual(contexts.at(-1),{owner,url:'/fieldlens/context/1630400000'});
    }
    await unmount();
  }
  for(const admin of [false,true]){
    const row={title:'Check your crop',area:brief.area,crop:'Rice',publishedAt:'fixture',closed:true,
      cases:[{id:'case-6',reference:'CW-6',status:'Resolved',reviewed:true}],
      responses:10,breakdown:{seen:5,clear:5,unsure:0}};
    modules['./ui'].useResource=(_load,deps)=>({data:deps.length===2?undefined:{items:[],categories:[],permissions:[],followups:[row]},refresh:()=>{}});
    await mount(BulletinBoard,{owner:'staff',role:admin?'administrator':'technician',changeId:()=>{},openCase:id=>{openedCase=id;}});
    await press(admin?'FieldLens · Advisory outcomes':'FieldLens · Assigned follow-ups');
    assert.equal(items('text').some(x=>String(x.props.children).includes('Farmers who responded')),admin);
    await press('CW-6 · Resolved · Photo reviewed');
    assert.equal(openedCase,'case-6');
    await unmount();
  }
  const {FieldVisit,VisitSchedule}=screen('FieldVisits');
  let visit={active:true,today:'2026-12-16',revision:0,state:null,day:null,preferred:null};
  let attempt=0;
  modules['./ui'].useResource=()=>({data:{visit},refresh:()=>{}});
  modules['./api'].api=async(owner,url,{body,method})=>{
    assert.equal(url,'/incidents/report/visit');
    assert.equal(method,'PUT');
    assert.equal(body.revision,visit.revision);
    const {action,day}=body;
    assert.equal(owner,['confirm','reschedule'].includes(action)?'farmer':'technician');
    if (++attempt===1) throw Error('Connection lost');
    const state={propose:'proposed',reschedule:'requested',confirm:'confirmed',complete:'completed'}[action];
    visit={...visit,state,day:action==='propose'?day:visit.day,preferred:action==='reschedule'?day:null,
      revision:visit.revision+1};
    return {visit};
  };
  let appointment;
  const showVisit=role=>mount(FieldVisit,{id:'report',profile:{id:role,role},onVisit:next=>{appointment=next;}});
  await showVisit('technician');
  assert.ok(button('Propose date').disabled);
  await select('Visit date','2026-12-17');
  await press('Propose date');
  assert.equal(find('select','Visit date').value,'2026-12-17');
  assert.ok(items('message').some(e=>e.props.text==='Connection lost'));
  await press('Propose date');
  assert.equal(visit.revision,1);
  await unmount();
  await showVisit('farmer');
  assert.ok(!button('Propose date'));
  await select('Preferred date (optional)','2026-12-16');
  assert.ok(button('Confirm visit').disabled);
  await press('Request another date');
  assert.equal(visit.state,'requested');
  await unmount();
  await showVisit('technician');
  assert.equal(find('select','Visit date').value,'2026-12-16');
  await press('Propose date');
  await unmount();
  await showVisit('farmer');
  await press('Confirm visit');
  assert.equal(visit.state,'confirmed');
  await unmount();
  await showVisit('administrator');
  assert.deepEqual(items('button').map(b=>b.props.label),['Refresh visit']);
  await unmount();
  appointment=undefined;
  await showVisit('technician');
  assert.equal(appointment.state,'confirmed');
  await press('Mark visit completed');
  assert.equal(appointment.state,'completed');
  assert.equal(visit.state,'completed');
  await unmount();
  modules['./ui'].useResource=(_load,deps)=>({data:{counts:{completed:1},items:deps[1]==='overdue'?[]:
    [{day:visit.day,state:'completed',ref:'CW-7',id:'case-7',crop:'Rice'}],total:1},refresh:()=>{}});
  await mount(VisitSchedule,{owner:'administrator',open:id=>{openedCase=id;}});
  await press('FieldLens · Visit schedule');
  await press('2026-12-16 · CW-7 · Rice · Visit completed');
  assert.equal(openedCase,'case-7');
  await select('Visit status','overdue');
  assert.ok(items('message').some(x=>x.props.text==='No visits match this view.'));
  await unmount();
  {
    modules['../../public/assets/fieldlens-investigations.js']=require('../../public/assets/fieldlens-investigations.js');
    let recorded, draft, editing, log={assignment:'current',today:visit.day,earliest:visit.day,items:[]};
    let retry=true;
    const investigator={owner:'tech',id:'report',onRecorded:next=>{recorded=next;},editing:null,edit:next=>{editing=next;},match:'holes',visit,resetVisit:()=>{appointment=undefined;},
      data:{incident:{crop:'Rice',description:'Leaf spots.\nWhere on the leaf do you see the marks? On the edges.',location:{municipalityCode:'1630400000'}},
        actions:[{id:'a',action_type:'work_request',target_id:'tech',message:'Inspect the west row.'}],
        fieldlens:{knowledge:true,review:{sign:'spots'},advisories:[{title:'Check rice',observation:'seen'}]}}};
    modules['./api'].publicRequest=async(path,{signal})=>{
      assert.equal(path,'/fieldlens/knowledge');
      assert.ok(signal);
      return {items:[{id:'local',title:'Yellow rice leaves',crop:'Rice',language:'en',topic:'Crop Health',
        summary:'Record the position of yellow leaves.',publisher:'Local office',scope:'Caraga',published:'2026-01-01'}]};
    };
    modules['./device']={
      async storeCache(owner,key,entry){assert.equal(owner,'tech');assert.equal(key,'investigation:report');draft=entry;},
      async clearCache(){draft=undefined;},
    };
    const {FieldInvestigations,OfflineCheck,InvestigationQueue}=screen('FieldInvestigations');
    modules['./ui'].useResource=()=>({data:{log,draft},refresh:()=>{}});
    modules['./api'].api=async(owner,url,{method,body})=>{
      if (method==='PUT') {
        assert.equal(url,'/incidents/report/investigations/outcome');
        assert.deepEqual(body,{assignment:'current',day:visit.day,outcome:'Office reviewed the notes.'});
        log={...log,items:[{...log.items[0],finished:visit.day,outcome:body.outcome}]};
        return log;
      }
      assert.equal(method,'POST');
      assert.equal(owner,'tech');
      assert.equal(url,'/incidents/report/investigations');
      assert.equal(body.notes,'Older leaves along the boundary');
      assert.deepEqual([body.inspected,body.affected,body.due],[12,3,visit.day]);
      assert.equal(body.match,undefined);
      if (retry) { retry=false; throw Error('Network interrupted'); }
      log={...log,items:[{...body,visit:true,current:true}]};
      return log;
    };
    await mount(FieldInvestigations,investigator);
    await press('Record field check');
    assert.ok(button('Confirm').disabled);
    const textIncludes=fragment=>items('text').some(x=>String(x.props.children).includes(fragment));
    for(const label of ['On the edges.','Inspect the west row.','Check rice','Are the holes','Visit completed']) assert.ok(textIncludes(label),label);
    assert.ok(button('FieldLens · Area conditions'));
    await select('Sign in the field','yellow');
    assert.ok(textIncludes('Record the position of yellow leaves.'));
    await select('Sign in the field','holes');
    assert.ok(!textIncludes('Record the position of yellow leaves.'));
    await select('Sign in the field','yellow');
    assert.ok(textIncludes('differs from the photo review'));
    await act(()=>find('field','Plants inspected').onChangeText('12'));
    await act(()=>find('field','Plants affected').onChangeText('13'));
    assert.ok(items('message').some(item=>item.props.text.includes('whole number affected')));
    await act(()=>find('field','Plants affected').onChangeText('3'));
    assert.ok(textIncludes('3 / 12 (25%)'));
    await select('Follow-up date (optional)',visit.day);
    await select('Affected area','patch');
    await select('Check against this report’s photos','different');
    assert.equal(find('select','Suggested next step').value,'');
    await press('Use suggestion');
    assert.equal(find('select','Suggested next step').value,'review');
    await select('Suggested next step','monitor');
    await press('Draft case summary');
    const summary=find('field','What did you observe in the field?').value;
    assert.ok(summary.includes('3 / 12 (25%)') && summary.includes('Document rice leaf symptoms'));
    assert.ok(summary.includes('\n') && !summary.includes('position of yellow leaves'));
    assert.ok(!button('Draft case summary'));
    assert.ok(items('text').some(x=>String(x.props.children).includes('Which leaves turned yellow first')));
    await unmount();
    await mount(OfflineCheck,{...investigator,owner:'another',editing});
    assert.equal(items('field').length,0);
    await unmount();
    function Disconnected(){
      const [value,set]=React.useState(editing);
      return React.createElement(OfflineCheck,{...investigator,editing:value,edit:set});
    }
    await mount(Disconnected,{});
    await act(()=>find('field','What did you observe in the field?').onChangeText('Older leaves along the boundary'));
    await press('Save field draft');
    assert.equal(draft.notes,'Older leaves along the boundary');
    assert.ok(!JSON.stringify(draft).includes('Inspect the west row'));
    assert.ok(!JSON.stringify(draft).includes('holes'));
    await unmount();
    await mount(FieldInvestigations,investigator);
    assert.equal(find('field','What did you observe in the field?').value,draft.notes);
    assert.ok(!button('Confirm').disabled);
    await press('Confirm');
    assert.equal(log.items.length,0);
    assert.equal(recorded,undefined);
    assert.equal(draft.affected,'3');
    assert.ok(items('message').some(item=>item.props.text.includes('Your draft is saved')));
    await press('Confirm');
    assert.equal(draft,undefined);
    assert.equal(log.items.length,1);
    assert.equal(recorded,log);
    assert.equal(visit.state,'completed');
    assert.equal(appointment,undefined);
    assert.ok(textIncludes('Due today'));
    await press('Record outcome');
    assert.ok(button('Confirm').disabled);
    await act(()=>find('field','What was done?').onChangeText('Office reviewed the notes.'));
    await press('Confirm');
    assert.ok(textIncludes('Office reviewed the notes.'));
    assert.equal(button('Record outcome'),undefined);
    await unmount();
    log={...log,assignment:null};
    await mount(FieldInvestigations,{...investigator,owner:'admin'});
    assert.equal(button('Record field check'),undefined);
    assert.ok(textIncludes('Outcome recorded'));
    await unmount();
    modules['./ui'].useResource=(_load,deps)=>({data:{page:1,total:1,counts:{open:0,finished:1},items:deps[1]==='finished'?
      [{id:'report',ref:'CW-9',crop:'Rice',day:visit.day,due:visit.day,followup:'monitor',state:'finished'}]:[]},refresh:()=>{}});
    await mount(InvestigationQueue,{owner:'admin',open:id=>{openedCase=id;}});
    await press('FieldLens · Investigation follow-ups');
    assert.ok(items('message').some(x=>x.props.text==='No investigation tasks in this view.'));
    await select('Show investigation tasks','finished');
    await press('CW-9 · Rice');
    assert.equal(openedCase,'report');
    assert.equal(items('field').length,0);
    await unmount();
  }
  let permission={allowed:false,revision:0}, rating=null;
  const key='9'.repeat(64);
  const views=['photos/report','media/reply'];
  modules['./ui'].useResource=()=>({data:permission});
  modules['./api'].api=async(owner,url,{method,body})=>{
    if (owner==='farmer') {
      assert.equal(method,'PUT');
      assert.deepEqual(body,{allowed:!permission.allowed,revision:permission.revision});
      return permission={allowed:body.allowed,revision:permission.revision+1};
    }
    assert.equal(owner,'tech');
    assert.deepEqual(body.views,views);
    if (method==='PUT') {
      assert.equal(url,'/incidents/report/comparison/feedback');
      assert.equal(body.key,key);
      rating=body.useful;
      return {useful:rating};
    }
    assert.equal(url,'/incidents/report/comparison');
    assert.equal(method,'POST');
    return {state:'results',matches:[{key,index:1,similarity:0.91,sign:'spots',pair:true,reply:true,reason:'question',useful:rating},
      {key:'8'.repeat(64),index:0,similarity:0.8,sign:'holes',pair:false,reply:false,reason:null,useful:null}]};
  };
  await mount(modules['./FieldComparison'].ComparisonPermission,{owner:'farmer',base:'/incidents/report'});
  await press('Allow comparison');
  assert.equal(permission.allowed,true);
  await press('Withdraw permission');
  assert.equal(permission.allowed,false);
  await unmount();
  let selectedSign;
  await mount(FieldLensReview,{online:true,onMatch:sign=>{selectedSign=sign;},profile:{role:'technician',id:'tech'},data:{
    incident:{id:'report',crop:'Rice',status:'Under Investigation'},
    fieldlens:{comparison:true,advisories:[{title:'Check',observation:'seen'}],views:views.map((ref,i)=>({ref,reply:!!i}))},assignment:{technician_id:'tech'},actions:[]}});
  await select('Visible sign','holes');
  await press('Compare selected photos');
  assert.equal(selectedSign,'spots');
  assert.ok(JSON.stringify(instance.toJSON()).includes('Where on the leaf do you see the marks?'));
  assert.ok(JSON.stringify(instance.toJSON()).includes('Compare the farmer’s advisory response'));
  await select('Choose a reviewed case','1');
  assert.equal(selectedSign,'holes');
  assert.ok(JSON.stringify(instance.toJSON()).includes('Are the holes in the middle or along the edges?'));
  await select('Choose a reviewed case','0');
  await press('Useful match');
  assert.equal(rating,true);
  await press('Compare again');
  assert.equal(button('Useful match').selected,true);
  await press('Not useful');
  assert.equal(rating,false);
  assert.equal(find('select','Visible sign').value,'holes');
  await select('Compare with','');
  assert.equal(selectedSign,undefined);
  assert.ok(!button('Useful match'));
  assert.ok(button('Compare selected photos'));
  await unmount();
  {
    modules['../../public/assets/fieldlens-recovery.js']=require('../../public/assets/fieldlens-recovery.js');
    const {RecoveryPlan,RecoveryQueue}=screen('field-recovery');
    const data={incident:{id:'report',crop:'Rice'},fieldlens:{review:{sign:'spots'}},actions:[]};
    const props=role=>({data,profile:{role,id:role}});
    let plan={active:true,today:'2026-12-16',assignment:'fixture',revision:0,state:null,items:[],
      baseline:{sign:'spots',inspected:25,affected:4,day:'2026-12-15',visit:true}};
    let saved,tries=0,refreshes=0;
    const change=(label,value)=>act(()=>find('field',label).onChangeText(value));
    const texts=()=>items('text').flatMap(x=>x.children).join(' ');
    modules['./ui'].useResource=()=>({data:plan,refresh:()=>{refreshes++;}});
    modules['./api'].api=async(owner,path,{method,body})=>{
      assert.equal(path,'/incidents/report/recovery');assert.equal(method,'PUT');
      assert.equal(owner,body.action==='update'?'farmer':'technician');
      assert.equal(body.revision,plan.revision);
      if(++tries===1) throw Error('Offline');
      if(tries===3) throw Object.assign(Error('Conflict'),{status:409});
      saved=body;
      plan={...plan,state:{share:'waiting',update:'review',finish:'finished'}[body.action],
        revision:plan.revision+1,items:[{...body,revision:plan.revision+1,recorded:'2026-12-16'},...plan.items]};
      return plan;
    };
    await mount(RecoveryPlan,props('technician'));
    await press('Before sharing a task · Staff only');
    assert.match(texts(),/4 \/ 25/);
    await press('Create recovery plan');
    assert.equal(find('select','Observation task').value,'count');
    await select('Farmer update due','2026-12-17');
    await change('Instructions for the farmer','Compare the same plants.');
    const check={assignment:'fixture',baseline:{sign:'holes',visit:true,day:'2026-12-16',inspected:25,affected:6,evidence:'different'}};
    await act(()=>instance.update(React.createElement(RecoveryPlan,{...props('technician'),check})));
    assert.match(texts(),/6 \/ 25/);
    assert.equal(find('select','Observation task').value,'count');
    assert.equal(find('field','Instructions for the farmer').value,'Compare the same plants.');
    await press('Review and share'); await press('Share task');
    assert.ok(items('message').some(x=>x.props.text==='Offline'));
    assert.equal(find('field','Instructions for the farmer').value,'Compare the same plants.');
    await press('Review and share'); await press('Share task');
    assert.equal(saved.task,'count');assert.equal(saved.due,'2026-12-17');
    assert.ok(!('baseline' in saved));assert.ok(!button('Complete plan'));
    await unmount();
    plan={...plan,baseline:null};
    await mount(RecoveryPlan,props('farmer'));
    assert.ok(!button('Before sharing a task · Staff only'));
    assert.ok(!button('Withdraw plan'));
    await press('Send field update'); await select('What changed since the last check?','help');
    await change('What did you notice?','Please check this again.');
    await change('Plants inspected','10');await change('Plants affected','11');
    await press('Review and share');
    assert.ok(items('message').some(x=>x.props.text?.includes('1–10,000')));
    await change('Plants affected','8');
    assert.ok(!items('message').some(x=>x.props.text?.includes('1–10,000')));
    await press('Review and share');await press('Send field update');
    assert.ok(button('Refresh plan'));assert.ok(!button('Review and share'));
    await press('Refresh plan');assert.equal(refreshes,1);
    await unmount();await mount(RecoveryPlan,props('farmer'));
    await press('Send field update'); await select('What changed since the last check?','help');
    await change('What did you notice?','Please check this again.');
    await change('Plants inspected','10');await change('Plants affected','8');
    await press('Review and share');await press('Send field update');
    assert.equal(saved.change,'help');assert.equal(saved.affected,8);assert.equal(saved.inspected,10);
    assert.match(texts(),/8 \/ 10/);await unmount();
    await mount(RecoveryPlan,props('administrator'));
    assert.ok(!button('Complete plan')&&!button('Share task')&&!button('Withdraw plan'));
    await unmount();await mount(RecoveryPlan,props('technician'));
    await press('Complete plan');await change('Review for the farmer','Reviewed during the visit.');
    await press('Review and share');await press('Complete plan');
    assert.equal(saved.action,'finish');await press('Earlier shared entries (2)');
    assert.match(texts(),/Please check this again/);await unmount();
    let opened;
    modules['./ui'].useResource=(_load,deps)=>({data:{items:deps[1]==='urgent'?[{id:'report',ref:'CW-QA',crop:'Rice',
      state:'review',progress:'help',due:'2026-12-17'}]:[],total:1,counts:{urgent:1}}});
    await mount(RecoveryQueue,{owner:'technician',open:id=>{opened=id;}});
    await press('FieldLens · Recovery follow-up');await select('Filter recovery plans','urgent');
    await press('CW-QA · Rice');assert.equal(opened,'report');await unmount();
    console.log('Android recovery tasks, retry, stale revisions, sample validation, roles, history and queue passed.');
  }
  modules['./ui'].useResource=resource;
  modules['./api'].api=originalApi;
  const fields={province_code:'1630400000',municipality_code:'1630400000',barangay_name:'Ampayon',
    crop:'Rice',description:'Small brown spots on rice leaves.',observed_on:'2024-01-01'};
  const draft={fields,status:'saved',files:[],version:0};
  let submitted;
  await mount(Report,{owner:'farmer',online:false,draft});
  assert.equal(button('FieldLens · Area conditions'),undefined);
  await unmount();
  await mount(Report,{owner:'farmer',online:true,draft,queue:async d=>{submitted=d;}});
  await press('FieldLens · Area conditions');
  assert.deepEqual(contexts.at(-1),{owner:'farmer',url:'/fieldlens/context/1630400000'});
  assert.ok(items('text').some(e=>e.props.children==='Showers'));
  assert.ok(items('text').some(e=>e.props.children==='0.750'));
  const initialDismissals = keyboardDismissals;
  for (const step of [1, 2, 3]) {
    assert.equal(items('view').find(node => node.props.accessibilityRole === 'progressbar').props.accessibilityValue.now, step);
    if (step < 3) await press('Continue');
  }
  assert.equal(keyboardDismissals, initialDismissals + 2);
  await press('Submit report');
  assert.deepEqual(submitted,draft);
  await unmount();
  await mount(FieldLensReview,{online:true,profile:{role:'technician',id:'tech'},data:{
    incident:{id:'report',crop:'Rice',location:{municipalityCode:'1630400000'},status:'Under Investigation'},
    fieldlens:{views:[{ref:'photos/report',reply:false}]},assignment:{technician_id:'tech'},actions:[]}});
  await select('Visible sign','spots');
  await press('FieldLens · Area conditions');
  assert.deepEqual(contexts.at(-1),{owner:'tech',url:'/fieldlens/context/1630400000'});
  assert.equal(find('select','Visible sign').value,'spots');
  assert.equal(items('photo').length,1);
  assert.equal(items('image').length,2);
  assert.ok(button('Record photo review').disabled);
  await unmount();
  await mount(FieldLens,{crop:'Rice',description:'Small brown spots on rice leaves.',change:()=>{}});
  await press('FieldLens · Field guide');
  assert.ok(items('text').some(x=>x.props.children==='Document rice leaf symptoms'));
  await unmount();
  await mount(FieldGuide,{slug:'prepare-a-field-report'});
  await press('FieldLens · Field guide');
  await press('CropWatch · Reporting workflow and checklist');
  assert.equal(target,origin+'/#reporting-guide');
  await unmount();
  console.log('Android field investigations, offline drafts, comparison, consent, ratings, visits, schedule filters, retries, rescheduling, confirmation, completion, conditions, advisories, approval, case links, outcomes, conflicts, offline state and guides passed.');
}
exercise().catch(error=>{console.error(error);process.exitCode=1;});
