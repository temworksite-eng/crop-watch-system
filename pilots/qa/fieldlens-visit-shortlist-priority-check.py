"""Phase 63. Compare saved dates without changing the draft or official deadline."""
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
host = 'http://127.0.0.1:3173'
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
        plan['browseNearby'] = True
        plan['shortlistSwap'] = True
        plan.pop('shortlistPriority', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['shortlistPriority'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'priority-administrator-360.png')
            page.context.close()
            continue
        farmer = role == 'farmer'
        picker = form.locator('[data-preferred]' if farmer else '[data-alternative]')
        compare = box.locator('[data-compare-preferred]' if farmer else '[data-compare]')
        action = form.locator('[data-date-action=request]' if farmer else '[data-date-action=suggest]')
        review = form.locator('[data-finder=review]')
        chosen = '2027-01-24'
        near = form.locator('[data-finder=nearby]')
        panel = form.locator('.nearby-options')
        matches = panel.locator('[data-finder^="nearby-"]')
        pins = panel.locator('[data-finder^="pin-nearby-"]')
        earlier = panel.locator('[data-finder=browse-earlier]')
        next_page = panel.locator('[data-finder=browse-next]')
        add = panel.locator('[data-finder^="swap-near-2027-01-20-"]')
        swap = form.locator('.shortlist-swap')
        replace = swap.locator('[data-finder^="replace-"]')
        restore = form.locator('[data-finder=undoSwap]')
        ref = form.locator('[data-finder="reference-2027-01-23"]')
        def fill():
            compare.click()
            toggle.click()
            picker.select_option(chosen)
            near.click()
            earlier.click()
            for i in range(3):
                pins.nth(i).click()
            expect(review).to_contain_text('3 / 3')
            next_page.click()


        priorities = form.locator('.shortlist-priority')
        anchor = priorities.locator('[data-finder^="anchor-"]')
        light = priorities.locator('[data-finder=priority-lightest]')
        closest = priorities.locator('[data-finder=priority-nearest]')
        fill()
        review.click()
        expect(priorities).to_have_count(0)
        plan['shortlistPriority'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        fill()
        review.click()
        expect(priorities).to_contain_text('Matching saved dates · 3 / 3')
        expect(priorities).to_contain_text('All matching dates are past the deadline')
        expect(anchor).to_contain_text('Jan 21, 2027')
        ref.click()
        expect(priorities).to_contain_text('2 days earlier')
        light.focus()
        light.press('Enter')
        expect(light).to_be_focused()
        expect(light).to_have_attribute('aria-pressed','true')
        expect(priorities).to_contain_text('Same task count')
        for lang, label in [('fil','Pinakakaunting gawain'),('ceb','Pinakagamay nga buluhaton'),('en','Fewest tasks')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(light).to_contain_text(label)
            expect(picker).to_have_value(chosen)
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200,360):
                page.set_viewport_size(dict(width=width,height=5800))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'priority-{role}-{width}.png')
            if farmer:
                priorities.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'priority-panel.png')
        closest.click()
        expect(closest).to_have_attribute('aria-pressed','true')
        anchor.click()
        selected = form.locator('[data-finder=reference-2027-01-21]')
        expect(selected).to_be_focused()
        expect(selected).to_have_attribute('aria-pressed','true')
        expect(anchor).to_have_count(0)
        form.locator('[data-finder=earlier]').click()
        expect(priorities).to_have_count(0)
        form.locator('[data-finder=earlier]').click()
        review.click()
        early.click()
        review.click()
        expect(priorities).to_contain_text('No saved dates match')
        expect(anchor).to_have_count(0)
        review.click()
        early.click()
        earlier.click()
        next_page.click()
        add.click()
        replace.filter(has_text='Jan 23, 2027').click()
        review.click()
        expect(anchor).to_contain_text('Jan 20, 2027')
        restore.click()
        expect(closest).to_have_attribute('aria-pressed','true')
        expect(anchor).to_have_count(0)
        expect(picker).to_have_value(chosen)
        assert not writes
        options.first.click()
        action.click()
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
            fill()
            add.click()
            replace.first.click()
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
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3173'},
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
    print('Phase 63 priorities, keyboard, reference, filters, swap, undo, stale, language and confirmation passed.')
