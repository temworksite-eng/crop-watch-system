"""Exercise the demo landing and consent UI without a remote account or Page."""
import os
from pathlib import Path
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


APP = Path(__file__).resolve().parents[2]
HOST = 'http://127.0.0.1:3098'
DEMO = 'https://m.me/123456789'
TOKEN = 'A' * 43
THREAD = '3e010234-4321-4321-aff3-aabbccddeeff'
PROFILE = {'id': '1b010234-4321-4321-aff3-aabbccddeeff', 'full_name': 'QA CropWatch Farmer', 'role': 'farmer'}


def check(browser):
    pending, signed_in, linked = False, False, False
    context = browser.new_context(service_workers='block', reduced_motion='reduce')
    page = context.new_page()

    def api(route):
        nonlocal pending, signed_in, linked
        request = route.request
        path = urlsplit(request.url).path
        if path == '/api/context':
            return route.fulfill(json={'profile': PROFILE if signed_in else None, 'language': 'en', 'messengerDemo': signed_in})
        if path == '/api/messenger/remember':
            assert request.post_data_json == {'token': TOKEN}
            pending = True
            return route.fulfill(status=204)
        if path == '/api/auth/sign-in':
            assert request.post_data_json['workspace'] == {'messenger': 'connect'}
            signed_in = True
            return route.fulfill(json={'next': '/messenger/connect'})
        if path == '/api/messenger/claim':
            assert signed_in and pending and request.post_data_json == {'consent': True}
            linked, pending = True, False
            return route.fulfill(json={'linked': True, 'thread': THREAD, 'imported': 1})
        if path == '/api/messenger':
            if request.method == 'DELETE':
                assert signed_in and linked
                linked = False
            if not signed_in:
                return route.fulfill(status=401, json={'error': 'Sign in to continue.'})
            return route.fulfill(json={'linked': linked, 'pending': pending, 'name': PROFILE['full_name'], 'pageUrl': DEMO})
        if path == '/api/messenger/start':
            assert signed_in and request.post_data_json == {'thread': THREAD}
            return route.fulfill(json={'url': DEMO + '?ref=cw_' + TOKEN})
        if path == '/api/notifications':
            return route.fulfill(json={'items': [], 'unread': 0})
        return route.fulfill(status=404, json={'error': 'Fixture endpoint unavailable.'})

    context.route('**/api/**', api)
    context.route('https://m.me/**', lambda route: route.fulfill(body='Demo Page destination fixture'))
    page.goto(HOST + '/messenger/connect#link=' + TOKEN)
    expect(page).to_have_url(HOST + '/messenger/connect')
    expect(page.locator('#messenger-auth')).to_be_visible()
    expect(page.locator('#messenger-consent')).to_be_hidden()
    expect(page.locator('#messenger-auth a').last).to_have_attribute('href', '/register?messenger=connect')
    page.locator('#messenger-auth a').first.click()
    page.get_by_label('Email address').fill('qa@example.com')
    page.locator('#password').fill('fixture-password')
    page.locator('#account-form button[type=submit]').click()
    expect(page.locator('#messenger-account')).to_have_text(PROFILE['full_name'])
    assert not linked
    page.get_by_text('I agree to connect these accounts.').click()
    page.get_by_role('button', name='Connect Messenger').click()
    expect(page.locator('#messenger-status')).to_have_text('Messenger is connected.')
    expect(page.get_by_role('link', name='Open Conversations')).to_have_attribute('href', '/conversations?id=' + THREAD)
    expect(page.get_by_role('link', name='Return to Messenger')).to_have_attribute('href', DEMO)

    page.get_by_role('button', name='Disconnect Messenger').click()
    expect(page.get_by_role('button', name='Disconnect Messenger')).to_be_hidden()
    page.goto(HOST + '/messenger/connect?thread=' + THREAD)
    page.get_by_role('button', name='Start in Messenger').click()
    expect(page).to_have_url(DEMO + '?ref=cw_' + TOKEN)
    context.close()


if __name__ == '__main__':
    settings = {
        **os.environ, 'PORT': '3098', 'APP_ORIGIN': HOST, 'NODE_ENV': 'development',
        'SUPABASE_URL': 'http://127.0.0.1:3099', 'SUPABASE_PUBLISHABLE_KEY': 'fixture-publishable',
        'SUPABASE_SECRET_KEY': 'fixture-secret', 'CROPWATCH_META_DEMO': '1',
        'CROPWATCH_META_ISOLATED_DATABASE': '1', 'CROPWATCH_META_PAGE_ID': '123456789',
        'CROPWATCH_META_GRAPH_VERSION': 'v25.0', 'CROPWATCH_META_APP_SECRET': 'fixture-app-secret',
        'CROPWATCH_META_VERIFY_TOKEN': 'fixture-verify', 'CROPWATCH_META_PAGE_TOKEN': 'fixture-token',
    }
    boot = 'import {createApp} from "./src/app.js"; createApp().listen(3098, "127.0.0.1");'
    with subprocess.Popen(['node', '--input-type=module', '-e', boot], cwd=APP, env=settings) as server:
        try:
            for _ in range(50):
                try:
                    with urlopen(HOST + '/healthz', timeout=1):
                        break
                except OSError:
                    sleep(.1)
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
                check(browser)
                browser.close()
        finally:
            server.terminate()
    print('Messenger demo guest gate, post-sign-in consent, unlink, and selected conversation handoff passed.')
