"""Phase 58. Reversible suggestions from a private visit-free schedule."""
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
host = 'http://127.0.0.1:3164'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']


def handle(route, role):
    if route.request.url.endswith(('/resolution/preferred-dates', '/resolution/dates')):
        assert route.request.method == 'GET' and role in ('farmer', 'technician')
        days = []
        for i in range(31):
            day = str(date.fromisoformat(plan['today']) + timedelta(days=i))
            days.append(dict(date=day, confirmed=int(i == 1), proposed=int(i == 4),
                             followups={'2027-01-03': 2, '2027-01-24': 3, '2027-01-10': 1}.get(day, 0),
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
        plan['dateTaskLimit'] = True
        plan.pop('filterSuggestions', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['filterSuggestions'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'ideas-administrator-360.png')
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
        ideas = form.locator('.filter-ideas')
        changes = ideas.locator('button')
        undo = form.locator('[data-finder=undoFilters]')
        cap = '0' if farmer else '1'
        compare.click()
        toggle.click()
        sunday.click()
        limit.select_option(cap)
        early.click()
        expect(options).to_have_count(0)
        expect(ideas).to_have_count(0)
        plan['filterSuggestions'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        sunday.click()
        expect(ideas).to_have_count(0)
        pins.first.click()
        more.click()
        expect(options.last).to_contain_text('Sunday, Jan 24, 2027')
        pins.last.click()
        picker.select_option('2027-01-10')
        limit.select_option(cap)
        early.click()
        expect(changes).to_have_count(3)
        expect(changes.first).to_contain_text('Add Friday')
        expect(changes.nth(1)).to_contain_text('Raise task limit to ' + ('2' if farmer else '3'))
        expect(changes.last).to_contain_text('Include dates after the deadline')
        expect(changes.last).to_contain_text('2 dates · Jan 17, 2027 · 11 days after deadline')
        for lang, title in [('fil', 'Mga mungkahing filter'), ('ceb', 'Mga sugyot nga filter'), ('en', 'Filter suggestions')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(ideas).to_contain_text(title)
            expect(changes).to_have_count(3)
            expect(picker).to_have_value('2027-01-10')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200, 360):
                page.set_viewport_size(dict(width=width, height=3900))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'ideas-{role}-{width}.png')
            if farmer:
                panel = form.locator('.visit-free-dates')
                panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'ideas-panel.png')
        changes.first.click()
        expect(options).to_have_count(1)
        expect(options.first).to_contain_text('Friday, Jan 1, 2027')
        expect(undo).to_be_focused()
        undo.click()
        expect(changes.first).to_be_focused()
        changes.nth(1).click()
        expect(limit).to_have_value('2' if farmer else '3')
        expect(options).to_have_count(1)
        expect(options.first).to_contain_text('Sunday, Jan 3, 2027')
        undo.click()
        expect(limit).to_have_value(cap)
        review.click()
        expect(ideas).to_have_count(0)
        refs.last.click()
        find.click()
        expect(changes).to_have_count(2)
        changes.last.click()
        expect(options).to_have_count(2)
        expect(options.first).to_contain_text('Sunday, Jan 17, 2027')
        expect(options.last).to_contain_text('Sunday, Jan 31, 2027')
        undo.click()
        earlier.click()
        expect(changes.last).to_contain_text('1 date · Jan 17, 2027')
        changes.last.click()
        expect(options).to_have_count(1)
        undo.click()
        review.click()
        expect(changes).to_have_count(3)
        changes.last.click()
        expect(early).to_have_attribute('aria-pressed', 'false')
        compare.click()
        expect(undo).to_be_visible()
        expect(picker).to_have_value('2027-01-10')
        expect(options).to_have_count(2)
        options.first.click()
        undo.click()
        expect(picker).to_have_value('2027-01-17')
        expect(early).to_have_attribute('aria-pressed', 'true')
        action.click()
        expect(page.locator('dialog[open]')).to_contain_text('Sunday, Jan 17, 2027')
        page.locator('dialog [value=cancel]').click()
        assert not writes
        changes.first.click()
        early.click()
        expect(undo).to_have_count(0)
        toggle.click()
        toggle.click()
        expect(ideas).to_have_count(0)
        expect(limit).to_have_value('')
        if farmer:
            base['flags']['stale'] = True
            compare.click()
            expect(ideas).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            sunday.click()
            limit.select_option('0')
            early.click()
            changes.last.click()
            options.first.click()
            action.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 17, 2027')
            expect(undo).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3164'},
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
    print('Phase 58 filter suggestions, undo, roles, comparisons, languages, refresh and confirmation passed.')
