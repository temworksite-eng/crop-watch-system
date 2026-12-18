"""Exercise the research dashboard with synthetic analytics and a narrow browser window."""
import json, os, runpy, subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3108'
qa['handle'].__globals__['HOST'] = host
base = '/api/analytics/fieldlens/research'
calls, errors = [], []
state = dict(enabled=True,small=True)
snapshot = json.loads(subprocess.check_output(['node','--input-type=module','-e',
    "import {researchExample} from './public/assets/fieldlens-research.js';console.log(JSON.stringify(researchExample(true)))"],
    cwd=qa['APP']))
snapshot.update(sample=False,asOf='2026-12-18T09:00:00Z')
snapshot['pilot']['data'] = dict(revision=0)
history = snapshot.pop('history')
history['rows'] = [{}] * history.pop('total')

def handle(route,role):
    req = route.request
    path = urlsplit(req.url).path
    if path=='/api/analytics':
        return route.fulfill(json=dict(days=90,counts={},timing={},reassignments=0,groups=[],geography=[],
            fieldlensResearch=state['enabled']))
    if path.startswith(base) or path=='/api/analytics/fieldlens/replay':
        assert role=='administrator' and state['enabled']
        calls.append(path)
        if path==base:
            assert req.method=='GET'
            if state['small']:
                return route.fulfill(json={**snapshot,'rice':dict(state='ok',data=dict(groups=[],evaluation=None)),
                    'matches':dict(state='ok',data=dict(state='small')),'framing':dict(state='unavailable'),
                    'labels':dict(state='off')})
            return route.fulfill(json=snapshot)
        if path==base+'/pilot':
            assert req.method=='PUT'
            assert req.post_data_json==dict(revision=0,target=48,retention=75,baseline=20)
            if calls.count(path)==1:
                return route.fulfill(status=503,json=dict(error='Retry'))
            plan = dict(req.post_data_json,revision=1,updated='2026-12-18T09:10:00Z')
            snapshot['pilot']['data']=plan
            return route.fulfill(json=plan)
        if path==base+'/export':
            assert req.method=='GET'
            return route.fulfill(json=dict(csv='metric,value'))
        assert req.method=='POST'
        assert req.post_data_json==dict(protocol='seasonal-v1',area='1630400000',confirmed=True,
            through=snapshot['replay']['data']['through'])
        return route.fulfill(json=history)
    return qa['handle'](route,qa['ACTORS'][role])

