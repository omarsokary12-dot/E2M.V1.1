# E2M Browser UI Suite (200 cases)

This suite renders the project's actual HTML, CSS, shared JavaScript, and feature modules in Chromium. Same-origin API responses are replaced with isolated deterministic fixtures. It validates browser rendering, DOM behavior, controls, responsive layout, accessibility hooks, and reveal-motion state; it is **not** a live Express/Supabase integration test.

## Install on Windows

```powershell
py -m pip install -r tests/ui/requirements.txt
py -m playwright install chromium
$env:PYTHONPATH = "tests/ui"
py -m pytest tests/ui/test_ui_200.py -q
```

## Install on macOS/Linux

```bash
python3 -m pip install -r tests/ui/requirements.txt
python3 -m playwright install chromium
PYTHONPATH=tests/ui python3 -m pytest tests/ui/test_ui_200.py -q
```

If Chromium is already installed, set `E2M_CHROMIUM_EXECUTABLE` to its full path. Otherwise Playwright uses its managed Chromium download.

The suite includes exactly 200 cases (`UI-001` through `UI-200`). Root command `npm run test:ui` invokes the same suite; `npm run test:all` runs the Node suite followed by the browser suite (install Python requirements first). A pass means the asserted browser behavior passed against the isolated API fixtures and the source files loaded by the harness. Backend, real Supabase, PostgreSQL RLS, and production browser-origin behavior require separate integration tests.
