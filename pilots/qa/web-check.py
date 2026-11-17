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
                                      permissions=[] if unavailable else ["camera"], reduced_motion="reduce")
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
