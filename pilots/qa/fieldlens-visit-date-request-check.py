"""Phase 39. Exercise the real visit page with the Phase 35 case fixture."""
from datetime import date, timedelta
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

fixture = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-resolution-check.py')))
qa = fixture['qa']
host = 'http://127.0.0.1:3143'
qa['handle'].__globals__['HOST'] = host
plan = fixture['plan']
plan.update(deadlineGuide=True, stage='planned', revision=1, step='contact', due=plan['today'])
preference = dict(state='none', revision=0, date=None, updated=None)
writes = fixture['writes']
reads = []
flags = dict(error=None)


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + fixture['case'] + '/visit/resolution/date-request':
        assert req.method == 'PUT'
        body = req.post_data_json
        assert body['revision'] == plan['revision'] and body['requestRevision'] == preference['revision']
        assert body['visitRevision'] == 3 and body['feedbackRevision'] == 2
        action = body['action']
        assert role == ('farmer' if action in ('request', 'withdraw') else 'technician')
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Conflict'})
        writes.append(action)
        day = None if action == 'withdraw' else body.get('date', preference['date'])
        preference.update(state={'request': 'pending', 'keep': 'kept', 'accept': 'accepted',
                                 'withdraw': 'withdrawn'}[action], date=day,
                          revision=preference['revision'] + 1, updated=fixture['stamp'])
        if action == 'accept':
            plan.update(due=day, revision=plan['revision'] + 1)
        return route.fulfill(json=plan)
    if path == '/api' + fixture['case'] + '/visit/resolution/dates':
        assert req.method == 'GET'
        reads.append(role)
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        dates = ([str(date.fromisoformat(plan['today']) + timedelta(days=i)) for i in range(31)]
                 if role == 'technician' else [plan['due']])
        days = [dict(date=day, confirmed=int(day == plan['today']), proposed=0, followups=1,
                     checks=int(role != 'farmer'), plans=0) for day in dates]
        return route.fulfill(json=dict(role=role, today=plan['today'], asOf=fixture['stamp'],
                                      visitRevision=3, feedbackRevision=2, revision=plan['revision'], days=days))
    return fixture['handle'](route, role)


open_report = fixture['open_report']
open_report.__globals__.update(handle=handle, host=host)


def preview(page, role):
    form = page.locator('#case-visit')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        size = page.viewport_size
        page.set_viewport_size({'width': size['width'], 'height': 2550})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'request-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    def submit(action, confirm=True):
        box.locator(f'[data-date-action={action}]').click()
        button = 'confirm' if confirm else 'cancel'
        page.locator(f'dialog [value={button}]').click()

    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('Step planned')
    expect(box.locator('[data-preferred]')).to_have_count(0)
    plan['dateRequest'] = preference
    box.locator('[data-feedback=refresh]').click()
    select = box.locator('[data-preferred]')
    expect(select.locator('option')).to_have_count(31)
    expect(select.locator('option[value="2027-01-01"]')).to_have_count(0)
    select.select_option('2027-01-02')
    expect(box.locator('[data-feedback=withdraw]')).to_be_disabled()
    for lang, label in [('fil', 'Humiling ng ibang petsa'), ('ceb', 'Pangayo og laing petsa'),
                        ('en', 'Request a different date')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(label)
        expect(select).to_have_value('2027-01-02')
    submit('request', False)
    assert not writes
    submit('request')
    expect(box).to_contain_text('Requested date · Jan 2, 2027')
    select.select_option('2027-01-03')
    submit('request')
    expect(box).to_contain_text('Requested date · Jan 3, 2027')
    submit('withdraw')
    expect(box).to_contain_text('Date request withdrawn')
    select.select_option('2027-01-04')
    submit('request')
    expect(box).to_contain_text('Requested date · Jan 4, 2027')
    preview(page, 'farmer')
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text('Requested date · Jan 4, 2027')
    expect(box.locator('[data-date-action],[data-preferred]')).to_have_count(0)
    preview(page, 'administrator')
    page.context.close()

    page, box = open_report(browser, 'technician', 375)
    expect(box.locator('[data-preferred]')).to_have_count(0)
    box.locator('[data-compare]').click()
    expect(box.locator('.date-request')).to_contain_text('Other tasks')
    preview(page, 'technician')
    box.locator('[data-step=review]').click()
    expect(box.locator('[data-date-action=accept]')).to_be_disabled()
    box.locator('[data-step=review]').click()
    submit('keep')
    expect(box).to_contain_text('Technician kept the original deadline · Jan 1, 2027')
    assert plan['due'] == plan['today']
    page.context.close()

    page, box = open_report(browser, 'farmer')
    box.locator('[data-preferred]').select_option('2027-01-05')
    submit('request')
    expect(box).to_contain_text('Requested date · Jan 5, 2027')
    page.context.close()

    page, box = open_report(browser, 'technician')
    flags['error'] = 409
    submit('accept')
    expect(box).to_contain_text('Feedback changed')
    flags['error'] = None
    box.locator('[data-feedback=refresh]').click()
    submit('accept')
    expect(box).to_contain_text('New deadline confirmed · Jan 5, 2027')
    assert plan['due'] == '2027-01-05' and plan['step'] == 'contact'
    expect(box.locator('[data-resolution=report]')).to_be_enabled()
    page.context.close()
    assert writes == ['request', 'request', 'withdraw', 'request', 'keep', 'request', 'accept']
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3143'},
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
    print('Phase 39 date requests, decisions, conflict, roles, language and rollback passed.')
