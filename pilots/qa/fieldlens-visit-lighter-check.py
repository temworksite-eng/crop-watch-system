"""Phase 56. Search lighter days using the current reference and private workload."""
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
host = 'http://127.0.0.1:3162'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']


def handle(route, role):
    if route.request.url.endswith(('/resolution/preferred-dates', '/resolution/dates')):
        assert route.request.method == 'GET' and role in ('farmer', 'technician')
        days = []
        for i in range(31):
            day = str(date.fromisoformat(plan['today']) + timedelta(days=i))
            days.append(dict(date=day, confirmed=int(i == 1), proposed=0, followups=2 if day == '2027-01-24' else 0,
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
        plan.pop('lighterDates', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['lighterDates'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'lighter-administrator-360.png')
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
        compare.click()
        toggle.click()
        pins.first.click()
        pins.nth(1).click()
        review.click()
        refs.last.click()
        expect(find).to_have_count(0)
        expect(earlier).to_have_text('Find earlier dates')
        plan['lighterDates'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        sunday.click()
        pins.first.click()
        more.click()
        expect(options.last).to_contain_text('Sunday, Jan 24, 2027')
        pins.last.click()
        review.click()
        expect(find).to_have_count(0)
        refs.last.click()
        expect(find).to_have_text('Find lighter dates')
        expect(form).to_contain_text('Lighter dates have fewer tasks and can be later.')
        for lang, title in [('fil', 'Maghanap ng petsang mas kaunti ang gawain'),
                            ('ceb', 'Pangita og petsa nga mas gamay ang buluhaton'), ('en', 'Find lighter dates')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(find).to_have_text(title)
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        find.click()
        expect(find).to_be_focused()
        expect(find).to_have_attribute('aria-pressed', 'true')
        expect(options).to_have_count(3)
        expect(options.first).to_contain_text('Sunday, Jan 10, 2027')
        expect(options.first).to_contain_text('4 days after deadline')
        expect(form.locator('.earlier-difference').first).to_have_text('14 days earlier · 2 fewer tasks')
        expect(form.locator('.earlier-difference').last).to_have_text('7 days later · 2 fewer tasks')
        earlier.click()
        expect(options).to_have_count(2)
        expect(find).to_have_text('Find lighter dates')
        find.click()
        expect(picker).to_have_value('')
        expect(action).to_be_disabled()
        refs.first.click()
        expect(options).to_have_count(0)
        expect(form).to_contain_text('No other matching date' if not farmer else 'Your reference already has zero tasks.')
        refs.last.click()
        compare.click()
        expect(find).to_have_text('Back to shortlist')
        expect(options).to_have_count(3)
        page.set_viewport_size(dict(width=360, height=3300))
        if farmer and os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            panel = form.locator('.visit-free-dates')
            panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'lighter-panel.png')
        options.first.click()
        expect(picker).to_have_value('2027-01-10')
        for lang, title in [('fil', 'Bumalik sa listahan'), ('ceb', 'Balik sa lista'), ('en', 'Back to shortlist')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(find).to_have_text(title)
            expect(options).to_have_count(3)
            expect(picker).to_have_value('2027-01-10')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        for width in (1200, 360):
            page.set_viewport_size(dict(width=width, height=3300))
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'lighter-{role}-{width}.png')
        find.click()
        review.click()
        expect(form).to_contain_text('Matching dates · 4–5 / 5')
        early.click()
        review.click()
        find.click()
        expect(options).to_have_count(0)
        review.click()
        early.click()
        form.locator('[data-finder=any]').click()
        review.click()
        find.click()
        more.click()
        expect(form).to_contain_text('Matching dates · 4–6 /')
        pins.first.click()
        expect(review).to_have_text('Back to matches')
        expect(options).to_have_count(3)
        find.click()
        expect(pins.first).to_be_disabled()
        expect(options.first).to_be_enabled()
        expect(picker).to_have_value('2027-01-10')
        action.click()
        expect(page.locator('dialog[open]')).to_contain_text('Sunday, Jan 10, 2027')
        page.locator('dialog [value=cancel]').click()
        assert not writes
        if farmer:
            base['flags']['stale'] = True
            compare.click()
            expect(find).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            sunday.click()
            pins.first.click()
            more.click()
            pins.last.click()
            review.click()
            refs.last.click()
            find.click()
            options.first.click()
            action.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 10, 2027')
            expect(find).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3162'},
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
    print('Phase 56 lighter dates, reference, filters, private workload, refresh, paging, languages and confirmation passed.')
