"""Test confirmed visit windows on the case page with synthetic appointments."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3123'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
visit = dict(active=True, revision=2, day='2027-01-01', today='2026-12-30', state='confirmed', preferred=None)
time = dict(day=visit['day'], asOf='2026-12-30T16:30:00Z', visitRevision=2, revision=0,
            state='unset', offeredBy=None, slot=None)
flags = dict(enabled=True, error=None)
errors, writes, reads = [], [], []


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case + '/visit/time':
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        if req.method == 'GET':
            reads.append(role)
        else:
            assert req.method == 'PUT' and role != 'administrator'
            body = req.post_data_json
            assert set(body) == {'action', 'visitRevision', 'revision', 'slot'}
            assert body['visitRevision'] == 2 and body['revision'] == time['revision']
            action = body['action']
            if action == 'agree':
                assert time['offeredBy'] != role and time['slot'] == body['slot']
            writes.append((role, action, body['slot']))
            time.update(revision=time['revision'] + 1, slot=body['slot'],
                        offeredBy=role if action == 'offer' else None,
                        state={'offer': 'offered', 'agree': 'agreed', 'clear': 'cleared'}[action])
        return route.fulfill(json=time)
    if req.method != 'GET' and path != '/api/account/language':
        errors.append(path)
        return route.abort()
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['incident'].update(crop='Corn')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['fieldlens'] = dict(enabled=True, visits=True, visitGuide=True, visitTime=flags['enabled'], views=[])
        return route.fulfill(json=data)
    if path == '/api' + case + '/visit':
        return route.fulfill(json={'visit': visit})
    return qa['handle'](route, actors[role])


def open_report(browser, role, width=390):
    ctx = browser.new_context(viewport={'width': width, 'height': 900}, reduced_motion='reduce',
                              timezone_id='America/Los_Angeles', service_workers='block')
    ctx.route('**/*', lambda route: handle(route, role))
    page = ctx.new_page()
    page.set_default_timeout(18000)
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.goto(host + case + '#case-visit')
    expect(page.locator('[data-refresh-visit]')).to_be_visible()
    return page, page.locator('[data-visit-time]')


def preview(page, role):
    form = page.locator('#case-visit')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_TIME_PREVIEW'):
        size = page.viewport_size
        page.set_viewport_size({'width': size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_TIME_PREVIEW']) / f'time-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('No time agreed yet')
    expect(box.locator('[data-time=offer]')).to_be_disabled()
    box.locator('[data-time="8"]').click()
    assert not writes
    box.locator('[data-time=offer]').click()
    expect(box).to_contain_text('Waiting for a reply')
    expect(box.locator('[data-time=agree]')).to_have_count(0)
    expect(page.locator('[data-visit-action=propose]')).to_be_disabled()
    page.context.close()

    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('Proposed by technician')
    for lang, label in [('fil', 'Tanggapin ang oras'), ('ceb', 'Dawata ang oras'), ('en', 'Accept time')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(label)
    box.locator('[data-time="13"]').click()
    expect(box.locator('[data-time=agree]')).to_be_disabled()
    preview(page, 'farmer')
    box.locator('[data-time=offer]').click()
    expect(box).to_contain_text('Proposed by farmer')
    expect(page.locator('[data-visit-action=reschedule]')).to_be_enabled()
    page.context.close()

    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('Proposed by farmer')
    preview(page, 'technician')
    flags['error'] = 409
    box.locator('[data-time=agree]').click()
    expect(box).to_contain_text('schedule changed')
    expect(box.locator('[data-time=agree]')).to_have_count(0)
    flags['error'] = None
    box.locator('[data-time=refresh]').click()
    box.locator('[data-time=agree]').click()
    expect(box).to_contain_text('Time agreed')
    expect(box.locator('[data-time=offer]')).to_have_count(0)
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text('Time agreed')
    expect(box.locator('button')).to_have_count(1)
    expect(box.locator('[data-time=refresh]')).to_be_visible()
    preview(page, 'administrator')
    page.context.close()

    page, box = open_report(browser, 'farmer')
    box.locator('[data-time=clear]').click()
    page.locator('dialog [value=cancel]').click()
    assert len(writes) == 3
    box.locator('[data-time=clear]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Time cleared')
    expect(page.locator('.visit-day').first).to_contain_text('Visit confirmed')
    flags['error'] = 503
    box.locator('[data-time=refresh]').click()
    expect(box).to_contain_text('Could not check')
    flags['error'] = 404
    box.locator('[data-time=refresh]').click()
    expect(box).to_have_count(0)
    expect(page.locator('[data-visit-action=reschedule]')).to_be_enabled()
    expect(page.locator('[data-guide=toggle]')).to_be_enabled()
    page.context.close()
    count = len(reads)
    flags.update(enabled=False, error=None)
    page, box = open_report(browser, 'technician')
    expect(box).to_have_count(0)
    page.context.close()
    visit.update(state='proposed')
    flags['enabled'] = True
    page, box = open_report(browser, 'farmer')
    expect(box).to_have_count(0)
    expect(page.locator('[data-visit-action=confirm]')).to_be_enabled()
    page.context.close()
    assert count == len(reads)
    assert writes == [('technician', 'offer', 8), ('farmer', 'offer', 13),
                      ('technician', 'agree', 13), ('farmer', 'clear', None)], writes
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3123'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local visit time server exited.')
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
    print('Visit time, offer, counterproposal, approval, conflict, clear, languages, admin and rollback passed.')
