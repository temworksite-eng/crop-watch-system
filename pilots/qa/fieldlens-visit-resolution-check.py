"""Test follow-up after feedback on the case page with synthetic appointments."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3126'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
visit = dict(active=True, revision=3, day='2027-01-01', today='2027-01-01', state='completed', preferred=None)
stamp = '2027-01-01T01:00:00Z'
feedback = dict(day=visit['day'], visitRevision=3, revision=2, response='follow_up',
                acknowledged=stamp, submitted=stamp, resolutionEnabled=True)
plan = dict(day=visit['day'], visitRevision=3, feedbackRevision=2, revision=0,
            today=visit['today'], updated=stamp, step=None, due=None, stage='open')
flags = dict(error=None)
errors, writes, reads = [], [], []


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case + '/visit/feedback':
        assert req.method == 'GET'
        return route.fulfill(json=feedback)
    if path == '/api' + case + '/visit/resolution':
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        if req.method == 'GET':
            reads.append(role)
        else:
            assert req.method == 'PUT'
            body = req.post_data_json
            action = body['action']
            assert role == ('technician' if action in ('plan', 'report') else 'farmer')
            assert body['feedbackRevision'] == 2 and body['visitRevision'] == 3
            assert body['revision'] == plan['revision']
            writes.append(action)
            if action == 'plan':
                plan.update(step=body['step'], due=body['due'])
            plan.update(revision=plan['revision'] + 1, stage={
                'plan': 'planned', 'report': 'reported', 'resolve': 'resolved', 'reopen': 'reopened'}[action])
        return route.fulfill(json=plan)
    if path == '/api/incidents':
        return route.fulfill(json=dict(incidents=[qa['case_record'](role)['incident']], fieldlensVisits=True,
                                       page=1, pages=1, total=1))
    if path == '/api/fieldlens/visits':
        counts = {key: int(key in ('all', 'completed')) for key in (
            'all', 'proposed', 'confirmed', 'requested', 'overdue', 'cancelled', 'inactive', 'completed')}
        item = dict(id=qa['CASE'], ref=qa['REFERENCE'], crop='Corn', day=visit['day'], state='completed',
                    visitResolution=plan, visitFeedback=dict(response=feedback['response'], seen=bool(feedback['acknowledged'])))
        return route.fulfill(json=dict(items=[item], page=1, total=1, counts=counts, feedbackPending=0, resolutionCount=1, resolutionLate=0))
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['incident'].update(crop='Corn')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['fieldlens'] = dict(enabled=True, visits=True, visitGuide=True, visitTime=True, visitCheckin=True, visitFeedback=True, views=[])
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
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        size = page.viewport_size
        page.set_viewport_size({'width': size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'resolution-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    page, box = open_report(browser, 'technician', 360)
    expect(box).to_contain_text('Waiting for a plan')
    send = box.locator('[data-resolution=plan]')
    expect(send).to_be_disabled()
    for lang, label in [('fil', 'Ibahagi ang plano'), ('ceb', 'Ipaambit ang plano'), ('en', 'Share plan')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(label)
    box.locator('[data-step=contact]').click()
    expect(send).to_be_disabled()
    expect(box.locator('[data-deadline] option')).to_have_count(32)
    box.locator('[data-deadline]').select_option('2027-01-02')
    preview(page, 'technician')
    send.click()
    page.locator('dialog [value=cancel]').click()
    assert not writes
    send.click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Step planned')
    expect(box).to_contain_text('Jan 2, 2027')
    report = box.locator('[data-resolution=report]')
    box.locator('[data-step=review]').click()
    expect(report).to_be_disabled()
    box.locator('[data-step=review]').click()
    flags['error'] = 409
    report.click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Feedback changed')
    flags['error'] = None
    box.locator('[data-feedback=refresh]').click()
    report.click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Awaiting farmer confirmation')
    expect(box.locator('[data-resolution=resolve]')).to_have_count(0)
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text('Awaiting farmer confirmation')
    expect(box.locator('button')).to_have_count(1)
    preview(page, 'administrator')
    page.goto(host + '/administrator/reports')
    schedule = page.locator('#visit-schedule')
    schedule.locator('summary').click()
    pending = schedule.locator('[data-filter=resolution]')
    expect(pending).to_contain_text('Open follow-ups (1)')
    with page.expect_request('**/api/fieldlens/visits?filter=resolution&page=1'):
        pending.click()
    expect(pending).to_have_attribute('aria-pressed', 'true')
    row = schedule.locator('.visit-row')
    expect(row).to_contain_text('Awaiting farmer confirmation')
    row.click()
    expect(page.locator('[data-visit-feedback]')).to_contain_text('Awaiting farmer confirmation')
    page.context.close()

    page, box = open_report(browser, 'farmer')
    expect(box).to_contain_text('Awaiting farmer confirmation')
    preview(page, 'farmer')
    box.locator('[data-feedback=wrong_date]').click()
    expect(box.locator('[data-resolution=resolve]')).to_be_disabled()
    box.locator('[data-feedback=wrong_date]').click()
    box.locator('[data-resolution=resolve]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Farmer confirmed resolution')
    box.locator('[data-resolution=reopen]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Farmer needs more help')
    expect(page.locator('.visit-day').first).to_contain_text('Visit completed')
    flags['error'] = 503
    box.locator('[data-feedback=refresh]').click()
    expect(box).to_contain_text('Follow-up unavailable')
    expect(box.locator('[data-feedback=withdraw]')).to_be_enabled()
    flags['error'] = 404
    box.locator('[data-feedback=refresh]').click()
    expect(box).to_contain_text('Technician acknowledged')
    expect(box.locator('[data-resolution]')).to_have_count(0)
    page.context.close()
    count = len(reads)
    feedback['resolutionEnabled'] = False
    flags['error'] = None
    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('Technician acknowledged')
    expect(box.locator('[data-resolution]')).to_have_count(0)
    page.context.close()
    assert count == len(reads)
    assert writes == ['plan', 'report', 'resolve', 'reopen']
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3126'},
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
    print('Visit follow-up plan, review, queue, confirmation, reopening, roles, languages, conflict and rollback passed.')
