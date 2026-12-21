"""Phase 59. Locate a manual date without changing the saved request or bypassing visits."""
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
host = 'http://127.0.0.1:3165'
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
        plan['filterSuggestions'] = True
        plan.pop('locateDate', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['locateDate'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'locate-administrator-360.png')
            page.context.close()
            continue
        farmer = role == 'farmer'
        picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
        compare = box.locator('[data-compare-preferred]' if farmer else '[data-compare]')
        action = form.locator('[data-date-action=request]' if farmer else '[data-date-action=suggest]')
        review = form.locator('[data-finder=review]')
        limit = form.locator('[data-task-limit]')
        hint = form.locator('.selected-date-hint')
        show = hint.locator('button')
        undo = form.locator('[data-finder=undoFilters]')
        chosen = '2027-01-24'
        target = form.locator('[data-free-date="2027-01-24"]')
        pin = form.locator('[data-shortlist="2027-01-24"]')
        compare.click()
        toggle.click()
        picker.select_option(chosen)
        expect(hint).to_have_count(0)
        plan['locateDate'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        expect(hint).to_have_count(0)
        picker.select_option(chosen)
        expect(show).to_have_text('Find my selected date')
        expect(hint).to_contain_text('Page 9 of 9')
        show.click()
        expect(target).to_be_focused()
        expect(target).to_have_attribute('aria-pressed', 'true')
        expect(hint).to_have_count(0)
        expect(undo).to_have_count(0)
        pin.click()
        form.locator('[data-finder=day5]').click()
        cap = '0' if farmer else '1'
        limit.select_option(cap)
        early.click()
        expect(options).to_have_count(1)
        expect(hint).to_contain_text('Sunday, Jan 24, 2027')
        expect(hint).to_contain_text('18 days after deadline')
        expect(hint).to_contain_text('Include dates after the deadline + Add Sunday + Raise task limit to ' + ('3' if farmer else '4'))
        for lang, title in [('fil', 'Baguhin ang mga filter at ipakita ang petsa'),
                            ('ceb', 'Usba ang mga filter ug ipakita ang petsa'), ('en', 'Adjust filters and show date')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(show).to_have_text(title)
            expect(picker).to_have_value(chosen)
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200, 360):
                page.set_viewport_size(dict(width=width, height=3900))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'locate-{role}-{width}.png')
            if farmer:
                panel = form.locator('.visit-free-dates')
                panel.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'locate-panel.png')
        review.click()
        expect(hint).to_have_count(0)
        review.click()
        show.click()
        expect(target).to_be_focused()
        expect(limit).to_have_value('3' if farmer else '4')
        expect(pin).to_have_attribute('aria-pressed', 'true')
        expect(early).to_have_attribute('aria-pressed', 'false')
        form.locator('[data-finder=back]').click()
        expect(show).to_have_text('Find my selected date')
        show.click()
        expect(target).to_be_focused()
        undo.click()
        expect(show).to_be_focused()
        expect(limit).to_have_value(cap)
        expect(early).to_have_attribute('aria-pressed', 'true')
        expect(picker).to_have_value(chosen)
        for value, label in [('2027-01-02', 'Confirmed visits'), ('2027-01-05', 'Proposed visits')]:
            picker.select_option(value)
            expect(hint).to_contain_text(label)
            expect(show).to_have_count(0)
            expect(picker).to_have_value(value)
        picker.select_option(chosen)
        show.click()
        compare.click()
        expect(undo).to_be_visible()
        expect(target).to_have_attribute('aria-pressed', 'true')
        undo.click()
        action.click()
        expect(page.locator('dialog[open]')).to_contain_text('Sunday, Jan 24, 2027')
        page.locator('dialog [value=cancel]').click()
        assert not writes
        if farmer:
            base['flags']['stale'] = True
            compare.click()
            expect(hint).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            picker.select_option(chosen)
            show.click()
            action.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 24, 2027')
            expect(hint).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3165'},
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
    print('Phase 59 selected date, paging, filter changes, exclusions, undo, language and confirmation passed.')
