from __future__ import annotations

import json
import io
import socket
import tempfile
import threading
import unittest
import zipfile
import urllib.error
import urllib.request
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

from apps.converter_app import server as server_module
from apps.converter_app import pipeline as pipeline_module


class ConverterStartupTests(unittest.TestCase):
    def test_standalone_rejects_nonlocal_hosts_and_public_origins(self):
        for host, url in [("0.0.0.0", None), ("127.0.0.1", "https://example.org")]:
            with self.subTest(host=host, url=url), self.assertRaisesRegex(ValueError, "Standalone"):
                server_module.ConverterHTTPServer(
                    (host, 8123), mock.Mock(), standalone=True, public_base_url=url
                )

    def test_local_editing_marker_only_on_standalone_page(self):
        request = object.__new__(server_module.ConverterRequestHandler)
        request.send_response = mock.Mock()
        request.send_header = mock.Mock()
        request.end_headers = mock.Mock()
        request._serve_static = mock.Mock()
        request.wfile = io.BytesIO()
        request.path = "/design/"
        request.server = mock.Mock(standalone=False)
        request.do_GET()
        request._serve_static.assert_called_once()
        self.assertNotIn(b'data-figmig-local="true"', (server_module.VIEWER_ROOT / "index.html").read_bytes())
        request.server.standalone = True
        request.do_GET()
        self.assertIn(b'data-figmig-local="true"', request.wfile.getvalue())

    def test_bind_failure_preserves_cause_and_closes_socket(self):
        failed_bind = OSError("address in use")
        with mock.patch.object(server_module.ConverterHTTPServer, "server_bind", side_effect=failed_bind), \
                mock.patch("socket.socket") as make_socket:
            with self.assertRaises(OSError) as caught:
                server_module.ConverterHTTPServer(("127.0.0.1", 8123), mock.Mock())
        self.assertIs(caught.exception, failed_bind)
        make_socket.return_value.close.assert_called_once_with()


class _SuccessfulResponse:
    status = 200

    def __enter__(self):
        return self

    def __exit__(self, *_args) -> None:
        return None


class AdminSessionForwardingTests(unittest.TestCase):
    @mock.patch.object(server_module, "urlopen")
    def test_missing_header_and_cookie_fails_without_upstream_request(self, urlopen) -> None:
        with self.assertRaises(server_module.AdminSessionError) as context:
            server_module.validate_admin_session("", "http://api.internal", cookie_header="")
        self.assertEqual(context.exception.status, server_module.HTTPStatus.UNAUTHORIZED)
        urlopen.assert_not_called()

    @mock.patch.object(server_module, "urlopen")
    def test_http_only_cookie_is_forwarded_when_legacy_header_is_empty(self, urlopen) -> None:
        urlopen.return_value = _SuccessfulResponse()
        cookie = "figmig_admin_session=opaque-session"

        server_module.validate_admin_session(
            "",
            "http://api.internal",
            cookie_header=cookie,
        )

        request = urlopen.call_args.args[0]
        headers = {name.lower(): value for name, value in request.header_items()}
        self.assertEqual(headers.get("cookie"), cookie)
        self.assertNotIn(server_module.ADMIN_SESSION_HEADER.lower(), headers)

    @mock.patch.object(server_module, "urlopen")
    def test_legacy_header_takes_precedence_and_cookie_is_not_forwarded(self, urlopen) -> None:
        urlopen.return_value = _SuccessfulResponse()

        server_module.validate_admin_session(
            "legacy-session",
            "http://api.internal",
            cookie_header="figmig_admin_session=browser-session",
        )

        request = urlopen.call_args.args[0]
        headers = {name.lower(): value for name, value in request.header_items()}
        self.assertEqual(
            headers.get(server_module.ADMIN_SESSION_HEADER.lower()),
            "legacy-session",
        )
        self.assertNotIn("cookie", headers)

    @mock.patch.object(server_module, "urlopen")
    def test_rejected_cookie_fails_closed(self, urlopen) -> None:
        urlopen.side_effect = urllib.error.HTTPError(
            "http://api.internal/v1/app-admin/session",
            401,
            "Unauthorized",
            {},
            None,
        )

        with self.assertRaises(server_module.AdminSessionError) as context:
            server_module.validate_admin_session(
                "",
                "http://api.internal",
                cookie_header="figmig_admin_session=invalid",
            )
        self.assertEqual(context.exception.status, server_module.HTTPStatus.UNAUTHORIZED)


class ConverterCorsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory(prefix="figmig-converter-security-")
        self.original_jobs_root = server_module.JOBS_ROOT
        server_module.JOBS_ROOT = Path(self.temporary.name) / "jobs"
        server_module.JOBS_ROOT.mkdir(parents=True)

        probe = socket.socket()
        probe.bind(("127.0.0.1", 0))
        _host, port = probe.getsockname()
        probe.close()
        self.server = server_module.ConverterHTTPServer(
            ("127.0.0.1", port),
            server_module.ConverterRequestHandler,
            allowed_origins=["https://app.example.test"],
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{port}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        server_module.JOBS_ROOT = self.original_jobs_root
        self.temporary.cleanup()

    def options(self, origin: str):
        request = urllib.request.Request(
            f"{self.base_url}/jobs/0123456789ab/manifest.json",
            headers={"Origin": origin},
            method="OPTIONS",
        )
        return urllib.request.urlopen(request, timeout=5)

    def test_exact_origin_is_echoed_without_wildcard(self) -> None:
        with self.options("https://app.example.test") as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(
                response.headers.get("Access-Control-Allow-Origin"),
                "https://app.example.test",
            )
            self.assertNotEqual(response.headers.get("Access-Control-Allow-Origin"), "*")
            self.assertEqual(response.headers.get("Vary"), "Origin")

    def test_unlisted_origin_receives_no_cors_grant(self) -> None:
        with self.options("https://evil.example.test") as response:
            self.assertEqual(response.status, 204)
            self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))

    def test_opaque_null_origin_receives_no_cors_grant(self) -> None:
        with self.options("null") as response:
            self.assertEqual(response.status, 204)
            self.assertIsNone(response.headers.get("Access-Control-Allow-Origin"))

    def test_encoded_asset_traversal_cannot_cross_job_directories(self) -> None:
        first_job = server_module.JOBS_ROOT / "0123456789ab"
        second_job = server_module.JOBS_ROOT / "abcdefabcdef"
        (first_job / "assets").mkdir(parents=True)
        second_job.mkdir(parents=True)
        (second_job / "manifest.json").write_text("private", encoding="utf-8")

        url = (
            f"{self.base_url}/jobs/0123456789ab/assets/"
            "%2e%2e/%2e%2e/abcdefabcdef/manifest.json"
        )
        with self.assertRaises(urllib.error.HTTPError) as context:
            urllib.request.urlopen(url, timeout=5)
        self.assertEqual(context.exception.code, 404)

    def test_health_response_does_not_disclose_jobs_path(self) -> None:
        with urllib.request.urlopen(f"{self.base_url}/health", timeout=5) as response:
            payload = json.loads(response.read())
            self.assertEqual(payload, {"ok": True})
            self.assertNotIn(str(server_module.JOBS_ROOT), str(payload))

    def test_imported_active_assets_are_sandboxed_without_changing_their_bytes(self) -> None:
        assets = server_module.JOBS_ROOT / "0123456789ab" / "assets"
        assets.mkdir(parents=True)
        fixtures = {
            "page.html": b'<script src="payload.js"></script>',
            "payload.js": b'parent.postMessage("executed", "*")',
            "drawing.svg": b'<svg xmlns="http://www.w3.org/2000/svg"><script href="payload.js"/></svg>',
            "font.woff2": b"font-fixture",
        }
        for filename, body in fixtures.items():
            (assets / filename).write_bytes(body)
            with self.subTest(filename=filename):
                with urllib.request.urlopen(
                    f"{self.base_url}/jobs/0123456789ab/assets/{filename}", timeout=5,
                ) as response:
                    self.assertEqual(response.read(), body)
                    policy = response.headers.get("Content-Security-Policy", "")
                    directives = [directive.strip() for directive in policy.split(";")]
                    self.assertIn("sandbox", directives)
                    self.assertIn("script-src 'none'", directives)
                    self.assertIn("form-action 'none'", directives)
                    self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")

        request = urllib.request.Request(
            f"{self.base_url}/jobs/0123456789ab/assets/drawing.svg",
            headers={"Range": "bytes=0-3"},
        )
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.status, 206)
            self.assertEqual(response.read(), b"<svg")
            self.assertIn("sandbox", response.headers.get("Content-Security-Policy", ""))

    def test_oversized_native_zip_is_rejected_without_a_partial_job(self) -> None:
        archive_bytes = io.BytesIO()
        with zipfile.ZipFile(archive_bytes, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("canvas.fig", b"x" * 4096)
            archive.writestr("meta.json", b"{}")
            archive.writestr("thumbnail.png", b"png")
        boundary = "figmig-test-native-zip"
        multipart = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="compressed.fig"\r\n'
            'Content-Type: application/octet-stream\r\n\r\n'
        ).encode() + archive_bytes.getvalue() + f"\r\n--{boundary}--\r\n".encode()
        request = urllib.request.Request(
            f"{self.base_url}/api/convert", data=multipart,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        with mock.patch.object(pipeline_module, "MAX_FIG_BUNDLE_MEMBER_BYTES", 1024), \
             mock.patch.object(pipeline_module, "run_decoder") as decoder:
            with self.assertRaises(urllib.error.HTTPError) as context:
                urllib.request.urlopen(request, timeout=5)
            self.assertEqual(context.exception.code, 400)
            self.assertIn("expanded-size", json.loads(context.exception.read())["error"])
            decoder.assert_not_called()
        self.assertEqual(list(server_module.JOBS_ROOT.iterdir()), [])

    def test_invite_token_path_is_rejected(self) -> None:
        with urllib.request.urlopen(f"{self.base_url}/invite/", timeout=5) as response:
            self.assertEqual(response.status, 200)

        with self.assertRaises(urllib.error.HTTPError) as context:
            urllib.request.urlopen(
                f"{self.base_url}/invite/legacy-token-path",
                timeout=5,
            )
        self.assertEqual(context.exception.code, 404)

    def test_share_token_path_is_rejected(self) -> None:
        with urllib.request.urlopen(f"{self.base_url}/share/", timeout=5) as response:
            self.assertEqual(response.status, 200)

        with self.assertRaises(urllib.error.HTTPError) as context:
            urllib.request.urlopen(
                f"{self.base_url}/share/fmshr_{'S' * 43}",
                timeout=5,
            )
        self.assertEqual(context.exception.code, 404)

    def test_capability_values_are_redacted_from_request_logs(self) -> None:
        invite_token = "fmwi_" + ("S" * 43)
        share_token = "fmshr_" + ("T" * 43)
        export_job_id = "0123456789abcdef0123456789abcdef"
        query_secret = "query-secret-must-not-be-logged"
        captured = io.StringIO()
        with redirect_stderr(captured):
            with self.assertRaises(urllib.error.HTTPError) as context:
                urllib.request.urlopen(
                    f"{self.base_url}/invite/{invite_token}?token={query_secret}",
                    timeout=5,
                )
            self.assertEqual(context.exception.code, 404)
            with self.assertRaises(urllib.error.HTTPError) as share_context:
                urllib.request.urlopen(
                    f"{self.base_url}/share/{share_token}?token={query_secret}",
                    timeout=5,
                )
            self.assertEqual(share_context.exception.code, 404)
            with self.assertRaises(urllib.error.HTTPError) as export_context:
                urllib.request.urlopen(
                    f"{self.base_url}/api/jobs/{export_job_id}/save-local-copy",
                    timeout=5,
                )
            self.assertEqual(export_context.exception.code, 404)

        logged = captured.getvalue()
        self.assertNotIn(invite_token, logged)
        self.assertNotIn(share_token, logged)
        self.assertNotIn(query_secret, logged)
        self.assertNotIn(export_job_id, logged)
        self.assertIn("/invite/<redacted>", logged)
        self.assertIn("/share/<redacted>", logged)
        self.assertIn("/api/jobs/<redacted>/save-local-copy", logged)


if __name__ == "__main__":
    unittest.main()
