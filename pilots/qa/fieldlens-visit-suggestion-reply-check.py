"""Phase 44. Decline a suggestion and review the reply on real web screens."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

base = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-preferred-dates-check.py')))
fixture, plan, preference, writes = (base[k] for k in ('fixture', 'plan', 'preference', 'writes'))
qa = base['qa']
host = 'http://127.0.0.1:3148'
qa['handle'].__globals__['HOST'] = host
open_report = base['open_report']
conflict = False


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path.endswith('/resolution/suggestion-reply'):
        assert role == 'farmer' and req.method == 'PUT'
        assert req.post_data_json == dict(action='decline', visitRevision=3, feedbackRevision=2,
                                          revision=1, requestRevision=2, date='2027-01-02')
        if conflict:
            return route.fulfill(status=409, json={'error': 'Conflict'})
        writes.append('decline')
        preference.update(revision=3)
        plan.pop('canDeclineSuggestion')
        plan['suggestionReply'] = dict(date=plan.pop('alternative'), declinedAt=fixture['stamp'])
        return route.fulfill(json=plan)
    return base['handle'](route, role)


open_report.__globals__.update(handle=handle, host=host)


def preview(page, box, role):
    form = box.locator('.date-request')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        page.set_viewport_size({'width': page.viewport_size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'reply-{role}.png')


def exercise(browser):
    global conflict
    plan.update(dateRequest=preference, preferredDates=True, alternative='2027-01-02')
    preference.update(state='kept', revision=2, updated=fixture['stamp'], date='2027-01-03')
    page, box = open_report(browser, 'farmer', 360)
    decline = box.locator('[data-date-action=decline]')
    expect(box.locator('[data-use-offer]')).to_be_visible()
    expect(decline).to_have_count(0)
    plan['canDeclineSuggestion'] = True
    box.locator('[data-feedback=refresh]').click()
    expect(decline).to_be_enabled()
    box.locator('[data-use-offer]').click()
    expect(decline).to_be_disabled()
    box.locator('[data-preferred]').select_option('')
    for lang, label in [('fil', 'Tanggihan ang mungkahi'), ('ceb', 'Balibari ang sugyot'), ('en', 'Decline suggestion')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(decline).to_have_text(label)
        assert box.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    preview(page, box, 'farmer')
    decline.click()
    dialog = page.locator('dialog[open]')
    for label in ['Jan 1, 2027', 'Jan 2, 2027', 'The technician will be notified.']:
        expect(dialog).to_contain_text(label)
    dialog.locator('[value=cancel]').click()
    assert not writes
    conflict = True
    decline.click()
    dialog.locator('[value=confirm]').click()
    expect(decline).to_have_count(0)
    assert not writes
    conflict = False
    box.locator('[data-feedback=refresh]').click()
    decline.click()
    dialog.locator('[value=confirm]').click()
    expect(box).to_contain_text('You declined the suggestion · Jan 2, 2027')
    expect(decline).to_have_count(0)
    expect(box.locator('[data-use-offer]')).to_have_count(0)
    expect(box.locator('[data-preferred]')).to_be_enabled()
    assert writes == ['decline'] and plan['due'] == '2027-01-01'
    preview(page, box, 'confirmed')
    page.context.close()
    for role, width in [('technician', 375), ('administrator', 1200)]:
        page, box = open_report(browser, role, width)
        expect(box).to_contain_text('Farmer declined the suggestion · Jan 2, 2027')
        expect(box).to_contain_text('Technician kept the original deadline · Jan 1, 2027')
        expect(box.locator('[data-date-action],[data-use-offer]')).to_have_count(0)
        preview(page, box, role)
        page.context.close()
    plan.pop('suggestionReply')
    plan.update(alternative='2026-12-30', canDeclineSuggestion=True)
    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('This suggestion has passed.')
    expect(box.locator('[data-use-offer]')).to_have_count(0)
    expect(box.locator('[data-date-action=decline]')).to_be_enabled()
    page.context.close()
    assert not fixture['errors'], fixture['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3148'},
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
    print('Phase 44 farmer reply, cancel, stale conflict, deadline, expired suggestion, roles and rollback passed.')
