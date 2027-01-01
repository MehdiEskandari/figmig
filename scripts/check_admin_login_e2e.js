#!/usr/bin/env node

"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const DEFAULT_CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORGANIZATION_ID = "77777777-7777-4777-8777-777777777777";
const WORKSPACE_ID = "22222222-2222-4222-8222-222222222222";
const PROJECT_ID = "88888888-8888-4888-8888-888888888888";
const DOCUMENT_ID = "33333333-3333-4333-8333-333333333333";
const JOB_ID = "44444444-4444-4444-8444-444444444444";
const AUDIT_ID = "55555555-5555-4555-8555-555555555555";
const INVITE_ID = "99999999-9999-4999-8999-999999999999";
const SEAT_REQUEST_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SEAT_REQUEST_DENY_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, HOST, () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitFor(check, message, timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await check()) return;
    await wait(150);
  }
  throw new Error(message);
}

async function startConverter(port) {
  const child = spawn(
    "python3",
    ["apps/converter_app/server.py", "--host", HOST, "--port", String(port)],
    {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  await waitFor(async () => {
    if (child.exitCode !== null) {
      throw new Error(`converter exited early\n${stderr}`);
    }
    try {
      const response = await fetch(`http://${HOST}:${port}/health`);
      return response.ok;
    } catch {
      return false;
    }
  }, "converter did not become healthy");
  return child;
}

async function stopProcess(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => child.once("exit", resolve)),
    wait(1500),
  ]);
  if (child.exitCode === null) child.kill("SIGKILL");
}

function jsonRoute(route, payload, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(payload),
  });
}

function now(offsetMinutes = 0) {
  return new Date(Date.now() + (offsetMinutes * 60_000)).toISOString();
}

function fixtureState() {
  return {
    user: {
      id: USER_ID,
      email: "owner@example.com",
      display_name: "Owner Example",
      avatar_url: null,
      created_at: now(-10000),
      role: "Product designer",
      last_seen_at: now(-5),
      disabled_at: null,
      disabled_reason: null,
      phone_e164: "+15555550123",
      phone_verified_at: now(-5000),
      totp_enabled_at: now(-4000),
      workspace_count: 1,
      document_count: 1,
    },
    organization: {
      id: ORGANIZATION_ID,
      name: "Acme Design",
      slug: "acme-design",
      owner_user_id: USER_ID,
      owner_display_name: "Owner Example",
      owner_email: "owner@example.com",
      created_at: now(-9500),
      updated_at: now(-35),
      deleted_at: null,
      member_count: 1,
      admin_count: 1,
      workspace_count: 1,
      project_count: 1,
      document_count: 1,
    },
    workspace: {
      id: WORKSPACE_ID,
      name: "Design Systems",
      plan: "professional",
      logo_url: null,
      organization_id: ORGANIZATION_ID,
      created_at: now(-9000),
      updated_at: now(-30),
      deleted_at: null,
      member_count: 4,
      owner_count: 1,
      project_count: 1,
      document_count: 1,
      trashed_document_count: 0,
    },
    project: {
      id: PROJECT_ID,
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      name: "Web Platform",
      description: "Shared web experience system",
      created_at: now(-8500),
      updated_at: now(-32),
      archived_at: null,
      deleted_at: null,
      member_count: 1,
      document_count: 1,
      trashed_document_count: 0,
    },
    document: {
      id: DOCUMENT_ID,
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      project_id: PROJECT_ID,
      project_name: "Web Platform",
      name: "Marketing Site",
      owner_user_id: USER_ID,
      owner_display_name: "Owner Example",
      owner_email: "owner@example.com",
      kind: "design",
      manifest_url: null,
      thumbnail_url: null,
      latest_update_seq: 24,
      latest_snapshot_seq: 20,
      created_at: now(-8000),
      updated_at: now(-25),
      deleted_at: null,
    },
    job: {
      id: JOB_ID,
      kind: "export",
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      document_id: DOCUMENT_ID,
      document_name: "Marketing Site",
      status: "failed",
      attempts: 2,
      started_at: now(-10),
      finished_at: now(-8),
      error: "Object storage upload failed",
      result: { format: "png", retryable: false },
    },
    invite: {
      id: INVITE_ID,
      kind: "workspace_invite",
      status: "pending",
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      email: "invitee@example.com",
      display_name: null,
      user_id: null,
      role: "editor",
      current_role: null,
      source: null,
      note: null,
      invited_by_id: USER_ID,
      invited_by_label: "Owner Example <owner@example.com>",
      token_prefix: "fmwi_abcd",
      created_at: now(-50),
      expires_at: now(10000),
      decided_at: null,
      decided_by_label: null,
    },
    seatRequest: {
      id: SEAT_REQUEST_ID,
      kind: "seat_request",
      status: "pending",
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      email: "owner@example.com",
      display_name: "Owner Example",
      user_id: USER_ID,
      role: "admin",
      current_role: "editor",
      source: "edit-access",
      note: "Need to manage access reviews",
      invited_by_id: null,
      invited_by_label: null,
      token_prefix: null,
      created_at: now(-45),
      expires_at: now(4000),
      decided_at: null,
      decided_by_label: null,
    },
    deniedSeatRequest: {
      id: SEAT_REQUEST_DENY_ID,
      kind: "seat_request",
      status: "pending",
      workspace_id: WORKSPACE_ID,
      workspace_name: "Design Systems",
      email: "reviewer@example.com",
      display_name: "Review User",
      user_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      role: "editor",
      current_role: "viewer",
      source: "create-file",
      note: "Need temporary editing access",
      invited_by_id: null,
      invited_by_label: null,
      token_prefix: null,
      created_at: now(-40),
      expires_at: now(4000),
      decided_at: null,
      decided_by_label: null,
    },
    audit: {
      id: AUDIT_ID,
      actor_label: "figma-admin <admin@figma-viewer.local>",
      action: "document.updated",
      target_type: "document",
      target_id: DOCUMENT_ID,
      target_label: "Marketing Site",
      note: "Verified E2E fixture",
      metadata: {
        changed: ["name"],
        before: { name: "Landing" },
        after: { name: "Marketing Site" },
      },
      created_at: now(-2),
    },
    security: {
      active_user_sessions: 3,
      active_admin_sessions: 2,
      rate_limit_keys: 1,
      users_with_totp: 1,
      users_with_verified_phone: 1,
      telegram_configured: true,
      telegram_chat_id_masked: "497…891",
    },
    settings: {
      general: {
        product_name: "Figma Viewer",
        support_email: "support@example.com",
        public_base_url: "https://app.example.com",
        default_locale: "en",
        default_timezone: "UTC",
        public_signup_enabled: true,
      },
      sms: {
        enabled: false,
        template_id: 123456,
        code_parameter: "Code",
        base_url: "https://api.sms.ir",
        timeout_ms: 5000,
        otp_ttl_seconds: 120,
        resend_after_seconds: 60,
        max_attempts: 5,
        api_key_configured: true,
        api_key_source: "database",
        ready: false,
        docs_url: "https://sms.ir/rest-api/",
      },
      billing: {
        enabled: false,
        professional_price_id: "price_professional",
        team_price_id: "price_team",
        enterprise_price_id: "price_enterprise",
        secret_key_configured: true,
        webhook_secret_configured: true,
        secret_key_source: "database",
        webhook_secret_source: "database",
        ready: false,
        webhook_path: "/v1/billing/webhook",
        docs_url: "https://docs.stripe.com/keys",
      },
      locks: { general: {}, sms: {}, billing: {} },
      updated_at: now(-3),
      secret_storage_ready: true,
    },
  };
}

