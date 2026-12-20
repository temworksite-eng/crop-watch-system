"""Run the real requests after a decline against synthetic role-specific snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3150'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
case = '/incidents/' + qa['CASE']


def check(browser, width, role):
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
                                       'fieldlensDateSuggestions': True, 'fieldlensDeclinedDates': True,
                                       'fieldlensReplacementRequests': enabled})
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
            return route.fulfill(json={**base, 'role': role, 'filter': 'available', 'items': [],
                                       'counts': dict(available=0, today=0, passed=0)})
        if url.path == '/api/fieldlens/replacement-requests':
            assert route.request.method == 'GET'
            reads.append(url.query)
            if status != 200:
                return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            bucket = args['filter'][0]
            number = int(args['page'][0])
            counts = dict(pending=18, replacements=17, expired=1, decisions=0)
            if cleared:
                counts = dict(pending=1, replacements=0, expired=0, decisions=0)
            rows = []
            for i in range(min(15, counts[bucket]-(number-1)*15)):
                index = (number-1)*15+i
                due = '2026-12-18' if not index else '2026-12-21'
                row = dict(id=qa['CASE'] if not i else qa['CASE'][:-3]+str(500+i),
                           ref=f'CW-{number}-{i+1:03}', state='pending', due=due, updated='2026-12-19T05:30:00Z',
                           requested='2026-12-19' if not index else '2026-12-23',
                           **({'crop': 'Corn'} if farmer else {}))
                if index < counts['replacements']:
                    row.update(previousDecline=dict(date='2026-12-23' if index == 1 else '2026-12-22',
                                                    declinedAt='2026-12-18T05:30:00Z'))
                rows.append(row)
            return route.fulfill(json={**base, 'page': number, 'filter': bucket, 'role': role,
                                       'counts': counts, 'items': rows})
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
    expect(button('declines')).to_be_visible()
    assert not reads
    button('inbox').click()
    expect(button('pending')).to_have_text('Pending (18)')
    expect(button('replacements')).to_have_text('After a decline (17)')
    button('expired').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(panel).to_contain_text('Date passed')
    button('decisions').click()
    expect(panel).to_contain_text('No date requests')
    button('replacements').click()
    expect(panel.locator('li')).to_have_count(3)
    expect(panel).to_contain_text('Official deadline · Dec 21, 2026')
    expect(panel).to_contain_text('Requested · Dec 19, 2026')
    expect(panel).to_contain_text('Previously declined · Dec 22, 2026')
    expect(panel).to_contain_text('Previously declined, now requested · Dec 23, 2026')
    expect(panel).to_contain_text({'technician': 'Review date request', 'administrator': 'View request',
                                   'farmer': 'Manage request'}[role])
    expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_be_visible()
    assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'center', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / f'replacement-{role}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    for lang, title in [('fil', 'Pagkatapos tumanggi'), ('ceb', 'Human sa pagbalibad'), ('en', 'After a decline')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(button('replacements')).to_contain_text(title)
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-001')
    panel.locator('.daily-reason').first.click()
    expect(page).to_have_url(host+case+'#case-visit')
    page.go_back()
    expect(panel).to_contain_text('CW-2-001')
    expect(button('replacements')).to_have_attribute('aria-pressed', 'true')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not load date requests')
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
    expect(panel).to_contain_text('No date requests in this view.')
    expect(panel.locator('li')).to_have_count(0)
    expect(button('previous')).to_have_count(0)
    expect(button('replacements')).to_have_attribute('aria-pressed', 'true')
    assert reads[-1] == 'filter=replacements&page=1'
    button('tasks').click()
    expect(button('all')).to_be_visible()
    status = 404
    button('inbox').click()
    expect(button('pending')).to_have_text('Pending (0)')
    expect(button('replacements')).to_have_count(0)
    expect(button('declines')).to_be_visible()
    enabled = False
    count = len(reads)
    page.reload()
    button('tasks').click()
    button('inbox').click()
    expect(button('pending')).to_have_text('Pending (0)')
    expect(button('replacements')).to_have_count(0)
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


def check_form(browser):
    fixture = runpy.run_path(str(Path(__file__).with_name('fieldlens-visit-date-alternative-check.py')))
    fixture['qa']['handle'].__globals__['HOST'] = host
    fixture['open_report'].__globals__.update(host=host)
    stamp, plan, pref = fixture['fixture']['stamp'], fixture['plan'], fixture['preference']
    pref.update(state='pending', revision=4, updated=stamp, date='2027-01-03')
    plan.update(dateAlternative=True, dateRequest=pref, previousDecline=dict(date='2027-01-02', declinedAt=stamp))
    page, box = fixture['open_report'](browser, 'technician', 375)
    expect(box).to_contain_text('Previously declined · Jan 2, 2027')
    box.locator('[data-compare]').click()
    box.locator('[data-use-alternative]').click()
    picker = box.locator('[data-alternative]')
    expect(picker).not_to_have_value('2027-01-02')
    expect(picker).not_to_have_value('')
    picker.select_option('2027-01-02')
    warning = 'The farmer previously declined this date.'
    expect(box).to_contain_text(warning)
    if os.getenv('CROPWATCH_RESOLUTION_PREVIEW'):
        page.set_viewport_size({'width': 375, 'height': 1950})
        box.locator('.date-request').screenshot(path=Path(os.environ['CROPWATCH_RESOLUTION_PREVIEW']) / 'replacement-compare.png')
    box.locator('[data-date-action=suggest]').click()
    expect(page.locator('dialog[open]')).to_contain_text(warning)
    page.keyboard.press('Escape')
    assert not fixture['writes']
    page.context.close()
    pref.update(date='2027-01-02')
    for role in ['farmer', 'administrator', 'technician']:
        page, box = fixture['open_report'](browser, role, 360)
        expect(box).to_contain_text('You have now requested' if role == 'farmer' else 'The farmer now requests')
        if role == 'technician':
            expect(box.locator('[data-date-action=accept]')).to_be_enabled()
        if role == 'administrator':
            expect(box.locator('[data-date-action],[data-alternative]')).to_have_count(0)
        assert box.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        page.context.close()
    assert not fixture['writes'] and not fixture['fixture']['errors']


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3150'},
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
                    check_form(browser)
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Phase 46 replacement requests, roles, visit links, pagination, language, offline, retry and flag checks passed.')