def exercise(browser):
    def page(role):
        context=browser.new_context(viewport={'width':360,'height':840},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,role))
        p=context.new_page()
        p.set_default_timeout(14000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(host+'/analytics')
        expect(p.locator('#analytics-out')).to_contain_text('Response and resolution')
        return p

    p=page('administrator')
    panel=p.locator('[data-research]')
    def button(action):
        return panel.locator('[data-rv="'+action+'"]')
    def choose(key):
        panel.locator('[data-study="'+key+'"]').click()
    def fits():
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    def shot(name):
        if os.getenv('CROPWATCH_RESEARCH_PREVIEW'):
            p.set_viewport_size({'width':1510,'height':1850})
            p.evaluate('document.fonts.ready')
            panel.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=str(Path(os.environ['CROPWATCH_RESEARCH_PREVIEW'])/(name+'.png')))
            p.set_viewport_size({'width':360,'height':840})

    assert not calls
    panel.locator('summary').click()
    expect(panel).to_contain_text('Awaiting evidence')
    expect(panel).to_contain_text('Unavailable')
    expect(button('export')).to_have_count(0)
    fits()
    button('pilot').click()
    expect(panel).to_contain_text('First reviews needed')
    expect(panel.locator('.rp-metric')).to_have_count(0)
    button('editPlan').click()
    button('previewPlan').click()
    expect(panel.locator('[role=alert]')).to_contain_text('20–1,000,000')
    for key,value in [('target','48'),('retention','75'),('baseline','20')]:
        panel.locator(f'[data-pilot-field="{key}"]').fill(value)
    fits()
    button('previewPlan').click()
    expect(panel).to_contain_text('Private preview')
    expect(panel.locator('.rp-plan')).to_contain_text('64')
    expect(panel.locator('.rp-plan')).to_contain_text('16%')
    assert calls==[base]
    button('savePlan').click()
    expect(panel.locator('[role=alert]')).to_contain_text('Save unconfirmed')
    button('savePlan').click()
    expect(panel).to_contain_text('Office plan saved')
    assert calls==[base,base+'/pilot',base+'/pilot']
    calls.clear()
    button('demo').click()
    expect(panel).to_contain_text('Fictional data')
    expect(panel).to_contain_text('10 / 40 (25.0%)')
    expect(button('export')).to_have_count(0)
    shot('questions')
    button('pilot').click()
    expect(panel).to_contain_text('32 / 40')
    expect(panel).to_contain_text('Pending reviews could change')
    expect(panel.locator('.rp-met')).to_have_count(3)
    expect(panel.locator('.rp-grid meter')).to_have_count(2)
    fits()
    shot('pilot')
    button('editPlan').click()
    panel.locator('[data-pilot-field=target]').fill('50')
    button('previewPlan').click()
    expect(panel.locator('.rp-plan')).to_contain_text('63')
    expect(button('savePlan')).to_have_count(0)
    button('discardPlan').click()
    expect(panel).to_contain_text('32 / 40')
    button('pilot').click()
    for lang,label in [('fil','Pagsusuri'),('ceb','Pagsusi'),('en','Research validation')]:
        p.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)",lang)
        expect(panel.locator('summary')).to_contain_text(label)
        for key in ['rice','framing','matches','labels','replay']:
            choose(key)
            fits()
            assert 'undefined' not in panel.inner_text()
            if key=='rice':
                button('pilot').click()
                expect(panel.locator('.rp-metric')).to_have_count(3)
                assert 'undefined' not in panel.inner_text()
                fits()
                button('editPlan').click()
                fits()
                button('discardPlan').click()
                button('pilot').click()
            else:
                expect(button('pilot')).to_have_count(0)
    assert calls==[]
    choose('labels')
    expect(panel).to_contain_text('26 / 32 (81.3%)')
    shot('agreement')
    choose('framing')
    expect(panel).to_contain_text('16 / 20 (80.0%)')
    choose('matches')
    expect(panel).to_contain_text('16 / 24 (66.7%)')
    state['small']=False
    button('refresh').click()
    expect(button('export')).to_be_visible()
    choose('rice')
    button('pilot').click()
    expect(panel).to_contain_text('32 / 48')
    expect(panel).to_contain_text('Office plan · v1')
    fits()
    choose('replay')
    button('areas').click()
    panel.locator('[data-rv-area]').select_option('1630400000')
    button('confirm').click()
    expect(panel).to_contain_text('office has permission')
    button('cancel').click()
    assert calls==[base]
    button('confirm').click()
    button('run').click()
    expect(button('clear')).to_be_visible()
    expect(panel).to_contain_text('Seasonal share')
    fits()
    choose('rice')
    choose('replay')
    expect(button('clear')).to_have_count(0)
    button('export').click()
    expect(panel).to_contain_text('private folder')
    with p.expect_download() as download:
        button('saveCsv').click()
    assert download.value.suggested_filename.startswith('cropwatch-research-')
    assert download.value.path().read_text()=='metric,value'
    assert calls==[base,'/api/analytics/fieldlens/replay',base+'/export']
    p.emulate_media(media='print')
    expect(panel).to_be_hidden()
    p.emulate_media(media='screen')
    p.locator('#analytics-days').select_option('30')
    expect(panel.locator('.rv-body')).to_be_empty()
    expect(page('technician').locator('[data-research]')).to_have_count(0)
    state['enabled']=False
    expect(page('administrator').locator('[data-research]')).to_have_count(0)
    assert not errors,errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3108'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(60):
                try:
                    if urlopen(host+'/healthz',timeout=1): break
                except OSError: sleep(.1)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser)
                browser.close()
        finally:
            server.terminate()
    print('Research dashboard, CSV download, private replay, narrow screens, three languages and roles passed.')
