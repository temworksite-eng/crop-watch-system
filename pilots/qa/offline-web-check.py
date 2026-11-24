"""Verify secure-context offline browser recovery with the real shell and service worker."""
import argparse
import os
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[2]
URL = "http://127.0.0.1:3091"
PERSON = "00000000-0000-4000-8000-000000000011"
KEY = "00000000-0000-4000-8000-000000000012"


def exercise(captures):
    with sync_playwright() as tools:
        browser = tools.chromium.launch(executable_path=os.getenv("CROPWATCH_CHROMIUM","/usr/bin/chromium"),args=["--no-sandbox"])
        context = browser.new_context(viewport={"width":390,"height":850})
        page = context.new_page()
        page.add_init_script(f"""if (location.origin === '{URL}' && !sessionStorage.getItem('seed-once')) {{
            sessionStorage.setItem('seed-once','yes');
            sessionStorage.setItem('cropwatch:draft:{PERSON}',JSON.stringify({{
              id:'{KEY}', values:{{ crop:'Rice',province_code:'1630400000',municipality_code:'1630400000',
                barangay_name:'Ampayon',suspected_type:'Not sure',description:'Local QA crop report after a browser outage.'}}
            }}));
          }}""")
        page.goto(URL + "/farmer/report")
        page.get_by_role("heading",name="Report a suspected incident").wait_for()
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=6000)
        assert page.evaluate("""async () => {
          const hits = await caches.match('/cropwatch-offline-report');
          const api = await caches.match('/api/context');
          return !!hits && !api;
        }""")
        page.locator("#step-next").click()
        page.locator("#description").wait_for()
        page.locator("#save-draft").click()
        page.get_by_text("Draft saved on this device.",exact=True).wait_for()
        # Seed a Build 7 metadata-only save, including a second photo available solely in private staging.
        assert page.evaluate("""async owner => {
          const {reportVault}=await import('/assets/report-vault.js');
          const vault=await reportVault(owner), draft=await vault.get('report');
          const file=new File(['offline-fixture-photo'],'leaf.jpg',{type:'image/jpeg'});
          const local={localId:crypto.randomUUID(),original_name:file.name,content_type:file.type,size_bytes:file.size};
          const remote={...local,localId:crypto.randomUUID(),id:'00000000-0000-4000-8000-000000000014',ready:false};
          await vault.put('report',{...draft,media:[{...local,file},remote]});
          await vault.put('report',{...draft,media:[local,remote]});
          const saved=await vault.get('report');
          return await saved.media[0].file.text()==='offline-fixture-photo' && !saved.media[1].file;
        }""",PERSON)
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        page.get_by_role("heading",name="Report a suspected incident").wait_for()
        assert page.evaluate("navigator.onLine === false")
        page.locator("#step-next").click()
        page.locator("#description").wait_for()
        assert page.locator("#description").input_value() == "Local QA crop report after a browser outage."
        page.locator("#step-next").click()
        page.get_by_role("button",name="Queue report",exact=True).wait_for()
        page.locator("#step-next").click()
        page.get_by_role("dialog",name="Submit this suspected incident?").locator("button[value=confirm]").click()
        page.get_by_text("This report will wait until CropWatch reconnects.",exact=True).wait_for()
        page.reload(wait_until="domcontentloaded")
        page.get_by_role("button",name="Cancel queued report",exact=True).wait_for()
        page.screenshot(path=str(captures/"Web_Offline_Queued_Report_390.png"),animations="disabled",full_page=True)
        isolated = context.new_page()
        isolated.goto(URL + "/farmer/report",wait_until="domcontentloaded")
        isolated.get_by_role("heading",name="Workspace unavailable").wait_for()
        assert isolated.locator("#description").count() == 0
        submissions = []
        page.on("request", lambda req: submissions.append(req.post_data_json) if req.method == "POST" and req.url == URL+"/api/incidents" else None)
        context.set_offline(False)
        page.get_by_text("Uploaded attachments could not be checked. Keep this draft and retry.",exact=True).wait_for()
        assert not submissions
        page.locator("#step-next").click()
        page.get_by_role("dialog",name="Submit this suspected incident?").locator("button[value=confirm]").click()
        page.get_by_role("heading",name="Your report was received").wait_for()
        page.get_by_text("CW-OFFLINE-QA",exact=True).wait_for()
        assert len(submissions) == 1 and len(submissions[0]["media_ids"]) == 2
        browser.close()
    print("Offline shell, private API exclusion, encrypted media reopen, metadata-only save, scoped remote photo, storage-outage retry, tab isolation and one two-photo submission passed.")


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("captures",type=Path)
    captures = args.parse_args().captures
    captures.mkdir(parents=True,exist_ok=True)
    with subprocess.Popen(["node","pilots/qa/offline-browser-fixture.mjs"],cwd=APP,
                          stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as server:
        try:
            for _ in range(40):
                try:
                    with urlopen(URL+"/healthz",timeout=1) as response:
                        if response.status==200:
                            break
                except OSError:
                    time.sleep(.15)
            exercise(captures)
        finally:
            server.terminate()
