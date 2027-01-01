from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import shutil
import subprocess
import tempfile
import threading
import traceback
import uuid
from email import policy
from email.parser import BytesParser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlparse
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


if __package__ in {None, ""}:
    import sys

    ROOT = Path(__file__).resolve().parents[2]
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from apps.converter_app.pipeline import (
        FigArchiveError,
        convert_fig_to_manifest,
        ensure_browser_manifest_transport,
    )
    from apps.converter_app.parity_corpus import (
        MAX_CORPUS_FILE_BYTES,
        ParityCorpusService,
    )
    from apps.converter_app.portable_snapshot import (
        MAX_PORTABLE_ASSET_BYTES,
        MAX_PORTABLE_FILES,
        MAX_PORTABLE_MANIFEST_BYTES,
        PORTABLE_SNAPSHOT_EXTENSION,
        PortableSnapshotError,
        build_portable_snapshot,
        import_portable_snapshot,
        is_portable_snapshot,
        validate_portable_manifest,
    )
else:
    from .pipeline import FigArchiveError, convert_fig_to_manifest, ensure_browser_manifest_transport
    from .parity_corpus import (
        MAX_CORPUS_FILE_BYTES,
        ParityCorpusService,
    )
    from .portable_snapshot import (
        MAX_PORTABLE_ASSET_BYTES,
        MAX_PORTABLE_FILES,
        MAX_PORTABLE_MANIFEST_BYTES,
        PORTABLE_SNAPSHOT_EXTENSION,
        PortableSnapshotError,
        build_portable_snapshot,
        import_portable_snapshot,
        is_portable_snapshot,
        validate_portable_manifest,
    )


def _import_url_to_manifest(*args, **kwargs):
    """Load optional browser-capture dependencies only for URL imports.

    The converter, files, admin, and design routes do not require the
    third-party ``requests`` or ``websocket-client`` modules. Importing the
    URL importer at process startup made every route fail on machines where
    those optional capture dependencies were not installed.
    """
    if __package__ in {None, ""}:
        from apps.converter_app.url_importer import import_url_to_manifest
    else:
        from .url_importer import import_url_to_manifest

    return import_url_to_manifest(*args, **kwargs)


APP_ROOT = Path(__file__).resolve().parents[2]
FAVICON_PATH = APP_ROOT / "apps" / "figmig-favicon.svg"
VIEWER_ROOT = APP_ROOT / "apps" / "viewer_app"
FILES_ROOT = APP_ROOT / "apps" / "files_app"
ADMIN_ROOT = APP_ROOT / "apps" / "admin_app"
LOGIN_ROOT = APP_ROOT / "apps" / "login_app"
INVITE_ROOT = APP_ROOT / "apps" / "invite_app"
SHARE_VIEWER_ROOT = APP_ROOT / "apps" / "share_viewer_app"
# M0+: sandboxed third-party plugin host. The HTML page reads
# `?manifest=<url>` off the query string, fetches the manifest JSON,
# validates a few fields, and renders the plugin's `entry_html` in a
# `sandbox="allow-scripts"` iframe so the plugin can't reach Figma's
# cookies / localStorage. Same SPA-style routing as /invite/ and
# /share/ — every subpath under /plugins/ resolves to the host page.
PLUGIN_ROOT = APP_ROOT / "apps" / "plugin_app"
# M0+: FigJam-style whiteboard viewer. Lives next to the design
# viewer; route shape mirrors `/files/` and `/share/` so the JS
# can read the document id off the URL.
BOARD_ROOT = APP_ROOT / "apps" / "board_app"
FONTS_ROOT = APP_ROOT / "apps" / "fonts"
JOBS_ROOT = APP_ROOT / "apps" / "converter_app" / "jobs"
# M14.6: dev-only path that hands out browser-loadable copies of
# yjs + y-protocols straight from node_modules. Lets the viewer
# load Y.Doc via <script type="module"> without a bundler step.
NODE_MODULES_ROOT = APP_ROOT / "node_modules"
PROTOTYPE_PLAYER_BUILD_SCRIPT = APP_ROOT / "scripts" / "build-prototype-player.mjs"
PROTOTYPE_PLAYER_BUNDLE = APP_ROOT / ".figmig-cache" / "prototype-player" / "viewer-app.js"
UPLOAD_FIELD = "file"
JOB_ID_PATTERN = re.compile(r"(?:[0-9a-f]{12}|[0-9a-f]{32})")
CORPUS_RECORD_ID_PATTERN = re.compile(r"[0-9a-f]{32}")
ADMIN_SESSION_HEADER = "X-Figma-Admin-Session"
_BROWSER_MANIFEST_BACKFILL_LOCK = threading.Lock()
_PROTOTYPE_PLAYER_BUILD_LOCK = threading.Lock()


def _prototype_player_latest_source_mtime_ns() -> int:
    source_paths = [
        APP_ROOT / "package.json",
        APP_ROOT / "package-lock.json",
        PROTOTYPE_PLAYER_BUILD_SCRIPT,
    ]
    source_paths.extend(
        path
        for path in VIEWER_ROOT.rglob("*.js")
        if ".test." not in path.name and ".fixture." not in path.name
    )
    return max(
        (path.stat().st_mtime_ns for path in source_paths if path.is_file()),
        default=0,
    )


