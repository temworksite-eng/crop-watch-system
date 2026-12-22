"""Run FieldLens with a local CropWatch server, synthetic camera and fictional draft."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
URL = 'http://127.0.0.1:3091'
CAMERA = r"""
const tag = new Image();
tag.src = 'data:image/svg+xml;base64,' + 'MARKER_DATA';
window.cameraRequests = 0;
window.takeFrame = async function() {
  await tag.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 420;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#386a39';
  pen.fillRect(0,0,640,420);
  pen.drawImage(tag,60,120,150,150);
  window.fakeCamera = canvas.captureStream(12);
  const interval = setInterval(() => {
    if (!canvas.isConnected && !stream.active) clearInterval(interval);
    else if (window.dimCamera) {
      pen.fillStyle = '#101010';
      pen.fillRect(0,0,640,420);
    } else pen.drawImage(tag,60,120,150,150);
  }, 85);
  const stream = window.fakeCamera;
  return stream;
};
navigator.mediaDevices.getUserMedia = async options => {
  if (options.audio !== false) throw Error('Unexpected audio');
  window.cameraRequests++;
  return window.takeFrame();
};
window.events = [];
window.ReactNativeWebView = { postMessage: v => window.events.push(v) };
""".replace('MARKER_DATA', base64.b64encode((ROOT/'public/assets/fieldlens-marker.svg').read_bytes()).decode())
DRAFT = """
if (location.origin === 'http://127.0.0.1:3091' && !sessionStorage.getItem('initialized')) {
  sessionStorage.setItem('initialized','yes');
  sessionStorage.setItem('cropwatch:draft:00000000-0000-4000-8000-000000000011', JSON.stringify({
    id:'00000000-0000-4000-8000-000000000012',
    values: {crop:'Rice',province_code:'1630400000',municipality_code:'1630400000',
      barangay_name:'Ampayon',description:'Naay mga mantsa sa dahon sa humay.'}
  }));
}
"""


def wait_for_state(page, predicate):
    # The cached offline document forbids the eval used by wait_for_function.
    for _ in range(120):
        if page.evaluate(predicate):
            return
        page.wait_for_timeout(50)
    raise AssertionError(predicate)


def web(browser, captures):
    context = browser.new_context(viewport={'width': 390, 'height': 850})
    p = context.new_page()
    p.set_default_timeout(12000)
    errors, writes = [], []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.on('request', lambda req: writes.append(req.url) if req.method in ('POST','PUT') else None)
    p.add_init_script(CAMERA + DRAFT)
    p.goto(URL+'/farmer/report')
    p.wait_for_function('navigator.serviceWorker.controller !== null')
    p.locator('#step-next').click()
    p.locator('[data-fieldlens] strong').wait_for()
    assert 'marks' in p.locator('[data-fieldlens] strong').inner_text()
    conditions = p.locator('[data-area-panel]')
    conditions.locator('summary').click()
    conditions.get_by_text('Isolated showers <test>', exact=True).wait_for()
    assert conditions.locator('test').count() == 0
    assert conditions.locator('img').count() == 2
    assert '2027-01' in conditions.inner_text() and '0.778' in conditions.inner_text()
    p.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('fil')")
    assert 'taya ng NDVI' in conditions.inner_text() and 'Isolated showers <test>' in conditions.inner_text()
    p.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('en')")
    assert p.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    conditions.screenshot(path=str(captures/'area.png'))
    conditions.locator('summary').click()
    guide = p.locator('[data-lens-guide] details')
    guide.locator('summary').click()
    assert guide.locator('h3').inner_text() == 'Document rice leaf symptoms'
    p.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('ceb')")
    assert 'mantsa' in p.locator('[data-fieldlens] strong').inner_text()
    assert 'humay' in guide.locator('h3').inner_text()
    assert 'Kahimtang' in conditions.locator('summary').inner_text()
    guide.locator('summary').click()
    p.locator('#fieldlens-answer').fill('Sa tunga sa dahon.')
    assert 'Sa tunga' not in p.locator('#description').input_value()
    p.locator('[data-fieldlens]').screenshot(path=str(captures/'prompt.png'))
    p.locator('[data-fieldlens] button').click()
    expected = p.locator('#description').input_value()
    assert expected.endswith('Sa tunga sa dahon.') and expected.count('mantsa') == 2
    assert not p.locator('[data-fieldlens]').is_visible()
    p.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('en')")
    assert p.evaluate('window.cameraRequests') == 0
    p.locator('#show-camera-guide').click()
    p.locator('[data-guide] summary').click()
    p.get_by_text('Marker aligned.', exact=True).wait_for()
    p.locator('.camera-capture').screenshot(path=str(captures/'camera.png'))
    p.locator('[data-capture]').click()
    p.locator('[data-retake]').click()
    p.get_by_text('Marker aligned.', exact=True).wait_for()
    p.locator('[data-capture]').click()
    p.locator('[data-keep]').click()
    wait_for_state(p, '() => !window.fakeCamera.active')
    p.locator('[data-photo-hint]').first.wait_for(state='visible')
    dark = p.evaluate("""() => {
      const c=document.createElement('canvas');
      c.width=c.height=160;
      c.getContext('2d').fillRect(0,0,160,160);
      return c.toDataURL('image/png').split(',')[1];
    }""")
    p.locator('#report-media-files').set_input_files({'name':'dark.png','mimeType':'image/png','buffer':base64.b64decode(dark)})
    p.get_by_text('Very dark photo. Try more light.',exact=True).wait_for()
    p.locator('#save-draft').click()
    p.get_by_text('Draft saved on this device.',exact=True).wait_for()
    assert not writes, writes
    context.set_offline(True)
    p.reload(wait_until='domcontentloaded')
    p.locator('#step-next').click()
    p.locator('#description').wait_for()
    assert p.locator('#description').input_value() == expected
    assert p.locator('[data-photo-hint]').count() == 2
    conditions.locator('summary').click()
    conditions.get_by_text('Area conditions are unavailable. You can continue without them.',exact=True).wait_for()
    assert conditions.locator('img').count() == 0
    conditions.locator('summary').click()
    guide.locator('summary').click()
    assert guide.locator('h3').inner_text() == 'Document rice leaf symptoms'
    p.locator('#show-camera-guide').click()
    p.locator('[data-guide] summary').click()
    p.get_by_text('Marker aligned.',exact=True).wait_for()
    p.locator('[data-close]').click()
    wait_for_state(p, '() => !window.fakeCamera.active')
    p.evaluate("() => { navigator.mediaDevices.getUserMedia=async()=>{throw Error('denied')}; }")
    p.locator('#show-camera-guide').click()
    p.locator('[data-retry-camera]').wait_for()
    p.locator('[data-close]').click()
    p.locator('#step-next').click()
    p.locator('#report-review').wait_for()
    assert 'Sa tunga sa dahon.' in p.locator('#report-review').inner_text()
    assert 'dark.png' in p.locator('#report-review').inner_text()
    # Only the fixture responses are stubbed. Exercise CropWatch's real reconnection,
    # draft sync, attachment uploads and final submit through its receipt.
    ids = ['00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022']
    uploads, submissions = [], []

    def stage(route):
        if route.request.method == 'POST':
            uploads.append(route.request.post_data_buffer)
            route.fulfill(status=201, json={'media':{'id':ids[len(uploads)-1]}})
        else:
            route.fulfill(json={'items':[{'id':item,'ready':True} for item in ids[:len(uploads)]]})

    def submit(route):
        submissions.append(route.request.post_data_json)
        route.fulfill(status=201, json={'report':{'id':'00000000-0000-4000-8000-000000000012',
                                                 'reference_number':'CW-FIELDLENS-QA'}})

    p.route(URL+'/api/media/stage*', stage)
    p.route(URL+'/api/incidents', submit)
    context.set_offline(False)
    wait_for_state(p, '() => navigator.onLine')
    p.locator('#step-next').click()
    p.get_by_role('dialog', name='Submit this suspected incident?').locator('[value=confirm]').click()
    p.get_by_text('CW-FIELDLENS-QA',exact=True).wait_for()
    assert len(uploads) == 2 and len(submissions) == 1
    assert submissions[0]['description'] == expected and submissions[0]['media_ids'] == ids
    assert not {'analysis','fieldlens','answer','quality','marker','weather','vegetation','context'}.intersection(submissions[0])
    assert not errors, errors
    context.close()


def camera_document(browser, mode='standard'):
    # Exercise the actual local document from Android, with a simulated RN bridge.
    source = (ROOT/'mobile/src/fieldlens-camera.ts').read_text(encoding='utf-8')
    script = json.loads((ROOT/'mobile/assets/fieldlens-camera.json').read_text(encoding='utf-8'))['script']
    html = source.split('html: `',1)[1].split('`,',1)[0].replace('${assets.script}',script)
    html = html.replace("const framingMode = 'standard';", "const framingMode = '%s';" % mode)
    ready = 'ready' if mode == 'plain' else 'aligned'
    p = browser.new_page()
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script(CAMERA)
    p.route('https://fieldlens.invalid/', lambda r: r.fulfill(content_type='text/html',body=html))
    p.goto('https://fieldlens.invalid/')
    wait_for_state(p, "() => events.includes('%s')" % ready)
    if mode != 'plain':
        assert p.evaluate("events.indexOf('steady') >= 0 && events.indexOf('steady') < events.indexOf('aligned')")
    if mode == 'plain':
        assert p.evaluate("!events.includes('searching') && !events.includes('aligned')")
    p.evaluate("window.freezePhoto()")
    assert p.evaluate("events.at(-1)") == 'review'
    if mode == 'standard':
        # Simulate a dark frame, then confirm a retake clears the warning.
        p.evaluate("window.retakePhoto()")
        wait_for_state(p, "() => events.at(-1)==='aligned'")
        p.evaluate("window.dimCamera = true")
        wait_for_state(p, "() => events.at(-1)==='searching'")
        p.evaluate("window.freezePhoto()")
        assert p.evaluate("events.at(-1)") == 'dark'
        p.evaluate("window.dimCamera = false")
    p.evaluate("window.retakePhoto()")
    wait_for_state(p, "() => events.at(-1)==='%s'" % ready)
    p.evaluate("window.freezePhoto();window.keepPhoto()")
    assert p.evaluate("events.at(-1).startsWith('data:image/jpeg;base64,/9j/') && !fakeCamera.active")
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('captures',type=Path)
    captures = parser.parse_args().captures
    captures.mkdir(parents=True,exist_ok=True)
    with subprocess.Popen(['node','pilots/qa/offline-browser-fixture.mjs'],cwd=ROOT) as server:
        try:
            for _ in range(70):
                if server.poll() is not None:
                    raise RuntimeError('Local fixture could not start')
                try:
                    if urlopen(URL+'/healthz',timeout=1).status == 200:
                        break
                except OSError:
                    time.sleep(.15)
            with sync_playwright() as tools:
                browser = tools.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                web(browser,captures)
                camera_document(browser)
                camera_document(browser,'plain')
                camera_document(browser,'guided')
                browser.close()
        finally:
            server.terminate()
    print('FieldLens report, translation, camera, marker, gallery, offline restore and WebView document passed.')
