"""Phase 57. Private workload filter with live counts, comparison and manual choices."""
from datetime import date, timedelta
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
host = 'http://127.0.0.1:3163'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']


def handle(route, role):
    if route.request.url.endswith(('/resolution/preferred-dates', '/resolution/dates')):
        assert route.request.method == 'GET' and role in ('farmer', 'technician')
        days = []
        for i in range(31):
            day = str(date.fromisoformat(plan['today']) + timedelta(days=i))
            days.append(dict(date=day, confirmed=int(i == 1), proposed=0, followups={'2027-01-24': 3, '2027-01-10': 1}.get(day, 0),
                             checks=int(role == 'technician'), plans=0))
        return route.fulfill(json=dict(role=role, today=plan['today'], asOf=fixture['stamp'], due=plan['due'],
                                      visitRevision=3, feedbackRevision=2, revision=plan['revision'], days=days,
                                      requestRevision=preference['revision'] + int(base['flags']['stale'])))
    return base['handle'](route, role)


open_report.__globals__.update(host=host, handle=handle)


def exercise(browser):
    preference.update(state='pending', revision=1, updated=fixture['stamp'], date='2027-01-04')
    plan.update(dateRequest=preference, preferredDates=True, dateAlternative=True,
                due='2027-01-06', dateReview=True, requestImpact=True)
    for role in ['administrator', 'technician', 'farmer']:
        plan['visitFreeDates'] = True
        plan['preferredWeekdays'] = True
        plan['dateShortlist'] = True
        plan['dateReference'] = True
        plan['earlierDates'] = True
        plan['lighterDates'] = True
        plan.pop('dateTaskLimit', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['dateTaskLimit'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'limit-administrator-360.png')
            page.context.close()
            continue
        farmer = role == 'farmer'
        picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
        compare = box.locator('[data-compare-preferred]' if farmer else '[data-compare]')
        action = form.locator('[data-date-action=request]' if farmer else '[data-date-action=suggest]')
        pins = form.locator('[data-shortlist]')
        review = form.locator('[data-finder=review]')
        earlier = form.locator('[data-finder=earlier]')
        find = form.locator('[data-finder=lighter]')
        refs = form.locator('.date-reference button')
        sunday = form.locator('[data-finder=day0]')
        more = form.locator('[data-finder=next]')
        limit = form.locator('[data-task-limit]')
        compare.click()
        toggle.click()
        expect(limit).to_have_count(0)
        expect(options).to_have_count(3)
        plan['dateTaskLimit'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        expect(limit).to_have_value('')
        sunday.click()
        expect(limit.locator('option').first).to_have_text('No limit · 5 dates')
        expect(limit.locator('option[value="0"]')).to_have_text('0 · 3 dates' if farmer else '0 · 0 dates')
        pins.first.click()
        more.click()
        expect(options.last).to_contain_text('Sunday, Jan 24, 2027')
        pins.last.click()
        picker.select_option('2027-01-10')
        limit.select_option('0')
        expect(limit).to_be_focused()
        if not farmer:
            expect(options).to_have_count(0)
            expect(form).to_contain_text('No matching day is within your task limit.')
            limit.select_option('1')
        cap = '0' if farmer else '1'
        expect(options).to_have_count(3)
        expect(sunday).to_have_attribute('aria-label', 'Sunday · 3')
        expect(form).to_contain_text('Your selected date is outside this filter.')
        expect(form).to_contain_text('Matching dates · 1–3 / 3')
        expect(picker).to_have_value('2027-01-10')
        expect(more).to_have_count(0)
        for lang, title in [('fil', 'Pinakamaraming iba pang gawain'), ('ceb', 'Kinadaghanang ubang buluhaton'),
                            ('en', 'Maximum other tasks')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(form).to_contain_text(title)
            expect(limit).to_have_value(cap)
            expect(picker).to_have_value('2027-01-10')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        early.click()
        expect(options).to_have_count(1)
        expect(limit.locator('option').first).to_have_text('No limit · 1 date')
        early.click()
        compare.click()
        expect(limit).to_have_value(cap)
        expect(options).to_have_count(3)
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200, 360):
                page.set_viewport_size(dict(width=width, height=3700))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'limit-{role}-{width}.png')
        review.click()
        expect(limit).to_have_count(0)
        expect(form).to_contain_text('Maximum other tasks · ' + cap)
        expect(form).to_contain_text('Outside current filters')
        refs.last.click()
        find.click()
        expect(options).to_have_count(2)
        expect(options.first).to_contain_text('Sunday, Jan 17, 2027')
        expect(options.last).to_contain_text('Sunday, Jan 31, 2027')
        earlier.click()
        expect(options).to_have_count(1)
        expect(options.first).to_contain_text('Sunday, Jan 17, 2027')
        review.click()
        expect(limit).to_have_value(cap)
        options.nth(1).click()
        expect(picker).to_have_value('2027-01-17')
        action.click()
        expect(page.locator('dialog[open]')).to_contain_text('Sunday, Jan 17, 2027')
        page.locator('dialog [value=cancel]').click()
        assert not writes
        if farmer:
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                panel = form.locator('.visit-free-dates')
                panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'limit-panel.png')
            toggle.click()
            toggle.click()
            expect(limit).to_have_value('')
            expect(review).to_have_count(0)
            base['flags']['stale'] = True
            compare.click()
            expect(limit).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            sunday.click()
            limit.select_option('0')
            options.nth(1).click()
            action.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 17, 2027')
            expect(limit).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3163'},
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
    print('Phase 57 task limits, private counts, roles, filters, languages, refresh and request passed.')
