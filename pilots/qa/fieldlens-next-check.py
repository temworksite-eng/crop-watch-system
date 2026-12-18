"""Exercise the farmer's normal case forms against fictional responses."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3115'
qa['handle'].__globals__['HOST'] = host
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
waiting, active = 'Needs More Information', 'Under Investigation'
question = 'When did you first notice the yellow spots? Please send a photo of the affected leaves.'
request = dict(id='00000000-0000-4000-8000-000000000071', actor_id=actors['technician']['id'],
               actor_role='technician', actor_name='QA Technician', action_type='request_info', visibility='farmer',
               message=question, status_before=active, status_after=waiting, created_at='2026-12-15T01:00:00Z')
reply = dict(id='00000000-0000-4000-8000-000000000072', actor_id=actors['farmer']['id'], actor_role='farmer',
             actor_name='QA Farmer', action_type='clarify', visibility='farmer', message='Yesterday morning.',
             status_before=waiting, status_after=active, created_at='2026-12-18T01:00:00Z')
today = '2026-12-18'
visit = dict(day='2026-12-21', today=today, preferred=None, state='proposed', active=True, revision=1)
task = dict(action='share', current=True, task='count', due=today, message='Check the same two rows near the canal.',
            revision=1, recorded='2026-12-15T01:00:00Z')
plan = dict(state='waiting', items=[task], today=today, due=today, active=True,
            assignment='2026-12-01T01:00:00Z', revision=1)
errors = []


def handle(route, state):
    req = route.request
    path = urlsplit(req.url).path
    if req.method == 'GET' and path == '/api'+case:
        qa['STATE'].update(status=active if state['sent'] else waiting, assigned=True)
        data = qa['case_record']('farmer')
        data['incident'].update(crop=state['crop'])
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['actions'] = ([reply] if state['sent'] else [])+[request]
        data['fieldlens'] = dict(enabled=True, nextSteps=state['enabled'], visits=True, recovery=True,
                                 replies=not state['sent'])
        return route.fulfill(json=data)
    if path in ('/api'+case+'/visit', '/api'+case+'/recovery'):
        key = path.split('/')[-1]
        if req.method == 'GET':
            state['reads'].append(key)
            if state.get('error') == key:
                return route.fulfill(status=503, json={'error': 'Unavailable'})
        else:
            assert req.method == 'PUT'
            if state.get('lost_save') and key == 'visit':
                assert req.post_data_json['action'] == 'reschedule'
                return route.fulfill(status=503, json={'error': 'Unable to confirm this change'})
            state['writes'].append(key)
            body = req.post_data_json
            if key == 'visit':
                assert body == dict(action='confirm', revision=1, day=None)
                state['visit'] = dict(visit, state='confirmed', revision=2)
            else:
                assert body['action'] == 'update' and body['message'] == 'No new spots.' and body['revision'] == 1
                update = dict(action='update', message=body['message'], current=True,
                              change='same', revision=2, recorded=reply['created_at'])
                state['recovery'] = dict(plan, state='review', items=[update, task], revision=2)
        return route.fulfill(json={'visit': state[key]} if key == 'visit' else state[key])
    if path == '/api'+case+'/actions':
        assert req.method == 'POST' and req.post_data_json['message'] == reply['message']
        assert req.post_data_json['action'] == 'clarify'
        state['writes'].append('clarify')
        state['sent'] = True
        return route.fulfill(json={'action_id': reply['id'], 'status': active})
    if req.method != 'GET' and path != '/api/account/language':
        errors.append((req.method, path))
        return route.abort()
    return qa['handle'](route, actors['farmer'])


def check(browser, width, name):
    ctx = browser.new_context(viewport={'width': width, 'height': 850}, reduced_motion='reduce',
                              service_workers='block')
    state = dict(crop='Corn', enabled=True, visit=visit, recovery=plan, sent=False, reads=[], writes=[])
    ctx.route('**/*', lambda route: handle(route, state))
    page = ctx.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(16000)
    page.goto(host+case)
    panel = page.locator('.farmer-next')
    expect(panel.locator('[data-kind=action]')).to_have_count(3)
    expect(panel).to_contain_text(question)
    expect(panel).to_contain_text(task['message'])
    expect(panel).not_to_contain_text(qa['INTERNAL'])
    expect(panel.locator('form,input,textarea')).to_have_count(0)
    expect(page.locator('[data-reply-guide=farmer]')).to_be_visible()
    assert sorted(state['reads']) == ['recovery', 'visit']
    if os.getenv('CROPWATCH_NEXT_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 1750})
        page.evaluate('document.fonts.ready')
        panel.screenshot(path=Path(os.environ['CROPWATCH_NEXT_PREVIEW']) / f'next-{name}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    field = page.locator('#clarify-message')
    field.fill(reply['message'])
    for lang, label in [('fil', 'Mga susunod mong hakbang'), ('ceb', 'Imong sunod nga mga lakang'),
                        ('en', 'Your next steps')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(label)
        expect(panel).to_contain_text(question)
        assert panel.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    page.emulate_media(media='print')
    expect(panel).to_be_hidden()
    page.emulate_media(media='screen')
    page.locator('#case-actions details.action-details > summary').first.click()
    for target in ['case-actions', 'case-recovery', 'case-visit']:
        panel.locator(f'a[href="#{target}"]').click()
        expect(page.locator('#'+target)).to_be_focused()
        expect(page.locator('#'+target)).to_be_in_viewport()
        expect(field).to_have_value(reply['message'])
    expect(field).to_be_visible()
    assert not state['writes']
    page.locator('#case-visit [data-visit-action=confirm]').click()
    expect(panel).to_contain_text('Visit confirmed')
    expect(panel.locator('[data-kind=action]')).to_have_count(2)
    root = page.locator('#case-recovery')
    root.locator('[data-recovery=update]').click()
    root.locator('[name=change]').select_option('same')
    root.locator('textarea').fill('No new spots.')
    root.locator('[type=submit]').click()
    page.locator('dialog [value=confirm]').click()
    expect(panel).to_contain_text('Update sent for review')
    expect(panel).not_to_contain_text(task['message'])
    expect(field).to_have_value(reply['message'])
    page.locator('form[data-action=clarify] button[type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('Your response was sent')
    expect(panel).to_contain_text('Update sent for review')
    expect(panel.locator('[data-kind=action]')).to_have_count(0)
    expect(panel).not_to_contain_text(question)
    assert state['writes'] == ['visit', 'recovery', 'clarify']
    if name == 'desktop':
        state['lost_save'] = True
        page.locator('#case-visit [data-visit-action=reschedule]').click()
        expect(panel.locator('[data-kind=error]')).to_have_count(1)
        expect(panel).not_to_contain_text('Visit confirmed')
        state['lost_save'] = False
        page.locator('#case-visit [data-refresh-visit]').click()
        expect(panel).to_contain_text('Visit confirmed')
        state['error'] = 'visit'
        page.locator('#case-visit [data-refresh-visit]').click()
        expect(panel.locator('[data-kind=error]')).to_have_count(1)
        expect(panel).not_to_contain_text('Visit confirmed')
        state.update(error=None, visit=dict(visit, state='requested', preferred='2026-12-24'))
        page.locator('#case-visit [data-refresh-visit]').click()
        expect(panel).to_contain_text('Your preferred date')
        expect(panel).not_to_contain_text('Dec 21')
        state.update(sent=False, recovery=dict(plan, items=[dict(task, message='<img src=x onerror=alert(1)>')]))
        page.reload()
        expect(panel).to_contain_text('<img src=x')
        expect(panel.locator('img')).to_have_count(0)
        for crop, enabled in [('Humay', True), ('Corn', False)]:
            state.update(crop=crop, enabled=enabled)
            page.reload()
            expect(page.locator('.status-guidance')).to_be_visible()
            expect(panel).to_have_count(0)
            expect(field).to_be_editable()
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3115'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local next steps test server exited.')
                try:
                    with urlopen(host+'/healthz', timeout=1):
                        break
                except OSError:
                    sleep(0.2)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'))
                try:
                    check(browser, 1370, 'desktop')
                    check(browser, 360, 'phone')
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Farmer next steps, visit confirmation, recovery update, reply drafts, access and language checks passed.')