def ensure_prototype_player_bundle() -> Path:
    """Return a fresh single-module player bundle for the development route."""
    source_mtime_ns = _prototype_player_latest_source_mtime_ns()
    if (
        PROTOTYPE_PLAYER_BUNDLE.is_file()
        and PROTOTYPE_PLAYER_BUNDLE.stat().st_mtime_ns >= source_mtime_ns
    ):
        return PROTOTYPE_PLAYER_BUNDLE

    with _PROTOTYPE_PLAYER_BUILD_LOCK:
        source_mtime_ns = _prototype_player_latest_source_mtime_ns()
        if (
            PROTOTYPE_PLAYER_BUNDLE.is_file()
            and PROTOTYPE_PLAYER_BUNDLE.stat().st_mtime_ns >= source_mtime_ns
        ):
            return PROTOTYPE_PLAYER_BUNDLE

        node_binary = shutil.which("node")
        if not node_binary:
            raise RuntimeError("Node.js is required to build the Prototype player runtime.")
        completed = subprocess.run(
            [node_binary, str(PROTOTYPE_PLAYER_BUILD_SCRIPT)],
            cwd=APP_ROOT,
            capture_output=True,
            check=False,
            text=True,
            timeout=120,
        )
        if completed.returncode != 0 or not PROTOTYPE_PLAYER_BUNDLE.is_file():
            details = (completed.stderr or completed.stdout or "unknown build failure").strip()
            raise RuntimeError(f"Prototype player bundle build failed: {details}")
        return PROTOTYPE_PLAYER_BUNDLE


class AdminSessionError(RuntimeError):
    def __init__(self, status: HTTPStatus, message: str) -> None:
        super().__init__(message)
        self.status = status


class PayloadTooLargeError(ValueError):
    pass


def validate_admin_session(
    access_token: str,
    api_base_url: str,
    *,
    cookie_header: str = "",
) -> None:
    token = str(access_token or "").strip()
    cookie = str(cookie_header or "").strip()
    if not token and not cookie:
        raise AdminSessionError(HTTPStatus.UNAUTHORIZED, "Admin session required.")
    headers = (
        {ADMIN_SESSION_HEADER: token}
        if token
        else {"Cookie": cookie}
    )
    request = Request(
        f"{api_base_url.rstrip('/')}/v1/app-admin/session",
        headers=headers,
        method="GET",
    )
    try:
        with urlopen(request, timeout=4) as response:
            if response.status != HTTPStatus.OK:
                raise AdminSessionError(HTTPStatus.UNAUTHORIZED, "Admin session is invalid.")
    except HTTPError as exc:
        if exc.code in {HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN}:
            raise AdminSessionError(HTTPStatus.UNAUTHORIZED, "Admin session is invalid.") from exc
        raise AdminSessionError(
            HTTPStatus.SERVICE_UNAVAILABLE,
            "Admin authentication service is unavailable.",
        ) from exc
    except (URLError, TimeoutError, OSError) as exc:
        raise AdminSessionError(
            HTTPStatus.SERVICE_UNAVAILABLE,
            "Admin authentication service is unavailable.",
        ) from exc


def normalize_public_base_url(value: str) -> str:
    candidate = value.strip()
    parsed = urlparse(candidate)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Public base URL must be an absolute http(s) URL.")
    if parsed.username or parsed.password:
        raise ValueError("Public base URL must not contain credentials.")
    try:
        parsed.port
    except ValueError as exc:
        raise ValueError("Public base URL contains an invalid port.") from exc
    if parsed.path not in {"", "/"} or parsed.params or parsed.query or parsed.fragment:
        raise ValueError("Public base URL must not contain a path, query, or fragment.")
    return f"{parsed.scheme}://{parsed.netloc}"


def parse_single_byte_range(value: str | None, file_size: int) -> tuple[int, int] | None:
    """Parse one HTTP bytes range, clamped to the current file size."""
    raw = str(value or "").strip()
    if not raw:
        return None
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", raw, flags=re.IGNORECASE)
    if not match or file_size <= 0:
        raise ValueError("invalid byte range")
    start_text, end_text = match.groups()
    if not start_text and not end_text:
        raise ValueError("invalid byte range")
    if not start_text:
        suffix_length = int(end_text)
        if suffix_length <= 0:
            raise ValueError("invalid byte range")
        start = max(file_size - suffix_length, 0)
        return start, file_size - 1

    start = int(start_text)
    if start >= file_size:
        raise ValueError("byte range starts beyond the file")
    end = min(int(end_text), file_size - 1) if end_text else file_size - 1
    if end < start:
        raise ValueError("invalid byte range")
    return start, end


