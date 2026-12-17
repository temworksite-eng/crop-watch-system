"""Exercise Phase 13 screens with synthetic records and three role sessions."""
import os, runpy, subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
qa['STATE'].update(assigned=True, status='Under Investigation')
host = qa['HOST']
case = '/incidents/' + qa['CASE']
draft = '00000000-0000-4000-8000-000000000012'
study = '/api/fieldlens/study'
trial = '00000000-0000-4000-8000-000000000016'
state = dict(entry={}, done=False, failed=False)
errors = []

def handle(route, role):
    request = route.request
    path = urlsplit(request.url).path
    body = request.post_data_json if request.method == 'PUT' else {}
    action = body.get('action')
    if path == '/api/barangays':
        return route.fulfill(json=dict(fieldlensStudy=True, barangays=[], submissionKey=draft))
    if path == study + '/drafts/' + draft:
        assert role == 'farmer'
        if action == 'join':
            assert body == dict(action='join', lang='en', protocol='rice-v1')
            state['entry'] = dict(trial=trial, question=None)
        if action == 'show':
            assert body == dict(action='show', lang='en', trial=trial, topic='spots', detail='short')
            state['entry']['question'] = 'spots'
            if not state['failed']:
                state['failed'] = True
                return route.fulfill(status=503, json={'error':'Temporary failure'})
        return route.fulfill(json=state['entry'])
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['incident']['crop'] = 'Rice'
        data['fieldlens'] = dict(enabled=True, views=[], study=role=='technician')
        return route.fulfill(json=data)
    if path == '/api' + case + '/study':
        assert role == 'technician'
        if action:
            assert body == dict(action='review', trial=trial, assignment=qa['STAMP'], outcome='missing', best='holes')
            state['done'] = True
        return route.fulfill(json=dict(done=True) if state['done'] else dict(trial=trial,assignment=qa['STAMP']))
    if path == '/api/incidents':
        return route.fulfill(json=dict(fieldlensStudy=True,incidents=[],page=1,pages=1,total=0))
    if path == study:
        if role == 'administrator':
            sample = dict(farmers=12, starts=14, submitted=12, seconds=99, reviewed=10, prompted=10, agreed=7, fallback=2, mandatory=2)
            result = dict(lang='all',fixed=dict(**sample,missing=5),model=dict(**sample,missing=4),
                          change=dict(reduction=20,completion=0,seconds=0))
            return route.fulfill(json=dict(groups=[result],evaluation=None))
        if action == 'withdraw':
            state['entry'] = {}
        return route.fulfill(json={'count':int(bool(state['entry']))})
    return qa['handle'](route,qa['ACTORS'][role])

def exercise(browser):
    def page(role, url):
        actor = qa['ACTORS'][role]
        context = browser.new_context(viewport={'width':360,'height':840},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,role))
        p = context.new_page()
        p.set_default_timeout(7500)
        p.on('pageerror',lambda e:errors.append(str(e)))
        if role=='farmer':
            p.add_init_script("""sessionStorage.setItem('cropwatch:draft:%s',JSON.stringify({
              id:'%s',values:{crop:'Rice',province_code:'1630400000',municipality_code:'1630400000',barangay_name:'Ampayon'}
            }))""" % (actor['id'],draft))
        p.goto(host+url)
        return p

    def fits(p):
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), p.url

    farmer = page('farmer','/farmer/report')
    farmer.locator('#step-next').click()
    panel = farmer.locator('[data-study]')
    expect(panel.locator('[data-do=join]')).to_be_hidden()
    panel.locator('summary').click()
    panel.locator('[data-do=join]').click()
    expect(panel.locator('[data-do=show]')).to_be_disabled()
    farmer.locator('#description').fill('Small brown spots on rice leaves')
    expect(farmer.locator('[data-fieldlens]')).to_be_hidden()
    panel.locator('[data-do=show]').click()
    panel.locator('[data-do=retry]').click()
    expect(farmer.locator('[data-fieldlens] strong')).to_contain_text('marks')
    farmer.locator('#fieldlens-answer').fill('On young leaves')
    farmer.locator('[data-fieldlens] button').click()
    expect(farmer.locator('[data-fieldlens]')).to_be_hidden()
    assert 'On young leaves' in farmer.locator('#description').input_value()
    fits(farmer)
    tech = page('technician',case)
    review = tech.locator('#case-study')
    expect(review.locator('button')).to_be_disabled()
    review.locator('[data-choice=outcome]').select_option('missing')
    review.locator('[data-choice=best]').select_option('holes')
    tech.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('fil')")
    expect(review).to_contain_text('unang pagsusuri')
    expect(review.locator('[data-choice=best]')).to_have_value('holes')
    tech.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('en')")
    fits(tech)
    review.locator('button').click()
    expect(review).to_contain_text('First review recorded')
    admin = page('administrator','/administrator/reports')
    center = admin.locator('#study-center')
    center.locator('summary').click()
    expect(center).to_contain_text('4 / 10 (40.0%)')
    admin.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('ceb')")
    expect(center).to_contain_text('Pagtuon sa pangutana sa humay')
    fits(admin)
    farmer.goto(host+'/farmer/reports')
    center = farmer.locator('#study-center')
    center.locator('summary').click()
    center.locator('[data-do=erase]').click()
    assert state['entry']
    center.locator('[data-do=withdraw]').click()
    expect(center).to_contain_text('including drafts · 0')
    assert state['done'] and not state['entry'] and not errors, errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3092'},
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
    print('Rice study, recovery after lost response, technician review, admin metrics and withdrawal passed.')
