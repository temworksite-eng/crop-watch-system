"""Test visit-day check-ins on the case page with synthetic appointments."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3124'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case = '/incidents/' + qa['CASE']
visit = dict(active=True, revision=2, day='2027-01-01', today='2027-01-01', state='confirmed', preferred=None)
checkin = dict(day=visit['day'], asOf='2027-01-01T01:00:00Z', visitRevision=2, farmer=None, technician=None)
flags = dict(enabled=True, error=None)
errors, writes, reads = [], [], []


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case + '/visit/checkin':
        if flags['error']:
            return route.fulfill(status=flags['error'], json={'error': 'Test error'})
        if req.method == 'GET':
            reads.append(role)
        else:
            assert req.method == 'PUT' and role != 'administrator'
            body = req.post_data_json
            assert set(body) == {'status', 'visitRevision', 'revision'}
            revision = (checkin[role] or {}).get('revision', 0)
            assert body['visitRevision'] == 2 and body['revision'] == revision
            writes.append((role, body['status']))
            checkin[role] = dict(status=body['status'], updated=checkin['asOf'], revision=revision + 1)
        return route.fulfill(json=checkin)
    if path == '/api' + case + '/visit/time':
        assert req.method == 'GET'
        return route.fulfill(json=dict(day=visit['day'], asOf=checkin['asOf'], visitRevision=2,
                                       revision=2, state='agreed', slot=13, offeredBy=None))
    if req.method != 'GET' and path != '/api/account/language':
        errors.append(path)
        return route.abort()
    if path == '/api/incidents':
        return route.fulfill(json=dict(incidents=[qa['case_record'](role)['incident']], fieldlensVisits=True,
                                       page=1, pages=1, total=1))
    if path == '/api/fieldlens/visits':
        counts = {key: int(key in ('all', 'confirmed')) for key in (
            'all', 'proposed', 'confirmed', 'requested', 'overdue', 'cancelled', 'inactive', 'completed')}
        item = dict(id=qa['CASE'], ref=qa['REFERENCE'], crop='Corn', day=visit['day'], state='confirmed',
                    visitTime=dict(state='agreed', slot=13), visitCheckin={k: checkin[k]['status']
                    for k in ('farmer', 'technician') if checkin[k]})
        return route.fulfill(json=dict(items=[item], page=1, total=1, counts=counts))
    if path == '/api' + case:
        data = qa['case_record'](role)
        data['incident'].update(crop='Corn')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['fieldlens'] = dict(enabled=True, visits=True, visitGuide=True, visitTime=True, visitCheckin=flags['enabled'], views=[])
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
    return page, page.locator('[data-visit-checkin]')


def preview(page, role):
    form = page.locator('#case-visit')
    assert form.evaluate('el => el.scrollWidth <= el.clientWidth + 1')
    if os.getenv('CROPWATCH_CHECKIN_PREVIEW'):
        size = page.viewport_size
        page.set_viewport_size({'width': size['width'], 'height': 1950})
        page.evaluate('document.fonts.ready')
        form.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        form.screenshot(path=Path(os.environ['CROPWATCH_CHECKIN_PREVIEW']) / f'checkin-{role}.png')
        page.set_viewport_size(size)


def exercise(browser):
    page, box = open_report(browser, 'farmer', 360)
    expect(box).to_contain_text('No update')
    expect(box.locator('[data-checkin=share]')).to_be_disabled()
    expect(box.locator('[data-checkin=on_way]')).to_have_count(0)
    for lang, label in [('fil', 'Ibahagi ang balita'), ('ceb', 'Ipaambit ang balita'), ('en', 'Share update')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(box).to_contain_text(label)
    box.locator('[data-checkin=ready]').click()
    assert not writes
    preview(page, 'farmer')
    box.locator('[data-checkin=share]').click()
    expect(box).to_contain_text('Farmer · Ready · 09:00 PHT')
    expect(page.locator('[data-visit-action=reschedule]')).to_be_enabled()
    page.context.close()

    page, box = open_report(browser, 'technician')
    expect(box).to_contain_text('Farmer · Ready')
    expect(box.locator('[data-checkin=ready]')).to_have_count(0)
    box.locator('[data-checkin=on_way]').click()
    flags['error'] = 409
    box.locator('[data-checkin=share]').click()
    expect(box).to_contain_text('Something changed')
    expect(box.locator('[data-checkin=share]')).to_have_count(0)
    flags['error'] = None
    box.locator('[data-checkin=refresh]').click()
    box.locator('[data-checkin=on_way]').click()
    box.locator('[data-checkin=share]').click()
    expect(box).to_contain_text('Technician · On the way')
    expect(page.locator('[data-visit-time]')).to_contain_text('Time agreed')
    preview(page, 'technician')
    box.locator('[data-checkin=arrived]').click()
    expect(box.locator('[data-checkin=clear]')).to_be_disabled()
    box.locator('[data-checkin=share]').click()
    expect(box).to_contain_text('Technician · Arrived')
    expect(page.locator('[data-visit-action=complete]')).to_be_enabled()
    page.context.close()

    page, box = open_report(browser, 'administrator', 1200)
    expect(box).to_contain_text('Technician · Arrived')
    expect(box.locator('button')).to_have_count(1)
    expect(box.locator('[data-checkin=refresh]')).to_be_visible()
    preview(page, 'administrator')
    page.goto(host + '/administrator/reports')
    schedule = page.locator('#visit-schedule')
    schedule.locator('summary').click()
    row = schedule.locator('.visit-row')
    for label in ('Time agreed', 'Farmer · Ready', 'Technician · Arrived'):
        expect(row).to_contain_text(label)
    row.click()
    expect(page.locator('[data-visit-checkin]')).to_contain_text('Technician · Arrived')
    page.context.close()

    page, box = open_report(browser, 'farmer')
    box.locator('[data-checkin=clear]').click()
    page.locator('dialog [value=cancel]').click()
    assert len(writes) == 3
    box.locator('[data-checkin=clear]').click()
    page.locator('dialog [value=confirm]').click()
    expect(box).to_contain_text('Farmer · No update')
    expect(box).to_contain_text('Technician · Arrived')
    expect(page.locator('.visit-day').first).to_contain_text('Visit confirmed')
    flags['error'] = 503
    box.locator('[data-checkin=refresh]').click()
    expect(box).to_contain_text('Could not load')
    flags['error'] = 404
    box.locator('[data-checkin=refresh]').click()
    expect(box).to_have_count(0)
    expect(page.locator('[data-visit-action=reschedule]')).to_be_enabled()
    expect(page.locator('[data-guide=toggle]')).to_be_enabled()
    expect(page.locator('[data-time=refresh]')).to_be_enabled()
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
    assert writes == [('farmer', 'ready'), ('technician', 'on_way'), ('technician', 'arrived'), ('farmer', 'clear')]
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3124'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local check-in server exited.')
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
    print('Visit check-in, roles, coordination, clear, time agreement, conflict, languages and rollback passed.')
