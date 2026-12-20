"""Phase 48. Exercise the existing date inbox, plan, comparison and confirmation screens."""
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
host = 'http://127.0.0.1:3152'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
open_report.__globals__.update(host=host)
review = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-date-review-check.py')))
review['check'].__globals__.update(host=host)
review['qa']['handle'].__globals__['HOST'] = host


def exercise(browser):
    stamp = '2026-12-29T15:00:00Z'
    preference.update(state='pending', revision=4, updated=stamp, date='2026-12-30')
    plan.update(dateRequest=preference, preferredDates=True, dateAlternative=True, due='2027-01-04',
                previousDecline=dict(date='2027-01-02', declinedAt=stamp), dateReview=True)
    for role in ['administrator', 'technician', 'farmer']:
        review['check'](browser, 380, role, recovery=True)
        plan.pop('expiredRequests', None)
        page, box = open_report(browser, role, 360)
        form = box.locator('.date-request')
        expect(form).to_contain_text('Requested date has passed')
        expect(form).not_to_contain_text('Compare replacement dates')
        plan['expiredRequests'] = True
        box.locator('[data-feedback=refresh]').click()
        expect(form).to_contain_text('Requested date passed 2 days ago')
        expect(form).to_contain_text('Waiting 3 days')
        expect(form).to_contain_text('Official deadline · Jan 4, 2027')
        expect(form.locator('[data-date-action=accept]')).to_have_count(0)
        if role == 'administrator':
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).to_contain_text('View only.')
        else:
            farmer = role == 'farmer'
            action = 'request' if farmer else 'suggest'
            send = form.locator(f'[data-date-action={action}]')
            picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
            attr = 'data-use-date' if farmer else 'data-recovery-date'
            options = form.locator(f'[{attr}]')
            form.get_by_text('Compare replacement dates', exact=True).click()
            expect(options).to_have_count(3)
            expect(picker).to_have_value('')
            expect(send).to_be_disabled()
            for index, day in enumerate(['03', '01', '05']):
                expect(options.nth(index)).to_have_attribute(attr, '2027-01-'+day)
            expect(options.first).to_contain_text('Before deadline')
            expect(options.nth(1)).to_contain_text('Today')
            expect(options.last).to_contain_text('After deadline')
            if not farmer:
                box.locator('[data-step=review]').click()
                expect(options.first).to_be_disabled()
                box.locator('[data-step=review]').click()
                picker.select_option('2027-01-02')
                expect(form).to_contain_text('Check with them before suggesting it again.')
                base['base']['flags']['error'] = 409
                box.locator('[data-compare]').click()
                expect(send).to_be_disabled()
                expect(options).to_have_count(0)
                base['base']['flags']['error'] = None
                box.locator('[data-feedback=refresh]').click()
                form.get_by_text('Compare replacement dates', exact=True).click()
            options.first.click()
            for lang, title in [('fil', 'Ihambing ang mga kapalit na petsa'),
                                ('ceb', 'Itandi ang mga petsa nga ikapuli'), ('en', 'Compare replacement dates')]:
                page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
                expect(form).to_contain_text(title)
                expect(picker).to_have_value('2027-01-03')
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            send.click()
            for day in ['Dec 30, 2026', 'Jan 4, 2027', 'Jan 3, 2027']:
                expect(page.locator('dialog[open]')).to_contain_text(day)
            page.locator('dialog [value=cancel]').click()
            assert not writes
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            page.set_viewport_size({'width': 360, 'height': 2100})
            form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'expired-{role}.png')
        if role == 'farmer':
            base['flags']['stale'] = True
            form.locator('[data-compare-preferred]').click()
            expect(send).to_be_disabled()
            expect(options).to_have_count(0)
            base['flags']['stale'] = False
            box.locator('[data-feedback=refresh]').click()
            form.locator('[data-compare-preferred]').click()
            options.first.click()
            send.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 3, 2027')
            expect(form).not_to_contain_text('Compare replacement dates')
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-04'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3152'},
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
    print('Phase 48 recovery, role visibility, workload, drafts, languages, confirmation, stale, rollback and links passed.')
