"""Run the real web shell and browser interactions against isolated API fixtures."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time
from urllib.request import urlopen

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[2]
HOST = "http://127.0.0.1:3090"
ACCOUNT = "00000000-0000-4000-8000-000000000001"
DRAFT = "00000000-0000-4000-8000-000000000002"


def browser_checks(directory):
    directory.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CROPWATCH_CHROMIUM", "/usr/bin/chromium"),
                                    args=["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        context = browser.new_context(viewport={"width": 360, "height": 850}, reduced_motion="reduce")

        def local_only(route):
            if route.request.url.startswith(HOST + "/"):
                route.continue_()
            else:
                route.abort()
        context.route("**/*", local_only)
        page = context.new_page()
        assert context.request.get(HOST + "/farmer/report", max_redirects=0).status == 303
        for width in (320, 360, 375, 390, 430, 820):
            page.set_viewport_size({"width": width, "height": 850})
            page.goto(HOST + "/sign-in", wait_until="networkidle")
            assert page.locator('input[type="email"]').is_visible()
            assert page.locator('input[type="password"]').is_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), width
            assert page.get_by_role("button", name="Sign in", exact=True).is_enabled()
        page.set_viewport_size({"width": 360, "height": 850})
        page.goto(HOST + "/sign-in", wait_until="networkidle")
        page.screenshot(path=str(directory / "Web_Sign_In_360.png"), animations="disabled")
        page.reload(wait_until="networkidle")
        first = Image.open(directory / "Web_Sign_In_360.png").convert("RGB")
        from io import BytesIO
        second = Image.open(BytesIO(page.screenshot(animations="disabled"))).convert("RGB")
        difference = ImageChops.difference(first, second)
        changed = sum(int(any(color)) for color in difference.getdata()) / (first.width * first.height)
        assert changed < 0.015, changed
        context.close()

        def preview(language, unavailable=False):
            ctx = browser.new_context(viewport={"width": 390, "height": 860}, locale="en-PH",
                                      permissions=[] if unavailable else ["camera"], reduced_motion="reduce",service_workers="block")
            ctx.route("**/*", local_only)
            ctx.add_init_script(f"""
                if (location.origin === '{HOST}') {{
                  localStorage.setItem('cropwatch:language','{language}');
                  sessionStorage.setItem('cropwatch:draft:{ACCOUNT}',JSON.stringify({{
                    id:'{DRAFT}',values:{{crop:'Rice',barangay_id:'1'}}
                  }}));
                }}
                {"Object.defineProperty(navigator, 'mediaDevices', {value:undefined});" if unavailable else ""}
            """)
            ctx.route(HOST + "/api/context", lambda route: route.fulfill(json={"profile":{"id":ACCOUNT,"full_name":"QA Farmer","role":"farmer","language":language},"language":language}))
            ctx.route(HOST + "/api/notifications?compact=1", lambda route: route.fulfill(json={"items":[],"pages":1,"unread":0}))
            ctx.route(HOST + "/api/barangays", lambda route: route.fulfill(json={"submissionKey":DRAFT,"barangays":[{"id":1,"name":"Isolated reporting area"}]}))
            ctx.route(HOST + "/api/media/stage?*",lambda route:route.fulfill(json={"items":[]}))
            ctx.route(HOST + "/api/photo-suggestions", lambda route: route.fulfill(json={"crops":["Rice"],"available":True,
                "model":{"version":"cw-rice-uci-1.0","suggestions_available":False}}))
            ctx.route(HOST + "/farmer/report", lambda route: route.fulfill(path=APP/"public/workspace.html",content_type="text/html"))
            screen=ctx.new_page()
            screen.goto(HOST + "/farmer/report",wait_until="networkidle")
            screen.locator("#step-next").click()
            screen.locator("#show-camera-guide").click()
            return ctx,screen

        ctx,screen=preview("en")
        dialog=screen.get_by_role("dialog",name="Crop camera guide")
        assert dialog.is_visible()
        camera=dialog.locator("[data-capture]")
        camera.wait_for(state="visible")
        for _ in range(20):
            if camera.is_enabled():
                break
            screen.wait_for_timeout(150)
        assert camera.is_enabled()
        camera.click()
        dialog.get_by_role("img",name="Captured crop photo").wait_for(state="visible",timeout=6000)
        screen.screenshot(path=str(directory / "Web_Camera_Review_390.png"),animations="disabled")
        dialog.get_by_role("button",name="Keep photo").click()
        assert not dialog.is_visible()
        assert screen.locator(".media-selected").count() == 1
        assert screen.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        found_photo = screen.locator("#prepared-photo option").nth(1)
        found_photo.wait_for(state="attached")
        screen.locator("#prepared-photo").select_option(found_photo.get_attribute("value"))
        screen.locator("[data-consent]").click()
        screen.get_by_role("dialog",name="Optional photo research consent").locator("button[value=confirm]").click()
        screen.locator("[data-remove-consent]").wait_for()
        screen.locator("#suspected_type").select_option("Possible disease")
        screen.locator("#description").fill("Isolated field photo for the browser acceptance check.")
        screen.locator("#save-draft").click()
        screen.get_by_text("Draft saved on this device.", exact=True).wait_for()
        saved = screen.evaluate("""async owner => {
          const { reportVault } = await import('/assets/report-vault.js');
          const draft = await (await reportVault(owner)).get('report');
          const raw = await new Promise(resolve => {
            const open = indexedDB.open('cropwatch-report-vault');
            open.onsuccess = () => {
              const r = open.result.transaction('records').objectStore('records').get(owner + ':report');
              r.onsuccess = () => resolve(r.result);
            };
          });
          return {photo: draft.media[0].file.size, id:draft.media[0].localId, selected:draft.analysis.fileId,
            plaintext: JSON.stringify(raw).includes('Isolated field photo'),
            keyCopied: sessionStorage.getItem('cropwatch:draft:' + owner) !== null};
        }""",ACCOUNT)
        assert saved["photo"] > 0 and saved["id"] == saved["selected"]
        assert not saved["plaintext"] and not saved["keyCopied"]
        screen.reload(wait_until="networkidle")
        screen.locator("#step-next").click()
        assert screen.locator("#description").input_value() == "Isolated field photo for the browser acceptance check."
        screen.locator("[data-remove-consent]").wait_for()
        assert screen.locator(".media-selected img").get_attribute("src").startswith("blob:")
        screen.screenshot(path=str(directory / "Web_Report_Photo_Consent_390.png"),animations="disabled",full_page=True)

        attachment_id = "00000000-0000-4000-8000-000000000004"
        report_id = "00000000-0000-4000-8000-000000000005"
        report = {"id":report_id,"reference_number":"CW-QA-ONE","created_at":"2026-11-17T05:20:00Z"}
        writes = {"version":0,"submissions":[],"requests":[]}
        ctx.route(HOST + "/api/session",lambda route: route.fulfill(json={"profile":{"id":ACCOUNT,"role":"farmer"}}))
        ctx.route(HOST + "/api/media/stage?*",lambda route:route.fulfill(json={"items":[]}))
        ctx.route(HOST + "/api/media/stage", lambda route:route.fulfill(status=201,json={"media":{"id":attachment_id}}))
        def version_save(route):
            body = route.request.post_data_json
            assert body["version"] == writes["version"]
            assert body["snapshot"]["files"][0]["id"] == saved["id"]
            writes["version"] += 1
            route.fulfill(json={"version":writes["version"]})
        ctx.route(HOST + "/api/drafts/" + DRAFT, version_save)
        def submit_report(route):
            body = route.request.post_data_json
            assert body["media_ids"] == [attachment_id]
            writes["submissions"].append(body)
            if len(writes["submissions"]) == 1:
                route.abort()
            else:
                route.fulfill(json={"report":report,"replayed":True})
        ctx.route(HOST + "/api/incidents",submit_report)
        ctx.route(HOST + "/api/submissions/" + DRAFT,lambda route:route.fulfill(json={"report":report}) if writes["submissions"]
                  else route.fulfill(status=404,json={"error":"Receipt unavailable"}))
        def request_analysis(route):
            payload = route.request.post_data_json
            assert payload["image_id"] == attachment_id and payload["consent"] is True
            assert payload["model_version"] == "cw-rice-uci-1.0"
            writes["requests"].append(payload)
            route.fulfill(status=202,json={"id":"fixture-analysis-job"})
        ctx.route(HOST + "/api/incidents/" + report_id + "/analysis/requests",request_analysis)
        screen.locator("#step-next").click()
        screen.get_by_role("button",name="Submit report",exact=True).wait_for()
        screen.locator("#step-next").click()
        screen.get_by_role("dialog",name="Submit this suspected incident?").locator("button[value=confirm]").click()
        screen.get_by_text("CW-QA-ONE",exact=True).wait_for()
        for _ in range(30):
            if writes["requests"]:
                break
            screen.wait_for_timeout(100)
        assert len(writes["requests"]) == 1
        assert len(writes["submissions"]) == 2 and writes["submissions"][0] == writes["submissions"][1]
        ctx.close()

        ctx,screen=preview("ceb",unavailable=True)
        dialog=screen.get_by_role("dialog",name="Giya sa pagkuha og litrato sa tanom")
        assert dialog.is_visible()
        assert dialog.get_by_text("Dili maablihan dinhi ang kamera sa browser.",exact=False).is_visible()
        assert dialog.get_by_role("button",name="Pagpili gikan sa galeriya").is_enabled()
        assert dialog.locator("[data-capture]").is_disabled()
        screen.screenshot(path=str(directory / "Web_Camera_Fallback_Cebuano.png"),animations="disabled")
        ctx.close()
        staff = browser.new_context(viewport={"width": 390, "height": 860}, reduced_motion="reduce")
        staff.route("**/*", local_only)
        staff.route(HOST + "/api/context", lambda route: route.fulfill(json={"profile":{
            "id":ACCOUNT,"full_name":"QA Technician","role":"technician","language":"en"},"language":"en"}))
        staff.route(HOST + "/api/notifications?compact=1", lambda route: route.fulfill(json={"items":[],"pages":1,"unread":0}))
        station_id="00000000-0000-4000-8000-000000000003"
        route=HOST + "/stations?station=" + station_id
        staff.route(route, lambda request: request.fulfill(path=APP/"public/workspace.html",content_type="text/html"))
        stamp="2026-11-15T03:04:05.000Z"
        reading={"sequence":1,"sensor_type":"air_temperature","value":26.5,"unit":"°C","quality":"valid",
                 "measured_at":stamp,"received_at":stamp}
        station={"id":station_id,"name":"QA sensor station","state":"Delayed","location":{"label":"Approximate test area"},
                 "last_contact":stamp,"power_percent":None,"queue_depth":0,"firmware":"QA only","sample_seconds":300,
                 "latest":[reading],"readings":[reading],"alerts":[],"thresholds":[],"maintenance_history":[],"calibration":{}}
        staff.route(HOST + "/api/stations/" + station_id, lambda request: request.fulfill(json={"station":station}))
        page=staff.new_page()
        page.goto(route,wait_until="networkidle")
        page.get_by_role("heading",name="QA sensor station").wait_for()
        assert page.get_by_text("Readings may be stale.").is_visible()
        assert page.get_by_role("heading",name="Station alerts").is_visible()
        assert page.get_by_text("25.0 °C",exact=False).count() == 0
        assert page.get_by_text("26.5 °C",exact=False).count() >= 1
        assert page.get_by_text("Station settings",exact=True).count() == 0
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        page.screenshot(path=str(directory / "Web_Sensor_Station_390.png"),animations="disabled",full_page=True)
        staff.close()
        browser.close()
        print(f"Web widths 320/360/375/390/430/820 passed. Sign-in reload changed pixel ratio {changed:.4f}.")
        print("Protected route redirect, preselected report draft, browser camera capture, attachment handoff, Cebuano fallback and Technician station layout passed.")
        print("Encrypted browser draft and photo restore, frozen report replay after a lost response, and one correctly linked consent request passed with isolated API responses.")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("captures",type=Path)
    args=parser.parse_args()
    env={**os.environ,"APP_ORIGIN":HOST,"PORT":"3090","NODE_ENV":"test","SUPABASE_URL":"","SUPABASE_PUBLISHABLE_KEY":"","SUPABASE_SECRET_KEY":""}
    with subprocess.Popen(["node","src/server.js"],cwd=APP,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) as server:
        try:
            for _ in range(40):
                try:
                    with urlopen(HOST+"/healthz",timeout=1) as response:
                        if response.status==200: break
                except OSError:
                    time.sleep(.15)
            browser_checks(args.captures)
        finally:
            server.terminate()


if __name__=="__main__":
    main()
