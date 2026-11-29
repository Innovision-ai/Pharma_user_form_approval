"""Browser walk-through of the UAM Testing Observations sheet (Chrome via Playwright).

    python ui_test.py http://localhost:5174 out_dir
    python ui_test.py https://<deployed-frontend> out_dir

Creates test records (equipment, requests). Prints PASS/FAIL per sheet row and
saves a screenshot per section into out_dir.
"""
import os
import re
import sys
import time
import traceback
import uuid
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://localhost:5174"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else "ui_out")
OUT.mkdir(parents=True, exist_ok=True)
PW = "password123"
TAG = uuid.uuid4().hex[:5].upper()
DATE_RE = re.compile(r"\b\d{2}/\d{2}/\d{4}\b")
results: list[tuple[str, str, bool, str]] = []


def check(row, label, cond, detail=""):
    results.append((str(row), label, bool(cond), str(detail)[:200]))
    print(f"{'PASS' if cond else 'FAIL'}  row {row:<7} {label}" + ("" if cond else f"  -> {str(detail)[:200]}"), flush=True)


def shot(page: Page, name: str):
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=True)


def section(name):
    def wrap(fn):
        def run(*a, **k):
            try:
                fn(*a, **k)
            except Exception as exc:  # noqa: BLE001 - keep walking the other sections
                check("-", f"[{name}] crashed", False, f"{type(exc).__name__}: {exc}")
                traceback.print_exc()
                try:
                    shot(a[0], f"crash-{name}")
                except Exception:  # noqa: BLE001
                    pass
        return run
    return wrap


def login(page: Page, user: str, plant: str = "P1", modules: list[str] | None = None):
    """Username -> Password -> Plant -> Modules (all of the user's modules unless given)."""
    page.goto(f"{BASE}/login")
    page.evaluate("localStorage.clear()")
    page.goto(f"{BASE}/login")
    page.get_by_placeholder("Enter your username").wait_for(timeout=60000)
    page.get_by_placeholder("Enter your username").fill(user)
    page.get_by_placeholder("Enter your password").fill(PW)
    plant_select = page.locator("select").first
    expect(plant_select.locator(f"option[value='{plant}']")).to_have_count(1, timeout=15000)
    plant_select.select_option(plant)
    boxes = page.locator("input[name=modules]")
    boxes.first.wait_for(timeout=15000)
    for i in range(boxes.count()):
        box = boxes.nth(i)
        want = modules is None or box.get_attribute("value") in modules
        if box.is_checked() != want:
            box.click()
    page.get_by_role("button", name="Sign In").click()
    page.wait_for_url(lambda u: "/login" not in u, timeout=30000)
    try:
        page.wait_for_load_state("networkidle", timeout=30000)
    except Exception:  # noqa: BLE001 - live API can keep a request open; the shell is already loaded
        page.locator("aside nav").wait_for(timeout=30000)


def esign(page: Page, reason="UI test e-signature"):
    """Fill the open credentials (e-signature) dialog and confirm."""
    dlg = page.locator("div.fixed.inset-0").last
    dlg.get_by_placeholder("Enter your password").fill(PW)
    reason_box = dlg.get_by_placeholder("Reason / comment for this action")
    if reason_box.count():
        reason_box.fill(reason)
    dlg.locator("button").filter(has_text=re.compile(r"Confirm|Sign|Submit|Approve|Save|Verify|Reject|Send|Complete|Resubmit|Execute", re.I)).last.click()


def img_ok(page: Page, selector: str) -> bool:
    """Image is present and actually loaded (not a broken link)."""
    loc = page.locator(selector).first
    return loc.count() > 0 and page.evaluate("(el) => el.complete && el.naturalWidth > 0", loc.element_handle())


def toast_text(page: Page, expect_re: str = r".", timeout_s: float = 25) -> str:
    """Body text once `expect_re` appears (the live API can take a few seconds)."""
    end = time.time() + timeout_s
    text = ""
    while time.time() < end:
        page.wait_for_timeout(500)
        text = page.locator("body").inner_text()
        if re.search(expect_re, text):
            break
    return text


def wait_row(page: Page, contains: str, pattern: str, timeout_s: float = 25) -> str:
    """Text of the table row containing `contains` once it matches `pattern`."""
    end = time.time() + timeout_s
    text = ""
    while time.time() < end:
        rows = page.locator("main table tbody tr", has_text=contains)
        if rows.count():
            text = rows.first.inner_text()
            if re.search(pattern, text):
                break
        page.wait_for_timeout(500)
    return text


@section("login")
def t_login(page: Page):
    page.goto(f"{BASE}/login")
    page.get_by_placeholder("Enter your username").wait_for(timeout=60000)
    body = page.locator("body").inner_text()
    check(3, "login shows Username (not Employee ID)", "Username" in body and "Employee ID" not in body)
    check(4, "login footer 'Powered by Air Care Zone' + copyright", "Powered by" in body and "Air Care Zone" in body and "©" in body)
    bg = page.evaluate("getComputedStyle(document.querySelector('#root > div')).backgroundImage")
    check(2, "login background image", "login-bg.svg" in bg, bg)
    check("R3", "Qualizone logo on login page", img_ok(page, "img[src='/qualizone-logo.png']"))
    check("R3", "ACZ logo in 'Powered by' footer", img_ok(page, "footer img[src='/acz-logo.png']"))
    fav = page.evaluate("document.querySelector(\"link[rel='icon']\")?.getAttribute('href')")
    check("R3", "browser tab icon + title", fav == "/favicon.png" and "Qualizone" in page.title(), (fav, page.title()))
    page.get_by_placeholder("Enter your username").fill("EMP001")
    expect(page.locator("select").first.locator("option[value='P1']")).to_have_count(1, timeout=20000)
    opts = page.locator("select").first.locator("option").all_inner_texts()
    check(24, "plant dropdown lists the user's plants", "P1" in opts and "P2" in opts, opts)
    shot(page, "01-login")
    # a single-plant user only gets their own plant (HOD001 is P1 only)
    page.get_by_placeholder("Enter your username").fill("HOD001")
    page.wait_for_timeout(500)
    # wait until EMP001's plants (P1 + P2) are replaced by HOD001's
    expect(page.locator("select").first.locator("option[value='P2']")).to_have_count(0, timeout=20000)
    expect(page.locator("select").first.locator("option", has_text="Checking")).to_have_count(0, timeout=20000)
    opts = page.locator("select").first.locator("option").all_inner_texts()
    check(24, "plant list restricted to the user's plants", opts == ["P1"], opts)
    check("LOGIN", "single plant selected automatically", page.locator("select").first.input_value() == "P1")

    # UI requirements: Username -> Password -> Plant -> Modules -> Sign in, no phone
    page.goto(f"{BASE}/login")
    page.get_by_placeholder("Enter your username").wait_for(timeout=60000)
    labels = [t.strip() for t in page.locator("form label, form legend").all_inner_texts() if t.strip()]
    order = [l for l in labels if l in ("Username", "Password", "Plant", "Modules")]
    check("LOGIN", "field order Username, Password, Plant, Modules", order == ["Username", "Password", "Plant", "Modules"], labels)
    check("LOGIN", "no phone number field", "phone" not in page.locator("form").inner_text().lower()
          and page.locator("input[type=tel]").count() == 0)
    page.get_by_placeholder("Enter your username").fill("EMP001")
    page.get_by_placeholder("Enter your password").fill(PW)
    boxes = page.locator("input[name=modules]")
    boxes.first.wait_for(timeout=20000)
    mods = page.locator("form fieldset").inner_text()
    check("LOGIN", "only the user's authorised modules listed",
          boxes.count() == 3 and "GxP IT" not in mods and "Reports" not in mods, mods)
    expect(page.locator("select").first.locator("option[value='P1']")).to_have_count(1, timeout=20000)
    page.locator("select").first.select_option("P1")
    page.get_by_role("button", name="Select all").click()
    check("LOGIN", "Select all ticks every module", all(boxes.nth(i).is_checked() for i in range(boxes.count())))
    page.get_by_role("button", name="Clear all").click()
    check("LOGIN", "sign-in blocked with no module selected",
          page.get_by_role("button", name="Sign In").is_disabled() and "Select at least one module" in page.locator("form").inner_text())
    shot(page, "01b-login-modules")


