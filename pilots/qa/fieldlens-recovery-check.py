"""Exercise three roles on the real web recovery UI, Express routes and isolated migrations."""
from pathlib import Path
import os, runpy, subprocess
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

qa=runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
case='/incidents/'+qa['CASE']
qa['STATE'].update(assigned=True,status='Under Investigation')
errors=[]

def exercise(browser,host):
    qa['handle'].__globals__['HOST']=host
    def open_page(role,width,url):
        context=browser.new_context(viewport={'width':width,'height':880},service_workers='block',
                                    reduced_motion='reduce',extra_http_headers={'X-QA-Role':role})
        def route(request):
            path=urlsplit(request.request.url).path
            if path in ['/api/incidents','/api'+case]:
                data=qa['case_record'](role)
                data['incident']['crop']='Rice'
                data['fieldlens']={'enabled':True,'views':[],'recovery':True,'investigations':role=='technician'}
                if path=='/api/incidents':
                    data={'incidents':[data['incident']],'fieldlensRecovery':True,'page':1,'pages':1,'total':1}
                return request.fulfill(json=data)
            return qa['handle'](request,qa['ACTORS'][role])
        context.route('**/*',route)
        page=context.new_page()
        page.set_default_timeout(9500)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(host+url)
        return page
    def android(step):
        subprocess.run(['node','pilots/qa/fieldlens-mobile-check.cjs','--recovery-local',
                        str(urlsplit(host).port),qa['CASE'],step],cwd=qa['APP'],check=True,timeout=30)
        if step!='finished':
            fp.locator('[data-recovery=reload]').click()
    def save(page):
        page.locator('#case-recovery [type=submit]').click()
        page.locator('dialog [value=confirm]').click()
    def fits(p):
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    technician=open_page('technician',390,case)
    root=technician.locator('#case-recovery')
    root.locator('.recovery-context > summary').click()
    expect(root).to_contain_text('4 / 25 (16.0%)')
    expect(root).not_to_contain_text('PRIVATE CHECK')
    root.locator('[data-recovery=share]').click()
    expect(root.locator('[name=task]')).to_have_value('count')
    root.locator('[name=due]').select_option(index=2)
    root.locator('textarea').fill('Count the same plants. <b>Sample</b>')
    panel=technician.locator('#case-investigation')
    panel.locator('.lens-check > summary').click()
    for field,value in [('sign','holes'),('extent','patch'),('evidence','different'),('followup','monitor')]:
        panel.locator('[name='+field+']').select_option(value)
    panel.locator('[name=inspected]').fill('25')
    panel.locator('[name=affected]').fill('6')
    panel.locator('[name=notes]').fill('PRIVATE CHECK from today')
    panel.locator('[data-check=record]').click()
    technician.locator('dialog [value=confirm]').click()
    expect(root).to_contain_text('6 / 25 (24.0%)')
    expect(root).to_contain_text('Take a new photo from the same angle')
    expect(root).not_to_contain_text('PRIVATE CHECK')
    expect(root.locator('[name=task]')).to_have_value('count')
    expect(root.locator('textarea')).to_have_value('Count the same plants. <b>Sample</b>')
    fits(technician)
    save(technician)
    expect(root).to_contain_text('Waiting for farmer update')
    farmer=open_page('farmer',360,'/farmer/reports')
    queue=farmer.locator('#recovery-queue')
    queue.locator('summary').click()
    queue.locator('[data-filter=waiting]').click()
    queue.locator('a').click()
    fp=farmer.locator('#case-recovery')
    expect(fp).to_contain_text('Count the same plants. <b>Sample</b>')
    expect(fp).not_to_contain_text('PRIVATE CHECK')
    expect(fp.locator('.recovery-context')).to_have_count(0)
    expect(fp.locator('[data-recovery=share]')).to_have_count(0)
    if os.getenv('CROPWATCH_RECOVERY_ANDROID')=='1':
        android('worse')
    else:
        fp.locator('[data-recovery=update]').click()
        fp.locator('[name=change]').select_option('worse')
        fp.locator('[name=inspected]').fill('25')
        fp.locator('[name=affected]').fill('26')
        fp.locator('textarea').fill('More leaves have spots.')
        fp.locator('[type=submit]').click()
        expect(fp.locator('[role=alert]')).to_be_visible()
        fp.locator('[name=affected]').fill('8')
        expect(fp.locator('[role=alert]')).to_be_hidden()
        fits(farmer)
        if os.getenv('CROPWATCH_RECOVERY_CAPTURE'):
            fp.screenshot(path=os.environ['CROPWATCH_RECOVERY_CAPTURE'])
        save(farmer)
    expect(fp).to_contain_text('8 / 25 (32.0%)')
    root.locator('[data-recovery=withdraw]').click()
    root.locator('textarea').fill('This is a stale change.')
    save(technician)
    expect(root).to_contain_text('The plan or assignment changed')
    root.locator('[data-recovery=reload]').click()
    expect(root).to_contain_text('Looks worse')
    root.locator('.recovery-summary > summary').click()
    expect(root.locator('.recovery-summary')).to_contain_text('should review this update promptly')
    expect(root.locator('.recovery-summary')).not_to_contain_text('PRIVATE CHECK')
    admin=open_page('administrator',1280,'/administrator/reports')
    aq=admin.locator('#recovery-queue')
    aq.locator('summary').click()
    aq.locator('[data-filter=urgent]').click()
    aq.locator('a').click()
    expect(admin.locator('#case-recovery')).to_contain_text('More leaves have spots.')
    expect(admin.locator('#case-recovery [data-plan-buttons] button')).to_have_count(0)
    root.locator('[data-recovery=share]').click()
    root.locator('[name=task]').select_option('count')
    root.locator('[name=due]').select_option(index=3)
    root.locator('textarea').fill('Count those same plants again tomorrow.')
    save(technician)
    expect(root).to_contain_text('Waiting for farmer update')
    fp.locator('[data-recovery=reload]').click()
    if os.getenv('CROPWATCH_RECOVERY_ANDROID')=='1':
        android('better')
    else:
        fp.locator('[data-recovery=update]').click()
        fp.locator('[name=change]').select_option('better')
        fp.locator('[name=inspected]').fill('25')
        fp.locator('[name=affected]').fill('3')
        fp.locator('textarea').fill('Fewer plants have new spots.')
        save(farmer)
    expect(fp).to_contain_text('3 / 25 (12.0%)')
    expect(fp).to_contain_text('Previous farmer sample')
    root.locator('[data-recovery=reload]').click()
    expect(root).to_contain_text('Looks better')
    expect(root).to_contain_text('Previous farmer sample')
    expect(root).to_contain_text('8 / 25 (32.0%)')
    root.locator('[data-recovery=finish]').click()
    root.locator('textarea').fill('Reviewed with the farmer during the visit.')
    # Reproduce tapping Submit just above the bottom edge while the message has focus.
    submit=root.locator('[type=submit]')
    submit.evaluate("el=>el.scrollIntoView({block:'end',behavior:'instant'})")
    submit.focus()
    expect(technician.locator('.mobile-work-actions')).to_be_hidden()
    save(technician)
    expect(technician.locator('.mobile-work-actions')).to_be_visible()
    expect(root).to_contain_text('Plan completed')
    if os.getenv('CROPWATCH_RECOVERY_ANDROID')=='1':
        android('finished')
    fp.locator('[data-recovery=reload]').click()
    expect(fp).to_contain_text('Reviewed with the farmer during the visit.')
    summary=fp.locator('.recovery-summary')
    summary.locator('summary').click()
    expect(summary).to_contain_text('The technician completed this plan')
    expect(summary.locator('.recovery-delta')).to_contain_text('-5 / 25')
    expect(summary.locator('meter')).to_have_count(2)
    assert summary.locator('meter').evaluate_all('bars=>bars.map(bar=>bar.value)')==[32,12]
    expect(summary).not_to_contain_text('More leaves have spots.')
    fits(farmer)
    if os.getenv('CROPWATCH_SUMMARY_CAPTURE'):
        summary.evaluate("el=>el.scrollIntoView({block:'start',behavior:'instant'})")
        summary.screenshot(path=os.environ['CROPWATCH_SUMMARY_CAPTURE'])
    fp.locator('details').filter(has_text='Earlier shared entries').locator('summary').click()
    expect(fp).to_contain_text('More leaves have spots.')
    fits(farmer)
    switch=runpy.run_path(str(Path(__file__).with_name('interface-language-check.py')))['switch']
    for language,title in [('fil','Plano sa pagbangon ng pananim'),('ceb','Plano sa pagbangon sa tanom')]:
        switch(farmer,language)
        expect(fp.locator('h2')).to_contain_text(title)
        expect(fp.locator('.recovery-summary summary')).to_contain_text('Buod ng pagbangon' if language=='fil' else 'Katingbanan sa pagbangon')
        expect(fp).to_contain_text('Fewer plants have new spots.')
        fits(farmer)
    assert not errors,errors
    print('Recovery queue, baseline, counts, farmer update, technician review, conflict, history and admin access passed.')

if __name__=='__main__':
    with subprocess.Popen(['node','pilots/qa/recovery-fixture.js'],cwd=qa['APP'],stdout=subprocess.PIPE,text=True) as server:
        try:
            host='http://127.0.0.1:'+str(int(server.stdout.readline()))
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser,host)
                browser.close()
        finally: server.terminate()
