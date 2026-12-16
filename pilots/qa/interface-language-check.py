"""Verify that changing locale updates visible copy without altering report data or form values."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

APP = Path(__file__).resolve().parents[2]
HOST = 'http://127.0.0.1:3096'
FIXTURES = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
FIXTURES['handle'].__globals__['HOST'] = HOST


def switch(page, language):
    menu = page.locator('.glass-language')
    if not menu.evaluate('element => element.open'):
        menu.locator('summary').click()
    menu.locator(f'input[value="{language}"]').check()
    expect(page.locator('html')).to_have_attribute('lang', language)


def check_public(browser):
    context = browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce',
                                  service_workers='block')
    pending = []

    def hold_session(route):
        if not route.request.url.startswith(HOST + '/'):
            return route.abort()
        if route.request.url == HOST + '/api/context' and not pending:
            pending.append(route)
            return
        return route.continue_()

    context.route('**/*', hold_session)
    page = context.new_page()
    page.goto(HOST, wait_until='domcontentloaded')
    expect(page.locator('.header-loading')).to_be_visible()
    expect(page.locator('#hero-title')).to_have_text('Protect what you grow.')
    switch(page, 'fil')
    expect(page.locator('#hero-title')).to_have_text('Protektahan ang iyong mga tanim.')
    # Keyboard focus must survive the header refresh when the session arrives late.
    choice = page.locator('.glass-language input[value="fil"]')
    choice.focus()
    pending[0].continue_()
    expect(page.locator('footer')).to_contain_text('Mula sa bukid hanggang sa pagsubaybay.')
    expect(page.locator('html')).to_have_attribute('lang', 'fil')
    expect(page.locator('html')).not_to_have_attribute('lang', 'en')
    expect(choice).to_be_visible()
    expect(choice).to_be_focused()
    page.keyboard.press('Escape')
    expect(choice).to_be_hidden()

    page.goto(HOST + '/knowledge?crop=Rice')
    expect(page.locator('html')).to_have_attribute('lang', 'fil')
    crop = page.locator('select[name=crop]')
    expect(crop).to_have_value('Rice')
    expect(crop.locator('option[value="Rice"]')).to_have_text('Palay')
    expect(page.locator('.resource-card').first.get_by_role('heading')).not_to_have_text('Scout a rice field for damage')
    page.locator('.resource-card').first.get_by_role('link').click()
    expect(page.locator('.resource-article h1')).to_be_visible()
    english = page.evaluate("async () => (await import('/assets/resource-catalog.js')).resources[0].title")
    expect(page.locator('.resource-article h1')).not_to_have_text(english)
    switch(page, 'ceb')
    expect(page.locator('.resource-article h1')).not_to_have_text(english)
    expect(page.locator('.resource-article h1')).not_to_have_text('')
    expect(page.locator('title')).not_to_have_text(english + ' | CropWatch')
    switch(page, 'en')
    expect(page.locator('.resource-article h1')).to_have_text(english)
    context.close()


def check_workspace(browser):
    farmer = FIXTURES['ACTORS']['farmer']
    item = {
        'id': FIXTURES['CASE'], 'event_type': 'case_status', 'title': 'Case status updated',
        'message': 'CW-1001 · Under Review', 'created_at': FIXTURES['STAMP'], 'read_at': None,
    }
    patch = []
    pending = []

    def handle(route):
        path = urlsplit(route.request.url).path
        if path == '/api/context' and not pending:
            pending.append(route)
            return
        if route.request.resource_type == 'document' and path == '/notifications':
            return route.fulfill(response=route.fetch(url=HOST + '/cropwatch-offline-report'))
        if path == '/api/notifications':
            return route.fulfill(json={'items': [item], 'page': 1, 'pages': 1, 'total': 1, 'unread': 1})
        if path == '/api/account/language':
            patch.append(route.request.post_data_json)
            return route.fulfill(status=204)
        return FIXTURES['handle'](route, farmer)

    context = browser.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce',
                                  service_workers='block')
    context.route('**/*', handle)
    context.add_init_script(f"""if (location.origin === '{HOST}' && !sessionStorage.getItem('language-test-seeded')) {{
        sessionStorage.setItem('language-test-seeded', 'true');
        sessionStorage.setItem('cropwatch:draft:{farmer['id']}', JSON.stringify({{
            id: '{FIXTURES['CASE']}',
            values: {{ crop: 'My crop', province_code: '1630400000', municipality_code: '1630400000',
              barangay_name: 'Ampayon', suspected_type: 'Not sure' }}
        }}));
    }}""")
    page = context.new_page()
    page.goto(HOST, wait_until='domcontentloaded')
    expect(page.locator('.header-loading')).to_be_visible()
    switch(page, 'ceb')
    assert patch == []
    with page.expect_response('**/api/account/language'):
        pending[0].fulfill(json={'profile': farmer, 'language': 'en', 'contactRequired': False})
    expect(page.locator('html')).to_have_attribute('lang', 'ceb')
    assert patch == [{'language': 'ceb'}], patch
    with page.expect_response('**/api/account/language'):
        switch(page, 'en')
    patch.clear()

    page.goto(HOST + '/farmer/report')
    expect(page.locator('#report-form')).to_be_visible()
    expect(page.locator('#report-form [name=crop]')).to_have_value('My crop')
    page.locator('#step-next').click()
    observation = page.locator('#description')
    initial_placeholder = observation.get_attribute('placeholder')
    observation.fill('Plain report text')
    switch(page, 'ceb')
    expect(observation).to_have_value('Plain report text')
    expect(observation).not_to_have_attribute('placeholder', initial_placeholder)
    expect(page.locator('#report-form [name=crop]')).to_have_value('My crop')
    expect(page.locator('#main h1')).not_to_have_text('Report a suspected incident')

    page.goto(HOST + '/notifications')
    expect(page.locator('html')).to_have_attribute('lang', 'ceb')
    feed = page.locator('#notifications-feed')
    expect(feed.locator('strong')).to_have_text('Na-update ang kahimtang sa kaso')
    expect(feed).to_contain_text('CW-1001')
    expect(feed.locator('time')).to_contain_text('Nob')
    switch(page, 'en')
    expect(feed.locator('strong')).to_have_text('Case status updated')
    expect(feed.locator('time')).to_contain_text('Nov')
    assert patch == [{'language': 'ceb'}, {'language': 'en'}], patch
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
                check_public(browser)
                check_workspace(browser)
                browser.close()
        finally:
            server.terminate()
    print('Public and account language switching, guide copy, form values, notifications, and dates passed.')
