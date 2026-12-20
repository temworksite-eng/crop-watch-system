"""Run the real suggested dates inbox against synthetic role-specific snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3147'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
case = '/incidents/' + qa['CASE']


def check(browser, width, role, compare=False):
    ctx = browser.new_context(viewport={'width': width, 'height': 850}, reduced_motion='reduce',
                              service_workers='block', timezone_id='America/Los_Angeles')
    errors, reads = [], []
    status, enabled, cleared = 200, True, False
    farmer = role == 'farmer'
    flags = {'farmer': 'fieldlensFarmerActions', 'technician': 'fieldlensPriorities',
             'administrator': 'fieldlensAdminDesk'}
    base = dict(today='2026-12-20', asOf='2026-12-19T23:01:00Z', page=1)

    def handle(route):
        url = urlsplit(route.request.url)
        if url.path == '/api/work-summary':
            return route.fulfill(json={'totals': {}, flags[role]: True, 'fieldlensWeek': True, 'fieldlensVisitTasks': True, 'fieldlensDateInbox': True,
                                       'fieldlensDateSuggestions': enabled})
        if url.path in ['/api/fieldlens/'+key for key in ('admin-desk', 'priorities', 'farmer-actions')]:
            assert parse_qs(url.query)['page'] == ['1']
            return route.fulfill(json=dict(**base, counts=dict(action=0, waiting=0), items=[]))
        if url.path == '/api/fieldlens/visit-tasks':
            return route.fulfill(json={**base, 'role': role, 'filter': 'all', 'items': [],
                                       'counts': dict(all=0, farmer=0, technician=0, overdue=0)})
        if url.path == '/api/fieldlens/date-inbox':
            return route.fulfill(json={**base, 'role': role, 'filter': 'pending', 'items': [],
                                       'counts': dict(pending=0, expired=0, decisions=0)})
        if url.path == '/api/fieldlens/date-suggestions':
            assert route.request.method == 'GET'
            reads.append(url.query)
            if status != 200:
                return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            bucket = args['filter'][0]
            number = int(args['page'][0])
            counts = dict(available=17, today=1, passed=2)
            if cleared:
                counts = dict(available=0, today=0, passed=0)
            rows = []
            for i in range(min(15, counts[bucket]-(number-1)*15)):
                suggested = '2026-12-19' if bucket == 'passed' else (
                    '2026-12-20' if not i and number == 1 else '2026-12-23')
                rows.append(dict(id=qa['CASE'] if not i else qa['CASE'][:-3]+str(500+i),
                                 ref=f'CW-{number}-{i+1:03}', state='kept', suggested=suggested,
                                 requested='2026-12-18', due='2026-12-21',
                                 updated='2026-12-18T05:30:00Z', **({'crop': 'Corn'} if farmer else {})))
            return route.fulfill(json={**base, 'page': number, 'filter': bucket, 'role': role,
                                       'counts': counts, 'items': rows, 'suggestionCompare': compare})
        return qa['handle'](route, qa['ACTORS'][role])

    ctx.route('**/*', handle)
    page = ctx.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)
    page.goto(host+'/'+role)
    panel = page.locator('#priorities')
    button = lambda key: panel.locator(f'[data-key="{key}"]')
    expect(button('tasks')).to_be_visible()
    expect(button('week')).to_be_visible()
    assert not reads
    button('tasks').click()
    expect(button('suggestions')).to_be_visible()
    assert not reads
    button('inbox').click()
    expect(button('pending')).to_have_text('Pending (0)')
    button('suggestions').click()
    expect(button('available')).to_have_text('Available (17)')
    expect(panel.locator('li')).to_have_count(3)
    expect(panel).to_contain_text('Official deadline · Dec 21, 2026')
    expect(panel).to_contain_text('Requested · Dec 18, 2026')
    expect(panel).to_contain_text('Suggested · Dec 20, 2026 · Today')
    if compare:
        expect(panel).to_contain_text('1 day before deadline')
        expect(panel).to_contain_text('2 days after deadline')
        expect(panel).not_to_contain_text('Other tasks')
        expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_be_visible()
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
            page.set_viewport_size({'width': width, 'height': 2000})
            panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'compare-home-{role}.png')
        button('passed').click()
        expect(panel).to_contain_text('2 days before deadline')
        expect(panel).to_contain_text('Suggested · Dec 19, 2026 · Passed')
        assert not errors, errors
        ctx.close()
        return
    expect(panel).to_contain_text({'technician': 'Review follow-up', 'administrator': 'View decision',
                                   'farmer': 'Review suggestion'}[role])
    expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_be_visible()
    assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'center', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'suggestions-{role}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    for lang, title in [('fil', 'Mga iminungkahing petsa'), ('ceb', 'Mga gisugyot nga petsa'), ('en', 'Suggested dates')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(title)
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    button('today').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(button('today')).to_have_attribute('aria-pressed', 'true')
    button('passed').click()
    expect(panel.locator('li')).to_have_count(2)
    expect(panel.locator('li').first).to_contain_text('Suggested · Dec 19, 2026 · Passed')
    if farmer:
        expect(panel.locator('li').first).to_contain_text('Choose another date')
    button('available').click()
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-001')
    panel.locator('.daily-reason').first.click()
    expect(page).to_have_url(host+case+'#case-visit')
    page.go_back()
    expect(panel).to_contain_text('CW-2-001')
    expect(button('available')).to_have_attribute('aria-pressed', 'true')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not load suggested dates')
    expect(panel.locator('li')).to_have_count(0)
    status = 200
    button('refresh').click()
    expect(panel).to_contain_text('CW-2-001')
    ctx.set_offline(True)
    expect(panel).to_contain_text('Reconnect')
    ctx.set_offline(False)
    expect(panel).to_contain_text('CW-2-001')
    # Another participant resolves the last remaining tasks. Page two vanishes.
    cleared = True
    button('refresh').click()
    expect(panel).to_contain_text('No suggested dates in this view.')
    expect(panel.locator('li')).to_have_count(0)
    expect(button('previous')).to_have_count(0)
    expect(button('available')).to_have_attribute('aria-pressed', 'true')
    assert reads[-1] == 'filter=available&page=1'
    button('tasks').click()
    expect(button('all')).to_be_visible()
    status = 404
    button('suggestions').click()
    expect(button('suggestions')).to_have_count(0)
    expect(button('inbox')).to_be_visible()
    expect(button('all')).to_be_visible()
    button('tasks').click()
    expect(button('week')).to_be_visible()
    enabled = False
    count = len(reads)
    page.reload()
    button('tasks').click()
    expect(button('all')).to_be_visible()
    expect(button('suggestions')).to_have_count(0)
    expect(button('inbox')).to_be_visible()
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3147'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local priorities server exited.')
                try:
                    with urlopen(host+'/healthz', timeout=1):
                        break
                except OSError:
                    sleep(0.2)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'))
                try:
                    check(browser, 1370, 'administrator')
                    check(browser, 360, 'farmer')
                    check(browser, 390, 'technician')
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Phase 43 suggested dates, roles, visit links, pagination, language, offline, retry and flag checks passed.')
