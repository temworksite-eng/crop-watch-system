"""Exercise the farmer coach and assigned technician editor on synthetic local cases."""
import argparse
import base64
import json
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3110'
qa['handle'].__globals__['HOST'] = host
qa['STATE'].update(assigned=True, status='Under Investigation')
actors = qa['ACTORS']
case_path = '/incidents/' + qa['CASE']
writes, errors = [], []


def route_api(route, actor):
    req = route.request
    path = urlsplit(req.url).path
    if req.method not in ('GET', 'HEAD') and path != '/api/account/language':
        writes.append((req.method, path))
        return route.abort()
    if path == '/api/barangays':
        return route.fulfill(json=dict(barangays=[], submissionKey=qa['CASE'], fieldlensStudy=True))
    if path == '/api' + case_path:
        data = qa['case_record'](actor['role'])
        data['incident'].update(crop='Corn', description='Leaves look different.')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['fieldlens'] = dict(enabled=True, coach=True, review=None,
                                 views=[dict(ref='photos/'+qa['PHOTO'], reply=False, created_at=qa['STAMP'])])
        return route.fulfill(json=data)
    return qa['handle'](route, actor)


def open_page(browser, role, crop=None, scope='non-rice'):
    context = browser.new_context(viewport={'width': 390, 'height': 850}, reduced_motion='reduce',
                                  service_workers='allow' if crop == 'Corn' and scope else 'block')
    actor = dict(actors[role])
    if crop:
        if scope:
            actor['fieldlensCoach'] = scope
        draft = dict(id=qa['CASE'], values=dict(crop=crop, province_code='1630400000',
                     municipality_code='1630400000', barangay_name='Ampayon', description='Something changed.'))
        context.add_init_script("if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');"
                                "sessionStorage.setItem('cropwatch:draft:" + actor['id'] +
                                "',JSON.stringify(" + json.dumps(draft) + "));}")
    context.route('**/*', lambda route: route_api(route, actor))
    page = context.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(15000)
    page.goto(host + ('/farmer/report' if crop else case_path))
    return page


def preview(page, panel, output, name):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.emulate_media(media='print')
    expect(panel).to_be_hidden()
    page.emulate_media(media='screen')
    expect(panel).to_be_visible()
    if output:
        page.set_viewport_size({'width': 1120, 'height': 1300})
        panel.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        panel.screenshot(path=output/(name+'.png'))
        page.set_viewport_size({'width': 390, 'height': 850})


def check(browser, output):
    page = open_page(browser, 'farmer', 'Corn')
    advance = page.locator('#step-next')
    coach = page.locator('[data-coach]')
    advance.click()
    page.locator('#description').fill('There are brown spots on the leaves.')
    image = page.evaluate("""() => {
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=160;
      canvas.getContext('2d').fillRect(0,0,160,160);
      return canvas.toDataURL().split(',')[1];
    }""")
    page.locator('#report-media-files').set_input_files(dict(name='corn.png', mimeType='image/png',
                                                            buffer=base64.b64decode(image)))
    page.locator('[data-photo-hint]').wait_for()
    advance.click()
    expect(coach).to_be_visible()
    expect(coach).to_contain_text('Very dark.')
    expect(coach.locator('.ec-found')).to_have_count(2)
    expect(coach).to_contain_text('About how many plants')
    expect(advance).to_be_enabled()
    preview(page, coach, output, 'farmer')
    for lang, title in [('fil', 'Gabay sa ebidensya'), ('ceb', 'Giya sa ebidensiya'), ('en', 'Evidence coach')]:
        page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)
        expect(coach).to_contain_text(title)
    coach.locator('[data-fix=text]').click()
    expect(page.locator('#description')).to_be_focused()
    note = 'There are brown spots on the leaves of 3 plants.'
    page.locator('#description').fill(note)
    expect(page.locator('[data-coach-guide] .ec-found')).to_have_count(3)
    advance.click()
    expect(coach.locator('.ec-found')).to_have_count(3)
    # Remove all network fixtures. Reload using only the cached app, tab identity and saved draft.
    # wait_for_function uses eval, which the cached report's security policy blocks.
    page.evaluate("""() => new Promise((resolve, reject) => {
      const workers = navigator.serviceWorker;
      if (workers.controller) return resolve();
      const timer = setTimeout(() => reject(new Error('No controlling service worker')), 15000);
      workers.addEventListener('controllerchange', () => {
        if (workers.controller) { clearTimeout(timer); resolve(); }
      }, {once: true});
    })""")
    page.locator('#save-draft').click()
    page.get_by_text('Draft saved on this device.', exact=True).wait_for()
    page.context.unroute_all(behavior='wait')
    page.context.set_offline(True)
    page.reload(wait_until='domcontentloaded')
    advance.click()
    expect(page.locator('#description')).to_have_value(note)
    advance.click()
    expect(coach).to_contain_text('Very dark.')
    expect(coach.locator('.ec-found')).to_have_count(3)
    coach.locator('[data-fix=photos]').click()
    page.locator('[data-remove]').click()
    advance.click()
    expect(coach).to_contain_text('Add a photo')
    expect(coach).not_to_contain_text('Very dark.')
    expect(page.locator('#report-review')).to_contain_text(note)
    expect(advance).to_be_enabled()
    advance.click()
    page.get_by_role('dialog', name='Submit this suspected incident?').locator('[value=confirm]').click()
    expect(coach).to_be_hidden()
    expect(page.locator('#report-message')).to_contain_text('wait until CropWatch reconnects')
    page.context.close()

    for crop, scope in [('Rice', 'all'), ('Corn', None)]:
        page = open_page(browser, 'farmer', crop, scope)
        page.locator('#step-next').click()
        page.locator('#step-next').click()
        expect(page.locator('#report-review')).to_be_visible()
        expect(page.locator('[data-coach]')).to_be_hidden()
        expect(page.locator('#step-next')).to_be_enabled()
        page.context.close()

    page = open_page(browser, 'technician')
    panel = page.locator('[data-coach-review]')
    expect(panel).to_be_visible()
    expect(panel.locator('input')).to_have_count(2)
    button = panel.locator('button')
    expect(button).to_be_disabled()
    panel.locator('[value=extent]').check()
    preview(page, panel, output, 'technician')
    button.click()
    editor = page.locator('form[data-action="request_info"] [name=message]')
    expect(editor).to_have_value('Please clarify what you observed. About how many plants or rows show this change?')
    editor.fill('Existing hand-written request.')
    button.click()
    expect(editor).to_have_value('Existing hand-written request.')
    expect(panel).to_contain_text('Your message was kept.')
    page.reload()
    expect(editor).to_have_value('Existing hand-written request.')
    panel.locator('[value=change]').check()
    button.click()
    expect(editor).to_have_value('Existing hand-written request.')
    page.context.close()
    assert not writes, writes
    assert not errors, errors
    print('Web coach, localized photos, offline queue, study and flag exclusions, print, technician drafts and no writes passed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', nargs='?', type=Path)
    output = parser.parse_args().output
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3110'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(80):
                if server.poll() is not None:
                    raise RuntimeError('Local coach test server exited.')
                try:
                    with urlopen(host + '/healthz', timeout=1):
                        break
                except OSError:
                    sleep(0.2)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'))
                try:
                    check(browser, output)
                finally:
                    browser.close()
        finally:
            server.terminate()