@section("shell")
def t_shell(page: Page):
    # Only the selected module is open; direct URLs to other modules are denied
    login(page, "EMP001", "P1", ["user_requests"])
    sw = page.locator("[data-testid=module-switcher]")
    check("MOD", "switcher stays usable when only one module was ticked (role allows more)", not sw.is_disabled())
    sw.click()
    listed = [t.strip() for t in page.locator("[data-testid=module-menu] [role=option]").all_inner_texts()]
    check("MOD", "dropdown lists every module the role allows, opened or not",
          any("User Request Management" in t for t in listed) and any("Master Management" in t for t in listed)
          and any("Folder Request Management" in t for t in listed) and not any("GxP" in t for t in listed), listed)
    page.keyboard.press("Escape")
    page.locator("header button[aria-haspopup='menu']").click()
    prof = page.locator("[data-testid=profile-modules]").inner_text()
    check("MOD", "profile menu has the same Switch module list", "Master Management" in prof and "Folder Request Management" in prof, prof)
    page.keyboard.press("Escape")
    page.mouse.click(700, 500)
    # Open another module from the profile menu, with no new sign-in
    token_before = page.evaluate("localStorage.getItem('pharma-jwt-token')")
    page.locator("header button[aria-haspopup='menu']").click()
    page.locator("[data-testid=profile-module-master]").click()
    page.wait_for_timeout(1200)
    nav_master = [t.strip() for t in page.locator("aside nav a").all_inner_texts() if t.strip()]
    check("MOD", "profile menu opens an unopened module without signing in again",
          "Asset Request" in nav_master and "/login" not in page.url and "Master Management" in page.locator("header").inner_text(), nav_master)
    check("MOD", "session token is renewed for the new module", page.evaluate("localStorage.getItem('pharma-jwt-token')") != token_before)
    page.goto(f"{BASE}/asset-requests")
    page.wait_for_load_state("networkidle")
    check("MOD", "the newly opened module's pages now load", "Module not open" not in page.locator("main").inner_text())
    # Top-bar dropdown opens another one
    page.locator("[data-testid=module-switcher]").click()
    page.locator("[data-testid=switch-module-folder_requests]").click()
    page.wait_for_timeout(1200)
    check("MOD", "top-bar dropdown opens another module",
          "Raise Folder / Project Request" in page.locator("aside nav").inner_text() and "/login" not in page.url)
    # A module the role allows but that is not open: the page offers to open it
    login(page, "EMP001", "P1", ["user_requests"])
    page.goto(f"{BASE}/asset-requests")
    page.wait_for_load_state("networkidle")
    gate = page.locator("main").inner_text()
    check("MOD", "direct URL of an unopened module offers to open it", "Module not open" in gate and page.locator("[data-testid=open-module-btn]").count() == 1, gate[:200])
    page.locator("[data-testid=open-module-btn]").click()
    page.wait_for_timeout(1500)
    check("MOD", "Open button opens the module and shows the page", "Module not open" not in page.locator("main").inner_text())
    # A module the role cannot open is not offered
    page.goto(f"{BASE}/vault")
    page.wait_for_load_state("networkidle")
    gate = page.locator("main").inner_text()
    check("MOD", "a module the role cannot open is not offered", "Module not open" in gate and page.locator("[data-testid=open-module-btn]").count() == 0, gate[:200])

    login(page, "ADM001", "P1")
    body = page.locator("body").inner_text()
    check(8, "no Reset Demo Data button", "Reset Demo Data" not in body)

    def nav_items():
        return [t.strip() for t in page.locator("aside nav a").all_inner_texts() if t.strip()]

    expected = {
        "User Request Management": ["Dashboard", "Create Request", "Deactivate All My Access", "Audit Trail", "Notifications"],
        "Folder Request Management": ["Dashboard", "Raise Folder / Project Request", "Audit Trail", "Notifications"],
        "Master Management": ["Dashboard", "Equipment Master", "Asset Request", "Audit Trail", "Notifications"],
        "GxP IT Operations": ["Qualizone User Management", "Preventive Maintenance", "Periodic Review", "Backup",
                              "Password Vault", "Audit Trail", "Notifications"],
        "Reports": ["Dashboard", "Inventory Report", "Active / Inactive User Report", "Audit Trail", "Notifications"],
    }
    nav = nav_items()
    check(9, "User Request Management menu (Create Request merged)", nav == expected["User Request Management"], nav)
    switcher = page.locator("[data-testid=module-switcher]")
    for label, items in list(expected.items())[1:]:
        switcher.click()
        page.get_by_role("option", name=label).click()
        page.wait_for_timeout(800)
        nav = nav_items()
        header = page.locator("header").inner_text()
        check("MOD", f"switch to {label} without logout: menu + header", nav == items and label in header and "/login" not in page.url, nav)
    shot(page, "02a-module-reports")
    switcher.click()
    page.get_by_role("option", name="User Request Management").click()
    page.wait_for_timeout(500)
    nav = nav_items()
    check("R3", "Qualizone logo in sidebar", img_ok(page, "aside img[src='/qualizone-icon.png']"))
    check(26, "Approver Master removed from menu", "Approver Master" not in nav)
    check(24, "selected plant shown in header", "Plant P1" in body)
    # search (row 4)
    page.keyboard.press("Control+k")
    page.get_by_placeholder("Search pages, equipment, request numbers...").fill("Backup")
    page.wait_for_timeout(500)
    hit = page.locator("button", has_text=re.compile(r"Backup")).last
    check(5, "header search finds pages", hit.count() > 0)
    hit.click()
    page.wait_for_url(re.compile(r".*/backup-schedule"))
    check(5, "search result navigates", "/backup-schedule" in page.url, page.url)
    # user menu (row 5) + about (row 6)
    page.locator("header button[aria-haspopup='menu']").click()
    menu = page.locator("[role='menu']").inner_text()
    check(6, "down arrow opens user menu", "About" in menu and "Sign out" in menu and "Change password" in menu, menu)
    shot(page, "02-user-menu")
    page.get_by_role("menuitem", name="About").click()
    page.wait_for_url(re.compile(r".*/about"))
    about = page.locator("main").inner_text()
    check(7, "About page", "VERSION" in about.upper() and "Air Care Zone" in about, about[:120])
    shot(page, "03-about")


