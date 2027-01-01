#!/usr/bin/env python3
from __future__ import annotations

import argparse
import http.client
import json
import os
import sys
import uuid
from pathlib import Path
from urllib.parse import urlparse


DEFAULT_BASE_URL = "http://127.0.0.1:8123"
DEFAULT_TOKEN_ENV = "FIGMIG_ADMIN_SESSION"
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Import a local directory of .fig files into the authenticated parity corpus.",
    )
    parser.add_argument("directory", type=Path, help="Directory containing .fig files.")
    parser.add_argument(
        "--base-url",
        default=DEFAULT_BASE_URL,
        help=f"Local converter base URL. Default: {DEFAULT_BASE_URL}",
    )
    parser.add_argument(
        "--token-env",
        default=DEFAULT_TOKEN_ENV,
        help=f"Environment variable containing the Admin session token. Default: {DEFAULT_TOKEN_ENV}",
    )
    parser.add_argument("--recursive", action="store_true", help="Include .fig files in subdirectories.")
    parser.add_argument("--dry-run", action="store_true", help="List files without uploading them.")
    return parser.parse_args()


def discover_files(directory: Path, recursive: bool) -> list[Path]:
    if not directory.is_dir():
        raise ValueError(f"Directory not found: {directory}")
    pattern = "**/*.fig" if recursive else "*.fig"
    return sorted(
        (path for path in directory.glob(pattern) if path.is_file()),
        key=lambda path: str(path).lower(),
    )


def upload_file(base_url: str, token: str, source_path: Path) -> dict:
    parsed = urlparse(base_url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("Base URL must be an absolute http(s) URL.")
    if parsed.hostname not in LOOPBACK_HOSTS:
        raise ValueError("Parity corpus bulk import is restricted to a loopback converter URL.")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("Base URL must not contain credentials, a query, or a fragment.")

    boundary = f"----figmig-parity-corpus-{uuid.uuid4().hex}"
    safe_name = source_path.name.replace('"', "")
    prefix = (
        f"--{boundary}\r\n"
        f'Content-Disposition: form-data; name="file"; filename="{safe_name}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n"
    ).encode("utf-8")
    suffix = f"\r\n--{boundary}--\r\n".encode("utf-8")
    content_length = len(prefix) + source_path.stat().st_size + len(suffix)
    connection_class = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
    connection = connection_class(parsed.hostname, parsed.port, timeout=180)
    route_base = parsed.path.rstrip("/")
    route = f"{route_base}/api/admin/parity-corpus"

    try:
        connection.putrequest("POST", route)
        connection.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
        connection.putheader("Content-Length", str(content_length))
        connection.putheader("X-Figma-Admin-Session", token)
        connection.endheaders()
        connection.send(prefix)
        with source_path.open("rb") as source:
            while chunk := source.read(1024 * 1024):
                connection.send(chunk)
        connection.send(suffix)
        response = connection.getresponse()
        raw = response.read()
    finally:
        connection.close()

    try:
        payload = json.loads(raw.decode("utf-8")) if raw else {}
    except (UnicodeDecodeError, json.JSONDecodeError):
        payload = {"error": raw.decode("utf-8", errors="replace")}
    if not 200 <= response.status < 300:
        raise RuntimeError(payload.get("error") or f"Upload failed with HTTP {response.status}.")
    return payload


def main() -> int:
    args = parse_args()
    try:
        files = discover_files(args.directory.resolve(), args.recursive)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2

    if not files:
        print("No .fig files found.")
        return 0
    print(f"Found {len(files)} .fig file(s).")
    if args.dry_run:
        for path in files:
            print(path)
        return 0

    token = os.environ.get(args.token_env, "").strip()
    if not token:
        print(
            f"Missing Admin session token in environment variable {args.token_env}.",
            file=sys.stderr,
        )
        return 2

    imported = 0
    duplicates = 0
    failed = 0
    for index, path in enumerate(files, start=1):
        try:
            payload = upload_file(args.base_url, token, path)
        except Exception as exc:
            failed += 1
            print(f"[{index}/{len(files)}] FAILED {path.name}: {exc}", file=sys.stderr)
            continue
        if payload.get("duplicate"):
            duplicates += 1
            print(f"[{index}/{len(files)}] DUPLICATE {path.name}")
        else:
            imported += 1
            print(f"[{index}/{len(files)}] QUEUED {path.name}")

    print(f"Finished: {imported} queued, {duplicates} duplicates, {failed} failed.")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
