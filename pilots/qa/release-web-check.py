"""Exercise the shipped Build 9 UI with isolated role, speech and delivery fixtures."""
from pathlib import Path
import json
import os
import runpy
import subprocess
import sys
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

app = Path(__file__).resolve().parents[2]
base = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = base['HOST']
out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
actor = base['ACTORS']['administrator']
messages = []
notice = dict(id=base['CASE'], title='Field meeting', message='Farmer field meeting for this reporting area.',
              priority='normal', audience='farmer', area_code=None, reference_url=None, expires_on=None,
              created_at=base['STAMP'], archived_at=None, revision=1)

def handle(route):
    path = urlsplit(route.request.url).path
    method = route.request.method
    if route.request.resource_type == 'document' and path in ('/support', '/advisories', '/farmer/report'):
        return route.fulfill(response=route.fetch(url=host+'/cropwatch-offline-report'))
    if path == '/api/barangays':
        return route.fulfill(json={'submissionKey':base['CASE'],'barangays':[{'id':1,'name':'Isolated reporting area'}]})
    if path == '/api/field-tools/support':
        if method == 'POST':
            payload = route.request.post_data_json
            messages.append(dict(**payload, created_at=base['STAMP'], resolved_at=None))
            return route.fulfill(status=201,json={'id':payload['id']})
        return route.fulfill(json={'items':messages})
    if path == '/api/field-tools/advisories':
        return route.fulfill(json={'items':[notice], 'city':None, 'village':None})
    if path == '/api/field-tools/advisories/'+notice['id'] and method == 'PATCH':
        payload=route.request.post_data_json
        assert payload['revision']==notice['revision']
        notice.update(title=payload['title'], revision=notice['revision']+1)
        return route.fulfill(json={'id':notice['id']})
    return base['handle'](route,actor)

with subprocess.Popen(['node','src/server.js'],cwd=app,env={**os.environ,'PORT':'3092'},stdout=subprocess.DEVNULL) as server:
    try:
        for attempt in range(60):
            try:
                if urlopen(host+'/healthz',timeout=1).status==200: break
            except OSError: sleep(.2)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
            ctx=browser.new_context(viewport={'width':1150,'height':830},reduced_motion='reduce')
            ctx.route('**/*',handle)
            ctx.add_init_script("""window.SpeechRecognition = class {
              start(){ window.lastDictation=this; }
              stop(){this.onresult({results:[{0:{transcript:'brown leaf spots'},isFinal:true}]});this.onend();}
              abort(){this.onend?.();} };""")
            page=ctx.new_page()
            page.goto(host+'/advisories')
            page.get_by_text('Edit advisory',exact=True).click()
            page.get_by_label('Title',exact=True).fill('Updated field meeting')
            page.get_by_role('button',name='Save changes').click()
            page.get_by_role('heading',name='Updated field meeting').wait_for()
            page.screenshot(path=out/'Web_Administrator_Advisories.png')
            actor=base['ACTORS']['farmer']
            page.goto(host+'/support')
            page.get_by_role('button',name='Next',exact=True).click()
            page.get_by_text('Submit after reconnecting',exact=True).wait_for()
            page.get_by_role('button',name='Skip guide').click()
            page.reload()
            page.get_by_role('button',name='Replay workspace guide').wait_for()
            page.get_by_label('Message',exact=True).fill('A fictional feedback note for the local test.')
            page.get_by_role('button',name='Send message').click()
            page.get_by_text('Message received.',exact=True).wait_for()
            assert len(messages)==1
            page.get_by_label('Navigation sounds').check()
            page.reload(); assert page.get_by_label('Navigation sounds').is_checked()
            for width in (320,360,390,740,820,1150,1600):
                page.set_viewport_size({'width':width,'height':850})
                def header(path):
                    page.goto(host+path)
                    el=page.locator('.glass-header')
                    el.wait_for();return el.bounding_box()
                public,work=header('/'),header('/farmer')
                assert abs(public['width']-work['width'])<=1,(width,public['width'],work['width'])
            page.evaluate("([id,draft])=>sessionStorage.setItem('cropwatch:draft:'+id, JSON.stringify({id:draft,values:{crop:'Rice',barangay_id:'1'}}))",[actor['id'],base['CASE']])
            page.set_viewport_size({'width':390,'height':850});page.goto(host+'/farmer/report')
            page.locator('#step-next').click()
            desc=page.locator('textarea[name=description]')
            desc.fill('Observed on rice.')
            page.get_by_text('Dictate description',exact=True).click()
            page.get_by_role('button',name='Start listening').click()
            page.get_by_role('button',name='Stop listening').click()
            review=page.get_by_label('Review dictated words')
            assert desc.input_value()=='Observed on rice.' and review.input_value()=='brown leaf spots'
            review.fill('brown spots on two leaves')
            page.screenshot(path=out/'Web_Farmer_Dictation_Review.png')
            page.get_by_role('button',name='Add to description').click()
            assert desc.input_value()=='Observed on rice. brown spots on two leaves'
            browser.close()
            print('Administrator edited a scoped advisory. Farmer skipped and replayed onboarding, submitted feedback, and retained sound preferences.')
            print('Public and workspace header widths matched at 320, 360, 390, 740, 820, 1150 and 1600 pixels.')
            print('Recognition fixture delivered words to editable review. Only the confirmed edit entered the real report form.')
    finally: server.terminate()
