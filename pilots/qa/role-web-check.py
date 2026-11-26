"""Run the rendered workspace by role with shared, disposable API fixtures."""
import json
import os
from pathlib import Path
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

APP = Path(__file__).resolve().parents[2]
HOST = "http://127.0.0.1:3092"
CASE = "00000000-0000-4000-8000-000000000029"
PHOTO = "00000000-0000-4000-8000-000000000030"
STAMP = "2026-11-14T03:01:00Z"
ACTORS = {
    role: {"id": f"00000000-0000-4000-8000-00000000002{i}", "role": role, "full_name": f"QA {role.title()}"}
    for i, role in enumerate(["farmer", "technician", "administrator"], 1)
}
REFERENCE = "CW-ROLE-TEST"
CROP = "Rice <Leaf> & field"
INTERNAL = "Fixture-only staff assessment"
STATE = {"status": "Under Review", "assigned": False}


def case_record(role):
    return {
        "incident": {
            "id": CASE, "farmer_id": ACTORS["farmer"]["id"], "reference_number": REFERENCE, "status": STATE["status"],
            "crop": CROP, "location": {"label": "Ampayon"}, "suspected_type": "Not sure",
            "description": "Green leaves <tag> & markings", "observed_on": "2026-11-14", "created_at": STAMP, "updated_at": STAMP,
        },
        "reporter": ACTORS["farmer"], "assignment": None,
        "photos": [{"id": PHOTO}], "attachments": [],
        "history": [{"to_status": "Submitted", "created_at": STAMP}],
        "findings": [] if role == "farmer" else [{"kind": "assessment", "assessment": INTERNAL, "created_at": STAMP}],
        "notes": [], "actions": [],
    }


def handle(route, actor):
    url = urlsplit(route.request.url)
    path = url.path
    role = actor["role"]
    if url.netloc != urlsplit(HOST).netloc:
        return route.abort()
    if route.request.resource_type == "document" and (
        path.startswith("/incidents/") or path.startswith("/" + role) or path in ("/monitoring", "/analytics")
    ):
        return route.fulfill(response=route.fetch(url=HOST + "/cropwatch-offline-report"))
    if path == "/api/context":
        return route.fulfill(json={"profile": actor, "language": "en", "contactRequired": False})
    if path == "/api/analytics":
        return route.fulfill(json={"days":90,"counts":{"total":1,"waiting":0,"verified_cases":1,
          "has_area":1,"has_symptoms":1,"has_observed_date":1},"timing":{"first_average":2,"first_median":2,
          "resolution_average":None,"resolution_median":None,"first_count":1,"resolution_count":0},
          "reassignments":0,"groups":[],"geography":[]})
    if path == "/api/overview":
        return route.fulfill(json={key: 0 for key in ["total", "awaiting", "queued", "more_info", "verified", "closed"]}
                             | {"by_status": [], "by_month": [], "by_crop": []})
    if path == "/api/work-summary":
        return route.fulfill(json={"totals": dict.fromkeys(["needs-info", "unassigned", "unmatched", "follow-up", "action"], 0)})
    if path == "/api/field-tools/advisories":
        return route.fulfill(json={"items": [], "categories": [], "permissions": [], "staff": []})
    if path == "/api/notifications":
        return route.fulfill(json={"items": [], "page": 1, "pages": 1, "total": 0, "unread": 0})
    if path in {"/api/barangays", "/api/report-areas"}:
        return route.fulfill(json={"barangays": [], "areas": []})
    if path == "/api/incidents":
        items = [] if role == "technician" and not STATE["assigned"] else [case_record(role)["incident"]]
        return route.fulfill(json={"incidents": items, "total": len(items), "page": 1, "pages": 1})
    if path == f"/api/incidents/{CASE}":
        return route.fulfill(json=case_record(role))
    if path == f"/api/incidents/{CASE}/photos/{PHOTO}":
        return route.fulfill(path=str(APP / "public/assets/field.webp"), content_type="image/webp")
    if path == f"/api/incidents/{CASE}/actions":
        action = json.loads(route.request.post_data)
        assert action["action_key"] and action["media_ids"] == []
        if role == "administrator":
            assert action["action"] == "assign" and action["technician_id"] == ACTORS["technician"]["id"]
            STATE.update(status="Assigned", assigned=True)
        elif role == "technician":
            assert action["action"] == "investigate" and STATE["assigned"]
            STATE["status"] = "Under Investigation"
        else:
            raise AssertionError("Farmer tried a staff action")
        return route.fulfill(json={"status": STATE["status"]})
    if path == "/api/technicians":
        return route.fulfill(json={"technicians": [ACTORS["technician"]]})
    if path == "/api/admin/users":
        assert role == "administrator"
        return route.fulfill(json={"items": [ACTORS["farmer"] | {"active": True, "created_at": STAMP}],
                                   "page": 1, "pages": 1, "total": 1})
    if path == "/api/admin/summary":
        return route.fulfill(json={"roles": [{"role": name, "count": 1} for name in ACTORS], "recent": 0, "inactive": 0})
    if path == "/api/admin/audit":
        return route.fulfill(json={"items": [], "pages": 1, "page": 1, "total": 0})
    if path == "/api/monitoring":
        return route.fulfill(json={"areas": [], "truncated": False})
    if path.endswith("/verified-finding"):
        return route.fulfill(json={"finding": None})
    if path == "/api/media/stage":
        return route.fulfill(json={"items": []})
    return route.continue_()


