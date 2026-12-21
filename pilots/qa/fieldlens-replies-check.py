"""Exercise one local technician request and farmer response. No real reports or accounts."""
import argparse
import base64
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

qa = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
host = 'http://127.0.0.1:3111'
qa['handle'].__globals__['HOST'] = host
preview = runpy.run_path(str(Path(__file__).with_name('fieldlens-coach-check.py')))['preview']
actors = qa['ACTORS']
case_path = '/incidents/' + qa['CASE']
waiting, active = 'Needs More Information', 'Under Investigation'
question = 'When did you first notice it? How many rows are affected? Please send a clear photo.'
answer = 'Two rows near the entrance.'
qa['STATE'].update(assigned=True, status=waiting)
qa['case_record'].__globals__['CLARIFICATION'] = question
request = dict(id='00000000-0000-4000-8000-000000000051', actor_id=actors['technician']['id'],
               actor_role='technician', actor_name='QA Technician', action_type='request_info', visibility='farmer',
               message=question, status_before=active, status_after=waiting, created_at=qa['STAMP'])
reply = dict(id='00000000-0000-4000-8000-000000000052', actor_id=actors['farmer']['id'],
             actor_role='farmer', actor_name='QA Farmer', action_type='clarify', visibility='farmer',
             message=answer, status_before=waiting, status_after=active, created_at='2026-12-01T01:02:03Z')
photo = dict(id='00000000-0000-4000-8000-000000000053', action_id=reply['id'], content_type='image/png',
             original_name='field.png', size_bytes=3200, created_at=reply['created_at'])
errors, uploads, writes = [], [], []
follow_up = 'Please clarify what you observed. When did you first notice it?'
edited = follow_up.removesuffix('?') + ' near the entrance?'
second = dict(request, id='00000000-0000-4000-8000-000000000055', message=edited,
              created_at='2026-12-02T01:02:03Z')


def handle(route, role, enabled):
    req = route.request
    path = urlsplit(req.url).path
    if path == '/api' + case_path:
        data = qa['case_record'](role)
        data['incident'].update(crop='Corn', description='Yellow leaves in three rows yesterday.')
        data['assignment'] = dict(technician_id=actors['technician']['id'], technician_name='QA Technician',
                                  administrator_name='Office', assigned_by=actors['administrator']['id'],
                                  assigned_at=qa['STAMP'])
        data['actions'] = ([reply] if writes else []) + [request]
        if enabled == 'assistant':
            data['incident']['description'] = 'Yellow leaves.'
            data['actions'][-1] = dict(request, message=question + ' Which part? Which variety?')
        if len(writes) == 2:
            data['actions'].insert(0, second)
        data['attachments'] = [photo] if writes else []
        data['fieldlens'] = dict(enabled=True)
        if enabled and ((role == 'farmer' and len(writes) != 1) or (role == 'technician' and len(writes) == 1)):
            data['fieldlens']['replies'] = True
            if enabled == 'assistant' and role == 'technician':
                data['fieldlens']['replyAssistant'] = True
        if role == 'technician':
            data['fieldlens'].update(coach=True, views=[
                dict(ref='photos/'+qa['PHOTO'], reply=False, created_at=qa['STAMP']),
                dict(ref='media/'+photo['id'], reply=True, created_at=reply['created_at'], actionId=reply['id'])])
        return route.fulfill(json=data)
    if path == '/api' + case_path + '/media/' + photo['id']:
        return route.fulfill(body=uploads[0], content_type='image/png')
    if path == '/api/media/stage':
        if req.method == 'GET':
            return route.fulfill(json={'items': []})
        assert role == 'farmer' and req.method == 'POST' and not uploads
        assert b'filename="field.png"' in req.post_data_buffer
        uploads.append(image_bytes)
        return route.fulfill(json=dict(media=photo))
    if path == '/api' + case_path + '/actions':
        assert req.method == 'POST'
        payload = req.post_data_json
        assert payload.pop('action_key')
        if role == 'technician':
            assert enabled == 'assistant' and len(writes) == 1
            assert payload == dict(action='request_info', message=edited, media_ids=[]), payload
            writes.append(payload)
            qa['STATE']['status'] = waiting
            qa['case_record'].__globals__['CLARIFICATION'] = edited
            return route.fulfill(json=dict(action_id=second['id'], status=waiting))
        assert role == 'farmer' and not writes
        assert payload == dict(action='clarify', message=answer, media_ids=[photo['id']]), payload
        writes.append(payload)
        qa['STATE']['status'] = active
        return route.fulfill(json=dict(action_id=reply['id'], status=active))
    if req.method != 'GET' and path != '/api/account/language':
        errors.append((req.method, path))
        return route.abort()
    return qa['handle'](route, actors[role])