async function run() {
  const port = await getFreePort();
  const converter = await startConverter(port);
  let browser;
  try {
    const launchOptions = {
      headless: true,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
        "--enable-unsafe-swiftshader",
        "--use-gl=angle",
      ],
    };
    const chromeBin = process.env.CHROME_BIN
      || (fs.existsSync(DEFAULT_CHROME_BIN) ? DEFAULT_CHROME_BIN : "");
    if (chromeBin) launchOptions.executablePath = chromeBin;
    browser = await chromium.launch(launchOptions);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    await context.addInitScript(() => {
      window.FIGMA_API_BASE = `${window.location.origin}/mock-api`;
      window.FIGMA_PARITY_OPS_BASE = `${window.location.origin}/mock-parity-disabled`;
      window.PARITY_OPS_DISABLE_EVENTS = true;
    });

    const fixtures = fixtureState();
    const auth = { challengeIssued: false, sessionActive: false };
    const observed = {
      credentials: null,
      telegram: null,
      sessionHeader: "",
      userPatches: [],
      userSessionRevocations: [],
      organizationPatches: [],
      workspacePatches: [],
      projectPatches: [],
      documentPatches: [],
      accessActions: [],
      securityActions: [],
      settingsUpdates: [],
      deletedJobs: [],
      logoutCount: 0,
      unauthenticatedSessionChecks: 0,
      coverageSessionHeader: "",
    };

    await context.route("**/api/admin/parity-corpus**", async (route) => {
      const request = route.request();
      observed.coverageSessionHeader = request.headers()["x-figma-admin-session"] || "";
      return jsonRoute(route, {
        schemaVersion: 1,
        generatedAt: now(),
        displayMode: "empty",
        corpus: {
          id: "admin-e2e-corpus",
          name: "Admin E2E parity corpus",
          source: "isolated browser fixture",
        },
        files: [],
      });
    });

    await context.route("**/mock-api/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      const adminPath = url.pathname.replace(/^\/mock-api/, "");

      if (adminPath === "/v1/app-admin/login" && method === "POST") {
        observed.credentials = request.postDataJSON();
        auth.challengeIssued = true;
        return jsonRoute(route, {
          two_factor_required: true,
          challenge_token: "challenge-test-token",
          expires_in: 300,
          delivery: "telegram",
        });
      }
      if (adminPath === "/v1/app-admin/login/telegram" && method === "POST") {
        observed.telegram = request.postDataJSON();
        if (
          !auth.challengeIssued
          || observed.telegram.challenge_token !== "challenge-test-token"
          || observed.telegram.code !== "123456"
        ) {
          return jsonRoute(route, { message: "Invalid or expired Telegram challenge" }, 401);
        }
        auth.challengeIssued = false;
        auth.sessionActive = true;
        return jsonRoute(route, {
          access_token: "admin-session-test",
          token_type: "AdminBearer",
          expires_in: 28800,
        });
      }

      if (adminPath.startsWith("/v1/app-admin/")) {
        observed.sessionHeader = request.headers()["x-figma-admin-session"] || observed.sessionHeader;
      }

      if (adminPath === "/v1/app-admin/session") {
        if (!auth.sessionActive || request.headers()["x-figma-admin-session"] !== "admin-session-test") {
          observed.unauthenticatedSessionChecks += 1;
          return jsonRoute(route, { message: "Admin session required" }, 401);
        }
        return jsonRoute(route, {
          ok: true,
          total_users: 1,
          active_users: fixtures.user.disabled_at ? 0 : 1,
          disabled_users: fixtures.user.disabled_at ? 1 : 0,
          online_24h_users: 1,
        });
      }
      if (adminPath === "/v1/app-admin/overview") {
        return jsonRoute(route, {
          ok: true,
          generated_at: now(),
          stats: {
            total_users: 1,
            active_users: fixtures.user.disabled_at ? 0 : 1,
            disabled_users: fixtures.user.disabled_at ? 1 : 0,
            online_24h_users: 1,
            total_organizations: 1,
            active_organizations: fixtures.organization.deleted_at ? 0 : 1,
            deleted_organizations: fixtures.organization.deleted_at ? 1 : 0,
            total_workspaces: 1,
            active_workspaces: fixtures.workspace.deleted_at ? 0 : 1,
            deleted_workspaces: fixtures.workspace.deleted_at ? 1 : 0,
            total_projects: 1,
            active_projects: fixtures.project.deleted_at || fixtures.project.archived_at ? 0 : 1,
            archived_projects: !fixtures.project.deleted_at && fixtures.project.archived_at ? 1 : 0,
            deleted_projects: fixtures.project.deleted_at ? 1 : 0,
            total_documents: 1,
            live_documents: fixtures.document.deleted_at ? 0 : 1,
            trashed_documents: fixtures.document.deleted_at ? 1 : 0,
            design_documents: fixtures.document.deleted_at ? 0 : 1,
            board_documents: 0,
            total_jobs: fixtures.job ? 1 : 0,
            in_progress_jobs: 0,
            completed_jobs: 0,
            failed_jobs: fixtures.job ? 1 : 0,
            failed_jobs_24h: fixtures.job ? 1 : 0,
            pending_workspace_invites: fixtures.invite.status === "pending" ? 1 : 0,
            pending_seat_requests: [fixtures.seatRequest, fixtures.deniedSeatRequest]
              .filter((item) => item.status === "pending").length,
            expired_access_requests: 0,
          },
          security: fixtures.security,
          recent_activity: [fixtures.audit],
        });
      }
      if (adminPath === "/v1/app-admin/users" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const disabled = Boolean(fixtures.user.disabled_at);
        const statusMatch = status === "all"
          || (status === "active" && !disabled)
          || (status === "disabled" && disabled);
        const queryMatch = !q
          || fixtures.user.id.toLowerCase() === q
          || fixtures.user.email.toLowerCase().includes(q)
          || fixtures.user.display_name.toLowerCase().includes(q);
        const users = statusMatch && queryMatch ? [fixtures.user] : [];
        return jsonRoute(route, {
          users,
          total: users.length,
          limit: 100,
          offset: 0,
          total_users: 1,
          active_users: disabled ? 0 : 1,
          disabled_users: disabled ? 1 : 0,
          online_24h_users: 1,
        });
      }
      if (adminPath === `/v1/app-admin/users/${USER_ID}/detail` && method === "GET") {
        return jsonRoute(route, {
          user: fixtures.user,
          active_sessions: Array.from({ length: 14 }, (_, index) => ({
            id: `test-session-${index + 1}`,
            created_at: now(-60 - (index * 15)),
            expires_at: now(120 - (index * 5)),
            user_agent: index === 13
              ? "Node owner automation"
              : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
            last_seen_ip: `127.0.0.${index + 1}`,
            is_current: false,
          })),
          workspaces: [{
            id: WORKSPACE_ID,
            name: fixtures.workspace.name,
            plan: fixtures.workspace.plan,
            role: "owner",
            deleted_at: fixtures.workspace.deleted_at,
          }],
          recent_documents: [{
            id: DOCUMENT_ID,
            name: fixtures.document.name,
            kind: fixtures.document.kind,
            workspace_id: WORKSPACE_ID,
            workspace_name: fixtures.workspace.name,
            updated_at: fixtures.document.updated_at,
            deleted_at: fixtures.document.deleted_at,
          }],
        });
      }
      if (adminPath === `/v1/app-admin/users/${USER_ID}` && method === "PATCH") {
        const patch = request.postDataJSON();
        observed.userPatches.push(patch);
        if (patch.display_name != null) fixtures.user.display_name = patch.display_name;
        if (patch.role != null) fixtures.user.role = patch.role;
        if (patch.disabled === true) {
          fixtures.user.disabled_at = now();
          fixtures.user.disabled_reason = patch.disabled_reason || null;
        }
        if (patch.disabled === false) {
          fixtures.user.disabled_at = null;
          fixtures.user.disabled_reason = null;
        }
        return jsonRoute(route, fixtures.user);
      }
      if (adminPath === `/v1/app-admin/users/${USER_ID}/revoke-sessions` && method === "POST") {
        observed.userSessionRevocations.push(USER_ID);
        return jsonRoute(route, { ok: true, message: "Revoked 1 active session.", affected: 1 });
      }
      if (adminPath === "/v1/app-admin/organizations" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const deleted = Boolean(fixtures.organization.deleted_at);
        const statusMatch = status === "all"
          || (status === "active" && !deleted)
          || (status === "deleted" && deleted);
        const queryMatch = !q
          || fixtures.organization.id.toLowerCase() === q
          || fixtures.organization.name.toLowerCase().includes(q)
          || fixtures.organization.slug.toLowerCase().includes(q)
          || fixtures.organization.owner_email.toLowerCase().includes(q);
        const organizations = statusMatch && queryMatch ? [fixtures.organization] : [];
        return jsonRoute(route, {
          organizations,
          total: organizations.length,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === `/v1/app-admin/organizations/${ORGANIZATION_ID}/detail` && method === "GET") {
        return jsonRoute(route, {
          organization: fixtures.organization,
          members: [{
            user_id: USER_ID,
            display_name: fixtures.user.display_name,
            email: fixtures.user.email,
            role: "owner",
            added_at: now(-9400),
            disabled_at: fixtures.user.disabled_at,
          }],
          workspaces: [{
            id: WORKSPACE_ID,
            name: fixtures.workspace.name,
            plan: fixtures.workspace.plan,
            created_at: fixtures.workspace.created_at,
            updated_at: fixtures.workspace.updated_at,
            deleted_at: fixtures.workspace.deleted_at,
            member_count: fixtures.workspace.member_count,
            project_count: fixtures.workspace.project_count,
            document_count: fixtures.workspace.document_count,
          }],
        });
      }
      if (adminPath === `/v1/app-admin/organizations/${ORGANIZATION_ID}` && method === "PATCH") {
        const patch = request.postDataJSON();
        observed.organizationPatches.push(patch);
        if (patch.name != null) fixtures.organization.name = patch.name;
        if (patch.slug != null) fixtures.organization.slug = patch.slug;
        if (patch.deleted === true) fixtures.organization.deleted_at = now();
        if (patch.deleted === false) fixtures.organization.deleted_at = null;
        fixtures.organization.updated_at = now();
        return jsonRoute(route, fixtures.organization);
      }
      if (adminPath === "/v1/app-admin/workspaces" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const plan = url.searchParams.get("plan");
        const organizationId = url.searchParams.get("organization_id");
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const deleted = Boolean(fixtures.workspace.deleted_at);
        const statusMatch = status === "all"
          || (status === "active" && !deleted)
          || (status === "deleted" && deleted);
        const planMatch = !plan || plan === fixtures.workspace.plan;
        const queryMatch = !q
          || fixtures.workspace.id.toLowerCase() === q
          || fixtures.workspace.name.toLowerCase().includes(q);
        const organizationMatch = !organizationId || organizationId === fixtures.workspace.organization_id;
        const workspaces = statusMatch && planMatch && organizationMatch && queryMatch ? [fixtures.workspace] : [];
        return jsonRoute(route, {
          workspaces,
          total: workspaces.length,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === `/v1/app-admin/workspaces/${WORKSPACE_ID}` && method === "PATCH") {
        const patch = request.postDataJSON();
        observed.workspacePatches.push(patch);
        if (patch.name != null) fixtures.workspace.name = patch.name;
        if (patch.plan != null) fixtures.workspace.plan = patch.plan;
        if (patch.deleted === true) fixtures.workspace.deleted_at = now();
        if (patch.deleted === false) fixtures.workspace.deleted_at = null;
        fixtures.workspace.updated_at = now();
        fixtures.document.workspace_name = fixtures.workspace.name;
        fixtures.project.workspace_name = fixtures.workspace.name;
        fixtures.invite.workspace_name = fixtures.workspace.name;
        fixtures.seatRequest.workspace_name = fixtures.workspace.name;
        fixtures.deniedSeatRequest.workspace_name = fixtures.workspace.name;
        return jsonRoute(route, fixtures.workspace);
      }
      if (adminPath === "/v1/app-admin/projects" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const workspaceId = url.searchParams.get("workspace_id");
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const deleted = Boolean(fixtures.project.deleted_at);
        const archived = Boolean(fixtures.project.archived_at);
        const statusMatch = status === "all"
          || (status === "active" && !deleted && !archived)
          || (status === "archived" && !deleted && archived)
          || (status === "deleted" && deleted);
        const scopeMatch = !workspaceId || workspaceId === WORKSPACE_ID;
        const queryMatch = !q
          || fixtures.project.id.toLowerCase() === q
          || fixtures.project.name.toLowerCase().includes(q)
          || fixtures.project.description.toLowerCase().includes(q)
          || fixtures.project.workspace_name.toLowerCase().includes(q);
        const projects = statusMatch && scopeMatch && queryMatch ? [fixtures.project] : [];
        return jsonRoute(route, {
          projects,
          total: projects.length,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === `/v1/app-admin/projects/${PROJECT_ID}/detail` && method === "GET") {
        return jsonRoute(route, {
          project: fixtures.project,
          members: [{
            user_id: USER_ID,
            display_name: fixtures.user.display_name,
            email: fixtures.user.email,
            role: "admin",
            added_at: now(-8300),
            disabled_at: fixtures.user.disabled_at,
          }],
          documents: [{
            id: DOCUMENT_ID,
            name: fixtures.document.name,
            kind: fixtures.document.kind,
            owner_user_id: USER_ID,
            owner_display_name: fixtures.user.display_name,
            owner_email: fixtures.user.email,
            updated_at: fixtures.document.updated_at,
            deleted_at: fixtures.document.deleted_at,
          }],
        });
      }
      if (adminPath === `/v1/app-admin/projects/${PROJECT_ID}` && method === "PATCH") {
        const patch = request.postDataJSON();
        observed.projectPatches.push(patch);
        if (patch.name != null) fixtures.project.name = patch.name;
        if (Object.prototype.hasOwnProperty.call(patch, "description")) {
          fixtures.project.description = patch.description;
        }
        if (patch.archived === true) fixtures.project.archived_at = now();
        if (patch.archived === false) fixtures.project.archived_at = null;
        if (patch.deleted === true) fixtures.project.deleted_at = now();
        if (patch.deleted === false) fixtures.project.deleted_at = null;
        fixtures.project.updated_at = now();
        fixtures.document.project_name = fixtures.project.name;
        return jsonRoute(route, fixtures.project);
      }
      if (adminPath === "/v1/app-admin/documents" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const kind = url.searchParams.get("kind") || "all";
        const workspaceId = url.searchParams.get("workspace_id");
        const projectId = url.searchParams.get("project_id");
        const ownerId = url.searchParams.get("owner_id");
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const deleted = Boolean(fixtures.document.deleted_at);
        const statusMatch = status === "all"
          || (status === "live" && !deleted)
          || (status === "trashed" && deleted);
        const kindMatch = kind === "all" || kind === fixtures.document.kind;
        const scopeMatch = (!workspaceId || workspaceId === WORKSPACE_ID)
          && (!projectId || projectId === PROJECT_ID)
          && (!ownerId || ownerId === USER_ID);
        const queryMatch = !q
          || fixtures.document.id.toLowerCase() === q
          || fixtures.document.name.toLowerCase().includes(q)
          || fixtures.document.workspace_name.toLowerCase().includes(q)
          || fixtures.document.owner_email.toLowerCase().includes(q);
        const documents = statusMatch && kindMatch && scopeMatch && queryMatch
          ? [fixtures.document]
          : [];
        return jsonRoute(route, {
          documents,
          total: documents.length,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === `/v1/app-admin/documents/${DOCUMENT_ID}` && method === "PATCH") {
        const patch = request.postDataJSON();
        observed.documentPatches.push(patch);
        if (patch.name != null) fixtures.document.name = patch.name;
        if (patch.deleted === true) fixtures.document.deleted_at = now();
        if (patch.deleted === false) fixtures.document.deleted_at = null;
        fixtures.document.updated_at = now();
        if (fixtures.job) fixtures.job.document_name = fixtures.document.name;
        fixtures.audit.target_label = fixtures.document.name;
        return jsonRoute(route, fixtures.document);
      }
      if (adminPath === "/v1/app-admin/jobs" && method === "GET") {
        const status = url.searchParams.get("status") || "all";
        const kind = url.searchParams.get("kind") || "all";
        const workspaceId = url.searchParams.get("workspace_id");
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const job = fixtures.job;
        const matches = job
          && (status === "all" || status === job.status)
          && (kind === "all" || kind === job.kind)
          && (!workspaceId || workspaceId === WORKSPACE_ID)
          && (!q
            || job.id.toLowerCase() === q
            || job.workspace_name.toLowerCase().includes(q)
            || job.document_name.toLowerCase().includes(q)
            || job.error.toLowerCase().includes(q));
        const jobs = matches ? [job] : [];
        return jsonRoute(route, {
          jobs,
          total: jobs.length,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === `/v1/app-admin/jobs/${JOB_ID}` && method === "DELETE") {
        observed.deletedJobs.push(JOB_ID);
        fixtures.job = null;
        return jsonRoute(route, { ok: true, message: `Deleted job record ${JOB_ID}.`, affected: 1 });
      }
      if (adminPath === "/v1/app-admin/access" && method === "GET") {
        const kind = url.searchParams.get("kind") || "all";
        const status = url.searchParams.get("status") || "all";
        const workspaceId = url.searchParams.get("workspace_id");
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const items = [
          fixtures.invite,
          fixtures.seatRequest,
          fixtures.deniedSeatRequest,
        ].filter((item) => {
          const kindMatch = kind === "all" || kind === item.kind;
          const statusMatch = status === "all" || status === item.status;
          const scopeMatch = !workspaceId || workspaceId === item.workspace_id;
          const queryMatch = !q
            || item.id.toLowerCase() === q
            || item.email.toLowerCase().includes(q)
            || (item.display_name || "").toLowerCase().includes(q)
            || item.workspace_name.toLowerCase().includes(q)
            || (item.token_prefix || "").toLowerCase().includes(q);
          return kindMatch && statusMatch && scopeMatch && queryMatch;
        });
        return jsonRoute(route, {
          items,
          total: items.length,
          limit: 100,
          offset: 0,
          pending_invites: fixtures.invite.status === "pending" ? 1 : 0,
          pending_seat_requests: [fixtures.seatRequest, fixtures.deniedSeatRequest]
            .filter((item) => item.status === "pending").length,
          expired_requests: 0,
        });
      }
      if (adminPath === `/v1/app-admin/access/invites/${INVITE_ID}/cancel` && method === "POST") {
        const body = request.postDataJSON();
        observed.accessActions.push({ path: adminPath, body });
        fixtures.invite.status = "cancelled";
        fixtures.invite.decided_at = now();
        return jsonRoute(route, {
          ok: true,
          message: `Cancelled the pending invite for ${fixtures.invite.email}.`,
          affected: 1,
        });
      }
      const seatDecisionMatch = adminPath.match(
        /^\/v1\/app-admin\/access\/seat-requests\/([^/]+)\/decide$/,
      );
      if (seatDecisionMatch && method === "POST") {
        const seatRequest = [fixtures.seatRequest, fixtures.deniedSeatRequest]
          .find((item) => item.id === seatDecisionMatch[1]);
        if (!seatRequest) {
          return jsonRoute(route, { message: "seat request not found" }, 404);
        }
        const body = request.postDataJSON();
        observed.accessActions.push({ path: adminPath, body });
        seatRequest.status = body.action === "approve" ? "approved" : "denied";
        seatRequest.decided_at = now();
        seatRequest.decided_by_label = "Product admin";
        if (body.action === "approve") seatRequest.current_role = seatRequest.role;
        return jsonRoute(route, {
          ok: true,
          message: `${body.action === "approve" ? "Approved" : "Denied"} ${seatRequest.role} access for ${seatRequest.email}.`,
          affected: 1,
        });
      }
      if (adminPath === "/v1/app-admin/audit" && method === "GET") {
        return jsonRoute(route, {
          entries: [fixtures.audit],
          total: 1,
          limit: 100,
          offset: 0,
        });
      }
      if (adminPath === "/v1/app-admin/security" && method === "GET") {
        return jsonRoute(route, fixtures.security);
      }
      if (adminPath === "/v1/app-admin/settings" && method === "GET") {
        return jsonRoute(route, fixtures.settings);
      }
      if (/^\/v1\/app-admin\/settings\/(general|sms|billing)$/.test(adminPath) && method === "PUT") {
        const section = adminPath.split("/").at(-1);
        const body = request.postDataJSON();
        observed.settingsUpdates.push({ section, body });
        fixtures.settings[section] = { ...fixtures.settings[section], ...body };
        return jsonRoute(route, { ok: true, message: `${section} settings saved.` });
      }
      if (adminPath === "/v1/app-admin/settings/sms/test" && method === "POST") {
        return jsonRoute(route, { ok: true, message: "SMS.ir credentials are valid.", credit: 12500 });
      }
      if (adminPath === "/v1/app-admin/settings/billing/test" && method === "POST") {
        return jsonRoute(route, { ok: true, message: "Stripe credentials are valid.", account_id: "acct_test" });
      }
      if (
        [
          "/v1/app-admin/security/clear-rate-limits",
          "/v1/app-admin/security/revoke-user-sessions",
          "/v1/app-admin/security/revoke-other-admin-sessions",
          "/v1/app-admin/security/test-telegram",
        ].includes(adminPath)
        && method === "POST"
      ) {
        observed.securityActions.push({
          path: adminPath,
          body: request.postDataJSON(),
        });
        if (adminPath.endsWith("/test-telegram")) {
          return jsonRoute(route, { ok: true, message: "Telegram delivery test sent.", affected: 1 });
        }
        return jsonRoute(route, { ok: true, message: "Security operation completed.", affected: 1 });
      }
      if (adminPath === "/v1/app-admin/logout" && method === "POST") {
        observed.logoutCount += 1;
        auth.sessionActive = false;
        auth.challengeIssued = false;
        return route.fulfill({ status: 204, body: "" });
      }
      if (adminPath === "/healthz") return jsonRoute(route, { status: "ok" });
      if (adminPath === "/readyz") return jsonRoute(route, { status: "ready" });
      if (adminPath === "/healthz/deep") {
        return jsonRoute(route, {
          status: "ok",
          uptime_seconds: 42,
          dependencies: [],
        });
      }
      return jsonRoute(route, { message: `unexpected mock route ${adminPath}` }, 500);
    });
    await context.route("**/mock-parity-disabled/**", async (route) => {
      return jsonRoute(route, {
        status: "disabled",
        mode: "online",
        local_only: false,
      });
    });

    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // The login page probes for an existing HttpOnly session before showing
      // its form. A 401 from this exact endpoint is expected before OTP and
      // after logout; other failed requests remain visible to this test.
      if (
        !auth.sessionActive
        && message.location().url === `http://${HOST}:${port}/mock-api/v1/app-admin/session`
        && /Failed to load resource:.*\b401\b/.test(message.text())
      ) return;
      consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => {
      pageErrors.push(error.stack || error.message);
    });

    await page.goto(`http://${HOST}:${port}/admin/login/`, {
      waitUntil: "domcontentloaded",
    });
    await waitFor(() => observed.unauthenticatedSessionChecks > 0, "login must reject the unauthenticated session probe");
    await page.locator("#adminLoginForm").waitFor({ state: "visible" });
    assert.equal(auth.sessionActive, false);

    const requiredFields = await page.locator("#adminLoginForm input[required]").count();
    assert.equal(requiredFields, 5, "the primary step must require all five credentials");

    const credentials = {
      username: "owner",
      email: "owner@example.com",
      password_short: "short-secret",
      password_long: "long-owner-secret-value",
      password_hash: "private-hash-secret-value",
    };
    await page.locator("#adminLoginUsername").fill(credentials.username);
    await page.locator("#adminLoginEmail").fill(credentials.email);
    await page.locator("#adminLoginPasswordShort").fill(credentials.password_short);
    await page.locator("#adminLoginPasswordLong").fill(credentials.password_long);
    await page.locator("#adminLoginPasswordHash").fill(credentials.password_hash);
    const shortPasswordToggle = page.locator(
      '[data-admin-password-toggle="adminLoginPasswordShort"]',
    );
    assert.equal(await shortPasswordToggle.getAttribute("aria-pressed"), "false");
    assert.equal(await page.locator("#adminLoginPasswordShort").getAttribute("type"), "password");
    await shortPasswordToggle.click();
    assert.equal(await shortPasswordToggle.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator("#adminLoginPasswordShort").getAttribute("type"), "text");
    assert.equal(await page.locator("#adminLoginPasswordShort").inputValue(), credentials.password_short);
    await shortPasswordToggle.click();
    assert.equal(await page.locator("#adminLoginPasswordShort").getAttribute("type"), "password");
    await page.locator("#adminCredentialsSubmit").click();

    await page.locator("#adminTelegramForm").waitFor({ state: "visible" });
    assert.deepEqual(observed.credentials, credentials);
    assert.equal(auth.sessionActive, false, "primary credentials alone must not create a session");
    assert.equal(await page.locator("#adminLoginPasswordShort").inputValue(), "");
    assert.equal(await page.locator("#adminLoginPasswordLong").inputValue(), "");
    assert.equal(await page.locator("#adminLoginPasswordHash").inputValue(), "");

    await page.locator("#adminTelegramCode").fill("12ab345678");
    assert.equal(await page.locator("#adminTelegramCode").inputValue(), "123456");
    await page.locator("#adminTelegramSubmit").click();

    await page.waitForURL(`http://${HOST}:${port}/admin/`, { timeout: 15000 });
    await page.locator("#app[data-state='ready']").waitFor();
    await page.locator(".admin-overview-status-strip").waitFor();

    assert.deepEqual(observed.telegram, {
      challenge_token: "challenge-test-token",
      code: "123456",
    });
    assert.equal(auth.sessionActive, true);
    assert.equal(observed.sessionHeader, "admin-session-test");
    assert.equal(await page.locator("[data-admin-view]").count(), 14);
    assert.equal(await page.locator("[data-admin-view]:visible").count(), 13);
    assert.equal(await page.locator("#parityOpsNavItem").isHidden(), true);
    await assertNoViewportOverflow(page, ".admin-console-view");
    await assertOverviewSurface(page, { mobile: false });

    const storage = await page.evaluate(() => ({
      local: Object.fromEntries(Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)])),
      session: Object.fromEntries(Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)])),
    }));
    assert.ok(storage.session["figma.admin_session"], "admin session must persist only in this tab after OTP");
    assert.equal(JSON.parse(storage.session["figma.admin_session"]).access_token, "admin-session-test");
    assert.equal(storage.local["figma.admin_session"], undefined);
    assert.equal(storage.local["figma.admin_token"], undefined);
    assert.equal(storage.session["figma.admin_token"], undefined);
    const serializedStorage = JSON.stringify(storage);
    Object.values(credentials).forEach((value) => {
      assert.equal(
        serializedStorage.includes(value),
        false,
        `credential value must not be stored: ${value}`,
      );
    });
    assert.equal(serializedStorage.includes("challenge-test-token"), false);

    const directorySpecs = [
      { view: "users", consoleId: "usersConsole" },
      { view: "organizations", consoleId: "organizationsConsole" },
      { view: "workspaces", consoleId: "workspacesConsole" },
      { view: "projects", consoleId: "projectsConsole" },
      { view: "documents", consoleId: "documentsConsole" },
      { view: "jobs", consoleId: "jobsConsole" },
      { view: "access", consoleId: "accessConsole" },
      { view: "audit", consoleId: "auditConsole" },
    ];
    for (const spec of directorySpecs) {
      await openView(page, spec.view, `#${spec.consoleId} .admin-directory-panel`);
      await assertDirectorySurface(page, spec, { mobile: false });
    }

    await openView(page, "users", "#usersConsole .admin-directory-panel");
    const usersSearch = page.locator('#usersConsole [data-admin-filter][data-key="q"]');
    await usersSearch.fill("owner@example.com");
    await page.locator('#usersConsole .admin-directory-filter-chips [data-key="q"]').waitFor();
    assert.equal(await usersSearch.inputValue(), "owner@example.com");
    assert.equal(
      await usersSearch.evaluate((input) => document.activeElement === input),
      true,
      "debounced directory search must preserve input focus",
    );
    assert.equal(await page.locator("#usersConsole .admin-directory-search-clear").count(), 1);
    await page.locator("#usersConsole .admin-directory-search-clear").click();
    await page.locator("#usersConsole .admin-directory-filter-clear-state").waitFor();
    assert.equal(await usersSearch.inputValue(), "");
    assert.equal(
      await usersSearch.evaluate((input) => document.activeElement === input),
      true,
      "clearing directory search must return focus to the search input",
    );

    await page.locator("#quickActionButton").click();
    await page.locator("#adminModal").waitFor({ state: "visible" });
    await assertAdminModalContract(page, { mode: "command" });
    assert.equal(await page.locator(".admin-quick-grid > button").count(), 10);
    assert.equal(await page.locator(".admin-quick-grid .admin-icon").count(), 10);
    assert.equal(
      await page.evaluate(() => document.activeElement?.id),
      "adminQuickActionSearch",
    );
    await page.locator("#adminQuickActionSearch").fill("telegram");
    assert.equal(await page.locator(".admin-quick-grid > button:visible").count(), 1);
    assert.equal(
      await page.locator('.admin-quick-grid [data-admin-action="open-security"]').isVisible(),
      true,
    );
    await page.locator("#adminQuickActionSearch").fill("no matching owner workflow");
    assert.equal(await page.locator("#adminQuickActionEmpty").isVisible(), true);
    await page.locator("[data-admin-modal-close]").first().click();

    await page.keyboard.press("Control+k");
    await page.locator("#adminModal").waitFor({ state: "visible" });
    await page.locator("#adminQuickActionSearch").fill("failed jobs");
    await page.keyboard.press("Enter");
    await page.locator('[data-admin-view-panel="jobs"]').waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).hash, "#jobs");

    await assertQuickActionNavigation(page, "open-users", "users");
    await assertQuickActionNavigation(page, "open-organizations", "organizations");
    await assertQuickActionNavigation(page, "open-projects", "projects");
    await assertQuickActionNavigation(page, "review-pending-access", "access");
    assert.equal(await filterValue(page, "access", "status"), "pending");
    await assertQuickActionNavigation(page, "review-disabled-users", "users");
    assert.equal(await filterValue(page, "users", "status"), "disabled");
    await assertQuickActionNavigation(page, "review-failed-jobs", "jobs");
    assert.equal(await filterValue(page, "jobs", "status"), "failed");
    await assertQuickActionNavigation(page, "review-trashed-documents", "documents");
    assert.equal(await filterValue(page, "documents", "status"), "trashed");
    await assertQuickActionNavigation(page, "open-security", "security");
    await assertQuickActionNavigation(page, "open-maturity", "maturity");

    await openView(page, "users", "#usersConsole .admin-table");
    await setFilter(page, "users", "status", "all", '[data-admin-action="open-user-detail"]');
    await page.locator('[data-admin-action="open-user-detail"]').first().click();
    await page.locator("#adminModal").waitFor({ state: "visible" });
    await page.getByText("Active sessions", { exact: true }).first().waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "user-detail",
    });
    assert.equal(
      await page.locator(".admin-user-session-header small").textContent(),
      "Signed-in devices with valid access",
    );
    assert.equal(await page.locator(".admin-user-session-row").count(), 14);
    assert.equal(
      await page.locator(".admin-user-session-browser").first().textContent(),
      "Chrome 149",
    );
    assert.equal(
      await page.locator(".admin-user-session-platform").first().textContent(),
      "macOS 10.15.7",
    );
    assert.equal(
      await page.locator(".admin-user-documents-header small").textContent(),
      "Recently edited across this account",
    );
    assert.equal(await page.locator(".admin-user-document-row").count(), 1);
    assert.equal(
      await page.locator(".admin-user-document-kind").textContent(),
      "Design",
    );
    assert.equal(
      await page.getByRole("button", { name: `Inspect ${fixtures.document.name}` }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("link", { name: `Open ${fixtures.document.name}` }).count(),
      1,
    );
    assert.equal(
      await page.locator(".admin-user-workspaces-header small").textContent(),
      "Access roles across this account",
    );
    assert.equal(await page.locator(".admin-user-workspace-row").count(), 1);
    assert.equal(
      await page.locator(".admin-user-workspace-role").textContent(),
      "Owner",
    );
    assert.equal(
      await page.locator(".admin-user-workspace-plan").textContent(),
      "Professional plan",
    );
    assert.equal(
      await page.getByRole("button", { name: `Inspect workspace ${fixtures.workspace.name}` }).count(),
      1,
    );
    const userActivityMetrics = await page.locator(
      ".admin-user-list-section .admin-detail-list",
    ).first().evaluate((list) => ({
      clientHeight: list.clientHeight,
      scrollHeight: list.scrollHeight,
      overflowY: getComputedStyle(list).overflowY,
    }));
    assert.equal(userActivityMetrics.overflowY, "auto");
    assert.ok(
      userActivityMetrics.scrollHeight > userActivityMetrics.clientHeight,
      `desktop user activity must have its own scroll region: ${JSON.stringify(userActivityMetrics)}`,
    );
    const desktopDetailBody = await page.locator("#adminModalBody").evaluate((body) => ({
      clientHeight: body.clientHeight,
      scrollHeight: body.scrollHeight,
    }));
    assert.ok(
      desktopDetailBody.scrollHeight <= desktopDetailBody.clientHeight + 1,
      `compact desktop User Details must fit without wasted outer scrolling: ${JSON.stringify(desktopDetailBody)}`,
    );
    await page.locator('#adminModal [data-admin-action="edit-user"]').click();
    await assertAdminModalContract(page, { mode: "form" });
    assert.equal(
      await page.locator("#adminModalBody").evaluate((body) => body.scrollTop),
      0,
      "opening a nested modal must reset the shared body scroll position",
    );
    await page.locator('input[name="display_name"]').fill("Owner Updated");
    await page.locator('input[name="role"]').fill("Design lead");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Owner Updated", { exact: true }).waitFor();
    assert.deepEqual(observed.userPatches.at(-1), {
      display_name: "Owner Updated",
      role: "Design lead",
    });

    await page.locator('[data-admin-action="disable-user"]').first().click();
    await assertAdminModalContract(page, { mode: "form", danger: true });
    await page.locator('input[name="confirmation"]').fill("owner@example.com");
    await page.locator('textarea[name="note"]').fill("E2E account incident");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="enable-user"]').first().waitFor();
    assert.deepEqual(observed.userPatches.at(-1), {
      disabled: true,
      disabled_reason: "E2E account incident",
    });

    await page.locator('[data-admin-action="enable-user"]').first().click();
    await page.locator('input[name="confirmation"]').fill("ENABLE");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="disable-user"]').first().waitFor();
    assert.deepEqual(observed.userPatches.at(-1), {
      disabled: false,
    });

    await page.locator('[data-admin-action="open-user-detail"]').first().click();
    await page.getByText("Active sessions", { exact: true }).first().waitFor();
    await page.locator('#adminModal [data-admin-action="revoke-user-sessions"]').click();
    await page.locator('input[name="confirmation"]').fill("owner@example.com");
    await page.locator("#adminModalSubmit").click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });
    assert.deepEqual(observed.userSessionRevocations, [USER_ID]);

    await openView(page, "organizations", "#organizationsConsole .admin-table");
    await page.locator('[data-admin-action="open-organization-detail"]').first().click();
    await page.getByText("Organization members", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "organization-detail",
    });
    const organizationDetailMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const hero = body.querySelector(".admin-organization-hero");
      const heroMark = body.querySelector(".admin-organization-hero-mark");
      const commandBar = body.querySelector(".admin-organization-command-bar");
      const grid = body.querySelector(".admin-organization-investigation-grid");
      const heroRect = hero.getBoundingClientRect();
      const markRect = heroMark.getBoundingClientRect();
      const commandRect = commandBar.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        heroHeight: heroRect.height,
        heroWidth: heroRect.width,
        markWidth: markRect.width,
        commandWidth: commandRect.width,
        gridWidth: gridRect.width,
        statCards: body.querySelectorAll(".admin-organization-stat-grid > div").length,
        memberRows: body.querySelectorAll(".admin-organization-member-row").length,
        workspaceRows: body.querySelectorAll(".admin-organization-workspace-row").length,
        ownerCards: body.querySelectorAll(".admin-organization-owner-card").length,
      };
    });
    assert.ok(
      organizationDetailMetrics.heroHeight >= 110,
      `organization hero must retain a substantial identity surface: ${JSON.stringify(organizationDetailMetrics)}`,
    );
    assert.ok(organizationDetailMetrics.markWidth >= 64);
    assert.equal(organizationDetailMetrics.statCards, 4);
    assert.equal(organizationDetailMetrics.memberRows, 1);
    assert.equal(organizationDetailMetrics.workspaceRows, 1);
    assert.equal(organizationDetailMetrics.ownerCards, 1);
    assert.ok(
      organizationDetailMetrics.heroWidth === organizationDetailMetrics.commandWidth
        && organizationDetailMetrics.commandWidth === organizationDetailMetrics.gridWidth,
      `organization investigation regions must share one visual rail: ${JSON.stringify(organizationDetailMetrics)}`,
    );
    assert.ok(
      organizationDetailMetrics.bodyScrollHeight <= organizationDetailMetrics.bodyClientHeight + 1,
      `desktop Organization investigation fixture must fit without outer scrolling: ${JSON.stringify(organizationDetailMetrics)}`,
    );

    await page.locator("#adminModal .admin-organization-owner-card").click();
    await page.locator('[data-admin-view-panel="users"]').waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).hash, "#users");
    assert.equal(await filterValue(page, "users", "q"), USER_ID);

    await openView(page, "organizations", "#organizationsConsole .admin-table");
    await page.locator('[data-admin-action="open-organization-detail"]').first().click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();
    await page.locator("#adminModal .admin-organization-workspace-row").click();
    await page.locator('[data-admin-view-panel="workspaces"]').waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).hash, "#workspaces");
    assert.equal(await filterValue(page, "workspaces", "q"), WORKSPACE_ID);

    await openView(page, "organizations", "#organizationsConsole .admin-table");
    await page.locator('[data-admin-action="open-organization-detail"]').first().click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();
    await page.locator('#adminModal [data-admin-action="edit-organization"]').click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-form",
    });
    assert.equal(
      await page.locator('input[name="name"]').evaluate((input) => document.activeElement === input),
      true,
      "organization name must receive focus in the contextual edit workflow",
    );
    assert.equal(await page.locator(".admin-organization-nested-context").count(), 1);
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "organization-detail",
    });

    await page.locator('#adminModal [data-admin-action="edit-organization"]').click();
    await page.locator('input[name="name"]').fill("Acme Studio");
    await page.locator('input[name="slug"]').fill("acme-studio");
    await page.locator('textarea[name="note"]').fill("E2E tenant rename");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Acme Studio", { exact: true }).waitFor();
    assert.deepEqual(observed.organizationPatches.at(-1), {
      name: "Acme Studio",
      slug: "acme-studio",
      note: "E2E tenant rename",
    });

    await page.locator('[data-admin-action="delete-organization"]').first().click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-lifecycle",
      danger: true,
    });
    assert.equal(await page.locator(".admin-organization-impact-grid article").count(), 3);
    assert.equal(await page.locator(".admin-organization-nested-context").count(), 1);
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "organization-detail",
    });
    await page.locator('#adminModal [data-admin-action="delete-organization"]').click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-lifecycle",
      danger: true,
    });
    const organizationPatchCount = observed.organizationPatches.length;
    await page.locator('input[name="confirmation"]').fill("WRONG");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type Acme Studio exactly.", { exact: true }).waitFor();
    assert.equal(observed.organizationPatches.length, organizationPatchCount);
    await page.locator('input[name="confirmation"]').fill("Acme Studio");
    await page.locator('textarea[name="note"]').fill("E2E tenant lifecycle");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="restore-organization"]').first().waitFor();
    assert.deepEqual(observed.organizationPatches.at(-1), {
      deleted: true,
      note: "E2E tenant lifecycle",
    });

    await page.locator('[data-admin-action="restore-organization"]').first().click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-lifecycle",
    });
    assert.equal(await page.locator(".admin-organization-impact-grid article").count(), 3);
    await page.locator('input[name="confirmation"]').fill("RESTORE");
    await page.locator('textarea[name="note"]').fill("E2E tenant recovery");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="delete-organization"]').first().waitFor();
    assert.deepEqual(observed.organizationPatches.at(-1), {
      deleted: false,
      note: "E2E tenant recovery",
    });

    await openView(page, "workspaces", "#workspacesConsole .admin-table");
    await page.locator('[data-admin-action="open-workspace-detail"]').first().click();
    await page.getByText("Operating footprint", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "workspace-detail",
    });
    const workspaceDetailMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const hero = body.querySelector(".admin-workspace-hero");
      const commandBar = body.querySelector(".admin-workspace-command-bar");
      const grid = body.querySelector(".admin-workspace-investigation-grid");
      const heroRect = hero.getBoundingClientRect();
      return {
        heroHeight: heroRect.height,
        heroWidth: heroRect.width,
        commandWidth: commandBar.getBoundingClientRect().width,
        gridWidth: grid.getBoundingClientRect().width,
        statCards: body.querySelectorAll(".admin-workspace-stat-grid > div").length,
        routeCards: body.querySelectorAll(".admin-workspace-route-grid > button").length,
        tenancyCards: body.querySelectorAll(".admin-workspace-tenancy-grid > *").length,
        healthCards: body.querySelectorAll(".admin-workspace-health-card").length,
        planCards: body.querySelectorAll(".admin-workspace-plan-card").length,
      };
    });
    assert.ok(
      workspaceDetailMetrics.heroHeight >= 118,
      `workspace hero must retain a substantial identity surface: ${JSON.stringify(workspaceDetailMetrics)}`,
    );
    assert.equal(workspaceDetailMetrics.statCards, 4);
    assert.equal(workspaceDetailMetrics.routeCards, 3);
    assert.equal(workspaceDetailMetrics.tenancyCards, 2);
    assert.equal(workspaceDetailMetrics.healthCards, 1);
    assert.equal(workspaceDetailMetrics.planCards, 1);
    await page.locator('#adminModal [data-admin-action="edit-workspace"]').click();
    await page.getByText("Workspace identity & plan", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "workspace-form",
    });
    assert.equal(await page.locator(".admin-workspace-nested-context").count(), 1);
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Operating footprint", { exact: true }).waitFor();
    await page.locator('#adminModal [data-admin-action="edit-workspace"]').click();
    await page.locator('input[name="name"]').fill("Systems Team");
    await page.locator('select[name="plan"]').selectOption("team");
    await page.locator('textarea[name="note"]').fill("E2E plan change");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Systems Team", { exact: true }).waitFor();
    assert.deepEqual(observed.workspacePatches.at(-1), {
      name: "Systems Team",
      plan: "team",
      note: "E2E plan change",
    });

    await page.locator('[data-admin-action="delete-workspace"]').first().click();
    await page.getByText("Review workspace impact", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "workspace-lifecycle",
      danger: true,
    });
    assert.equal(await page.locator(".admin-workspace-impact-grid article").count(), 3);
    const workspacePatchCount = observed.workspacePatches.length;
    await page.locator('input[name="confirmation"]').fill("WRONG");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type Systems Team exactly.", { exact: true }).waitFor();
    assert.equal(observed.workspacePatches.length, workspacePatchCount);
    await page.locator('input[name="confirmation"]').fill("Systems Team");
    await page.locator('textarea[name="note"]').fill("E2E workspace lifecycle");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="restore-workspace"]').first().waitFor();
    assert.deepEqual(observed.workspacePatches.at(-1), {
      deleted: true,
      note: "E2E workspace lifecycle",
    });

    await page.locator('[data-admin-action="restore-workspace"]').first().click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "workspace-lifecycle",
    });
    assert.equal(await page.locator(".admin-workspace-impact-grid article").count(), 3);
    await page.locator('input[name="confirmation"]').fill("RESTORE");
    await page.locator('textarea[name="note"]').fill("E2E workspace recovery");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="delete-workspace"]').first().waitFor();
    assert.deepEqual(observed.workspacePatches.at(-1), {
      deleted: false,
      note: "E2E workspace recovery",
    });

    await openView(page, "projects", "#projectsConsole .admin-table");
    await page.locator('[data-admin-action="open-project-detail"]').first().click();
    await page.getByText("Direct project members", { exact: true }).waitFor();
    await assertAdminModalContract(page, { mode: "detail" });
    await page.locator('#adminModal [data-admin-action="edit-project"]').click();
    await page.locator('input[name="name"]').fill("Product Platform");
    await page.locator('textarea[name="description"]').fill("Shared product experience system");
    await page.locator('textarea[name="note"]').fill("E2E project update");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Product Platform", { exact: true }).waitFor();
    assert.deepEqual(observed.projectPatches.at(-1), {
      name: "Product Platform",
      description: "Shared product experience system",
      note: "E2E project update",
    });

    await page.locator('[data-admin-action="archive-project"]').first().click();
    const projectPatchCount = observed.projectPatches.length;
    await page.locator('input[name="confirmation"]').fill("WRONG");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type ARCHIVE exactly.", { exact: true }).waitFor();
    assert.equal(observed.projectPatches.length, projectPatchCount);
    await page.locator('input[name="confirmation"]').fill("ARCHIVE");
    await page.locator('textarea[name="note"]').fill("E2E project archive");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="unarchive-project"]').first().waitFor();
    assert.deepEqual(observed.projectPatches.at(-1), {
      archived: true,
      note: "E2E project archive",
    });

    await page.locator('[data-admin-action="unarchive-project"]').first().click();
    await page.locator('input[name="confirmation"]').fill("UNARCHIVE");
    await page.locator('textarea[name="note"]').fill("E2E project return");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="archive-project"]').first().waitFor();
    assert.deepEqual(observed.projectPatches.at(-1), {
      archived: false,
      note: "E2E project return",
    });

    await page.locator('[data-admin-action="delete-project"]').first().click();
    await page.locator('input[name="confirmation"]').fill("Product Platform");
    await page.locator('textarea[name="note"]').fill("E2E project lifecycle");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="restore-project"]').first().waitFor();
    assert.deepEqual(observed.projectPatches.at(-1), {
      deleted: true,
      note: "E2E project lifecycle",
    });

    await page.locator('[data-admin-action="restore-project"]').first().click();
    await page.locator('input[name="confirmation"]').fill("RESTORE");
    await page.locator('textarea[name="note"]').fill("E2E project recovery");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="delete-project"]').first().waitFor();
    assert.deepEqual(observed.projectPatches.at(-1), {
      deleted: false,
      note: "E2E project recovery",
    });

    await openView(page, "documents", "#documentsConsole .admin-table");
    await setFilter(page, "documents", "status", "all", '[data-admin-action="open-document-detail"]');
    await page.locator('[data-admin-action="open-document-detail"]').first().click();
    await page.getByText("Revision activity", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "document-detail",
    });
    const documentDetailMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const preview = body.querySelector(".admin-document-investigation-preview");
      const contextCards = body.querySelectorAll(".admin-document-context-card");
      const storageRows = body.querySelectorAll(".admin-document-storage-row");
      const previewRect = preview.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        previewWidth: previewRect.width,
        previewHeight: previewRect.height,
        contextCardCount: contextCards.length,
        storageRowCount: storageRows.length,
      };
    });
    assert.ok(documentDetailMetrics.previewWidth >= 170);
    assert.ok(documentDetailMetrics.previewHeight >= 100);
    assert.equal(documentDetailMetrics.contextCardCount, 3);
    assert.equal(documentDetailMetrics.storageRowCount, 2);
    assert.ok(
      documentDetailMetrics.bodyScrollHeight <= documentDetailMetrics.bodyClientHeight + 1,
      `desktop Document investigation should fit without outer scrolling: ${JSON.stringify(documentDetailMetrics)}`,
    );
    assert.equal(await page.locator(".admin-document-storage-row.is-missing").count(), 2);
    assert.equal(
      await page.getByRole("button", { name: `Inspect workspace ${fixtures.workspace.name}` }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("button", { name: `Inspect project ${fixtures.project.name}` }).count(),
      1,
    );
    assert.equal(
      await page.getByRole("button", { name: `Inspect owner ${fixtures.document.owner_display_name}` }).count(),
      1,
    );
    assert.equal(await page.locator(".admin-document-sync-card dd").nth(2).textContent(), "4");
    await page.getByRole("button", { name: `Inspect project ${fixtures.project.name}` }).click();
    await page.locator('[data-admin-view-panel="projects"]').waitFor({ state: "visible" });
    assert.equal(new URL(page.url()).hash, "#projects");
    assert.equal(await filterValue(page, "projects", "q"), PROJECT_ID);
    await openView(page, "documents", "#documentsConsole .admin-table");
    await setFilter(page, "documents", "status", "all", '[data-admin-action="open-document-detail"]');
    await page.locator('[data-admin-action="open-document-detail"]').first().click();
    await page.getByText("Revision activity", { exact: true }).waitFor();
    await page.locator('#adminModal [data-admin-action="edit-document"]').click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "document-form",
    });
    await page.locator('input[name="name"]').waitFor({ state: "visible" });
    await page.waitForTimeout(80);
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("name")),
      "name",
      "Edit document should focus the name field instead of the back control",
    );
    await page.locator('[data-admin-action="return-document-detail"]').click();
    await page.getByText("Revision activity", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "document-detail",
    });
    await page.locator('#adminModal [data-admin-action="edit-document"]').click();
    await page.locator('input[name="name"]').fill("Product Landing");
    await page.locator('textarea[name="note"]').fill("E2E document rename");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Product Landing", { exact: true }).waitFor();
    assert.deepEqual(observed.documentPatches.at(-1), {
      name: "Product Landing",
      note: "E2E document rename",
    });

    await page.locator('[data-admin-action="trash-document"]').first().click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "document-lifecycle",
      danger: true,
    });
    assert.equal(await page.locator(".admin-document-nested-context").count(), 1);
    await page.locator('input[name="confirmation"]').fill("Product Landing");
    await page.locator('textarea[name="note"]').fill("E2E document lifecycle");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="restore-document"]').first().waitFor();
    assert.deepEqual(observed.documentPatches.at(-1), {
      deleted: true,
      note: "E2E document lifecycle",
    });

    await page.locator('[data-admin-action="restore-document"]').first().click();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "document-lifecycle",
    });
    await page.locator('input[name="confirmation"]').fill("RESTORE");
    await page.locator('textarea[name="note"]').fill("E2E document recovery");
    await page.locator("#adminModalSubmit").click();
    await page.locator('[data-admin-action="trash-document"]').first().waitFor();
    assert.deepEqual(observed.documentPatches.at(-1), {
      deleted: false,
      note: "E2E document recovery",
    });

    await openView(page, "jobs", "#jobsConsole .admin-table");
    const desktopJobsListMetrics = await page.locator("#jobsConsole .admin-jobs-panel").evaluate((panel) => {
      const shell = panel.querySelector(".admin-jobs-table-shell");
      const table = panel.querySelector(".admin-jobs-table");
      const row = panel.querySelector(".admin-job-row");
      const actionCell = row.querySelector(".admin-table-actions");
      const outcomeCell = row.querySelector(".admin-job-outcome-cell");
      const shellRect = shell.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const actionRect = actionCell.getBoundingClientRect();
      const outcomeRect = outcomeCell.getBoundingClientRect();
      return {
        insightCards: panel.querySelectorAll(".admin-jobs-insight-strip article").length,
        rows: panel.querySelectorAll(".admin-job-row").length,
        scopeRecords: row.querySelectorAll(".admin-job-row-scope > *").length,
        outcomeCards: row.querySelectorAll(".admin-job-row-outcome").length,
        tableDisplay: getComputedStyle(table).display,
        actionPosition: getComputedStyle(actionCell).position,
        shellClientWidth: shell.clientWidth,
        shellScrollWidth: shell.scrollWidth,
        shellLeft: shellRect.left,
        shellRight: shellRect.right,
        rowLeft: rowRect.left,
        rowRight: rowRect.right,
        outcomeRight: outcomeRect.right,
        actionLeft: actionRect.left,
      };
    });
    assert.equal(desktopJobsListMetrics.insightCards, 4);
    assert.equal(desktopJobsListMetrics.rows, 1);
    assert.equal(desktopJobsListMetrics.scopeRecords, 2);
    assert.equal(desktopJobsListMetrics.outcomeCards, 1);
    assert.equal(desktopJobsListMetrics.tableDisplay, "table");
    assert.equal(desktopJobsListMetrics.actionPosition, "static");
    assert.ok(
      desktopJobsListMetrics.shellScrollWidth <= desktopJobsListMetrics.shellClientWidth + 1,
      `desktop Jobs directory must not hide operational columns behind horizontal scroll: ${JSON.stringify(desktopJobsListMetrics)}`,
    );
    assert.ok(
      desktopJobsListMetrics.rowLeft >= desktopJobsListMetrics.shellLeft - 0.5
        && desktopJobsListMetrics.rowRight <= desktopJobsListMetrics.shellRight + 0.5
        && desktopJobsListMetrics.outcomeRight <= desktopJobsListMetrics.actionLeft + 0.5,
      `desktop Jobs row cells must remain ordered and contained: ${JSON.stringify(desktopJobsListMetrics)}`,
    );
    await page.locator('[data-admin-action="open-job-detail"]').first().click();
    await page.getByText("Terminal error", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "job-detail",
    });
    const jobDetailMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const hero = body.querySelector(".admin-job-hero");
      const commandBar = body.querySelector(".admin-job-command-bar");
      const grid = body.querySelector(".admin-job-investigation-grid");
      return {
        heroHeight: hero.getBoundingClientRect().height,
        heroWidth: hero.getBoundingClientRect().width,
        commandWidth: commandBar.getBoundingClientRect().width,
        gridWidth: grid.getBoundingClientRect().width,
        statCards: body.querySelectorAll(".admin-job-stat-grid > div").length,
        flowSteps: body.querySelectorAll(".admin-job-flow-track > li").length,
        contextCards: body.querySelectorAll(".admin-job-context-grid > *").length,
        healthCards: body.querySelectorAll(".admin-job-health-card").length,
        errorSections: body.querySelectorAll(".admin-job-error-section").length,
        payloadSections: body.querySelectorAll(".admin-job-payload-section").length,
      };
    });
    assert.ok(
      jobDetailMetrics.heroHeight >= 120,
      `job hero must retain a substantial execution surface: ${JSON.stringify(jobDetailMetrics)}`,
    );
    assert.equal(jobDetailMetrics.statCards, 4);
    assert.equal(jobDetailMetrics.flowSteps, 3);
    assert.equal(jobDetailMetrics.contextCards, 2);
    assert.equal(jobDetailMetrics.healthCards, 1);
    assert.equal(jobDetailMetrics.errorSections, 1);
    assert.equal(jobDetailMetrics.payloadSections, 1);
    await page.locator('#adminModal [data-admin-action="delete-job"]').click();
    await page.getByText("Review deletion impact", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "job-lifecycle",
      danger: true,
    });
    assert.equal(await page.locator(".admin-job-impact-grid article").count(), 3);
    await page.locator('input[name="confirmation"]').fill("WRONG");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type DELETE exactly.", { exact: true }).waitFor();
    assert.deepEqual(observed.deletedJobs, []);
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Execution overview", { exact: true }).waitFor();
    await page.locator('#adminModal [data-admin-action="delete-job"]').click();
    await page.getByText("Review deletion impact", { exact: true }).waitFor();
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    const failedJobFixture = { ...fixtures.job };
    Object.assign(fixtures.job, {
      status: "in_progress",
      finished_at: null,
      error: null,
      result: null,
    });
    await setFilter(page, "jobs", "status", "in_progress", '[data-admin-action="open-job-detail"]');
    await page.locator('[data-admin-action="open-job-detail"]').first().click();
    await page.getByText("Processing", { exact: true }).first().waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "job-detail",
    });
    assert.equal(await page.locator("#adminModal .admin-job-command-lock").count(), 1);
    assert.equal(await page.locator('#adminModal [data-admin-action="delete-job"]').count(), 0);
    assert.equal(await page.locator("#adminModal .admin-job-payload-empty").count(), 1);
    assert.equal(await page.locator("#adminModal .admin-job-timeline-section .is-active").count(), 1);
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    Object.assign(fixtures.job, {
      status: "completed",
      finished_at: now(-7),
      error: null,
      result: {
        format: "png",
        bytes: 2048,
        content_type: "image/png",
        object_key: "exports/e2e-output.png",
      },
    });
    await setFilter(page, "jobs", "status", "completed", '[data-admin-action="open-job-detail"]');
    await page.locator('[data-admin-action="open-job-detail"]').first().click();
    await page.getByText("Terminal output retained", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "job-detail",
    });
    assert.equal(await page.locator("#adminModal .admin-job-error-section").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Copy result payload", exact: true }).count(), 1);
    assert.equal(await page.getByText("2 KB", { exact: true }).count(), 1);
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    Object.assign(fixtures.job, failedJobFixture);
    await setFilter(page, "jobs", "status", "all", '[data-admin-action="open-job-detail"]');

    await openView(page, "access", "#accessConsole .admin-table");
    await page.locator(
      `[data-admin-action="open-access-detail"][data-id="${INVITE_ID}"]`,
    ).first().click();
    await page.getByText("Workspace invitation", { exact: true }).waitFor();
    await assertAdminModalContract(page, { mode: "detail" });
    await page.locator(
      `#adminModal [data-admin-action="cancel-access-invite"][data-id="${INVITE_ID}"]`,
    ).click();
    const accessActionCount = observed.accessActions.length;
    await page.locator('input[name="confirmation"]').fill("wrong@example.com");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type invitee@example.com exactly.", { exact: true }).waitFor();
    assert.equal(observed.accessActions.length, accessActionCount);
    await page.locator('input[name="confirmation"]').fill("invitee@example.com");
    await page.locator('textarea[name="note"]').fill("E2E invitation cleanup");
    await page.locator("#adminModalSubmit").click();
    await page.locator(
      `[data-admin-action="open-access-detail"][data-id="${INVITE_ID}"]`,
    ).first().waitFor({ state: "detached" });
    assert.deepEqual(observed.accessActions.at(-1), {
      path: `/v1/app-admin/access/invites/${INVITE_ID}/cancel`,
      body: {
        confirmation: "invitee@example.com",
        note: "E2E invitation cleanup",
      },
    });

    await page.locator(
      `[data-admin-action="approve-seat-request"][data-id="${SEAT_REQUEST_ID}"]`,
    ).first().click();
    const seatActionCount = observed.accessActions.length;
    await page.locator('input[name="confirmation"]').fill("wrong@example.com");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("Type owner@example.com exactly.", { exact: true }).waitFor();
    assert.equal(observed.accessActions.length, seatActionCount);
    await page.locator('input[name="confirmation"]').fill("owner@example.com");
    await page.locator('textarea[name="note"]').fill("E2E seat approval");
    await page.locator("#adminModalSubmit").click();
    await page.locator(
      `[data-admin-action="approve-seat-request"][data-id="${SEAT_REQUEST_ID}"]`,
    ).waitFor({ state: "detached" });
    assert.deepEqual(observed.accessActions.at(-1), {
      path: `/v1/app-admin/access/seat-requests/${SEAT_REQUEST_ID}/decide`,
      body: {
        action: "approve",
        confirmation: "owner@example.com",
        note: "E2E seat approval",
      },
    });

    await page.locator(
      `[data-admin-action="deny-seat-request"][data-id="${SEAT_REQUEST_DENY_ID}"]`,
    ).first().click();
    await page.locator('input[name="confirmation"]').fill("reviewer@example.com");
    await page.locator('textarea[name="note"]').fill("E2E seat denial");
    await page.locator("#adminModalSubmit").click();
    await page.locator(
      `[data-admin-action="deny-seat-request"][data-id="${SEAT_REQUEST_DENY_ID}"]`,
    ).waitFor({ state: "detached" });
    assert.deepEqual(observed.accessActions.at(-1), {
      path: `/v1/app-admin/access/seat-requests/${SEAT_REQUEST_DENY_ID}/decide`,
      body: {
        action: "deny",
        confirmation: "reviewer@example.com",
        note: "E2E seat denial",
      },
    });
    assert.equal(observed.accessActions.length, 3);

    await openView(page, "audit", "#auditConsole .admin-table");
    await page.locator('[data-admin-action="open-audit-detail"]').click();
    await page.locator("#adminModal .admin-code-section header strong").filter({ hasText: "Metadata" }).waitFor();
    await assertAdminModalContract(page, { mode: "detail" });
    await page.locator("[data-admin-modal-close]").first().click();

    await openView(page, "security", "#securityConsole .admin-operation-grid");
    const securityOperations = [
      {
        operation: "clear-rate-limits",
        phrase: "CLEAR RATE LIMITS",
        path: "/v1/app-admin/security/clear-rate-limits",
        note: "E2E throttle recovery",
      },
      {
        operation: "revoke-user-sessions",
        phrase: "REVOKE USER SESSIONS",
        path: "/v1/app-admin/security/revoke-user-sessions",
        note: "E2E global sign-out",
      },
      {
        operation: "revoke-admin-sessions",
        phrase: "REVOKE ADMIN SESSIONS",
        path: "/v1/app-admin/security/revoke-other-admin-sessions",
        note: "E2E owner-session cleanup",
      },
      {
        operation: "test-telegram",
        phrase: "SEND TELEGRAM TEST",
        path: "/v1/app-admin/security/test-telegram",
        note: "E2E delivery proof",
      },
    ];
    for (const [index, operation] of securityOperations.entries()) {
      await page.locator(`[data-operation="${operation.operation}"]`).click();
      await assertAdminModalContract(page, {
        mode: "form",
        danger: index === 1 || index === 2,
      });
      if (index === 0) {
        await page.locator('input[name="confirmation"]').fill("WRONG");
        await page.locator("#adminModalSubmit").click();
        await page.getByText(`Type ${operation.phrase} exactly.`, { exact: true }).waitFor();
        assert.equal(observed.securityActions.length, 0);
      }
      await page.locator('input[name="confirmation"]').fill(operation.phrase);
      await page.locator('textarea[name="note"]').fill(operation.note);
      await page.locator("#adminModalSubmit").click();
      await page.locator("#adminModal").waitFor({ state: "hidden" });
      assert.deepEqual(observed.securityActions.at(-1), {
        path: operation.path,
        body: {
          confirmation: operation.phrase,
          note: operation.note,
        },
      });
    }
    assert.equal(observed.securityActions.length, securityOperations.length);

    await openView(page, "settings", "#settingsConsole .settings-tabbar");
    assert.equal(await page.locator('[data-settings-tab="general"]').getAttribute('aria-selected'), 'true');
    await page.locator('input[name="product_name"]').fill('Figma Viewer Studio');
    await page.locator('[data-settings-form="general"] button[type="submit"]').click();
    await page.locator('input[name="product_name"]').waitFor();
    assert.equal(observed.settingsUpdates.at(-1).section, 'general');
    assert.equal(observed.settingsUpdates.at(-1).body.product_name, 'Figma Viewer Studio');
    await page.locator('[data-settings-tab="sms"]').click();
    await page.locator('[data-settings-action="sms-credentials"]').click();
    await page.locator('[data-settings-result="sms"].is-success').waitFor();
    await page.locator('[data-settings-tab="billing"]').click();
    assert.equal(await page.locator('input[name="professional_price_id"]').inputValue(), 'price_professional');
    await assertNoViewportOverflow(page, '[data-admin-view-panel="settings"]');

    await openView(page, "maturity", "#maturityView .maturity-score-card");
    assert.equal(await page.locator("#maturityAutomationState").count(), 1);
    assert.equal(await page.locator("#maturityEvidenceNotice").count(), 1);
    assert.equal(await page.locator("#maturityMeasurementCards").count(), 1);
    assert.equal(await page.locator("#maturityRefreshEvidenceButton").count(), 1);
    assert.equal(await page.locator("#maturityExactParity").count(), 1);
    assert.deepEqual(
      await page.locator("#maturityScoreCards .maturity-score-ring small").allTextContents(),
      ["maturity", "maturity", "maturity"],
      "audited maturity cards must not label their scores as product completion",
    );
    assert.ok(
      (await page.locator("#maturityScoreCards .maturity-score-ring").nth(1).getAttribute("aria-label"))
        .includes("audited maturity"),
      "the Figma model score must identify itself as audited maturity",
    );
    assert.equal(await page.locator("#maturityCapabilityToolbar .admin-directory-search-control").count(), 1);
    assert.equal(await page.locator("#maturityCapabilityFilterStatus").count(), 1);
    assert.equal(await page.locator("#maturityCapabilityFiltersReset").isDisabled(), true);
    const maturitySearch = page.locator("#maturityCapabilitySearch");
    await maturitySearch.fill("no matching capability e2e");
    await page.locator("#maturityCapabilityList .maturity-capability-empty").waitFor();
    assert.equal(await page.locator("#maturityCapabilitySearchClear").isVisible(), true);
    assert.equal(
      await page.locator('#maturityCapabilityFilterStatus [data-maturity-filter-clear="query"]').count(),
      1,
    );
    await page.locator("#maturityCapabilitySearchClear").click();
    await page.locator("#maturityCapabilityList .maturity-capability-card").first().waitFor();
    assert.equal(await maturitySearch.inputValue(), "");
    assert.equal(
      await maturitySearch.evaluate((input) => document.activeElement === input),
      true,
      "clearing Product Health search must return focus to the input",
    );
    await page.locator("#maturityStatusFilter").selectOption("partial");
    await page.locator('#maturityCapabilityFilterStatus [data-maturity-filter-clear="status"]').waitFor();
    assert.equal(await page.locator("#maturityCapabilityFiltersReset").isEnabled(), true);
    await page.locator("#maturityCapabilityFiltersReset").click();
    assert.equal(await page.locator("#maturityStatusFilter").inputValue(), "all");
    assert.equal(await page.locator("#maturityCapabilityFiltersReset").isDisabled(), true);
    assert.equal(await page.locator("#maturityCapabilityList .maturity-capability-card").count(), 8);
    await page.locator('[data-maturity-action="show-more-capabilities"]').click();
    assert.ok(
      await page.locator("#maturityCapabilityList .maturity-capability-card").count() > 8,
      "product health should progressively reveal additional capabilities",
    );
    await page.locator('[data-maturity-action="show-fewer-capabilities"]').click();
    assert.equal(await page.locator("#maturityCapabilityList .maturity-capability-card").count(), 8);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    assert.equal(await page.locator("#adminNavToggle").isVisible(), true);
    assert.equal(await page.locator("#adminNavToggle").getAttribute("aria-expanded"), "false");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    assert.ok(await page.evaluate(() => window.scrollY > 0), "mobile view should be scrollable");
    for (const view of [
      "overview",
      "users",
      "organizations",
      "workspaces",
      "projects",
      "documents",
      "jobs",
      "access",
      "maturity",
      "audit",
      "security",
      "settings",
    ]) {
      await page.locator("#adminNavToggle").click();
      assert.equal(await page.locator("#adminNavToggle").getAttribute("aria-expanded"), "true");
      await page.locator(`[data-admin-view="${view}"]`).click();
      await page.locator(`[data-admin-view-panel="${view}"]`).waitFor({ state: "visible" });
      assert.equal(await page.locator("#adminNavToggle").getAttribute("aria-expanded"), "false");
      if (view === "overview") {
        assert.ok(
          await page.evaluate(() => window.scrollY <= 1),
          "switching admin views should reset the page scroll position",
        );
        await assertOverviewSurface(page, { mobile: true });
      }
      await assertNoViewportOverflow(page, `[data-admin-view-panel="${view}"]`);
      const directorySpec = directorySpecs.find((candidate) => candidate.view === view);
      if (directorySpec) {
        await assertDirectorySurface(page, directorySpec, { mobile: true });
      }
      if (view === "maturity") {
        const maturityFilterMetrics = await page.locator("#maturityCapabilityToolbar").evaluate((toolbar) => {
          const rect = toolbar.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            viewportWidth: document.documentElement.clientWidth,
            searchControls: toolbar.querySelectorAll(".admin-directory-search-control").length,
            filterStatuses: toolbar.querySelectorAll(".admin-directory-filter-status").length,
            resetControls: toolbar.querySelectorAll(".admin-directory-filter-reset").length,
          };
        });
        assert.equal(maturityFilterMetrics.searchControls, 1);
        assert.equal(maturityFilterMetrics.filterStatuses, 1);
        assert.equal(maturityFilterMetrics.resetControls, 1);
        assert.ok(
          maturityFilterMetrics.left >= -0.5
            && maturityFilterMetrics.right <= maturityFilterMetrics.viewportWidth + 0.5,
          `mobile Product Health filters must remain contained: ${JSON.stringify(maturityFilterMetrics)}`,
        );
      }
    }

    await page.locator("#adminNavToggle").click();
    await page.locator('[data-admin-view="organizations"]').click();
    await page.locator('[data-admin-view-panel="organizations"]').waitFor({ state: "visible" });
    await setFilter(page, "organizations", "status", "all", '[data-admin-action="open-organization-detail"]');
    await page.locator('[data-admin-action="open-organization-detail"]').first().click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "organization-detail",
    });
    const mobileOrganizationMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const shell = body.closest(".admin-modal-shell");
      const hero = body.querySelector(".admin-organization-hero");
      const commandBar = body.querySelector(".admin-organization-command-bar");
      const commandActions = body.querySelector(".admin-organization-command-actions");
      const statGrid = body.querySelector(".admin-organization-stat-grid");
      const investigationGrid = body.querySelector(".admin-organization-investigation-grid");
      const memberRow = body.querySelector(".admin-organization-member-row");
      const shellRect = shell.getBoundingClientRect();
      const heroRect = hero.getBoundingClientRect();
      const commandRect = commandBar.getBoundingClientRect();
      const memberRect = memberRow.getBoundingClientRect();
      const heroStyle = getComputedStyle(hero);
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyScrollTop: body.scrollTop,
        shellTop: shellRect.top,
        shellRight: shellRect.right,
        shellBottom: shellRect.bottom,
        shellLeft: shellRect.left,
        heroLeft: heroRect.left,
        heroRight: heroRect.right,
        heroHeight: heroRect.height,
        heroDisplay: heroStyle.display,
        heroMinHeight: heroStyle.minHeight,
        heroOverflow: heroStyle.overflow,
        heroColumns: heroStyle.gridTemplateColumns,
        heroRows: heroStyle.gridTemplateRows,
        heroChildren: Array.from(hero.children).map((child) => {
          const rect = child.getBoundingClientRect();
          return { className: child.className, top: rect.top, bottom: rect.bottom, height: rect.height };
        }),
        commandRight: commandRect.right,
        memberRight: memberRect.right,
        commandColumns: getComputedStyle(commandActions).gridTemplateColumns.split(" ").length,
        statColumns: getComputedStyle(statGrid).gridTemplateColumns.split(" ").length,
        investigationColumns: getComputedStyle(investigationGrid).gridTemplateColumns.split(" ").length,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    assert.equal(mobileOrganizationMetrics.bodyScrollTop, 0);
    assert.ok(
      mobileOrganizationMetrics.bodyScrollHeight > mobileOrganizationMetrics.bodyClientHeight,
      `mobile Organization investigation must scroll in the shared body: ${JSON.stringify(mobileOrganizationMetrics)}`,
    );
    assert.ok(
      mobileOrganizationMetrics.heroHeight >= 260,
      `mobile Organization hero must retain a substantial identity surface: ${JSON.stringify(mobileOrganizationMetrics)}`,
    );
    assert.equal(mobileOrganizationMetrics.commandColumns, 2);
    assert.equal(mobileOrganizationMetrics.statColumns, 2);
    assert.equal(mobileOrganizationMetrics.investigationColumns, 1);
    assert.ok(
      mobileOrganizationMetrics.shellTop >= -0.5
        && mobileOrganizationMetrics.shellLeft >= -0.5
        && mobileOrganizationMetrics.shellRight <= mobileOrganizationMetrics.viewportWidth + 0.5
        && mobileOrganizationMetrics.shellBottom <= mobileOrganizationMetrics.viewportHeight + 0.5
        && mobileOrganizationMetrics.heroLeft >= -0.5
        && mobileOrganizationMetrics.heroRight <= mobileOrganizationMetrics.viewportWidth + 0.5
        && mobileOrganizationMetrics.commandRight <= mobileOrganizationMetrics.viewportWidth + 0.5
        && mobileOrganizationMetrics.memberRight <= mobileOrganizationMetrics.viewportWidth + 0.5,
      `mobile Organization investigation chrome must stay contained: ${JSON.stringify(mobileOrganizationMetrics)}`,
    );
    const mobileOrganizationScrollTop = await page.locator("#adminModalBody").evaluate((body) => {
      body.scrollTop = Math.min(340, body.scrollHeight - body.clientHeight);
      return body.scrollTop;
    });
    assert.ok(mobileOrganizationScrollTop > 0, "mobile Organization investigation must accept scrolling");

    await page.locator('#adminModal [data-admin-action="edit-organization"]').evaluate((button) => button.click());
    await page.getByText("Organization identity", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-form",
    });
    const mobileOrganizationFormMetrics = await page.locator("#adminModalBody").evaluate((body) => ({
      scrollTop: body.scrollTop,
      identityColumns: getComputedStyle(body.querySelector(".admin-organization-identity-fields"))
        .gridTemplateColumns.split(" ").length,
      contextColumns: getComputedStyle(body.querySelector(".admin-organization-nested-context"))
        .gridTemplateColumns.split(" ").length,
    }));
    assert.equal(mobileOrganizationFormMetrics.scrollTop, 0);
    assert.equal(mobileOrganizationFormMetrics.identityColumns, 1);
    assert.equal(mobileOrganizationFormMetrics.contextColumns, 1);
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Tenant overview", { exact: true }).waitFor();

    await page.locator('#adminModal [data-admin-action="delete-organization"]').evaluate((button) => button.click());
    await page.getByText("Review tenant impact", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "organization-lifecycle",
      danger: true,
    });
    const mobileOrganizationLifecycleMetrics = await page.locator("#adminModalBody").evaluate((body) => ({
      scrollTop: body.scrollTop,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
      impactColumns: getComputedStyle(body.querySelector(".admin-organization-impact-grid"))
        .gridTemplateColumns.split(" ").length,
    }));
    assert.equal(mobileOrganizationLifecycleMetrics.scrollTop, 0);
    assert.equal(mobileOrganizationLifecycleMetrics.impactColumns, 1);
    assert.ok(mobileOrganizationLifecycleMetrics.scrollHeight >= mobileOrganizationLifecycleMetrics.clientHeight);
    assert.equal(
      await page.locator('input[name="confirmation"]').evaluate((input) => document.activeElement === input),
      true,
      "mobile tenant lifecycle confirmation must receive focus",
    );
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    await page.locator("#adminNavToggle").click();
    await page.locator('[data-admin-view="workspaces"]').click();
    await page.locator('[data-admin-view-panel="workspaces"]').waitFor({ state: "visible" });
    await setFilter(page, "workspaces", "status", "all", '[data-admin-action="open-workspace-detail"]');
    await page.locator('[data-admin-action="open-workspace-detail"]').first().click();
    await page.getByText("Operating footprint", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "workspace-detail",
    });
    const mobileWorkspaceMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const shell = body.closest(".admin-modal-shell");
      const hero = body.querySelector(".admin-workspace-hero");
      const commandBar = body.querySelector(".admin-workspace-command-bar");
      const commandActions = body.querySelector(".admin-workspace-command-actions");
      const statGrid = body.querySelector(".admin-workspace-stat-grid");
      const routeGrid = body.querySelector(".admin-workspace-route-grid");
      const tenancyGrid = body.querySelector(".admin-workspace-tenancy-grid");
      const investigationGrid = body.querySelector(".admin-workspace-investigation-grid");
      const shellRect = shell.getBoundingClientRect();
      const heroRect = hero.getBoundingClientRect();
      const commandRect = commandBar.getBoundingClientRect();
      const commandActionsRect = commandActions.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyScrollTop: body.scrollTop,
        shellTop: shellRect.top,
        shellRight: shellRect.right,
        shellBottom: shellRect.bottom,
        shellLeft: shellRect.left,
        heroLeft: heroRect.left,
        heroRight: heroRect.right,
        heroHeight: heroRect.height,
        commandRight: commandRect.right,
        commandBottom: commandRect.bottom,
        commandActionsBottom: commandActionsRect.bottom,
        commandColumns: getComputedStyle(commandActions).gridTemplateColumns.split(" ").length,
        statColumns: getComputedStyle(statGrid).gridTemplateColumns.split(" ").length,
        routeColumns: getComputedStyle(routeGrid).gridTemplateColumns.split(" ").length,
        tenancyColumns: getComputedStyle(tenancyGrid).gridTemplateColumns.split(" ").length,
        investigationColumns: getComputedStyle(investigationGrid).gridTemplateColumns.split(" ").length,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    assert.equal(mobileWorkspaceMetrics.bodyScrollTop, 0);
    assert.ok(
      mobileWorkspaceMetrics.bodyScrollHeight > mobileWorkspaceMetrics.bodyClientHeight,
      `mobile Workspace investigation must scroll in the shared body: ${JSON.stringify(mobileWorkspaceMetrics)}`,
    );
    assert.ok(
      mobileWorkspaceMetrics.heroHeight >= 270,
      `mobile Workspace hero must retain a substantial identity surface: ${JSON.stringify(mobileWorkspaceMetrics)}`,
    );
    assert.equal(mobileWorkspaceMetrics.commandColumns, 2);
    assert.equal(mobileWorkspaceMetrics.statColumns, 2);
    assert.equal(mobileWorkspaceMetrics.routeColumns, 1);
    assert.equal(mobileWorkspaceMetrics.tenancyColumns, 1);
    assert.equal(mobileWorkspaceMetrics.investigationColumns, 1);
    assert.ok(
      mobileWorkspaceMetrics.commandActionsBottom <= mobileWorkspaceMetrics.commandBottom + 0.5,
      `mobile Workspace command actions must stay inside their bar: ${JSON.stringify(mobileWorkspaceMetrics)}`,
    );
    assert.ok(
      mobileWorkspaceMetrics.shellTop >= -0.5
        && mobileWorkspaceMetrics.shellLeft >= -0.5
        && mobileWorkspaceMetrics.shellRight <= mobileWorkspaceMetrics.viewportWidth + 0.5
        && mobileWorkspaceMetrics.shellBottom <= mobileWorkspaceMetrics.viewportHeight + 0.5
        && mobileWorkspaceMetrics.heroLeft >= -0.5
        && mobileWorkspaceMetrics.heroRight <= mobileWorkspaceMetrics.viewportWidth + 0.5
        && mobileWorkspaceMetrics.commandRight <= mobileWorkspaceMetrics.viewportWidth + 0.5,
      `mobile Workspace investigation chrome must stay contained: ${JSON.stringify(mobileWorkspaceMetrics)}`,
    );
    const mobileWorkspaceScrollTop = await page.locator("#adminModalBody").evaluate((body) => {
      body.scrollTop = Math.min(340, body.scrollHeight - body.clientHeight);
      return body.scrollTop;
    });
    assert.ok(mobileWorkspaceScrollTop > 0, "mobile Workspace investigation must accept scrolling");

    await page.locator('#adminModal [data-admin-action="edit-workspace"]').evaluate((button) => button.click());
    await page.getByText("Workspace identity & plan", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "workspace-form",
    });
    const mobileWorkspaceFormMetrics = await page.locator("#adminModalBody").evaluate((body) => ({
      scrollTop: body.scrollTop,
      identityColumns: getComputedStyle(body.querySelector(".admin-workspace-identity-fields"))
        .gridTemplateColumns.split(" ").length,
      contextColumns: getComputedStyle(body.querySelector(".admin-workspace-nested-context"))
        .gridTemplateColumns.split(" ").length,
    }));
    assert.equal(mobileWorkspaceFormMetrics.scrollTop, 0);
    assert.equal(mobileWorkspaceFormMetrics.identityColumns, 1);
    assert.equal(mobileWorkspaceFormMetrics.contextColumns, 1);
    assert.equal(
      await page.locator('input[name="name"]').evaluate((input) => document.activeElement === input),
      true,
      "mobile Workspace edit name must receive focus",
    );
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Operating footprint", { exact: true }).waitFor();

    await page.locator('#adminModal [data-admin-action="delete-workspace"]').evaluate((button) => button.click());
    await page.getByText("Review workspace impact", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "workspace-lifecycle",
      danger: true,
    });
    const mobileWorkspaceLifecycleMetrics = await page.locator("#adminModalBody").evaluate((body) => ({
      scrollTop: body.scrollTop,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
      impactColumns: getComputedStyle(body.querySelector(".admin-workspace-impact-grid"))
        .gridTemplateColumns.split(" ").length,
    }));
    assert.equal(mobileWorkspaceLifecycleMetrics.scrollTop, 0);
    assert.equal(mobileWorkspaceLifecycleMetrics.impactColumns, 1);
    assert.ok(mobileWorkspaceLifecycleMetrics.scrollHeight >= mobileWorkspaceLifecycleMetrics.clientHeight);
    assert.equal(
      await page.locator('input[name="confirmation"]').evaluate((input) => document.activeElement === input),
      true,
      "mobile Workspace lifecycle confirmation must receive focus",
    );
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    await page.locator("#adminNavToggle").click();
    await page.locator('[data-admin-view="documents"]').click();
    await page.locator('[data-admin-view-panel="documents"]').waitFor({ state: "visible" });
    await setFilter(page, "documents", "status", "all", '[data-admin-action="open-document-detail"]');
    await page.locator('[data-admin-action="open-document-detail"]').first().click();
    await page.getByText("Revision activity", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "document-detail",
    });
    const mobileDocumentMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const shell = body.closest(".admin-modal-shell");
      const preview = body.querySelector(".admin-document-investigation-preview");
      const contextGrid = body.querySelector(".admin-document-context-grid");
      const commandBar = body.querySelector(".admin-document-command-bar");
      const shellRect = shell.getBoundingClientRect();
      const previewRect = preview.getBoundingClientRect();
      const commandRect = commandBar.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyScrollTop: body.scrollTop,
        shellTop: shellRect.top,
        shellRight: shellRect.right,
        shellBottom: shellRect.bottom,
        shellLeft: shellRect.left,
        previewWidth: previewRect.width,
        previewHeight: previewRect.height,
        contextColumns: getComputedStyle(contextGrid).gridTemplateColumns.split(" ").length,
        commandRight: commandRect.right,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    assert.equal(mobileDocumentMetrics.bodyScrollTop, 0);
    assert.ok(
      mobileDocumentMetrics.bodyScrollHeight > mobileDocumentMetrics.bodyClientHeight,
      `mobile Document investigation must scroll in the shared body: ${JSON.stringify(mobileDocumentMetrics)}`,
    );
    assert.ok(
      mobileDocumentMetrics.previewWidth >= 300,
      `mobile document preview must remain substantial: ${JSON.stringify(mobileDocumentMetrics)}`,
    );
    assert.ok(mobileDocumentMetrics.previewHeight >= 170);
    assert.equal(mobileDocumentMetrics.contextColumns, 1);
    assert.ok(
      mobileDocumentMetrics.shellTop >= -0.5
        && mobileDocumentMetrics.shellLeft >= -0.5
        && mobileDocumentMetrics.shellRight <= mobileDocumentMetrics.viewportWidth + 0.5
        && mobileDocumentMetrics.shellBottom <= mobileDocumentMetrics.viewportHeight + 0.5
        && mobileDocumentMetrics.commandRight <= mobileDocumentMetrics.viewportWidth + 0.5,
      `mobile Document investigation chrome must stay contained: ${JSON.stringify(mobileDocumentMetrics)}`,
    );
    const mobileDocumentScrollTop = await page.locator("#adminModalBody").evaluate((body) => {
      body.scrollTop = Math.min(320, body.scrollHeight - body.clientHeight);
      return body.scrollTop;
    });
    assert.ok(mobileDocumentScrollTop > 0, "mobile Document investigation must accept scrolling");
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    await page.locator("#adminNavToggle").click();
    await page.locator('[data-admin-view="jobs"]').click();
    await page.locator('[data-admin-view-panel="jobs"]').waitFor({ state: "visible" });
    await setFilter(page, "jobs", "status", "all", '[data-admin-action="open-job-detail"]');
    const mobileJobsListMetrics = await page.locator("#jobsConsole .admin-jobs-panel").evaluate((panel) => {
      const shell = panel.querySelector(".admin-jobs-table-shell");
      const table = panel.querySelector(".admin-jobs-table");
      const head = table.querySelector("thead");
      const row = table.querySelector(".admin-job-row");
      const rowRect = row.getBoundingClientRect();
      const actionLabel = row.querySelector(".admin-table-action-label");
      const visible = (selector) => {
        const element = row.querySelector(selector);
        const rect = element.getBoundingClientRect();
        return getComputedStyle(element).display !== "none" && rect.width > 0 && rect.height > 0;
      };
      return {
        tableDisplay: getComputedStyle(table).display,
        headDisplay: getComputedStyle(head).display,
        rowDisplay: getComputedStyle(row).display,
        filterColumns: getComputedStyle(panel.querySelector(".admin-jobs-filter-bar")).gridTemplateColumns.split(" ").length,
        shellClientWidth: shell.clientWidth,
        shellScrollWidth: shell.scrollWidth,
        rowLeft: rowRect.left,
        rowRight: rowRect.right,
        viewportWidth: document.documentElement.clientWidth,
        statusVisible: visible(".admin-job-status-cell"),
        scopeVisible: visible(".admin-job-scope-cell"),
        executionVisible: visible(".admin-job-execution-cell"),
        outcomeVisible: visible(".admin-job-outcome-cell"),
        actionsVisible: visible(".admin-table-actions"),
        actionLabelPosition: getComputedStyle(actionLabel).position,
        actionLabelWidth: actionLabel.getBoundingClientRect().width,
      };
    });
    assert.equal(mobileJobsListMetrics.tableDisplay, "block");
    assert.equal(mobileJobsListMetrics.headDisplay, "none");
    assert.equal(mobileJobsListMetrics.rowDisplay, "grid");
    assert.equal(mobileJobsListMetrics.filterColumns, 1);
    assert.ok(mobileJobsListMetrics.statusVisible);
    assert.ok(mobileJobsListMetrics.scopeVisible);
    assert.ok(mobileJobsListMetrics.executionVisible);
    assert.ok(mobileJobsListMetrics.outcomeVisible);
    assert.ok(mobileJobsListMetrics.actionsVisible);
    assert.equal(mobileJobsListMetrics.actionLabelPosition, "static");
    assert.ok(mobileJobsListMetrics.actionLabelWidth > 20);
    assert.ok(
      mobileJobsListMetrics.shellScrollWidth <= mobileJobsListMetrics.shellClientWidth + 1
        && mobileJobsListMetrics.rowLeft >= -0.5
        && mobileJobsListMetrics.rowRight <= mobileJobsListMetrics.viewportWidth + 0.5,
      `mobile Jobs card list must stay contained without horizontal scrolling: ${JSON.stringify(mobileJobsListMetrics)}`,
    );
    await page.locator('[data-admin-action="open-job-detail"]').first().click();
    await page.getByText("Execution overview", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "job-detail",
    });
    const mobileJobMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const shell = body.closest(".admin-modal-shell");
      const hero = body.querySelector(".admin-job-hero");
      const commandBar = body.querySelector(".admin-job-command-bar");
      const commandActions = body.querySelector(".admin-job-command-actions");
      const statGrid = body.querySelector(".admin-job-stat-grid");
      const flowTrack = body.querySelector(".admin-job-flow-track");
      const contextGrid = body.querySelector(".admin-job-context-grid");
      const investigationGrid = body.querySelector(".admin-job-investigation-grid");
      const shellRect = shell.getBoundingClientRect();
      const heroRect = hero.getBoundingClientRect();
      const commandRect = commandBar.getBoundingClientRect();
      const commandActionsRect = commandActions.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyScrollTop: body.scrollTop,
        shellTop: shellRect.top,
        shellRight: shellRect.right,
        shellBottom: shellRect.bottom,
        shellLeft: shellRect.left,
        heroLeft: heroRect.left,
        heroRight: heroRect.right,
        heroHeight: heroRect.height,
        commandRight: commandRect.right,
        commandBottom: commandRect.bottom,
        commandActionsBottom: commandActionsRect.bottom,
        commandColumns: getComputedStyle(commandActions).gridTemplateColumns.split(" ").length,
        statColumns: getComputedStyle(statGrid).gridTemplateColumns.split(" ").length,
        flowColumns: getComputedStyle(flowTrack).gridTemplateColumns.split(" ").length,
        contextColumns: getComputedStyle(contextGrid).gridTemplateColumns.split(" ").length,
        investigationColumns: getComputedStyle(investigationGrid).gridTemplateColumns.split(" ").length,
        viewportWidth: document.documentElement.clientWidth,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    assert.equal(mobileJobMetrics.bodyScrollTop, 0);
    assert.ok(
      mobileJobMetrics.bodyScrollHeight > mobileJobMetrics.bodyClientHeight,
      `mobile Pipeline investigation must scroll in the shared body: ${JSON.stringify(mobileJobMetrics)}`,
    );
    assert.ok(
      mobileJobMetrics.heroHeight >= 280,
      `mobile Pipeline hero must retain a substantial execution surface: ${JSON.stringify(mobileJobMetrics)}`,
    );
    assert.equal(mobileJobMetrics.commandColumns, 2);
    assert.equal(mobileJobMetrics.statColumns, 2);
    assert.equal(mobileJobMetrics.flowColumns, 1);
    assert.equal(mobileJobMetrics.contextColumns, 1);
    assert.equal(mobileJobMetrics.investigationColumns, 1);
    assert.ok(
      mobileJobMetrics.commandActionsBottom <= mobileJobMetrics.commandBottom + 0.5,
      `mobile Pipeline actions must stay inside their command bar: ${JSON.stringify(mobileJobMetrics)}`,
    );
    assert.ok(
      mobileJobMetrics.shellTop >= -0.5
        && mobileJobMetrics.shellLeft >= -0.5
        && mobileJobMetrics.shellRight <= mobileJobMetrics.viewportWidth + 0.5
        && mobileJobMetrics.shellBottom <= mobileJobMetrics.viewportHeight + 0.5
        && mobileJobMetrics.heroLeft >= -0.5
        && mobileJobMetrics.heroRight <= mobileJobMetrics.viewportWidth + 0.5
        && mobileJobMetrics.commandRight <= mobileJobMetrics.viewportWidth + 0.5,
      `mobile Pipeline investigation chrome must stay contained: ${JSON.stringify(mobileJobMetrics)}`,
    );
    const mobileJobScrollTop = await page.locator("#adminModalBody").evaluate((body) => {
      body.scrollTop = Math.min(360, body.scrollHeight - body.clientHeight);
      return body.scrollTop;
    });
    assert.ok(mobileJobScrollTop > 0, "mobile Pipeline investigation must accept scrolling");

    await page.locator('#adminModal [data-admin-action="delete-job"]').evaluate((button) => button.click());
    await page.getByText("Review deletion impact", { exact: true }).waitFor();
    await assertAdminModalContract(page, {
      mode: "form",
      variant: "job-lifecycle",
      danger: true,
    });
    const mobileJobLifecycleMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const impact = body.querySelector(".admin-job-lifecycle-impact");
      const impactGrid = body.querySelector(".admin-job-impact-grid");
      const confirmation = body.querySelector(".admin-job-confirmation-panel");
      const impactRect = impact.getBoundingClientRect();
      const impactGridRect = impactGrid.getBoundingClientRect();
      const confirmationRect = confirmation.getBoundingClientRect();
      return {
        scrollTop: body.scrollTop,
        scrollHeight: body.scrollHeight,
        clientHeight: body.clientHeight,
        impactBottom: impactRect.bottom,
        impactGridBottom: impactGridRect.bottom,
        confirmationTop: confirmationRect.top,
        impactColumns: getComputedStyle(impactGrid).gridTemplateColumns.split(" ").length,
        contextColumns: getComputedStyle(body.querySelector(".admin-job-nested-context"))
          .gridTemplateColumns.split(" ").length,
      };
    });
    assert.equal(mobileJobLifecycleMetrics.scrollTop, 0);
    assert.equal(mobileJobLifecycleMetrics.impactColumns, 1);
    assert.equal(mobileJobLifecycleMetrics.contextColumns, 1);
    assert.ok(mobileJobLifecycleMetrics.scrollHeight >= mobileJobLifecycleMetrics.clientHeight);
    assert.ok(
      mobileJobLifecycleMetrics.impactGridBottom <= mobileJobLifecycleMetrics.impactBottom + 0.5
        && mobileJobLifecycleMetrics.confirmationTop >= mobileJobLifecycleMetrics.impactBottom - 0.5,
      `mobile Pipeline impact and confirmation panels must not overlap: ${JSON.stringify(mobileJobLifecycleMetrics)}`,
    );
    assert.equal(
      await page.locator('input[name="confirmation"]').evaluate((input) => document.activeElement === input),
      true,
      "mobile Pipeline deletion confirmation must receive focus",
    );
    await page.getByRole("button", { name: "Back to investigation", exact: true }).click();
    await page.getByText("Execution overview", { exact: true }).waitFor();
    await page.locator('#adminModal [data-admin-action="delete-job"]').evaluate((button) => button.click());
    await page.locator('input[name="confirmation"]').fill("DELETE");
    await page.locator("#adminModalSubmit").click();
    await page.getByText("No pipeline records yet", { exact: true }).waitFor();
    assert.equal(await page.locator("#jobsConsole .admin-jobs-empty-state").count(), 1);
    assert.deepEqual(observed.deletedJobs, [JOB_ID]);

    await page.locator("#adminNavToggle").click();
    await page.locator('[data-admin-view="users"]').click();
    await page.locator('[data-admin-view-panel="users"]').waitFor({ state: "visible" });
    await setFilter(page, "users", "status", "all", '[data-admin-action="open-user-detail"]');
    await page.locator('[data-admin-action="open-user-detail"]').first().click();
    await page.getByText("Active sessions", { exact: true }).first().waitFor();
    await assertAdminModalContract(page, {
      mode: "detail",
      variant: "user-detail",
    });
    const mobileModalMetrics = await page.locator("#adminModalBody").evaluate((body) => {
      const activityList = body.querySelector(".admin-user-list-section .admin-detail-list");
      const activitySection = body.querySelector(".admin-user-list-section");
      const detailColumns = body.querySelector(".admin-user-detail-columns");
      const sideStack = body.querySelector(".admin-user-side-stack");
      const documentsList = body.querySelector(".admin-user-documents-section .admin-detail-list");
      const shell = body.closest(".admin-modal-shell");
      const footer = shell.querySelector(".admin-modal-footer");
      const shellRect = shell.getBoundingClientRect();
      const footerRect = footer.getBoundingClientRect();
      return {
        bodyClientHeight: body.clientHeight,
        bodyScrollHeight: body.scrollHeight,
        bodyScrollTop: body.scrollTop,
        activityOverflowY: getComputedStyle(activityList).overflowY,
        activitySectionHeight: activitySection.clientHeight,
        activitySectionScrollHeight: activitySection.scrollHeight,
        activitySectionMaxHeight: getComputedStyle(activitySection).maxHeight,
        activityListHeight: activityList.clientHeight,
        activityListScrollHeight: activityList.scrollHeight,
        detailColumnsHeight: detailColumns.clientHeight,
        detailColumnsScrollHeight: detailColumns.scrollHeight,
        sideStackHeight: sideStack.clientHeight,
        sideStackScrollHeight: sideStack.scrollHeight,
        documentsListHeight: documentsList.clientHeight,
        documentsListScrollHeight: documentsList.scrollHeight,
        shellTop: shellRect.top,
        shellBottom: shellRect.bottom,
        footerBottom: footerRect.bottom,
        viewportHeight: document.documentElement.clientHeight,
      };
    });
    assert.equal(mobileModalMetrics.bodyScrollTop, 0);
    assert.equal(mobileModalMetrics.activityOverflowY, "visible");
    assert.ok(
      mobileModalMetrics.bodyScrollHeight > mobileModalMetrics.bodyClientHeight,
      `mobile detail content must scroll in the shared modal body: ${JSON.stringify(mobileModalMetrics)}`,
    );
    assert.ok(
      mobileModalMetrics.shellTop >= -0.5
        && mobileModalMetrics.shellBottom <= mobileModalMetrics.viewportHeight + 0.5
        && mobileModalMetrics.footerBottom <= mobileModalMetrics.viewportHeight + 0.5,
      `mobile modal chrome must remain inside the viewport: ${JSON.stringify(mobileModalMetrics)}`,
    );
    const mobileScrollTop = await page.locator("#adminModalBody").evaluate((body) => {
      body.scrollTop = Math.min(240, body.scrollHeight - body.clientHeight);
      return body.scrollTop;
    });
    assert.ok(mobileScrollTop > 0, "mobile modal body must accept scrolling");
    await page.locator('#adminModal [data-admin-action="edit-user"]').evaluate((button) => button.click());
    await page.locator('input[name="display_name"]').waitFor({ state: "visible" });
    await assertAdminModalContract(page, { mode: "form" });
    assert.equal(
      await page.locator("#adminModalBody").evaluate((body) => body.scrollTop),
      0,
      "opening a form from a scrolled mobile detail must reset the shared body",
    );
    await page.locator("[data-admin-modal-close]").first().click();
    await page.locator("#adminModal").waitFor({ state: "hidden" });

    await page.locator("#lockButton").click();
    await assertAdminModalContract(page, { mode: "form" });
    await page.locator('input[name="confirmation"]').fill("LOGOUT");
    const rejectedSessionChecksBeforeLogout = observed.unauthenticatedSessionChecks;
    await page.locator("#adminModalSubmit").click();
    await page.waitForURL(/\/admin\/login\/\?return=/, { timeout: 15000 });
    await waitFor(
      () => observed.unauthenticatedSessionChecks > rejectedSessionChecksBeforeLogout,
      "logout must invalidate the session before the login page probes again",
    );
    await page.locator("#adminLoginForm").waitFor({ state: "visible" });
    assert.equal(observed.logoutCount, 1);
    assert.equal(auth.sessionActive, false);
    assert.equal(await page.evaluate(() => localStorage.getItem("figma.admin_session")), null);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("figma.admin_session")), null);
    assert.equal(observed.coverageSessionHeader, "admin-session-test");

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    console.log("Admin login, thirteen online views plus hidden local Parity Ops, owner settings, mutations, security operations, logout, and mobile containment passed.");
  } finally {
    if (browser) await browser.close();
    await stopProcess(converter);
  }
}

