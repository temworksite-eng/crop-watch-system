"""Run the real visit deadline planner against synthetic role-specific snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3141'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
case = '/incidents/' + qa['CASE']


def check(browser, width, role):
    ctx = browser.new_context(viewport={'width': width, 'height': 850}, reduced_motion='reduce',
                              service_workers='block', timezone_id='America/Los_Angeles')
    errors, reads = [], []
    status, enabled = 200, True
    farmer = role == 'farmer'
    flags = {'farmer': 'fieldlensFarmerActions', 'technician': 'fieldlensPriorities',
             'administrator': 'fieldlensAdminDesk'}
    base = dict(today='2026-12-20', asOf='2026-12-19T23:01:00Z', page=1)

    def handle(route):
        url = urlsplit(route.request.url)
        if url.path == '/api/work-summary':
            return route.fulfill(json={'totals': {}, flags[role]: True, 'fieldlensWeek': True,
                                       'fieldlensVisitTasks': True, 'fieldlensVisitDeadlines': enabled})
        if url.path in ['/api/fieldlens/'+key for key in ('admin-desk', 'priorities', 'farmer-actions')]:
            assert parse_qs(url.query)['page'] == ['1']
            return route.fulfill(json=dict(**base, counts=dict(action=0, waiting=0), items=[]))
        if url.path == '/api/fieldlens/visit-tasks':
            return route.fulfill(json={**base, 'role': role, 'filter': 'all', 'items': [],
                                       'counts': dict(all=0, farmer=0, technician=0, overdue=0)})
        if url.path in ['/api/fieldlens/week', '/api/fieldlens/visit-deadlines']:
            assert route.request.method == 'GET'
            legacy = url.path.endswith('/week')
            if not legacy:
                reads.append(url.query)
                if status != 200:
                    return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            day, page = int(args['day'][0]), int(args['page'][0])
            only = not legacy and args['filter'] == ['deadlines']
            counts = [1, 1, 0] if legacy else [2, 1 if only else 2, 16]
            days = [dict(date=None if i == -1 else '2026-12-'+str(20+i), count=count)
                    for i, count in enumerate(counts + [0, 0, 0, 0, 0], -1)]
            date = days[day+1]['date'] or '2026-12-18'
            rows = []
            for i in range(min(15, days[day+1]['count'] - (page-1)*15)):
                if legacy or (not only and day == 0 and i == 1):
                    codes = ['confirmed' if farmer else 'visit']
                else:
                    codes = ['visitDeadline']
                    if not only and i == 0:
                        codes += ['photo'] if farmer else ['check', 'updateDue']
                reasons = [dict(code=code, date=date, count=1) for code in codes]
                rows.append(dict(id=qa['CASE'] if not i else qa['CASE'][:-3]+str(500+i),
                                 ref=f'CW-{page}-{i+1:03}', reasons=reasons))
                if 'visit' in codes or 'confirmed' in codes:
                    rows[-1]['visitTime'] = dict(state='agreed', slot=13, offeredBy=None)
            return route.fulfill(json={**base, 'days': days, 'offset': day, 'page': page,
                                       'items': rows, **({} if legacy else {'role': role, 'onlyDeadlines': only})})
        return qa['handle'](route, qa['ACTORS'][role])

    ctx.route('**/*', handle)
    page = ctx.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(20000)
    page.goto(host+'/'+role)
    panel = page.locator('#priorities')
    button = lambda key: panel.locator(f'[data-key="{key}"]')
    expect(button('week')).to_be_visible()
    assert not reads
    button('week').click()
    expect(panel.locator('.week-days button')).to_have_count(8)
    expect(button('day0')).to_have_text('Today (2)')
    expect(button('allWork')).to_have_attribute('aria-pressed', 'true')
    due = 'Complete the visit follow-up' if role == 'technician' else 'Technician follow-up due'
    expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_contain_text(due)
    expect(panel.locator('li').first).not_to_contain_text('Time agreed')
    expect(panel.locator('li').last).to_contain_text('Time agreed')
    expect(panel.locator(f'a[href="{case}#case-recovery"]').first).to_be_visible()
    if not farmer:
        expect(panel.locator(f'a[href="{case}#case-investigation"]').first).to_be_visible()
    if os.getenv('CROPWATCH_WEEK_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'center', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_WEEK_PREVIEW']) / f'deadlines-{role}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    button('deadlines').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(panel.locator('.daily-reason')).to_have_count(1)
    expect(button('day0')).to_have_text('Today (1)')
    for lang, label in [('fil', 'Mga follow-up sa pagbisita'), ('ceb', 'Mga follow-up sa pagbisita'), ('en', 'Visit follow-ups')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(button('deadlines')).to_have_text(label)
        assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    button('day-1').click()
    expect(panel.locator('li.priority-high')).to_have_count(2)
    expect(panel.locator('li').first).to_contain_text('Past due')
    button('day2').click()
    expect(panel).to_contain_text('No visit follow-ups due')
    button('day1').click()
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-001')
    panel.locator('.daily-reason').first.click()
    expect(page).to_have_url(host+case+'#case-visit')
    page.go_back()
    expect(panel).to_contain_text('CW-2-001')
    expect(button('deadlines')).to_have_attribute('aria-pressed', 'true')
    expect(button('day1')).to_have_attribute('aria-pressed', 'true')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not load follow-up deadlines')
    expect(panel.locator('li')).to_have_count(0)
    button('allWork').click()
    expect(panel).to_contain_text('Follow-up deadlines are unavailable')
    button('day0').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(panel).not_to_contain_text(due)
    status = 200
    button('refresh').click()
    expect(panel).to_contain_text(due)
    ctx.set_offline(True)
    expect(panel).to_contain_text('Reconnect')
    ctx.set_offline(False)
    expect(panel).to_contain_text(due)
    button('tasks').click()
    expect(button('all')).to_have_text('All open (0)')
    button('tasks').click()
    expect(button('action')).to_be_visible()
    status = 404
    button('week').click()
    expect(panel).to_contain_text('Follow-up deadlines are unavailable')
    enabled = False
    count = len(reads)
    page.reload()
    expect(button('action')).to_be_visible()
    button('week').click()
    expect(button('day0')).to_have_text('Today (1)')
    expect(button('deadlines')).to_have_count(0)
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3141'},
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
    print('Visit deadlines, mixed and filtered views, all roles, rollback, day links, pagination, language, offline, retry and flag checks passed.')
