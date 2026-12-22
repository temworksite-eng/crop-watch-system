"""Run the rendered workspace by role with shared, disposable API fixtures."""
import json
import os
from pathlib import Path
import subprocess
from time import sleep
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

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
STATE = {"status": "Under Review", "assigned": False, "assessed": True}
CLARIFICATION = "How many rice plants show these symptoms?"


def case_record(role):
    history = [{"to_status": "Submitted", "created_at": STAMP}]
    if STATE["status"] == "Needs More Information":
        history.append({"to_status": "Needs More Information", "created_at": STAMP, "remarks": CLARIFICATION})
    return {
        "incident": {
            "id": CASE, "farmer_id": ACTORS["farmer"]["id"], "reference_number": REFERENCE, "status": STATE["status"],
            "crop": CROP, "location": {"label": "Ampayon"}, "suspected_type": "Not sure",
            "description": "Green leaves <tag> & markings", "observed_on": "2026-11-14", "created_at": STAMP, "updated_at": STAMP,
        },
        "reporter": ACTORS["farmer"]["full_name"], "assignment": None,
        "photos": [{"id": PHOTO}], "attachments": [],
        "history": history,
        "findings": [{"kind": "assessment", "assessment": INTERNAL, "created_at": STAMP}]
        if role != "farmer" and STATE["assessed"] else [],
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
    if path == "/api/account/language":
        return route.fulfill(status=204)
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
        if role == "administrator" and action["action"] == "assign":
            assert action["technician_id"] == ACTORS["technician"]["id"]
            STATE.update(status="Assigned", assigned=True)
        elif role == "administrator" and action["action"] == "close":
            assert STATE["status"] == "Resolved"
            STATE["status"] = "Closed"
        elif role == "technician":
            assert STATE["assigned"]
            if action["action"] == "investigate":
                STATE["status"] = "Under Investigation"
            elif action["action"] == "assessment":
                assert action["message"] == INTERNAL
                STATE["assessed"] = True
            elif action["action"] == "verify":
                assert STATE["assessed"] and STATE["status"] == "Under Investigation"
                STATE["status"] = "Verified"
            elif action["action"] == "resolve":
                assert STATE["status"] == "Verified"
                STATE["status"] = "Resolved"
            else:
                raise AssertionError("Unexpected technician case action")
        elif role == "farmer" and action["action"] == "clarify":
            assert STATE["status"] == "Needs More Information" and action["message"] == "About twelve plants."
            STATE["status"] = "Under Review"
        else:
            raise AssertionError("Unexpected case action for " + role)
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
        browser = pw.chromium.launch(executable_path=os.getenv("CROPWATCH_CHROMIUM", "/usr/bin/chromium"), args=["--no-sandbox"])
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
            panel = page.locator("#case-actions")
            next_step = panel.locator(".case-next-action")
            featured = next_step.locator("summary").first
            if role == "farmer":
                assert not page.get_by_role("heading", name="Internal assessments").is_visible()
                expect(panel).to_have_count(0)
                STATE["status"] = "Needs More Information"
                page.reload()
                expect(page.locator(".status-guidance blockquote")).to_have_text(CLARIFICATION)
                page.get_by_role("link", name="Reply to MAO").click()
                expect(featured).to_contain_text("Reply to MAO")
                expect(panel.locator("form[data-action]")).to_have_count(1)
                expect(panel.get_by_text("Staff only", exact=True)).to_have_count(0)
                panel.get_by_label("Your response").fill("About twelve plants.")
                panel.get_by_role("button", name="Send additional information").click()
                expect(page.locator("#case-feedback")).to_contain_text("Your response was sent.")
                expect(panel).to_have_count(0)
            elif role == "administrator":
                expect(featured).to_contain_text("Assign this case")
                language_menu = page.locator(".glass-language")
                for language, next_label in [("fil", "Susunod na hakbang"), ("ceb", "Sunod nga lakang"), ("en", "Next step")]:
                    if not language_menu.evaluate("element => element.open"):
                        language_menu.locator("summary").click()
                    language_menu.locator(f'input[value="{language}"]').check()
                    expect(next_step.get_by_role("heading")).to_have_text(next_label)
                form = page.locator('form[data-action="assign"]')
                expect(form).to_be_hidden()
                panel.get_by_text("Add internal review note", exact=True).click()
                note = panel.get_by_label("Staff-only note")
                note.fill("Keep this draft when switching actions.")
                featured.click()
                expect(note).to_be_hidden()
                panel.get_by_text("Add internal review note", exact=True).click()
                expect(note).to_have_value("Keep this draft when switching actions.")
                featured.click()
                form.locator('select[name="technician_id"]').select_option(ACTORS["technician"]["id"])
                form.locator('button[type="submit"]').click()
                page.get_by_text("The case was assigned and added to the technician’s queue.", exact=False).wait_for(timeout=5000)
                page.goto(HOST + "/administrator/users")
                page.get_by_role("button", name="Manage QA Farmer").click()
                page.get_by_role("dialog", name="Manage QA Farmer").wait_for()
                assert page.get_by_text("I confirm this access change").is_visible()
            else:
                assert page.get_by_text(INTERNAL).is_visible()
                STATE["assessed"] = False
                next_step.get_by_role("button", name="Start investigation").click()
                expect(featured).to_contain_text("Record an internal assessment")
                expect(panel.get_by_text("Verify this incident", exact=True)).to_have_count(0)
                assessment = panel.get_by_label("Assessment", exact=True)
                assessment_form = panel.locator('form[data-action="assessment"]')
                expect(assessment).to_be_hidden()
                featured.click()
                expect(assessment_form.get_by_text("Add photos or videos", exact=True)).to_be_hidden()
                assessment_form.get_by_text("Attachments (optional)", exact=True).click()
                expect(assessment_form.get_by_text("Add photos or videos", exact=True)).to_be_visible()
                assessment.fill(INTERNAL)
                page.reload()
                expect(assessment).to_have_value(INTERNAL)
                expect(assessment).to_be_visible()
                panel.get_by_role("button", name="Save assessment").click()
                expect(featured).to_contain_text("Verify this incident")
                featured.click()
                panel.get_by_label("Evidence and reason for verification").fill("Evidence reviewed in the QA fixture.")
                panel.get_by_role("button", name="Verify incident", exact=True).click()
                decision = page.get_by_role("dialog", name="Verify this incident?")
                decision.get_by_role("button", name="Cancel").click()
                expect(featured).to_contain_text("Verify this incident")
                assert STATE["status"] == "Under Investigation"
                panel.get_by_role("button", name="Verify incident", exact=True).click()
                decision.get_by_role("button", name="Verify incident", exact=True).click()
                expect(featured).to_contain_text("Resolve this case")
                featured.click()
                panel.get_by_label("Documented outcome for the farmer").fill("Investigation complete in the QA fixture.")
                panel.get_by_role("button", name="Resolve case", exact=True).click()
                page.get_by_role("dialog", name="Resolve this case?").get_by_role("button", name="Resolve case").click()
                expect(page.locator("#case-feedback")).to_contain_text("The case was resolved.")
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
        context = browser.new_context(viewport={"width": 390, "height": 850}, reduced_motion="reduce")
        context.route("**/*", lambda route: handle(route, ACTORS["administrator"]))
        page = context.new_page()
        page.goto(HOST + "/incidents/" + CASE)
        page.locator("#case-actions .case-next-action summary").first.click()
        page.get_by_label("Reason for closure").fill("QA review is complete.")
        page.get_by_role("button", name="Close case", exact=True).click()
        page.get_by_role("dialog", name="Close this case?").get_by_role("button", name="Close case").click()
        expect(page.locator("#case-feedback")).to_have_text("The resolved case was closed.")
        context.close()
        browser.close()
    print("Farmer reply, Administrator assignment and closure, Technician assessment and verification, action draft recovery, "
          "staff visibility, account confirmation and staff analytics passed in Chromium with one shared fixture case.")


if __name__ == "__main__":
    env = {key: os.environ[key] for key in ("PATH", "SystemRoot", "TEMP", "TMP") if key in os.environ}
    with subprocess.Popen(["node", "src/server.js"], cwd=APP, env={**env, "PORT": "3092"},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(50):
                if server.poll() is not None:
                    raise RuntimeError("The local role test server exited before startup.")
                try:
                    with urlopen(HOST + "/healthz", timeout=1):
                        break
                except OSError:
                    sleep(.1)
            exercise()
        finally:
            server.terminate()
