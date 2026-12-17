"""Exercise the private replay with synthetic analytics and a narrow browser window."""
import os, runpy, subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3098'
qa['handle'].__globals__['HOST'] = host
period = dict(baseline='2024-11',from_month='2025-11',through='2026-10',followup='2026-11')
period['from'] = period.pop('from_month')
errors, calls = [], []
state = {'enabled':True}
score = dict(flags=1, checked=1, supported=1, missed=0)
sample = dict(month='2026-10',crop='Rice <script>',sign='spots',current=12,previous=6,reporters=20,
              annual=5,annualReporters=20,monthly=True,seasonal=True,verdict='support')

def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api/analytics':
        data = dict(days=90,counts=dict(total=2,waiting=0,verified_cases=1,has_area=1,has_symptoms=1,has_observed_date=2),
                    timing=dict(first_average=2,first_median=2,first_count=1,resolution_average=None,
                                resolution_median=None,resolution_count=0),reassignments=0,groups=[],geography=[],
                    fieldlensPatterns=[])
        if state['enabled']:
            data['fieldlensReplay'] = period
        return route.fulfill(json=data)
    if path == '/api/analytics/fieldlens/replay':
        assert req.method == 'POST' and role == 'administrator'
        assert req.post_data_json == dict(protocol='seasonal-v1',confirmed=True,area='1630400000',through=period['through'])
        calls.append(path)
        if len(calls)==1:
            return route.fulfill(status=503,json={'error':'retry'})
        if len(calls)==3:
            return route.fulfill(json=dict(rows=[],paired=0))
        if len(calls)==4:
            return route.fulfill(status=409,json={'error':'stale'})
        return route.fulfill(json=dict(rows=[sample],paired=1,monthly=score,seasonal=score))
    return qa['handle'](route,qa['ACTORS'][role])

def exercise(browser):
    def page(role):
        context = browser.new_context(viewport={'width':360,'height':840},service_workers='block',reduced_motion='reduce')
        context.route('**/*',lambda route:handle(route,role))
        p = context.new_page()
        p.set_default_timeout(8500)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(host+'/analytics')
        expect(p.locator('#analytics-out')).to_contain_text('Response and resolution')
        return p

    admin = page('administrator')
    panel = admin.locator('[data-replay]')
    title = panel.locator('summary').first
    def click(action):
        panel.locator('[data-replay-action="'+action+'"]').click()
    def fits():
        assert admin.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    title.click()
    area = panel.locator('[data-replay-select=area]')
    expect(panel.locator('[data-replay-action=confirm]')).to_be_disabled()
    click('example')
    expect(panel).to_contain_text('Fictional groups')
    expect(panel).to_contain_text('1 / 2 (50.0%)')
    expect(panel).to_contain_text('2 / 2 (100.0%)')
    group = panel.locator('[data-replay-select=group]')
    group.select_option('3')
    expect(panel).to_contain_text('gaps in review coverage')
    panel.locator('[data-focus] summary').click()
    panel.locator('[data-replay-select=crop]').select_option('Rice')
    panel.locator('[data-replay-select=from]').select_option('2026-10')
    expect(panel).to_contain_text('1 / 1 (100.0%)')
    panel.locator('[data-replay-select=through]').select_option('2025-11')
    expect(panel).to_contain_text('No groups match')
    click('reset')
    group.select_option('3')
    fits()
    for lang in ['fil','ceb','en']:
        admin.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)",lang)
        expect(group).to_have_value('3')
        fits()
    click('clear')
    area.select_option('1630400000')
    click('confirm')
    expect(panel).to_contain_text('2024-11')
    expect(panel).to_contain_text('permission')
    click('cancel')
    assert not calls
    click('confirm')
    click('run')
    expect(panel.locator('[role=alert]')).to_be_visible()
    click('retry')
    assert len(calls)==1
    click('run')
    expect(panel).to_contain_text('12 / 20 (60.0%)')
    expect(panel).not_to_contain_text('Fictional')
    assert not panel.locator('script').count()
    assert 'Rice <script>' in group.inner_text()
    fits()
    admin.emulate_media(media='print')
    expect(panel).to_be_hidden()
    admin.emulate_media(media='screen')
    expect(panel).to_be_visible()
    title.click()
    expect(group).to_have_count(0)
    title.click()
    expect(area).to_have_value('')
    area.select_option('1630400000')
    click('confirm')
    click('run')
    expect(panel).to_contain_text('No eligible groups')
    click('clear')
    click('confirm')
    click('run')
    expect(panel).to_contain_text('period changed')
    click('refresh')
    expect(panel).not_to_have_attribute('open','')
    expect(admin.locator('[data-patterns]')).to_contain_text('Monthly comparisons')
    tech = page('technician')
    expect(tech.locator('[data-replay]')).to_have_count(0)
    state['enabled'] = False
    off = page('administrator')
    expect(off.locator('[data-replay]')).to_have_count(0)
    assert len(calls)==4 and not errors, errors

if __name__ == '__main__':
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**os.environ,'PORT':'3098'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(60):
                try:
                    if urlopen(host+'/healthz',timeout=1): break
                except OSError: sleep(.1)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser)
                browser.close()
        finally:
            server.terminate()
    print('Private replay authorization, sample, translations, narrow screen, print exclusion, stale period and role checks passed.')
