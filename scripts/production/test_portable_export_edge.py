"""Exercise the real production nginx routes with disposable local fixtures.

Run after building a web image:
FIGMIG_TEST_NGINX_IMAGE=figmig-web-production-local:local python3 -m unittest \
    discover -s scripts/production -p test_portable_export_edge.py

The ACL service is a strict fixture; this verifies edge routing and credential
isolation, not database-backed authorization or a deployed production service.
"""

import io
import json
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
import uuid
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from apps.converter_app import server as converter


ROOT = Path(__file__).resolve().parents[2]
IMAGE = os.environ.get("FIGMIG_TEST_NGINX_IMAGE", "")
JOB_ID = "0123456789abcdef0123456789abcdef"
COOKIE = "__Host-figmig_job_access=fixture-authorized-session"


@unittest.skipUnless(IMAGE, "set FIGMIG_TEST_NGINX_IMAGE to a local production web image")
class PortableExportEdgeTests(unittest.TestCase):
    def test_exact_job_acl_export_and_sandbox_headers(self):
        with tempfile.TemporaryDirectory(prefix="figmig-export-edge-") as directory:
            self.addCleanup(converter.__setattr__, "JOBS_ROOT", converter.JOBS_ROOT)
            converter.JOBS_ROOT = Path(directory) / "jobs"
            job = converter.JOBS_ROOT / JOB_ID
            (job / "assets").mkdir(parents=True)
            manifest = {"pages": [{"id": "page-1"}], "nodes": [{"id": "node-1"}]}
            (job / "manifest.json").write_text(json.dumps(manifest))
            (job / "assets" / "page.html").write_bytes(b'<script src="payload.js"></script>')
            (job / "assets" / "payload.js").write_bytes(b"window.executed = true")
            auth_requests = []

            class FixtureAcl(BaseHTTPRequestHandler):
                def do_GET(self):
                    auth_requests.append(dict(self.headers))
                    if self.path != "/_internal/job-assets/verify":
                        status = 404
                    elif not self.headers.get("Cookie"):
                        status = 401
                    elif self.headers.get("Cookie") != COOKIE:
                        status = 403
                    elif not self.headers.get("X-Figmig-Original-URI", "").startswith(f"/jobs/{JOB_ID}/"):
                        status = 403
                    else:
                        status = 204
                    self.send_response(status)
                    self.send_header("Content-Length", "0")
                    self.end_headers()

                def log_message(self, *_args):
                    pass

            api = ThreadingHTTPServer(("0.0.0.0", 0), FixtureAcl)
            service = converter.ConverterHTTPServer(
                ("0.0.0.0", 0), converter.ConverterRequestHandler,
                allowed_origins=["https://localhost"],
            )
            for server in (api, service):
                thread = threading.Thread(target=server.serve_forever, daemon=True)
                thread.start()
                self.addCleanup(server.server_close)
                self.addCleanup(server.shutdown)

            config = (ROOT / "deploy/production/nginx.conf").read_text()
            config = config.replace("http://figma-api:8080", f"http://host.docker.internal:{api.server_port}")
            config = config.replace("http://figma-converter-web:8123", f"http://host.docker.internal:{service.server_port}")
            # The unused static MinIO upstream must resolve during nginx -t.
            config = config.replace("http://minio:9000/", "http://127.0.0.1:9/")
            config_file = Path(directory) / "nginx.conf"
            config_file.write_text(config)
            tls = Path(directory) / "tls"
            tls.mkdir()
            subprocess.run([
                "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
                "-keyout", str(tls / "tls.key"), "-out", str(tls / "tls.crt"),
                "-subj", "/CN=localhost", "-days", "1",
            ], check=True, capture_output=True)

            def docker(*args):
                return subprocess.check_output(["docker", *args], text=True, stderr=subprocess.STDOUT).strip()

            identifier = f"figmig-export-audit-{uuid.uuid4().hex[:10]}"
            docker("network", "create", identifier)
            self.addCleanup(docker, "network", "rm", identifier)
            docker(
                "create", "--name", identifier, "--network", identifier,
                "--user", "0:0", "--entrypoint", "nginx",
                "-p", "127.0.0.1::8443", IMAGE, "-g", "daemon off;",
            )
            self.addCleanup(docker, "rm", "-f", identifier)
            docker("cp", str(config_file), f"{identifier}:/etc/nginx/nginx.conf")
            docker("cp", str(tls), f"{identifier}:/etc/nginx/tls")
            docker("start", identifier)
            docker("exec", identifier, "nginx", "-t")
            port = docker("port", identifier, "8443/tcp").rsplit(":", 1)[1]
            origin = f"https://127.0.0.1:{port}"
            context = ssl._create_unverified_context()

            def request(path, cookie="", body=None, method=None):
                headers = {"Content-Type": "application/json"}
                if cookie:
                    headers["Cookie"] = cookie
                if body is not None:
                    body = json.dumps(body).encode()
                req = urllib.request.Request(origin + path, data=body, headers=headers, method=method)
                try:
                    return urllib.request.urlopen(req, context=context, timeout=20)
                except urllib.error.HTTPError as response:
                    return response

            # docker start returns before the TLS listener is necessarily up.
            for attempt in range(30):
                try:
                    with request("/_figmig/job-export/verify") as response:
                        self.assertEqual(response.status, 404)
                    break
                except urllib.error.URLError:
                    if attempt == 29:
                        raise
                    time.sleep(0.1)

            endpoint = f"/api/jobs/{JOB_ID}/save-local-copy"
            payload = {"fileName": "Verified export", "manifest": manifest}
            for cookie, expected in [("", 401), ("invalid=fixture", 403), (COOKIE, 200)]:
                with request(endpoint, cookie, payload) as response:
                    self.assertEqual(response.status, expected)
                    if expected == 200:
                        self.assertIn("attachment", response.headers["Content-Disposition"])
                        with zipfile.ZipFile(io.BytesIO(response.read())) as archive:
                            self.assertEqual(json.loads(archive.read("manifest.json"))["nodes"], manifest["nodes"])
                            self.assertEqual(archive.read("assets/payload.js"), b"window.executed = true")

            for headers in auth_requests:
                self.assertEqual(headers.get("X-Figmig-Original-URI"), f"/jobs/{JOB_ID}/manifest.json")
                self.assertNotIn("Authorization", headers)
            with request(endpoint.replace(JOB_ID, "f" * 32), COOKIE, payload) as response:
                self.assertEqual(response.status, 403)
            with request(endpoint, COOKIE, method="GET") as response:
                self.assertEqual(response.status, 403)
            with request(f"/jobs/{JOB_ID}/assets/page.html", COOKIE) as response:
                self.assertEqual(response.status, 200)
                policies = response.headers.get_all("Content-Security-Policy") or []
                self.assertTrue(any("sandbox;" in policy and "script-src 'none'" in policy for policy in policies))
                self.assertTrue(any("wasm-unsafe-eval" in policy for policy in policies))
                self.assertEqual(response.read(), b'<script src="payload.js"></script>')


if __name__ == "__main__":
    unittest.main()