def exercise():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox"])
        for role in ["farmer", "administrator", "technician"]:
            context = browser.new_context(viewport={"width": 390, "height": 850}, reduced_motion="reduce")
            context.add_init_script("""window.cspViolations = [];
              document.addEventListener('securitypolicyviolation', event => window.cspViolations.push(event.violatedDirective));""")
            if role == "farmer":
                context.add_init_script("""const originalFetch = window.fetch;
                  let stallOverview = true;
                  window.fetch = (input, options) => {
                    if (stallOverview && input === '/api/overview') {
                      stallOverview = false;
                      return new Promise((_, reject) =>
                        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
                    }
                    return originalFetch(input, options);
                  };""")
            context.route("**/*", lambda route: handle(route, ACTORS[role]))
            page = context.new_page()
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            page.goto(HOST + "/" + role)
            if role == "farmer":
                page.get_by_text("Loading case totals…", exact=True).wait_for()
                assert page.locator("#metrics .loading-skeleton").count() == 3
                page.get_by_text("CropWatch took too long to respond. Try again.", exact=True).wait_for(timeout=15000)
                assert page.locator("#metrics .loading-skeleton").count() == 0
                page.get_by_role("button", name="Retry totals").click()
                page.get_by_text("Submitted reports", exact=True).wait_for()
            page.get_by_role("link", name=CROP, exact=True).click()
            page.get_by_text(REFERENCE, exact=True).first.wait_for()
            assert page.locator("main").get_by_text("Green leaves <tag> & markings", exact=True).is_visible()
            assert page.locator("main tag").count() == 0
            page.get_by_role("heading",name="Technician-verified findings",exact=True).wait_for()
            page.get_by_role("img", name="Photo attached to the suspected incident report").wait_for()
            if role == "farmer":
                assert not page.get_by_role("heading", name="Internal assessments").is_visible()
            elif role == "administrator":
                form = page.locator('form[data-action="assign"]')
                form.locator('select[name="technician_id"]').select_option(ACTORS["technician"]["id"])
                form.locator('button[type="submit"]').click()
                page.get_by_text("The case was assigned and added to the technician’s queue.", exact=False).wait_for(timeout=5000)
                page.goto(HOST + "/administrator/users")
                page.get_by_role("button", name="Manage QA Farmer").click()
                page.get_by_role("dialog", name="Manage QA Farmer").wait_for()
                assert page.get_by_text("I confirm this access change").is_visible()
            else:
                assert page.get_by_text(INTERNAL).is_visible()
                page.get_by_role("button", name="Start investigation").click()
                page.get_by_role("heading", name="Record an internal assessment").wait_for()
                page.goto(HOST + "/monitoring")
                page.locator("#map-stage.leaflet-container").wait_for()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            if role != "farmer":
                page.goto(HOST+"/analytics")
                page.get_by_role("heading",name="Response and resolution",exact=True).wait_for()
                assert page.get_by_text("2 hours",exact=True).count()==2
                page.locator("#analytics-days").select_option("30")
                assert page.locator("#analytics-export").get_attribute("href").endswith("days=30")
                assert page.get_by_text("Rice research benchmark",exact=True).count()==0
            assert page.evaluate("window.cspViolations") == []
            assert errors==[],errors
            context.unroute_all(behavior="ignoreErrors")
            context.close()
        browser.close()
    print("Farmer report and private attachment, stalled view retry, Administrator assignment and account confirmation, "
          "Technician investigation, staff-only assessment, structured-finding panels and staff analytics passed in Chromium with one shared fixture case.")


if __name__ == "__main__":
    with subprocess.Popen(["node", "src/server.js"], cwd=APP, env={"PATH": os.environ["PATH"], "PORT": "3092"},
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) as server:
        try:
            for _ in range(50):
                try:
                    with urlopen(HOST + "/healthz", timeout=1):
                        break
                except OSError:
                    sleep(.1)
            exercise()
        finally:
            server.terminate()
