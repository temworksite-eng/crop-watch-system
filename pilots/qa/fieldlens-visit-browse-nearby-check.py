"""Phase 61. Browse both sides of a selection without losing the original draft."""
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
host = 'http://127.0.0.1:3167'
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
        plan['locateDate'] = True
        plan['nearbyDates'] = True
        plan.pop('browseNearby', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['browseNearby'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'browse-administrator-360.png')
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
        near = form.locator('[data-finder=nearby]')
        panel = form.locator('.nearby-options')
        matches = panel.locator('[data-finder^="nearby-"]')
        pins = panel.locator('[data-finder^="pin-nearby-"]')
        closest = panel.locator('[data-finder=browse-closest]')
        earlier = panel.locator('[data-finder=browse-earlier]')
        later = panel.locator('[data-finder=browse-later]')
        next_page = panel.locator('[data-finder=browse-next]')
        back = panel.locator('[data-finder=browse-back]')
        compare.click()
        toggle.click()
        picker.select_option(chosen)
        near.click()
        expect(matches).to_have_count(2)
        expect(earlier).to_have_count(0)
        expect(pins).to_have_count(0)
        plan['browseNearby'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        compare.click()
        toggle.click()
        picker.select_option(chosen)
        near.click()
        expect(closest).to_have_attribute('aria-pressed', 'true')
        expect(earlier).to_have_text('Earlier · 19')
        expect(later).to_have_text('Later · 7')
        expect(matches).to_have_count(2)
        pins.first.click()
        expect(pins.first).to_be_focused()
        earlier.click()
        expect(matches).to_have_count(3)
        expect(back).to_be_disabled()
        expect(pins.first).to_have_attribute('aria-pressed', 'true')
        expect(matches.first).to_contain_text('Jan 23, 2027')
        expect(matches.last).to_contain_text('Jan 21, 2027')
        next_page.click()
        expect(matches.first).to_be_focused()
        expect(matches.first).to_contain_text('Jan 20, 2027')
        expect(panel).to_contain_text('Page 2 of 7')
        pins.first.click()
        expect(picker).to_have_value(chosen)
        for lang, title in [('fil', 'Mas maaga'), ('ceb', 'Mas sayo'), ('en', 'Earlier')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(earlier).to_have_text(title+' · 19')
            expect(picker).to_have_value(chosen)
            expect(pins.first).to_have_attribute('aria-pressed', 'true')
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200, 360):
                page.set_viewport_size(dict(width=width, height=4900))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'browse-{role}-{width}.png')
            if farmer:
                panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'browse-panel.png')
        later.click()
        expect(matches.first).to_contain_text('Jan 25, 2027')
        expect(panel).to_contain_text('Page 1 of 3')
        next_page.click()
        expect(matches.first).to_contain_text('Jan 28, 2027')
        pins.first.click()
        expect(pins.last).to_be_disabled()
        expect(panel).to_contain_text('Remove a date to add another')
        expect(review).to_contain_text('3 / 3')
        review.click()
        expect(near).to_have_count(0)
        expect(options).to_have_count(3)
        review.click()
        expect(pins.first).to_have_attribute('aria-pressed', 'true')
        pins.first.click()
        expect(pins.last).to_be_enabled()
        next_page.click()
        expect(next_page).to_be_disabled()
        expect(matches).to_have_count(1)
        expect(matches.first).to_contain_text('Jan 31, 2027')
        back.click()
        expect(matches.first).to_be_focused()
        early.click()
        expect(closest).to_have_attribute('aria-pressed','true')
        expect(later).to_have_count(0)
        expect(earlier).to_have_text('Earlier · 2')
        expect(picker).to_have_value(chosen)
        show.click()
        expect(undo).to_be_visible()
        earlier.click()
        next_page.click()
        compare.click()
        expect(pins.first).to_have_attribute('aria-pressed','true')
        expect(picker).to_have_value(chosen)
        matches.first.click()
        expect(picker).to_have_value('2027-01-20')
        expect(form.locator('[data-free-date="2027-01-20"]')).to_be_focused()
        expect(near).to_have_attribute('aria-expanded','false')
        undo.click()
        expect(picker).to_have_value('2027-01-20')
        expect(early).to_have_attribute('aria-pressed','true')
        action.click()
        expect(page.locator('dialog[open]')).to_contain_text('Wednesday, Jan 20, 2027')
        page.locator('dialog [value=cancel]').click()
        assert not writes
        if farmer:
            base['flags']['stale'] = True
            compare.click()
            expect(near).to_have_count(0)
            expect(action).to_be_disabled()
            base['flags']['stale'] = False
            reload.click()
            expect(form).to_contain_text('If approved')
            compare.click()
            toggle.click()
            picker.select_option(chosen)
            near.click()
            earlier.click()
            next_page.click()
            matches.first.click()
            action.click()
            page.locator('dialog [value=confirm]').click()
            expect(form).to_contain_text('Requested date · Jan 20, 2027')
            expect(near).to_have_count(0)
        page.context.close()
    assert writes == ['request'] and plan['due'] == '2027-01-06'
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3167'},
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
    print('Phase 61 closest, earlier, later, paging, language, undo, shortlist limits, refresh and confirmation passed.')
