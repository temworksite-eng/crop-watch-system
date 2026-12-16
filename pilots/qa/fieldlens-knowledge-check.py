"""Exercise public Knowledge Center with no accounts or private data."""
import os
from pathlib import Path
from subprocess import DEVNULL, Popen
from time import sleep
from urllib.request import urlopen
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
HOST = 'http://127.0.0.1:3098'

def check(browser, width):
    page = browser.new_page(viewport={'width':width,'height':840},reduced_motion='reduce')
    errors = []
    page.on('pageerror',lambda error: errors.append(str(error)))
    page.goto(HOST+'/knowledge')
    search = page.locator('#resource-search')
    def ask(question):
        search.fill(question)
        page.locator('#search-resources').click()
    def language(code):
        menu = page.locator('.glass-language')
        if not menu.evaluate('element => element.open'):
            menu.locator('summary').click()
        menu.locator('input[value="'+code+'"]').check()
        expect(page.locator('html')).to_have_attribute('lang', code)
    def fits():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
    excerpt = page.locator('#guide-excerpt')
    expect(page.locator('#knowledge-results article.resource-card')).to_have_count(10)
    ask('Naay buslot ang dahon sa mais')
    expect(excerpt.locator('article')).to_have_attribute('data-guide','corn-fall-armyworm')
    expect(excerpt).to_contain_text('Check the youngest leaves')
    language('ceb')
    expect(excerpt).to_contain_text('Gikan sa giya sa uma')
    fits()
    anchor = excerpt.locator('a').get_attribute('href')
    assert anchor.startswith('/knowledge/corn-fall-armyworm?') and anchor.endswith('#section-1')
    excerpt.locator('a').click()
    expect(page.locator('section#section-1')).to_be_visible()
    page.locator('.back-link').click()
    expect(search).to_have_value('Naay buslot ang dahon sa mais')
    language('fil')
    ask('May batik sa dahon ng palay')
    expect(excerpt.locator('article')).to_have_attribute('data-guide','rice-leaf-symptoms')
    expect(excerpt).to_contain_text('Mula sa gabay sa bukid')
    fits()
    page.locator('#resource-crop').select_option('Corn')
    page.locator('#search-resources').click()
    expect(excerpt.locator('article')).to_have_count(0)
    expect(page.locator('.knowledge-empty')).to_be_visible()
    page.locator('#clear-resource-filters').click()
    language('en')
    ask('brown spots on leaves')
    expect(excerpt.locator('article')).to_have_count(0)
    ask('<img src=x onerror="window.invalid=true">')
    expect(page.locator('#resource-chips img')).to_have_count(0)
    ask('Rice leaves turning yellow')
    expect(excerpt).to_contain_text('From the field guide')
    fits()
    if os.getenv('CROPWATCH_KNOWLEDGE_CAPTURE'):
        page.locator('#knowledge-filters').evaluate("e=>e.scrollIntoView({block:'start'})")
        page.wait_for_timeout(500)
        page.screenshot(path=os.environ['CROPWATCH_KNOWLEDGE_CAPTURE']+str(width)+'.png')
    assert not errors,errors
    page.close()

if __name__=='__main__':
    with Popen(['node','src/server.js'],cwd=ROOT,env={**os.environ,'PORT':'3098'},stdout=DEVNULL) as server:
        try:
            for _ in range(80):
                try:
                    with urlopen(HOST+'/healthz',timeout=1):break
                except OSError:sleep(.1)
            with sync_playwright() as pw:
                browser=pw.chromium.launch(executable_path=os.getenv('CROPWATCH_CHROMIUM','/usr/bin/chromium'))
                for width in [360,1280]:check(browser,width)
                browser.close()
        finally:server.terminate()
    print('Knowledge Center multilingual ranking, source sections, return links, filters, safe text and responsive layout passed.')