@section("equipment")
def t_equipment(page: Page):
    page.goto(f"{BASE}/equipment")
    page.wait_for_load_state("networkidle")
    body = page.locator("main").inner_text()
    check(10, "subtitle without 'validated'", "Register assets and define the roles" in body and "validated assets" not in body)
    heads = page.locator("main table thead th").all_inner_texts()
    heads = [h.strip() for h in heads]
    check(14, "'Validation Status' column", "VALIDATION STATUS" in [h.upper() for h in heads], heads)
    check(15, "'Periodic Review Freq.' column", any("PERIODIC REVIEW FREQ" in h.upper() for h in heads), heads)
    check(24, "plant filter", page.locator("select[aria-label='Plant filter']").count() == 1)
    check(13, "system type filter", page.locator("select[aria-label='System type filter']").count() == 1)
    page.locator("select[aria-label='System type filter']").select_option("Software")
    page.wait_for_timeout(300)
    types = page.locator("main table tbody tr").count()
    check(13, "system type filter applies", types >= 1)
    page.locator("select[aria-label='System type filter']").select_option("")
    page.get_by_role("button", name="Columns").click()
    # the pop-up must be on top of the table (it used to open behind it)
    on_top = page.evaluate("""() => {
        const label = [...document.querySelectorAll('label')].find(l => l.textContent.trim() === 'Computer System ID');
        const r = label.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return label.contains(hit);
    }""")
    check("R2", "Columns pop-up opens above the table", on_top)
    picker = page.locator("label").filter(has_text=re.compile("^(Hostname|IP Address)$")).count()
    check(104, "hostname / IP available as equipment columns", picker == 2, picker)
    page.get_by_label("Computer System ID").check()
    page.wait_for_timeout(300)
    heads2 = [h.strip().upper() for h in page.locator("main table thead th").all_inner_texts()]
    check(11, "column picker adds a column", "COMPUTER SYSTEM ID" in heads2, heads2)
    page.keyboard.press("Escape")
    page.mouse.click(5, 5)
    codes = page.locator("main table tbody tr td:first-child").all_inner_texts()
    shot(page, "04-equipment")

    page.get_by_role("button", name="Add equipment").click()
    drawer = page.locator("div.fixed.inset-0").last
    labels = [l.strip() for l in drawer.locator("span.uppercase").all_inner_texts()]
    order = [re.sub(r"^\d+\.\s*", "", l).rstrip(" *").upper() for l in labels if re.match(r"^\d+\.", l)]
    expected = ["EQUIPMENT NAME", "TYPE", "PLANT", "APPLICATION NAME", "COMPUTER SYSTEM ID", "HOSTNAME", "IP ADDRESS",
                "INSTRUMENT / EQUIPMENT / CONNECTED INSTRUMENT IDS", "MAKE", "MODEL", "SYSTEM TYPE", "GAMP CATEGORY",
                "USP CLASSIFICATION", "ALLOWED ROLES", "DEPARTMENT", "VALIDATION STATUS", "VALIDATION COMPLETION DATE",
                "INITIAL VALIDATION DATE", "LATEST VALIDATION DATE", "PERIODIC REVIEW FREQ. (MONTHS)", "INCLUDE IN BACKUP", "REMARKS"]
    check(19, "new equipment fields in order (incl. hostname / IP)", order == expected, order)
    gamp = drawer.locator("select").nth(3).locator("option").all_inner_texts()
    check(42, "GAMP options 1,3,4,5 only", gamp == ["Category 1", "Category 3", "Category 4", "Category 5"], gamp)
    inputs = drawer.locator("input:not([type=checkbox])")
    inputs.nth(0).fill(f"UI Test HPLC {TAG}")                      # name
    drawer.locator("select").first.select_option("Instrument")       # type
    drawer.locator("input").nth(2).fill(f"CS-UI-{TAG}")             # computer system id (after app name)
    drawer.get_by_placeholder("e.g. HPLC-QC-01").fill(f"hplc-ui-{TAG.lower()}")
    drawer.get_by_placeholder("e.g. 10.20.1.15").fill("10.20.1.99")
    drawer.get_by_placeholder("Type a role (e.g. Analyst) and press Enter").fill("Analyst")
    drawer.get_by_placeholder("Type a role (e.g. Analyst) and press Enter").press("Enter")
    dept = drawer.locator("select").filter(has=page.locator("option", has_text="Select department"))
    check(20, "allowed roles typed as free text", drawer.locator("text=Analyst").count() >= 1)
    check(33, "department is a dropdown", dept.count() == 1)
    dept.select_option("R&D")
    drawer.locator("input[type=date]").first.fill("2026-10-18")
    drawer.locator("select").filter(has=page.locator("option", has_text="Under Validation")).select_option("validated")
    drawer.get_by_role("button", name="Save").click()
    msg = toast_text(page, r"only be set to 'Validated'")
    check(25, "saving as Validated before approval is refused", "only be set to 'Validated'" in msg, msg[-300:])
    drawer.locator("select").filter(has=page.locator("option", has_text="Under Validation")).select_option("under_validation")
    drawer.get_by_role("button", name="Save").click()
    msg = toast_text(page, r"Equipment \d{4} saved|rror|ailed")
    m = re.search(r"Equipment (\d{4}) saved", msg)
    check(12, "new equipment gets a numeric code", m is not None, msg[-300:])
    check(21, "save works (no 'Failed to fetch')", "Failed to fetch" not in msg)
    check("R2", "save message has no automatic asset request", bool(m) and re.search(r"Equipment \d{4} saved\.?$", msg.strip().splitlines()[-1]) is not None, msg[-200:])
    globals()["NEW_CODE"] = m.group(1) if m else None
    shot(page, "05-equipment-created")

    # confirm pop-up before retire (row 15)
    row = page.locator("main table tbody tr", has_text=f"UI Test HPLC {TAG}")
    row.get_by_role("button", name=re.compile("Retire")).click()
    dlg = page.locator("div.fixed.inset-0").last.inner_text()
    check(16, "confirmation pop-up before retire", "Do you want to retire the equipment" in dlg, dlg[:150])
    page.get_by_role("button", name="Cancel").click()

    # audit old/new (rows 16, 21)
    page.goto(f"{BASE}/audit")
    page.wait_for_load_state("networkidle")
    heads = [h.strip().upper() for h in page.locator("main table thead th").all_inner_texts()]
    check(17, "audit trail has Old Value / New Value", "OLD VALUE" in heads and "NEW VALUE" in heads, heads)
    first_ts = page.locator("main table tbody tr td").first.inner_text()
    box = page.evaluate("""() => {
        const t = document.querySelector('main table');
        const wrap = t.parentElement;
        const r = wrap.getBoundingClientRect();
        return { bottom: r.bottom, vh: window.innerHeight, scrolls: wrap.scrollWidth > wrap.clientWidth, overflow: getComputedStyle(wrap).overflowY };
    }""")
    check("R2", "audit table scrolls inside the screen (horizontal bar visible)", box["bottom"] <= box["vh"] + 1 and box["overflow"] == "auto", box)
    check(18, "audit timestamp DD/MM/YYYY HH:mm (24h)", re.match(r"^\d{2}/\d{2}/\d{4} \d{2}:\d{2}$", first_ts.strip()) is not None, first_ts)
    shot(page, "06-audit")


