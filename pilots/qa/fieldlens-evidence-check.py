"""Synthetic administrator analytics on desktop and a narrow phone screen."""
import os
import runpy
import subprocess
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3113'
qa['handle'].__globals__['HOST'] = host
calls, errors = [], []
live = dict(days=90, state='ready', medianHours=8.5, response=dict(n=40,total=50),
            withinDay=dict(n=30,total=40), repeat=dict(n=10,total=40),
            gaps=dict(part=dict(n=0,total=10), change=None, extent=dict(n=9,total=15),
                      time=dict(n=5,total=20), photo=dict(n=8,total=25)))


def handle(route, role, enabled):
    request = route.request
    url = urlsplit(request.url)
    if url.path == '/api/analytics':
        return route.fulfill(json=dict(counts={}, timing={}, groups=[], geography=[],
                                       reassignments=0, fieldlensEvidence=enabled))
    if url.path == '/api/analytics/fieldlens/evidence':
        assert role == 'administrator' and enabled and request.method == 'GET'
        calls.append(url.query)
        if len(calls) == 1:
            return route.fulfill(status=503, json={'error':'Private database error'})
        if url.query == 'days=30':
            return route.fulfill(json=dict(days=30,state='limited'))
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
        expect(other.locator('[data-evidence]')).to_have_count(0)
        other.context.close()
    p = page()
    panel = p.locator('[data-evidence]')
    summary = panel.locator('summary')
    def action(name):
        panel.locator('[data-evidence-action="'+name+'"]').click()
    def fits():
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        assert panel.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    def preview(name):
        if os.getenv('CROPWATCH_EVIDENCE_PREVIEW'):
            p.set_viewport_size({'width':p.viewport_size['width'],'height':2000})
            p.evaluate('document.fonts.ready')
            panel.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
            panel.screenshot(path=Path(os.environ['CROPWATCH_EVIDENCE_PREVIEW'])/(name+'.png'))
            p.set_viewport_size({'width':p.viewport_size['width'],'height':850})

    assert not calls
    summary.click()
    expect(panel).to_contain_text('Evidence could not be loaded')
    expect(panel).not_to_contain_text('Private database error')
    action('refresh')
    expect(panel).to_contain_text('8.5 hours')
    expect(panel.locator('li')).to_have_count(5)
    expect(panel.locator('meter')).to_have_count(4)
    expect(panel).to_contain_text('9 / 15')
    expect(panel).to_contain_text('0 / 10')
    expect(panel).to_contain_text('—')
    fits()
    preview('phone')
    for lang, title in [('fil','Buod ng ebidensya'),('ceb','Sumada sa ebidensiya'),('en','Evidence dashboard')]:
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
    expect(panel).to_contain_text('12.5 hours')
    assert calls==['days=90']*2
    action('refresh')
    expect(panel).to_contain_text('8.5 hours')
    expect(panel).not_to_contain_text('Fictional data')
    p.locator('#analytics-days').select_option('30')
    expect(panel.locator('.ed-content')).to_be_empty()
    summary.click()
    expect(panel).to_contain_text('No measures can be shown')
    expect(panel).not_to_contain_text('8.5 hours')
    summary.click()
    expect(panel.locator('.ed-content')).to_be_empty()
    assert calls==['days=90']*3+['days=30'] and not errors,(calls,errors)
    p.context.close()


if __name__=='__main__':
    env = {k: os.environ[k] for k in ('PATH','SystemRoot','TEMP','TMP') if k in os.environ}
    with subprocess.Popen(['node','src/server.js'],cwd=qa['APP'],env={**env,'PORT':'3113'},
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
    print('Admin evidence dashboard, period, privacy, retries, example, print, languages and roles passed.')
