"""Browser harness for E2M UI tests.

Loads the project's real HTML/CSS/JavaScript into Chromium through set_content, then
mocks only same-origin API responses. This avoids requiring a live Express/Supabase
instance for isolated UI rendering and interaction tests.
"""
from __future__ import annotations

import base64
from functools import lru_cache
import mimetypes
import re
from pathlib import Path

from playwright.sync_api import Browser, BrowserContext, Page

PROJECT_ROOT = Path(__file__).resolve().parents[2]
PUBLIC_ROOT = PROJECT_ROOT / "public"

PERMISSIONS = [
    "dashboard", "dashboard:view", "dashboard:edit", "task_management", "task_creation",
    "task_assignment", "task_approval", "team_management", "messages", "reports", "analytics",
    "organization", "departments", "notifications", "settings", "invitation_codes",
    "permission_management", "audit_log",
]

USER = {
    "user": {"id": "qa-owner", "email": "owner@example.test", "fullName": "QA Owner"},
    "membership": {
        "id": "membership-1", "role": "owner", "status": "active", "jobTitle": "Founder",
        "department": "Operations", "departmentId": "dept-1",
        "workspace": {"id": "workspace-1", "name": "E2M QA Workspace"},
    },
    "permissions": PERMISSIONS,
}

ANALYTICS = {
    "scope": "workspace", "total": 4, "completionRate": 75, "overdue": 1, "reviewQueue": 1,
    "statusCounts": {"assigned": 1, "in_progress": 1, "submitted_for_review": 1, "completed": 1},
    "priorityCounts": {"low": 1, "normal": 1, "high": 1, "urgent": 1},
    "trend": [{"day": "2026-12-17", "completed": 2}, {"day": "2026-12-18", "completed": 1}],
    "workload": [{"name": "Alice Example", "active": 2}],
}

TASK = {
    "id": "task-1", "title": "Prepare weekly operations report", "description": "Prepare the weekly report.",
    "status": "in_progress", "priority": "high", "due_date": "2026-12-20",
    "created_at": "2026-12-17T10:00:00.000Z", "department_id": "dept-1",
    "assignees": [{"user_id": "qa-owner", "status": "in_progress", "progress": 55, "full_name": "QA Owner"}],
}

PEOPLE = [
    {"user_id": "employee-1", "full_name": "Alice Example", "email": "alice@example.test",
     "job_title": "Operations Specialist", "department": "Operations", "security_role": "employee",
     "status": "active", "active_tasks": 2, "overdue_tasks": 0, "completed_tasks": 3,
     "joined_at": "2026-12-01T00:00:00.000Z"},
    {"user_id": "manager-1", "full_name": "Mona Manager", "email": "mona@example.test",
     "job_title": "Team Lead", "department": "Operations", "security_role": "manager",
     "status": "active", "active_tasks": 1, "overdue_tasks": 1, "completed_tasks": 5,
     "joined_at": "2026-11-20T00:00:00.000Z"},
]

