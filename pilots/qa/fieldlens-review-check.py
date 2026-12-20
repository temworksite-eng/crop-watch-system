"""Run the Phase 2–9 handoffs in a browser with a disposable shared report and synthetic API responses."""
import os
from pathlib import Path
import runpy
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen
from playwright.sync_api import expect, sync_playwright

QA = runpy.run_path(str(Path(__file__).with_name('role-web-check.py')))
APP, CASE, PHOTO, STAMP = (QA[key] for key in ('APP','CASE','PHOTO','STAMP'))
# Keep this longer workflow independent of the role and study test servers.
HOST = 'http://127.0.0.1:3122'
QA['handle'].__globals__['HOST'] = HOST
ACTORS, STATE = QA['ACTORS'], QA['STATE']
MEDIA = '00000000-0000-4000-8000-000000000035'
ACTION = '00000000-0000-4000-8000-000000000036'
BASE = '/api/incidents/' + CASE
STATE.update(assigned=True, status='Under Investigation', request=None, reply=None, review=None)
tech = ACTORS['technician']
errors = []
WORK = '00000000-0000-4000-8000-000000000037'
GROUP = dict(key='a'*32, area='Butuan', areaCode='1630400000', crop='Rice', sign='spots', previous=5, current=10,
             earlier='2026-10', recent='2026-11', flagged=True, choice=None, revision=0, cases=[])
STATE.update(work=None, response=None, retry=True, comparisons=True)
BOARD = '/api/field-tools/advisories'
BRIEF = dict(id='00000000-0000-4000-8000-000000000046',area=GROUP['areaCode'],crop='Rice',sign='spots',
             earlier=GROUP['earlier'],recent=GROUP['recent'],requestedAt=STAMP,state='requested',advisoryId=None)
STATE.update(local=False,localDraft=None,reviewer=False)
CHECK = dict(revision=0,observation=None,report=None,closed=False,updatedAt=None,
             reports=[dict(id=CASE,reference_number=QA['REFERENCE'],observed_on='2026-12-16')])
OBSERVATIONS = []
PERMISSION = dict(allowed=False,revision=0)
VISIT = dict(active=True,revision=0,state=None,day=None,preferred=None,today='2026-12-16')


