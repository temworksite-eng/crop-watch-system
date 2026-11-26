"""Run the native map document in Chromium against public Leaflet and OSM tiles."""
from pathlib import Path
import subprocess,sys
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
from urllib.request import urlopen,Request
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True);host='http://127.0.0.1:3094'
subprocess.run(['node','--input-type=module','-e',"""import {readFileSync,writeFileSync} from 'node:fs';import {stripTypeScriptTypes} from 'node:module';import vm from 'node:vm';const code=stripTypeScriptTypes(readFileSync('mobile/src/map-document.ts','utf8').replace('export function','function'));writeFileSync(process.argv[1],vm.runInNewContext(code+';mapDocument(\"http://127.0.0.1:3094\")',{URL}));""",str(out/'native-map.html')],cwd=root,check=True)
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kw):super().__init__(*args,directory=str(root/'public'),**kw)
 def log_message(self,*a):pass
 def do_GET(self):
  if self.path=='/native-map':
   data=(out/'native-map.html').read_bytes();self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(data)
  else:super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',3094),Handler);Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 context=browser.new_context(viewport={'width':390,'height':460});p=context.new_page();errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script('window.messages=[];window.ReactNativeWebView={postMessage:s=>messages.push(JSON.parse(s))};')
 tiles=[]
 def tile(route):
  tiles.append(route.request.url)
  try:
   response=urlopen(Request(route.request.url,headers={'User-Agent':'CropWatchCaraga/2.1.1 QA'}),timeout=12)
   route.fulfill(body=response.read(),content_type='image/png')
  except Exception:route.abort()
 context.route('https://tile.openstreetmap.org/**',tile)
 p.goto(host+'/native-map');p.wait_for_function("messages.some(m=>m.type==='ready')")
 p.evaluate("""()=>window.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({type:'markers',items:[{id:'00000000-0000-4000-8000-000000000029',reference:'CW-TEST <img src=x onerror=alert(1)>',crop:'Rice',status:'Submitted',latitude:8.947,longitude:125.540}],openLabel:'View report'})}))""")
 p.locator('.case-pin').wait_for();p.locator('.case-pin').click();p.get_by_role('button',name='View report').click();assert p.evaluate("messages.some(m=>m.type==='open'&&m.id.endsWith('029'))")
 assert p.locator('.leaflet-popup-content img').count()==0
 p.wait_for_function("messages.some(m=>m.type==='loaded'||m.type==='tiles-error')",timeout=30000)
 p.screenshot(path=str(out/'native-map.png'));assert not errors,errors;assert tiles
 loaded=p.locator('.leaflet-tile-loaded').count();print('Map bridge, safe popup, scoped report opening, Leaflet and tile status passed. Loaded street tiles:',loaded,flush=True)
 assert loaded>0,'Live public tiles did not load; retry before claiming visual map verification.'
 context.unroute('https://tile.openstreetmap.org/**',tile)
 context.route('https://tile.openstreetmap.org/**',lambda route:route.abort())
 p.reload();p.wait_for_function("messages.some(m=>m.type==='tiles-error')")
 assert 'reports list remains available' in p.locator('#map-status').inner_text()
 print('Tile outage keeps the map controls and reports-list guidance available.',flush=True)
 browser.close()
server.shutdown()
