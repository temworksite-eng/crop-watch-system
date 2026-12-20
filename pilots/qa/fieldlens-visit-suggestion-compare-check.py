"""Phase 49. Compare a technician suggestion with the farmer's own schedule."""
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
host = 'http://127.0.0.1:3154'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
open_report.__globals__.update(host=host)
review = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-date-suggestions-check.py')))
review['check'].__globals__.update(host=host)
review['qa']['handle'].__globals__['HOST'] = host


def handle(route, role):
    if urlsplit(route.request.url).path.endswith('/resolution/date-request') and route.request.method == 'PUT':
        plan.pop('alternative', None)
        plan.pop('suggestionCompare', None)
    return base['handle'](route, role)


open_report.__globals__.update(handle=handle)


def exercise(browser):
    preference.update(state='kept', revision=2, updated=fixture['stamp'], date='2027-01-03')
    plan.update(dateRequest=preference, preferredDates=True, due='2027-01-05', alternative='2027-01-02')
    for role in ['administrator', 'technician', 'farmer']:
        review['check'](browser, 380, role, compare=True)
        plan.pop('suggestionCompare', None)
        plan['canDeclineSuggestion'] = role == 'farmer'
        page, box = open_report(browser, role, 360)
        form = box.locator('.date-request')
        expect(form).to_contain_text('Technician suggested · Jan 2, 2027')
        expect(form).not_to_contain_text('3 days before deadline')
        plan['suggestionCompare'] = True
        box.locator('[data-feedback=refresh]').click()
        expect(form).to_contain_text('3 days before deadline')
        compare = form.locator('[data-compare-preferred]')
        if role != 'farmer':
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Other tasks')
        else:
            expect(compare).to_have_text('Compare suggested date')
            assert not base['reads']
            send = form.locator('[data-date-action=request]')
            decline = form.locator('[data-date-action=decline]')
            picker = form.locator('[data-preferred]')
            options = form.locator('[data-use-date]')
            compare.click()
            expect(options).to_have_count(3)
            expect(form).to_contain_text('1 more task than on the due date')
            expect(form).to_contain_text('Official deadline · Jan 5, 2027')
            expect(picker).to_have_value('')
            expect(send).to_be_disabled()
            expect(decline).to_be_enabled()
            for index, day in enumerate(['04', '01', '06']):
                expect(options.nth(index)).to_have_attribute('data-use-date', '2027-01-'+day)
            expect(options.last).to_contain_text('After deadline')
            options.first.click()
            expect(decline).to_be_disabled()
            for lang, title in [('fil', 'Iba pang petsa'), ('ceb', 'Ubang petsa'), ('en', 'Other dates')]:
                page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
                expect(form).to_contain_text(title)
                expect(picker).to_have_value('2027-01-04')
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            send.click()
            for day in ['Jan 2, 2027', 'Jan 4, 2027', 'Jan 5, 2027', '1 day before deadline']:
                expect(page.locator('dialog[open]')).to_contain_text(day)
            page.locator('dialog [value=cancel]').click()
            assert not writes
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            page.set_viewport_size({'width': 360, 'height': 2100})
            form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'compare-{role}.png')
        if role == 'farmer':
            base['flags']['stale'] = True
            compare.click()
            expect(send).to_be_disabled()
            expect(options).to_have_count(0)
            base['flags']['stale'] = False
            plan['alternative'] = '2026-12-31'
            box.locator('[data-feedback=refresh]').click()
            expect(form).to_contain_text('This suggestion has passed.')
            compare.click()
            expect(form).to_contain_text('Outside the 31-day schedule')
            expect(form.locator('[data-use-offer]')).to_have_count(0)
            plan['alternative'] = '2027-01-02'
            box.locator('[data-feedback=refresh]').click()
            form.locator('[data-use-offer]').click()
            expect(picker).to_have_value('2027-01-02')
            send.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 2, 2027')
            expect(form).not_to_contain_text('Compare suggested date')
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-05'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3154'},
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
    print('Phase 49 date comparison, private workload, drafts, role visibility, languages, stale, fallback and links passed.')
