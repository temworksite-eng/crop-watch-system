"""Test post-visit feedback on the case page with synthetic appointments."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3125'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
visit = dict(active=True, revision=3, day='2027-01-01', today='2027-01-01', state='completed', preferred=None)
feedback = dict(day=visit['day'], visitRevision=3, revision=0, response=None, acknowledged=None, submitted=None)
stamp = '2027-01-01T01:00:00Z'
flags = dict(enabled=True, error=None)
errors, writes, reads = [], [], []


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case + '/visit/feedback':
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        if req.method == 'GET':
            reads.append(role)
        else:
            assert req.method == 'PUT' and role != 'administrator'
            body = req.post_data_json
            assert set(body) == {'action', 'visitRevision', 'revision'}
            assert body['visitRevision'] == 3 and body['revision'] == feedback['revision']
            action = body['action']
            writes.append((role, action))
            if role == 'technician':
                assert action == 'acknowledge'
                feedback.update(acknowledged=stamp)
            else:
                feedback.update(response=action, submitted=stamp, acknowledged=None)
            feedback['revision'] += 1
        return route.fulfill(json=feedback)
    if path == '/api/incidents':
        return route.fulfill(json=dict(incidents=[qa['case_record'](role)['incident']], fieldlensVisits=True,
                                       page=1, pages=1, total=1))
    if path == '/api/fieldlens/visits':
        counts = {key: int(key in ('all', 'completed')) for key in (
            'all', 'proposed', 'confirmed', 'requested', 'overdue', 'cancelled', 'inactive', 'completed')}
        item = dict(id=qa['CASE'], ref=qa['REFERENCE'], crop='Corn', day=visit['day'], state='completed',
                    visitFeedback=dict(response=feedback['response'], seen=bool(feedback['acknowledged'])))
        return route.fulfill(json=dict(items=[item], page=1, total=1, counts=counts, feedbackPending=1))
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['incident'].update(crop='Corn')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['fieldlens'] = dict(enabled=True, visits=True, visitGuide=True, visitTime=True, visitCheckin=True, visitFeedback=flags['enabled'], views=[])
        return route.fulfill(json=data)
    if path == '/api' + case + '/visit':
        return route.fulfill(json={'visit': visit})
    return qa['handle'](route, actors[role])


def open_report(browser, role, width=390):
    ctx = browser.new_context(viewport={'width': width, 'height': 900}, reduced_motion='reduce',
                              timezone_id='America/Los_Angeles', service_workers='block')
    ctx.route('**/*', lambda route: handle(route, role))
    page = ctx.new_page()
    page.set_default_timeout(18000)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(host + case + '#case-visit')
    expect(page.locator('[data-refresh-visit]')).to_be_visible()
    return page, page.locator('[data-visit-feedback]')


def preview(page, role):
    form = page.locator('#case-visit')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_FEEDBACK_PREVIEW'):
        size = page.viewport_size
        page.set_viewport_size({'width': size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_FEEDBACK_PREVIEW']) / f'feedback-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('No farmer feedback yet')
    expect(box.locator('[data-feedback=send]')).to_be_disabled()
    expect(page.locator('[data-visit-checkin]')).to_have_count(0)
    for lang, label in [('fil', 'Ipadala ang tugon'), ('ceb', 'Ipadala ang tubag'), ('en', 'Send feedback')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(label)
    box.locator('[data-feedback=follow_up]').click()
    preview(page, 'farmer')
    box.locator('[data-feedback=send]').click()
    page.locator('dialog [value=cancel]').click()
    assert not writes
    box.locator('[data-feedback=send]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Awaiting review')
    expect(box.locator('[data-feedback=acknowledge]')).to_have_count(0)
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text('Follow-up requested')
    expect(box.locator('button')).to_have_count(1)
    preview(page, 'administrator')
    page.goto(host + '/administrator/reports')
    schedule = page.locator('#visit-schedule')
    schedule.locator('summary').click()
    pending = schedule.locator('[data-filter=feedback]')
    expect(pending).to_contain_text('Awaiting review (1)')
    with page.expect_request('**/api/fieldlens/visits?filter=feedback&page=1'):
        pending.click()
    expect(pending).to_have_attribute('aria-pressed', 'true')
    row = schedule.locator('.visit-row')
    expect(row).to_contain_text('Follow-up requested')
    row.click()
    expect(page.locator('[data-visit-feedback]')).to_contain_text('Awaiting review')
    page.context.close()

    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('Follow-up requested')
    expect(box.locator('[data-feedback=withdraw]')).to_have_count(0)
    preview(page, 'technician')
    flags['error'] = 409
    box.locator('[data-feedback=acknowledge]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Feedback changed')
    flags['error'] = None
    box.locator('[data-feedback=refresh]').click()
    box.locator('[data-feedback=acknowledge]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Technician acknowledged')
    expect(box.locator('[data-feedback=acknowledge]')).to_have_count(0)
    page.context.close()

    page, box = open_report(browser, 'farmer')
    expect(box).to_contain_text('Technician acknowledged')
    box.locator('[data-feedback=wrong_date]').click()
    expect(box.locator('[data-feedback=withdraw]')).to_be_disabled()
    box.locator('[data-feedback=send]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Awaiting review')
    box.locator('[data-feedback=withdraw]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('No farmer feedback yet')
    expect(page.locator('.visit-day').first).to_contain_text('Visit completed')
    flags['error'] = 503
    box.locator('[data-feedback=refresh]').click()
    expect(box).to_contain_text('Could not load')
    flags['error'] = 404
    box.locator('[data-feedback=refresh]').click()
    expect(box).to_have_count(0)
    expect(page.locator('[data-refresh-visit]')).to_be_enabled()
    page.context.close()
    count = len(reads)
    flags.update(enabled=False, error=None)
    page, box = open_report(browser, 'technician')
    expect(box).to_have_count(0)
    page.context.close()
    visit.update(state='proposed')
    flags['enabled'] = True
    page, box = open_report(browser, 'farmer')
    expect(box).to_have_count(0)
    expect(page.locator('[data-visit-action=confirm]')).to_be_enabled()
    page.context.close()
    assert count == len(reads)
    assert writes == [('farmer', 'follow_up'), ('technician', 'acknowledge'),
                      ('farmer', 'wrong_date'), ('farmer', 'withdraw')]
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3125'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local feedback server exited.')
                try:
                    with urlopen(host+'/healthz', timeout=1):
                        break
                except OSError:
                    sleep(0.2)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'))
                try:
                    exercise(browser)
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Visit feedback, roles, pending list, acknowledgment, edits, withdrawal, conflict, languages and rollback passed.')
