"""Web UI, Android API, real RPCs and prior migrations with isolated test sessions."""
import os, subprocess
from pathlib import Path
from datetime import date, timedelta
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
SPEECH="""window.SpeechRecognition=class {
  start(){this.onresult({results:[Object.assign([{transcript:'rice spots'}],{isFinal:true})]});this.onend()}
  abort(){} stop(){}
}"""

def test(browser,host):
    errors=[]
    def signed(role,width):
        page=browser.new_page(viewport={'width':width,'height':820},extra_http_headers={'X-QA-Role':role})
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.add_init_script(SPEECH)
        page.goto(host+'/knowledge')
        page.set_default_timeout(9000)
        return page
    tech=signed('technician',360)
    tech.locator('.office-desk > summary').click()
    tech.locator('[data-proposal] summary').click()
    form=tech.locator('[data-proposal] form')
    for key,value in dict(language='en',crop='Rice',topic='Crop Health',rights='office').items():
        form.locator('[name='+key+']').select_option(value)
    title='Rice spots <b>on leaves</b>'
    for key,value in dict(title=title,publisher='Test office',scope='Caraga',
        summary='Compare the spots on leaves in nearby rows and record when they first appeared.',
        proof='Internal record',published='2025-01-15',expires=str(date.today()+timedelta(days=50))).items():
        form.locator('[name='+key+']').fill(value)
    form.locator('button').click()
    expect(tech.locator('.office-desk')).to_contain_text('Pending review')
    expect(tech.locator('#office-results article')).to_have_count(0)
    assert tech.evaluate('document.body.scrollWidth<=innerWidth')
    admin=signed('administrator',1200)
    admin.locator('.office-desk > summary').click()
    admin.locator('summary').filter(has_text='Pending review').click()
    admin.locator('[name=reason]').fill('Reviewed original guidance')
    admin.locator('[value=approve]').click()
    expect(admin.locator('.office-form [role=alert]').last).to_contain_text('I checked')
    admin.locator('[name=checked]').check()
    admin.locator('[value=approve]').click()
    expect(admin.locator('#office-results')).to_contain_text(title)
    expect(admin.locator('#office-results b')).to_have_count(0)
    admin.locator('summary').filter(has_text='Approved').click()
    admin.locator('[name=advisory]').fill('Check leaf spots and record the first day.')
    admin.locator('[value=draft]').click()
    expect(admin.locator('[role=status]').filter(has_text='Saved.')).to_have_count(1)
    board=tech.request.get(host+'/api/mobile/field-tools/advisories').json()
    assert 'Check leaf spots' in board['knowledge'][0]['message']
    tech.route('**/advisories',lambda route:route.fulfill(response=route.fetch(url=host+'/cropwatch-offline-report'))
               if route.request.resource_type=='document' else route.continue_())
    tech.goto(host+'/advisories')
    tech.locator('summary').filter(has_text='Create advisory').click()
    tech.locator('[data-source]').select_option(board['knowledge'][0]['id'])
    expect(tech.locator('[data-draft] [name=title]')).to_have_value(title)
    assert 'Check leaf spots' in tech.locator('[data-draft] [name=message]').input_value()
    expect(tech.locator('[data-draft] [name=crop]')).to_have_value('Rice')
    farmer=signed('farmer',360)
    expect(farmer.locator('.office-desk')).to_be_hidden()
    assert farmer.request.get(host+'/api/mobile/fieldlens/knowledge/desk').status==403
    expect(farmer.locator('#office-results')).to_contain_text(title)
    farmer.locator('.office-speech button').click()
    expect(farmer.locator('#resource-search')).to_have_value('rice spots')
    farmer.locator('#search-resources').click()
    expect(farmer.locator('#office-results')).to_contain_text(title)
    farmer.locator('.bantay-launcher').click()
    expect(farmer.locator('.bantay-compose [type=submit]')).to_be_enabled()
    farmer.locator('.bantay-compose [data-voice] button').click()
    expect(farmer.locator('#bantay-question')).to_have_value('rice spots')
    farmer.locator('.bantay-compose [type=submit]').click()
    link=farmer.locator('.bantay-links a[href*="source="]')
    expect(link).to_have_text(title)
    link.click()
    expect(farmer.locator('#office-results')).to_contain_text(title)
    assert farmer.evaluate('document.body.scrollWidth<=innerWidth')
    res=farmer.request.post(host+'/api/mobile/bantay/chat',data={'question':'spot on a mango leaf'})
    assert res.ok and 'matching crop guide' in res.json()['message']
    admin.locator('[data-refresh]').click()
    admin.locator('summary').filter(has_text='Frequent questions').click()
    expect(admin.locator('.office-desk')).to_contain_text('Gaps 1')
    admin.locator('summary').filter(has_text='Approved').click()
    admin.locator('[name=reason]').fill('Recheck original source')
    admin.locator('[value=retire]').click()
    expect(admin.locator('summary').filter(has_text='Retired')).to_have_count(1)
    farmer.reload()
    expect(farmer.locator('#office-results')).to_contain_text('unavailable')
    assert farmer.request.get(host+'/api/mobile/fieldlens/knowledge').json()=={'items':[]}
    assert not errors,errors

if __name__=='__main__':
    with subprocess.Popen(['node','pilots/qa/knowledge-fixture.js'],cwd=ROOT,stdout=subprocess.PIPE,text=True) as fixture:
        try:
            host='http://127.0.0.1:'+str(int(fixture.stdout.readline()))
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                test(browser,host)
                browser.close()
        finally:
            fixture.terminate()
    print('Knowledge proposals, approval, voice, citation, staff draft, mobile API, gaps and retirement passed.')
