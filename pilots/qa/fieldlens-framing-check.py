"""Exercise the repeat-photo pilot screens with synthetic records and three role sessions."""
import os, runpy, subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
qa['STATE'].update(assigned=True, status='Under Investigation')
host = 'http://127.0.0.1:3097'
qa['handle'].__globals__['HOST'] = host
case = '/incidents/' + qa['CASE']
camera = runpy.run_path(str(Path(__file__).with_name('fieldlens-check.py')))['CAMERA']
camera = camera.replace("'#386a39'", "['#386a39','#346b4e','#684629'][cameraRequests%3]")
trial = '00000000-0000-4000-8000-000000000016'
expiry = (datetime.now(timezone.utc)+timedelta(days=7)).isoformat()
state = dict(entry={'state':'ready'}, attempts=0, images=[], reviewed=False, released=False)
errors = []

def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['fieldlens'] = dict(enabled=True, views=[], framing=role!='administrator')
        return route.fulfill(json=data)
    if path == '/api/incidents':
        return route.fulfill(json=dict(fieldlensFraming=role!='farmer',incidents=[],page=1,pages=1,total=0))
    if path == '/api/fieldlens/framing':
        if role == 'technician':
            return route.fulfill(json=dict(items=[dict(id=qa['CASE'],ref='CW-Framing',expires=expiry)]))
        assert role == 'administrator'
        if not state['released']:
            return route.fulfill(json={'pending': True})
        return route.fulfill(json=dict(pairs=6,farmers=5,both=2,neither=1,deltaMs=-500,
                                  ordinary=dict(aligned=2,yes=3,unsure=1,ms=4600),guided=dict(aligned=4,yes=4,unsure=0,ms=4000)))
    if path == '/api' + case + '/framing':
        body = req.post_data_json if req.method == 'PUT' else {}
        if role == 'technician':
            if req.method == 'PUT':
                assert body == dict(action='rate',trial=trial,a='yes',b='unsure')
                state['reviewed'] = True
                state['entry']['state'] = 'done'
                return route.fulfill(json={'state':'done'})
            return route.fulfill(json=dict(state='review',images=state['images'],trial=trial,expires=expiry))
        assert role == 'farmer'
        if body.get('action') == 'start':
            assert body == dict(action='start',protocol='framing-v1')
            state['entry'] = dict(state='capture',trial=trial,guidedFirst=True)
        if body.get('action') == 'withdraw':
            assert body == dict(action='withdraw',trial=trial)
            state['entry'] = {'state':'ready'}
        if req.method == 'POST':
            import re
            fields = dict(re.findall(r'name="(\w+)"\r\n\r\n([^\r]+)',req.post_data))
            assert set(fields) == {'trial','ordinary','guided','referencePhoto','ordinaryPhoto','guidedPhoto'}
            assert fields['trial'] == trial and min(int(fields[k]) for k in ('ordinary','guided')) > 0
            photos = [fields[k+'Photo'] for k in ('reference','guided','ordinary')]
            assert len(set(photos)) == 3 and all(x.startswith('/9j/') for x in photos)
            state['attempts'] += 1
            if state['attempts'] == 1:
                state['images'] = photos
                return route.fulfill(status=503,json={'error':'retry'})
            assert photos == state['images']
            state['entry'] = dict(state='waiting',aligned=True,trial=trial,expires=expiry)
        return route.fulfill(json=state['entry'])
    return qa['handle'](route,qa['ACTORS'][role])

def exercise(browser):
    def page(role,url):
        context = browser.new_context(viewport={'width':360,'height':840},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,role))
        p = context.new_page()
        p.set_default_timeout(7500)
        p.on('pageerror',lambda e:errors.append(str(e)))
        if role == 'farmer':
            p.add_init_script(camera)
        p.goto(host+url)
        return p

    def fits(p):
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), p.url

    def capture(p,panel,guided):
        panel.locator('[data-frame=take]').click()
        dialog = p.locator('dialog.camera-capture')
        expect(dialog.locator('[data-gallery]')).to_be_hidden()
        if guided:
            expect(dialog.locator('[data-tracking]')).to_have_text('Marker aligned.')
        else:
            expect(dialog.locator('[data-guide]')).to_be_hidden()
        dialog.locator('[data-capture]').click()
        dialog.locator('[data-keep]').click()
        expect(dialog).to_have_count(0)
        assert p.evaluate('!fakeCamera.active')

    farmer = page('farmer',case)
    panel = farmer.locator('#case-framing')
    expect(panel.locator('[data-frame=start]')).to_be_hidden()
    panel.locator('summary').first.click()
    panel.locator('[data-frame=start]').click()
    for i,guided in enumerate([False,True,False]):
        capture(farmer,panel,guided)
        expect(panel.locator('figure')).to_have_count(i+1)
    assert not state['attempts']
    fits(farmer)
    panel.locator('[data-frame=submit]').click()
    expect(panel.locator('[role=alert]')).to_be_visible()
    panel.locator('[data-frame=submit]').click()
    expect(panel).to_contain_text('Sent for review')
    assert state['attempts'] == 2
    expect(panel.locator('figure')).to_have_count(0)
    tech = page('technician','/technician/reports')
    queue = tech.locator('#framing-center')
    queue.locator('summary').click()
    queue.locator('a').click()
    review = tech.locator('#case-framing')
    expect(review.locator('figure img')).to_have_count(4)
    assert 'guided' not in review.inner_text().lower() and 'ordinary' not in review.inner_text().lower()
    review.locator('[data-frame=size]').click()
    expect(review.locator('.frame-large')).to_have_count(2)
    fits(tech)
    review.locator('[data-rating=a]').select_option('yes')
    expect(review.locator('[data-frame=rate]')).to_be_disabled()
    tech.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('fil')")
    expect(review.locator('[data-rating=a]')).to_have_value('yes')
    review.locator('[data-rating=b]').select_option('unsure')
    fits(tech)
    review.locator('[data-frame=rate]').click()
    expect(review.locator('figure')).to_have_count(0)
    assert state['reviewed']
    admin = page('administrator','/administrator/reports')
    center = admin.locator('#framing-center')
    center.locator('summary').click()
    expect(center).to_contain_text('5 different farmers')
    state['released'] = True
    center.locator('[data-frame=refresh]').click()
    expect(center).to_contain_text('4 / 6 (66.7%)')
    expect(center).to_contain_text('-0.5 s')
    admin.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('ceb')")
    expect(center).to_contain_text('Resulta sa pagkuha')
    fits(admin)
    panel.locator('[data-frame=refresh]').click()
    expect(panel).to_contain_text('Review saved')
    panel.locator('[data-frame=ask]').click()
    assert state['entry']['state'] == 'done'
    panel.locator('[data-frame=withdraw]').click()
    expect(panel.locator('[data-frame=withdraw]')).to_have_count(0)
    assert state['entry']['state'] == 'ready' and not errors, errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3097'},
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
    print('Repeat-photo camera modes, retry, masked review, results and withdrawal passed.')
