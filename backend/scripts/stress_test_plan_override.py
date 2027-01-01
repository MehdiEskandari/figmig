#!/usr/bin/env python3
"""
Stress-test the DEV plan-override path:
  signup -> create workspace -> PATCH /v1/workspaces/{id}/plan -> verify in DB.

Requires the api server running with DEV_ALLOW_PLAN_OVERRIDE=true.
No external Python deps — stdlib only. psql is invoked via subprocess
for direct DB verification.

Usage:
  python3 backend/scripts/stress_test_plan_override.py --count 20
  python3 backend/scripts/stress_test_plan_override.py --count 5 --plan team --cleanup
"""

import argparse
import json
import os
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

DEFAULT_BASE_URL = "http://127.0.0.1:8080"
DEFAULT_DB_URL = "postgres://figma:figma@127.0.0.1:5432/figma"
DEFAULT_PLAN = "professional"
SIGNUP_PW_LEN = 32
PSQL_TIMEOUT_S = 10


class StressFailure(Exception):
    pass


def http_json(method, url, *, body=None, token=None, timeout=15):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return resp.getcode(), json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            payload = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            payload = {"raw": raw.decode("utf-8", "replace")}
        return e.code, payload


def psql_scalar(db_url, sql, *, params=None):
    """Run a SELECT via psql; return the first column of the first row as a string,
    or None if no rows. Empty result is None."""
    cmd = ["psql", db_url, "-Atq", "-c", sql]
    if params:
        for i, p in enumerate(params, start=1):
            cmd[-1] = cmd[-1].replace(f"${i}", _psql_lit(p))
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=PSQL_TIMEOUT_S)
    if out.returncode != 0:
        raise StressFailure(f"psql failed: {out.stderr.strip()}")
    line = out.stdout.strip()
    return line if line else None


def _psql_lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    escaped = str(v).replace("'", "''")
    return f"'{escaped}'"


def mk_user(index, run_id):
    email = f"stress-bill-{run_id}-{index:03d}@example.local"
    password = secrets.token_urlsafe(SIGNUP_PW_LEN)
    display = f"Stress Bill {run_id} #{index}"
    return email, password, display


def run_account(i, run_id, base_url, plan, db_url):
    t_start = time.perf_counter()
    email, password, display = mk_user(i, run_id)

    # 1. signup
    code, body = http_json(
        "POST",
        f"{base_url}/v1/auth/signup",
        body={"email": email, "password": password, "display_name": display},
    )
    if code != 200:
        raise StressFailure(f"signup failed ({code}): {body}")
    token = body.get("access_token") if body else None
    user_id = (body or {}).get("user", {}).get("id") if body else None
    if not token:
        raise StressFailure(f"signup returned no access_token: {body}")

    # 2. create workspace
    code, body = http_json(
        "POST",
        f"{base_url}/v1/workspaces",
        body={"name": f"Stress {run_id} W{i}"},
        token=token,
    )
    if code not in (200, 201):
        raise StressFailure(f"create workspace failed ({code}): {body}")
    workspace_id = body["id"]
    initial_plan = body.get("plan")

    # 3. PATCH plan
    code, body = http_json(
        "PATCH",
        f"{base_url}/v1/workspaces/{workspace_id}/plan",
        body={"plan": plan},
        token=token,
    )
    if code == 403:
        raise StressFailure(
            "PATCH /plan returned 403 — DEV_ALLOW_PLAN_OVERRIDE=true is NOT set on the api server. "
            "Restart figma-api with that env var to enable the dev override path."
        )
    if code != 200:
        raise StressFailure(f"PATCH plan failed ({code}): {body}")
    api_plan_after = body.get("plan")
    if api_plan_after != plan:
        raise StressFailure(
            f"PATCH response shows plan={api_plan_after}, expected {plan}: {body}"
        )

    # 4. DB read — independent verification
    db_plan = psql_scalar(
        db_url,
        f"SELECT plan FROM workspaces WHERE id = $1",
        params=[workspace_id],
    )
    if db_plan != plan:
        raise StressFailure(
            f"DB shows plan='{db_plan}' for workspace {workspace_id}, expected '{plan}'"
        )

    # 5. audit-log row written
    audit_count = psql_scalar(
        db_url,
        "SELECT count(*) FROM workspace_audit_log "
        "WHERE workspace_id = $1 AND event_type = 'workspace.plan_overridden'",
        params=[workspace_id],
    )
    if audit_count is None or int(audit_count) < 1:
        raise StressFailure(
            f"audit log has no workspace.plan_overridden row for {workspace_id}"
        )

    # 6. /admin/overview reflects new plan
    code, body = http_json(
        "GET",
        f"{base_url}/v1/workspaces/{workspace_id}/admin/overview",
        token=token,
    )
    if code != 200:
        raise StressFailure(f"admin overview failed ({code}): {body}")
    overview_plan = (
        (body or {}).get("plan")
        or (body or {}).get("workspace", {}).get("plan")
        or (body or {}).get("billing", {}).get("plan")
    )
    if overview_plan and overview_plan != plan:
        raise StressFailure(
            f"admin overview plan={overview_plan}, expected {plan}"
        )

    elapsed_ms = int((time.perf_counter() - t_start) * 1000)
    return {
        "i": i,
        "email": email,
        "user_id": user_id,
        "workspace_id": workspace_id,
        "initial_plan": initial_plan,
        "final_plan_api": api_plan_after,
        "final_plan_db": db_plan,
        "audit_rows": int(audit_count),
        "ms": elapsed_ms,
    }


