from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for name in ['Chrome','Edge','Firefox','Safari','Brave','denied','offline-service','Brave-off','iPhone','unsupported','server-off']:
  ctx=browser.new_context()
  def serve(route):
   url=route.request.url
   if url.endswith('/assets/web-push.js'):return route.fulfill(body=(root/'public/assets/web-push.js').read_text(),content_type='text/javascript')
   if url.endswith('/assets/ui.js'):return route.fulfill(body="""export async function api(path,options){if(path.endsWith('/settings'))return {available:window.serverOn,publicKey:'BA'};if(path.endsWith('quiet-hours'))return {quiet:null};window.saved++;return {};}
export function notice(n,text){n.textContent=text;n.hidden=false;} export function busy(n,v){n.disabled=v;}""",content_type='text/javascript')
   if url.endswith('/assets/i18n.js'):return route.fulfill(body='export const tr=x=>x;',content_type='text/javascript')
   return route.fulfill(body='<div id="root"></div>',content_type='text/html')
  ctx.route('**/*',serve);p=ctx.new_page();p.goto('https://cropwatch.test/')
  p.evaluate("""name=>{
    window.saved=0;window.serverOn=name!=='server-off';
    Object.defineProperty(navigator,'brave',{value:name.startsWith('Brave')?{}:undefined});
    if(name==='iPhone')Object.defineProperty(navigator,'userAgent',{value:'iPhone'});
    if(name==='unsupported'){delete window.PushManager;return;}
    window.PushManager=class {};
    window.Notification=class {static permission='granted';static requestPermission(){return Promise.resolve('granted');}};
    if(name==='denied')window.Notification.permission='denied';
    const sub={options:{},toJSON:()=>({endpoint:'https://example.test/subscription'})};
    const reg={pushManager:{getSubscription:async()=>null,subscribe:async()=>{
      if(name==='offline-service'||name==='Brave-off')throw new DOMException('Registration failed - push service error','AbortError');
      return sub;}}};
    Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>reg,ready:Promise.resolve(reg)}});
  }""",name)
  p.evaluate("""async()=>{const m=await import('/assets/web-push.js');await m.mountWebPush(document.querySelector('#root'),'test-account');}""")
  button=p.locator('[data-enable]')
  if not button.is_disabled():button.click()
  p.locator('[data-browser-push]').wait_for(state='visible',timeout=5000)
  if name in ['Chrome','Edge','Firefox','Safari','Brave']:
   p.get_by_text('Browser notifications enabled.',exact=True).wait_for();assert p.evaluate('saved')==1
  elif name=='Brave-off':assert 'Use Google services' in p.locator('[data-browser-push]').inner_text()
  elif name=='iPhone':assert 'Home Screen' in p.locator('[data-browser-push]').inner_text()
  elif name=='unsupported':assert 'Web Push support' in p.locator('[data-browser-push]').inner_text()
  elif name=='offline-service':assert 'could not register' in p.locator('[data-browser-push]').inner_text()
  elif name=='denied':assert 'blocked' in p.locator('[data-browser-push]').inner_text()
  else:assert 'server configuration' in p.locator('[data-browser-push]').inner_text()
  print(name,'capability fixture passed');ctx.close()
 browser.close()