@section("users")
def t_users(page: Page):
    page.goto(f"{BASE}/users")
    page.wait_for_load_state("networkidle")
    body = page.locator("main").inner_text()
    check(30, "total users displayed", re.search(r"Total users: \d+", body) is not None)
    check(29, "user search box", page.get_by_placeholder(re.compile("Search by name")).count() == 1)
    page.get_by_placeholder(re.compile("Search by name")).fill("HOD")
    page.wait_for_timeout(300)
    names = page.locator("main table tbody tr td:first-child").all_inner_texts()
    check(29, "search filters users", names and all("HOD" in n for n in names), names)
    page.get_by_placeholder(re.compile("Search by name")).fill("")
    check(28, "import from AD / ERP option", page.get_by_role("button", name=re.compile("Import from AD")).count() == 1)
    page.get_by_role("button", name=re.compile("Add local user")).click()
    box = page.locator("div.fixed.inset-0 div.rounded-2xl").last.bounding_box()
    vh = page.viewport_size["height"]
    check(32, "add user pop-up centred and fully visible", box and box["y"] >= 0 and box["y"] + box["height"] <= vh, box)
    dlg = page.locator("div.fixed.inset-0").last
    roles = dlg.locator("select").last.locator("option").all_inner_texts()
    check(31, "roles: Initiator, Reviewer, QA Approver, IT Executor, Inventory Requestor (IT removed)",
          roles == ["Initiator", "Reviewer", "QA Approver", "IT Executor", "Inventory Requestor"], roles)
    check(38, "password field on user creation", dlg.locator("input[type=password]").count() == 1)
    labels = [l.upper() for l in dlg.locator("span.uppercase").all_inner_texts()]
    check(33, "plant chosen before department", labels.index("PRIMARY PLANT *") < labels.index("DEPARTMENT *"), labels)
    shot(page, "07-add-user")
    page.keyboard.press("Escape")
    dlg.get_by_role("button", name="Cancel").click()
    body = page.locator("main").inner_text()
    check("R2", "active / inactive user list can be printed and exported", "Print list" in body and "Export list" in body)
    page.locator("main select").nth(2).select_option("false")
    page.wait_for_timeout(1500)
    page.emulate_media(media="print")
    title = page.locator(".print-header").first.inner_text()
    check("R2", "user list report titled by status", "Inactive User List" in title, title)
    page.emulate_media(media="screen")
    page.locator("main select").nth(2).select_option("")
    page.wait_for_timeout(1500)
    row = page.locator("main table tbody tr", has_text="ADM001").first
    check("R2", "View button on each user", row.get_by_role("button", name="View").count() == 1)
    row.get_by_role("button", name="View").click()
    page.wait_for_timeout(1500)
    view = page.locator("div.fixed.inset-0").last.inner_text()
    check("R2", "user view shows on how many equipment the ID exists", "User ID created on" in view, view[:200])
    page.locator("div.fixed.inset-0").last.get_by_role("button", name="Close", exact=True).last.click()


@section("inventory")
def t_inventory(page: Page):
    page.goto(f"{BASE}/inventory")
    page.wait_for_load_state("networkidle")
    body = page.locator("main").inner_text()
    check(36, "print / export PDF available, CSV export removed", "Export PDF" in body and "Print" in body and "Export CSV" not in body)
    sys_types = page.locator("select").nth(2).locator("option").all_inner_texts()
    check(35, "inventory filter by System Type", "All System Types" in sys_types, sys_types)
    check(40, "column selection in header", page.get_by_role("button", name="Columns").count() == 1)
    page.emulate_media(media="print")
    hdr = page.locator(".print-header").first
    check(37, "print header: logos, report name, format no.", hdr.is_visible() and "Format No" in hdr.inner_text(), hdr.inner_text() if hdr.count() else "")
    check(87, "report header has company, product and client logo slots",
          page.locator(".print-header img").count() >= 2, page.locator(".print-header img").count())
    check("R3", "ACZ company logo in printed report header", img_ok(page, ".print-header img[src='/acz-logo.png']"))
    ftr = page.locator(".print-footer").first.inner_text()
    check(37, "print footer: printed by + date/time", "Printed by" in ftr and DATE_RE.search(ftr) is not None, ftr)
    shot(page, "08-inventory-print")
    page.emulate_media(media="screen")
    check(43, "Active / Retired wording", "Retired" in body and "Inactive" not in body)


@section("pm")
def t_pm(page: Page):
    page.goto(f"{BASE}/preventive-maintenance")
    page.wait_for_load_state("networkidle")
    heads = [h.strip().upper() for h in page.locator("main table thead th").all_inner_texts()]
    check(50, "PM shows 'Computer System ID'", "COMPUTER SYSTEM ID" in heads, heads)
    code = globals().get("NEW_CODE")
    check(19, "equipment with Computer System ID is on PM list", code and page.locator("main table tbody tr", has_text=code).count() == 1, code)
    # add additional system (row 52)
    page.get_by_role("button", name=re.compile("Add system")).click()
    dlg = page.locator("div.fixed.inset-0").last
    dlg.locator("input").nth(0).fill(f"File Server {TAG}")
    dlg.locator("input").nth(1).fill("SRV-01")
    dlg.locator("input").nth(2).fill("CS-SRV-01")
    dlg.get_by_role("button", name=re.compile("Add|Save")).last.click()
    added = wait_row(page, f"File Server {TAG}", "Additional")
    row = page.locator("main table tbody tr", has_text=f"File Server {TAG}")
    check(52, "additional system added to PM list", row.count() == 1, added)
    # mark done with e-signature (rows 53, 64)
    row.get_by_role("button", name=re.compile("^Update$")).click()
    form = page.locator("div.fixed.inset-0").last
    check(64, "mark-done form visible (not hidden behind dialog)", form.locator("input[type=date]").first.is_visible())
    form.get_by_role("button", name=re.compile("Save|Continue|Next")).last.click()
    page.wait_for_timeout(400)
    cred = page.locator("div.fixed.inset-0").last.inner_text()
    check(64, "update asks for user ID and password", "USER ID" in cred.upper() and "PASSWORD" in cred.upper(), cred[:150])
    esign(page)
    done = wait_row(page, f"File Server {TAG}", DATE_RE.pattern)
    row = page.locator("main table tbody tr", has_text=f"File Server {TAG}")
    check(52, "additional system marked done", DATE_RE.search(done) is not None, done)
    row.get_by_role("button", name=re.compile("History")).click()
    page.wait_for_timeout(2500)
    hist = page.locator("div.fixed.inset-0").last.inner_text()
    check(55, "PM history shows activity", DATE_RE.search(hist) is not None, hist[:200])
    shot(page, "09-pm-history")
    page.locator("div.fixed.inset-0").last.get_by_role("button", name="Close", exact=True).last.click()
    page.wait_for_timeout(300)
    page.locator("main").get_by_role("button", name=re.compile("Planner")).first.click()
    page.wait_for_timeout(1500)
    plan = page.locator("div.fixed.inset-0").last.inner_text()
    check(51, "PM planner monthly / yearly", "MONTH" in plan.upper() and "YEAR" in plan.upper(), plan[:150])
    check(54, "planner can be printed", "Print" in plan)
    shot(page, "10-pm-planner")


@section("backup")
def t_backup(page: Page):
    page.goto(f"{BASE}/backup-schedule")
    page.wait_for_load_state("networkidle")
    body = page.locator("main").inner_text()
    check(56, "no last / next backup fields", "Last backup" not in body and "Next backup" not in body and "LAST BACKUP" not in body.upper())
    check(61, "backup search", page.get_by_placeholder(re.compile("Search")).count() >= 1)
    check(60, "backup filters type + department", page.locator("main select").count() >= 2)
    check(59, "backup report download", "Export" in body)
    # first row that can be updated (retired systems are listed without an Update button)
    row = page.locator("main table tbody tr").filter(has=page.get_by_role("button", name=re.compile("^Update$"))).first
    bk_code = row.locator("td").first.inner_text().strip()
    row.get_by_role("button", name=re.compile("^Update$")).click()
    form = page.locator("div.fixed.inset-0").last
    freq = form.locator("input[type=number]").first
    check(57, "backup frequency editable", freq.is_visible() and freq.is_editable())
    path = form.get_by_placeholder(re.compile("Backup", re.I))
    check(58, "backup path field", path.count() >= 1)
    freq.fill("14")
    path.first.fill(r"D:\Backups\UI")
    form.get_by_role("button", name=re.compile("Save|Continue|Next")).last.click()
    page.wait_for_timeout(300)
    esign(page)
    row_text = wait_row(page, bk_code, r"Backups")
    check(58, "backup path + frequency saved", "D:\\Backups\\UI" in row_text and "14" in row_text, row_text)
    check(98, "backup frequency shown in hours", re.search(r"(?i)14\s*h", row_text) is not None, row_text)
    shot(page, "11-backup")