def cleanup(db_url, run_id):
    sql = (
        "DELETE FROM users WHERE email LIKE $1;"
    ).replace("$1", _psql_lit(f"stress-bill-{run_id}-%@example.local"))
    out = subprocess.run(
        ["psql", db_url, "-Atq", "-c", sql],
        capture_output=True, text=True, timeout=PSQL_TIMEOUT_S,
    )
    if out.returncode != 0:
        print(f"cleanup failed: {out.stderr.strip()}", file=sys.stderr)
        return False
    print(f"cleanup: deleted users + cascaded workspaces for run_id={run_id}")
    return True


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--count", type=int, default=20)
    ap.add_argument("--base-url", default=DEFAULT_BASE_URL)
    ap.add_argument("--db-url", default=os.environ.get("DATABASE_URL", DEFAULT_DB_URL))
    ap.add_argument("--plan", default=DEFAULT_PLAN,
                    choices=["free", "starter", "professional", "team", "enterprise"])
    ap.add_argument("--cleanup", action="store_true",
                    help="delete the test users (cascades to workspaces) after the run")
    ap.add_argument("--stop-on-fail", action="store_true",
                    help="stop on the first failure instead of running all N")
    args = ap.parse_args()

    run_id = uuid.uuid4().hex[:8]
    print(f"== stress_test_plan_override ==")
    print(f"  base_url:  {args.base_url}")
    print(f"  db_url:    {args.db_url}")
    print(f"  count:     {args.count}")
    print(f"  plan:      {args.plan}")
    print(f"  run_id:    {run_id}")
    print(f"  cleanup:   {args.cleanup}")
    print()

    results = []
    failures = []
    t0 = time.perf_counter()
    for i in range(1, args.count + 1):
        try:
            r = run_account(i, run_id, args.base_url, args.plan, args.db_url)
            results.append(r)
            print(f"  ok  [{i:>3}/{args.count}]  ws={r['workspace_id']}  "
                  f"plan={r['final_plan_db']}  audit={r['audit_rows']}  {r['ms']}ms")
        except StressFailure as e:
            failures.append((i, str(e)))
            print(f"  FAIL[{i:>3}/{args.count}]  {e}")
            if args.stop_on_fail:
                break
        except Exception as e:
            failures.append((i, f"unexpected: {e!r}"))
            print(f"  FAIL[{i:>3}/{args.count}]  unexpected: {e!r}")
            if args.stop_on_fail:
                break
    total_ms = int((time.perf_counter() - t0) * 1000)

    print()
    print(f"== summary ==")
    print(f"  passed:  {len(results)}/{args.count}")
    print(f"  failed:  {len(failures)}")
    print(f"  total:   {total_ms}ms")
    if results:
        avg = sum(r["ms"] for r in results) / len(results)
        p95 = sorted(r["ms"] for r in results)[max(0, int(len(results) * 0.95) - 1)]
        print(f"  per-acct mean={avg:.0f}ms  p95={p95}ms")
    if failures:
        print()
        print("== failures ==")
        for i, msg in failures:
            print(f"  #{i}: {msg}")

    if args.cleanup:
        cleanup(args.db_url, run_id)
    else:
        print()
        print(f"  (test data left in DB; remove with:")
        print(f"   psql '{args.db_url}' -c \"DELETE FROM users WHERE email LIKE "
              f"'stress-bill-{run_id}-%%@example.local';\")")

    sys.exit(0 if not failures else 1)


if __name__ == "__main__":
    main()
