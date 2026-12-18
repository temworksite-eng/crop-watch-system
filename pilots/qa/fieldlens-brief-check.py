"""Check the case brief against fictional records and the normal case page."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3114'
qa['handle'].__globals__['HOST'] = host
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
waiting, active = 'Needs More Information', 'Under Investigation'
qa['STATE'].update(assigned=True, status=active)
request = dict(id='00000000-0000-4000-8000-000000000061', actor_id=actors['technician']['id'],
               actor_role='technician', actor_name='QA Technician', action_type='request_info', visibility='farmer',
               message='When did the spots first appear? How many rows are affected? Please send a new photo.',
               status_before=active, status_after=waiting, created_at='2026-12-15T01:00:00Z')
reply = dict(id='00000000-0000-4000-8000-000000000062', actor_id=actors['farmer']['id'],
             actor_role='farmer', actor_name='QA Farmer', action_type='clarify', visibility='farmer',
             message='Three rows near the irrigation canal. The other rows still look green.',
             status_before=waiting, status_after=active, created_at='2026-12-16T03:00:00Z')
visit = dict(day='2026-12-21', today='2026-12-18', preferred=None, state='confirmed', active=True, revision=1)
errors = []


def handle(route, state):
    path = urlsplit(route.request.url).path
    if route.request.method != 'GET' and path != '/api/account/language':
        errors.append((route.request.method, path))
        return route.abort()
    if path == '/api' + case:
        data = qa['case_record']('technician')
        data['incident'].update(crop=state.get('crop', 'Corn'), observed_on='2026-12-14',
                                description='Small yellow spots on the lower leaves. The stalks still look healthy.')
        data['assignment'] = dict(technician_id=state.get('owner', actors['technician']['id']),
                                  technician_name='QA Technician', administrator_name='Office',
                                  assigned_by=actors['administrator']['id'], assigned_at=qa['STAMP'])
        data['actions'] = [reply, request]
        data['history'].append(dict(from_status=waiting, to_status=active, actor_role='farmer',
                                    changed_by=actors['farmer']['id'], created_at='2026-12-14T04:00:00Z',
                                    remarks='Near the gate <img src=x onerror=alert(1)>'))
        if state.get('pending'):
            data['incident']['status'] = waiting
            data['actions'].insert(0, dict(request, id='00000000-0000-4000-8000-000000000063',
                                           created_at='2026-12-17T03:00:00Z', message='When did this start?'))
        data['fieldlens'] = dict(enabled=True, caseBrief=state.get('enabled', True), visits=True, coach=True,
                                 replies=True, replyAssistant=True,
                                 views=[dict(ref='photos/'+qa['PHOTO'], reply=False, created_at=qa['STAMP'])])
        return route.fulfill(json=data)
    if path == '/api' + case + '/visit':
        state['reads'] += 1
        if state.get('error'):
            return route.fulfill(status=503, json={'error': 'unavailable'})
        return route.fulfill(json={'visit': state['visit']})
    return qa['handle'](route, actors['technician'])


def check(browser, width, name):
    ctx = browser.new_context(viewport={'width': width, 'height': 860}, reduced_motion='reduce',
                              service_workers='block')
    state = dict(visit=visit, reads=0)
    ctx.route('**/*', lambda route: handle(route, state))
    page = ctx.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(20000)
    page.goto(host + case)
    panel = page.locator('.case-brief')
    expect(panel).to_contain_text('Visit confirmed')
    assert state['reads'] == 1
    expect(panel.locator('.brief-focus b')).to_have_text(['When it started', 'New reply photo'])
    expect(panel.locator('.brief-records').first.locator('article')).to_have_count(3)
    expect(panel.locator('.brief-records').first).to_contain_text('1 photo')
    expect(panel.locator('.brief-records').first).to_contain_text('No photos')
    expect(panel).not_to_contain_text(qa['INTERNAL'])
    expect(panel.locator('img')).to_have_count(0)
    expect(panel.locator('form, input, textarea')).to_have_count(0)
    assert panel.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_BRIEF_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 1850})
        page.evaluate('document.fonts.ready')
        panel.screenshot(path=Path(os.environ['CROPWATCH_BRIEF_PREVIEW']) / f'brief-{name}.png')
        page.set_viewport_size({'width': width, 'height': 860})
    editor = page.locator('details:has(> .action-editor > form[data-action=request_info])')
    if not editor.evaluate('details => details.open'):
        editor.locator(':scope > summary').click()
    draft = page.locator('#request_info-message')
    draft.fill('Keep this unsent request.')
    panel.locator('details summary').click()
    expect(panel.locator('details')).to_contain_text('Near the gate <img')
    for source in ['case-report', 'action-'+request['id'], 'action-'+reply['id'], 'case-visit', 'history-1', 'case-actions']:
        panel.locator(f'a[href="#{source}"]').click()
        target = page.locator('#'+source)
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()
        expect(draft).to_have_value('Keep this unsent request.')
    for lang, title in [('fil', 'Buod ng kaso'), ('ceb', 'Sumaryo sa kaso'), ('en', 'Case brief')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(title)
        expect(panel).to_contain_text(reply['message'])
        expect(draft).to_have_value('Keep this unsent request.')
        assert panel.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    page.emulate_media(media='print')
    expect(panel).to_be_hidden()
    page.emulate_media(media='screen')
    if name == 'desktop':
        refresh = page.locator('#case-visit [data-refresh-visit]')
        state['visit'] = dict(visit, state='requested', preferred='2026-12-24')
        refresh.click()
        expect(panel).to_contain_text('New date requested')
        expect(panel).to_contain_text('Farmer’s preferred date')
        state['error'] = True
        refresh.click()
        expect(panel).to_contain_text('temporarily unavailable')
        expect(panel).not_to_contain_text('New date requested')
        state.update(error=False, visit=None)
        refresh.click()
        expect(panel.locator('[data-brief-visit]')).to_be_hidden()
        expect(panel.locator('a[href="#case-visit"]')).to_have_count(0)
        assert state['reads'] == 4
        state.update(pending=True, visit=visit)
        page.reload()
        expect(panel).to_contain_text('Waiting for the farmer')
        expect(panel.locator('.brief-records').first).not_to_contain_text(reply['message'])
        expect(panel.locator('.brief-focus b')).to_have_text(['When it started'])
        expect(panel.locator('a[href="#case-actions"]')).to_have_count(0)
        for changes in [dict(crop='Humay'), dict(crop='Corn', owner='different'),
                        dict(owner=actors['technician']['id'], enabled=False)]:
            state.update(changes)
            page.reload()
            page.locator('#case-actions').wait_for()
            expect(panel).to_have_count(0)
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3114'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local case test server exited.')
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
    print('Case brief source navigation, visit refresh, privacy, languages, desktop and phone passed.')