@section("periodic")
def t_periodic(page: Page):
    page.goto(f"{BASE}/periodic-review")
    page.wait_for_load_state("networkidle")
    body = page.locator("main").inner_text()
    check(65, "under-validation systems not listed", "UV Spectrophotometer" not in body)
    check(68, "periodic review filters type + department", page.locator("main select").count() >= 2)
    check(67, "periodic review report download", "Export" in body)
    # first row that can be updated (retired systems are listed without an Update button)
    row = page.locator("main table tbody tr").filter(has=page.get_by_role("button", name=re.compile("^Update$"))).first
    pr_code = row.locator("td").first.inner_text().strip()
    row.get_by_role("button", name=re.compile("^Update$")).click()
    page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("Save|Continue|Next")).last.click()
    page.wait_for_timeout(300)
    esign(page)
    pr_text = wait_row(page, pr_code, DATE_RE.pattern)
    check(70, "periodic review updated with e-signature", DATE_RE.search(pr_text) is not None, pr_text)
    page.locator("main").get_by_role("button", name=re.compile("Planner")).first.click()
    page.wait_for_timeout(1500)
    plan = page.locator("div.fixed.inset-0").last.inner_text()
    check(69, "periodic review planner monthly / yearly", "MONTH" in plan.upper() and "YEAR" in plan.upper(), plan[:200])
    check(66, "planner printable", "Print" in plan)
    page.keyboard.press("Escape")
    if page.locator("div.fixed.inset-0").count():
        page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("Close")).last.click()
    page.wait_for_timeout(800)
    all_hist = page.locator("main").get_by_role("button", name=re.compile("History"))
    mine = page.locator("main table tbody tr", has_text=pr_code).get_by_role("button", name=re.compile("History"))
    hist_btn = mine.first if mine.count() else all_hist.first
    check(97, "periodic review history button", all_hist.count() >= 1, f"pr_code={pr_code!r} all={all_hist.count()} mine={mine.count()} modals={page.locator('div.fixed.inset-0').count()}")
    if hist_btn.count():
        hist_btn.click()
        page.wait_for_timeout(2500)
        htxt = page.locator("div.fixed.inset-0").last.inner_text()
        check(97, "periodic review history shows the review", DATE_RE.search(htxt) is not None, htxt[:200])
        page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("Close")).last.click()
    shot(page, "12-periodic")


def reset_own_authenticator(page: Page):
    """Admin resets ADM001's authenticator from User Management (left over from an earlier run)."""
    page.goto(f"{BASE}/users")
    page.wait_for_load_state("networkidle")
    row = page.locator("main table tbody tr", has_text="ADM001").first
    row.get_by_role("button", name=re.compile("Reset authenticator", re.I)).click()
    page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("Reset|Confirm|Yes", re.I)).last.click()
    page.wait_for_timeout(1500)


@section("vault")
def t_vault(page: Page):
    page.goto(f"{BASE}/vault")
    page.wait_for_load_state("networkidle")
    if page.locator("main table").count() == 0:
        pass
    # equipment is selected from Equipment Master, not typed in
    page.get_by_role("button", name=re.compile("Add entry")).click()
    sel = page.locator("select[aria-label='Equipment']")
    sel.locator("option").nth(1).wait_for(state="attached", timeout=20000)
    opts = sel.locator("option").all_inner_texts()
    check("R3", "vault entry: equipment chosen from a dropdown", len(opts) > 1 and page.get_by_placeholder("EQ-001").count() == 0, opts[:4])
    choice = sel.locator("option").nth(1).get_attribute("value")
    sel.select_option(choice)
    page.locator("main input[type=password]").first.fill("Secret#1")
    page.get_by_role("button", name=re.compile("Save entry")).click()
    saved = wait_row(page, choice, r".")
    check("R3", "vault entry saved with selected equipment code and name", choice in saved and "·" not in saved, saved)
    heads = [h.strip().upper() for h in page.locator("main table thead th").all_inner_texts()]
    check(47, "'Created / Last Updated Date' column", any("CREATED" in h and "LAST UPDATED" in h for h in heads), heads)
    check(49, "vault search box", page.get_by_placeholder(re.compile("Search")).count() >= 1)
    body = page.locator("main").inner_text()
    check(46, "vault notifies 10 days before expiry", "10 days" in body)

    # Google Authenticator: masked list, 6-digit verification, timed reveal
    import pyotp
    row = page.locator("main table tbody tr", has_text=choice).first
    check("VAULT", "password masked in the list", "Secret#1" not in page.locator("main").inner_text() and "••••" in row.inner_text())
    if page.locator("[data-testid=totp-setup]").count() == 0:
        reset_own_authenticator(page)
        page.goto(f"{BASE}/vault")
        page.wait_for_load_state("networkidle")
    card = page.locator("[data-testid=totp-setup]")
    card.get_by_role("button", name=re.compile("Set up Google Authenticator")).click()
    page.locator("[data-testid=totp-qr] svg").wait_for(timeout=20000)
    secret = page.locator("[data-testid=totp-secret]").inner_text().replace(" ", "")
    check("VAULT", "setup shows QR code and manual key", len(secret) >= 16, secret)
    shot(page, "12b-vault-setup")
    totp = pyotp.TOTP(secret)
    card.locator("[data-testid=totp-code-input]").fill(totp.now())
    card.locator("[data-testid=totp-verify]").click()
    expect(page.locator("[data-testid=totp-setup]")).to_have_count(0, timeout=20000)
    vid_btn = page.locator("main table tbody tr", has_text=choice).first.locator("[data-testid^=vault-view-]")
    vid = vid_btn.get_attribute("data-testid").rsplit("-", 1)[-1]
    vid_btn.click()
    dlg = page.locator("div.fixed.inset-0").last
    code_in = dlg.locator("[data-testid=totp-code-input]")
    code_in.fill("12345")
    check("VAULT", "Verify disabled until 6 digits", dlg.locator("[data-testid=totp-verify]").is_disabled())
    import time as _t
    _t.sleep(max(0, 30 - (_t.time() % 30)) + 1)  # fresh step: the setup code cannot be reused
    code_in.fill(totp.now())
    dlg.locator("[data-testid=totp-verify]").click()
    revealed = page.locator(f"[data-testid=vault-revealed-{vid}]")
    revealed.wait_for(timeout=20000)
    check("VAULT", "password revealed after authenticator code", "Secret#1" in revealed.inner_text(), revealed.inner_text())
    check("VAULT", "reveal countdown shown", page.locator("[data-testid=reveal-countdown]").count() >= 1)
    shot(page, "12c-vault-revealed")
    expect(page.locator(f"[data-testid=vault-revealed-{vid}]")).to_have_count(0, timeout=45000)
    check("VAULT", "password re-masked after the time limit", "Secret#1" not in page.locator("body").inner_text())


