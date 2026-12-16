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
const group = {key:'a'.repeat(32),crop:'Rice',area:'Butuan',sign:'spots',previous:5,current:10,flagged:true,
  earlier:'2026-10',recent:'2026-11',choice:null,revision:0,cases:[]};
const record = {counts:{total:4,waiting:1,verified_cases:1,has_area:1,has_observed_date:3},
  timing:{first_average:null,first_median:null,resolution_average:null,resolution_median:null},reassignments:0,
  groups:[],geography:[],fieldlens:[],fieldlensPatterns:[group,{...group,crop:'Corn',key:'b'.repeat(32),current:6,flagged:false}]};
let target, chosen, sentPlan, refreshed=false, attempts=0;
const modules = {
  'react':React, 'react/jsx-runtime':require('react/jsx-runtime'),
  'react-native':{View:'view',Linking:{openURL:async url=>{target=url;}}},
  './copy':{useCopy:()=>x=>x,useDates:()=>x=>x,CopyLanguage:React.createContext('en')},
  './Typography':{Text:'text'},
  '../assets/content.json':mobile('./assets/content.json'),
  '../../public/assets/fieldlens-review.js':require('../../public/assets/fieldlens-review.js'),
  '../../public/assets/fieldlens-plans.js':require('../../public/assets/fieldlens-plans.js'),
  '../../public/assets/fieldlens.js':require('../../public/assets/fieldlens.js'),
  './ui':{Button:'button',Card:'card',Select:'select',Message:'message',Badge:'badge',Title:'title',
    Page:'page',Skeleton:'skeleton',Field:'field',colors:{},s:{},errorText:e=>e.message,
    useResource:()=>({data:record,refresh:()=>{refreshed=true;}})},
  './api':{origin, api:async(owner,url,options)=>{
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
const {Analytics}=screen('Analytics');
const {FieldLens,FieldGuide}=screen('FieldLens');
async function exercise() {
  let instance;
  const mount=async (Component,props)=>act(()=>{instance=Test.create(React.createElement(Component,props));});
  const unmount=async ()=>act(()=>instance.unmount());
  const items=name=>instance.root.findAllByType(name);
  const find=(name,label)=>items(name).find(e=>e.props.label===label)?.props;
  const button=label=>find('button',label);
  const select=(label,value)=>act(()=>find('select',label).onChange(value));
  const press=label=>act(async()=>{await button(label).onPress();});
  const props={owner:'admin',online:true,admin:true,openCase:id=>{chosen=id;}};
  await mount(Analytics,props);
  assert.equal(items('badge')[0].props.warm,true);
  await select('Review group','1');
  assert.equal(items('badge')[0].props.warm,false);
  await select('Review group','0');
  assert.ok(button('Save follow-up').disabled);
  await select('Office follow-up','visit');
  assert.ok(!button('Save follow-up').disabled);
  await press('Save follow-up');
  assert.ok(items('message').some(e=>e.props.text==='retry'));
  await press('Save follow-up');
  assert.deepEqual(sentPlan,{owner:'admin',url:'/analytics/fieldlens/'+group.key,options:{method:'PUT',body:{choice:'visit',revision:0}}});
  assert.ok(button('Save follow-up').disabled);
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
  await mount(FieldLens,{crop:'Rice',description:'Small brown spots on rice leaves.',change:()=>{}});
  await press('FieldLens · Field guide');
  assert.ok(items('text').some(x=>x.props.children==='Document rice leaf symptoms'));
  await unmount();
  await mount(FieldGuide,{slug:'prepare-a-field-report'});
  await press('FieldLens · Field guide');
  await press('CropWatch · Reporting workflow and checklist');
  assert.equal(target,origin+'/#reporting-guide');
  await unmount();
  console.log('Android component checks passed for thresholds, retry, save, case opening, conflicts, role access, offline state and guide links.');
}
exercise().catch(error=>{console.error(error);process.exitCode=1;});