async function openView(page, view, readySelector) {
  await page.locator(`[data-admin-view="${view}"]`).click();
  await page.locator(`[data-admin-view-panel="${view}"]`).waitFor({ state: "visible" });
  if (readySelector) await page.locator(readySelector).first().waitFor();
}

async function assertQuickActionNavigation(page, action, expectedView) {
  await page.locator("#quickActionButton").click();
  await page.locator("#adminModal").waitFor({ state: "visible" });
  await page.locator(`#adminModal [data-admin-action="${action}"]`).click();
  await page.locator(`[data-admin-view-panel="${expectedView}"]`).waitFor({ state: "visible" });
  assert.equal(new URL(page.url()).hash, `#${expectedView}`);
}

async function filterValue(page, view, key) {
  return page.locator(
    `[data-admin-filter][data-view="${view}"][data-key="${key}"]`,
  ).inputValue();
}

async function setFilter(page, view, key, value, readySelector) {
  const filter = page.locator(
    `[data-admin-filter][data-view="${view}"][data-key="${key}"]`,
  );
  await filter.selectOption(value);
  if (readySelector) await page.locator(readySelector).first().waitFor();
}

async function assertDirectorySurface(page, spec, options = {}) {
  const metrics = await page.locator(`#${spec.consoleId} .admin-directory-panel`).evaluate((panel) => {
    const shell = panel.querySelector(".admin-table-shell");
    const table = panel.querySelector(".admin-table");
    const head = table.querySelector("thead");
    const row = table.querySelector(".admin-directory-row, .admin-job-row");
    const actionCell = row?.querySelector(".admin-table-actions");
    const actionLabel = row?.querySelector(".admin-table-action-label");
    const rowRect = row?.getBoundingClientRect();
    return {
      searchControls: panel.querySelectorAll(".admin-directory-search-control").length,
      searchIcons: panel.querySelectorAll(".admin-directory-search-control > span .admin-icon").length,
      filterStatuses: panel.querySelectorAll(".admin-directory-filter-status").length,
      resetControls: panel.querySelectorAll(".admin-directory-filter-reset").length,
      activeCount: panel.querySelector(".admin-directory-filter-status")?.dataset.activeFilterCount,
      resultSummary: panel.querySelector(".admin-directory-result-summary strong")?.textContent?.trim(),
      shellClientWidth: shell.clientWidth,
      shellScrollWidth: shell.scrollWidth,
      tableDisplay: getComputedStyle(table).display,
      headDisplay: getComputedStyle(head).display,
      rowDisplay: row ? getComputedStyle(row).display : null,
      rowLeft: rowRect?.left ?? null,
      rowRight: rowRect?.right ?? null,
      actionPosition: actionCell ? getComputedStyle(actionCell).position : null,
      actionLabelPosition: actionLabel ? getComputedStyle(actionLabel).position : null,
      actionLabelWidth: actionLabel?.getBoundingClientRect().width ?? 0,
      viewportWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
      hasDesignedEmptyState: Boolean(panel.querySelector(".admin-directory-empty-state, .admin-jobs-empty-state")),
    };
  });

  assert.equal(metrics.searchControls, 1, `${spec.view} must expose one designed search control`);
  assert.equal(metrics.searchIcons, 1, `${spec.view} search must have a visible search affordance`);
  assert.equal(metrics.filterStatuses, 1, `${spec.view} must expose filter/result status`);
  assert.equal(metrics.resetControls, 1, `${spec.view} must expose one reset control`);
  assert.ok(metrics.resultSummary, `${spec.view} must describe its matching result count`);
  assert.ok(
    metrics.shellScrollWidth <= metrics.shellClientWidth + 1,
    `${spec.view} directory must not hide columns behind horizontal scroll: ${JSON.stringify(metrics)}`,
  );
  assert.ok(
    metrics.pageWidth <= metrics.viewportWidth,
    `${spec.view} directory must stay inside the page viewport: ${JSON.stringify(metrics)}`,
  );

  if (options.mobile) {
    assert.equal(metrics.tableDisplay, "block", `${spec.view} must become a mobile card list`);
    assert.equal(metrics.headDisplay, "none", `${spec.view} must hide desktop headings on mobile`);
    if (metrics.rowDisplay) {
      assert.equal(metrics.rowDisplay, "grid", `${spec.view} records must become mobile cards`);
      assert.ok(
        metrics.rowLeft >= -0.5 && metrics.rowRight <= metrics.viewportWidth + 0.5,
        `${spec.view} mobile cards must remain contained: ${JSON.stringify(metrics)}`,
      );
      assert.equal(metrics.actionLabelPosition, "static");
      assert.ok(metrics.actionLabelWidth > 20, `${spec.view} mobile action labels must remain visible`);
    } else {
      assert.ok(metrics.hasDesignedEmptyState, `${spec.view} empty results must use the designed empty state`);
    }
  } else {
    assert.equal(metrics.tableDisplay, "table", `${spec.view} must retain desktop table semantics`);
    if (metrics.actionPosition) {
      assert.equal(metrics.actionPosition, "static", `${spec.view} desktop actions must not cover data columns`);
    }
  }
}