class ConverterRequestHandler(BaseHTTPRequestHandler):
    server_version = "FigmaConverterHTTP/1.0"

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path or "/"

        if path == "/api/admin/parity-corpus":
            if not self._require_admin_session():
                return
            self._send_json(self.server.parity_corpus.dataset())
            return

        corpus_inventory_match = re.fullmatch(
            rf"/api/admin/parity-corpus/({CORPUS_RECORD_ID_PATTERN.pattern})/inventory",
            path,
        )
        if corpus_inventory_match:
            if not self._require_admin_session():
                return
            try:
                inventory = self.server.parity_corpus.inventory(corpus_inventory_match.group(1))
            except KeyError:
                self._send_error_json(HTTPStatus.NOT_FOUND, "Corpus record not found.")
                return
            except (ValueError, FileNotFoundError) as exc:
                self._send_error_json(HTTPStatus.CONFLICT, str(exc))
                return
            self._send_json(inventory)
            return

        corpus_source_match = re.fullmatch(
            rf"/api/admin/parity-corpus/({CORPUS_RECORD_ID_PATTERN.pattern})/source",
            path,
        )
        if corpus_source_match:
            if not self._require_admin_session():
                return
            try:
                source_path, source_name = self.server.parity_corpus.source_file(corpus_source_match.group(1))
            except KeyError:
                self._send_error_json(HTTPStatus.NOT_FOUND, "Corpus record not found.")
                return
            except FileNotFoundError as exc:
                self._send_error_json(HTTPStatus.GONE, str(exc))
                return
            self._send_attachment(
                source_path,
                source_name,
                content_type="application/octet-stream",
            )
            return

        if path == "/health":
            # Health probes must not disclose container/workstation paths.
            self._send_json({"ok": True})
            return

        if path == "/":
            self._send_json(
                {
                    "ok": True,
                    "viewerUrl": self.server.absolute_url("/design/"),
                    "designUrl": self.server.absolute_url("/design/"),
                    "filesUrl": self.server.absolute_url("/files/"),
                    "adminUrl": self.server.absolute_url("/admin/login/"),
                    "adminStageUrl": self.server.absolute_url("/admin/"),
                    "loginUrl": self.server.absolute_url("/login/"),
                    "convertUrl": self.server.absolute_url("/api/convert"),
                    "importUrl": self.server.absolute_url("/api/import-url"),
                }
            )
            return

        if path in {"/favicon.ico", "/favicon.svg"}:
            self._send_file(FAVICON_PATH)
            return

        if path == "/design":
            self._redirect(self._with_query("/design/", parsed.query))
            return

        if path in {"/design/", "/design/index.html"} and self.server.standalone:
            # Only the explicit loopback development server emits this marker.
            # Shared document and public links still pass through the auth gate.
            page = (VIEWER_ROOT / "index.html").read_bytes().replace(
                b'<html lang="en">', b'<html lang="en" data-figmig-local="true">', 1
            )
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(page)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(page)
            return

        if path.startswith("/design/"):
            self._serve_static(VIEWER_ROOT, path[len("/design/") :], default_name="index.html")
            return

        if path == "/proto":
            self._redirect(self._with_query("/proto/", parsed.query))
            return

        if path.startswith("/proto/"):
            prototype_relative_path = path[len("/proto/") :]
            if prototype_relative_path == "viewer-app.js":
                try:
                    prototype_bundle = ensure_prototype_player_bundle()
                except (OSError, RuntimeError, subprocess.SubprocessError):
                    traceback.print_exc()
                    self._send_file(
                        VIEWER_ROOT / "viewer-app.js",
                        response_headers={"X-Figmig-Prototype-Runtime": "source-fallback"},
                    )
                    return
                self._send_file(
                    prototype_bundle,
                    response_headers={"X-Figmig-Prototype-Runtime": "bundled"},
                )
                return
            self._serve_static(VIEWER_ROOT, prototype_relative_path, default_name="index.html")
            return

        if path in {"/viewer", "/viewer/"}:
            self._redirect(self._with_query("/design/", parsed.query))
            return

        if path.startswith("/viewer/"):
            self._redirect(self._with_query(f"/design/{path[len('/viewer/') :]}", parsed.query))
            return

        if path == "/files":
            self._redirect("/files/")
            return

        if path.startswith("/files/"):
            self._serve_static(FILES_ROOT, path[len("/files/") :], default_name="index.html")
            return

        if path == "/admin":
            self._redirect("/admin/")
            return

        if path == "/admin/login":
            self._redirect("/admin/login/")
            return

        if path.startswith("/admin/login/"):
            self._serve_static(ADMIN_ROOT, "login.html", default_name="login.html")
            return

        if path.startswith("/admin/"):
            self._serve_static(ADMIN_ROOT, path[len("/admin/") :], default_name="index.html")
            return

        if path == "/login":
            self._redirect("/login/")
            return

        if path.startswith("/login/"):
            self._serve_static(LOGIN_ROOT, path[len("/login/") :], default_name="index.html")
            return

        # M16.x: accept-invite landing. Bearer material lives only in a URL
        # fragment (`/invite/#invite=...`), which is never sent to this server.
        # Reject token-looking subpaths so development cannot silently preserve
        # the pre-hardening, access-log-visible route shape.
        if path == "/invite":
            self._redirect("/invite/")
            return
        if path == "/invite/":
            self._serve_static(INVITE_ROOT, "index.html", default_name="index.html")
            return
        if path.startswith("/invite/"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        # Public-share bearers live only in a fragment on the exact landing
        # route (`/share/#share=...`). Reject token-looking subpaths so local
        # development cannot revive the access-log-visible legacy shape.
        if path == "/share":
            self._redirect("/share/")
            return
        if path == "/share/":
            self._serve_static(SHARE_VIEWER_ROOT, "index.html", default_name="index.html")
            return
        if path.startswith("/share/"):
            self.send_error(HTTPStatus.NOT_FOUND)
            return

        # M0+: FigJam-style board viewer. `/board/<doc_id>` (or
        # `/board/?doc=...`, `/board/#<doc_id>`) — same SPA-style
        # routing as /share/ and /invite/: every subpath under
        # /board/ resolves to the single index.html, and the
        # client reads the document id off the URL.
        if path == "/board":
            self._redirect("/board/")
            return
        if path.startswith("/board/"):
            self._serve_static(BOARD_ROOT, "index.html", default_name="index.html")
            return

        # M0+: sandboxed plugin host. `/plugins/?manifest=<url>` —
        # the host HTML reads the manifest URL off the query string,
        # validates the manifest JSON, and renders the plugin's
        # `entry_html` inside a `sandbox="allow-scripts"` iframe.
        # SPA-style routing: every subpath resolves to index.html so
        # future client-side routes (e.g. `/plugins/<id>`) can read
        # the path themselves.
        if path == "/plugins":
            self._redirect("/plugins/")
            return
        if path.startswith("/plugins/"):
            self._serve_static(PLUGIN_ROOT, "index.html", default_name="index.html")
            return

        if path.startswith("/fonts/"):
            self._serve_static(FONTS_ROOT, path[len("/fonts/") :], default_name=None)
            return

        # M14.6: yjs / y-protocols dev surface. lib0 exports its
        # ES modules as `./observable` (no extension) — browser
        # import maps can't fabricate the .js suffix, so try the
        # raw name first then fall back to `${name}.js`.
        if path.startswith("/vendor/"):
            rel = path[len("/vendor/") :]
            target = (NODE_MODULES_ROOT / rel).resolve()
            root_resolved = NODE_MODULES_ROOT.resolve()
            if root_resolved in target.parents and target.is_file():
                self._serve_static(NODE_MODULES_ROOT, rel, default_name=None)
                return
            if not rel.endswith(".js"):
                alt = NODE_MODULES_ROOT / (rel + ".js")
                if alt.is_file():
                    self._serve_static(NODE_MODULES_ROOT, rel + ".js", default_name=None)
                    return
            self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
            return

        if path.startswith("/jobs/"):
            self._serve_job_file(path[len("/jobs/") :])
            return

        self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path == "/api/admin/parity-corpus":
            if not self._require_admin_session():
                return
            self._handle_corpus_upload()
            return
        corpus_retry_match = re.fullmatch(
            rf"/api/admin/parity-corpus/({CORPUS_RECORD_ID_PATTERN.pattern})/retry",
            parsed.path,
        )
        if corpus_retry_match:
            if not self._require_admin_session():
                return
            self._handle_corpus_retry(corpus_retry_match.group(1))
            return
        if parsed.path == "/api/convert":
            self._handle_convert_upload()
            return
        if parsed.path == "/api/import-url":
            self._handle_import_url()
            return
        portable_match = re.fullmatch(
            rf"/api/jobs/({JOB_ID_PATTERN.pattern})/save-local-copy",
            parsed.path,
        )
        if portable_match:
            self._handle_save_local_copy(portable_match.group(1))
            return
        self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")

    def _require_admin_session(self) -> bool:
        try:
            self.server.admin_session_validator(
                self.headers.get(ADMIN_SESSION_HEADER, ""),
                self.server.admin_api_base_url,
                cookie_header=self.headers.get("Cookie", ""),
            )
        except AdminSessionError as exc:
            self._send_error_json(exc.status, str(exc))
            return False
        except Exception:
            traceback.print_exc()
            self._send_error_json(
                HTTPStatus.SERVICE_UNAVAILABLE,
                "Admin authentication service is unavailable.",
            )
            return False
        return True

    def _handle_corpus_upload(self) -> None:
        try:
            upload = self._read_upload(max_bytes=MAX_CORPUS_FILE_BYTES)
            record, created = self.server.parity_corpus.add_file(upload.filename, upload.data)
        except PayloadTooLargeError as exc:
            self._send_error_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, str(exc))
            return
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
            return
        except Exception as exc:
            traceback.print_exc()
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))
            return
        self._send_json(
            {
                "ok": True,
                "duplicate": not created,
                "record": record,
            },
            status=HTTPStatus.ACCEPTED if created else HTTPStatus.OK,
        )

    def _handle_corpus_retry(self, record_id: str) -> None:
        try:
            record = self.server.parity_corpus.retry(record_id)
        except KeyError:
            self._send_error_json(HTTPStatus.NOT_FOUND, "Corpus record not found.")
            return
        except ValueError as exc:
            self._send_error_json(HTTPStatus.CONFLICT, str(exc))
            return
        except Exception as exc:
            traceback.print_exc()
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))
            return
        self._send_json({"ok": True, "record": record}, status=HTTPStatus.ACCEPTED)

    def _handle_convert_upload(self) -> None:
        try:
            upload = self._read_upload()
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
            return

        # Job URLs are bearer-style capabilities. Use the full UUID entropy
        # for new jobs; the serving path still accepts existing 12-hex local
        # jobs so developer fixtures do not disappear after an upgrade.
        job_id = uuid.uuid4().hex
        job_dir = JOBS_ROOT / job_id
        input_dir = job_dir / "input"
        input_dir.mkdir(parents=True, exist_ok=True)

        source_name = Path(upload.filename).name or "upload.fig"
        source_path = input_dir / source_name
        source_path.write_bytes(upload.data)
        portable_upload = source_name.lower().endswith(PORTABLE_SNAPSHOT_EXTENSION) or is_portable_snapshot(upload.data)

        try:
            if portable_upload:
                manifest = import_portable_snapshot(
                    upload.data,
                    job_dir,
                    self.server.absolute_url(f"/jobs/{job_id}"),
                )
                result = None
            else:
                result = convert_fig_to_manifest(
                    source_path,
                    job_dir,
                    self.server.absolute_url(f"/jobs/{job_id}"),
                )
                manifest = result.manifest
        except (PortableSnapshotError, FigArchiveError) as exc:
            shutil.rmtree(job_dir, ignore_errors=True)
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
            return
        except Exception as exc:  # pragma: no cover - exercised via smoke test
            if portable_upload:
                shutil.rmtree(job_dir, ignore_errors=True)
            else:
                (job_dir / "error.txt").write_text(
                    "".join(traceback.format_exception(exc)),
                    encoding="utf-8",
                )
            traceback.print_exc()
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))
            return

        self._send_job_created(
            job_id,
            manifest.get("sourceFile") or source_name,
            manifest.get("thumbnailUrl"),
        )

    def _handle_save_local_copy(self, job_id: str) -> None:
        source_job_dir = (JOBS_ROOT / job_id).resolve()
        jobs_root = JOBS_ROOT.resolve()
        try:
            source_job_dir.relative_to(jobs_root)
        except ValueError:
            self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
            return
        if not source_job_dir.is_dir() or not (source_job_dir / "manifest.json").is_file():
            self._send_error_json(HTTPStatus.NOT_FOUND, "Job not found")
            return
        try:
            payload, supplemental_assets = self._read_portable_save_body()
            manifest = validate_portable_manifest(payload.get("manifest"))
        except (ValueError, PortableSnapshotError) as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
            return

        requested_name = str(payload.get("fileName") or manifest.get("sourceFile") or "Figma design").strip()
        file_stem = Path(requested_name).stem or "Figma design"
        safe_stem = re.sub(r"[^A-Za-z0-9._ -]+", "-", file_stem).strip(" .-") or "Figma design"
        download_name = f"{safe_stem}{PORTABLE_SNAPSHOT_EXTENSION}"
        try:
            with tempfile.TemporaryDirectory(prefix="figmig-save-local-copy-") as temporary_dir:
                bundle_path = Path(temporary_dir) / download_name
                build_portable_snapshot(
                    manifest,
                    source_job_dir,
                    job_id,
                    bundle_path,
                    supplemental_assets=supplemental_assets,
                )
                self._send_attachment(
                    bundle_path,
                    download_name,
                    content_type="application/vnd.figmig.portable+zip",
                )
        except PortableSnapshotError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # pragma: no cover - filesystem dependent
            traceback.print_exc()
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))

    def _handle_import_url(self) -> None:
        try:
            payload = self._read_json_body()
        except ValueError as exc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, str(exc))
            return

        source_url = str(payload.get("url") or "").strip()
        parsed_url = urlparse(source_url)
        if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
            self._send_error_json(HTTPStatus.BAD_REQUEST, "Expected a valid http(s) URL.")
            return

        job_id = uuid.uuid4().hex
        job_dir = JOBS_ROOT / job_id

        try:
            result = _import_url_to_manifest(
                source_url,
                job_dir,
                self.server.absolute_url(f"/jobs/{job_id}"),
            )
        except Exception as exc:  # pragma: no cover - browser/network dependent
            job_dir.mkdir(parents=True, exist_ok=True)
            (job_dir / "error.txt").write_text(
                "".join(traceback.format_exception(exc)),
                encoding="utf-8",
            )
            traceback.print_exc()
            self._send_error_json(HTTPStatus.INTERNAL_SERVER_ERROR, str(exc))
            return

        self._send_job_created(
            job_id,
            result.manifest.get("sourceFile") or source_url,
            result.manifest.get("thumbnailUrl"),
        )

    def _send_job_created(
        self,
        job_id: str,
        source_file: str | None,
        thumbnail_url: str | None = None,
    ) -> None:
        manifest_relative = f"/jobs/{job_id}/manifest.json"
        viewer_relative = f"/design/?manifest={quote(manifest_relative, safe='')}"
        payload = {
            "ok": True,
            "jobId": job_id,
            "manifestUrl": self.server.absolute_url(manifest_relative),
            "viewerUrl": self.server.absolute_url(viewer_relative),
            "designUrl": self.server.absolute_url(viewer_relative),
            "sourceFile": source_file,
        }
        if thumbnail_url:
            payload["thumbnailUrl"] = thumbnail_url
        self._send_json(payload, status=HTTPStatus.CREATED)

    def _read_upload(self, *, max_bytes: int | None = None) -> "UploadPayload":
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type:
            raise ValueError("Expected multipart/form-data with a .fig file.")

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header.") from exc
        if content_length <= 0:
            raise ValueError("Uploaded request was empty.")
        if max_bytes is not None and content_length > max_bytes + (2 * 1024 * 1024):
            raise PayloadTooLargeError("Uploaded .fig file exceeds the 750 MiB corpus limit.")

        body = self.rfile.read(content_length)
        message = BytesParser(policy=policy.default).parsebytes(
            (
                f"Content-Type: {content_type}\r\n"
                "MIME-Version: 1.0\r\n\r\n"
            ).encode("utf-8")
            + body
        )

        for part in message.iter_parts():
            if part.get_content_disposition() != "form-data":
                continue
            if part.get_param("name", header="content-disposition") != UPLOAD_FIELD:
                continue

            filename = part.get_filename()
            if not filename:
                raise ValueError("No filename was provided for the upload.")

            payload = part.get_payload(decode=True) or b""
            if not payload:
                raise ValueError("Uploaded file was empty.")
            if max_bytes is not None and len(payload) > max_bytes:
                raise PayloadTooLargeError("Uploaded .fig file exceeds the 750 MiB corpus limit.")

            return UploadPayload(filename=str(filename), data=payload)

        raise ValueError(f"Expected a file field named '{UPLOAD_FIELD}'.")

    def _serve_job_file(self, relative_path: str) -> None:
        safe_relative = unquote(relative_path).lstrip("/")
        parts = Path(safe_relative).parts
        if any(part in {".", ".."} for part in parts):
            self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
            return
        public_job_file = (
            len(parts) == 2
            and JOB_ID_PATTERN.fullmatch(parts[0]) is not None
            and parts[1] in {"manifest.json", "manifest.browser.json"}
        ) or (
            len(parts) == 3
            and JOB_ID_PATTERN.fullmatch(parts[0]) is not None
            and parts[1] == "manifest-nodes"
            and re.fullmatch(r"\d{5}\.json", parts[2]) is not None
        ) or (
            len(parts) >= 3
            and JOB_ID_PATTERN.fullmatch(parts[0]) is not None
            and parts[1] == "assets"
        )
        if not public_job_file:
            self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
            return

        if len(parts) == 2 and parts[1] == "manifest.browser.json":
            browser_manifest_path = JOBS_ROOT / parts[0] / parts[1]
            if not browser_manifest_path.is_file():
                try:
                    with _BROWSER_MANIFEST_BACKFILL_LOCK:
                        if not browser_manifest_path.is_file():
                            ensure_browser_manifest_transport(
                                JOBS_ROOT / parts[0],
                                self.server.absolute_url(f"/jobs/{parts[0]}"),
                            )
                except FileNotFoundError:
                    pass
                except ValueError as exc:
                    self._send_error_json(HTTPStatus.UNPROCESSABLE_ENTITY, str(exc))
                    return
                except OSError:
                    self._send_error_json(
                        HTTPStatus.INTERNAL_SERVER_ERROR,
                        "Could not prepare browser manifest transport.",
                    )
                    return
        # Resolve inside the authorized job directory, not the shared jobs
        # root. This keeps an encoded traversal under `assets/` from crossing
        # into another user's converter job.
        self._serve_static(
            JOBS_ROOT / parts[0],
            "/".join(parts[1:]),
            default_name=None,
            response_headers={
                # A portable document can contain arbitrary asset bytes. When
                # an HTML/SVG asset is navigated to directly, it must never
                # become an executable page on the application's origin.
                # This also survives the production proxy: multiple CSPs are
                # intersected, preserving the stricter asset sandbox.
                "Content-Security-Policy": (
                    "sandbox; default-src 'none'; script-src 'none'; "
                    "style-src 'unsafe-inline'; img-src 'self' data: blob:; "
                    "font-src 'self' data:; media-src 'self' data: blob:; "
                    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
                ),
                "X-Content-Type-Options": "nosniff",
            },
        )

    def _serve_static(
        self,
        root: Path,
        relative_path: str,
        *,
        default_name: str | None,
        response_headers: dict[str, str] | None = None,
    ) -> None:
        candidate = unquote(relative_path or "")
        if not candidate and default_name:
            candidate = default_name

        target = (root / candidate).resolve()
        root_resolved = root.resolve()
        if root_resolved not in target.parents and target != root_resolved:
            self._send_error_json(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        if target.is_dir():
            if default_name is None:
                self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
                return
            target = target / default_name

        if not target.exists() or not target.is_file():
            self._send_error_json(HTTPStatus.NOT_FOUND, "Not found")
            return

        self._send_file(target, response_headers=response_headers)

    def _send_file(
        self,
        path: Path,
        *,
        response_headers: dict[str, str] | None = None,
    ) -> None:
        content_type, _ = mimetypes.guess_type(path.name)
        # mimetypes.guess_type doesn't recognize .mjs out of the
        # box on some platforms; browsers REQUIRE a JS MIME for
        # <script type="module"> to work, so coerce.
        if path.suffix in {".mjs", ".js"}:
            content_type = "text/javascript"
        file_size = path.stat().st_size
        try:
            byte_range = parse_single_byte_range(self.headers.get("Range"), file_size)
        except ValueError:
            self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
            self._send_cors_headers()
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Range", f"bytes */{file_size}")
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return

        start, end = byte_range or (0, max(file_size - 1, -1))
        content_length = max(end - start + 1, 0)
        self.send_response(
            HTTPStatus.PARTIAL_CONTENT if byte_range is not None else HTTPStatus.OK
        )
        self._send_cors_headers()
        self.send_header("Content-Type", content_type or "application/octet-stream")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(content_length))
        for header_name, header_value in (response_headers or {}).items():
            self.send_header(header_name, header_value)
        if byte_range is not None:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if content_length <= 0:
            return
        try:
            with path.open("rb") as source:
                source.seek(start)
                remaining = content_length
                while remaining > 0:
                    chunk = source.read(min(1024 * 1024, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            # Video clients commonly cancel obsolete byte ranges after seeking.
            return

    def _send_json(self, payload: dict, *, status: HTTPStatus = HTTPStatus.OK) -> None:
        encoded = json.dumps(payload, ensure_ascii=True).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(encoded)

    def _send_error_json(self, status: HTTPStatus, message: str) -> None:
        self._send_json({"ok": False, "error": message}, status=status)

    def _read_json_body(self, *, max_bytes: int | None = None) -> dict:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header.") from exc
        if content_length < 0:
            raise ValueError("Invalid Content-Length header.")
        if max_bytes is not None and content_length > max_bytes:
            raise ValueError("JSON request body exceeds the supported size limit.")

        raw = self.rfile.read(content_length)
        if not raw:
            raise ValueError("Expected a JSON request body.")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise ValueError("Expected a valid JSON request body.") from exc
        if not isinstance(payload, dict):
            raise ValueError("Expected a JSON object request body.")
        return payload

    def _read_portable_save_body(self) -> tuple[dict, dict[str, bytes]]:
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type:
            return (
                self._read_json_body(max_bytes=MAX_PORTABLE_MANIFEST_BYTES + (1024 * 1024)),
                {},
            )
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header.") from exc
        max_request_bytes = MAX_PORTABLE_MANIFEST_BYTES + MAX_PORTABLE_ASSET_BYTES + (8 * 1024 * 1024)
        if content_length <= 0 or content_length > max_request_bytes:
            raise ValueError("Portable snapshot request exceeds the supported size limit.")
        body = self.rfile.read(content_length)
        message = BytesParser(policy=policy.default).parsebytes(
            (
                f"Content-Type: {content_type}\r\n"
                "MIME-Version: 1.0\r\n\r\n"
            ).encode("utf-8")
            + body
        )
        form_parts: dict[str, list] = {}
        for part in message.iter_parts():
            if part.get_content_disposition() != "form-data":
                continue
            name = str(part.get_param("name", header="content-disposition") or "")
            if not name:
                continue
            form_parts.setdefault(name, []).append(part)

        def single_part(name: str, *, required: bool = True):
            parts = form_parts.get(name, [])
            if len(parts) != 1:
                if not parts and not required:
                    return None
                raise ValueError(f"Portable snapshot requires one {name!r} field.")
            return parts[0]

        manifest_part = single_part("manifest")
        manifest_bytes = manifest_part.get_payload(decode=True) or b""
        if not manifest_bytes or len(manifest_bytes) > MAX_PORTABLE_MANIFEST_BYTES:
            raise ValueError("Portable snapshot manifest exceeds the supported size limit.")
        try:
            manifest = json.loads(manifest_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Portable snapshot manifest is not valid JSON.") from exc

        file_name_part = single_part("fileName", required=False)
        file_name_bytes = file_name_part.get_payload(decode=True) if file_name_part else b""
        if len(file_name_bytes or b"") > 4096:
            raise ValueError("Portable snapshot file name is too long.")
        file_name = (file_name_bytes or b"").decode("utf-8", errors="strict")

        asset_map_part = single_part("assetMap", required=False)
        asset_map_bytes = asset_map_part.get_payload(decode=True) if asset_map_part else b"[]"
        if len(asset_map_bytes or b"") > 1024 * 1024:
            raise ValueError("Portable snapshot asset map exceeds the supported size limit.")
        try:
            asset_map = json.loads((asset_map_bytes or b"[]").decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Portable snapshot asset map is not valid JSON.") from exc
        if not isinstance(asset_map, list) or len(asset_map) > MAX_PORTABLE_FILES:
            raise ValueError("Portable snapshot asset map is invalid.")

        supplemental_assets: dict[str, bytes] = {}
        mapped_fields: set[str] = set()
        total_asset_bytes = 0
        for entry in asset_map:
            if not isinstance(entry, dict):
                raise ValueError("Portable snapshot asset map entry is invalid.")
            field = str(entry.get("field") or "")
            relative_path = str(entry.get("path") or "").replace("\\", "/").lstrip("/")
            path = Path(relative_path)
            if (
                not re.fullmatch(r"portableAsset\d+", field)
                or field in mapped_fields
                or not relative_path
                or relative_path in supplemental_assets
                or path.is_absolute()
                or ".." in path.parts
                or relative_path.endswith("/")
            ):
                raise ValueError("Portable snapshot asset map entry is invalid.")
            part = single_part(field)
            payload = part.get_payload(decode=True) or b""
            if not payload:
                raise ValueError(f"Portable snapshot asset {relative_path!r} is empty.")
            total_asset_bytes += len(payload)
            if total_asset_bytes > MAX_PORTABLE_ASSET_BYTES:
                raise ValueError("Portable snapshot assets exceed the 1 GiB safety limit.")
            mapped_fields.add(field)
            supplemental_assets[relative_path] = payload

        unexpected_file_fields = [
            name for name, parts in form_parts.items()
            if name not in {"manifest", "fileName", "assetMap"}
            and name not in mapped_fields
            and any(part.get_filename() for part in parts)
        ]
        if unexpected_file_fields:
            raise ValueError("Portable snapshot contains an unmapped asset field.")
        return {"manifest": manifest, "fileName": file_name}, supplemental_assets

    def _send_attachment(self, path: Path, filename: str, *, content_type: str) -> None:
        size = path.stat().st_size
        encoded_filename = quote(filename, safe="")
        self.send_response(HTTPStatus.OK)
        self._send_cors_headers()
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(size))
        self.send_header(
            "Content-Disposition",
            f"attachment; filename=\"{filename.replace(chr(34), '')}\"; filename*=UTF-8''{encoded_filename}",
        )
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with path.open("rb") as source:
            shutil.copyfileobj(source, self.wfile, length=1024 * 1024)

    def _send_cors_headers(self) -> None:
        origin = str(self.headers.get("Origin") or "").strip()
        if not origin:
            return
        try:
            normalized_origin = normalize_public_base_url(origin)
        except ValueError:
            return
        if normalized_origin not in self.server.allowed_origins:
            return
        self.send_header("Access-Control-Allow-Origin", normalized_origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers",
            f"Content-Type, {ADMIN_SESSION_HEADER}",
        )

    def _redirect(self, location: str) -> None:
        self.send_response(HTTPStatus.TEMPORARY_REDIRECT)
        self._send_cors_headers()
        self.send_header("Location", location)
        self.end_headers()

    @staticmethod
    def _with_query(path: str, query: str) -> str:
        return f"{path}?{query}" if query else path

    def _safe_request_target(self) -> str:
        """Return a diagnostic route with capability-bearing values removed."""
        safe_path = urlparse(self.path).path or "/"
        for sensitive_prefix in ("/invite/", "/share/", "/jobs/", "/api/jobs/"):
            if safe_path.startswith(sensitive_prefix) and safe_path != sensitive_prefix:
                suffix = safe_path[len(sensitive_prefix) :]
                tail = suffix.split("/", 1)[1] if "/" in suffix else ""
                safe_path = f"{sensitive_prefix}<redacted>"
                if tail and sensitive_prefix in {"/jobs/", "/api/jobs/"}:
                    safe_path = f"{safe_path}/{tail}"
                break
        return safe_path

    def log_request(self, code="-", size="-") -> None:
        # BaseHTTPRequestHandler's default request log includes the raw target,
        # including query strings and capability-bearing paths. Redact only
        # the request-line argument here; leaving log_message untouched keeps
        # send_error's typed ``code %d`` diagnostics valid.
        safe_request_line = (
            f"{self.command} {self._safe_request_target()} {self.request_version}"
        )
        self.log_message('"%s" %s %s', safe_request_line, str(code), str(size))


class UploadPayload:
    def __init__(self, *, filename: str, data: bytes) -> None:
        self.filename = filename
        self.data = data


class ConverterHTTPServer(ThreadingHTTPServer):
    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        *,
        public_base_url: str | None = None,
        allowed_origins: list[str] | tuple[str, ...] | None = None,
        admin_api_base_url: str | None = None,
        admin_session_validator=None,
        parity_corpus: ParityCorpusService | None = None,
        standalone: bool = False,
    ) -> None:
        if standalone and (server_address[0] != "127.0.0.1" or public_base_url):
            raise ValueError("Standalone editing requires 127.0.0.1 and no public base URL.")
        self.standalone = standalone
        normalized_public_base_url = (
            normalize_public_base_url(public_base_url) if public_base_url else None
        )
        host, port = server_address
        public_host = "127.0.0.1" if host in {"0.0.0.0", "::"} else host
        resolved_public_base_url = (
            normalized_public_base_url or f"http://{public_host}:{port}"
        )
        configured_origins = allowed_origins
        if configured_origins is None:
            raw_allowed_origins = os.environ.get("FIGMIG_CONVERTER_ALLOWED_ORIGINS")
            configured_origins = (
                [part.strip() for part in raw_allowed_origins.split(",") if part.strip()]
                if raw_allowed_origins is not None
                else [resolved_public_base_url]
            )
        normalized_allowed_origins = frozenset(
            normalize_public_base_url(origin) for origin in configured_origins
        )
        super().__init__(server_address, handler_class)
        self.host, self.port = server_address
        self.public_host = public_host
        self.public_base_url = resolved_public_base_url
        self.allowed_origins = normalized_allowed_origins
        self.admin_api_base_url = (
            admin_api_base_url
            or os.environ.get("FIGMA_API_BASE")
            or "http://127.0.0.1:8080"
        ).rstrip("/")
        self.admin_session_validator = admin_session_validator or validate_admin_session
        corpus_root = Path(
            os.environ.get("FIGMIG_PARITY_CORPUS_ROOT")
            or (JOBS_ROOT / ".parity-corpus")
        )
        self.parity_corpus = parity_corpus or ParityCorpusService(
            corpus_root=corpus_root,
            jobs_root=JOBS_ROOT,
            app_root=APP_ROOT,
            public_base_url=self.public_base_url,
        )

    def absolute_url(self, path: str) -> str:
        return f"{self.public_base_url}{path}"

    def server_close(self) -> None:
        # TCPServer calls this on a failed bind, before the corpus exists.
        try:
            corpus = getattr(self, "parity_corpus", None)
            if corpus is not None:
                corpus.close()
        finally:
            super().server_close()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run the local .fig converter service.")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface to bind to.")
    parser.add_argument("--port", type=int, default=8123, help="Port to listen on.")
    parser.add_argument("--standalone", action="store_true", help="Enable personal editing on 127.0.0.1.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    JOBS_ROOT.mkdir(parents=True, exist_ok=True)

    server = ConverterHTTPServer(
        (args.host, args.port),
        ConverterRequestHandler,
        public_base_url=os.environ.get("FIGMIG_CONVERTER_PUBLIC_BASE_URL"),
        standalone=args.standalone,
    )
    print(f"Converter app listening on {server.absolute_url('/')}")
    print(f"Design app available at {server.absolute_url('/design/')}")
    print(f"Prototype player available at {server.absolute_url('/proto/')}")
    print(f"Files app available at {server.absolute_url('/files/')}")
    print(f"Admin login available at {server.absolute_url('/admin/login/')}")
    print("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping converter app.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