MOCK_API = r"""<script data-e2m-test-mock>
(function () {
  'use strict';
  const PERMISSIONS = __PERMISSIONS__;
  const ME = __USER__;
  const ANALYTICS = __ANALYTICS__;
  const TASK = __TASK__;
  const PEOPLE = __PEOPLE__;
  window.__E2M_TEST_API_CALLS = [];
  window.__E2M_TEST_MUTATIONS = [];
  function envelope(data) { return { data: data, meta: { requestId: 'e2m-ui-test' } }; }
  function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), { status: status, headers: { 'content-type': 'application/json' } });
  }
  function routeResponse(url, method, body) {
    window.__E2M_TEST_API_CALLS.push({ url: url, method: method, body: body });
    const isV1 = url.indexOf('/api/v1/') === 0;
    const path = url.split('?')[0];
    const p = isV1 ? path.slice('/api/v1'.length) : path.slice('/api'.length);
    const legacy = !isV1;
    if (method !== 'GET') window.__E2M_TEST_MUTATIONS.push({ path: p, method: method, body: body });
    if (p === '/health') return jsonResponse(200, envelope({ status: 'ok' }));
    if (p === '/public/config') return jsonResponse(200, envelope({ appOrigin: 'http://e2m.test', aiEnabled: true, supabaseReady: false }));
    if (p === '/auth/me' || p === '/me') return jsonResponse(200, envelope(ME));
    if (p === '/permissions/catalog') return jsonResponse(200, envelope({ version: '1', permissions: PERMISSIONS.map(key => ({ key: key })) }));
    if (p === '/analytics' || p.startsWith('/analytics?')) return jsonResponse(200, legacy ? ANALYTICS : envelope(ANALYTICS));
    if (p === '/analytics/departments') return jsonResponse(200, legacy ? [{ id: 'dept-1', name: 'Operations', total: 4 }] : envelope({ departments: [{ id: 'dept-1', name: 'Operations', total: 4 }] }));
    if (p === '/tasks' || p === '/tasks/') return jsonResponse(200, legacy ? { tasks: [TASK], limit: 100, offset: 0 } : envelope({ tasks: [TASK], limit: 100, offset: 0 }));
    if (p === '/tasks/review-queue' || p === '/reviews') return jsonResponse(200, legacy ? { items: [] } : envelope({ items: [] }));
    if (p === '/tasks/templates' || p === '/task-templates') return jsonResponse(200, envelope({ templates: [{ id: 'template-1', name: 'Weekly report', title: 'Weekly report', description: 'Report template' }] }));
    if (p === '/tasks/recurring' || p === '/task-recurrence-rules') return jsonResponse(200, envelope({ rules: [] }));
    if (/^\/tasks\/[^/]+\/dependencies$/.test(p)) return jsonResponse(200, envelope({ dependencies: [] }));
    if (/^\/tasks\/[^/]+\/comments$/.test(p)) return jsonResponse(200, envelope({ comments: [] }));
    if (/^\/tasks\/[^/]+\/evidence$/.test(p)) return jsonResponse(200, envelope({ evidence: [] }));
    if (/^\/tasks\/[^/]+\/updates$/.test(p)) return jsonResponse(200, envelope({ updates: [] }));
    if (/^\/tasks\/[^/]+$/.test(p)) return jsonResponse(200, envelope(TASK));
    if (p === '/notifications' || p.startsWith('/notifications?')) {
      const data = { items: [{ id: 'notice-1', title: 'Task assigned', link: '/tasks.html', created_at: '2026-12-18T08:00:00Z', read_at: null }], unread: 1 };
      return jsonResponse(200, legacy ? data : envelope(data));
    }
    if (p === '/notifications/preferences') return jsonResponse(200, legacy ? { inApp: true, email: false } : envelope({ inApp: true, email: false }));
    if (p === '/workspace/dashboards' || p.startsWith('/workspace/dashboards/')) return jsonResponse(200, envelope({ dashboards: [] }));
    if (p === '/workspace/settings') return jsonResponse(200, legacy ? { name: 'E2M QA Workspace', completion_rule: 'all_assignees', website: null } : envelope({ name: 'E2M QA Workspace', completion_rule: 'all_assignees', website: null }));
    if (p === '/workspace/directory' || p === '/workspace/people') return jsonResponse(200, legacy ? PEOPLE : envelope({ people: PEOPLE }));
    if (p === '/workspace/departments') return jsonResponse(200, legacy ? [{ id: 'dept-1', name: 'Operations' }] : envelope({ departments: [{ id: 'dept-1', name: 'Operations' }] }));
    if (p === '/workspace/titles') return jsonResponse(200, legacy ? [{ id: 'title-1', name: 'Operations Specialist' }] : envelope({ titles: [{ id: 'title-1', name: 'Operations Specialist' }] }));
    if (p === '/workspace/grants') return jsonResponse(200, legacy ? [] : envelope({ grants: [] }));
    if (p === '/workspace/invite') return jsonResponse(200, legacy ? { code: 'QA-INVITE-CODE', created_at: '2026-12-18T00:00:00Z' } : envelope({ code: 'QA-INVITE-CODE', created_at: '2026-12-18T00:00:00Z' }));
    if (p === '/workspace/audit') return jsonResponse(200, legacy ? [] : envelope({ items: [] }));
    if (p === '/profile') return jsonResponse(200, legacy ? { id: 'qa-owner', full_name: 'QA Owner', email: 'owner@example.test' } : envelope({ id: 'qa-owner', full_name: 'QA Owner', email: 'owner@example.test' }));
    if (p.indexOf('/profile/avatar/') === 0) return jsonResponse(200, legacy ? { url: '' } : envelope({ url: '' }));
    if (p === '/messages/conversations' || p.indexOf('/messages/conversations/') === 0) {
      const data = { conversations: [], messages: [], nextCursor: null };
      return jsonResponse(200, legacy ? data : envelope(data));
    }
    if (p.indexOf('/roles') === 0) return jsonResponse(200, envelope({ roles: [] }));
    if (p.indexOf('/members') === 0) return jsonResponse(200, envelope({ members: PEOPLE }));
    if (p.indexOf('/task-recurrence-rules') === 0) return jsonResponse(200, envelope({ rules: [] }));
    if (method === 'DELETE') return jsonResponse(204, null);
    return jsonResponse(200, legacy ? {} : envelope({}));
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/api/') === 0) {
      let body = null;
      try { body = init && init.body ? JSON.parse(init.body) : null; } catch (_) {}
      const method = (init && init.method) || 'GET';
      return routeResponse(url, method.toUpperCase(), body);
    }
    return realFetch(input, init);
  };
  // Upload UI tests use a deterministic XHR stand-in; actual upload authorization is tested separately.
  window.XMLHttpRequest = function () {
    const x = { upload: {}, headers: {}, status: 0, responseText: '', withCredentials: false, timeout: 0,
      open: function (m, u) { this.method = m; this.url = u; },
      setRequestHeader: function (k, v) { this.headers[k] = v; },
      send: function (body) {
        let parsed = null; try { parsed = JSON.parse(body); } catch (_) {}
        const r = routeResponse(this.url, this.method || 'POST', parsed);
        r.text().then((txt) => { this.status = 200; this.responseText = txt; if (this.upload.onprogress) this.upload.onprogress({ lengthComputable: true, loaded: 100, total: 100 }); if (this.onload) this.onload(); });
      }, abort: function () { if (this.onabort) this.onabort(); }
    };
    return x;
  };
})();</script>"""


