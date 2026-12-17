"""Exercise the photo-match study with synthetic analytics and a narrow browser window."""
import os, runpy, subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3106'
qa['handle'].__globals__['HOST'] = host
actors = qa['ACTORS']
base = '/api/incidents/'+qa['CASE']
state = dict(joined=False, searches=0, enabled=True, results=0)
qa['STATE'].update(assigned=True,status='Under Investigation')
errors, calls = [], []
cards = [dict(sign='spots',pair=True,reply=False),dict(sign='yellow',pair=False,reply=True)]

def handle(route,role):
    req = route.request
    path = urlsplit(req.url).path
    if path == base:
        data=qa['case_record'](role)
        tech=actors['technician']
        data['assignment']=dict(technician_id=tech['id'],technician_name=tech['full_name'],
            assigned_by=actors['administrator']['id'],administrator_name='Office',assigned_at=qa['STAMP'])
        data['fieldlens']=dict(enabled=True,comparison=True,matchStudy=state['enabled'],
            views=[dict(ref='photos/'+qa['PHOTO'],reply=False,created_at=qa['STAMP'])],review=None)
        return route.fulfill(json=data)
    if path == base+'/comparison':
        return route.fulfill(json=dict(allowed=req.method=='GET',revision=1))
    if path == base+'/match-study':
        calls.append(req.method)
        if role=='farmer':
            if req.method=='PUT':
                assert req.post_data_json==dict(allowed=not state['joined'],revision=int(state['joined']),comparisonRevision=1)
                state['joined']=not state['joined']
            return route.fulfill(json=dict(enabled=True,allowed=state['joined'],revision=int(state['joined']),comparisonRevision=1))
        assert role=='technician' and req.method=='POST'
        state['searches']+=1
        if state['searches']==1:
            return route.fulfill(json=dict(state='ready',cards=cards,key='opaque'))
        if state['searches']==2:
            return route.fulfill(json=dict(state='ready',cards=cards[:1],key='next'))
        return route.fulfill(json=dict(state='rated'))
    if path == base+'/match-study/ratings':
        assert role=='technician' and req.method=='PUT'
        if state['searches']==1:
            assert req.post_data_json==dict(key='opaque',votes=['yes','unsure'])
            return route.fulfill(status=409,json=dict(error='stale'))
        assert req.post_data_json==dict(key='next',votes=['no'])
        return route.fulfill(json=dict(state='rated'))
    if path == '/api/analytics':
        return route.fulfill(json=dict(days=90,counts={},timing={},reassignments=0,groups=[],geography=[],
            fieldlensMatchStudy=state['enabled']))
    if path == '/api/analytics/fieldlens/match-study':
        assert req.method=='GET' and role=='administrator'
        state['results']+=1
        if state['results']==1: return route.fulfill(json={'state':'small'})
        return route.fulfill(json=dict(state='results',paired=12,total=15,shared=4,both=5,aiOnly=3,recentOnly=2,neither=2))
    return qa['handle'](route,actors[role])

def exercise(browser):
    def page(role,analytics=False):
        context=browser.new_context(viewport={'width':360,'height':800},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,role))
        p=context.new_page()
        p.set_default_timeout(9000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(host+('/analytics' if analytics else '/incidents/'+qa['CASE']))
        p.locator('#analytics-out' if analytics else '#case-fieldlens, #case-comparison-permission').first.wait_for()
        panel=p.locator('[data-match-study]')
        if state['enabled'] and (not analytics or role=='administrator'):
            panel.locator('summary').click()
        return p,panel
    def action(panel,key):
        return panel.locator('[data-study-action="'+key+'"]')
    def fits(panel):
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1')
    def shot(p,panel,name):
        if os.getenv('CROPWATCH_MATCH_PREVIEW'):
            p.set_viewport_size({'width':1280,'height':1100})
            p.evaluate('document.fonts.ready')
            panel.screenshot(path=str(Path(os.environ['CROPWATCH_MATCH_PREVIEW'])/(name+'.png')))
    p,f=page('farmer')
    action(f,'consent').click()
    expect(f).to_contain_text('This report is in the study')
    action(f,'consent').click()
    expect(f).to_contain_text('Study off')
    fits(f)
    p.locator('[data-compare=permission]').click()
    expect(f.locator('.study-body')).to_be_empty()
    assert calls==['GET','PUT','PUT']
    p,t=page('technician')
    action(t,'example').click()
    expect(t).to_contain_text('Practice only')
    assert state['searches']==0
    t.locator('summary').click()
    expect(t.locator('.study-body')).to_be_empty()
    t.locator('summary').click()
    action(t,'refresh').click()
    expect(t).to_contain_text('Suggestion B')
    expect(t).not_to_contain_text('opaque')
    expect(action(t,'submit')).to_be_disabled()
    t.locator('[data-choice="0"][data-vote=yes]').click()
    for lang in ['fil','ceb','en']:
        p.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)",lang)
        expect(t.locator('[data-choice="0"][data-vote=yes]')).to_have_attribute('aria-pressed','true')
        fits(t)
    t.locator('[data-choice="1"][data-vote=unsure]').click()
    shot(p,t,'suggestions')
    action(t,'submit').click()
    expect(t).to_contain_text('changed')
    action(t,'refresh').click()
    expect(t).to_contain_text('One rating counts for both')
    t.locator('[data-vote=no]').click()
    action(t,'submit').click()
    expect(t).to_contain_text('Ratings saved')
    p,a=page('administrator',True)
    action(a,'example').click()
    expect(a).to_contain_text('Practice only')
    assert state['results']==0
    fits(a)
    shot(p,a,'results')
    action(a,'refresh').click()
    expect(a).to_contain_text('at least five')
    action(a,'refresh').click()
    expect(a).to_contain_text('8 / 12 (66.7%)')
    expect(a).to_contain_text('7 / 12 (58.3%)')
    p.emulate_media(media='print')
    expect(a).to_be_hidden()
    expect(page('technician',True)[1]).to_have_count(0)
    state['enabled']=False
    expect(page('farmer')[1]).to_have_count(0)
    assert not errors,errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3106'},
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
    print('Match permissions, blinded ratings, stale pairs, practice, summary, languages and role checks passed.')
