"""Exercise browser preference persistence with a disposable notification-service fixture."""
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 ctx=browser.new_context()
 def serve(route):
  path=route.request.url.split('cropwatch.test')[-1]
  if path=='/assets/web-push.js':return route.fulfill(path=str(root/'public/assets/web-push.js'),content_type='text/javascript')
  if path=='/assets/ui.js':return route.fulfill(body="""export async function api(path,options){if(path.endsWith('/settings'))return {available:true,publicKey:'BA'};if(path.endsWith('quiet-hours'))return {quiet:null};if(options?.method==='PUT'){if(window.failSave)throw Error('Temporary network failure');window.saved++;}return {};}
export function notice(n,text){n.textContent=text;n.hidden=false;} export function busy(n,v){n.disabled=v;}""",content_type='text/javascript')
  if path=='/assets/i18n.js':return route.fulfill(body='export const tr=x=>x;',content_type='text/javascript')
  return route.fulfill(body='<div id="root"></div>',content_type='text/html')
 ctx.route('**/*',serve)
 ctx.add_init_script("""window.saved=0;window.PushManager=class {};window.Notification=class {static permission='granted';};
 const sub={endpoint:'https://fixture.invalid/sub',options:{},toJSON:()=>({endpoint:'https://fixture.invalid/sub'}),unsubscribe:async()=>{window.subscribed=false;return true;}};
 window.subscribed=false;const reg={getNotifications:async()=>[],pushManager:{getSubscription:async()=>window.subscribed?sub:null,subscribe:async()=>{window.subscribed=true;return sub;}}};
 Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg),getRegistration:async()=>reg}});""")
 p=ctx.new_page();p.goto('https://cropwatch.test/')
 def mount(owner='farmer-a'):
  p.evaluate("""async owner=>{window.push=await import('/assets/web-push.js');await push.mountWebPush(document.querySelector('#root'),owner);}""",owner)
 mount();p.locator('[data-enable]').click();p.get_by_text('Browser notifications enabled.',exact=True).wait_for()
 assert p.locator('[data-enable]').get_attribute('aria-pressed')=='true'
 p.reload();mount();assert p.locator('[data-enable]').get_attribute('aria-pressed')=='true';assert p.evaluate('saved')==1
 p.evaluate('push.forgetBrowserPush()');assert not p.evaluate('subscribed');mount();assert p.evaluate('subscribed')
 p.evaluate('push.forgetBrowserPush()');mount('farmer-b');assert not p.evaluate('subscribed');assert p.locator('[data-enable]').get_attribute('aria-pressed')=='false'
 mount();p.evaluate('failSave=true');p.reload();p.evaluate('failSave=true');mount();assert p.locator('[data-enable]').get_attribute('aria-pressed')=='true'
 p.evaluate('failSave=false');p.locator('[data-enable]').click();p.get_by_text('Browser notifications disabled.',exact=True).wait_for();assert not p.evaluate('subscribed')
 p.reload();mount();assert p.locator('[data-enable]').get_attribute('aria-pressed')=='false';assert p.evaluate('saved')==0
 print('Browser alerts: persistent ON, reconnect, sign-out recovery, account isolation, failed save and durable OFF passed.')
 browser.close()