@lru_cache(maxsize=64)
def _inline_assets(page_name: str) -> str:
    html_path = PUBLIC_ROOT / f"{page_name}.html"
    if not html_path.is_file():
        raise FileNotFoundError(html_path)
    html = html_path.read_text(encoding="utf-8", errors="replace")
    mock = MOCK_API.replace("__PERMISSIONS__", __import__("json").dumps(PERMISSIONS))
    mock = mock.replace("__USER__", __import__("json").dumps(USER))
    mock = mock.replace("__ANALYTICS__", __import__("json").dumps(ANALYTICS))
    mock = mock.replace("__TASK__", __import__("json").dumps(TASK))
    mock = mock.replace("__PEOPLE__", __import__("json").dumps(PEOPLE))
    if re.search(r"<head[^>]*>", html, flags=re.I):
        html = re.sub(r"(<head[^>]*>)", r"\1" + mock, html, count=1, flags=re.I)
    else:
        html = mock + html

    def replace_link(match: re.Match) -> str:
        tag = match.group(0)
        if "stylesheet" not in tag.lower():
            return tag
        href_match = re.search(r"href=[\"']([^\"']+)[\"']", tag, flags=re.I)
        if not href_match:
            return tag
        href = href_match.group(1)
        path = PUBLIC_ROOT / href.lstrip("/")
        if not path.is_file():
            return tag
        css = path.read_text(encoding="utf-8", errors="replace")
        return f'<style data-e2m-inlined-from="{href}">{css}</style>'

    html = re.sub(r"<link\b[^>]*>", replace_link, html, flags=re.I)

    def replace_script(match: re.Match) -> str:
        tag = match.group(0)
        src_match = re.search(r"src=[\"']([^\"']+)[\"']", tag, flags=re.I)
        if not src_match:
            return tag
        src = src_match.group(1)
        if src.startswith(("http://", "https://", "//", "data:")):
            return tag
        path = PUBLIC_ROOT / src.lstrip("/")
        if not path.is_file():
            return tag
        js = path.read_text(encoding="utf-8", errors="replace")
        return f'<script data-e2m-inlined-from="{src}">{js}</script>'

    html = re.sub(r"<script\b[^>]*>\s*</script>", replace_script, html, flags=re.I | re.S)

    def replace_img(match: re.Match) -> str:
        tag = match.group(0)
        src_match = re.search(r"src=[\"']([^\"']+)[\"']", tag, flags=re.I)
        if not src_match:
            return tag
        src = src_match.group(1)
        if not src.startswith("/"):
            return tag
        path = PUBLIC_ROOT / src.lstrip("/")
        if not path.is_file():
            return tag
        mime = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
        data = base64.b64encode(path.read_bytes()).decode("ascii")
        return tag.replace(src, f"data:{mime};base64,{data}")

    html = re.sub(r"<img\b[^>]*>", replace_img, html, flags=re.I)
    return html


def render_page(page: Page, page_name: str, reduced_motion: bool = False) -> list[str]:
    errors: list[str] = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    if reduced_motion:
        page.emulate_media(reduced_motion="reduce")
    page.set_content(_inline_assets(page_name), wait_until="domcontentloaded", timeout=30000)
    # Allow DOMContentLoaded async page boot and mock fetch promises to settle.
    page.wait_for_timeout(100)
    return errors