def open_page(browser, role, enabled=True):
    ctx = browser.new_context(viewport={'width': 390, 'height': 850}, reduced_motion='reduce',
                             service_workers='block')
    ctx.route('**/*', lambda route: handle(route, role, enabled))
    page = ctx.new_page()
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.set_default_timeout(14000)
    page.goto(host + case_path)
    page.locator('#case-actions').wait_for()
    return page


def language(page, lang):
    page.evaluate("async lang => (await import('/assets/i18n.js')).setLanguage(lang)", lang)


def check(browser, output):
    global image_bytes
    disabled = open_page(browser, 'farmer', False)
    expect(disabled.locator('[data-reply-guide]')).to_have_count(0)
    expect(disabled.locator('#clarify-message')).to_be_editable()
    disabled.context.close()

    page = open_page(browser, 'farmer')
    guide = page.locator('[data-reply-guide=farmer]')
    field = page.locator('#clarify-message')
    send = page.locator('form[data-action=clarify] button[type=submit]')
    expect(guide.locator('li')).to_have_count(3)
    expect(guide.locator('.ec-found')).to_have_count(0)
    expect(guide).to_contain_text(question)
    field.fill('Two rows yesterday.')
    expect(guide.locator('.ec-found')).to_have_count(2)
    field.fill(answer)
    expect(guide.locator('.ec-found')).to_have_count(1)
    page.reload()
    expect(field).to_have_value(answer)
    expect(guide.locator('[data-topic=extent] .ec-found')).to_have_count(1)
    expect(guide.locator('[data-topic=time] .ec-look')).to_have_count(1)
    request['id'] = '00000000-0000-4000-8000-000000000054'
    page.reload()
    expect(field).to_have_value('')
    expect(guide.locator('.ec-found')).to_have_count(0)
    field.fill(answer)
    image_bytes = base64.b64decode(page.evaluate("""() => {
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=160;
        canvas.getContext('2d').fillRect(0,0,160,160);
        return canvas.toDataURL().split(',')[1];
    }"""))
    upload = page.locator('#media-clarify-files')
    image = dict(name='field.png', mimeType='image/png', buffer=image_bytes)
    upload.set_input_files(image)
    expect(guide).to_contain_text('Very dark.')
    expect(guide.locator('.ec-found')).to_have_count(2)
    remove = page.locator('form[data-action=clarify] [data-remove]')
    # Bring the control into view after image decoding changes the mobile layout.
    remove.evaluate("el => el.scrollIntoView({block:'center', behavior:'instant'})")
    expect(remove).to_be_enabled()
    remove.click()
    expect(remove).to_have_count(0)
    expect(guide.locator('.ec-found')).to_have_count(1)
    expect(guide).not_to_contain_text('Very dark.')
    upload.set_input_files(image)
    for lang, title in [('fil', 'Gabay sa pagsagot'), ('ceb', 'Giya sa pagtubag'), ('en', 'Reply guide')]:
        language(page, lang)
        expect(guide).to_contain_text(title)
        expect(field).to_have_value(answer)
    preview(page, guide, output, 'farmer')
    assert not writes and not uploads
    send.click()
    expect(page.locator('#case-feedback')).to_contain_text('Your response was sent.')
    expect(page.locator('[data-reply-guide]')).to_have_count(0)
    page.context.close()

    page = open_page(browser, 'technician')
    review = page.locator('[data-reply-guide=review]')
    expect(review).to_contain_text(answer)
    expect(review.locator('.ec-found')).to_have_count(2)
    expect(review.locator('[data-topic=time] .ec-look')).to_have_count(1)
    expect(review.locator('[data-draft-follow-up]')).to_have_count(0)
    expect(page.locator('[data-coach-review]')).to_have_count(1)
    preview(page, review, output, 'technician')
    review.locator('a').click()
    assert page.url.endswith('#action-'+reply['id'])
    expect(page.locator('#action-'+reply['id'])).to_contain_text(answer)
    language(page, 'fil')
    expect(review).to_contain_text('Pinakabagong sagot')
    page.context.close()
    assert not errors, errors
    assert len(writes) == len(uploads) == 1
    print('Guided reply, draft recovery, live checks, photo removal, languages, optional send, technician review and timeline passed.')

    page = open_page(browser, 'technician', 'assistant')
    review = page.locator('[data-reply-guide=review]')
    draft = review.locator('[data-draft-follow-up]')
    choice = review.get_by_role('checkbox')
    field = page.locator('#request_info-message')
    expect(review).to_contain_text('Follow-up assistant')
    expect(review.locator('[data-topic=part]')).to_contain_text('Mentioned in the report')
    expect(review.locator('[data-topic=manual]')).to_contain_text('Review manually')
    expect(review.locator('.ec-found')).to_have_count(2)
    expect(choice).to_have_count(1)
    expect(choice).to_have_value('time')
    expect(draft).to_be_disabled()
    choice.check()
    for lang, title in [('fil', 'Gabay sa muling pagtatanong'), ('ceb', 'Giya sa dugang pangutana'),
                        ('en', 'Follow-up assistant')]:
        language(page, lang)
        expect(review).to_contain_text(title)
        expect(choice).to_be_checked()
        assert review.evaluate('el => el.scrollWidth <= el.clientWidth')
    preview(page, review, output, 'assistant')
    choice.uncheck()
    expect(draft).to_be_disabled()
    choice.check()
    form = page.locator('form[data-action=request_info]')
    page.locator('details:has(> .action-editor > form[data-action=request_info]) > summary').click()
    form.locator('.case-attachments > summary').click()
    page.locator('#media-request_info-files').set_input_files(image)
    expect(form.locator('[data-remove]')).to_have_count(1)
    draft.click()
    expect(field).to_have_value('')
    expect(review).to_contain_text('Finish your current draft')
    form.locator('[data-remove]').click()
    form.evaluate("el=>el.dataset.pending='true'")
    draft.click()
    expect(field).to_have_value('')
    form.evaluate("el=>delete el.dataset.pending")
    form.evaluate("el=>el.closest('details').open=false")
    draft.click()
    expect(field).to_be_focused()
    expect(field).to_have_value(follow_up)
    field.fill(edited)
    draft.click()
    expect(field).to_have_value(edited)
    expect(review).to_contain_text('Finish your current draft')
    page.reload()
    expect(field).to_have_value(edited)
    expect(choice).not_to_be_checked()
    assert len(writes) == len(uploads) == 1
    form.locator('[type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('The clarification request was shared')
    expect(review).to_have_count(0)
    page.context.close()

    page = open_page(browser, 'farmer', 'assistant')
    guide = page.locator('[data-reply-guide=farmer]')
    expect(guide).to_contain_text(edited)
    expect(guide.locator('[data-topic=time]')).to_have_count(1)
    expect(guide.locator('li')).to_have_count(1)
    expect(guide.locator('[data-draft-follow-up]')).to_have_count(0)
    expect(page.locator('#clarify-message')).to_be_editable()
    preview(page, guide, output, 'follow-up')
    page.context.close()
    assert len(writes) == 2 and len(uploads) == 1 and not errors, errors
    print('Follow-up selection, translation, protected drafts, attachments, edit, send and new farmer round passed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', nargs='?', type=Path)
    output = parser.parse_args().output
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node', 'src/server.js'], cwd=qa['APP'], env={**env, 'PORT': '3111'},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(80):
                if server.poll() is not None:
                    raise RuntimeError('Local reply test server exited.')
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