async function assertOverviewSurface(page, options = {}) {
  const metrics = await page.locator("#overviewConsole").evaluate((consoleView) => {
    const rectFor = (selector) => {
      const element = consoleView.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        display: getComputedStyle(element).display,
        columns: getComputedStyle(element).gridTemplateColumns,
      };
    };
    const actionButtons = Array.from(consoleView.querySelectorAll(
      ".admin-attention-action, .admin-security-manage-link",
    ));
    return {
      viewportWidth: document.documentElement.clientWidth,
      viewportHeight: document.documentElement.clientHeight,
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      status: rectFor(".admin-overview-status-strip"),
      metricsPanel: rectFor(".admin-overview-metrics"),
      metricLayout: rectFor(".admin-overview-metric-layout"),
      footprintGrid: rectFor(".admin-overview-footprint-grid"),
      operationsGrid: rectFor(".admin-overview-operations-grid"),
      workbench: rectFor(".admin-overview-workbench"),
      activityList: rectFor(".admin-overview-activity-panel .admin-activity-list"),
      metricCount: consoleView.querySelectorAll(".admin-overview-metric").length,
      footprintCount: consoleView.querySelectorAll(".admin-overview-footprint-grid .admin-overview-metric").length,
      operationsCount: consoleView.querySelectorAll(".admin-overview-operations-grid .admin-overview-metric").length,
      clusterCount: consoleView.querySelectorAll(".admin-overview-metric-cluster").length,
      attentionCount: consoleView.querySelectorAll(".admin-attention-row").length,
      attentionActionCount: consoleView.querySelectorAll(".admin-attention-row .admin-attention-action").length,
      securityCount: consoleView.querySelectorAll(".admin-security-summary-grid > div").length,
      activityCount: consoleView.querySelectorAll(".admin-overview-activity-panel .admin-activity-row").length,
      activityInsideWorkbench: Boolean(consoleView.querySelector(
        ".admin-overview-workbench > .admin-overview-activity-panel",
      )),
      metricCardHeights: Array.from(consoleView.querySelectorAll(".admin-overview-metric"))
        .map((card) => card.getBoundingClientRect().height),
      attentionRowHeights: Array.from(consoleView.querySelectorAll(".admin-attention-row"))
        .map((row) => row.getBoundingClientRect().height),
      statusMetaCount: consoleView.querySelectorAll(".admin-overview-status-meta > div").length,
      legacyHeroCount: consoleView.querySelectorAll(".admin-command-hero, .admin-overview-hero").length,
      duplicateHeroActionCount: consoleView.querySelectorAll(".admin-command-actions").length,
      smallestActionHeight: actionButtons.length
        ? Math.min(...actionButtons.map((button) => button.getBoundingClientRect().height))
        : 0,
    };
  });

  assert.ok(metrics.status, "Overview must expose current operational posture");
  assert.equal(metrics.legacyHeroCount, 0, "Overview must not restore the oversized command hero");
  assert.equal(metrics.duplicateHeroActionCount, 0, "Overview must keep actions with their owning sections");
  assert.equal(metrics.statusMetaCount, 3, "Overview posture must retain snapshot, session, and delivery context");
  assert.equal(metrics.clusterCount, 2, "Overview metrics must separate footprint from operational signals");
  assert.equal(metrics.metricCount, 9, "Overview must retain all nine backend-backed metrics");
  assert.equal(metrics.footprintCount, 5);
  assert.equal(metrics.operationsCount, 4);
  assert.equal(metrics.securityCount, 6, "Overview security posture must retain all six signals");
  assert.equal(metrics.activityInsideWorkbench, true, "Audit activity must share the operational workbench");
  assert.equal(
    metrics.attentionActionCount,
    metrics.attentionCount,
    "Every Overview attention item must retain a direct action",
  );
  assert.ok(metrics.activityList, "Overview must expose a designed audit activity surface");
  assert.ok(
    metrics.pageWidth <= metrics.viewportWidth,
    `Overview must remain within the page viewport: ${JSON.stringify(metrics)}`,
  );

  if (options.mobile) {
    for (const [label, rect] of Object.entries({
      status: metrics.status,
      metrics: metrics.metricLayout,
      workbench: metrics.workbench,
      activity: metrics.activityList,
    })) {
      assert.ok(
        rect && rect.left >= -0.5 && rect.right <= metrics.viewportWidth + 0.5,
        `mobile Overview ${label} must remain contained: ${JSON.stringify(metrics)}`,
      );
    }
    assert.equal(
      metrics.footprintGrid.columns.trim().split(/\s+/).length,
      1,
      "mobile product-footprint metrics must use a single readable column",
    );
    assert.equal(
      metrics.operationsGrid.columns.trim().split(/\s+/).length,
      1,
      "mobile operational metrics must use a single readable column",
    );
    assert.ok(
      metrics.smallestActionHeight >= 40,
      `mobile Overview actions must remain touchable: ${JSON.stringify(metrics)}`,
    );
  } else {
    assert.ok(
      metrics.status.height <= 90,
      `desktop Overview posture must remain compact: ${JSON.stringify(metrics)}`,
    );
    assert.ok(
      metrics.metricsPanel.height <= 250,
      `desktop Overview metrics must remain a compact band: ${JSON.stringify(metrics)}`,
    );
    assert.ok(
      Math.max(...metrics.metricCardHeights) <= 96,
      `desktop Overview metric cards must remain single-row dense: ${JSON.stringify(metrics)}`,
    );
    assert.ok(
      Math.max(...metrics.attentionRowHeights) <= (metrics.attentionCount >= 3 ? 68 : 100),
      `desktop Overview attention rows must remain scan-friendly: ${JSON.stringify(metrics)}`,
    );
    assert.ok(
      metrics.workbench.height <= 300,
      `desktop Overview workbench must remain visible at one glance: ${JSON.stringify(metrics)}`,
    );
    assert.ok(
      metrics.workbench.bottom <= metrics.viewportHeight + 0.5,
      `desktop Overview workbench must fit inside the initial viewport: ${JSON.stringify(metrics)}`,
    );
    assert.equal(
      metrics.metricLayout.columns.trim().split(/\s+/).length,
      2,
      "desktop Overview must preserve separate footprint and operational columns",
    );
    assert.equal(
      metrics.workbench.columns.trim().split(/\s+/).length,
      3,
      "desktop attention, authentication, and audit panels must share one workbench row",
    );
  }
}