@section("ui-requirements")
def t_ui_requirements(page: Page):
    """Dashboard, one-row filters, scrolling tables, Active / Inactive user report."""
    login(page, "ADM001", "P1")
    page.goto(f"{BASE}/dashboard")
    page.wait_for_load_state("networkidle")
    page.locator("[data-testid=pending-review-table]").wait_for(timeout=30000)
    body = page.locator("main").inner_text()
    removed = ["Pending Reviewer", "Pending QA Approver", "Pending IT", "Access Completed", "Legacy Access Requests"]
    check("D-01", "removed KPI cards are gone", not any(r in body for r in removed), [r for r in removed if r in body])
    check("D-02", "'No. of Equipment Accessed' metric", "NO. OF EQUIPMENT ACCESSED" in body.upper() and "MY EQUIPMENT" not in body.upper())
    pend = page.locator("[data-testid=pending-review-table]").inner_text()
    heads_ok = all(h.upper() in pend.upper() for h in ("Request No", "Action", "Pending Stage", "Created"))
    check("D-03", "pending review table with stage columns",
          heads_ok or "No requests are currently pending review." in pend, pend[:200])
    shot(page, "18-dashboard")

    for path, name in (("/inventory", "Inventory"), ("/users", "User Management")):
        page.goto(f"{BASE}{path}")
        page.wait_for_load_state("networkidle")
        row = page.locator("[data-testid=filters-row]").first
        row.wait_for(timeout=20000)
        boxes = [row.locator(sel).first.bounding_box() for sel in ("input", "select")] + [row.locator("select").last.bounding_box()]
        tops = {round(b["y"]) for b in boxes if b}
        check("R-02/04", f"{name} filters in one row with Reset",
              len(tops) == 1 and row.get_by_role("button", name=re.compile("Reset")).count() == 1, tops)
    users_txt = page.locator("main").inner_text()
    check("R-04", "user status distinguishes Active / Active - Locked / Inactive",
          page.locator("[data-testid=filters-row] select option", has_text=re.compile("Locked")).count() >= 1, users_txt[:100])
    shot(page, "19-users-filters")

    page.goto(f"{BASE}/equipment")
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(1500)
    scroll = page.evaluate("""() => [...document.querySelectorAll('[data-testid=equipment-table] *')]
        .some(el => el.scrollWidth > el.clientWidth + 5 && ['auto','scroll'].includes(getComputedStyle(el).overflowX))""")
    check("R-01", "Equipment Master table scrolls horizontally", scroll)

    page.goto(f"{BASE}/reports/user-status")
    page.wait_for_load_state("networkidle")
    rep = page.locator("[data-testid=user-status-report]")
    rep.wait_for(timeout=20000)
    page.locator("[data-testid=report-section]").first.wait_for(timeout=30000)
    with_users = page.locator("[data-testid=report-section]", has=page.locator("table"))
    sec = (with_users.first if with_users.count() else page.locator("[data-testid=report-section]").first).inner_text().upper()
    check("R-05", "report columns Sr. No, full name, user ID, role, status",
          all(c.upper() in sec for c in ("Sr. No", "User Full Name", "User ID on System", "User Role on System", "User Status on System")), sec[:300])
    shot(page, "20-user-status-report")


