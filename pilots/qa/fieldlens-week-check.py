"""Run the real weekly planner against synthetic role-specific snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3120'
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
            return route.fulfill(json={'totals': {}, flags[role]: True, 'fieldlensWeek': enabled})
        if url.path in ['/api/fieldlens/'+key for key in ('admin-desk', 'priorities', 'farmer-actions')]:
            assert parse_qs(url.query)['page'] == ['1']
            return route.fulfill(json=dict(**base, counts=dict(action=0, waiting=0), items=[]))
        if url.path == '/api/fieldlens/week':
            assert route.request.method == 'GET'
            reads.append(url.query)
            if status != 200:
                return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            day, page = int(args['day'][0]), int(args['page'][0])
            days = [dict(date=None if i == -1 else '2026-12-'+str(20+i), count=count)
                    for i, count in enumerate([1, 2, 16, 0, 2, 1, 0, 3], -1)]
            date = days[day+1]['date'] or '2026-12-18'
            rows = []
            for i in range(min(15, days[day+1]['count'] - (page-1)*15)):
                codes = ['missed' if day < 0 else 'confirmed'] if farmer else ['visit']
                if i == 0:
                    codes += ['photo'] if farmer else ['check', 'updateDue']
                reasons = [dict(code=code, date=date, count=1) for code in codes]
                rows.append(dict(id=qa['CASE'] if not i else qa['CASE'][:-3]+str(500+i),
                                 ref=f'CW-{page}-{i}', reasons=reasons))
                if i == 0 and day == 0:
                    rows[-1]['visitTime'] = dict(state='agreed', slot=13, offeredBy=None)
            return route.fulfill(json={**base, 'days': days, 'offset': day, 'page': page,
                                       'items': rows, 'partial': day == 2})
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
    expect(panel.locator(f'a[href="{case}#case-visit"]').first).to_contain_text('Time agreed · 1–3 PM')
    expect(panel.locator(f'a[href="{case}#case-recovery"]').first).not_to_contain_text('Time agreed')
    expect(button('day1')).to_have_text('Mon 21 (16)')
    expect(panel.locator('li')).to_have_count(2)
    for target in ['visit', 'recovery'] + ([] if farmer else ['investigation']):
        expect(panel.locator(f'a[href="{case}#case-{target}"]').first).to_be_visible()
    assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    if os.getenv('CROPWATCH_PRIORITIES_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'start', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_PRIORITIES_PREVIEW']) / f'week-{role}-{width}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    for lang, title in [('fil', 'Lingguhang plano'), ('ceb', 'Senemanang plano'), ('en', 'Weekly planner')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(title)
    button('day-1').click()
    expect(panel.locator('li')).to_have_count(1)
    expect(panel.locator('li')).to_contain_text('Past due')
    button('day2').click()
    expect(panel).to_contain_text('No dated tasks')
    expect(panel).to_contain_text('Some features are off')
    button('day1').click()
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-0')
    panel.locator('.daily-reason').first.click()
    expect(page).to_have_url(host+case+'#case-visit')
    page.go_back()
    expect(panel).to_contain_text('CW-2-0')
    expect(button('day1')).to_have_attribute('aria-pressed', 'true')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not load the planner')
    expect(panel.locator('li')).to_have_count(0)
    status = 200
    button('refresh').click()
    expect(panel).to_contain_text('CW-2-0')
    ctx.set_offline(True)
    expect(panel).to_contain_text('Reconnect')
    ctx.set_offline(False)
    expect(panel).to_contain_text('CW-2-0')
    button('week').click()
    expect(button('action')).to_be_visible()
    status = 404
    button('week').click()
    expect(button('week')).to_have_count(0)
    expect(button('action')).to_be_visible()
    enabled = False
    count = len(reads)
    page.reload()
    expect(button('action')).to_be_visible()
    expect(button('week')).to_have_count(0)
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3120'},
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
    print('Weekly planner, roles, day links, pagination, language, offline, retry and flag checks passed.')