async function assertNoViewportOverflow(page, selector) {
  const overflow = await page.evaluate((targetSelector) => {
    const target = document.querySelector(targetSelector);
    const rect = target ? target.getBoundingClientRect() : null;
    return {
      viewportWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
      targetRight: rect ? rect.right : null,
      targetLeft: rect ? rect.left : null,
    };
  }, selector);
  assert.ok(
    overflow.pageWidth <= overflow.viewportWidth,
    `admin page overflows viewport for ${selector}: ${JSON.stringify(overflow)}`,
  );
  assert.ok(
    overflow.targetRight == null || overflow.targetRight <= overflow.viewportWidth + 0.5,
    `admin view exceeds viewport for ${selector}: ${JSON.stringify(overflow)}`,
  );
  assert.ok(
    overflow.targetLeft == null || overflow.targetLeft >= -0.5,
    `admin view starts outside viewport for ${selector}: ${JSON.stringify(overflow)}`,
  );
}

async function assertAdminModalContract(page, options = {}) {
  const metrics = await page.locator("#adminModal").evaluate((modal) => {
    const shell = modal.querySelector(".admin-modal-shell");
    const header = modal.querySelector(".admin-modal-header");
    const body = modal.querySelector(".admin-modal-body");
    const footer = modal.querySelector(".admin-modal-footer");
    const modalRect = modal.getBoundingClientRect();
    const shellRect = shell.getBoundingClientRect();
    const headerRect = header.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    return {
      mode: modal.dataset.modalMode,
      variant: modal.dataset.modalVariant || "",
      danger: modal.classList.contains("admin-modal--danger"),
      modalOverflow: getComputedStyle(modal).overflow,
      bodyOverflowX: getComputedStyle(body).overflowX,
      bodyOverflowY: getComputedStyle(body).overflowY,
      shellDisplay: getComputedStyle(shell).display,
      footerDisplay: getComputedStyle(footer).display,
      modalRect: {
        top: modalRect.top,
        right: modalRect.right,
        bottom: modalRect.bottom,
        left: modalRect.left,
      },
      shellRect: {
        top: shellRect.top,
        right: shellRect.right,
        bottom: shellRect.bottom,
        left: shellRect.left,
      },
      headerBottom: headerRect.bottom,
      footerTop: footerRect.top,
      viewport: {
        width: document.documentElement.clientWidth,
        height: document.documentElement.clientHeight,
      },
    };
  });
  assert.equal(metrics.mode, options.mode || "form");
  assert.equal(metrics.variant, options.variant || "");
  assert.equal(metrics.danger, Boolean(options.danger));
  assert.equal(metrics.modalOverflow, "hidden");
  assert.equal(metrics.bodyOverflowX, "hidden");
  assert.equal(metrics.bodyOverflowY, "auto");
  assert.equal(metrics.shellDisplay, "grid");
  if (["user-detail", "document-detail", "organization-detail", "workspace-detail", "job-detail"].includes(options.variant)) {
    assert.equal(metrics.footerDisplay, "none");
  } else {
    assert.notEqual(metrics.footerDisplay, "none");
  }
  assert.ok(
    metrics.modalRect.left >= -0.5
      && metrics.modalRect.top >= -0.5
      && metrics.modalRect.right <= metrics.viewport.width + 0.5
      && metrics.modalRect.bottom <= metrics.viewport.height + 0.5,
    `admin modal must fit its viewport: ${JSON.stringify(metrics)}`,
  );
  if (metrics.footerDisplay !== "none") {
    assert.ok(
      metrics.headerBottom <= metrics.footerTop + 0.5,
      `modal header and footer must leave a valid body scroll region: ${JSON.stringify(metrics)}`,
    );
  }
  return metrics;
}

run().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