@section("requests")
def t_requests(page: Page):
    code = globals().get("NEW_CODE")
    # The new equipment is in R&D (EMP001's department)
    login(page, "EMP001", "P1")
    page.goto(f"{BASE}/uam/requests")
    page.wait_for_load_state("networkidle")
    main = page.locator("main")
    # Q-01: list anchors the page, Create Request above it
    check("Q-01", "request list with Create Request button",
          (main.locator("table").count() >= 1 or "No requests found." in main.inner_text())
          and page.locator("[data-testid=create-request-btn]").count() == 1)
    page.locator("[data-testid=create-request-btn]").click()
    # Q-02: Self / Others tabs, Self default
    page.locator("[data-testid=request-tab-self]").wait_for(timeout=15000)
    check("Q-02", "Self / Others tabs, Self selected by default",
          page.locator("[data-testid=request-tab-self]").get_attribute("aria-selected") == "true"
          and page.locator("[data-testid=request-tab-others]").count() == 1)
    # Q-03: action first
    first_select = main.locator("select").first
    check("Q-03", "Action is the first field", first_select.get_attribute("aria-label") == "Action")
    tmpl = main.locator("select[aria-label=Template] option").all_inner_texts()
    check("Q-06", "folder template moved to Folder Request Management", not any("Folder" in t for t in tmpl), tmpl)
    action = main.locator("[data-testid=field-action]")
    # Q-04: Self + Modify lists only equipment where the user holds an ID (none yet on the new one)
    action.select_option("MODIFY")
    page.wait_for_timeout(4000)
    eq_opts = main.locator("select[aria-label=Equipment] option").evaluate_all("els => els.map(e => e.value)") \
        if main.locator("select[aria-label=Equipment]").count() else []
    check("Q-04", "Modify lists only equipment with existing access", code not in eq_opts, eq_opts[:5])
    action.select_option("CREATE")
    eq_select = main.locator("select[aria-label=Equipment]")
    try:  # the live API can take a few seconds to return the action's equipment list
        eq_select.locator(f"option[value='{code}']").wait_for(state="attached", timeout=30000)
    except Exception:  # noqa: BLE001
        pass
    check(74, "equipment selectable from dropdown (Create: no existing ID)",
          eq_select.locator(f"option[value='{code}']").count() == 1, code)
    eq_select.select_option(code)
    page.wait_for_timeout(300)
    role_select = main.locator("select[aria-label='Requested role']")
    if role_select.input_value() != "Analyst" and role_select.locator("option[value='Analyst']").count():
        role_select.select_option("Analyst")
    check(75, "role options come from the equipment", role_select.locator("option[value='Analyst']").count() == 1)
    main.locator("select[aria-label=Reviewer]").select_option("HOD001")
    main.locator("select[aria-label='QA approver']").select_option("QA001")
    main.locator("select[aria-label='IT executor']").select_option("ADM001")
    net = main.locator("[aria-label='Equipment details']").inner_text() if main.locator("[aria-label='Equipment details']").count() else ""
    check(103, "request shows hostname / IP / CS ID of the equipment",
          f"hplc-ui-{TAG.lower()}" in net and "10.20.1.99" in net and f"CS-UI-{TAG}" in net, net)
    main.get_by_placeholder("Describe the business need and the requested change...").fill("UI test access request")
    main.get_by_role("button", name="Review request").click()
    page.wait_for_timeout(600)
    check(91, "training question is mandatory", page.locator("[data-testid=review-step]").count() == 0)
    main.locator("[role=radiogroup][aria-label='Are all required trainings completed?']").get_by_text("NA", exact=True).click()
    main.get_by_placeholder("e.g. Read-only access, no SOP training required").fill("Read-only access")
    tmp = main.locator("label", has_text="Temporary login")
    check(96, "temporary login option on CREATE requests", tmp.count() >= 1)
    main.get_by_role("button", name="Review request").click()
    review = page.locator("[data-testid=review-step]")
    review.wait_for(timeout=10000)
    rv = review.inner_text()
    check("Q-05", "review step summarises the request before signing", code in rv and "HOD001" in rv or "Create" in rv, rv[:200])
    shot(page, "13a-review-step")
    page.locator("[data-testid=confirm-submit]").click()
    cred = page.locator("div.fixed.inset-0").last.inner_text()
    check(78, "submit asks for user ID, password and reason", all(k in cred.upper() for k in ("USER ID", "PASSWORD", "REASON")), cred[:150])
    esign(page, "Initial access")
    success = page.locator("[data-testid=submit-success]")
    success.wait_for(timeout=30000)
    req_code = page.locator("[data-testid=submitted-code]").inner_text().strip()
    st = success.inner_text()
    check(72, "request number YY-NNNNNN", re.match(r"^\d{2}-\d{6}$", req_code) is not None, req_code)
    check("Q-05", "success shows number, status, next responsible and notification",
          "Reviewer" in st and "Notification sent" in st, st[:300])
    shot(page, "13-request-submitted")
    page.goto(f"{BASE}/uam/requests/{req_code}")
    page.wait_for_load_state("networkidle")
    page.locator("main h1").first.wait_for()
    page.wait_for_timeout(1500)
    body = page.locator("main").inner_text()
    check(77, "initiator cannot comment while request waits on reviewer", "Waiting on" in body and page.locator("main textarea").count() == 0, body[:300])
    check(92, "initiator can change assigned users", page.get_by_role("button", name=re.compile("Change assigned user")).count() >= 1)
    nav = page.locator("aside nav").inner_text()
    check(90, "Deactivate all my access in the menu", "Deactivate All My Access" in nav, nav)
    page.goto(f"{BASE}/uam/deactivate-all")
    page.wait_for_load_state("networkidle")
    check(90, "Deactivate all my access page", "Deactivate" in page.locator("main").inner_text())
    # Folder Request Management uses the same pattern
    page.goto(f"{BASE}/folder-requests")
    page.wait_for_load_state("networkidle")
    page.locator("[data-testid=create-request-btn]").click()
    page.locator("[data-testid=request-tab-self]").wait_for(timeout=15000)
    check("Q-06", "folder request: tabs + action first",
          page.locator("main select").first.get_attribute("aria-label") == "Action")
    page.locator("[data-testid=field-action]").select_option("CREATE")
    page.locator("main [data-testid=field-equipment]").fill("QC Shared Drive")
    page.locator("[data-testid=request-tab-others]").click()
    page.wait_for_timeout(400)
    dlg_txt = page.locator("div.fixed.inset-0").last.inner_text() if page.locator("div.fixed.inset-0").count() else ""
    check("Q-02", "switching tabs with entered data asks for confirmation", "clear" in dlg_txt.lower() or "switch" in dlg_txt.lower(), dlg_txt[:150])
    shot(page, "13b-folder-switch-confirm")

    login(page, "HOD001", "P1")
    page.goto(f"{BASE}/uam/requests/{req_code}")
    page.wait_for_load_state("networkidle")
    page.locator("main textarea").first.fill("Reviewed OK")
    page.locator("main").get_by_role("button", name=re.compile("^Approve")).click()
    esign(page, "Reviewed")
    toast_text(page, r"Waiting on QA")
    body = page.locator("main").inner_text()
    check(78, "review e-signed, moves to QA", "QA" in body)
    check(79, "comment box locked after status moves forward", page.locator("main textarea").count() == 0)
    check(80, "reviewer can no longer reject / send back", page.locator("main").get_by_role("button", name=re.compile("Reject|Correction|Send back")).count() == 0)
    shot(page, "14-after-review")

    login(page, "QA001", "P1")
    page.goto(f"{BASE}/uam/requests/{req_code}")
    page.wait_for_load_state("networkidle")
    page.locator("main").get_by_role("button", name=re.compile("^Approve")).click()
    esign(page, "QA approved")
    toast_text(page, r"(?i)waiting on it executor|pending execution")
    check(78, "QA approval e-signed", "execution" in page.locator("main").inner_text().lower())

    login(page, "ADM001", "P1")
    page.goto(f"{BASE}/uam/requests/{req_code}")
    page.wait_for_load_state("networkidle")
    main = page.locator("main")
    check("IT1", "IT step offers Reject and Complete execution, no send-back",
          main.get_by_role("button", name="Reject").count() == 1
          and main.get_by_role("button", name=re.compile("Complete execution")).count() == 1
          and main.get_by_role("button", name=re.compile("Send back|Correction")).count() == 0)
    main.get_by_placeholder("ID created on the system").fill("emp001.hplc")
    main.locator("input[type=password]").first.fill("Temp@1234")
    main.get_by_role("button", name=re.compile("Complete execution|Execute")).click()
    esign(page, "Account created")
    toast_text(page, r"(?i)acknowledg")
    check(31, "IT Executor (Admin) completes execution", "acknowledg" in page.locator("main").inner_text().lower())
    shot(page, "15-executed")

    # asset creation request for already registered equipment: details auto-populated
    page.goto(f"{BASE}/asset-requests/new")
    page.wait_for_load_state("networkidle")
    page.locator("main select").first.select_option(code)
    page.wait_for_timeout(500)
    name_val = page.get_by_placeholder("e.g. LIMS v2").input_value()
    check("R2", "registered equipment selectable; details auto-populated", name_val == f"UI Test HPLC {TAG}", name_val)
    page.locator("main").get_by_role("button", name=re.compile("Submit request")).click()
    page.wait_for_url(re.compile(r".*/asset-requests/AST-\d{2}-\d{6}$"), timeout=30000)
    check(72, "asset requests numbered AST-YY-NNNNNN", re.search(r"AST-\d{2}-\d{6}$", page.url) is not None, page.url)
    shot(page, "16-asset-request")

    # initiator closes the request; the ID then shows on equipment and user views
    login(page, "EMP001", "P1")
    page.goto(f"{BASE}/uam/requests/{req_code}")
    page.wait_for_load_state("networkidle")
    page.locator("main").get_by_role("button", name=re.compile("Acknowledge")).click()
    page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("Yes|Acknowledge|Confirm")).last.click()
    pw = page.locator("[data-testid=temp-password]")
    try:
        pw.wait_for(timeout=30000)
        shown = pw.inner_text().strip()
    except Exception:  # noqa: BLE001
        shown = ""
    check(105, "temporary password shown in a pop-up at acknowledgement", shown == "Temp@1234", shown)
    shot(page, "16b-temp-password")
    page.locator("div.fixed.inset-0").last.get_by_role("button", name=re.compile("^Close$")).last.click()
    # Request for others: deactivation lists the people holding an ID on the machine
    page.goto(f"{BASE}/uam/requests/for-others")
    fo = page.locator("main")
    fo.locator("select[aria-label='Action']").wait_for(timeout=30000)
    fo.locator("select[aria-label='Action']").select_option("DEACTIVATE")
    fo.locator(f"select[aria-label='Equipment'] option[value='{code}']").wait_for(state="attached", timeout=30000)
    fo.locator("select[aria-label='Equipment']").select_option(code)
    page.wait_for_timeout(2500)
    users_opts = fo.locator("select[aria-label='Beneficiary user'] option").all_inner_texts() if fo.locator("select[aria-label='Beneficiary user']").count() else []
    check(95, "request for others: users holding an ID on the machine are listed",
          any("EMP001" in o or "Yash" in o for o in users_opts), users_opts)
    shot(page, "16c-request-for-others")
    login(page, "ADM001", "P1")
    page.goto(f"{BASE}/equipment/{code}")
    page.wait_for_load_state("networkidle")
    users_txt = toast_text(page, r"emp001\.hplc")
    check("R2", "equipment details lists users with an ID on it", "emp001.hplc" in users_txt and "Yash" in users_txt, users_txt[-300:])
    shot(page, "17-equipment-users")


API = os.environ.get("UI_API_BASE", "http://localhost:8000").rstrip("/")


def api_token(page: Page, user: str) -> dict:
    r = page.request.post(f"{API}/api/auth/login", form={"username": user, "password": PW, "plant": "P1"})
    return {"Authorization": "Bearer " + r.json()["access_token"]}