def handle(route, role):
    req = route.request
    path = urlsplit(req.url).path
    if req.resource_type=='document' and path in ('/advisories','/administrator/reports'):
        return route.fulfill(response=route.fetch(url=HOST+'/cropwatch-offline-report'))
    if path=='/api/fieldlens/knowledge':
        assert not urlsplit(req.url).query and req.method=='GET'
        return route.fulfill(json={'items':[dict(id='00000000-0000-4000-8000-000000000055',
            title='Yellow rice leaves',crop='Rice',topic='Crop Health',language='en',
            publisher='Local office',scope='Caraga',published='2026-01-01',
            summary='Record the position of yellow leaves in each row.')]})
    if path=='/api/fieldlens/investigations':
        from urllib.parse import parse_qs
        assert role in ('administrator','technician')
        selected=parse_qs(urlsplit(req.url).query)['filter'][0]
        done=bool(OBSERVATIONS and OBSERVATIONS[0].get('finished'))
        state='finished' if done else 'today'
        counts={k:int(k==state or (k=='open' and not done)) for k in ('open','today','overdue','upcoming','finished')}
        items=[dict(id=CASE,ref=QA['REFERENCE'],crop='Rice',day=VISIT['day'] if OBSERVATIONS else None,
                    due=VISIT['day'],followup='monitor' if OBSERVATIONS else 'visit',state=state)] if counts[selected] else []
        return route.fulfill(json=dict(page=1,items=items,counts=counts,total=len(items)))
    if path in (BASE+'/investigations',BASE+'/investigations/outcome'):
        assert role in ('technician','administrator')
        if req.method=='PUT':
            assert role=='technician' and path.endswith('/outcome')
            assert req.post_data_json==dict(day=VISIT['today'],assignment=STAMP,outcome='No further changes.')
            OBSERVATIONS[0].update(outcome=req.post_data_json['outcome'],finished='2026-12-16T08:30:00Z')
        if req.method=='POST':
            assert role=='technician' and not OBSERVATIONS
            data=req.post_data_json
            assert data==dict(assignment=STAMP,day=VISIT['today'],sign='yellow',extent='patch',
                             evidence='different',followup='monitor',notes='Edges <b>only</b>',due=VISIT['today'],
                             inspected=16,affected=4)
            if not STATE.get('retryLog'):
                STATE['retryLog']=True
                return route.fulfill(status=503,json={'error':'Retry'})
            OBSERVATIONS.append(dict(**data,visit=True,current=True))
        return route.fulfill(json=dict(assignment=STAMP if role=='technician' else None,
            today=VISIT['today'],earliest=VISIT['today'],items=OBSERVATIONS,appointment=(
                dict(state=VISIT['state'],day=VISIT['day']) if VISIT['state'] in ('confirmed','completed') else None)))
    if path == BASE+'/comparison':
        if role=='farmer':
            if req.method=='PUT':
                assert req.post_data_json==dict(allowed=not PERMISSION['allowed'],revision=PERMISSION['revision'])
                PERMISSION.update(allowed=not PERMISSION['allowed'],revision=PERMISSION['revision']+1)
            return route.fulfill(json=PERMISSION)
        assert role=='technician' and req.method=='POST'
        if not PERMISSION['allowed']:
            return route.fulfill(json=dict(state='permission',matches=[]))
        assert req.post_data_json==dict(views=['photos/'+PHOTO,'media/'+MEDIA])
        if not STATE.get('searchRetry'):
            STATE['searchRetry']=True
            return route.fulfill(status=503,json={'error':'Retry'})
        return route.fulfill(json=dict(state='results',matches=[dict(key='9'*64,sign='spots',index=1,
            similarity=0.91,reason='question',pair=True,reply=True,useful=STATE.get('rating')),
            dict(key='8'*64,sign='holes',index=0,similarity=0.80,reason=None,pair=False,reply=False,useful=None)]))
    if path == BASE+'/comparison/feedback':
        assert role=='technician' and req.method=='PUT'
        assert req.post_data_json['key']=='9'*64
        STATE['rating']=req.post_data_json['useful']
        return route.fulfill(json={'useful':STATE['rating']})
    if path == BASE+'/visit':
        if req.method=='PUT':
            data=req.post_data_json
            assert data['revision']==VISIT['revision']
            if not STATE.get('retryVisit'):
                STATE['retryVisit']=True
                return route.fulfill(status=503,json={'error':'Try the visit again'})
            action=data['action']
            assert role==('farmer' if action in ('reschedule','confirm') else 'technician')
            if action=='propose':
                VISIT.update(day=data['day'],preferred=None,state='proposed')
            elif action=='reschedule':
                VISIT.update(preferred=data['day'],state='requested')
            elif action=='confirm':
                VISIT.update(state='confirmed')
            elif action=='complete':
                VISIT.update(state='completed')
            else:
                raise AssertionError(action)
            VISIT.update(revision=VISIT['revision']+1)
        return route.fulfill(json={'visit':VISIT})
    if path=='/api/incidents':
        return route.fulfill(json=dict(incidents=[QA['case_record'](role)['incident']],fieldlensVisits=True,fieldlensInvestigations=role!='farmer',page=1,pages=1,total=1))
    if path=='/api/fieldlens/visits':
        from urllib.parse import parse_qs
        selected=parse_qs(urlsplit(req.url).query)['filter'][0]
        counts={s:int(s in ('all',VISIT['state'])) for s in ('all','proposed','confirmed','requested','overdue','cancelled','inactive','completed')}
        items=[dict(id=CASE,ref=QA['REFERENCE'],crop='Rice',day=VISIT['day'],state=VISIT['state'],overdue=False)] if counts[selected] else []
        return route.fulfill(json=dict(items=items,page=1,total=len(items),counts=counts))
    if path=='/api/context':
        return route.fulfill(json=dict(profile=ACTORS[role],language='en',contactRequired=False,fieldlensAdvisories=True))
    if path.startswith('/api/fieldlens/context/'):
        code = path.split('/')[-1]
        assert req.method == 'GET'
        return route.fulfill(json=dict(code=code,area={'1630400000':'Butuan','1600301000':'Bayugan'}[code],
                                       weather=None,vegetation=None))
    if path == '/api/analytics/fieldlens/'+GROUP['key']+'/advisory':
        assert role=='administrator' and req.method=='POST' and req.post_data_json==dict(confirmed=True,revision=1)
        STATE.update(local=True)
        return route.fulfill(status=204)
    if path == BOARD and req.method == 'POST':
        data=req.post_data_json
        assert role=='technician' and data['brief']==BRIEF['id'] and data['area']==BRIEF['area']
        assert data['priority']=='normal' and 'mantsa' in data['message'] and 'Along the edge' not in data['message']
        BRIEF.update(advisoryId=data['id'],state='draft')
        STATE.update(localDraft=dict(id=data['id'],area_code=data['area'],title=data['title'],message=data['message'],
            state='draft',priority='normal',crop='Rice',category=data['category'],editable=True,revision=1))
        return route.fulfill(status=201,json={'id':data['id']})
    if path == BOARD:
        result=dict(items=[],permissions=[],categories=['Crop health'])
        if role!='farmer':
            result.update(permissions=[dict(scope=BRIEF['area'],profile_id=tech['id'])],fieldlens=[BRIEF] if STATE['local'] else [])
            if CHECK['report']:
                row=dict(id=BRIEF['advisoryId'],title=STATE['localDraft']['title'],area=BRIEF['area'],crop='Rice',
                         publishedAt=STAMP,closed=False,cases=[dict(id=CASE,reference=QA['REFERENCE'],status=STATE['status'],reviewed=True)])
                if role=='administrator':
                    row.update(responses=None,breakdown=None)
                result.update(followups=[row])
            if role=='administrator':
                result.update(staff=[dict(value=tech['id'],label='Test tech')])
        return route.fulfill(json=result)
    if STATE['localDraft'] and path.startswith(BOARD+'/'+BRIEF['advisoryId']):
        draft=STATE['localDraft']
        if path.endswith('/follow-up'):
            assert role=='farmer' and req.method=='PUT'
            assert req.post_data_json==dict(observation='seen',report=CASE,revision=0)
            if not STATE.get('retriedCheck'):
                STATE['retriedCheck']=True
                return route.fulfill(status=503,json={'error':'Retry field check'})
            CHECK.update(observation='seen',report=CASE,revision=1,updatedAt=STAMP)
            return route.fulfill(json=dict(followup=CHECK))
        if req.method=='POST':
            assert role=='technician' and req.post_data_json==dict(confirmed=True,revision=draft['revision'])
            if path.endswith('/review'):
                assert not STATE['reviewer'] and draft['state']=='draft'
                draft.update(state='review',revision=2)
            else:
                assert STATE['reviewer'] and path.endswith('/approve') and draft['state']=='review'
                draft.update(state='published',revision=3,editable=False)
            BRIEF.update(state=draft['state'])
            return route.fulfill(json={'id':draft['id']})
        if role=='farmer':
            assert draft['state']=='published'
            return route.fulfill(json=dict(item=draft,followup=CHECK))
        return route.fulfill(json={'item':dict(draft,editable=role=='technician' and not STATE['reviewer'] and draft['state']=='draft',
            reviewable=role=='technician' and STATE['reviewer'] and draft['state']=='review')})
    if path == BASE:
        case = QA['case_record'](role)
        case['assignment'] = dict(technician_id=tech['id'], technician_name=tech['full_name'],
                                  assigned_by=ACTORS['administrator']['id'], administrator_name='Office', assigned_at=STAMP)
        case['incident']['description'] = 'Brown marks on rice.\nWhere on the leaf do you see the marks? Along the edge.'
        case['incident']['crop'] = 'Rice'
        case['incident']['location']['municipalityCode'] = '1630400000'
        case['fieldlens'] = {'enabled': True,'visits':True,'comparison':role!='administrator'}
        views = [dict(ref='photos/'+PHOTO, reply=False, created_at=STAMP)]
        if STATE['status'] == 'Needs More Information':
            case['history'][-1]['remarks'] = STATE['request']
        if STATE['reply']:
            case['actions'] = [dict(id=ACTION, action_type='clarify', message=STATE['reply'], created_at=STAMP,
                                    actor_name='Test farmer', visibility='farmer', status_after='Under Investigation')]
            case['attachments'] = [dict(id=MEDIA, action_id=ACTION, original_name='new.webp', content_type='image/webp',
                                        size_bytes=8000, created_at=STAMP)]
            views.append(dict(ref='media/'+MEDIA, reply=True, created_at=STAMP, actionId=ACTION))
        if role != 'farmer':
            case['fieldlens'].update(investigations=True,knowledge=True,views=views, review=STATE['review'])
            if CHECK['report']:
                case['fieldlens'].update(advisories=[dict(title=STATE['localDraft']['title'],observation='seen',publishedAt=STAMP)])
            if STATE['work']:
                case['actions'].append(dict(id=WORK, action_type='work_request', message=STATE['work'],
                    created_at=STAMP, actor_name='Office', visibility='staff', target_id=tech['id']))
            if STATE['response']:
                case['actions'].append(dict(id='00000000-0000-4000-8000-000000000038', action_type='work_complete',
                    message=STATE['response'], created_at=STAMP, actor_name='Test tech', visibility='staff', related_action_id=WORK))
        return route.fulfill(json=case)
    if path == '/api/media/stage' and req.method == 'POST':
        assert role == 'farmer'
        return route.fulfill(status=201,json={'media':{'id':MEDIA}})
    if path == BASE+'/media/'+MEDIA:
        return route.fulfill(path=str(APP/'public/assets/davao-rice-small.webp'), content_type='image/webp')
    if path == BASE+'/actions':
        body = req.post_data_json
        if body['action'] == 'work_request':
            assert role == 'administrator' and GROUP['choice'] == 'visit'
            STATE.update(work=body['message'])
        elif body['action'] == 'work_complete':
            assert role == 'technician' and body['related_action_id'] == WORK
            STATE.update(response=body['message'])
        elif role == 'technician':
            assert body['action'] == 'request_info' and body['message'].endswith('both sides.')
            STATE.update(status='Needs More Information', request=body['message'])
        else:
            assert role == 'farmer' and body['action'] == 'clarify' and body['media_ids'] == [MEDIA]
            STATE.update(status='Under Investigation', reply=body['message'])
        return route.fulfill(json={'status':STATE['status']})
    if path == BASE+'/fieldlens':
        assert role == 'technician' and req.method == 'POST' and not STATE['review']
        body = req.post_data_json
        assert body == {'sign':'spots','views':['photos/'+PHOTO, 'media/'+MEDIA]}
        STATE.update(review={**body, 'created_at':STAMP,'reviewer':tech['full_name'],'reviewer_id':tech['id']})
        return route.fulfill(json={'review':STATE['review']})
    if path == '/api/analytics/fieldlens/'+GROUP['key']:
        assert role == 'administrator' and req.method == 'PUT'
        assert req.post_data_json == dict(choice='visit',revision=0)
        if STATE['retry']:
            STATE.update(retry=False)
            return route.fulfill(status=503,json={'error':'Temporary network failure'})
        GROUP.update(choice='visit',revision=1,decided_at='2026-12-02T01:15:00Z',
                     cases=[dict(id=CASE,reference_number=QA['REFERENCE'],status=STATE['status'])])
        return route.fulfill(json={'pattern':GROUP})
    if path == '/api/analytics' and role == 'administrator':
        return route.fulfill(json=dict(counts={}, timing={}, groups=[], geography=[], reassignments=0,fieldlensAdvisories=True,
            fieldlens=[dict(month='2026-11',area='Butuan',crop='Rice',sign='spots',total=10)],
            fieldlensPatterns=[GROUP,dict(GROUP,key='b'*32,crop='Corn <test>',area='Bayugan',areaCode='1600301000',current=6,flagged=False,
                                          choice=None,revision=0,cases=[])] if STATE['comparisons'] else []))
    return QA['handle'](route, ACTORS[role])


