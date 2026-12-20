"""Run the real administrator overview against synthetic follow-up snapshots."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3119'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
case = '/incidents/' + qa['CASE']


def check(browser, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 850}, reduced_motion='reduce',
                              service_workers='block')
    errors, reads = [], []
    status, enabled = 200, True

    def handle(route):
        url = urlsplit(route.request.url)
        if url.path == '/api'+case:
            data = qa['case_record']('administrator')
            data['fieldlens'] = dict(visits=True, investigations=True, recovery=True)
            data['incident']['crop'] = 'Corn'
            return route.fulfill(json=data)
        if url.path.startswith('/api'+case+'/') and not '/photos/' in url.path:
            assert route.request.method == 'GET'
            if url.path.endswith('/visit'):
                return route.fulfill(json=dict(visit=dict(day='2026-12-22', today='2026-12-20',
                                                          active=True, state='confirmed', revision=1)))
            if url.path.endswith('/recovery'):
                task = dict(action='share', current=True, task='photo', due='2026-12-20',
                            message='Check this row.', revision=1, recorded=qa['STAMP'])
                update = dict(action='update', current=True, change='help', message='Please check.',
                              revision=2, recorded=qa['STAMP'])
                return route.fulfill(json=dict(items=[update, task], revision=2, state='review',
                                               active=True, today='2026-12-20', due=task['due']))
            if url.path.endswith('/investigations'):
                return route.fulfill(json=dict(items=[], revision=0, active=True, today='2026-12-20'))
        if url.path == '/api/work-summary':
            return route.fulfill(json={'totals': dict(unassigned=2, unmatched=0, **{"follow-up": 1}), 'fieldlensAdminDesk': enabled})
        if url.path == '/api/fieldlens/admin-desk':
            assert route.request.method == 'GET'
            reads.append(url.query)
            if status != 200:
                return route.fulfill(status=status, json={'error': 'Unavailable'})
            args = parse_qs(url.query)
            waiting = args['filter'] == ['waiting']
            number = int(args['page'][0])
            rows = []
            for i in range(1 if waiting or number == 2 else 15):
                codes = ['visit'] if waiting else ['help', 'reschedule'] if i == 0 else ['check'] if i == 1 else ['assign']
                reasons = [dict(code=code, date='2026-12-19' if code == 'check' else '2026-12-22' if waiting else None,
                                count=2 if code == 'check' else 1) for code in codes]
                rows.append(dict(id=qa['CASE'], ref=f'CW-{number}-{i}', reasons=reasons))
            return route.fulfill(json=dict(today='2026-12-20', asOf='2026-12-20T00:00:00Z', page=number,
                                           counts=dict(action=16, waiting=1), items=rows, partial=waiting, brief=True))
        return qa['handle'](route, qa['ACTORS']['administrator'])

    ctx.route('**/*', handle)
    page = ctx.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    page.goto(host+'/administrator')
    panel = page.locator('#priorities')
    button = lambda key: panel.locator(f'[data-key="{key}"]')
    expect(panel.locator('li')).to_have_count(3)
    expect(panel.locator('li').first.locator('a')).to_have_count(3)
    expect(panel).to_contain_text('Field follow-up × 2')
    expect(panel).to_contain_text('Past due')
    expect(panel.locator('a[href$="#case-brief"]')).to_have_count(0)
    expect(panel.locator(f'a[href="{case}"]').first).to_be_visible()
    for key in ['recovery', 'visit', 'actions', 'investigation']:
        expect(panel.locator(f'a[href="{case}#case-{key}"]').first).to_be_visible()
    assert panel.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
    if os.getenv('CROPWATCH_PRIORITIES_PREVIEW'):
        page.set_viewport_size({'width': width, 'height': 2000})
        panel.evaluate("e => e.scrollIntoView({block:'start', behavior:'instant'})")
        panel.screenshot(path=Path(os.environ['CROPWATCH_PRIORITIES_PREVIEW']) / f'admin-desk-{width}.png')
        page.set_viewport_size({'width': width, 'height': 850})
    for lang, title in [('fil', 'Pagsubaybay ng tanggapan'), ('ceb', 'Pagsubay sa opisina'), ('en', 'Admin follow-up desk')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(panel).to_contain_text(title)
    button('expand').click()
    expect(panel.locator('li')).to_have_count(15)
    button('next').click()
    expect(panel).to_contain_text('CW-2-0')
    button('waiting').click()
    expect(panel).to_contain_text('Confirmed visit')
    expect(panel).to_contain_text('Some features are off')
    status = 503
    button('refresh').click()
    expect(panel).to_contain_text('Could not check')
    expect(panel.locator('li')).to_have_count(0)
    expect(page.locator('.list-panel')).to_be_visible()
    status = 200
    button('refresh').click()
    expect(panel).to_contain_text('Confirmed visit')
    ctx.set_offline(True)
    expect(panel).to_contain_text('Reconnect')
    ctx.set_offline(False)
    expect(panel).to_contain_text('Confirmed visit')
    expect(panel).to_contain_text('Tomorrow through')
    button('action').click()
    for key in ['actions', 'visit', 'investigation', 'recovery']:
        target = '#case-'+key
        panel.locator(f'a[href="{case}{target}"]').first.click()
        expect(page).to_have_url(host+case+target)
        expect(page.locator(target)).to_be_focused()
        if key == 'recovery':
            expect(page.locator(target)).to_contain_text('Please check.')
        page.go_back()
        expect(panel).to_contain_text('Farmer needs help')
    enabled = False
    count = len(reads)
    page.reload()
    expect(page.locator('.attention-card').first).to_be_visible()
    expect(panel).to_be_hidden()
    assert len(reads) == count
    ctx.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3119'},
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
                    check(browser, 1370)
                    check(browser, 360)
                finally:
                    browser.close()
        finally:
            server.terminate()
    print('Admin desk, action links, pagination, language, offline, retry and flag checks passed.')
