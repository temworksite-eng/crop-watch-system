"""Phase 41. Reuse the real Phase 39 request flow with a private schedule fixture."""
from datetime import date, timedelta
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-date-request-check.py')))
fixture, plan, preference, writes = (base[k] for k in ('fixture', 'plan', 'preference', 'writes'))
qa = base['qa']
host = 'http://127.0.0.1:3145'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
reads = []
flags = dict(error=None, stale=False)


def handle(route, role):
    req = route.request
    if urlsplit(req.url).path.endswith('/resolution/preferred-dates'):
        assert req.method == 'GET' and role == 'farmer'
        reads.append(role)
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        days = [dict(date=str(date.fromisoformat(plan['today']) + timedelta(days=i)),
                     confirmed=int(i == 1), proposed=0, followups=int(i == 0), checks=0, plans=0)
                for i in range(31)]
        return route.fulfill(json=dict(role=role, today=plan['today'], asOf=fixture['stamp'], due=plan['due'],
                                      visitRevision=3, feedbackRevision=2, revision=plan['revision'], days=days,
                                      requestRevision=preference['revision'] + int(flags['stale'])))
    return base['handle'](route, role)


open_report.__globals__.update(handle=handle, host=host)


def exercise(browser):
    plan.update(preferredDates=True, dateRequest=preference)
    page, box = open_report(browser, 'farmer', 360)
    button, select = box.locator('[data-compare-preferred]'), box.locator('[data-preferred]')
    send = box.locator('[data-date-action=request]')
    expect(button).to_be_visible()
    assert not writes and not reads
    flags['error'] = 503
    button.click()
    expect(box).to_contain_text('Could not compare dates.')
    expect(select).to_be_enabled()
    flags['error'] = None
    button.click()
    expect(box.locator('[data-use-date]')).to_have_count(3)
    expect(select).to_have_value('')
    expect(send).to_be_disabled()
    expect(select.locator('option')).to_have_count(31)
    expect(select.locator('option[value="2027-01-02"]')).to_contain_text('(1)')
    first = box.locator('[data-use-date]').first
    expect(first).to_have_attribute('data-use-date', '2027-01-03')
    first.click()
    expect(select).to_have_value('2027-01-03')
    for lang, title in [('fil', 'Mga mungkahing petsa'), ('ceb', 'Mga gisugyot nga petsa'), ('en', 'Suggested dates')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(title)
        expect(select).to_have_value('2027-01-03')
        assert box.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    expect(box).to_contain_text('Official deadline · Jan 1, 2027')
    expect(box).to_contain_text('Selected date · Jan 3, 2027')
    button.click()
    expect(first).to_be_visible()
    expect(select).to_have_value('2027-01-03')
    send.click()
    page.locator('dialog [value=cancel]').click()
    assert not writes
    for width in [360, 1200]:
        page.set_viewport_size({'width': width, 'height': 1750})
        page.evaluate('document.fonts.ready')
        form = box.locator('.date-request')
        assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'preferred-{width}.png')
    send.click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Requested date · Jan 3, 2027')
    assert writes == ['request'] and plan['due'] == '2027-01-01'
    button.click()
    expect(first).to_have_attribute('data-use-date', '2027-01-04')
    expect(select.locator('option[value="2027-01-03"]')).to_have_count(0)
    select.select_option('2027-01-31')
    expect(box).to_contain_text('Selected date · Jan 31, 2027')
    flags['stale'] = True
    button.click()
    expect(box).to_contain_text('The plan or date changed.')
    expect(send).to_be_disabled()
    flags.update(stale=False, error=404)
    box.locator('[data-feedback=refresh]').click()
    button.click()
    expect(button).to_have_count(0)
    expect(select).to_be_enabled()
    expect(box.locator('[data-compare]')).to_be_visible()
    page.context.close()
    for role in ['technician', 'administrator', 'farmer']:
        if role == 'farmer':
            plan['preferredDates'] = False
        page, box = open_report(browser, role, 400)
        expect(box).to_contain_text('Requested date')
        expect(box.locator('[data-compare-preferred]')).to_have_count(0)
        page.context.close()
    assert writes == ['request']
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3145'},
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
    print('Phase 41 farmer schedule, ranking, dates, languages, confirmation, stale and disabled states passed.')
