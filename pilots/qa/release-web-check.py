"""Exercise the current UI with isolated role, speech and delivery fixtures."""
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

def handle(route):
    path = urlsplit(route.request.url).path
    method = route.request.method
    if route.request.resource_type == 'document' and path in ('/support', '/notifications', '/farmer/report'):
        return route.fulfill(response=route.fetch(url=host+'/cropwatch-offline-report'))
    if path == '/api/barangays':
        return route.fulfill(json={'submissionKey':base['CASE'],'barangays':[{'id':1,'name':'Isolated reporting area'}]})
    if path == '/api/field-tools/support':
        if method == 'POST':
            payload = route.request.post_data_json
            messages.append(dict(**payload, created_at=base['STAMP'], resolved_at=None))
            return route.fulfill(status=201,json={'id':payload['id']})
        return route.fulfill(json={'items':messages})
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
            page.set_default_timeout(8500)
            # The standalone advisory workspace was retired before Phase 4.
            page.goto(host+'/notifications')
            page.get_by_role('heading',name='Activity inbox').wait_for()
            assert page.locator('a[href="/advisories"]').count()==0
            page.locator('#inbox-scope').select_option('updates')
            page.locator('#refresh-inbox').click()
            page.screenshot(path=out/'Web_Administrator_Inbox.png')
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
            page.get_by_role('button',name='Dictate observation').click()
            assert desc.input_value()=='Observed on rice.'
            page.get_by_role('button',name='Stop dictation').click()
            page.get_by_text('Review or edit the dictated words before submitting.').wait_for()
            assert desc.input_value()=='Observed on rice. brown leaf spots'
            desc.fill('Observed on rice. brown spots on two leaves')
            page.screenshot(path=out/'Web_Farmer_Dictation_Review.png')
            assert desc.input_value()=='Observed on rice. brown spots on two leaves'
            browser.close()
            print('Administrator opened and filtered the inbox. Farmer skipped and replayed onboarding, submitted feedback, and retained sound preferences.')
            print('Public and workspace header widths matched at 320, 360, 390, 740, 820, 1150 and 1600 pixels.')
            print('Recognition fixture delivered words to editable review. The report retained the manual edit.')
    finally: server.terminate()
