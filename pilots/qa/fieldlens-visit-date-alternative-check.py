"""Phase 42. Suggest another date, request it and approve it on real web screens."""
from datetime import date, timedelta
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-preferred-dates-check.py')))
fixture, plan, preference, writes = (base[k] for k in ('fixture', 'plan', 'preference', 'writes'))
qa = base['qa']
host = 'http://127.0.0.1:3146'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
conflict = False


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path.endswith('/resolution/date-alternative'):
        assert role == 'technician' and req.method == 'PUT'
        assert req.post_data_json == dict(action='suggest', visitRevision=3, feedbackRevision=2,
                                          revision=1, requestRevision=1, date='2027-01-02')
        if conflict:
            return route.fulfill(status=409, json={'error': 'Conflict'})
        writes.append('suggest')
        preference.update(state='kept', revision=2, updated=fixture['stamp'])
        plan.update(alternative=req.post_data_json['date'])
        return route.fulfill(json=plan)
    if path.endswith('/resolution/date-request') and req.method == 'PUT':
        plan.pop('alternative', None)
    return base['handle'](route, role)


open_report.__globals__.update(handle=handle, host=host)


def preview(page, box, role):
    form = box.locator('.date-request')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        page.set_viewport_size({'width': page.viewport_size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'alternative-{role}.png')


def exercise(browser):
    global conflict
    plan.update(dateRequest=preference, preferredDates=True)
    preference.update(state='pending', revision=1, updated=fixture['stamp'], date='2027-01-03')
    page, box = open_report(browser, 'technician', 375)
    picker = box.locator('[data-alternative]')
    send = box.locator('[data-date-action=suggest]')
    expect(box.locator('[data-date-action=keep]')).to_be_enabled()
    expect(send).to_have_count(0)
    plan['dateAlternative'] = True
    box.locator('[data-feedback=refresh]').click()
    expect(send).to_be_disabled()
    expect(picker.locator('option')).to_have_count(30)
    for value in ['2027-01-01', '2027-01-03']:
        expect(picker.locator(f'option[value="{value}"]')).to_have_count(0)
    box.locator('[data-step=review]').click()
    expect(picker).to_be_disabled()
    box.locator('[data-step=review]').click()
    box.locator('[data-compare]').click()
    box.locator('[data-use-alternative]').click()
    expect(picker).to_have_value('2027-01-02')
    for control in ['[data-date-action=keep]', '[data-date-action=accept]', '[data-deadline]',
                    '[data-step=review]', '[data-resolution=report]']:
        expect(box.locator(control)).to_be_disabled()
    for lang, title in [('fil', 'Alternatibong petsa'), ('ceb', 'Laing petsa'), ('en', 'Alternative date')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(title)
        expect(picker).to_have_value('2027-01-02')
        assert box.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    send.click()
    expect(page.locator('dialog[open]')).to_contain_text('Jan 1, 2027')
    expect(page.locator('dialog[open]')).to_contain_text('Jan 2, 2027')
    page.locator('dialog [value=cancel]').click()
    assert not writes
    conflict = True
    send.click()
    page.locator('dialog [value=confirm]').click()
    expect(send).to_have_count(0)
    conflict = False
    box.locator('[data-feedback=refresh]').click()
    picker.select_option('2027-01-02')
    preview(page, box, 'technician')
    send.click()
    page.locator('dialog [value=confirm]').click()
    label = 'Technician suggested · Jan 2, 2027'
    expect(box).to_contain_text(label)
    assert writes == ['suggest'] and plan['due'] == '2027-01-01'
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text(label)
    expect(box.locator('[data-date-action],[data-use-offer],[data-alternative]')).to_have_count(0)
    preview(page, box, 'administrator')
    page.context.close()

    page, box = open_report(browser, 'farmer', 360)
    use = box.locator('[data-use-offer]')
    expect(use).to_be_visible()
    preview(page, box, 'farmer')
    use.click()
    expect(box.locator('[data-preferred]')).to_have_value('2027-01-02')
    box.locator('[data-compare-preferred]').click()
    expect(box).to_contain_text('Selected date · Jan 2, 2027')
    assert writes == ['suggest']
    box.locator('[data-date-action=request]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Requested date · Jan 2, 2027')
    expect(box).not_to_contain_text(label)
    assert plan['due'] == '2027-01-01'
    page.context.close()

    page, box = open_report(browser, 'technician', 390)
    box.locator('[data-date-action=accept]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('New deadline confirmed · Jan 2, 2027')
    assert writes == ['suggest', 'request', 'accept']
    page.context.close()
    plan.update(alternative='2026-12-30')
    preference.update(state='kept', date='2027-01-03')
    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('This suggestion has passed.')
    expect(box.locator('[data-use-offer]')).to_have_count(0)
    expect(box.locator('[data-preferred]')).to_be_enabled()
    page.context.close()
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3146'},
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
    print('Phase 42 alternate date, approval, drafts, conflict, expired date, languages, roles and rollback passed.')
