"""Phase 52. Narrow private visit-free dates by weekday, then confirm a request."""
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
host = 'http://127.0.0.1:3157'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
open_report.__globals__.update(host=host)


def exercise(browser):
    preference.update(state='pending', revision=1, updated=fixture['stamp'], date='2027-01-04')
    plan.update(dateRequest=preference, preferredDates=True, dateAlternative=True,
                due='2027-01-06', dateReview=True, requestImpact=True)
    for role in ['administrator', 'technician', 'farmer']:
        plan['visitFreeDates'] = True
        plan.pop('preferredWeekdays', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['preferredWeekdays'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'weekdays-administrator-360.png')
            page.context.close()
            continue
        farmer = role == 'farmer'
        picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
        compare = box.locator('[data-compare-preferred]' if farmer else '[data-compare]')
        action = form.locator('[data-date-action=request]' if farmer else '[data-date-action=suggest]')
        compare.click()
        expect(form).to_contain_text('Your other tasks')
        toggle.click()
        expect(form.locator('.weekday-options')).to_have_count(0)
        plan['preferredWeekdays'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        any_day = form.locator('[data-finder=any]')
        sunday = form.locator('[data-finder=day0]')
        tuesday = form.locator('[data-finder=day2]')
        thursday = form.locator('[data-finder=day4]')
        expect(any_day).to_have_attribute('aria-pressed', 'true')
        expect(sunday).to_have_attribute('aria-label', 'Sunday · 5')
        expect(tuesday).to_have_attribute('aria-label', 'Tuesday · 4')
        form.locator('[data-finder=next]').click()
        sunday.click()
        expect(form).to_contain_text('Matching dates · 1–3 / 5')
        expect(sunday).to_be_focused()
        form.locator('[data-finder=next]').click()
        expect(options).to_have_count(2)
        tuesday.click()
        expect(form).to_contain_text('Matching dates · 1–3 / 9')
        expect(picker).to_have_value('')
        expect(action).to_be_disabled()
        compare.click()
        expect(form).to_contain_text('Matching dates · 1–3 / 9')
        page.set_viewport_size(dict(width=360, height=2800))
        if farmer and os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            panel = form.locator('.visit-free-dates')
            panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'weekdays-filter.png')
        early.click()
        expect(form).to_contain_text('Matching dates · 1–2 / 2')
        expect(tuesday).to_have_attribute('aria-label', 'Tuesday · 1')
        expect(thursday).to_have_attribute('aria-label', 'Thursday · 0')
        expect(options.first).to_contain_text('Sunday, Jan 3, 2027')
        options.first.click()
        expect(picker).to_have_value('2027-01-03')
        sunday.click()
        expect(form).to_contain_text('Your choice is unchanged.')
        thursday.click()
        tuesday.click()
        expect(options).to_have_count(0)
        expect(form).to_contain_text('No dates match those weekdays.')
        expect(picker).to_have_value('2027-01-03')
        any_day.click()
        expect(options).to_have_count(3)
        sunday.click()
        tuesday.click()
        for lang, title in [('fil', 'Linggo'), ('ceb', 'Domingo'), ('en', 'Sunday')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(sunday).to_have_attribute('aria-label', title+' · 1')
            expect(sunday).to_have_attribute('aria-pressed', 'true')
            expect(options.first).to_contain_text(title)
            expect(picker).to_have_value('2027-01-03')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert form.locator('.weekday-grid button').evaluate_all('els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)')
        for width in (1200, 360):
            page.set_viewport_size(dict(width=width, height=2800))
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert form.locator('.weekday-grid button').evaluate_all('els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'weekdays-{role}-{width}.png')
        picker.select_option('2027-01-02' if farmer else '2027-01-01')
        expect(form).to_contain_text('Your choice is unchanged.')
        expect(form).to_contain_text('Check the time before deciding.')
        toggle.click()
        expect(picker).to_have_value('2027-01-02' if farmer else '2027-01-01')
        expect(options).to_have_count(0)
        action.click()
        page.locator('dialog [value=cancel]').click()
        assert not writes
        if not farmer:
            plan['due'] = plan['today']
            reload.click()
            expect(form).to_contain_text('3 days after deadline')
            compare.click()
            toggle.click()
            early.click()
            expect(form).to_contain_text('No matching dates before the deadline.')
            expect(options).to_have_count(0)
            expect(picker).to_be_enabled()
            early.click()
            expect(options).to_have_count(3)
            plan['due'] = '2027-01-06'
        else:
            base['flags']['stale'] = True
            compare.click()
            expect(toggle).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            options.first.click()
            expect(picker).to_have_value('2027-01-03')
            action.click()
            expect(page.locator('dialog[open]')).to_contain_text('New deadline · Sunday, Jan 3, 2027')
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 3, 2027')
            expect(toggle).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3157'},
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
    print('Phase 52 private weekdays, counts, reset, paging, early filter, roles, language, cancellation, stale and confirmed replacement passed.')
