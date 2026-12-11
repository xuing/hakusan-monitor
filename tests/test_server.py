import http.client
import json
import os
import re
import socket
import sqlite3
import tempfile
import threading
import time
import unittest
from unittest.mock import patch

from backend import llms_txt
from backend.server import (
    CFG, SITE, Engine, Handler, ThreadingHTTPServer, _normalize_alt_path, alt_shadows_main, build_id,
    load_static_assets,
)


class _FakeEngine:
    src = type("Src", (), {"policy_snapshot": None, "singularity": None})()

    def subscribe(self):
        raise AssertionError("HEAD must not subscribe")

    def request_refresh(self):
        return {"accepted": True, "retry_after": 0}


class _AnsweringEngine(_FakeEngine):
    """An engine that has an answer for every GET endpoint."""
    jobs = type("Jobs", (), {"enabled": True, "payload": lambda self: {"status": "idle"}})()
    store = type("Store", (), {"login_history": lambda self, since, until, points: [],
                               "visit_stats": lambda self, days: {"days": days}})()

    def snapshot(self):
        return {"schema_version": 1}

    def health(self):
        return {"ok": True}

    def meta(self):
        return {}

    def login_snapshot(self):
        return {"nodes": []}

    def policy_source(self):
        return {}


class ServerBehaviorTests(unittest.TestCase):
    def request(self, method, path, *, frontend=None, static_assets=None,
                alt_frontend=None, alt_assets=None, alt_path=None, engine=None, headers=None):
        missing = object()
        old_engine = getattr(Handler, "engine", missing)
        old_static_assets = Handler.static_assets
        old_alt_assets = Handler.alt_assets
        old_alt_path = CFG["alt_ui_path"]
        Handler.engine = _FakeEngine() if engine is None else engine
        Handler.static_assets = (static_assets if static_assets is not None
                                 else load_static_assets(frontend) if frontend else {})
        Handler.alt_assets = (alt_assets if alt_assets is not None
                              else load_static_assets(alt_frontend) if alt_frontend else {})
        if alt_path is not None:
            CFG["alt_ui_path"] = _normalize_alt_path(alt_path)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=2)
            conn.request(method, path, headers=headers or {})
            response = conn.getresponse()
            body = response.read()
            result = response.status, response.getheaders(), body
            conn.close()
            return result
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)
            if old_engine is missing:
                delattr(Handler, "engine")
            else:
                Handler.engine = old_engine
            Handler.static_assets = old_static_assets
            Handler.alt_assets = old_alt_assets
            CFG["alt_ui_path"] = old_alt_path

    def test_head_stream_is_rejected_without_subscribing(self):
        status, _, body = self.request("HEAD", "/api/stream")
        self.assertEqual(status, 405)
        self.assertEqual(body, b"")

    def test_only_a_browser_opening_a_page_is_a_visit(self):
        visits = []

        class Store:
            def visitor_id(self, ip, user_agent):
                return user_agent

            def record_visit(self, visitor, ts):
                visits.append(visitor)

        engine = _FakeEngine()
        engine.store = Store()
        browser = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0",
                   "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}
        with tempfile.TemporaryDirectory() as frontend:
            with open(os.path.join(frontend, "index.html"), "w") as f:
                f.write("spa")
            get = lambda path, headers: self.request("GET", path, frontend=frontend, engine=engine, headers=headers)[0]
            self.assertEqual(get("/", browser), 200)
            self.assertEqual(get("/analytics", browser), 200)
            self.assertEqual(len(visits), 2)
            # a link checker fetching the page with Python urllib: what it sends, captured from urllib.request
            self.assertEqual(get("/", {"User-Agent": "Python-urllib/3.14", "Accept-Encoding": "identity"}), 200)
            # a probe that takes anything, and a crawler that asks for HTML under its own name
            self.assertEqual(get("/", {"User-Agent": "kube-probe/1.31", "Accept": "*/*"}), 200)
            self.assertEqual(get("/", {**browser, "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)"}), 200)
            self.assertEqual(len(visits), 2)

    def test_llms_txt_names_only_endpoints_the_server_answers(self):
        engine = _AnsweringEngine()
        status, headers, body = self.request("GET", "/llms.txt", engine=engine, headers={"Accept": "*/*"})
        self.assertEqual(status, 200)
        self.assertEqual(dict(headers)["Content-Type"], "text/markdown; charset=utf-8")
        text = body.decode()
        site = SITE.public(None)
        self.assertTrue(text.startswith(f"# {site['name']} Monitor\n\n> "), text[:80])
        self.assertIn(site["cluster"], text)
        links = re.findall(r"\]\(([^)]+)\)", text)
        self.assertIn("api/snapshot", links)
        self.assertIn("api/analytics", links)
        for link in links:                                  # relative to /llms.txt
            if link == "api/stream":                        # a stream never ends: HEAD says it is GET-only
                status, headers, _ = self.request("HEAD", "/" + link, engine=engine)
                self.assertEqual((status, dict(headers)["Allow"]), (405, "GET"))
                continue
            status, _, answer = self.request("GET", "/" + link, engine=engine)
            self.assertEqual(status, 200, f"{link}: {answer[:80]!r}")
        self.assertEqual(self.request("GET", "/api/no-such-endpoint", engine=engine)[0], 404)
        # the page follows the running instance: no job history, no Analytics link
        with patch.object(type(engine.jobs), "enabled", False):
            self.assertNotIn(b"api/analytics", self.request("GET", "/llms.txt", engine=engine)[2])
        status, _, body = self.request("HEAD", "/llms.txt", engine=engine)
        self.assertEqual((status, body), (200, b""))

    def test_llms_txt_lists_an_endpoint_only_while_it_is_served(self):
        said = dict(name="Site", cluster="c1", org="Org", interval=120, analytics_interval=1800, mask_users=False)
        full = llms_txt.render(**said, login_nodes=True, job_history=True)
        self.assertIn("Slurm cluster c1 (Org)", full)
        self.assertIn("sampled about every 2 min", full)
        self.assertIn("recomputed about every 30 min", full)
        self.assertIn("with the user's login name (`user_name`)", full)
        self.assertIn("with a masked user name (`user_name`)", llms_txt.render(**{**said, "mask_users": True},
                                                                               login_nodes=True, job_history=True))
        bare = llms_txt.render(**{**said, "org": "", "interval": 90}, login_nodes=False, job_history=False)
        self.assertIn("Slurm cluster c1:", bare)
        self.assertIn("sampled about every 90 s", bare)
        for gone in ("api/login-nodes", "api/analytics", "job history", "Job history"):
            self.assertIn(gone, full)
            self.assertNotIn(gone, bare)
        self.assertEqual([llms_txt._every(s) for s in (7200, 3601, 2.5, 59)], ["2 h", "3601 s", "2.5 s", "59 s"])

    def test_missing_asset_and_robots_do_not_fall_back_to_spa(self):
        with tempfile.TemporaryDirectory() as frontend:
            with open(os.path.join(frontend, "index.html"), "w") as f:
                f.write("spa")
            assets = os.path.join(frontend, "assets")
            os.mkdir(assets)
            with open(os.path.join(assets, "app-abcdefgh.js"), "w") as f:
                f.write("console.log('ok')")
            status, headers, body = self.request(
                "GET", "/assets/app-abcdefgh.js", frontend=frontend, headers={"Accept": "*/*"})
            self.assertEqual(status, 200)
            self.assertEqual(body, b"console.log('ok')")
            self.assertEqual(dict(headers)["Cache-Control"], "public, max-age=31536000, immutable")
            status, _, _ = self.request("GET", "/robots.txt", frontend=frontend, headers={"Accept": "text/plain"})
            self.assertEqual(status, 404)
            status, _, _ = self.request("GET", "/assets/missing.js", frontend=frontend, headers={"Accept": "*/*"})
            self.assertEqual(status, 404)
            status, _, body = self.request("GET", "/app/route", frontend=frontend, headers={"Accept": "text/html"})
            self.assertEqual(status, 200)
            self.assertEqual(body, b"spa")

    def test_static_requests_cannot_escape_the_startup_allowlist(self):
        with tempfile.TemporaryDirectory() as parent:
            frontend = os.path.join(parent, "dist")
            os.mkdir(frontend)
            with open(os.path.join(frontend, "index.html"), "w") as f:
                f.write("spa")
            secret = os.path.join(parent, "secret.txt")
            with open(secret, "w") as f:
                f.write("not-for-http")
            os.symlink(secret, os.path.join(frontend, "leak.txt"))
            static_assets = load_static_assets(frontend)

            attempts = ("/../secret.txt", "/%2e%2e/secret.txt",
                        "/..%2fsecret.txt", "/leak.txt")
            with patch("builtins.open", side_effect=AssertionError("request accessed the filesystem")), \
                    patch("backend.server.os.path.isfile",
                          side_effect=AssertionError("request accessed the filesystem")):
                for path in attempts:
                    with self.subTest(path=path):
                        status, _, body = self.request(
                            "GET", path, static_assets=static_assets, headers={"Accept": "*/*"})
                        self.assertEqual(status, 404)
                        self.assertNotIn(b"not-for-http", body)

    def test_alt_ui_mount_serves_static_spa_redirects_and_apis(self):
        with tempfile.TemporaryDirectory() as main_dir, tempfile.TemporaryDirectory() as alt_dir:
            with open(os.path.join(main_dir, "index.html"), "w") as f:
                f.write("main-spa")
            with open(os.path.join(alt_dir, "index.html"), "w") as f:
                f.write("agy-spa")
            assets = os.path.join(alt_dir, "assets")
            os.mkdir(assets)
            with open(os.path.join(assets, "app-abcdefgh.js"), "w") as f:
                f.write("console.log('agy')")

            # Redirect without trailing slash preserves relative base behind a proxy
            status, headers, _ = self.request(
                "GET", "/agy?lang=zh", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy")
            self.assertEqual(status, 302)
            self.assertEqual(dict(headers)["Location"], "agy/?lang=zh")

            # Index, hashed assets, and extensionless SPA fallback come from alt_assets
            status, _, body = self.request(
                "GET", "/agy/", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy",
                headers={"Accept": "text/html"})
            self.assertEqual(status, 200)
            self.assertEqual(body, b"agy-spa")

            status, headers, body = self.request(
                "GET", "/agy/assets/app-abcdefgh.js", frontend=main_dir, alt_frontend=alt_dir,
                alt_path="/agy", headers={"Accept": "*/*"})
            self.assertEqual(status, 200)
            self.assertEqual(body, b"console.log('agy')")
            self.assertEqual(dict(headers)["Cache-Control"], "public, max-age=31536000, immutable")

            status, _, body = self.request(
                "GET", "/agy/explore", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy",
                headers={"Accept": "text/html"})
            self.assertEqual(status, 200)
            self.assertEqual(body, b"agy-spa")

            for missing in ("/agy/assets/missing.js", "/agy/robots.txt"):
                status, _, _ = self.request(
                    "GET", missing, frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy",
                    headers={"Accept": "text/plain"})
                self.assertEqual(status, 404)

            # /agy/api/* maps cleanly onto backend API handlers
            status, _, body = self.request(
                "HEAD", "/agy/api/stream", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy")
            self.assertEqual(status, 405)
            self.assertEqual(body, b"")

            status, _, body = self.request(
                "POST", "/agy/api/refresh", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy")
            self.assertEqual(status, 202)
            self.assertEqual(json.loads(body), {"accepted": True, "retry_after": 0})

            status, _, body = self.request(
                "GET", "/agy/api/site", frontend=main_dir, alt_frontend=alt_dir, alt_path="/agy")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)["alt_ui"], {"path": "agy/"})

            # /api/site omits alt_ui when alt UI is not loaded
            status, _, body = self.request("GET", "/api/site", frontend=main_dir, alt_path="/agy")
            self.assertEqual(status, 200)
            self.assertNotIn("alt_ui", json.loads(body))

    def test_alt_ui_requests_cannot_escape_the_startup_allowlist(self):
        with tempfile.TemporaryDirectory() as parent:
            alt_dir = os.path.join(parent, "alt")
            os.mkdir(alt_dir)
            with open(os.path.join(alt_dir, "index.html"), "w") as f:
                f.write("agy-spa")
            secret = os.path.join(parent, "secret.txt")
            with open(secret, "w") as f:
                f.write("not-for-http")
            os.symlink(secret, os.path.join(alt_dir, "leak.txt"))
            alt_assets = load_static_assets(alt_dir)

            attempts = ("/agy/../secret.txt", "/agy/%2e%2e/secret.txt", "/agy/leak.txt")
            with patch("builtins.open", side_effect=AssertionError("request accessed the filesystem")), \
                    patch("backend.server.os.path.isfile",
                          side_effect=AssertionError("request accessed the filesystem")):
                for path in attempts:
                    with self.subTest(path=path):
                        status, _, body = self.request(
                            "GET", path, alt_assets=alt_assets, alt_path="/agy",
                            headers={"Accept": "*/*"})
                        self.assertEqual(status, 404)
                        self.assertNotIn(b"not-for-http", body)

    def test_normalize_alt_path_rejects_unsafe_prefixes(self):
        self.assertEqual(_normalize_alt_path("/agy/"), "/agy")
        self.assertEqual(_normalize_alt_path("agy"), "/agy")
        self.assertEqual(_normalize_alt_path(""), "")
        self.assertEqual(_normalize_alt_path("/api/foo"), "")
        self.assertEqual(_normalize_alt_path("/../etc"), "")
        self.assertEqual(_normalize_alt_path("/agy/../x"), "")
        self.assertEqual(_normalize_alt_path("/new:ui"), "")
        self.assertEqual(_normalize_alt_path("/a%2e%2e"), "")
        self.assertEqual(_normalize_alt_path("/v2.1/ui"), "/v2.1/ui")

    def test_alt_ui_prefix_never_hides_main_build_files(self):
        main_assets = {"/index.html": None, "/assets/app-1.js": None, "/robots.txt": None}
        self.assertTrue(alt_shadows_main("/assets", main_assets))
        self.assertTrue(alt_shadows_main("/robots.txt", main_assets))
        self.assertFalse(alt_shadows_main("/agy", main_assets))
        self.assertFalse(alt_shadows_main("/asset", main_assets))
        self.assertFalse(alt_shadows_main("", main_assets))

    def test_login_snapshot_never_fetches_in_request_thread(self):
        engine = object.__new__(Engine)
        engine.login_nodes = None
        engine.cfg = {"login_nodes": "node=a@b", "source": "ssh", "login_interval": 300}
        engine.login = _ExplodingLogin()

        payload = engine.login_snapshot()

        self.assertTrue(payload["warming_up"])
        self.assertEqual(payload["nodes"], [])
        self.assertEqual(engine.login.calls, 0)


class PublicRedirectTests(unittest.TestCase):
    def _decide(self, ip, headers=None, url="http://host.example/hakusan"):
        from backend import server
        fake = type("H", (), {"headers": headers or {}, "client_address": (ip, 0)})()
        old = server.CFG["public_url"]
        server.CFG["public_url"] = url
        try:
            return Handler._should_redirect_public(fake)
        finally:
            server.CFG["public_url"] = old

    def test_direct_remote_page_requests_redirect(self):
        self.assertTrue(self._decide("150.65.181.206"))

    def test_proxy_local_and_disabled_do_not(self):
        self.assertFalse(self._decide("172.17.0.2", {"X-Forwarded-For": "10.0.0.1"}))
        self.assertFalse(self._decide("127.0.0.1"))
        self.assertFalse(self._decide("::ffff:127.0.0.1"))
        self.assertFalse(self._decide("150.65.181.206", url=""))


class RefreshTests(unittest.TestCase):
    def _engine(self, last_attempt):
        import threading
        engine = object.__new__(Engine)
        engine.cfg = {"refresh_min_interval": 15.0}
        engine._lock = threading.Lock()
        engine._fetch_lock = threading.Lock()
        engine._wake = threading.Event()
        engine._last_attempt = last_attempt
        return engine

    def test_wakes_the_sampler_once_the_interval_has_passed(self):
        engine = self._engine(last_attempt=1000.0)
        self.assertEqual(engine.request_refresh(now=1015.0), {"accepted": True, "retry_after": 0})
        self.assertTrue(engine._wake.is_set())
        # a second click before the sampler starts is not another sample
        self.assertFalse(engine.request_refresh(now=1016.0)["accepted"])

    def test_refuses_within_the_interval_and_says_how_long(self):
        engine = self._engine(last_attempt=1000.0)
        self.assertEqual(engine.request_refresh(now=1004.2), {"accepted": False, "retry_after": 11})
        self.assertFalse(engine._wake.is_set())

    def test_a_click_during_a_long_collection_queues_the_next_one(self):
        engine = self._engine(last_attempt=1000.0)
        with engine._fetch_lock:   # still collecting, started 20 s ago
            self.assertTrue(engine.request_refresh(now=1020.0)["accepted"])
            self.assertTrue(engine._wake.is_set())
            self.assertTrue(engine.request_refresh(now=1021.0)["queued"])

    def test_interval_never_goes_below_15_seconds(self):
        import importlib
        import os
        from backend import server
        old = os.environ.get("HM_REFRESH_MIN_INTERVAL")
        os.environ["HM_REFRESH_MIN_INTERVAL"] = "3"
        try:
            self.assertEqual(importlib.reload(server).CFG["refresh_min_interval"], 15.0)
        finally:
            if old is None:
                os.environ.pop("HM_REFRESH_MIN_INTERVAL")
            else:
                os.environ["HM_REFRESH_MIN_INTERVAL"] = old
            importlib.reload(server)


class PublicLocationTests(unittest.TestCase):
    def test_keeps_ordinary_paths_and_queries(self):
        from backend.server import public_location
        self.assertEqual(public_location("http://h/hakusan", "/analytics", "view=cpu"),
                         "http://h/hakusan/analytics?view=cpu")
        self.assertEqual(public_location("http://h/hakusan", "/nodes%20x", ""), "http://h/hakusan/nodes%20x")

    def test_control_characters_cannot_split_the_header(self):
        from backend.server import public_location
        loc = public_location("http://h/hakusan", "/a\r\nSet-Cookie: x=1", "q=\r\nX: y")
        self.assertNotIn("\r", loc)
        self.assertNotIn("\n", loc)
        self.assertEqual(loc, "http://h/hakusan/a%0D%0ASet-Cookie:%20x=1?q=%0D%0AX:%20y")


class _ExplodingLogin:
    calls = 0

    def fetch(self, _now):
        self.calls += 1
        raise AssertionError("request thread must not collect")


class _OneNodeSource:
    policy_snapshot = None

    def fetch(self):
        node = {"name": "n1", "state": ["IDLE"], "partitions": ["P"], "cpus": 4, "alloc_cpus": 0,
                "real_memory": 4096, "alloc_memory": 0, "gres": "", "gres_used": ""}
        return {"nodes": [node]}, {"jobs": []}

    def slurm_version(self, _nodes):
        return "25.05"


class _LockedStore:
    def record(self, _snap, _ts):
        raise sqlite3.OperationalError("database is locked")


class PersistTests(unittest.TestCase):
    def test_database_error_keeps_the_sample_fresh_and_reports_it_apart(self):
        engine = object.__new__(Engine)
        engine.cfg = {"mask_users": False, "refresh_min_interval": 15, "source": "mock",
                      "cpu_probe_interval": 900}
        engine.src, engine.store = _OneNodeSource(), _LockedStore()
        engine.latest = engine.error = engine.store_error = None
        engine.fail_count = engine._n = 0
        engine._ready = threading.Event()
        sent = []
        engine._broadcast = sent.append
        engine._sample_login = lambda _now: None

        snap = engine._collect()

        self.assertIs(engine.latest, snap)
        self.assertFalse(snap["stale"])
        self.assertEqual(sent, [snap])
        health = engine.health()
        self.assertTrue(health["ok"])
        self.assertIsNone(health["error"])
        self.assertIn("database is locked", health["store_error"])


class LoginCadenceTests(unittest.TestCase):
    def test_cluster_sample_never_waits_for_login_nodes(self):
        engine = object.__new__(Engine)
        engine.cfg = {"mask_users": False, "refresh_min_interval": 15, "source": "mock",
                      "cpu_probe_interval": 900}
        engine.src, engine.store = _OneNodeSource(), _LockedStore()
        engine.latest = engine.error = engine.store_error = None
        engine.fail_count = engine._n = 0
        engine._ready = threading.Event()
        engine._broadcast = lambda _snap: None
        engine.login = _ExplodingLogin()

        engine._collect()

        self.assertEqual(engine.login.calls, 0)


class BuildIdTests(unittest.TestCase):
    def test_reads_the_entry_script_hash_from_the_page(self):
        page = b'<script type="module" crossorigin src="./assets/index-DixYhMJH.js"></script>'
        self.assertEqual(build_id({"/index.html": (page, ".html", "index.html")}), "DixYhMJH")
        self.assertEqual(build_id({}), "")


class IdleConnectionTests(unittest.TestCase):
    def test_a_silent_client_is_dropped_after_the_timeout(self):
        self.assertIsNotNone(Handler.timeout)
        with patch.object(Handler, "timeout", 0.3):
            server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                sock = socket.create_connection(("127.0.0.1", server.server_port), timeout=3)
                start = time.monotonic()
                self.assertEqual(sock.recv(1), b"")      # closed by the server, not by us
                self.assertLess(time.monotonic() - start, 2)
                sock.close()
            finally:
                server.shutdown()
                server.server_close()
                thread.join(timeout=2)


if __name__ == "__main__":
    unittest.main()
