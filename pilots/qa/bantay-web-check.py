"""Exercise Bantay on public pages and in role workspaces with disposable fixtures."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import parse_qs, urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

APP = Path(__file__).resolve().parents[2]
HOST = 'http://127.0.0.1:3097'
FIXTURES = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
FIXTURES['handle'].__globals__['HOST'] = HOST
CASE = FIXTURES['CASE']
ACTION = '00000000-0000-4000-8000-000000000099'
QUESTION = 'When did you first see the damage? <img src=x>'
MESSENGER = 'https://m.me/cropwatch.qa.fixture'
ENDPOINTS = ('/api/incidents', '/api/work-summary', '/api/notifications')
LABELS = {
    'farmer': ['Report a crop problem', 'Check my report', 'Get help'],
    'technician': ['Review my assignments', 'See farmer replies', 'What’s my next action?'],
    'administrator': ['Review new reports', 'Unassigned cases', 'Check locations for verification'],
}
FIRST_REPLY = {
    'farmer': {'fil': 'Mag-ulat ng problema sa pananim', 'ceb': 'Itaho ang problema sa tanom'},
    'technician': {'fil': 'Suriin ang aking mga nakatalagang kaso', 'ceb': 'Susihon ang akong mga gi-assign nga kaso'},
    'administrator': {'fil': 'Suriin ang mga bagong ulat', 'ceb': 'Susihon ang bag-ong mga taho'},
}


def mock_requests(route, actor, requests, messenger=MESSENGER):
    url = urlsplit(route.request.url)
    if route.request.url == MESSENGER:
        assert 'referer' not in route.request.headers
        return route.fulfill(body='Messenger navigation fixture')
    if url.netloc != urlsplit(HOST).netloc:
        return route.abort()
    query = parse_qs(url.query)
    if url.path == '/api/context':
        return route.fulfill(json={'profile': actor, 'language': 'en', 'contactRequired': False, 'messengerUrl': messenger})
    if url.path == '/api/bantay/history':
        return route.fulfill(json={'revision': None, 'turns': []})
    if url.path == '/api/bantay/chat':
        assert route.request.method == 'POST' and actor['role'] == 'farmer'
        data = route.request.post_data_json
        requests.append((url.path, data))
        message = 'How long have the rice leaves looked brown? <img src=x>'
        if data.get('history'):
            message = ('From the field guide \u00b7 Rice leaves\nCheck the edges of several leaves.\n\n'
                       'Is the change in one patch or spreading?')
        return route.fulfill(json={'title': 'CropWatch guide', 'message': message,
            'links': [{'href': '/knowledge/rice-leaf-symptoms', 'label': 'Document rice leaf symptoms'}]})
    if url.path in ENDPOINTS:
        requests.append((url.path, query))
    if route.request.resource_type == 'document' and url.path == '/notifications':
        return route.fulfill(response=route.fetch(url=HOST + '/cropwatch-offline-report'))
    if url.path == '/api/incidents':
        incident = FIXTURES['case_record'](actor['role'])['incident']
        incident['status'] = 'Needs More Information' if query.get('work') == ['needs-info'] else 'Submitted'
        return route.fulfill(json={'incidents': [incident], 'page': 1, 'pages': 1, 'total': 1})
    if url.path == '/api/incidents/' + CASE:
        data = FIXTURES['case_record'](actor['role'])
        data['incident']['status'] = 'Needs More Information' if actor['role'] == 'farmer' else 'Under Investigation'
        data['history'].insert(0, {'to_status': 'Needs More Information', 'remarks': QUESTION, 'created_at': FIXTURES['STAMP']})
        return route.fulfill(json=data)
    if url.path == '/api/work-summary':
        if actor['role'] == 'technician' and sum(path == '/api/work-summary' for path, _ in requests) == 1:
            return route.fulfill(status=503, json={'error': 'Fixture service outage.'})
        return route.fulfill(json={'totals': {'action': 2, 'follow-up': 1, 'unassigned': 3, 'unmatched': 4}})
    if url.path == '/api/notifications' and query.get('scope') == ['farmer-replies']:
        return route.fulfill(json={'items': [{'id': ACTION, 'event_type': 'farmer_reply', 'title': 'Farmer replied',
            'message': 'CW-ROLE-TEST · Farmer replied', 'incident_id': CASE,
            'case_action_id': ACTION, 'created_at': FIXTURES['STAMP']}], 'page': 1, 'pages': 1, 'total': 1, 'unread': 0})
    return FIXTURES['handle'](route, actor)


def switch(page, language):
    selector = page.locator('.glass-language')
    if not selector.evaluate('menu => menu.open'):
        selector.locator('summary').click()
    selector.locator(f'input[value="{language}"]').check()
    expect(page.locator('html')).to_have_attribute('lang', language)


def launch(page):
    page.get_by_role('button', name='Open Bantay').click()
    panel = page.get_by_role('dialog', name='Bantay')
    expect(panel).to_be_visible()
    return panel


def press(panel, label, href):
    panel.get_by_role('button', name=label, exact=True).click()
    expect(panel.locator(f'a[href="{href}"]').last).to_be_visible()


def case_choices(page, role):
    page.goto(HOST + '/incidents/' + CASE)
    panel = launch(page)
    if role == 'farmer':
        press(panel, 'Check my report', '/incidents/' + CASE + '#case-actions')
        quote = panel.locator('blockquote')
        expect(quote).to_have_text(QUESTION)
        assert quote.locator('img').count() == 0
        panel.get_by_role('link', name='Reply to MAO').click()
        expect(panel).to_be_hidden()
        expect(page).to_have_url(HOST + '/incidents/' + CASE + '#case-actions')
    else:
        press(panel, 'What’s my next action?', '/incidents/' + CASE + '#case-actions')
        expect(panel.get_by_text('Under Investigation', exact=True)).to_be_visible()


def check_role(browser, role):
    actor = FIXTURES['ACTORS'][role]
    requests = []
    context = browser.new_context(viewport={'width': 350, 'height': 800}, service_workers='block', reduced_motion='reduce')
    context.route('**/*', lambda route: mock_requests(route, actor, requests))
    page = context.new_page()
    page.goto(HOST + '/' + role + '/reports')
    expect(page.locator('#case-list tbody')).to_be_visible()
    assert not [query for path, query in requests if path == '/api/work-summary' or query.get('scope') == ['farmer-replies']]
    launcher = page.get_by_role('button', name='Open Bantay')
    expect(launcher).to_have_text('')
    expect(launcher.locator('img')).to_have_attribute('src', '/assets/bantay-head.webp')
    expect(launcher.locator('img')).to_have_css('background-color', 'rgba(0, 0, 0, 0)')
    panel = launch(page)
    expect(panel.locator('img')).to_have_js_property('complete', True)
    expect(panel.locator('img')).to_have_css('background-color', 'rgba(0, 0, 0, 0)')
    assert panel.locator('img').evaluate('image => image.naturalWidth > 0')
    replies = panel.locator('.bantay-replies button')
    expect(replies).to_have_text(LABELS[role])
    expect(panel.get_by_role('button', name='Close Bantay')).to_be_focused()
    compact = panel.bounding_box()
    buttons = [button.bounding_box() for button in replies.all()]
    assert len(buttons) == 3 and len({button['y'] for button in buttons}) == 1
    assert all(a['x'] + a['width'] < b['x'] for a, b in zip(buttons, buttons[1:]))
    expand = panel.get_by_role('button', name='Expand Bantay')
    expand.click()
    restore = panel.get_by_role('button', name='Restore Bantay size')
    expect(restore).to_have_attribute('aria-pressed', 'true')
    expanded = panel.bounding_box()
    assert expanded['height'] > compact['height']
    assert expanded['x'] >= 0 and expanded['y'] >= 0
    restore.click()
    expect(expand).to_have_attribute('aria-pressed', 'false')
    expect(panel.locator('a[href*="messenger"], a[href*="m.me"]')).to_have_count(0)
    expect(panel.locator('[data-remember]')).not_to_be_checked()
    for language, label in FIRST_REPLY[role].items():
        switch(page, language)
        expect(replies.first).to_have_text(label)
        assert all(translated != english for translated, english in zip(replies.all_text_contents(), LABELS[role]))
        expect(panel.locator('.bantay-memory')).not_to_contain_text('Save my last')
    switch(page, 'en')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    assert panel.bounding_box()['y'] + panel.bounding_box()['height'] < page.locator('.mobile-work-actions').bounding_box()['y']

    chat = panel.get_by_role('textbox', name='Ask Bantay')
    if role == 'farmer':
        question = 'The edges of my rice leaves are turning brown.'
        expect(chat).to_be_visible()
        chat.fill(question)
        chat.press('Enter')
        expect(panel.get_by_text(question)).to_be_visible()
        expect(panel.get_by_text('How long have the rice leaves looked brown? <img src=x>')).to_be_in_viewport()
        expect(panel.locator('.bantay-chat-answer img')).to_have_count(0)
        expect(panel.get_by_role('link', name='Document rice leaf symptoms')).to_have_attribute('href', '/knowledge/rice-leaf-symptoms')
        chat.fill('I noticed it yesterday.')
        panel.get_by_role('button', name='Send', exact=True).click()
        expect(panel.locator('.bantay-chat-answer')).to_have_count(2)
        answer = panel.locator('.bantay-chat-answer').last
        question_line = answer.locator(':scope > p')
        expect(question_line).to_have_text('Is the change in one patch or spreading?')
        expect(question_line).to_be_in_viewport()
        passage = answer.locator('.bantay-passage')
        expect(passage).to_contain_text('Check the edges of several leaves.')
        assert question_line.bounding_box()['y'] < passage.bounding_box()['y']
        if folder := os.environ.get('CW_BANTAY_SCREENSHOTS'):
            page.screenshot(path=Path(folder) / 'bantay-guide.png', animations='disabled')
        typed = [data for path, data in requests if path == '/api/bantay/chat']
        assert typed[0]['question'] == question and typed[0]['history'] == []
        assert typed[0]['saveRevision'] is None
        assert typed[1]['history'][0]['question'] == question
        expect(replies).to_have_text(LABELS[role])
        expect(panel).to_be_visible()
        press(panel, 'Report a crop problem', '/farmer/report#report-form')
        press(panel, 'Check my report', '/farmer/reports?work=needs-info')
        press(panel, 'Get help', '/conversations')
        expect(panel.locator('a[href="/knowledge"]')).to_be_visible()
    elif role == 'technician':
        expect(chat).to_be_visible()
        panel.get_by_role('button', name='Review my assignments', exact=True).click()
        expect(panel.get_by_text('Bantay could not load this information. Try again.')).to_be_visible()
        panel.get_by_role('button', name='Retry', exact=True).click()
        expect(panel.locator('a[href="/technician/reports?work=action"]')).to_be_visible()
        expect(panel.locator('a[href="/technician/reports?work=follow-up"]')).to_contain_text('No update in 7 days')
        press(panel, 'See farmer replies', '/incidents/' + CASE + '#action-' + ACTION)
        press(panel, 'What’s my next action?', '/technician/reports')
        expect(panel.get_by_text('Choose an assigned case to see the actions available at its current stage.')).to_be_visible()
        panel.get_by_role('link', name='View all farmer replies').click()
        expect(page.locator('#inbox-scope')).to_have_value('farmer-replies')
        expect(page.locator('#notifications-feed')).to_contain_text('Farmer replied')
        panel = launch(page)
    else:
        expect(chat).to_be_visible()
        press(panel, 'Review new reports', '/administrator/reports?status=Submitted&sort=newest')
        press(panel, 'Unassigned cases', '/administrator/reports?work=unassigned')
        press(panel, 'Check locations for verification', '/administrator/reports?work=unmatched')
        expect(panel.locator('a[href="/administrator/reports?work=unmatched"]')).to_contain_text('4')

    switch(page, 'fil')
    expect(replies.first).to_have_text(FIRST_REPLY[role]['fil'])
    if role == 'administrator':
        expect(panel.locator('a[href="/administrator/reports?work=unmatched"]')).to_contain_text('Buksan ang pagsusuri ng lokasyon')
    switch(page, 'en')
    panel.get_by_role('button', name='Close Bantay').press('Escape')
    expect(panel).to_be_hidden()
    expect(page.get_by_role('button', name='Open Bantay')).to_be_focused()
    page.set_viewport_size({'width': 1280, 'height': 820})
    if role != 'administrator':
        case_choices(page, role)
    context.close()


def check_messenger_consent(browser):
    token = 'c' * 64
    path = '/messenger/link'
    thread = '00000000-0000-4000-8000-000000000077'
    changes = []
    signed_in = False

    def respond(route):
        request = route.request
        url = urlsplit(request.url)
        if url.path == path:
            return route.fulfill(path=str(APP / 'public/messenger-link.html'), content_type='text/html')
        if url.path == '/api/messenger/link':
            if not signed_in:
                return route.fulfill(status=401, json={'error': 'Sign in to continue.'})
            if request.method == 'POST':
                changes.append(request.post_data_json)
            return route.fulfill(json={'linked': False, 'pageUrl': MESSENGER})
        if url.path == '/api/conversations':
            return route.fulfill(json={'items': [{'id': thread, 'subject': 'Practice conversation'}]})
        return route.continue_()

    context = browser.new_context(service_workers='block')
    context.route(HOST + '/**', respond)
    page = context.new_page()
    page.goto(HOST + path + '?conversation=' + thread + '#link=' + token)
    expect(page).to_have_url(HOST + path)
    expect(page.get_by_role('link', name='Sign in')).to_have_attribute('href', '/sign-in?next=messenger')
    expect(page.get_by_role('link', name='Create an account')).to_have_attribute('href', '/register?next=messenger')

    signed_in = True
    page.reload()
    expect(page.get_by_label('Continue an existing CropWatch conversation')).to_have_value(thread)
    expect(page.get_by_role('checkbox')).not_to_be_checked()
    page.get_by_role('checkbox').check()
    page.get_by_role('button', name='I agree to link Messenger').click()
    expect(page.get_by_role('status')).to_contain_text('Confirm link in the chat')
    assert changes == [{'token': token, 'importText': True, 'conversation': thread}]
    expect(page.get_by_role('link', name='Open Messenger')).to_have_attribute('href', MESSENGER)
    page.reload()
    expect(page.get_by_role('button', name='I agree to link Messenger')).to_be_hidden()
    context.close()


if __name__ == '__main__':
    with subprocess.Popen(['node', 'src/server.js'], cwd=APP, env={**os.environ, 'PORT': '3097'}, stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(50):
                try:
                    with urlopen(HOST + '/healthz', timeout=1):
                        break
                except OSError:
                    sleep(.1)
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])
                for role in LABELS:
                    check_role(browser, role)
                check_messenger_consent(browser)
                no_page = browser.new_context(service_workers='block')
                no_page.route('**/*', lambda route: mock_requests(route, FIXTURES['ACTORS']['farmer'], [], messenger=None))
                workspace = no_page.new_page()
                workspace.goto(HOST + '/farmer/reports')
                expect(launch(workspace).locator('.bantay-messenger')).to_have_count(0)
                no_page.close()
                for viewport in ({'width': 1440, 'height': 900}, {'width': 390, 'height': 844},
                                 {'width': 320, 'height': 640}, {'width': 800, 'height': 360}):
                    visitor = browser.new_page(viewport=viewport)
                    for path in ('/', '/sign-in', '/knowledge'):
                        visitor.goto(HOST + path)
                        launcher = visitor.get_by_role('button', name='Open Bantay')
                        expect(launcher).to_be_in_viewport()
                        assert launcher.evaluate("el => getComputedStyle(el, '::after').animationIterationCount") == 'infinite'
                        panel = launch(visitor)
                        assert panel.evaluate('''el => {
                            const box = el.getBoundingClientRect();
                            return box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
                        }''')
                        expect(panel.get_by_role('link', name='Sign in', exact=True)).to_have_attribute('href', '/sign-in')
                        expect(panel.get_by_role('link', name='Create an account')).to_have_attribute('href', '/register')
                        expect(panel.locator('.bantay-messenger, .bantay-compose, [data-bantay-reply]')).to_have_count(0)
                    visitor.close()
                visitor = browser.new_page(reduced_motion='reduce')
                visitor.goto(HOST + '/')
                launcher = visitor.get_by_role('button', name='Open Bantay')
                expect(launcher).to_be_visible()
                assert launcher.evaluate("el => getComputedStyle(el, '::after').animationName") == 'none'
                browser.close()
        finally:
            server.terminate()
    print('Bantay guest sign-in gate, pulse, responsive layout, typed farmer chat, role shortcuts, languages, keyboard closing, and Messenger consent passed.')
