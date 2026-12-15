"""Exercise actual clicks against the static export, not just GET /details/."""
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from unittest.mock import Mock
from urllib.parse import parse_qs, urlsplit

from clash_traffic.server import Server, handler
from clash_traffic.storage import Store

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


class NavigationTests(unittest.TestCase):
    def test_sidebar_and_source_links_preserve_filters(self):
        ui = Path(__file__).resolve().parents[1] / "clash_traffic/static/ui"
        if not (ui / "index.html").exists() or sync_playwright is None:
            self.skipTest("Requires build_frontend.py and Playwright Chromium")
        with sync_playwright() as engine, tempfile.TemporaryDirectory() as tmp:
            if not Path(engine.chromium.executable_path).exists():
                self.skipTest("Playwright Chromium is not installed")
            store = Store(Path(tmp) / "traffic.sqlite3")
            minute = int(time.time() // 60) * 60
            row = dict(minute=minute, node_key="demo-node", node="Demo node",
                       subscription_id="sub", subscription="Demo sub", app_id="demo",
                       app="Demo", chain="Demo node", attribution="match", upload=1, download=2)
            store.record([row], (minute, minute + 1), None, {"started_at": minute}, {"sub": "Demo sub"})
            collector = Mock(status={"connected": True, "last_sample": minute})
            collector.is_alive.return_value = True
            with Server(("127.0.0.1", 0), BaseHTTPRequestHandler) as server:
                port = server.server_address[1]
                server.RequestHandlerClass = handler(store, collector, "test", port)
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                browser = engine.chromium.launch()
                try:
                    page = browser.new_page()
                    page.set_default_timeout(5000)
                    requests = []
                    page.on("request", lambda request: requests.append(
                        (request.resource_type, urlsplit(request.url).path)))
                    page.goto(f"http://127.0.0.1:{port}/?granularity=minute&app=demo")
                    page.locator(".traffic-chart canvas").first.wait_for()
                    page.locator("#details").click()
                    page.locator(".details-card tbody button").first.click()
                    page.locator(".source-card").first.wait_for()
                    page.get_by_role("link", name="修改订阅归属").click()
                    page.locator("#manage[aria-current=page]").wait_for()
                    self.assertEqual(parse_qs(urlsplit(page.url).query)["mapping_node"], ["demo-node"])
                    for link in ("settings", "about", "overview", "details"):
                        page.locator("#" + link).click()
                        page.locator(f"#{link}[aria-current=page]").wait_for()
                        page.locator('#details[href*="app=demo"]').wait_for()
                        filters = parse_qs(urlsplit(page.url).query)
                        self.assertEqual(filters["app"], ["demo"])
                        self.assertEqual(filters["granularity"], ["minute"])
                    page.locator(".details-card tbody button").first.wait_for()
                    page.go_back()
                    page.locator(".traffic-chart canvas").first.wait_for()
                    page.go_forward()
                    page.locator(".details-card tbody button").first.wait_for()
                    self.assertEqual([path for kind, path in requests if kind == "document"], ["/"])
                    self.assertEqual(sum(path == "/api/preferences" for _, path in requests), 1)
                    self.assertEqual(sum(path == "/api/summary" for _, path in requests), 1)
                    page.reload()
                    page.locator(".details-card tbody button").first.wait_for()
                    self.assertEqual(urlsplit(page.url).path, "/details/")
                finally:
                    browser.close()
                    server.shutdown()
                    thread.join()
