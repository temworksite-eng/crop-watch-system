import webPush from 'npm:web-push@3.6.7';
const pair = webPush.generateVAPIDKeys();
for(const [k,v] of Object.entries({
  SUPABASE_URL:'https://example.supabase.co',CROPWATCH_DB_SECRET_KEY:'fictional-test-secret',
  CROPWATCH_WEB_PUSH_WEBHOOK_KEY:'a'.repeat(64),CROPWATCH_WEB_PUSH_ENABLED:'1',
  CROPWATCH_WEB_PUSH_PUBLIC_KEY:pair.publicKey,CROPWATCH_WEB_PUSH_PRIVATE_KEY:pair.privateKey,
  CROPWATCH_WEB_PUSH_SUBJECT:'mailto:test@example.test',
}))Deno.env.set(k,v);
let handler:any, calls=0;
Deno.serve=((fn:any)=>{handler=fn;return {};}) as any;
globalThis.fetch=(async(input:any)=>{
  if(!String(input).endsWith('/rest/v1/rpc/cw_web_push_claim'))throw Error('Unexpected request');
  calls++;return Response.json([]);
}) as typeof fetch;
delete (globalThis as any).Buffer;
await import('./crop-watch-system/supabase/functions/cropwatch-web-push-deliver/index.ts');
const request=(key:string)=>new Request('https://example.supabase.co/functions/v1/cropwatch-web-push-deliver',
  {method:'POST',headers:{'x-cropwatch-web-push-key':key}});
if((await handler(request(''))).status!==401||calls!==0)throw Error('Authentication regression');
const result=await handler(request('a'.repeat(64)));
if(result.status!==200)throw Error('Worker returned '+result.status);
const data=await result.json();
if(calls!==1||data.accepted!==0)throw Error('Queue regression');
Deno.env.set('CROPWATCH_WEB_PUSH_PUBLIC_KEY','invalid');
if((await handler(request('a'.repeat(64)))).status!==503)throw Error('Validation regression');
console.log('Actual Deno Edge handler passed without global Buffer: unauthorized 401, configured empty queue 200, invalid VAPID 503.');
