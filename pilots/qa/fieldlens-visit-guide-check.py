"""Verify Phase 31 on the real visit form using synthetic accounts and schedules."""
from datetime import date, timedelta
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3121'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
today = date(2026, 12, 30)
days = [dict(date=(today + timedelta(days=i)).isoformat(),
             confirmed=2 if i == 0 else 0, proposed=1 if i == 1 else 0) for i in range(31)]


def check(browser, role, width):
    farmer, admin = role == 'farmer', role == 'administrator'
    writes, reads, errors = [], [], []
    visit = dict(active=True, revision=2, day=str(today), today=str(today),
                 state='proposed' if farmer else 'requested', preferred=None if farmer else days[30]['date'])
    flags = dict(guide=True, error=None, revision=2)

    def route_api(route):
        req = route.request
        path = urlsplit(req.url).path
        if path == '/api' + case + '/visit' and req.method == 'PUT':
            writes.append(req.post_data_json)
            return route.fulfill(json=dict(visit=dict(visit, revision=3, state='requested' if farmer else 'proposed')))
        if req.method != 'GET' and path != '/api/account/language':
            errors.append(path)
            return route.abort()
        if path == '/api' + case:
            data = qa['case_record'](role)
            data['incident'].update(crop='Corn')
            data['assignment'] = dict(technician_id=actors['technician']['id'],
                                      technician_name='QA Technician', administrator_name='Office',
                                      assigned_by=actors['administrator']['id'], assigned_at=qa['STAMP'])
            data['fieldlens'] = dict(enabled=True, visits=True, visitGuide=flags['guide'], views=[])
            return route.fulfill(json=data)
        if path == '/api' + case + '/visit':
            return route.fulfill(json=dict(visit=visit))
        if path == '/api' + case + '/visit/dates':
            reads.append(path)
            if flags['error']:
                return route.fulfill(status=flags['error'], json={'error': 'Unavailable'})
            return route.fulfill(json=dict(role=role, days=days, revision=flags['revision'],
                                           today=str(today), asOf='2026-12-29T16:15:00Z'))
        return qa['handle'](route, actors[role])

    ctx = browser.new_context(viewport={'width': width, 'height': 900}, reduced_motion='reduce',
                              timezone_id='America/Los_Angeles', service_workers='block')
    ctx.route('**/*', route_api)
    page = ctx.new_page()
    page.set_default_timeout(20000)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(host + case + '#case-visit')
    box = page.locator('[data-visit-guide]')
    form = page.locator('#case-visit')
    select = form.locator('select')
    toggle = box.locator('[data-guide=toggle]')
    expect(toggle).to_be_visible()
    assert not reads
    flags['error'] = 503
    toggle.click()
    expect(box).to_contain_text('Could not compare dates')
    flags['error'] = None
    box.locator('[data-guide=refresh]').click()
    expect(box).to_contain_text('Assigned technician’s other visits' if admin else 'Your other visits')
    expect(box).to_contain_text('Fewest other visits')
    assert len(reads) == 2
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if admin:
        expect(form.locator('select,[data-visit-action]')).to_have_count(0)
        expect(box).to_contain_text('Confirmed 0')
    else:
        expect(select).to_have_value('' if farmer else days[30]['date'])
        expect(box.locator('[data-guide="2026-12-30"]')).to_have_count(0)
        if farmer:
            expect(box).to_contain_text('Confirmed 2')
        else:
            expect(box.locator('[data-guide="2027-01-29"]')).to_be_visible()
        box.locator('[data-guide="2027-01-01"]').click()
        expect(select).to_have_value('2027-01-01')
        expect(box).to_contain_text('Selected date')
        if farmer:
            expect(form.locator('[data-visit-action=confirm]')).to_be_disabled()
            select.select_option('')
            expect(form.locator('[data-visit-action=confirm]')).to_be_enabled()
            select.select_option('2027-01-01')
    if os.getenv('CROPWATCH_VISIT_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_VISIT_PREVIEW']) / f'visit-guide-{role}.png')
        page.set_viewport_size({'width': width, 'height': 900})
    box.locator('[data-guide=more]').click()
    expect(box).to_contain_text('All alternative dates')
    if not admin:
        expect(box.locator('[data-guide^="20"]')).to_have_count(30)
    for lang, text in [('fil', 'Ipakita ang mga mungkahi'), ('ceb', 'Ipakita ang mga sugyot'), ('en', 'Show suggestions')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(text)
    flags['revision'] = 3
    box.locator('[data-guide=refresh]').click()
    expect(box).to_contain_text('Refresh the visit')
    expect(box.locator('[data-guide^="20"]')).to_have_count(0)
    toggle.click()
    flags['error'] = 404
    toggle.click()
    expect(box).to_have_count(0)
    assert not writes
    if not admin:
        expect(select).to_have_value('2027-01-01')
        action = 'reschedule' if farmer else 'propose'
        form.locator(f'[data-visit-action={action}]').click()
        expect(form).to_contain_text('Visit updated.')
        assert writes == [dict(action=action, day='2027-01-01', revision=2)]
    flags['guide'] = False
    page.reload()
    expect(form.locator('[data-refresh-visit]')).to_be_visible()
    expect(box).to_have_count(0)
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3121'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local visit server exited.')
                try:
                    with urlopen(host+'/healthz', timeout=1):
                        break
                except OSError:
                    sleep(0.2)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'))
                try:
                    check(browser, 'technician', 390)
                    check(browser, 'farmer', 360)
                    check(browser, 'administrator', 1160)
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Visit comparison, three roles, selection, explicit save, languages, retry, stale and rollback checks passed.')
