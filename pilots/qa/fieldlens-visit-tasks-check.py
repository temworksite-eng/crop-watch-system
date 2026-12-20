"""Run the real post-visit task list against synthetic role-specific snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3138'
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
            return route.fulfill(json={'totals': {}, flags[role]: True, 'fieldlensWeek': True, 'fieldlensVisitTasks': enabled})
        if url.path in ['/api/fieldlens/'+key for key in ('admin-desk', 'priorities', 'farmer-actions')]:
            assert parse_qs(url.query)['page'] == ['1']
            return route.fulfill(json=dict(**base, counts=dict(action=0, waiting=0), items=[]))
        if url.path == '/api/fieldlens/visit-tasks':
            assert route.request.method == 'GET'
            reads.append(url.query)
            if status != 200:
                return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            bucket = args['filter'][0]
            number = int(args['page'][0])
            if cleared:
                return route.fulfill(json={**base, 'page': number, 'filter': bucket, 'role': role,
                                           'counts': dict(all=0, farmer=0, technician=0, overdue=0), 'items': []})
            stages = ['planned', 'reopened', 'pending', 'open'] + ['open'] * 12
            if bucket == 'farmer':
                stages = ['reported']
            elif bucket == 'all':
                stages.insert(0 if farmer else len(stages), 'reported')
            rows = []
            for i, stage in enumerate(stages[(number-1)*15:number*15]):
                rows.append(dict(id=qa['CASE'] if not i else qa['CASE'][:-3]+str(500+i),
                                 ref=f'CW-{number}-{i+1:03}', stage=stage, day='2026-12-17',
                                 due='2026-12-19' if stage == 'planned' else None,
                                 **({'crop': 'Corn'} if farmer else {})))
            return route.fulfill(json={**base, 'page': number, 'filter': bucket, 'role': role,
                                       'counts': dict(all=17, farmer=1, technician=16, overdue=1), 'items': rows})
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
    expect(button('all')).to_have_text('All open (17)')
    expect(panel).to_contain_text('Overdue plans (1)')
    expect(panel.locator('li')).to_have_count(3)
    expect(panel).to_contain_text('Past due')
    expect(panel).to_contain_text({'technician': 'Follow up on the plan', 'administrator': 'View only',
                                   'farmer': 'Did the follow-up resolve your concern?'}[role])
    expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_be_visible()
    assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    if os.getenv('CROPWATCH_PRIORITIES_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'center', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_PRIORITIES_PREVIEW']) / f'tasks-{role}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    for lang, title in [('fil', 'Pagkatapos ng pagbisita'), ('ceb', 'Human sa pagbisita'), ('en', 'After visits')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(title)
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    button('farmer').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(button('farmer')).to_have_attribute('aria-pressed', 'true')
    expect(panel).not_to_contain_text('Overdue plans')
    expect(panel.locator('li')).to_contain_text('Visit · Dec 17, 2026')
    button('technician').click()
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-001')
    panel.locator('.daily-reason').first.click()
    expect(page).to_have_url(host+case+'#case-visit')
    page.go_back()
    expect(panel).to_contain_text('CW-2-001')
    expect(button('technician')).to_have_attribute('aria-pressed', 'true')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not load visit tasks')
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
    expect(panel).to_contain_text('No open requests here.')
    expect(panel.locator('li')).to_have_count(0)
    expect(button('previous')).to_have_count(0)
    expect(button('technician')).to_have_attribute('aria-pressed', 'true')
    assert reads[-1] == 'filter=technician&page=1'
    button('tasks').click()
    expect(button('action')).to_be_visible()
    status = 404
    button('tasks').click()
    expect(button('tasks')).to_have_count(0)
    expect(button('week')).to_be_visible()
    expect(button('action')).to_be_visible()
    enabled = False
    count = len(reads)
    page.reload()
    expect(button('action')).to_be_visible()
    expect(button('tasks')).to_have_count(0)
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3138'},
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
    print('Post-visit tasks, roles, visit links, pagination, language, offline, retry and flag checks passed.')
