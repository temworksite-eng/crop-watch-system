"""Synthetic evidence trends on desktop and a narrow phone screen."""
import os
import runpy
import subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3117'
qa['handle'].__globals__['HOST'] = host
calls, errors = [], []
live = dict(days=90, through='2026-11-30',
            reply=dict(previous=dict(n=30, total=50, median=16), recent=dict(n=36, total=45, median=10)),
            follow=dict(previous=dict(n=24, total=30), recent=dict(n=27, total=36)), repeat=None)


def handle(route, role, enabled):
    request = route.request
    url = urlsplit(request.url)
    if url.path == '/api/analytics':
        return route.fulfill(json=dict(counts={}, timing={}, groups=[], geography=[],
                                       reassignments=0, fieldlensEvidence=True, fieldlensTrends=enabled))
    if url.path == '/api/analytics/fieldlens/trends':
        assert role == 'administrator' and enabled and request.method == 'GET'
        calls.append(url.query)
        if len(calls) == 1:
            return route.fulfill(status=503, json={'error':'Private database error'})
        if url.query == 'days=30':
            return route.fulfill(json=dict(days=30, through='2026-11-30', reply=None, follow=None, repeat=None))
        return route.fulfill(json=live)
    return qa['handle'](route, qa['ACTORS'][role])


def exercise(browser):
    def page(role='administrator', enabled=True):
        ctx = browser.new_context(viewport={'width':360,'height':850},service_workers='block',reduced_motion='reduce')
        ctx.route('**/*',lambda route: handle(route,role,enabled))
        p = ctx.new_page()
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(host+'/analytics')
        expect(p.locator('#analytics-out')).to_contain_text('Response and resolution')
        return p

    for other in (page('technician'), page(enabled=False)):
        expect(other.locator('[data-trends]')).to_have_count(0)
        other.context.close()
    p = page()
    panel = p.locator('[data-trends]')
    summary = panel.locator('summary')
    def action(name):
        panel.locator('[data-trend="'+name+'"]').click()
    def fits():
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    def preview(name):
        if os.getenv('CROPWATCH_TRENDS_PREVIEW'):
            p.set_viewport_size({'width':p.viewport_size['width'],'height':2000})
            p.evaluate('document.fonts.ready')
            panel.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=Path(os.environ['CROPWATCH_TRENDS_PREVIEW'])/('trends-'+name+'.png'))
            p.set_viewport_size({'width':p.viewport_size['width'],'height':850})

    expect(p.locator('[data-evidence]')).to_have_count(1)
    assert not calls
    summary.click()
    expect(panel).to_contain_text('Evidence could not be loaded')
    expect(panel).not_to_contain_text('Private database error')
    action('refresh')
    expect(panel).to_contain_text('-6 hours')
    expect(panel.locator('.trend-grid section')).to_have_count(4)
    expect(panel).to_contain_text('Comparison withheld')
    expect(panel).to_contain_text('+20 percentage points')
    expect(panel).to_contain_text('36 / 45')
    fits()
    preview('phone')
    for lang, title in [('fil','Mga pagbabago sa ebidensya'),('ceb','Mga kausaban sa ebidensiya'),('en','Evidence trends')]:
        p.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)",lang)
        expect(summary).to_contain_text(title)
        fits()
    p.set_viewport_size({'width':1350,'height':1200})
    fits()
    preview('desktop')
    p.emulate_media(media='print')
    expect(panel).to_be_hidden()
    p.emulate_media(media='screen')
    action('example')
    expect(panel).to_contain_text('Fictional data')
    expect(panel).to_contain_text('12 hours')
    expect(panel).to_contain_text('-6.5 hours')
    expect(panel).to_contain_text('-10 percentage points')
    assert calls==['days=90']*2
    action('refresh')
    expect(panel).to_contain_text('-6 hours')
    expect(panel).not_to_contain_text('Fictional data')
    p.locator('#analytics-days').select_option('30')
    expect(panel.locator('.ed-content')).to_be_empty()
    summary.click()
    expect(panel).to_contain_text('No comparable measures')
    expect(panel).not_to_contain_text('-6 hours')
    assert calls==['days=90']*3+['days=30'] and not errors,(calls,errors)
    p.context.set_offline(True)
    expect(panel.locator('.ed-content')).to_be_empty()
    p.context.close()


if __name__=='__main__':
    env = {k: os.environ[k] for k in ('PATH','SystemRoot','TEMP','TMP') if k in os.environ}
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**env,'PORT':'3117'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(60):
                try:
                    if urlopen(host+'/healthz',timeout=1): break
                except OSError: sleep(.2)
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser)
                browser.close()
        finally:
            server.terminate()
    print('Admin evidence trends, period, privacy, retries, example, print, languages and roles passed.')
