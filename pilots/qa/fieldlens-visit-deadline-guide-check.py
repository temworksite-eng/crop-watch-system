"""Phase 38. Exercise the real visit page with the Phase 35 case fixture."""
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
host = 'http://127.0.0.1:3142'
qa['handle'].__globals__['HOST'] = host
plan = fixture['plan']
plan.update(deadlineGuide=True)
writes = fixture['writes']
reads = []
flags = dict(error=None)


def handle(route, role):
    req = route.request
    if urlsplit(req.url).path == '/api' + fixture['case'] + '/visit/resolution/dates':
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
        page.set_viewport_size({'width': size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'guide-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    page, box = open_report(browser, 'technician', 360)
    compare = box.locator('[data-compare]')
    expect(compare).to_have_text('Compare follow-up dates')
    assert not reads
    box.locator('[data-step=contact]').click()
    due = box.locator('[data-deadline]')
    due.select_option('2027-01-01')
    send = box.locator('[data-resolution=plan]')
    flags['error'] = 503
    compare.click()
    expect(box).to_contain_text('Schedule unavailable')
    expect(send).to_be_enabled()
    expect(due).to_have_value('2027-01-01')
    flags['error'] = None
    compare.click()
    expect(box).to_contain_text('Suggested date · Jan 2, 2027')
    expect(box).to_contain_text('Selected date · Jan 1, 2027')
    expect(due.locator('option').last).to_contain_text('(2)')
    for lang, label in [('fil', 'Gamitin ang'), ('ceb', 'Gamita ang'), ('en', 'Use Jan 2, 2027')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box.locator('[data-suggested]')).to_contain_text(label)
        expect(due).to_have_value('2027-01-01')
    preview(page, 'technician')
    box.locator('[data-suggested]').click()
    expect(due).to_have_value('2027-01-02')
    send.click()
    page.locator('dialog [value=cancel]').click()
    assert not writes
    send.click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Step planned')
    expect(box.locator('.deadline-guide')).to_have_count(0)
    page.context.close()

    for role, width in [('farmer', 360), ('administrator', 1100)]:
        page, box = open_report(browser, role, width)
        box.locator('[data-compare]').click()
        panel = box.locator('.deadline-guide')
        expect(panel).to_contain_text('Jan 2, 2027')
        expect(panel).to_contain_text('Visit follow-ups')
        if role == 'farmer':
            expect(panel).not_to_contain_text('Field checks')
        else:
            expect(panel).to_contain_text('Field checks')
        expect(box.locator('[data-suggested],[data-deadline],[data-resolution]')).to_have_count(0)
        preview(page, role)
        page.context.close()

    plan['deadlineGuide'] = False
    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('Step planned')
    expect(box.locator('[data-compare]')).to_have_count(0)
    expect(box.locator('[data-deadline]')).to_be_enabled()
    page.context.close()
    assert writes == ['plan'] and reads == ['technician', 'technician', 'farmer', 'administrator']
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3142'},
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
    print('Phase 38 comparison, recovery, drafts, confirmation, roles, translation and flag rollback passed.')
