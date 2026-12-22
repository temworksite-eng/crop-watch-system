"""Check the rendered workspace from login through submission and visit review, with loopback fixtures only."""
import os
import runpy
import subprocess
import sys
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

dates = runpy.run_path(str(Path(__file__).with_name("fieldlens-visit-date-request-check.py")))
qa = dates["qa"]
host = "http://127.0.0.1:3194"
qa["handle"].__globals__["HOST"] = host
dates["plan"].update(dateRequest=dates["preference"], preferredDates=True)
out = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if out:
    out.mkdir(exist_ok=True, parents=True)


def capture(page, name):
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), name
    if out:
        page.screenshot(path=out / (name + ".png"), animations="disabled")


def check_scrolling_list(page):
    # Hold one refresh open, so we can measure the pending state without a timing race.
    page.set_viewport_size(dict(width=620, height=840))
    page.locator(".case-link").first.wait_for()
    page.evaluate("document.fonts.ready")
    table = page.locator("#case-list .table-wrap")
    entries = [dict(qa["case_record"]("administrator")["incident"], reference_number=f"CW-QA-{i:04}")
               for i in range(15)]
    result = dict(incidents=entries, total=len(entries), page=1, pages=1)
    pattern = "**/api/incidents?*"
    held = []
    page.route(pattern, lambda route: held.append(route))
    for i in range(2):
        page.locator("#search").press("Enter")
        pending = page.locator("#case-list .rows-pending")
        expect(pending).to_have_count(1)
        if i:
            assert abs(table.bounding_box()["height"] - height) < 1
            expect(pending.locator("tbody tr")).to_have_count(15)
        with page.expect_response(lambda res: urlsplit(res.url).path == "/api/incidents"):
            assert held
            held.pop().fulfill(json=result)
        expect(pending).to_have_count(0)
        expect(table.locator("tbody tr")).to_have_count(15)
        height = table.bounding_box()["height"]
    page.unroute(pattern)
    # At large text sizes a confined table may scroll in both directions.
    page.evaluate("document.documentElement.style.fontSize = '22px'")
    table.evaluate("el => el.scrollIntoView({block:'center'})")
    table.evaluate("el => el.scrollTo(90, 235)")
    assert table.evaluate("""el => {
        const {top,left}=el.getBoundingClientRect();
        const head=el.querySelector("thead th:nth-child(2)").getBoundingClientRect();
        const first=el.querySelector("tbody td").getBoundingClientRect();
        return el.scrollLeft > 0 && el.scrollTop > 0 &&
          Math.abs(head.top-top)<2 && Math.abs(first.left-left)<2;
    }""")
    page.evaluate("document.documentElement.style.removeProperty('font-size')")
    page.set_viewport_size(dict(width=768, height=840))
    table.focus()
    table.evaluate("""el => {
        const search = document.querySelector('#search');
        window.scrollBy(0, search.getBoundingClientRect().top - 106);
        el.scrollTo(0, el.querySelector('tbody tr').offsetHeight * 2);
    }""")
    assert table.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    capture(page, "reports-pinned")
    page.set_viewport_size(dict(width=360, height=780))


