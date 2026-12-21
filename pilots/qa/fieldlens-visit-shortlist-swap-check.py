"""Phase 62. Replace a date from a full shortlist without changing a draft."""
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
host = 'http://127.0.0.1:3168'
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
        plan.pop('shortlistSwap', None)
        page, box = open_report(browser, role, 360)
        page.set_default_timeout(15000)
        form = box.locator('.date-request')
        expect(form).to_contain_text('If approved')
        toggle = form.locator('[data-finder=toggle]')
        early = form.locator('[data-finder=before]')
        options = form.locator('[data-free-date]')
        reload = box.locator('[data-feedback=refresh]')
        if role == 'administrator':
            plan['shortlistSwap'] = True
            reload.click()
            expect(form).to_contain_text('If approved')
            expect(form).to_contain_text('New deadline · Monday, Jan 4, 2027')
            expect(form.locator('button,select')).to_have_count(0)
            expect(form).not_to_contain_text('Your other tasks')
            if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'swap-administrator-360.png')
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
        earlier = panel.locator('[data-finder=browse-earlier]')
        next_page = panel.locator('[data-finder=browse-next]')
        main_swap = form.locator('[data-finder^="swap-main-"]')
        add = panel.locator('[data-finder^="swap-near-2027-01-20-"]')
        swap = form.locator('.shortlist-swap')
        replace = swap.locator('[data-finder^="replace-"]')
        cancel = swap.locator('[data-finder=cancelSwap]')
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

        fill()
        expect(pins.first).to_be_disabled()
        expect(add).to_have_count(0)
        plan['shortlistSwap'] = True
        reload.click()
        expect(form).to_contain_text('Monday, Jan 4, 2027')
        fill()
        review.click()
        ref.click()
        expect(ref).to_have_attribute('aria-pressed','true')
        review.click()
        add.click()
        expect(swap.locator('strong')).to_be_focused()
        expect(replace).to_have_count(3)
        expect(swap).to_contain_text('Jan 20, 2027')
        expect(swap).to_contain_text('3 days earlier')
        expect(swap).to_contain_text('Replacing the reference clears it')
        expect(picker).to_have_value(chosen)
        for lang, label in [('fil', 'Kanselahin ang pagpapalit'), ('ceb', 'Kanselaha ang pag-ilis'), ('en', 'Cancel replacement')]:
            page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
            expect(cancel).to_have_text(label)
            expect(picker).to_have_value(chosen)
            assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            for width in (1200,360):
                page.set_viewport_size(dict(width=width, height=5800))
                assert form.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                form.evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
                form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'swap-{role}-{width}.png')
            if farmer:
                swap.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'swap-panel.png')
        cancel.click()
        expect(add).to_be_focused()
        expect(restore).to_have_count(0)
        add.click()
        replace.filter(has_text='Jan 23, 2027').click()
        expect(restore).to_be_focused()
        expect(picker).to_have_value(chosen)
        expect(review).to_contain_text('3 / 3')
        review.click()
        expect(ref).to_have_count(0)
        expect(form.locator('[data-free-date="2027-01-20"]')).to_have_count(1)
        restore.click()
        expect(ref).to_have_attribute('aria-pressed','true')
        form.locator('[data-finder=earlier]').click()
        main_swap.first.click()
        expect(replace).to_have_count(3)
        replace.filter(has_text='Jan 23, 2027').click()
        expect(ref).to_have_count(0)
        restore.click()
        expect(ref).to_have_attribute('aria-pressed','true')
        review.click()
        main_swap.first.click()
        replace.filter(has_text='Jan 21, 2027').click()
        expect(restore).to_be_visible()
        early.click()
        expect(restore).to_be_visible()
        show.click()
        expect(undo).to_be_visible()
        restore.click()
        undo.click()
        expect(picker).to_have_value(chosen)
        expect(early).to_have_attribute('aria-pressed','true')
        early.click()
        earlier.click()
        next_page.click()
        add.click()
        compare.click()
        expect(swap).to_have_count(0)
        expect(add).to_be_visible()
        add.click()
        replace.filter(has_text='Jan 22, 2027').click()
        matches.first.click()
        expect(picker).to_have_value('2027-01-20')
        restore.click()
        expect(picker).to_have_value('2027-01-20')
        assert not writes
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
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3168'},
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
    print('Phase 62 replace, cancel, undo, reference restoration, filters, schedule refresh, language and confirmation passed.')
