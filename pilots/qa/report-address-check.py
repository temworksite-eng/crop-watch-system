"""Verify report address guidance and draft restoration with disposable API fixtures."""
import json
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

APP = Path(__file__).resolve().parents[2]
HOST = 'http://127.0.0.1:3096'
FIXTURES = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
FIXTURES['handle'].__globals__['HOST'] = HOST
FARMER = FIXTURES['ACTORS']['farmer']
REQUIRED = 'Enter the barangay name or choose it from the list.'
OTHER_CITY = 'This barangay name appears in another municipality.'


def report_page(browser, draft=None):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, service_workers='block')
    context.route('**/*', lambda route: FIXTURES['handle'](route, FARMER))
    if draft:
        current_draft = {'id': FIXTURES['CASE'], 'values': draft}
        context.add_init_script(f"""
        if (location.origin === {json.dumps(HOST)} && !sessionStorage.getItem('address-qa-seeded')) {{
          sessionStorage.setItem('address-qa-seeded', 'true');
          sessionStorage.setItem({json.dumps('cropwatch:draft:' + FARMER['id'])},
            JSON.stringify({json.dumps(current_draft)}));
        }}
        """)
    page = context.new_page()
    page.goto(HOST + '/farmer/report')
    expect(page.locator('#report-form')).to_be_visible()
    return context, page


def check_location_entry(browser):
    context, page = report_page(browser)
    page.locator('#crop').fill('Rice')
    page.locator('#province_search').fill('Agusan del Norte')
    page.get_by_role('option', name='Agusan del Norte', exact=True).click()
    page.locator('#municipality_search').fill('Buenavista')
    page.get_by_role('option', name='Buenavista', exact=True).click()

    barangay = page.locator('#barangay_name')
    barangay.fill('123456')
    assert page.get_by_role('option', name='Use “123456” for verification').count() == 0
    page.locator('#step-next').click()
    expect(page.locator('[data-error="barangay_name"]')).to_have_text(REQUIRED)
    expect(barangay).to_be_focused()

    barangay.fill('Ampayon')
    expect(page.locator('#location-result')).to_contain_text(OTHER_CITY)
    page.get_by_role('option', name='Use “Ampayon” for verification').click()
    page.locator('#step-next').click()
    page.locator('#description').fill('Several rice leaves have brown spots along the edges.')
    page.locator('#step-next').click()
    review = page.locator('#report-review')
    expect(review).to_contain_text('Ampayon · Buenavista · Agusan del Norte')
    expect(review).to_contain_text(OTHER_CITY)
    context.close()


def check_restored_address(browser):
    context, page = report_page(browser, {
        'province_code': '1630400000',
        'municipality_code': '1630400000',
        'barangay_code': '1630400007',  # Ampayon, from the previous selection.
        'barangay_name': 'Bancasi',
    })
    expect(page.locator('#barangay_name')).to_have_value('Bancasi')
    expect(page.locator('#location-result')).to_contain_text('PSGC match: Bancasi.')
    context.close()


if __name__ == '__main__':
    env = {**os.environ, 'PORT': '3096'}
    with subprocess.Popen(['node', 'src/server.js'], cwd=APP, env=env, stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(50):
                try:
                    with urlopen(HOST + '/healthz', timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    sleep(.1)
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(
                    executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
                check_location_entry(browser)
                check_restored_address(browser)
                browser.close()
        finally:
            server.terminate()
    print('Barangay validation, cross-municipality warnings, and restored draft addresses passed.')