def exercise(browser):
    def open_case(role, width):
        context = browser.new_context(viewport={'width':width,'height':850}, reduced_motion='reduce',
                                      service_workers='block')
        context.route('**/*', lambda route: handle(route,role))
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(7500)
        page.goto(HOST+'/incidents/'+CASE)
        expect(page.locator('#farmer-replies')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
        return page

    def visit(page,action):
        page.locator('[data-visit-action="'+action+'"]').click()
    page = open_case('technician', 390)
    page.locator('[data-compare=search]').click()
    expect(page.locator('[data-comparison]')).to_contain_text('Comparison is off')
    proposal=page.locator('#case-visit select')
    proposal.select_option('2026-12-17')
    visit(page,'propose')
    expect(page.locator('#case-visit')).to_contain_text('Try the visit again')
    expect(proposal).to_have_value('2026-12-17')
    visit(page,'propose')
    expect(page.locator('#case-visit')).to_contain_text('Awaiting farmer confirmation')
    page.context.close()
    page=open_case('farmer',390)
    expect(page.locator('#case-investigation')).to_have_count(0)
    if os.getenv('CROPWATCH_VISIT_CAPTURE'):
        page.locator('#case-visit').evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
        page.locator('#case-visit').screenshot(path=os.environ['CROPWATCH_VISIT_CAPTURE'])
    page.locator('#case-visit select').select_option('2026-12-16')
    expect(page.locator('[data-visit-action="confirm"]')).to_be_disabled()
    visit(page,'reschedule')
    expect(page.locator('#case-visit')).to_contain_text('New date requested')
    page.context.close()
    page=open_case('technician',390)
    expect(page.locator('#case-visit select')).to_have_value('2026-12-16')
    visit(page,'propose')
    expect(page.locator('#case-visit')).to_contain_text('Awaiting farmer confirmation')
    page.context.close()
    page=open_case('farmer',390)
    visit(page,'confirm')
    expect(page.locator('#case-visit')).to_contain_text('Visit confirmed')
    page.context.close()
    page=open_case('administrator',1100)
    expect(page.locator('#case-visit')).to_contain_text('Visit confirmed')
    expect(page.locator('[data-visit-action]')).to_have_count(0)
    page.goto(HOST+'/administrator/reports')
    queue=page.locator('#investigation-queue')
    queue.locator('summary').click()
    expect(queue).to_contain_text('Record the visit findings')
    queue.locator('select').select_option('overdue')
    expect(queue).to_contain_text('No investigation tasks in this view.')
    queue.locator('select').select_option('today')
    expect(queue.locator('a')).to_contain_text(QA['REFERENCE'])
    queue.locator('summary').click()
    schedule=page.locator('#visit-schedule')
    schedule.locator('summary').click()
    expect(schedule.locator('.visit-row')).to_contain_text(QA['REFERENCE'])
    schedule.locator('[data-filter="completed"]').click()
    expect(schedule).to_contain_text('No visits match this view.')
    schedule.locator('select').select_option('confirmed')
    expect(schedule.locator('.visit-row')).to_have_count(1)
    if os.getenv('CROPWATCH_SCHEDULE_CAPTURE'):
        schedule.screenshot(path=os.environ['CROPWATCH_SCHEDULE_CAPTURE'])
    page.set_viewport_size({'width':320,'height':860})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    schedule.locator('.visit-row').click()
    expect(page.locator('#case-visit')).to_contain_text('Visit confirmed')
    page.context.close()
    page = open_case('technician', 390)
    appointment=page.locator('#case-investigation [data-appointment]')
    expect(appointment).to_contain_text('Visit confirmed')
    # Simulate a visit update made from a second device.
    VISIT['state']='requested'
    page.locator('[data-refresh-visit]').click()
    expect(appointment).to_be_empty()
    VISIT['state']='confirmed'
    page.locator('[data-refresh-visit]').click()
    expect(appointment).to_contain_text('Visit confirmed')
    page.locator('[data-ask-view]').click()
    field = page.locator('#request_info-message')
    assert 'different angle' in field.input_value()
    field.fill(field.input_value()+' Show both sides.')
    page.locator('[data-ask-view]').click()
    assert field.input_value().endswith('both sides.')
    page.locator('form[data-action=request_info] [type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('clarification request')
    page.context.close()

    page = open_case('farmer', 390)
    expect(page.locator('#case-fieldlens')).to_have_count(0)
    expect(page.locator('blockquote')).to_contain_text('both sides.')
    consent=page.locator('#case-comparison-permission')
    expect(consent).to_contain_text('Comparison off')
    for expected in ['Comparison allowed','Comparison off','Comparison allowed']:
        consent.locator('[data-compare=permission]').click()
        expect(consent).to_contain_text(expected)
    expect(page.locator('[data-comparison]')).to_have_count(0)
    reply = page.locator('form[data-action=clarify]')
    reply.locator('textarea').fill('Another view of the leaf <test>.')
    reply.locator('summary').click()
    expect(reply.get_by_role('button',name='Take a photo',exact=True)).to_be_visible()
    reply.locator('input[type=file]').set_input_files(str(APP/'public/assets/davao-rice-small.webp'))
    expect(reply.locator('[data-photo-hint]')).to_have_count(1)
    reply.locator('[type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('response was sent')
    page.context.close()

    page = open_case('technician', 320)
    panel = page.locator('#case-fieldlens')
    expect(panel.locator('.lens-answer')).to_contain_text('Along the edge.')
    panel.locator('[data-article] summary').click()
    expect(panel.locator('[data-article] h3')).to_have_text('Document rice leaf symptoms')
    panel.locator('[data-article] summary').click()
    area = panel.locator('[data-area-panel]')
    area.locator('summary').click()
    expect(area).to_contain_text('Butuan')
    expect(area).to_contain_text('Satellite data unavailable.')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    expect(panel.locator('img')).to_have_count(2)
    expect(panel.locator('figcaption').last).to_contain_text('Another view')
    expect(panel.locator('test')).to_have_count(0)
    compare=panel.locator('[data-comparison]')
    compare.locator('[data-compare=search]').click()
    expect(compare).to_contain_text('temporarily unavailable')
    compare.locator('[data-compare=search]').click()
    expect(compare).to_contain_text('0.91 / 1')
    expect(compare).to_contain_text('Reply photo 2')
    compare.locator('[data-match]').select_option('1')
    expect(compare).to_contain_text('0.80 / 1')
    brief=page.locator('#case-investigation [data-brief]')
    expect(brief).to_contain_text('Are the holes in the middle')
    expect(page.locator('#case-investigation [name=sign]')).to_have_value('')
    expect(compare.locator('.lens-match')).to_have_count(1)
    compare.locator('[data-match]').select_option('0')
    expect(compare).to_contain_text('Where on the leaf do you see the marks?')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    if os.getenv('CROPWATCH_COMPARISON_CAPTURE'):
        compare.screenshot(path=os.environ['CROPWATCH_COMPARISON_CAPTURE'])
    compare.locator('[data-useful=true]').click()
    expect(compare).to_contain_text('Rating saved')
    compare.locator('[data-compare=search]').click()
    expect(compare.locator('[data-useful=true]')).to_have_attribute('aria-pressed','true')
    compare.locator('[data-useful=false]').click()
    expect(compare).to_contain_text('Rating saved · Not useful')
    page.locator('[data-view="1"]').select_option('')
    expect(compare.locator('.lens-match')).to_have_count(0)
    expect(brief).not_to_contain_text('Question from the selected comparison')
    expect(panel.locator('img')).to_have_count(1)
    page.locator('[data-view="1"]').select_option('media/'+MEDIA)
    panel.locator('[name=sign]').select_option('spots')
    if os.getenv('CROPWATCH_REVIEW_CAPTURE'):
        page.set_viewport_size({'width':430,'height':1500})
        panel.evaluate("el => el.scrollIntoView({block:'center'})")
        panel.screenshot(path=os.environ['CROPWATCH_REVIEW_CAPTURE'])
    panel.locator('[type=submit]').click()
    page.get_by_role('dialog').get_by_role('button',name='Cancel').click()
    assert STATE['review'] is None
    panel.locator('[type=submit]').click()
    page.get_by_role('dialog').get_by_role('button',name='Record photo review').click()
    expect(panel).to_contain_text('Review recorded')
    page.reload()
    expect(panel).to_contain_text('Leaf marks')
    expect(panel.locator('form')).to_have_count(0)
    assert STATE['status']=='Under Investigation'
    page.context.close()

    page = open_case('administrator', 1280)
    expect(page.locator('[data-comparison], #case-comparison-permission')).to_have_count(0)
    expect(page.locator('#case-fieldlens')).to_contain_text('Review recorded')
    expect(page.locator('#case-fieldlens form')).to_have_count(0)
    page.goto(HOST+'/analytics')
    expect(page.locator('#analytics-out')).to_contain_text('Butuan · Rice · Leaf marks')
    patterns = page.locator('[data-patterns]')
    expect(patterns).to_contain_text('Review rise')
    expect(patterns.locator('meter')).to_have_count(2)
    selector = patterns.locator('[data-group]')
    area = page.locator('[data-area-panel]')
    area.locator('summary').click()
    expect(area.locator('[data-conditions]')).to_contain_text('Butuan')
    selector.select_option('1')
    area.locator('summary').click()
    expect(area.locator('[data-conditions]')).to_contain_text('Bayugan')
    expect(area.locator('[data-conditions]')).not_to_contain_text('Butuan')
    expect(patterns.locator('[data-counts]')).to_contain_text('Below doubling threshold')
    expect(patterns.locator('test')).to_have_count(0)
    selector.select_option('0')
    save = patterns.locator('[type=submit]')
    expect(save).to_be_disabled()
    patterns.locator('[name=choice]').select_option('visit')
    page.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('fil')")
    expect(patterns.locator('[data-group-title]')).to_contain_text('Mga marka sa dahon')
    expect(patterns.locator('[name=choice]')).to_have_value('visit')
    page.evaluate("async () => (await import('/assets/i18n.js')).setLanguage('en')")
    save.click()
    expect(patterns).to_contain_text('Temporary network failure')
    save.click()
    expect(patterns).to_contain_text('Follow-up saved.')
    expect(save).to_be_disabled()
    assert not STATE['work']
    page.reload()
    expect(patterns).to_contain_text('Saved follow-up')
    patterns.locator('[data-request]').click()
    page.get_by_role('dialog').get_by_role('button',name='Cancel').click()
    assert not STATE['local']
    patterns.locator('[data-request]').click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm').click()
    expect(patterns).to_contain_text('Request recorded.')
    assert STATE['local'] and not STATE['localDraft']
    if os.getenv('CROPWATCH_PATTERN_CAPTURE'):
        patterns.screenshot(path=os.environ['CROPWATCH_PATTERN_CAPTURE'])
    for width in [768, 390, 320]:
        page.set_viewport_size({'width':width,'height':850})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), width
    page.set_viewport_size({'width':390,'height':850})
    patterns.get_by_role('link',name=QA['REFERENCE']).click()
    page.get_by_text('Request field work',exact=True).click()
    page.locator('#work_request-message').fill('Check conditions on the next visit.')
    page.locator('[data-action=work_request] [type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('work request was sent')
    STATE.update(comparisons=False)
    page.goto(HOST+'/analytics')
    expect(patterns).to_contain_text('No comparable groups yet.')
    area.locator('summary').click()
    area.locator('select').select_option('1630400000')
    expect(area.locator('[data-conditions]')).to_contain_text('Butuan')
    expect(patterns.locator('form')).to_have_count(0)
    page.context.close()

    page = open_case('technician', 390)
    page.get_by_text('Respond to a work request',exact=True).click()
    page.locator('[data-action=work_complete] textarea').fill('Recorded the follow-up observations.')
    page.locator('[data-action=work_complete] [type=submit]').click()
    expect(page.locator('#case-feedback')).to_contain_text('work response was saved')
    expect(page.locator('[data-action=work_complete]')).to_have_count(0)
    page.goto(HOST+'/analytics')
    expect(page.locator('#analytics-out')).to_contain_text('Submission summary')
    expect(page.locator('[data-patterns]')).to_have_count(0)
    page.goto(HOST+'/advisories')
    brief=page.locator('.lens-brief')
    expect(brief.locator('[data-preview]')).to_contain_text('Where on the leaf')
    brief.locator('[data-local-conditions] summary').click()
    expect(brief).to_contain_text('Satellite data unavailable.')
    brief.locator('[data-local-conditions] summary').click()
    brief.locator('[data-language]').select_option('fil')
    expect(brief.locator('[data-preview]')).to_contain_text('batik')
    brief.locator('[data-language]').select_option('ceb')
    expect(brief.locator('[data-preview]')).to_contain_text('mantsa')
    for width in [1280,390,320]:
        page.set_viewport_size({'width':width,'height':950})
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), width
    if os.getenv('CROPWATCH_ADVISORY_CAPTURE'):
        page.set_viewport_size({'width':430,'height':1300})
        brief.evaluate("el => el.scrollIntoView({block:'center'})")
        brief.screenshot(path=os.environ['CROPWATCH_ADVISORY_CAPTURE'])
    brief.locator('[data-create-local]').click()
    expect(page.locator('[data-action=review]')).to_be_visible()
    expect(page.locator('[data-draft] [name=area]')).to_be_disabled()
    expect(page.locator('[data-draft] [name=crop]')).to_be_disabled()
    assert STATE['localDraft']['state']=='draft'
    page.locator('[data-action=review]').click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm').click()
    expect(page.locator('[data-action=review]')).to_have_count(0)
    expect(page.locator('[data-action=approve]')).to_have_count(0)
    assert STATE['localDraft']['state']=='review'
    page.context.close()
    STATE['reviewer']=True
    page = open_case('technician',390)
    page.goto(HOST+'/advisories?id='+BRIEF['advisoryId'])
    expect(page.locator('[data-action=return]')).to_be_visible()
    expect(page.locator('.lens-brief')).to_contain_text('Review months')
    page.locator('[data-action=approve]').click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm').click()
    expect(page.locator('[data-action=approve]')).to_have_count(0)
    assert STATE['localDraft']['state']=='published'
    page.context.close()
    page = open_case('farmer', 390)
    expect(page.locator('#case-fieldlens')).to_have_count(0)
    assert 'Review recorded' not in page.locator('main').inner_text()
    assert STATE['work'] and STATE['response'] and STATE['status']=='Under Investigation'
    for note in [STATE['work'], STATE['response']]:
        assert note not in page.locator('main').inner_text()
    page.goto(HOST+'/advisories?id='+BRIEF['advisoryId'])
    expect(page.locator('.long-text')).to_contain_text('mantsa')
    expect(page.locator('.lens-brief')).to_have_count(0)
    page.locator('.lens-context summary').click()
    expect(page.locator('.lens-context')).to_contain_text('Butuan')
    check=page.locator('.lens-check')
    expect(check.locator('[type=submit]')).to_be_disabled()
    check.locator('[value=clear]').check()
    expect(check.locator('[data-evidence]')).to_be_hidden()
    check.locator('[value=seen]').check()
    check.get_by_role('link',name='Open report form').click()
    expect(page.locator('[name=crop]')).to_have_value('Rice')
    expect(page.locator('[name=municipality_search]')).to_have_value('City of Butuan')
    page.get_by_role('link',name='Return to advisory').click()
    check.locator('[value=seen]').check()
    check.locator('[name=report]').select_option(CASE)
    check.locator('[type=submit]').click()
    expect(check).to_contain_text('Retry field check')
    expect(check.locator('[name=report]')).to_have_value(CASE)
    check.locator('[type=submit]').click()
    expect(check).to_contain_text('Field check saved.')
    page.reload()
    expect(check.locator('[value=seen]')).to_be_checked()
    expect(check.locator('[name=report]')).to_have_value(CASE)
    expect(check.locator('[type=submit]')).to_be_disabled()
    if os.getenv('CROPWATCH_CHECK_CAPTURE'):
        page.set_viewport_size({'width':430,'height':1500})
        check.evaluate("el => el.scrollIntoView({block:'center'})")
        check.screenshot(path=os.environ['CROPWATCH_CHECK_CAPTURE'])
    check.get_by_role('link',name='View linked report').click()
    expect(page.locator('#case-fieldlens')).to_have_count(0)
    page.context.close()
    for role in ['technician','administrator']:
        page=open_case(role,390)
        expect(page.locator('#case-fieldlens')).to_contain_text('Farmer’s advisory response')
        page.goto(HOST+'/advisories')
        outcomes=page.locator('.lens-outcomes')
        outcomes.locator(':scope > summary').click()
        expect(outcomes).to_contain_text('Reports with photo reviews')
        if role=='administrator':
            expect(outcomes).to_contain_text('Withheld')
        else:
            expect(outcomes).not_to_contain_text('Farmers who responded')
        for width in [1280,390,320]:
            page.set_viewport_size({'width':width,'height':960})
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'), (role,width)
        if os.getenv('CROPWATCH_OUTCOME_CAPTURE') and role=='administrator':
            page.set_viewport_size({'width':1100,'height':1500})
            outcomes.evaluate("el => el.scrollIntoView({block:'center'})")
            outcomes.screenshot(path=os.environ['CROPWATCH_OUTCOME_CAPTURE'])
        outcomes.locator('.lens-context summary').click()
        expect(outcomes).to_contain_text('Satellite data unavailable.')
        outcomes.locator('a[href^="/incidents/"]').click()
        expect(page.locator('#case-fieldlens')).to_contain_text('I saw the sign')
        if role=='technician':
            visit(page,'complete')
            page.locator('dialog [value="confirm"]').click()
            expect(page.locator('#case-visit')).to_contain_text('Visit completed')
            panel=page.locator('#case-investigation')
            expect(panel.locator('[data-appointment]')).to_contain_text('Visit completed')
            panel.locator('.lens-check > summary').click()
            expect(panel.locator('[data-check=record]')).to_be_disabled()
            for field,value in [('sign','yellow'),('extent','patch'),('evidence','different'),('followup','monitor')]:
                panel.locator('[name='+field+']').select_option(value)
            expect(panel).to_contain_text('Which leaves turned yellow first')
            expect(panel.locator('[data-office-note]')).to_contain_text('position of yellow leaves')
            expect(panel.locator('[data-investigation-guide] details')).to_have_attribute('data-article','rice-leaf-symptoms')
            panel.locator('[name=sign]').select_option('holes')
            expect(panel.locator('[data-office-note]')).to_be_empty()
            expect(panel.locator('[data-investigation-guide] details')).to_have_attribute('data-article','rice-field-scouting')
            panel.locator('[name=sign]').select_option('yellow')
            expect(panel).to_contain_text('Check the crop and camera angle')
            expect(panel).to_contain_text('The field sign differs')
            expect(panel.locator('[name=followup]')).to_have_value('monitor')
            panel.locator('[data-check=suggest]').click()
            expect(panel.locator('[name=followup]')).to_have_value('review')
            panel.locator('[name=followup]').select_option('monitor')
            expect(panel).to_contain_text('I saw the sign')
            expect(panel).to_contain_text('Along the edge')
            panel.locator('[data-field-area] summary').click()
            expect(panel).to_contain_text('Satellite data unavailable.')
            panel.locator('[data-field-area] summary').click()
            panel.locator('[name=inspected]').fill('16')
            panel.locator('[name=affected]').fill('17')
            expect(panel).to_contain_text('whole number affected')
            expect(panel.locator('[data-check=record]')).to_be_disabled()
            panel.locator('[name=affected]').fill('4')
            expect(panel).to_contain_text('4 / 16 (25%)')
            panel.locator('[data-summary]').click()
            draft=panel.locator('[name=notes]').input_value()
            assert '4 / 16 (25%)' in draft and 'Document rice leaf symptoms' in draft
            assert '\n' in draft and 'Along the edge' not in draft and 'position of yellow leaves' not in draft
            expect(panel.locator('[data-summary]')).to_be_hidden()
            panel.locator('[name=due]').select_option(VISIT['today'])
            panel.locator('textarea').fill('Edges <b>only</b>')
            page.context.set_offline(True)
            panel.locator('[data-check=draft]').click()
            expect(panel).to_contain_text('Draft saved on this device')
            page.context.set_offline(False)
            assert not OBSERVATIONS
            page.reload()
            expect(panel.locator('textarea')).to_have_value('Edges <b>only</b>')
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
            panel.locator('[data-check=record]').click()
            page.locator('dialog [value="confirm"]').click()
            expect(panel).to_contain_text('Your draft is saved on this device')
            assert not OBSERVATIONS
            expect(panel.locator('[name=affected]')).to_have_value('4')
            panel.locator('[data-check=record]').click()
            page.locator('dialog [value="confirm"]').click()
            expect(panel).to_contain_text('Field check recorded.')
            expect(panel).to_contain_text('Linked to a field visit')
            expect(panel.locator('article > p[data-user-content]')).to_have_text('Edges <b>only</b>')
            expect(panel.locator('[name=notes]')).to_have_count(0)
            expect(panel).to_contain_text('Due today')
            panel.locator('[data-task] summary').click()
            panel.locator('[data-task] textarea').fill('No further changes.')
            panel.locator('[data-check=finish]').click()
            page.locator('dialog [value="confirm"]').click()
            expect(panel).to_contain_text('Follow-up completed.')
            expect(panel).to_contain_text('No further changes.')
            expect(panel.locator('[data-task]')).to_have_count(0)
            assert VISIT['state']=='completed'
            if os.getenv('CROPWATCH_INVESTIGATION_CAPTURE'):
                panel.screenshot(path=os.environ['CROPWATCH_INVESTIGATION_CAPTURE'])
        page.context.close()
    page=open_case('administrator',390)
    expect(page.locator('#case-investigation')).to_contain_text('Edges <b>only</b>')
    expect(page.locator('#case-investigation textarea')).to_have_count(0)
    page.goto(HOST+'/administrator/reports')
    queue=page.locator('#investigation-queue')
    queue.locator('summary').click()
    expect(queue).to_contain_text('No investigation tasks in this view.')
    queue.locator('select').select_option('finished')
    queue.locator('a').click()
    expect(page.locator('#case-investigation')).to_contain_text('No further changes.')
    page.context.close()
    assert not errors, errors


if __name__ == '__main__':
    env = {k: os.environ[k] for k in ('PATH', 'SystemRoot', 'TEMP', 'TMP') if k in os.environ}
    with subprocess.Popen(['node','src/server.js'],cwd=APP,env={**env,'PORT':str(urlsplit(HOST).port)},stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError('Local review server exited.')
                try:
                    with urlopen(HOST+'/healthz',timeout=1):
                        break
                except OSError:
                    sleep(.1)
            else:
                raise RuntimeError('Local review server did not start.')
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                exercise(browser)
                browser.close()
        finally:
            server.terminate()
    print('Visit scheduling, retry, date change, confirmation, schedule filters, completion and FieldLens phases 2–9 including offline field drafts passed.')
