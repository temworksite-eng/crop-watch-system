import assert from 'node:assert/strict';
import { createHash,randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { test } from 'node:test';
import express from 'express';
import { createClient as supabase } from '@supabase/supabase-js';
import { mobileRoutes } from '../src/routes/mobile.js';

const source=await readFile(new URL('../mobile/src/facebook.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''));
test('Android Facebook uses the configured provider, PKCE, verified identity and a single-use persisted callback',async t=>{
  const supabaseUrl='https://cropwatch-example.invalid';
  const config={facebook:true,ready:true,supabaseUrl,publishableKey:'sb_publishable_fixture'};
  let enabled=true,openUrl,accepted=0,exchanges=0,verified=true;
  const app=express();app.use(express.json());app.use('/api/mobile',mobileRoutes(config,{facebookAvailable:async()=>enabled},(_req,_res,next)=>next()));
  app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.message}));
  const server=app.listen(0,'127.0.0.1');await new Promise(done=>server.once('listening',done));t.after(()=>server.close());
  async function request(path,options={}) {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/mobile'+path,{
      method:options.method,headers:{'Content-Type':'application/json'},body:options.body && JSON.stringify(options.body)});
    if(!response.ok)throw Error('HTTP '+response.status);return response.json();
  }
  const store=new Map();
  const runtime=()=>{
    const context={
      URL,Date,Map,JSON,vaultNamespace:'qa',getRandomBytes:randomBytes,CryptoDigestAlgorithm:{SHA256:'sha256'},CryptoEncoding:{BASE64:'base64'},
      digestStringAsync:async(_alg,v)=>createHash('sha256').update(v).digest('base64'),
      readSecret:async k=>store.get(k),writeSecret:async(k,v)=>store.set(k,v),dropSecret:async k=>store.delete(k),
      publicRequest:request,Linking:{openURL:async url=>{openUrl=new URL(url);}},
      authClient:async()=>({auth:{setSession:async session=>{accepted++;return {data:{session}};}}}),
      createClient:(url,key,options)=>supabase(url,key,{...options,global:{fetch:async (target,init)=>{
        const tokenPath=new URL(target);
        if(tokenPath.pathname.endsWith('/logout')) return new Response(null,{status:204});
        assert.equal(tokenPath.origin,supabaseUrl);assert.equal(tokenPath.searchParams.get('grant_type'),'pkce');
        const body=JSON.parse(init.body);assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'),openUrl.searchParams.get('code_challenge'));
        exchanges++;
        return Response.json({access_token:'example.access.token',refresh_token:'example-refresh',token_type:'bearer',expires_in:3600,
          user:{id:'fictional',email:'farmer@example.invalid',email_confirmed_at:verified?'2026-01-01':null,identities:[{provider:'facebook'}]}});
      }}}),
    };
    return vm.runInNewContext(code+'\n;({startFacebook,finishFacebook,cancelFacebook,pendingFacebook})',context);
  };
  const callback='cropwatch://auth/facebook?code=12345678-1234-1234-1234-123456789012';
  assert.equal((await request('/auth/providers')).facebook,true);
  await runtime().startFacebook();assert.equal(openUrl.searchParams.get('redirect_to'),'cropwatch://auth/facebook');
  assert.equal(openUrl.searchParams.get('code_challenge_method'),'s256');
  assert.equal(await runtime().finishFacebook('cropwatch://wrong?code=123'),undefined);
  await runtime().finishFacebook(callback);await runtime().finishFacebook(callback);
  assert.equal(exchanges,1);assert.equal(accepted,1);assert.equal(store.size,0);
  await runtime().startFacebook();await runtime().finishFacebook(callback+'#_=_');
  assert.equal(exchanges,2);assert.equal(accepted,2);assert.equal(store.size,0);
  await runtime().startFacebook();await runtime().finishFacebook(callback+'#');
  assert.equal(exchanges,3);assert.equal(accepted,3);assert.equal(store.size,0);
  await runtime().startFacebook();await runtime().finishFacebook(callback+'#access_token=untrusted');
  assert.equal(exchanges,3);assert.ok(await runtime().pendingFacebook());await runtime().cancelFacebook();
  await runtime().startFacebook();await assert.rejects(runtime().finishFacebook('cropwatch://auth/facebook?error=access_denied'),/cancelled/i);
  verified=false;await runtime().startFacebook();await assert.rejects(runtime().finishFacebook(callback));
  assert.equal(accepted,3);enabled=false;assert.equal((await request('/auth/providers')).facebook,false);
  await assert.rejects(runtime().startFacebook(),/HTTP 403/);assert.equal(store.size,0);
});

