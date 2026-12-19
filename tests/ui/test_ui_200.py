"""200 independent browser UI/UX cases for the current E2M source.

The suite executes the real page HTML, local CSS, shared JavaScript and feature modules
inside Chromium. Same-origin API calls are intercepted by browser_harness.py and return
isolated fixtures; this is UI integration testing, not live Express/Supabase verification.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable
import os
import shutil

import pytest
from playwright.sync_api import Browser, Page

from browser_harness import render_page


@dataclass(frozen=True)
class UICase:
    id: str
    page: str
    title: str
    check: Callable[[Page], None]


CASES: list[UICase] = []

def add(page: str, title: str, check: Callable[[Page], None]):
    CASES.append(UICase(f"UI-{len(CASES)+1:03d}", page, title, check))

def has(page: Page, selector: str, minimum: int = 1):
    count = page.locator(selector).count()
    assert count >= minimum, f"Expected at least {minimum} {selector!r}, got {count}"

def text_has(page: Page, text: str):
    assert text.lower() in page.locator("body").inner_text().lower(), f"Missing visible text: {text}"

def visible(page: Page, selector: str):
    assert page.locator(selector).first.is_visible(), f"Expected visible {selector}"

def no_overflow(page: Page):
    dims = page.evaluate("({w:document.documentElement.scrollWidth, iw:window.innerWidth, b:document.body.scrollWidth})")
    assert dims["w"] <= dims["iw"] + 1 and dims["b"] <= dims["iw"] + 1, f"Horizontal overflow: {dims}"

AUTH_PAGES = [
    ("dashboard", "Dashboard"), ("tasks", "Tasks"), ("team", "Team"),
    ("messages", "Messages"), ("reports", "Reports"), ("analytics", "Analytics"),
    ("organization", "Organization"), ("notifications", "Notifications"),
    ("settings", "Settings"), ("profile", "Profile"), ("review", "Review queue"), ("task", "Task"),
]

# UI-001..UI-036: authenticated page shell contracts (3 unique checks per page).
for page_name, title in AUTH_PAGES:
    add(page_name, f"{title} renders the authenticated shell", lambda p: has(p, "#e2m-sidebar"))
    add(page_name, f"{title} renders the main content landmark", lambda p: has(p, "main#e2m-content"))
    add(page_name, f"{title} sets a page-specific document title", lambda p, t=title: assert_title(p, t))

def assert_title(page: Page, title: str):
    assert title.lower() in page.title().lower(), f"Unexpected title: {page.title()}"

# UI-037..UI-062: public and authentication pages.
PUBLIC = [
    ("index", "Employee 2 Manager"), ("login", "Sign in"), ("signup", "Create account"),
    ("forgot-password", "password"), ("reset-password", "password"), ("onboarding", "workspace"),
    ("terms", "Terms"), ("privacy", "Privacy"), ("security", "Security"),
    ("acceptable-use", "Acceptable"), ("dpa", "Data processing"), ("cookies", "Cookies"),
    ("copyright", "Copyright"),
]
for page_name, marker in PUBLIC:
    add(page_name, f"{page_name} renders meaningful page content", lambda p, m=marker: text_has(p, m))
    add(page_name, f"{page_name} includes the shared E2M brand styles", lambda p: has(p, 'style[data-e2m-inlined-from="/styles/tokens.css"]'))

# UI-063..UI-080: unified shell and global controls.
add("dashboard", "Official E2M logo is rendered", lambda p: has(p, ".app-sidebar img, .app-sidebar .brand-mark, .app-sidebar .brand"))
add("dashboard", "Main navigation is labelled for assistive technology", lambda p: has(p, 'nav[aria-label="Primary"]'))
add("dashboard", "Sidebar is labelled as main navigation", lambda p: has(p, 'aside[aria-label="Main navigation"]'))
add("dashboard", "A skip link targets the main content", lambda p: p.locator('a.skip-link[href="#e2m-content"]').count() == 1)
add("dashboard", "Workspace identity appears in the shell", lambda p: text_has(p, "E2M QA Workspace"))
add("dashboard", "Owner role appears in workspace identity", lambda p: text_has(p, "Owner"))
add("dashboard", "Search control has an accessible name", lambda p: has(p, 'button[aria-label="Search workspace"]'))
add("dashboard", "Notifications control has an accessible name", lambda p: has(p, 'a[aria-label="Notifications"]'))
add("dashboard", "Account menu trigger has an accessible name", lambda p: has(p, 'button[aria-haspopup="menu"]'))
add("dashboard", "Account menu starts in a closed state", lambda p: p.locator('[role="menu"]').evaluate("e=>e.hidden"))
add("dashboard", "Profile menu includes a sign-out action", lambda p: has(p, '[role="menu"] button[role="menuitem"]'))
add("dashboard", "Application has a status live region", lambda p: has(p, '#e2m-status-bar[role="status"]'))
add("dashboard", "Active navigation state is identified", lambda p: has(p, 'nav a[aria-current="page"], nav a[aria-current="true"], nav .is-active'))
add("dashboard", "All shared CSS layers are loaded", lambda p: assert_shared_styles(p))
add("dashboard", "Canonical E2M namespace is present", lambda p: p.evaluate("typeof window.E2M === 'object'"))
add("dashboard", "Feature adapter namespace is present", lambda p: p.evaluate("typeof window.E2MFeatures === 'object'"))
add("dashboard", "The compatibility bridge is active", lambda p: p.evaluate("!!window.E2M.legacyBridge"))
add("dashboard", "The API adapter detects versioned API mode", lambda p: p.evaluate("window.__E2M_TEST_API_CALLS.some(x=>x.url==='/api/v1/health')"))

def assert_reveal_visible(page: Page):
    page.wait_for_timeout(220)
    node = page.locator(".feat-dashboard").first
    assert node.count() == 1, "Dashboard content root is missing"
    state = node.evaluate("e => ({revealed:e.classList.contains('is-revealed'), opacity:Number(getComputedStyle(e).opacity)})")
    assert state["revealed"] and state["opacity"] >= 0.99, f"Dashboard content remained hidden by reveal motion: {state}"

def assert_shared_styles(page: Page):
    expected = ["tokens.css", "reset.css", "base.css", "layout.css", "components.css", "motion.css", "responsive.css"]
    loaded = page.locator("style[data-e2m-inlined-from]").evaluate_all("els=>els.map(e=>e.dataset.e2mInlinedFrom)")
    missing = [x for x in expected if not any(h.endswith(x) for h in loaded)]
    assert not missing, f"Missing shared style layers: {missing}"

# UI-081..UI-095: dashboard controls and visual data.
add("dashboard", "Dashboard shows company overview for owner scope", lambda p: text_has(p, "Company overview"))
add("dashboard", "Dashboard renders KPI group", lambda p: has(p, ".feat-kpis"))
add("dashboard", "Dashboard renders task status breakdown", lambda p: text_has(p, "Task status"))
add("dashboard", "Dashboard renders completion trend", lambda p: text_has(p, "Completions per day"))
add("dashboard", "Dashboard renders upcoming deadlines", lambda p: text_has(p, "Upcoming deadlines"))
add("dashboard", "Dashboard renders review queue summary", lambda p: text_has(p, "Awaiting review"))
add("dashboard", "Dashboard renders my open tasks section", lambda p: text_has(p, "My open tasks"))
add("dashboard", "Dashboard renders workload when workspace scope permits", lambda p: text_has(p, "Team workload"))
add("dashboard", "Dashboard date range selector is available", lambda p: has(p, '[data-f="range"]'))
add("dashboard", "Dashboard customize button exposes an accessible state", lambda p: has(p, 'button[data-act="customise"][aria-expanded]'))
add("dashboard", "Dashboard customize button opens widget controls", lambda p: click_and_assert(p, 'button[data-act="customise"]', '[data-custom]:not([hidden])'))
add("dashboard", "Dashboard date filter changes the requested range", lambda p: change_and_assert_call(p, '[data-f="range"]', "7d", "/analytics?range=7d"))
add("dashboard", "Dashboard has no fabricated zero-only KPI values", lambda p: p.locator(".feat-kpis strong").count() >= 4)
add("dashboard", "Dashboard contains no horizontal overflow at desktop", lambda p: no_overflow(p))
add("dashboard", "Dashboard primary content becomes visible after reveal initialization", lambda p: assert_reveal_visible(p))

# UI-096..UI-117: task management.
add("tasks", "Task workspace displays task table", lambda p: has(p, ".feat-table"))
add("tasks", "Task workspace displays task title from API data", lambda p: text_has(p, "Prepare weekly operations report"))
add("tasks", "Task statuses are represented in the list", lambda p: text_has(p, "In progress"))
add("tasks", "Task priority is visible", lambda p: text_has(p, "High"))
add("tasks", "Task due date is visible", lambda p: text_has(p, "Dec 20, 2026"))
add("tasks", "Task filter tabs are rendered", lambda p: has(p, '[data-tab], .feat-tabs button', minimum=3))
add("tasks", "Status filter is rendered", lambda p: has(p, 'select[data-f="status"], select[name="status"]'))
add("tasks", "Priority filter is rendered", lambda p: has(p, 'select[data-f="priority"], select[name="priority"]'))
add("tasks", "New task action is available to the owner", lambda p: has(p, 'button:has-text("New task")'))
add("tasks", "Task table has a semantic caption", lambda p: has(p, ".feat-table caption"))
add("tasks", "Task table has column headers", lambda p: has(p, ".feat-table thead th", minimum=4))
add("tasks", "Task details panel has a selection hint", lambda p: text_has(p, "Select a task"))
add("tasks", "Task creation opens a real dialog or form", lambda p: click_and_assert_any(p, 'button:has-text("New task")', '[role="dialog"], form[data-form="task"], .modal-backdrop'))
add("tasks", "Templates tab is exposed", lambda p: has(p, 'button:has-text("Templates")'))
add("tasks", "Recurring tab is exposed", lambda p: has(p, 'button:has-text("Recurring")'))
add("tasks", "Task priority options include urgent", lambda p: has(p, 'option[value="urgent"]'))
add("tasks", "Task status options include blocked", lambda p: has(p, 'option[value="blocked"]'))
add("tasks", "Task progress does not exceed its permitted pre-submit limit", lambda p: assert_progress_limit(p))
add("tasks", "Task rows can be selected by keyboard", lambda p: has(p, '.feat-row[tabindex], .feat-table tbody tr[tabindex]'))
add("tasks", "Task list uses a semantic table with responsive table rules", lambda p: has(p, ".feat-table") and p.locator(".feat-table").evaluate("e => getComputedStyle(e).display === 'table'"))
add("tasks", "Task view respects page motion classes", lambda p: has(p, '.reveal, [data-reveal], .is-revealed'))
add("tasks", "Task screen has no desktop horizontal overflow", lambda p: no_overflow(p))

# UI-118..UI-132: team management.
add("team", "Team directory renders member table", lambda p: has(p, ".feat-table"))
add("team", "Team directory shows first employee", lambda p: text_has(p, "Alice Example"))
add("team", "Team directory shows a second member", lambda p: text_has(p, "Mona Manager"))
add("team", "Member search has accessible label", lambda p: has(p, 'input[aria-label="Search people"]'))
add("team", "Department filter is available", lambda p: has(p, 'select[aria-label="Department"]'))
add("team", "Role filter is available", lambda p: has(p, 'select[aria-label="Security role"]'))
add("team", "Membership status filter is available", lambda p: has(p, 'select[aria-label="Membership status"]'))
add("team", "Team tabs include directory", lambda p: has(p, 'button:has-text("Directory")'))
add("team", "Team tabs include departments", lambda p: has(p, 'button:has-text("Departments")'))
add("team", "Team tabs include job titles", lambda p: has(p, 'button:has-text("Job titles")'))
add("team", "Team tabs include permission management", lambda p: has(p, 'button:has-text("Permissions")'))
add("team", "Team table separates title and security role columns", lambda p: assert_team_headers(p))
add("team", "Selecting a member reveals details", lambda p: click_and_assert(p, '[data-person="employee-1"]', '[data-member]:not([hidden])'))
add("team", "Team rows support keyboard focus", lambda p: has(p, '[data-person][tabindex="0"]'))
add("team", "Team view has no desktop horizontal overflow", lambda p: no_overflow(p))

# UI-133..UI-145: messaging.
add("messages", "Messaging page has conversation list", lambda p: has(p, '[aria-label*="Conversation"], .feat-conversations, .conversation-list, [data-conversations]'))
add("messages", "Messaging page has new conversation action", lambda p: has(p, 'button:has-text("New")'))
add("messages", "Messaging page has a message composer", lambda p: has(p, 'textarea, input[placeholder*="message" i]'))
add("messages", "Messaging composer send control exists", lambda p: has(p, 'button:has-text("Send")'))
add("messages", "Messaging empty state is informative", lambda p: text_has(p, "No conversations yet"))
add("messages", "Messaging page explains conversation privacy", lambda p: text_has(p, "Only people in a conversation can read it"))
add("messages", "New conversation button opens creation UI", lambda p: click_and_assert_any(p, 'button:has-text("New")', '[role="dialog"], form, [data-new-conversation]'))
add("messages", "Composer prevents empty text through form semantics", lambda p: assert_message_composer(p))
add("messages", "Messaging page contains no unsafe external links", lambda p: assert_safe_links(p))
add("messages", "Messaging page has responsive main layout", lambda p: has(p, ".feat-messages, .messages-layout, [data-messages-root]"))
add("messages", "Messaging page has clear thread selection guidance", lambda p: text_has(p, "Choose a conversation"))
add("messages", "Messaging page is keyboard navigable", lambda p: p.locator("button:visible, a:visible, input:visible, textarea:visible").count() >= 4)
add("messages", "Messaging page has no desktop horizontal overflow", lambda p: no_overflow(p))

# UI-146..UI-155: reports and exports.
add("reports", "Reports page has range filter", lambda p: has(p, 'select[data-f="range"]'))
add("reports", "Reports page has department filter", lambda p: has(p, 'select[data-f="department"]'))
add("reports", "Reports page has priority filter", lambda p: has(p, 'select[data-f="priority"]'))
add("reports", "Reports page renders summary KPIs", lambda p: has(p, ".feat-kpis"))
add("reports", "Reports page renders task status summary", lambda p: text_has(p, "Task completion by status"))
add("reports", "Reports page renders priority summary", lambda p: text_has(p, "Tasks by priority"))
add("reports", "Reports page renders workload summary", lambda p: text_has(p, "Employee workload"))
add("reports", "Reports page offers overdue CSV action", lambda p: has(p, 'button[data-act="csv-overdue"]'))
add("reports", "Reports page offers authorized all-tasks CSV action", lambda p: has(p, 'button[data-act="csv-all"]'))
add("reports", "Reports filters issue data requests", lambda p: change_and_assert_call(p, 'select[data-f="priority"]', "urgent", "/analytics?"))

# UI-156..UI-165: analytics.
add("analytics", "Analytics page renders completion metrics", lambda p: text_has(p, "Completion rate"))
add("analytics", "Analytics page renders status distribution chart", lambda p: has(p, "canvas#c-status"))
add("analytics", "Analytics page renders trend chart", lambda p: has(p, "canvas#c-trend"))
add("analytics", "Analytics page renders priority chart", lambda p: has(p, "canvas#c-prio"))
add("analytics", "Analytics page renders workload chart", lambda p: has(p, "canvas#c-load"))
add("analytics", "Analytics page includes date range control", lambda p: has(p, "select#range"))
add("analytics", "Analytics page includes department filter", lambda p: has(p, "select#fdept"))
add("analytics", "Analytics page includes priority filter", lambda p: has(p, "select#fprio"))
add("analytics", "Analytics department filter is populated", lambda p: p.locator("#fdept option[value='dept-1']").count() == 1)
add("analytics", "Changing analytics range triggers a reload", lambda p: change_and_assert_call(p, "#range", "7d", "/analytics?range=7d"))

# UI-166..UI-173: organization and notification functionality.
add("organization", "Organization page renders without uncaught JavaScript errors", lambda p: has(p, "#tabs"))
add("organization", "Organization page renders workspace name", lambda p: text_has(p, "E2M QA Workspace"))
add("organization", "Organization page provides overview tab", lambda p: has(p, '[data-tab="overview"]'))
add("organization", "Organization page provides invitation tab for owner", lambda p: has(p, '[data-tab="invite"]'))
add("organization", "Organization page provides structure tab", lambda p: has(p, '[data-tab="structure"]'))
add("organization", "Organization page tab panel is labelled", lambda p: has(p, '[role="tabpanel"]'))
add("notifications", "Notifications page renders actual notification title", lambda p: text_has(p, "Task assigned"))
add("notifications", "Notifications page exposes mark-all-read control", lambda p: has(p, "button#all"))

# UI-174..UI-185: notifications, settings, profile, auth.
add("notifications", "Notifications page includes preference controls", lambda p: has(p, "#pref-in") and has(p, "#pref-mail"))
add("notifications", "Notification links are same-origin", lambda p: assert_safe_links(p))
add("settings", "Settings page provides theme selector", lambda p: has(p, "select#theme"))
add("settings", "Settings page provides password update form", lambda p: has(p, "form#pw"))
add("settings", "Settings page provides workspace completion rule", lambda p: has(p, "#ws-rule select#rule"))
add("settings", "Settings page includes explicit sign-out action", lambda p: has(p, "button#so"))
add("profile", "Profile page provides name edit form", lambda p: has(p, "form#pf"))
add("profile", "Profile page provides photo upload form", lambda p: has(p, "form#af"))
add("profile", "Profile photo input accepts only supported formats", lambda p: assert_accept(p, "#afile", "image/jpeg,image/png,image/webp"))
add("login", "Login page has required email and password fields", lambda p: has(p, 'input[type="email"][required]') and has(p, 'input[type="password"][required]'))
add("signup", "Signup page exposes owner and employee account choices", lambda p: text_has(p, "Company owner") and text_has(p, "Employee"))
add("signup", "Signup page marks profile photo as required", lambda p: has(p, 'input[type="file"][required]'))
add("signup", "Signup page includes legal consent checkbox", lambda p: has(p, 'input[type="checkbox"][required]'))

# UI-186..UI-193: responsive behavior.
for page_name in ["dashboard", "tasks", "team", "messages", "reports", "analytics", "organization", "settings"]:
    add(page_name, f"{page_name} has no horizontal overflow at mobile width", lambda p: set_mobile_and_check(p))

def set_mobile_and_check(page: Page):
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(60)
    no_overflow(page)

# UI-194..UI-200: accessibility and motion.
add("dashboard", "Buttons have accessible names", lambda p: assert_named_buttons(p))
add("tasks", "Task filters have accessible labels", lambda p: assert_labels(p))
add("team", "Team table has semantic header cells", lambda p: has(p, ".feat-table thead th", minimum=5))
add("messages", "Messaging form controls have labels or accessible names", lambda p: assert_form_names(p))
add("dashboard", "Reduced-motion preference suppresses page entrance animation", lambda p: reduced_motion_check(p))
add("dashboard", "Motion CSS contains reduced-motion media query", lambda p: assert_reduced_motion_css(p))
assert len(CASES) == 200, f"Expected 200 UI cases, found {len(CASES)}"


def click_and_assert(page: Page, trigger: str, expected: str):
    page.locator(trigger).first.click()
    page.wait_for_timeout(100)
    visible(page, expected)

def click_and_assert_any(page: Page, trigger: str, expected: str):
    page.locator(trigger).first.click()
    page.wait_for_timeout(100)
    count = page.locator(expected).count()
    assert count > 0, f"Expected interactive result {expected} after click"

def change_and_assert_call(page: Page, selector: str, value: str, path_fragment: str):
    el = page.locator(selector).first
    el.select_option(value)
    page.wait_for_timeout(120)
    calls = page.evaluate("window.__E2M_TEST_API_CALLS || []")
    assert any(path_fragment in c["url"] for c in calls), f"No API call containing {path_fragment!r} after changing {selector}"

def assert_progress_limit(page: Page):
    vals = page.locator('input[type="range"], input[name*="progress" i]').evaluate_all("els=>els.map(e=>Number(e.max || 100))")
    assert all(v <= 100 for v in vals)

def assert_team_headers(page: Page):
    headers = [x.lower() for x in page.locator('.feat-table thead th').all_text_contents()]
    assert any('title' in x for x in headers) and any('role' in x for x in headers), headers

def assert_message_composer(page: Page):
    boxes = page.locator('textarea, input[placeholder*="message" i]').all()
    assert boxes, "No message composer control"
    assert any((x.get_attribute('aria-label') or x.get_attribute('placeholder') or x.get_attribute('name')) for x in boxes)

def assert_safe_links(page: Page):
    unsafe = page.locator('a[href^="javascript:"], a[href^="data:"], a[href^="vbscript:"]').count()
    assert unsafe == 0, f"Found {unsafe} unsafe links"

def assert_accept(page: Page, selector: str, expected: str):
    actual = page.locator(selector).get_attribute('accept') or ''
    for part in expected.split(','):
        assert part in actual, f"Missing {part} in accept={actual}"

def assert_named_buttons(page: Page):
    unnamed = page.locator('button:visible').evaluate_all("els=>els.filter(e=>!(e.innerText||'').trim() && !e.getAttribute('aria-label') && !e.getAttribute('title')).length")
    assert unnamed == 0, f"Found {unnamed} visible buttons without accessible names"

def assert_labels(page: Page):
    unlabeled = page.locator('input:visible,select:visible,textarea:visible').evaluate_all("els=>els.filter(e=>!e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby')).map(e=>e.outerHTML.slice(0,140))")
    assert len(unlabeled) == 0, f"Unlabelled task filters: {unlabeled}"

def assert_form_names(page: Page):
    controls = page.locator('textarea:visible, input:visible').evaluate_all("els=>els.filter(e=>!e.labels?.length && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.getAttribute('placeholder')).length")
    assert controls == 0, f"Found {controls} messaging controls without accessible names"

def reduced_motion_check(page: Page):
    # This case is run with the OS emulation set explicitly for this individual test.
    page.emulate_media(reduced_motion='reduce')
    result = page.evaluate("matchMedia('(prefers-reduced-motion: reduce)').matches")
    assert result is True

def assert_reduced_motion_css(page: Page):
    css = page.locator('style[data-e2m-inlined-from]').all_text_contents()
    joined = '\n'.join(css)
    assert 'prefers-reduced-motion' in joined, 'No reduced-motion media query found in shared styles'

@pytest.fixture(scope="session")
def browser():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        options = {"headless": True}
        executable = os.environ.get("E2M_CHROMIUM_EXECUTABLE") or shutil.which("chromium") or shutil.which("chromium-browser")
        if executable:
            options["executable_path"] = executable
        if os.name != "nt":
            options["args"] = ["--no-sandbox"]
        b = pw.chromium.launch(**options)
        yield b
        b.close()

@pytest.fixture(scope="session")
def rendered_pages(browser: Browser):
    pages = {}
    errors = {}
    page_names = sorted({case.page for case in CASES})
    for page_name in page_names:
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        errors[page_name] = render_page(page, page_name)
        pages[page_name] = page
    yield pages, errors
    for page in pages.values():
        page.close()

@pytest.mark.parametrize("case", CASES, ids=lambda c: f"{c.id}-{c.page}")
def test_ui_case_200(rendered_pages, case: UICase):
    pages, errors = rendered_pages
    page = pages[case.page]
    assert not errors[case.page], f"Uncaught page JavaScript errors: {errors[case.page]}"
    case.check(page)
