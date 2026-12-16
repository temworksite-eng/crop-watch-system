"""Run the Phase 2 handoff in a browser with a disposable shared report and synthetic API responses."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import expect, sync_playwright

QA = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
HOST, APP, CASE, PHOTO, STAMP = (QA[key] for key in ('HOST','APP','CASE','PHOTO','STAMP'))
ACTORS, STATE = QA['ACTORS'], QA['STATE']
MEDIA = '00000000-0000-4000-8000-000000000035'
ACTION = '00000000-0000-4000-8000-000000000036'
BASE = '/api/incidents/' + CASE
STATE.update(assigned=True, status='Under Investigation', request=None, reply=None, review=None)
tech = ACTORS['technician']
errors = []


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == BASE:
        case = QA['case_record'](role)
        case['assignment'] = dict(technician_id=tech['id'], technician_name=tech['full_name'],
                                  assigned_by=ACTORS['administrator']['id'], administrator_name='Office', assigned_at=STAMP)
        case['incident']['description'] = 'Brown marks on rice.\nWhere on the leaf do you see the marks? Along the edge.'
        case['fieldlens'] = {'enabled': True}
        views = [dict(ref='photos/'+PHOTO, reply=False, created_at=STAMP)]
        if STATE['status'] == 'Needs More Information':
            case['history'][-1]['remarks'] = STATE['request']
        if STATE['reply']:
            case['actions'] = [dict(id=ACTION, action_type='clarify', message=STATE['reply'], created_at=STAMP,
                                    actor_name='Test farmer', visibility='farmer', status_after='Under Investigation')]
            case['attachments'] = [dict(id=MEDIA, action_id=ACTION, original_name='new.webp', content_type='image/webp',
                                        size_bytes=8000, created_at=STAMP)]
            views.append(dict(ref='media/'+MEDIA, reply=True, created_at=STAMP, actionId=ACTION))
        if role != 'farmer':
            case['fieldlens'].update(views=views, review=STATE['review'])
        return route.fulfill(json=case)
    if path == '/api/media/stage' and req.method == 'POST':
        assert role == 'farmer'
        return route.fulfill(status=201,json={'media':{'id':MEDIA}})
    if path == BASE+'/media/'+MEDIA:
        return route.fulfill(path=str(APP/'public/assets/davao-rice-small.webp'), content_type='image/webp')
    if path == BASE+'/actions':
        body = req.post_data_json
        if role == 'technician':
            assert body['action'] == 'request_info' and body['message'].endswith('both sides.')
            STATE.update(status='Needs More Information', request=body['message'])
        else:
            assert role == 'farmer' and body['action'] == 'clarify' and body['media_ids'] == [MEDIA]
            STATE.update(status='Under Investigation', reply=body['message'])
        return route.fulfill(json={'status':STATE['status']})
    if path == BASE+'/fieldlens':
        assert role == 'technician' and req.method == 'POST' and not STATE['review']
        body = req.post_data_json
        assert body == {'sign':'spots','views':['photos/'+PHOTO, 'media/'+MEDIA]}
        STATE.update(review={**body, 'created_at':STAMP,'reviewer':tech['full_name'],'reviewer_id':tech['id']})
        return route.fulfill(json={'review':STATE['review']})
    if path == '/api/analytics' and role == 'administrator':
        return route.fulfill(json=dict(counts={}, timing={}, groups=[], geography=[], reassignments=0,
            fieldlens=[dict(month='2026-11',area='Butuan',crop='Rice',sign='spots',total=5)]))
    return QA['handle'](route, ACTORS[role])


def exercise(browser):
    def open_case(role, width):
        context = browser.new_context(viewport={'width':width,'height':850}, reduced_motion='reduce',
                                      service_workers='block')
        context.route('**/*', lambda route: handle(route,role))
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(7500)
        page.goto(HOST+'/incidents/'+CASE)
        expect(page.locator('#farmer-replies')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        return page

    page = open_case('technician', 390)
    page.locator('[data-ask-view]').click()
    field = page.locator('#request_info-message')
    assert 'different angle' in field.input_value()
    field.fill(field.input_value()+' Show both sides.')
    page.locator('[data-ask-view]').click()
    assert field.input_value().endswith('both sides.')
    page.locator('form[data-action=request_info] [type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('clarification request')
    page.context.close()

    page = open_case('farmer', 390)
    expect(page.locator('#case-fieldlens')).to_have_count(0)
    expect(page.locator('blockquote')).to_contain_text('both sides.')
    reply = page.locator('form[data-action=clarify]')
    reply.locator('textarea').fill('Another view of the leaf <test>.')
    reply.locator('summary').click()
    expect(reply.get_by_role('button',name='Take a photo',exact=True)).to_be_visible()
    reply.locator('input[type=file]').set_input_files(str(APP/'public/assets/davao-rice-small.webp'))
    expect(reply.locator('[data-photo-hint]')).to_have_count(1)
    reply.locator('[type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('response was sent')
    page.context.close()

    page = open_case('technician', 320)
    panel = page.locator('#case-fieldlens')
    expect(panel.locator('.lens-answer')).to_contain_text('Along the edge.')
    expect(panel.locator('img')).to_have_count(2)
    expect(panel.locator('figcaption').last).to_contain_text('Another view')
    expect(panel.locator('test')).to_have_count(0)
    page.locator('[data-view="1"]').select_option('')
    expect(panel.locator('img')).to_have_count(1)
    page.locator('[data-view="1"]').select_option('media/'+MEDIA)
    panel.locator('[name=sign]').select_option('spots')
    if os.getenv('CROPWATCH_REVIEW_CAPTURE'):
        page.set_viewport_size({'width':430,'height':1500})
        panel.evaluate("el => el.scrollIntoView({block:'center'})")
        panel.screenshot(path=os.environ['CROPWATCH_REVIEW_CAPTURE'])
    panel.locator('[type=submit]').click()
    page.get_by_role('dialog').get_by_role('button',name='Cancel').click()
    assert STATE['review'] is None
    panel.locator('[type=submit]').click()
    page.get_by_role('dialog').get_by_role('button',name='Record photo review').click()
    expect(panel).to_contain_text('Review recorded')
    page.reload()
    expect(panel).to_contain_text('Leaf marks')
    expect(panel.locator('form')).to_have_count(0)
    assert STATE['status']=='Under Investigation'
    page.context.close()

    page = open_case('administrator', 1280)
    expect(page.locator('#case-fieldlens')).to_contain_text('Review recorded')
    expect(page.locator('#case-fieldlens form')).to_have_count(0)
    page.goto(HOST+'/analytics')
    expect(page.locator('#analytics-out')).to_contain_text('Butuan · Rice · Leaf marks')
    page.context.close()
    page = open_case('farmer', 390)
    expect(page.locator('#case-fieldlens')).to_have_count(0)
    assert 'Review recorded' not in page.locator('main').inner_text()
    page.context.close()
    assert not errors, errors


if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=APP,env={**os.environ,'PORT':'3092'},stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(60):
                try:
                    with urlopen(HOST+'/healthz',timeout=1):
                        break
                except OSError:
                    sleep(.1)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser)
                browser.close()
        finally:
            server.terminate()
    print('FieldLens photo request, farmer reply, comparison, staff review, admin counts and farmer isolation passed.')