def exercise(browser, role):
    profile = qa["ACTORS"][role]
    signed_in = False
    uploads, writes, revision = [], [], 0
    errors = []
    preferences = dict(phone="09123456789", case_updates=True, language="en")
    thread = dict(id="00000000-0000-4000-8000-000000000075", farmer_name="QA Farmer",
                  technician_name="QA Technician", updated_at=qa["STAMP"], reference_number=qa["REFERENCE"],
                  preview="Please check the report.")
    conversation = "/api/conversations/" + thread["id"]
    messages = []
    alert = dict(id="00000000-0000-4000-8000-000000000076", title="Report updated", message=qa["REFERENCE"],
                 created_at=qa["STAMP"], incident_id=qa["CASE"], read_at=None)

    def handle(route):
        nonlocal signed_in, revision
        req = route.request
        path = urlsplit(req.url).path
        if not req.url.startswith(host + "/"):
            return route.abort()
        if req.resource_type == "document" and path in ("/conversations", "/profile", "/notifications"):
            return route.fulfill(response=route.fetch(url=host + "/cropwatch-offline-report"))
        if path == "/api/account":
            if req.method == "PATCH":
                assert req.post_data_json["full_name"] == profile["full_name"]
                preferences["case_updates"] = req.post_data_json["case_updates"]
                return route.fulfill(status=204)
            return route.fulfill(json=dict(profile=profile, email=role+"@example.invalid", created_at=qa["STAMP"],
                                           providers=["email"], preferences=preferences, facebookLinking=False))
        if path == "/api/profiles/" + profile["id"]:
            return route.fulfill(json=dict(person=profile | dict(phone=preferences["phone"])))
        if path == "/api/web-push/settings":
            return route.fulfill(json=dict(available=False))
        if path == "/api/notifications/read":
            if req.post_data_json.get("id") == alert["id"]:
                alert["read_at"] = qa["STAMP"]
            return route.fulfill(status=204)
        if path == "/api/notifications" and "scope=" in req.url:
            return route.fulfill(json=dict(items=[alert], page=1, total=1, pages=1, unread=int(not alert["read_at"])))
        if path == "/api/conversations":
            return route.fulfill(json=dict(items=[thread], more=False))
        if path == "/api/conversations/events":
            return route.fulfill(status=204)
        if path == conversation:
            return route.fulfill(json=dict(conversation=thread, messages=messages, more=False))
        if path == conversation + "/messages":
            assert req.method == "POST" and req.post_data_json["text"] == "Please review the crop photo."
            messages.append(dict(id=req.post_data_json["id"], ordinal=1, sender_id=profile["id"],
                                 sent_at=qa["STAMP"], body=req.post_data_json["text"]))
            return route.fulfill(status=201, json=dict(id=messages[-1]["id"]))
        if path == "/api/context":
            return route.fulfill(json=dict(profile=profile if signed_in else None, language="en",
                                           contactRequired=False, fieldlensAdvisories=True))
        if path == "/api/auth/sign-in":
            assert req.method == "POST" and req.post_data_json["email"] == role + "@example.invalid"
            signed_in = True
            return route.fulfill(json=dict(next="/" + role))
        if path == "/api/session":
            return route.fulfill(json=dict(profile=profile))
        if path.startswith("/api/drafts/") and req.method == "PUT":
            assert req.post_data_json["version"] == revision
            revision += 1
            return route.fulfill(json=dict(version=revision))
        if path == "/api/media/stage" and req.method == "POST":
            assert b"field.webp" in req.post_data_buffer
            uploads.append(qa["PHOTO"])
            return route.fulfill(status=201, json=dict(media=dict(id=qa["PHOTO"])))
        if path == "/api/incidents" and req.method == "POST":
            body = req.post_data_json
            assert role == "farmer" and body["media_ids"] == uploads == [qa["PHOTO"]]
            assert body["crop"] == "Rice" and body["draft_version"] == revision
            writes.append(body)
            return route.fulfill(status=201, json=dict(report=dict(id=qa["CASE"], reference_number=qa["REFERENCE"])))
        return dates["handle"](route, role)

    context = browser.new_context(viewport=dict(width=320, height=640), reduced_motion="reduce", service_workers="block")
    context.route("**/*", handle)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(18000)
    page.goto(host + "/sign-in")
    page.locator("#email").fill(role + "@example.invalid")
    page.locator("#password").fill("Fixture-only-123")
    if role == "farmer":
        capture(page, "login-320")
    page.locator("#account-form [type=submit]").click()
    page.wait_for_url(host + "/" + role)
    page.locator(".case-link").first.wait_for()
    primary = page.locator(".mobile-work-actions")
    side = page.locator(".side-inner")
    trigger = page.locator(".glass-profile summary")
    shortcuts = page.locator(".glass-profile nav.profile-mobile-shortcuts")
    expected = {"/", "/knowledge", "/support", "/profile", "/advisories"}
    if role != "farmer":
        expected.add("/analytics")
    if role == "administrator":
        expected.update(["/administrator/audit", "/monitoring"])
    for width in [320, 360, 390, 768, 1024, 1440]:
        page.set_viewport_size(dict(width=width, height=640 if width == 320 else 844))
        assert not page.locator(".workspace-menu").count()
        assert side.is_visible() == (width > 1000) and primary.is_visible() == (width <= 1000)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
        if width > 1000:
            assert side.locator('a[aria-current=page]').get_attribute("href") == "/" + role
            launcher = page.locator("body > .bantay > .bantay-launcher")
            expect(launcher).to_be_visible()
            assert not side.locator(".bantay-launcher").count()
            assert launcher.evaluate("""el => {
                const b = el.getBoundingClientRect();
                return b.right <= innerWidth && b.bottom <= innerHeight &&
                    innerWidth - b.right < 32 && innerHeight - b.bottom < 32 &&
                    el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
            }"""), (role, width)
            if width == 1440:
                capture(page, role + "-desktop")
                launcher.click()
                expect(page.locator("#bantay-panel")).to_be_visible()
                page.keyboard.press("Escape")
                expect(page.locator("#bantay-panel")).to_be_hidden()
                expect(launcher).to_be_focused()
            continue
        links = primary.locator("a")
        assert links.count() == 5
        page.locator(".bantay-launcher img").wait_for()
        for lang in (["fil", "ceb", "en"] if width == 320 else ["en"]):
            page.evaluate("async l => (await import('/assets/i18n.js')).setLanguage(l)", lang)
            page.evaluate("document.fonts.ready")
            assert links.evaluate_all("""items=>items.every(el=>{
                const b=el.getBoundingClientRect();
                return b.height>=44 && b.width>=44 && b.bottom<=innerHeight &&
                  el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
            })"""), (role, width, lang)
            if lang != "en" and role == "farmer":
                capture(page, "home-" + lang)
        trigger.focus()
        trigger.press("Enter")
        expect(shortcuts).to_be_visible()
        assert set(shortcuts.locator("a").evaluate_all("els=>els.map(a=>a.getAttribute('href'))")) == expected
        page.keyboard.press("Tab")
        expect(shortcuts.locator("a").first).to_be_focused()
        if width == 320:
            capture(page, role + "-menu")
        page.keyboard.press("Escape")
        expect(trigger).to_be_focused()
        expect(shortcuts).to_be_hidden()
        trigger.click()
        page.mouse.click(3, 135)
        expect(shortcuts).to_be_hidden()
        trigger.click()
        page.locator("#site-sign-out").focus()
        page.keyboard.press("Tab")
        expect(shortcuts).to_be_hidden()
    print(role, "navigation passed", flush=True)
    page.set_viewport_size(dict(width=360, height=780))
    if role == "farmer":
        primary.locator('a[href="/farmer/report"]').click()
        page.locator("#crop").fill("Rice")
        for selector, value in [("#province_search", "Agusan del Norte"), ("#municipality_search", "Buenavista")]:
            page.locator(selector).fill(value)
            page.get_by_role("option", name=value, exact=True).click()
        page.locator("#barangay_name").fill("Ampayon")
        page.get_by_role("option", name="Use “Ampayon” for verification").click()
        page.locator("#step-next").click()
        page.locator("#description").fill("Brown spots on leaves along the edge of our rice field.")
        page.locator("#report-media-files").set_input_files(qa["APP"] / "public/assets/field.webp")
        page.locator("[data-picker] figure img").first.wait_for()
        page.locator("#step-next").scroll_into_view_if_needed()
        capture(page, "photo-360")
        page.locator("#step-next").click()
        expect(page.locator("#report-review")).to_contain_text("field.webp")
        page.locator("#step-next").click()
        page.locator("dialog [value=confirm]").click()
        expect(page.locator(".reference-slip")).to_contain_text(qa["REFERENCE"], timeout=15000)
        assert len(writes) == 1
        capture(page, "receipt-360")
    primary.locator(f'a[href="/{role}/reports"]').click()
    if role == "administrator":
        check_scrolling_list(page)
    page.locator("#search").fill(qa["REFERENCE"])
    page.locator("#search").press("Enter")
    page.locator(".filter-disclosure summary").click()
    page.locator("#status").select_option("Under Investigation")
    page.locator(".advanced-filters [type=submit]").click()
    query = parse_qs(urlsplit(page.url).query)
    assert query["q"] == [qa["REFERENCE"]] and query["status"] == ["Under Investigation"]
    expect(page.locator(".filter-disclosure summary")).to_be_focused()
    page.locator(".case-link").first.wait_for()
    expect(page.locator("#pager")).to_be_hidden()
    capture(page, role + "-filtered")
    page.locator(".filter-disclosure summary").click()
    page.locator("#clear-filters").click()
    expect(page.locator("#search")).to_be_focused()
    assert not urlsplit(page.url).query
    page.locator(".case-link").first.click()
    page.locator(".visit-link").click()
    expect(page.locator("#case-visit")).to_be_focused()
    form = page.locator(".date-request")
    expect(form).to_be_visible()
    if role == "farmer":
        form.locator("[data-preferred]").select_option("2027-01-05")
        form.locator("[data-date-action=request]").click()
        page.locator("dialog [value=confirm]").click()
        expect(form).to_contain_text("Requested date")
    elif role == "technician":
        for error in [409, None]:
            dates["flags"]["error"] = error
            accept = form.locator("[data-date-action=accept]")
            accept.scroll_into_view_if_needed()
            capture(page, "decision-360")
            accept.click()
            page.locator("dialog [value=confirm]").click()
            if error:
                expect(page.locator("[data-visit-feedback]")).to_contain_text("Feedback changed")
                page.locator("[data-feedback=refresh]").click()
        expect(form).to_contain_text("New deadline confirmed")
    else:
        expect(form.locator("[data-date-action]")).to_have_count(0)
    if role != "farmer":
        map_link = 'a[href="/monitoring"]'
        if role == "administrator":
            trigger.click()
            shortcuts.locator(map_link).click()
        else:
            primary.locator(map_link).click()
        page.locator("#map-stage.leaflet-container").wait_for()
        expect(page.locator("#map-crop")).to_be_hidden()
        page.locator(".regional-monitoring summary").click()
        page.locator("#map-crop").fill("Rice")
        page.locator(".monitoring-filters [type=submit]").click()
        expect(page.locator("#map-crop")).to_be_hidden()
        expect(page.locator("#map-filter-count")).to_have_text("(1)")

    primary.locator('a[href="/conversations"]').click()
    page.locator('.chat-filters [data-filter="reports"]').click()
    page.locator(".chat-row").filter(has_text=qa["REFERENCE"]).click()
    page.locator(".chat-entry textarea").fill("Please review the crop photo.")
    page.locator(".chat-send").click()
    expect(page.locator("[data-messages]")).to_contain_text("Please review the crop photo.")
    assert len(messages) == 1
    capture(page, role + "-message")
    page.locator(".chat-back").click()
    primary.locator('a[href="/notifications"]').click()
    page.locator("#inbox-scope").select_option("reports")
    page.locator("#notifications-feed [data-mark-read]").click()
    expect(page.locator("#notifications-feed [data-mark-unread]")).to_be_visible()
    expect(page.locator("#notifications-feed .pager")).to_have_count(0)
    page.locator("#notifications-feed a").click()
    page.locator("#case-report").wait_for()
    trigger.click()
    shortcuts.locator('a[href="/profile"]').click()
    for path in ('/privacy', '/terms'):
        expect(page.locator(f'.settings-grid a[href="{path}"]')).to_be_visible()
    page.locator('#profile-form [name="case_updates"]').uncheck()
    page.locator('#profile-form [type="submit"]').click()
    expect(page.locator("#settings-message")).to_contain_text("Your profile was saved")
    expect(page.locator('#profile-form [name="case_updates"]')).not_to_be_checked()
    assert not errors, errors
    print(role, "workflow passed", flush=True)
    context.close()


if __name__ == "__main__":
    with subprocess.Popen(["node", "src/server.js"], cwd=qa["APP"], env={**os.environ, "PORT": "3194"},
                          stdout=subprocess.DEVNULL) as server:
        try:
            for _ in range(100):
                try:
                    urlopen(host + "/healthz", timeout=1).close()
                    break
                except OSError:
                    sleep(.15)
            with sync_playwright() as pw:
                browser = pw.chromium.launch(executable_path=os.getenv("CROPWATCH_CHROMIUM", "/usr/bin/chromium"))
                for role in ["farmer", "administrator", "technician"]:
                    exercise(browser, role)
                assert dates["writes"] == ["request", "accept"] and dates["plan"]["due"] == "2027-01-05"
                browser.close()
        finally:
            server.terminate()
