"""Phase 54. Compare private options relative to one reference without changing a request."""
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
host = 'http://127.0.0.1:3160'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
open_report.__globals__.update(host=host)


def exercise(browser):
    preference.update(state='pending', revision=1, updated=fixture['stamp'], date='2027-01-04')
    plan.update(dateRequest=preference, preferredDates=True, dateAlternative=True,
                due='2027-01-06', dateReview=True, requestImpact=True)
    for role in ['administrator', 'technician', 'farmer']:
        plan['visitFreeDates'] = True
        plan['preferredWeekdays'] = True
        plan['dateShortlist'] = True
        plan.pop('dateReference', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['dateReference'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'reference-administrator-360.png')
            page.context.close()
            continue
        farmer = role == 'farmer'
        picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
        compare = box.locator('[data-compare-preferred]' if farmer else '[data-compare]')
        action = form.locator('[data-date-action=request]' if farmer else '[data-date-action=suggest]')
        compare.click()
        expect(form).to_contain_text('Your other tasks')
        toggle.click()
        pins = form.locator('[data-shortlist]')
        review = form.locator('[data-finder=review]')
        clear = form.locator('[data-finder=clear]')
        expect(form.locator('.weekday-options')).to_have_count(1)
        refs = form.locator('.date-reference button')
        pins.first.click()
        pins.nth(1).click()
        review.click()
        expect(options).to_have_count(2)
        expect(refs).to_have_count(0)
        plan['dateReference'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        sunday = form.locator('[data-finder=day0]')
        sunday.click()
        expect(options.first).to_contain_text('Sunday, Jan 3, 2027')
        expect(review).to_have_count(0)
        pins.first.click()
        expect(pins.first).to_be_focused()
        expect(pins.first).to_have_attribute('aria-pressed', 'true')
        expect(picker).to_have_value('')
        expect(action).to_be_disabled()
        pins.nth(1).click()
        form.locator('[data-finder=next]').click()
        pins.first.click()
        expect(pins.nth(1)).to_be_disabled()
        expect(review).to_have_text('Compare dates · 3 / 3')
        review.click()
        expect(options).to_have_count(3)
        expect(options.nth(2)).to_contain_text('18 days after deadline')
        expect(refs).to_have_count(3)
        refs.nth(1).click()
        expect(refs.nth(1)).to_be_focused()
        expect(refs.nth(1)).to_have_attribute('aria-pressed', 'true')
        expect(refs.first).to_contain_text('7 days earlier · Same task count')
        expect(refs.last).to_contain_text('14 days later · Same task count')
        expect(picker).to_have_value('')
        expect(action).to_be_disabled()
        refs.nth(1).click()
        expect(refs.first).not_to_contain_text('days earlier')
        refs.last.click()
        expect(form.locator('[data-finder=next]')).to_have_count(0)
        review.click()
        expect(form).to_contain_text('Matching dates · 4–5 / 5')
        early.click()
        expect(options).to_have_count(1)
        review.click()
        expect(options).to_have_count(3)
        expect(form).to_contain_text('Outside current filters')
        expect(refs.last).to_have_attribute('aria-pressed', 'true')
        pins.last.click()
        expect(options).to_have_count(2)
        expect(form.locator('.date-reference [aria-pressed=true]')).to_have_count(0)
        refs.last.click()
        compare.click()
        expect(review).to_have_text('Back to matches')
        expect(refs.last).to_have_attribute('aria-pressed','true')
        expect(options).to_have_count(2)
        expect(picker).to_have_value('')
        page.set_viewport_size(dict(width=360, height=2800))
        if farmer and os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            panel = form.locator('.visit-free-dates')
            panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'reference-panel.png')
        options.first.click()
        expect(picker).to_have_value('2027-01-03')
        refs.first.click()
        expect(picker).to_have_value('2027-01-03')
        expect(refs.last).to_contain_text('7 days later')
        refs.last.click()
        for lang, title in [('fil', 'Linggo'), ('ceb', 'Domingo'), ('en', 'Sunday')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(options.first).to_contain_text(title)
            expect(refs.first).to_contain_text({'fil': '7 araw na mas maaga', 'ceb': '7 ka adlaw nga mas sayo', 'en': '7 days earlier'}[lang])
            expect(refs.last).to_have_attribute('aria-pressed', 'true')
            expect(options).to_have_count(2)
            expect(picker).to_have_value('2027-01-03')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert form.locator('.shortlist-row button').evaluate_all('els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)')
        for width in (1200, 360):
            page.set_viewport_size(dict(width=width, height=2800))
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            assert refs.evaluate_all('els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'reference-{role}-{width}.png')
        pins.last.click()
        expect(refs).to_have_count(0)
        clear.click()
        expect(review).to_have_count(0)
        expect(picker).to_have_value('2027-01-03')
        expect(sunday).to_have_attribute('aria-pressed', 'true')
        pins.first.click()
        toggle.click()
        toggle.click()
        expect(review).to_have_count(0)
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
            toggle.click()
            pins.first.click()
            base['flags']['stale'] = True
            compare.click()
            expect(toggle).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            pins.first.click()
            review.click()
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
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3160'},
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
    print('Phase 54 relative timing, workloads, selection, refresh, reference removal, reset, paging, early filter, roles, language, cancellation, stale and confirmed replacement passed.')
