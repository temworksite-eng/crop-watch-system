import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {test} from 'node:test';
const source=await readFile(new URL('../mobile/src/push.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''));
test('mobile alert intent survives restarts, sign-out and failed registration, with account isolation and durable off',async()=>{
 const store=new Map();let session='first',fail=false,registered=0,handler,channelOptions;
 const runtime=()=>vm.runInNewContext(code+'\n;({enablePush,disablePush,pushEnabled,activePush,deviceAlertSettings})',{
  Constants:{expoConfig:{extra:{androidPushConfigured:true,eas:{projectId:'fixture'}}}},Platform:{OS:'android'},randomUUID,vaultNamespace:'fixture',atob,
  readSecret:async k=>store.get(k),writeSecret:async(k,v)=>store.set(k,v),dropSecret:async k=>store.delete(k),newRevokeKey:()=>randomUUID(),
  publicRequest:async()=>({}),getAccess:async()=>({access_token:'x.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.x'}),
  api:async(_owner,path)=>{if(path==='/push/settings')return {available:true};if(fail)throw Error('temporary network failure');registered++;return {};},
  Notifications:{setNotificationHandler(options){handler=options;},AndroidImportance:{HIGH:4,NONE:0},AndroidNotificationVisibility:{PRIVATE:0},
   setNotificationChannelAsync:async(name,options)=>{assert.equal(name,'case-updates');channelOptions=options;},
   getPermissionsAsync:async()=>({granted:true}),getNotificationChannelAsync:async()=>({importance:3,sound:'default'}),
   dismissAllNotificationsAsync:async()=>{},clearLastNotificationResponseAsync:async()=>{},getExpoPushTokenAsync:async()=>({data:'fixture'})}
 });
 let app=runtime();
 fail=true;await assert.rejects(app.enablePush('farmer-a',true),/network/);assert.equal(await app.pushEnabled('farmer-a'),false);
 fail=false;await app.enablePush('farmer-a',true);assert.equal(await app.pushEnabled('farmer-a'),true);
 const behavior=await handler.handleNotification();
 assert.ok(behavior.shouldShowBanner && behavior.shouldShowList && behavior.shouldPlaySound);
 assert.equal(channelOptions.importance,4);assert.equal(channelOptions.sound,'default');
 assert.equal((await app.deviceAlertSettings()).bannerLimited,true);
 app=runtime();assert.equal(await app.pushEnabled('farmer-a'),true);assert.equal(await app.pushEnabled('farmer-b'),false);
 await app.disablePush('farmer-a',true,true);session='second';app=runtime();await app.enablePush('farmer-a',false);assert.equal((await app.activePush('farmer-a')).session,'second');
 fail=true;await assert.rejects(app.enablePush('farmer-a',false),/network/);assert.equal(await app.pushEnabled('farmer-a'),true);
 fail=false;await app.enablePush('farmer-a',false);assert.ok(await app.activePush('farmer-a'));
 await app.disablePush('farmer-a',true);const count=registered;app=runtime();await app.enablePush('farmer-a',false);await app.enablePush('farmer-b',false);
 assert.equal(registered,count);assert.equal(await app.pushEnabled('farmer-a'),false);assert.equal(await app.activePush('farmer-a'),undefined);
});
