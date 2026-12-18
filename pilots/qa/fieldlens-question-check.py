"""Exercise the independent question review with synthetic analytics and a narrow browser window."""
import os, runpy, subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3107'
qa['handle'].__globals__['HOST'] = host
base = '/api/fieldlens/question-review'
state = dict(enabled=True,exists=False,resolution=None)
people = [dict(id='one',full_name='Reviewer A'),dict(id='two',full_name='Reviewer B')]
note = 'Small brown spots appeared on the lower rice leaves this week.'
votes, errors, writes = {}, [], []

def handle(route,actor):
    role = 'technician' if actor in ('one','two') else actor
    admin = role=='administrator'
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api/incidents':
        return route.fulfill(json=dict(incidents=[],page=1,pages=1,total=0,fieldlensQuestionReview=state['enabled']))
    if path == '/api/technicians':
        return route.fulfill(json=dict(technicians=people))
    if not path.startswith(base):
        return qa['handle'](route,qa['ACTORS'][role])
    assert role!='farmer' and state['enabled']
    resolution = state['resolution']
    if req.method=='PUT':
        body=req.post_data_json
        writes.append(body)
        if path==base:
            assert admin and body==dict(action='approve',approved=True,order=30,subject=72,
                lang='en',one='one',two='two',note=note)
            state['exists']=True
        elif admin and body['action']=='resolve':
            assert len(votes)==2 and body==dict(action='resolve',choice='spots')
            state['resolution']=body['choice']
        elif admin:
            assert body==dict(action='erase',received=2,resolution='spots')
            state['exists']=False
        else:
            assert actor not in votes and body==dict(action='label',choice='spots' if actor=='one' else 'none')
            votes[actor]=body['choice']
        return route.fulfill(json=dict(ok=True))
    row=dict(id='sample',lang='en')
    if path!=base:
        assert path==base+'/sample' and state['exists']
        if admin:
            row.update(order=30,subject=72,one='Reviewer A',two='Reviewer B',received=len(votes),resolution=resolution)
            if len(votes)==2: row.update(first=votes['one'],second=votes['two'])
        return route.fulfill(json=dict(**row,note=note))
    if not admin:
        return route.fulfill(json=dict(items=[row] if state['exists'] and actor not in votes else []))
    paired = len(votes)==2 and state['exists']
    row.update(order=30,state='resolved' if resolution else 'disputed' if paired else 'waiting')
    total=29+int(state['exists'])
    summary=dict(total=total,subjects=total,pending=int(state['exists'] and not paired),
        agreements=24,paired=29+int(paired),unresolved=int(paired and not resolution),
        evaluation=dict(train=24,test=6,fixed=1,current=3,candidate=4) if paired and resolution else None)
    return route.fulfill(json=dict(items=[row] if state['exists'] else [],summary=summary))

def exercise(browser):
    def page(actor):
        role='technician' if actor in ('one','two') else actor
        context=browser.new_context(viewport={'width':360,'height':800},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,actor))
        p=context.new_page()
        p.set_default_timeout(12000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(host+'/'+role+'/reports')
        p.locator('#case-list').wait_for()
        panel=p.locator('#question-review')
        if role!='farmer' and state['enabled']:
            panel.locator('summary').click()
            action(panel,'practice').wait_for()
        return p,panel
    def action(panel,key):
        return panel.locator('[data-qr-action="'+key+'"]')
    def field(panel,key):
        return panel.locator('[data-qr-field="'+key+'"]')
    def fits(panel):
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1')
    def shot(p,panel,name):
        if os.getenv('CROPWATCH_QUESTION_PREVIEW'):
            p.set_viewport_size({'width':1280,'height':1100})
            p.evaluate('document.fonts.ready')
            panel.screenshot(path=str(Path(os.environ['CROPWATCH_QUESTION_PREVIEW'])/(name+'.png')))
            p.set_viewport_size({'width':360,'height':800})
    expect(page('farmer')[1]).to_have_count(0)
    p,a=page('administrator')
    action(a,'new').click()
    fits(a)
    field(a,'order').fill('30')
    field(a,'subject').fill('72')
    field(a,'one').select_option('one')
    field(a,'two').select_option('two')
    field(a,'note').fill('Avoid this email ab@example.com')
    action(a,'preview').click()
    expect(a.locator('[role=alert]')).to_be_visible()
    field(a,'note').fill(note)
    action(a,'preview').click()
    expect(a).to_contain_text(note)
    action(a,'edit').click()
    expect(field(a,'note')).to_have_value(note)
    action(a,'preview').click()
    action(a,'approve').click()
    action(a,'open').wait_for()
    assert len(writes)==1
    for actor in ('one','two'):
        t,b=page(actor)
        action(b,'practice').click()
        b.locator('[data-qr-choice=none]').click()
        action(b,'submit').click()
        assert len(writes)==(1 if actor=='one' else 2)
        action(b,'open').click()
        expect(b).to_contain_text(note)
        expect(b).not_to_contain_text('Reviewer A')
        expect(b.locator('[data-qr-choice]')).to_have_count(6)
        expect(action(b,'submit')).to_be_disabled()
        for lang,label in [('fil','Hiwalay'),('ceb','Bulag'),('en','Independent')]:
            t.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)",lang)
            expect(b.locator('summary')).to_contain_text(label)
            fits(b)
        choice='spots' if actor=='one' else 'none'
        b.locator('[data-qr-choice='+choice+']').click()
        expect(b.locator('[aria-pressed=true]')).to_have_count(1)
        if actor=='one': shot(t,b,'technician')
        action(b,'submit').click()
        expect(action(b,'practice')).to_be_visible()
        expect(action(b,'open')).to_have_count(0)
        action(a,'refresh').click()
        action(a,'open').click()
        expect(a).to_contain_text(note)
        if actor=='one':
            expect(a).to_contain_text('1 / 2')
            expect(a.locator('[data-qr-choice]')).to_have_count(0)
            action(a,'back').click()
    expect(action(a,'submit')).to_be_disabled()
    fits(a)
    shot(p,a,'decision')
    a.locator('[data-qr-choice=spots]').click()
    action(a,'submit').click()
    expect(a).to_contain_text('4 / 6 (66.7%)')
    expect(a.locator('meter')).to_have_count(3)
    fits(a)
    shot(p,a,'results')
    p.emulate_media(media='print')
    expect(a).to_be_hidden()
    p.emulate_media(media='screen')
    action(a,'open').click()
    expect(a.locator('[data-qr-choice]')).to_have_count(0)
    action(a,'askErase').click()
    action(a,'cancelErase').click()
    action(a,'askErase').click()
    action(a,'erase').click()
    action(a,'new').wait_for()
    assert not state['exists'] and len(writes)==5
    expect(a.locator('meter')).to_have_count(0)
    state['enabled']=False
    expect(page('one')[1]).to_be_hidden()
    assert not errors,errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3107'},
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
    print('Independent question approval, blinded labeling, languages, resolution, scoring, erasure and role checks passed.')
