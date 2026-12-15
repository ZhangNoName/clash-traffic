import json
import os
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from unittest.mock import call, patch

from clash_traffic.core import Mihomo
from clash_traffic.server import Server, handler
from clash_traffic.storage import Store


class FakeCollector:
    status={'connected':True,'last_sample':time.time(),'started_at':time.time(),'totals':{}}
    def is_alive(self):return True


class MihomoTests(unittest.TestCase):
    def test_rechecks_managed_socket_after_using_legacy_socket(self):
        client = Mihomo()
        managed_path = f"/var/run/clash-verge-service/users/{os.getuid()}/verge-mihomo.sock"
        legacy_path = "/tmp/verge/verge-mihomo.sock"
        for error in (FileNotFoundError, ConnectionRefusedError):
            with self.subTest(error=error), patch.object(client, "_get") as request:
                request.side_effect = [error(), {"legacy": True}, {"managed": True}]
                self.assertEqual(client.get("/version"), {"legacy": True})
                self.assertEqual(client.get("/version"), {"managed": True})
                self.assertEqual(request.call_args_list, [
                    call(managed_path, "/version"),
                    call(legacy_path, "/version"),
                    call(managed_path, "/version"),
                ])

    def test_explicit_socket_never_falls_back(self):
        client = Mihomo("/custom/mihomo.sock")
        with patch.object(client, "_get", side_effect=FileNotFoundError) as request:
            with self.assertRaises(FileNotFoundError):
                client.get("/version")
            request.assert_called_once_with("/custom/mihomo.sock", "/version")


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.store=Store(Path(self.temp.name)/'db.sqlite3')
        self.server=Server(('127.0.0.1',0),BaseHTTPRequestHandler)
        self.port=self.server.server_address[1]
        self.server.RequestHandlerClass=handler(self.store,FakeCollector(),'test-csrf',self.port)
        self.thread=threading.Thread(target=self.server.serve_forever,kwargs={'poll_interval':0.02},daemon=True)
        self.thread.start()
    def tearDown(self):
        self.server.shutdown();self.thread.join();self.server.server_close();self.temp.cleanup()
    def call(self,path,method='GET',body=None,headers=None):
        client=HTTPConnection('127.0.0.1',self.port,timeout=2)
        try:
            client.request(method,path,json.dumps(body) if body is not None else None,headers or {})
            response=client.getresponse();return response.status,dict(response.getheaders()),response.read()
        finally:client.close()
    def auth(self):return {'Origin':f'http://127.0.0.1:{self.port}','X-CSRF-Token':'test-csrf','Content-Type':'application/json'}
    def test_status_and_security_headers(self):
        code,headers,data=self.call('/api/status');self.assertEqual(code,200)
        self.assertEqual(json.loads(data)['csrf'],'test-csrf')
        self.assertEqual(headers['Cache-Control'],'no-store');self.assertIn("frame-ancestors 'none'",headers['Content-Security-Policy'])
        self.assertNotIn('Access-Control-Allow-Origin',headers)
    def test_static_head_has_no_body_and_never_queries_usage(self):
        status, headers, body = self.call('/', 'HEAD')
        self.assertEqual(status, 200)
        self.assertEqual(int(headers['Content-Length']), len(self.call('/')[2]))
        self.assertEqual(body, b'')
        with patch.object(self.store, 'summary') as summary:
            self.assertEqual(self.call('/api/summary', 'HEAD')[0], 405)
            summary.assert_not_called()

    def test_concurrent_dashboard_startup(self):
        # Reproduce the burst of scripts, styles and initial API reads, even
        # on a checkout where Next.js has not yet built its static chunks.
        paths = ["/app.js", "/style.css", "/vendor/flatpickr/flatpickr.min.js"] * 4
        paths += ["/", "/api/status", "/api/preferences"]
        ready = threading.Barrier(len(paths), timeout=5)

        def load(path):
            ready.wait()
            code, _, data = self.call(path)
            self.assertEqual(code, 200, path)
            self.assertTrue(data, path)

        with ThreadPoolExecutor(max_workers=len(paths)) as pool:
            list(pool.map(load, paths))

    def test_host_rebinding_rejected(self):
        self.assertEqual(self.call('/api/summary',headers={'Host':'attacker.example'})[0],403)
    def test_cross_origin_and_missing_token_rejected(self):
        body={'retention_days':0,'max_mb':8}
        self.assertEqual(self.call('/api/settings','POST',body)[0],403)
        headers=self.auth();headers['Origin']='https://attacker.example'
        self.assertEqual(self.call('/api/settings','POST',body,headers)[0],403)
    def test_settings_round_trip(self):
        code,_,data=self.call('/api/settings','POST',{'retention_days':90,'max_mb':64},self.auth())
        self.assertEqual(code,200);self.assertEqual(json.loads(data)['settings'],{'retention_days':90,'max_mb':64})
    def test_preferences_security_and_round_trip(self):
        body={'chart_type':'line','app_mode':'separate','detail_mode':'sources'}
        self.assertEqual(self.call('/api/preferences','POST',body)[0],403)
        self.assertEqual(self.call('/api/preferences','POST',body,self.auth())[0],200)
        self.assertEqual(json.loads(self.call('/api/preferences')[2]),body)
        self.assertEqual(self.call('/api/preferences','POST',{'chart_type':'invalid'},self.auth())[0],400)
        self.assertEqual(json.loads(self.call('/api/preferences')[2]),body)
    def test_cleanup_needs_explicit_confirmation(self):
        self.assertEqual(self.call('/api/cleanup','POST',{'scope':'all'},self.auth())[0],400)
        self.assertEqual(self.call('/api/cleanup','POST',{'scope':'all','confirm':True},self.auth())[0],200)
    def test_range_validation_and_no_arbitrary_paths(self):
        self.assertEqual(self.call('/api/summary?from=bad')[0],400)
        self.assertEqual(self.call('/api/summary?group=invalid')[0],400)
        self.assertEqual(self.call('/../../traffic.sqlite3')[0],404)
    def test_next_export_routes_and_csp(self):
        from clash_traffic.web_assets import WebAssets
        root=Path(__file__).parents[1]/'clash_traffic/static/ui'
        if not (root/'index.html').exists():self.skipTest('Build frontend first')
        for route in ['/','/details/','/settings/','/mapping/','/about/','/manual/index.html']:
            code,headers,body=self.call(route)
            self.assertEqual(code,200)
            self.assertTrue(headers['Content-Type'].startswith('text/html'))
            self.assertIn("'sha256-",headers['Content-Security-Policy'])
            script_policy=headers['Content-Security-Policy'].split('script-src ')[1].split(';')[0]
            self.assertNotIn('unsafe-inline',script_policy)
            self.assertNotIn('unsafe-eval',script_policy)
        asset=next(name for name in WebAssets(root).files if name.startswith('/_next/') and name.endswith('.js'))
        self.assertEqual(self.call(asset)[0],200)
        self.assertEqual(self.call('/_next/%2e%2e/%2e%2e/traffic.sqlite3')[0],404)
    def test_html_assets_and_csv(self):
        for url,kind in [('/','text/html'),('/app.js','text/javascript'),('/style.css','text/css'),('/api/export.csv','text/csv'),('/vendor/flatpickr/flatpickr.min.js','text/javascript'),('/vendor/flatpickr/zh.js','text/javascript'),('/vendor/flatpickr/flatpickr.min.css','text/css')]:
            status,headers,_=self.call(url);self.assertEqual(status,200);self.assertTrue(headers['Content-Type'].startswith(kind))


if __name__=='__main__':unittest.main()
