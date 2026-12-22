"""Check viewport fit and critical layout bounds using disposable account fixtures."""
from pathlib import Path
import json,os,runpy,subprocess,time,sys
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];base=runpy.run_path(str(root/'pilots/qa/role-web-check.py'));host='http://127.0.0.1:3095';base['handle'].__globals__['HOST']=host;out=Path(sys.argv[1]);out.mkdir(exist_ok=True)
actor=base['ACTORS']['administrator'];person={**actor,'phone':'09123456789','created_at':base['STAMP'],'email':'fixture@example.invalid'}
def handle(route):
 path=urlsplit(route.request.url).path
 if route.request.resource_type=='document' and path=='/profile':return route.fulfill(response=route.fetch(url=host+'/cropwatch-offline-report'))
 if path=='/api/account':return route.fulfill(json={'profile':actor,'email':person['email'],'created_at':base['STAMP'],'providers':['email'],'preferences':{'phone':person['phone'],'case_updates':True,'language':'en'},'facebookLinking':False})
 if path=='/api/context':return route.fulfill(json={'profile':actor,'language':'en','contactRequired':False,'fieldlensAdvisories':True})
 if path.startswith('/api/profiles/'):return route.fulfill(json={'person':person})
 if path=='/api/web-push/settings':return route.fulfill(json={'available':False})
 return base['handle'](route,actor)
with subprocess.Popen(['node','src/server.js'],cwd=root,env={**os.environ,'PORT':'3095'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as server:
 try:
  for _ in range(80):
   try: urlopen(host+'/healthz',timeout=1);break
   except OSError:time.sleep(.1)
  with sync_playwright() as pw:
   browser=pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
   context=browser.new_context(reduced_motion='reduce');context.route('**/*',handle);p=context.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
   for width,height in [(320,568),(360,780),(375,812),(390,844),(414,896),(430,932),(640,360),(844,390),
      (768,1024),(1024,768),(1280,800),(1366,768),(1440,900),(1920,1080),(3440,1440)]:
    p.set_viewport_size({'width':width,'height':height})
    for path in ['/','/profile','/analytics','/sign-in','/register']:
     p.goto(host+path);p.wait_for_timeout(450);p.evaluate('document.fonts.ready');p.wait_for_timeout(100)
     assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,path,'horizontal overflow')
     if path=='/':
      p.locator('.preview-counts').wait_for()
      cue=p.locator('.landing-scroll').bounding_box()
      card=p.locator('.landing-preview').bounding_box()
      hero=p.locator('.landing-hero').bounding_box()
      assert cue and card and hero, (width,height,'hero content missing')
      gap=cue['y']-card['y']-card['height']
      assert 5<=gap<=60,(width,height,'overview and scroll gap',gap)
      assert hero['width']>=width-33,(width,height,'hero width capped',hero)
      if width>=3000:
       assert hero['height']<=height*.68,(width,height,'unnecessary hero height',hero)
     if path=='/sign-in':
      p.get_by_role('button',name='Sign in',exact=True).wait_for()
      assert p.locator('#account-form button[type=submit] svg').count()==0
     if path=='/profile':
      p.locator('[data-browser-alerts] h2').wait_for();assert p.evaluate("""()=>{const a=document.querySelector('.profile-about').getBoundingClientRect(),b=document.querySelector('[data-browser-alerts]').getBoundingClientRect();return b.top>=a.bottom;}""")
      p.locator('.glass-bell summary').click();panel=p.locator('.glass-bell .glass-drop-panel');panel.wait_for();rect=panel.bounding_box();assert rect['x']>=0 and rect['x']+rect['width']<=width+1,(width,rect)
      p.locator('.glass-bell summary').click()
      assert p.locator('.workspace-menu').count()==0
      assert p.locator('.side-inner').is_visible()==(width>1000)
      assert p.locator('.mobile-work-actions').is_visible()==(width<=1000)
      if width<=1000:
       start=p.locator('#main').bounding_box()['y']
       assert start-p.locator('.glass-header').bounding_box()['height']<32,(width,'space above workspace')
       trigger=p.locator('.glass-profile summary');trigger.click()
       shortcuts=p.locator('.glass-profile nav.profile-mobile-shortcuts');shortcuts.wait_for()
       for href in ('/analytics','/monitoring','/advisories','/administrator/audit','/support','/profile'):
        assert shortcuts.locator(f'a[href="{href}"]').is_visible(),(width,href)
       assert shortcuts.locator('a[href="/administrator/users"]').count()==0
       assert shortcuts.locator('a[href="/profile"]').get_attribute('aria-current')=='page'
       menu=p.locator('.glass-profile .glass-drop-panel');rect=menu.bounding_box()
       assert rect['x']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1,(width,height,rect)
       p.keyboard.press('Escape')
       assert not menu.is_visible() and trigger.evaluate('(el)=>el===document.activeElement')
     if width in [390,1366]:p.screenshot(path=str(out/(str(width)+path.replace('/','_')+'.png')),full_page=path!='/')
    print('viewport',width,height,'passed',flush=True)
   assert not errors,errors
   browser.close()
 finally:server.terminate()
