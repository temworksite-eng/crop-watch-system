"""Phase 50. Check the impact of a pending date change before approval."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-preferred-dates-check.py')))
fixture, plan, preference, writes = (base[k] for k in ('fixture', 'plan', 'preference', 'writes'))
qa = base['qa']
host = 'http://127.0.0.1:3155'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
open_report.__globals__.update(host=host)
review = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-date-review-check.py')))
review['check'].__globals__.update(host=host)
review['qa']['handle'].__globals__['HOST'] = host

def exercise(browser):
    preference.update(state='pending', revision=1, updated=fixture['stamp'], date='2027-01-02')
    plan.update(dateRequest=preference, preferredDates=True, dateAlternative=True, due='2027-01-05', dateReview=True)
    for role in ['administrator', 'farmer', 'technician']:
        review['check'](browser, 380, role, impact=True)
        plan.pop('requestImpact', None)
        page, box = open_report(browser, role, 360)
        form = box.locator('.date-request')
        preview = form.locator('[data-request-impact]')
        expect(form).to_contain_text('Requested date')
        expect(preview).to_have_count(0)
        plan['requestImpact'] = True
        box.locator('[data-feedback=refresh]').click()
        expect(preview).to_contain_text('If approved')
        expect(preview).to_contain_text('3 days before deadline')
        expect(preview).not_to_contain_text('Your other tasks')
        if role == 'administrator':
            expect(form.locator('button,select')).to_have_count(0)
        elif role == 'farmer':
            compare = form.locator('[data-compare-preferred]')
            base['flags']['error'] = 503
            compare.click()
            expect(form).to_contain_text('Could not compare dates')
            expect(preview).not_to_contain_text('Your other tasks')
            base['flags']['error'] = None
            compare.click()
            expect(preview).to_contain_text('Your other tasks · 0 → 1')
            expect(preview).to_contain_text('Check the time before deciding.')
            form.locator('[data-preferred]').select_option('2027-01-06')
            expect(preview).to_contain_text('1 day after deadline')
            expect(preview).not_to_contain_text('Check the time')
            form.locator('[data-date-action=request]').click()
            expect(page.locator('dialog[open]')).to_contain_text('New deadline · Jan 6, 2027')
            page.locator('dialog [value=cancel]').click()
            expect(form.locator('[data-preferred]')).to_have_value('2027-01-06')
            form.locator('[data-preferred]').select_option('')
        else:
            box.locator('[data-compare]').click()
            expect(preview).to_contain_text('Your other tasks · 2 → 2')
            form.locator('[data-alternative]').select_option('2027-01-01')
            expect(preview).to_contain_text('If requested and approved')
            expect(preview).to_contain_text('Your other tasks · 2 → 3')
            expect(form.locator('[data-date-action=accept]')).to_be_disabled()
            form.locator('[data-alternative]').select_option('')
        for lang, title in [('fil', 'Kung aaprubahan'), ('ceb', 'Kon aprobahan'), ('en', 'If approved')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(preview).to_contain_text(title)
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        for width in (1200, 360):
            page.set_viewport_size(dict(width=width, height=1980))
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'impact-{role}-{width}.png')
        assert not writes
        if role == 'farmer':
            base['flags']['stale'] = True
            compare.click()
            expect(preview).to_have_count(0)
            expect(form.locator('[data-date-action=withdraw]')).to_be_disabled()
        if role == 'technician':
            form.locator('[data-date-action=accept]').click()
            expect(page.locator('dialog[open]')).to_contain_text('Approving moves the official deadline.')
            page.locator('dialog [value=confirm]').click()
            expect(preview).to_have_count(0)
            expect(form).to_be_visible()
            assert plan['due'] == '2027-01-02' and writes == ['accept']
        page.context.close()
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3155'},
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
    print('Phase 50 three roles, languages, private counts, fallback, cancellation, stale data and approval passed.')