@section("bulk")
def t_bulk(page: Page):
    """Bulk request: + adds equipment, one HOD / QA decision for all, then one request per equipment for IT."""
    adm = api_token(page, "ADM001")
    codes = []
    for i, typ in ((1, "Instrument"), (2, "Software")):
        r = page.request.post(f"{API}/api/equipment", headers=adm, data={
            "name": f"UI Bulk {i} {TAG}", "type": typ, "location": "R&D", "plant": "P1",
            "allowed_roles": ["Analyst"], "system_type": typ, "gamp_category": "4",
            "validation_status": "under_validation", "backup_include": False, "periodic_review_frequency": 12})
        codes.append(r.json().get("equipment_code"))
    check("BULK", "two extra equipment prepared for the bulk test", all(codes), codes)
    if not all(codes):
        return

    login(page, "EMP001", "P1")
    page.goto(f"{BASE}/uam/requests")
    page.wait_for_load_state("networkidle")
    page.locator("[data-testid=create-request-btn]").click()
    page.locator("[data-testid=request-tab-self]").wait_for(timeout=15000)
    main = page.locator("main")
    check("BULK", "no + before the first equipment is started", page.locator("[data-testid=add-line]").count() == 0)

    line1 = page.locator("[data-testid=line-1]")
    line1.locator("select[aria-label=Action]").select_option("CREATE")
    line1.locator(f"select[aria-label=Equipment] option[value='{codes[0]}']").wait_for(state="attached", timeout=30000)
    line1.locator("select[aria-label=Equipment]").select_option(codes[0])
    line1.locator("select[aria-label='IT executor']").select_option("IT001")
    check("BULK", "+ appears once the first equipment is filled in", page.locator("[data-testid=add-line]").count() == 1)
    page.locator("[data-testid=add-line]").click()

    line2 = page.locator("[data-testid=line-2]")
    line2.locator("select[aria-label=Action]").select_option("CREATE")
    # each equipment has its own template: line 2 is a QC (software) request
    line2.locator("select[aria-label=Template]").select_option("QC")
    line2.locator(f"select[aria-label=Equipment] option[value='{codes[1]}']").wait_for(state="attached", timeout=30000)
    opts2 = line2.locator("select[aria-label=Equipment] option").evaluate_all("els => els.map(e => e.value)")
    check("BULK", "each equipment has its own template (QC line lists software, not the Manufacturing equipment)",
          codes[0] not in opts2 and codes[1] in opts2, opts2)
    line2.locator("select[aria-label=Equipment]").select_option(codes[1])
    line2.locator("select[aria-label='IT executor']").select_option("ADM001")
    check("BULK", "every equipment has its own IT executor, none in workflow assignments",
          main.locator("select[aria-label='IT executor']").count() == 2, main.locator("select[aria-label='IT executor']").count())
    check("BULK", "lines can have different templates",
          line1.locator("select[aria-label=Template]").input_value() == "MANUFACTURING"
          and line2.locator("select[aria-label=Template]").input_value() == "QC")
    check("BULK", "no department approver in the workflow (User -> HOD -> QA -> IT)",
          main.locator("select[aria-label='Department approver']").count() == 0)

    main.locator("select[aria-label=Reviewer]").select_option("HOD001")
    main.locator("select[aria-label='QA approver']").select_option("QA001")
    main.get_by_placeholder("Describe the business need and the requested change...").fill("UI bulk access request")
    main.locator("[role=radiogroup][aria-label='Are all required trainings completed?']").get_by_text("NA", exact=True).click()
    main.get_by_placeholder("e.g. Read-only access, no SOP training required").fill("Read-only access")
    shot(page, "30-bulk-form")
    main.get_by_role("button", name="Review request").click()
    review = page.locator("[data-testid=review-step]")
    review.wait_for(timeout=10000)
    lines_tbl = page.locator("[data-testid=review-lines]").inner_text()
    check("BULK", "review lists every equipment with its IT executor",
          codes[0] in lines_tbl and codes[1] in lines_tbl and "IT001" in lines_tbl and "ADM001" in lines_tbl
          and "Manufacturing" in lines_tbl and "QC" in lines_tbl, lines_tbl[:300])
    page.locator("[data-testid=confirm-submit]").click()
    esign(page, "Bulk access")
    page.locator("[data-testid=submit-success]").wait_for(timeout=30000)
    bulk_code = page.locator("[data-testid=submitted-code]").inner_text().strip()
    check("BULK", "bulk gets one shared number YY-NNNNNN and shows the equipment count",
          re.match(r"^\d{2}-\d{6}$", bulk_code) is not None and page.locator("[data-testid=submitted-count]").inner_text().strip() == "2", bulk_code)
    shot(page, "31-bulk-submitted")

    # HOD: one row, one table, one decision
    login(page, "HOD001", "P1")
    page.goto(f"{BASE}/uam/requests")
    page.wait_for_load_state("networkidle")
    row = wait_row(page, bulk_code, r"Bulk")
    check("BULK", "HOD sees the bulk as one row (not one per equipment)",
          "Bulk" in row and page.locator("main").inner_text().count(f"{bulk_code}.") == 0, row[:200])
    page.goto(f"{BASE}/uam/bulk/{bulk_code}")
    page.locator("[data-testid=bulk-lines]").wait_for(timeout=20000)
    page.locator("[data-testid=bulk-lines] tbody tr").first.wait_for(timeout=20000)
    check("BULK", "HOD reviews the equipment in a table", page.locator("[data-testid=bulk-lines] tbody tr").count() == 2)
    mainh = page.locator("main")
    check("BULK", "single decision for the whole bulk",
          mainh.get_by_role("button", name="Approve all").count() == 1
          and mainh.get_by_role("button", name="Reject all").count() == 1
          and mainh.get_by_role("button", name=re.compile("Send back all")).count() == 1)
    shot(page, "32-bulk-hod")
    mainh.get_by_role("button", name="Approve all").click()
    esign(page, "Reviewed bulk")
    toast_text(page, r"(?i)waiting on QA")
    check("BULK", "HOD approval moves the whole bulk to QA", "QA" in page.locator("main").inner_text())

    # QA approves -> lines split
    login(page, "QA001", "P1")
    page.goto(f"{BASE}/uam/bulk/{bulk_code}")
    page.locator("[data-testid=bulk-lines] tbody tr").first.wait_for(timeout=20000)
    page.locator("main").get_by_role("button", name="Approve all").click()
    esign(page, "QA approved bulk")
    toast_text(page, r"(?i)Each equipment is now its own request")
    split = page.locator("main").inner_text()
    check("BULK", "after QA each equipment becomes <ID>.1 / <ID>.2",
          f"{bulk_code}.1" in split and f"{bulk_code}.2" in split, split[:300])
    shot(page, "33-bulk-released")

    # IT: each executor only sees their own line
    login(page, "IT001", "P1")
    page.goto(f"{BASE}/uam/requests")
    page.wait_for_load_state("networkidle")
    it_txt = toast_text(page, rf"{re.escape(bulk_code)}\.1")
    check("BULK", "IT001 sees only its own line (.1)", f"{bulk_code}.1" in it_txt and f"{bulk_code}.2" not in it_txt)
    page.goto(f"{BASE}/uam/requests/{bulk_code}.1")
    page.locator("main h1").first.wait_for()
    mi = page.locator("main")
    check("BULK", "IT line offers Reject and Complete execution only",
          mi.get_by_role("button", name="Reject").count() == 1
          and mi.get_by_role("button", name=re.compile("Complete execution")).count() == 1
          and mi.get_by_role("button", name=re.compile("Send back|Correction")).count() == 0)
    login(page, "ADM001", "P1")
    page.goto(f"{BASE}/uam/requests")
    page.wait_for_load_state("networkidle")
    adm_txt = toast_text(page, rf"{re.escape(bulk_code)}\.2")
    # ADM001 is an Admin (sees the whole plant), so only its own line is asserted here
    check("BULK", "the other IT executor sees its own line (.2)", f"{bulk_code}.2" in adm_txt)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.set_default_timeout(15000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        # warm-up: the Vite dev server optimises dependencies on first load and reloads
        for _ in range(3):
            try:
                page.goto(f"{BASE}/login", wait_until="networkidle", timeout=90000)
                page.wait_for_timeout(3000)
            except Exception:  # noqa: BLE001
                pass
        t_login(page)
        t_shell(page)
        t_equipment(page)
        t_users(page)
        t_inventory(page)
        t_pm(page)
        t_backup(page)
        t_periodic(page)
        t_vault(page)
        t_ui_requirements(page)
        t_requests(page)
        t_bulk(page)
        check("-", "no JavaScript errors in the browser", not errors, errors[:3])
        browser.close()
    failed = [r for r in results if not r[2]]
    print(f"\n{len(results) - len(failed)}/{len(results)} UI checks passed")
    (OUT / "results.tsv").write_text("\n".join("\t".join(map(str, r)) for r in results), encoding="utf8")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
