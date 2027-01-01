#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const BACKEND = path.join(ROOT, "backend");
const PRIMARY_API = process.env.FIGMA_API_BASE || "http://127.0.0.1:8080";
const VIEWER_BASE = process.env.FIGMA_VIEWER_BASE || "http://127.0.0.1:8123";
const POSTGRES_CONTAINER = process.env.FIGMA_QA_POSTGRES_CONTAINER || "figma-postgres";
const MINIO_CONTAINER = process.env.FIGMA_QA_MINIO_CONTAINER || "figma-minio";
const ACCOUNT_A = process.env.FIGMA_QA_ACCOUNT_A || "qa01-130951@example.local";
const ACCOUNT_B = process.env.FIGMA_QA_ACCOUNT_B || "qa02-130951@example.local";
const PASSWORD = process.env.FIGMA_QA_PASSWORD || "TestPass123!";
const ARTIFACT_DIR = path.resolve(
  process.env.FIGMA_QA_BACKUP_ARTIFACT_DIR
    || path.join(ROOT, "trash", "collaboration-audit", "backup-restore"),
);
const FIXTURE_DIR = path.join(ARTIFACT_DIR, "fixture-e2e");
const KEEP_BACKUP = /^(?:1|true|yes)$/i.test(
  String(process.env.FIGMA_QA_KEEP_BACKUP || ""),
);
const CHROME_BIN = process.env.CHROME_BIN
  || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function commandFailure(command, args, result) {
  const stderr = Buffer.isBuffer(result.stderr)
    ? result.stderr.toString("utf8")
    : String(result.stderr || "");
  const stdout = Buffer.isBuffer(result.stdout)
    ? result.stdout.toString("utf8")
    : String(result.stdout || "");
  const detail = [stderr.trim(), stdout.trim()].filter(Boolean).join("\n").slice(-12_000);
  return new Error(`${command} exited ${result.status}: ${detail || args[0] || "no output"}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || ROOT,
    env: options.env || process.env,
    input: options.input,
    encoding: options.encoding === undefined ? null : options.encoding,
    maxBuffer: options.maxBuffer || 1024 * 1024 * 1024,
    stdio: options.stdio,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    throw commandFailure(command, args, result);
  }
  return result;
}

function docker(args, options = {}) {
  return run("docker", args, options);
}

function dockerText(args, options = {}) {
  const result = docker(args, { ...options, encoding: "utf8" });
  return String(result.stdout || "").trim();
}

function detectMinioNetwork() {
  const raw = dockerText(["inspect", MINIO_CONTAINER, "--format", "{{json .NetworkSettings.Networks}}"]);
  const networks = Object.keys(JSON.parse(raw));
  assert.ok(networks.length, `${MINIO_CONTAINER} has no Docker network`);
  return process.env.FIGMA_QA_DOCKER_NETWORK || networks[0];
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", `'\\''`)}'`;
}

function mc(network, command, mounts = []) {
  const args = ["run", "--rm", "--network", network];
  for (const mount of mounts) {
    args.push("-v", mount);
  }
  args.push(
    "--entrypoint", "/bin/sh",
    "minio/mc:latest",
    "-c",
    `mc alias set local http://${MINIO_CONTAINER}:9000 figma figmadev123 >/dev/null && ${command}`,
  );
  return dockerText(args);
}

function walkFiles(root) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  const visit = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  visit(root);
  return out.sort();
}

function treeManifest(root) {
  const files = walkFiles(root).map((full) => {
    const bytes = fs.readFileSync(full);
    return {
      path: path.relative(root, full).split(path.sep).join("/"),
      bytes: bytes.length,
      sha256: sha256(bytes),
    };
  });
  const aggregate = sha256(Buffer.from(files.map((entry) => (
    `${entry.path}\0${entry.bytes}\0${entry.sha256}\n`
  )).join("")));
  return {
    files,
    objectCount: files.length,
    bytes: files.reduce((sum, entry) => sum + entry.bytes, 0),
    sha256: aggregate,
  };
}

function psql(database, sql) {
  return dockerText([
    "exec", POSTGRES_CONTAINER,
    "psql", "-U", "figma", "-d", database,
    "-v", "ON_ERROR_STOP=1", "-Atc", sql,
  ]);
}

function databaseHead(database, documentId) {
  const raw = psql(
    database,
    `SELECT latest_update_seq FROM documents WHERE id = '${documentId}'::uuid`,
  );
  assert.match(raw, /^\d+$/, `missing document head for ${documentId} in ${database}`);
  return Number(raw);
}

async function api(base, pathname, options = {}) {
  const response = await fetch(`${base}${pathname}`, {
    method: options.method || "GET",
    headers: {
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!response.ok && !options.allowFailure) {
    throw new Error(
      `${options.method || "GET"} ${base}${pathname} -> ${response.status}: ${
        typeof body === "string" ? body : JSON.stringify(body)
      }`,
    );
  }
  return { response, body };
}

async function login(base, email) {
  const { body } = await api(base, "/v1/auth/password", {
    method: "POST",
    body: { email, password: PASSWORD },
  });
  assert.equal(typeof body?.access_token, "string", `missing token for ${email}`);
  return body;
}

function authRecord(tokens) {
  return {
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
    expires_at: Date.now() + (Math.max(60, Number(tokens.expires_in) || 900) * 1000),
  };
}

async function waitFor(check, message, timeoutMs = 30_000, intervalMs = 120) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await wait(intervalMs);
  }
  throw new Error(`${message}${lastError ? `: ${lastError.message}` : ""}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });
}

async function waitForTcp(port, label) {
  return waitFor(() => new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(500);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    const fail = () => {
      socket.destroy();
      resolve(false);
    };
    socket.once("error", fail);
    socket.once("timeout", fail);
  }), `${label} did not accept TCP connections`, 30_000, 150);
}

async function waitForHttp(url, label, child = null) {
  return waitFor(async () => {
    if (child && child.exitCode != null) {
      throw new Error(`${label} exited with ${child.exitCode}`);
    }
    const response = await fetch(url).catch(() => null);
    return response?.ok ? response : null;
  }, `${label} did not become ready at ${url}`, 60_000, 180);
}

function startService(binary, env, logPath) {
  assert.ok(fs.existsSync(binary), `missing service binary: ${binary}`);
  const fd = fs.openSync(logPath, "a");
  const child = spawn(binary, [], {
    cwd: BACKEND,
    env: { ...process.env, ...env },
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  return child;
}

async function stopService(child) {
  if (!child || child.exitCode != null) return;
  child.kill("SIGTERM");
  const exited = await Promise.race([
    new Promise((resolve) => child.once("exit", () => resolve(true))),
    wait(8_000).then(() => false),
  ]);
  if (!exited && child.exitCode == null) {
    child.kill("SIGKILL");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      wait(2_000),
    ]);
  }
}

function commentFingerprint(response) {
  return (response?.comments || []).map((comment) => ({
    id: comment.id,
    parent_id: comment.parent_id || null,
    body: comment.body,
    page_id: comment.page_id || null,
    node_id: comment.node_id || null,
    anchor_offset_x: comment.anchor_offset_x ?? null,
    anchor_offset_y: comment.anchor_offset_y ?? null,
    region_width: comment.region_width ?? null,
    region_height: comment.region_height ?? null,
    mentions: (comment.mentions || []).map((mention) => (
      typeof mention === "string" ? mention : mention.user_id || mention.id
    )).filter(Boolean).sort(),
    reactions: Object.entries(comment.reactions || {}).map(([emoji, reaction]) => ({
      emoji,
      count: reaction.count,
      me_reacted: reaction.me_reacted,
    })).sort((left, right) => left.emoji.localeCompare(right.emoji)),
    attachments: (comment.attachments || []).map((attachment) => ({
      id: attachment.id,
      asset_url: attachment.asset_url || attachment.storage_url || attachment.url || null,
      content_type: attachment.content_type || null,
      byte_size: attachment.byte_size || null,
      sha256: attachment.sha256 || null,
    })).sort((left, right) => left.id.localeCompare(right.id)),
  })).sort((left, right) => left.id.localeCompare(right.id));
}

function observeBrowserPage(page, label, errors, httpFailures) {
  page.on("pageerror", (error) => errors.push(`${label}: ${error.stack || error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/favicon|Failed to load resource.*404/i.test(text)) return;
    errors.push(`${label}: ${text}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      httpFailures.push({
        label,
        status: response.status(),
        url: response.url(),
        resourceType: response.request().resourceType(),
      });
    }
  });
}

async function openRecoveredViewer(browser, apiBase, tokens, documentId, label, errors, httpFailures) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 1,
    serviceWorkers: "allow",
  });
  await context.addInitScript(({ viewerOrigin, apiOrigin, auth }) => {
    if (window.location.origin !== viewerOrigin) return;
    window.FIGMA_API_BASE = apiOrigin;
    window.localStorage.setItem("figma.auth", JSON.stringify(auth));
  }, {
    viewerOrigin: new URL(VIEWER_BASE).origin,
    apiOrigin: apiBase,
    auth: authRecord(tokens),
  });
  const page = await context.newPage();
  observeBrowserPage(page, label, errors, httpFailures);
  await page.goto(`${VIEWER_BASE}/design/?doc=${documentId}`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  await waitFor(
    () => page.evaluate(() => (
      !!window.__viewerDebug
      && !!window.__figmaViewerDebug
      && window.FigmaViewerRealtime?.isReady?.() === true
      && document.body.classList.contains("viewer-ready")
    )),
    `${label} did not cold-open the restored realtime document`,
    45_000,
  );
  return { context, page };
}

async function addPage(page, name) {
  await page.locator("#add-page-button").click();
  const input = page.locator("[data-page-rename-input]").last();
  await input.waitFor({ state: "visible" });
  await input.fill(name);
  await input.press("Enter");
  return waitFor(() => page.evaluate((expected) => {
    let found = false;
    window.FigmaViewerRealtime?.pages?.forEach?.((value) => {
      const record = typeof value?.toJSON === "function" ? value.toJSON() : value;
      if (record?.name === expected) found = true;
    });
    return found;
  }, name), `author did not commit restored page ${name}`);
}

async function main() {
  const startedAt = Date.now();
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.rmSync(FIXTURE_DIR, { recursive: true, force: true });
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "figma-collaboration-recovery-"));
  const backupRoot = path.join(tempRoot, "object-backup");
  const verifyRoot = path.join(tempRoot, "object-verify");
  const dumpPath = path.join(tempRoot, "figma.pgcustom");
  const suffix = `${process.pid}-${Date.now()}`;
  const restoreDatabase = `figma_recovery_${process.pid}_${Date.now()}`;
  const redisContainer = `figma-recovery-redis-${suffix}`;
  const natsContainer = `figma-recovery-nats-${suffix}`;
  const evidence = {
    startedAt: new Date(startedAt).toISOString(),
    scope: "local logical PostgreSQL plus object backup/restore into isolated collaboration services",
    checks: {},
    caveats: [
      "This proves a local logical backup/restore and cold service boot, not replicated storage or multi-region failover.",
      "Redis and NATS are intentionally rebuilt empty; durable collaboration truth is recovered from PostgreSQL and object storage.",
    ],
  };

  let failure = null;
  let browser = null;
  let recoveredA = null;
  let recoveredB = null;
  let apiChild = null;
  let realtimeChild = null;
  let documentId = "";
  let workspaceId = "";
  let sourceToken = "";
  let fixtureResult = null;
  let objectKeys = [];
  let objectBackupComplete = false;
  let objectsDeleted = false;
  let objectsRestored = false;
  let restoreDatabaseCreated = false;
  const cleanupErrors = [];

  try {
    const primaryHealth = await fetch(`${PRIMARY_API}/readyz?strict=1`);
    assert.equal(primaryHealth.status, 200, "primary API is not strictly ready");
    const viewerHealth = await fetch(`${VIEWER_BASE}/health`);
    assert.equal(viewerHealth.status, 200, "viewer server is not healthy");

    const fixtureRun = run(process.execPath, [path.join(__dirname, "check_collaboration_e2e.js")], {
      env: {
        ...process.env,
        FIGMA_API_BASE: PRIMARY_API,
        FIGMA_VIEWER_BASE: VIEWER_BASE,
        FIGMA_QA_BROWSER_ENGINE: "chromium",
        FIGMA_QA_ARTIFACT_DIR: FIXTURE_DIR,
        FIGMA_QA_PRESERVE_FIXTURE: "1",
      },
      stdio: "inherit",
    });
    assert.equal(fixtureRun.status, 0);
    fixtureResult = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "result.json"), "utf8"));
    assert.equal(fixtureResult.fixturePreserved, true);
    assert.equal(Object.values(fixtureResult.checks).every(Boolean), true);
    workspaceId = fixtureResult.workspaceId;
    documentId = fixtureResult.documentId;
    evidence.fixture = {
      workspaceId,
      documentId,
      sourceChecks: Object.keys(fixtureResult.checks).length,
      sharedCanvasAsset: fixtureResult.sharedCanvasAsset,
      canvasCommentId: fixtureResult.canvasComment?.id || null,
      regionCommentId: fixtureResult.regionComment?.id || null,
      replyCommentId: fixtureResult.commentReply?.id || null,
    };
    evidence.checks.twoAccountFixture = true;

    const sourceTokens = await login(PRIMARY_API, ACCOUNT_A);
    sourceToken = sourceTokens.access_token;
    const sourceComments = (await api(
      PRIMARY_API,
      `/v1/documents/${documentId}/comments?limit=100`,
      { token: sourceToken },
    )).body;
    const sourceCommentFingerprint = commentFingerprint(sourceComments);
    const backupHead = databaseHead("figma", documentId);
    const sourceCommentCount = Number(psql(
      "figma",
      `SELECT COUNT(*) FROM comments WHERE document_id = '${documentId}'::uuid`,
    ));
    assert.equal(sourceCommentFingerprint.length, sourceCommentCount);
    evidence.source = {
      latestUpdateSeq: backupHead,
      comments: sourceCommentCount,
      databaseBytes: Number(psql("figma", "SELECT pg_database_size(current_database())")),
    };

    const canonicalUrl = fixtureResult.sharedCanvasAsset.canonicalUrl;
    const sourceResolution = (await api(
      PRIMARY_API,
      `/v1/documents/${documentId}/assets/resolve`,
      {
        method: "POST",
        token: sourceToken,
        body: { asset_urls: [canonicalUrl] },
      },
    )).body;
    const sourceSignedUrl = sourceResolution.assets?.[0]?.download_url || "";
    assert.match(sourceSignedUrl, /X-Amz-Signature=/i);
    assert.equal((await fetch(sourceSignedUrl)).status, 200);

    const backupStartedAt = Date.now();
    const dump = docker(["exec", POSTGRES_CONTAINER, "pg_dump", "-U", "figma", "-d", "figma", "-Fc", "--no-owner", "--no-acl"]);
    assert.ok(Buffer.isBuffer(dump.stdout) && dump.stdout.length > 0, "pg_dump returned no bytes");
    fs.writeFileSync(dumpPath, dump.stdout);

    const network = detectMinioNetwork();
    fs.mkdirSync(backupRoot, { recursive: true });
    mc(
      network,
      "for bucket in figma-docs figma-exports figma-imports; do mkdir -p /backup/$bucket; mc mirror --quiet --overwrite local/$bucket /backup/$bucket; done",
      [`${backupRoot}:/backup`],
    );
    objectBackupComplete = true;
    const objectManifest = treeManifest(backupRoot);
    assert.ok(objectManifest.objectCount > 0, "object backup contained no objects");

    const uuidPattern = `(?:${workspaceId}|${documentId})`;
    objectKeys = mc(
      network,
      `mc find local/figma-docs --regex ${shellQuote(uuidPattern)} --print '{}'`,
    ).split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    assert.ok(objectKeys.length > 0, "fixture did not own any discoverable document objects");
    const sourceObjectHashes = Object.fromEntries(objectKeys.map((objectKey) => {
      const relative = objectKey.replace(/^local\/figma-docs\//, "");
      const file = path.join(backupRoot, "figma-docs", ...relative.split("/"));
      assert.ok(fs.existsSync(file), `object backup missing ${relative}`);
      return [relative, sha256(fs.readFileSync(file))];
    }));
    evidence.backup = {
      durationMs: Date.now() - backupStartedAt,
      database: {
        format: "PostgreSQL custom",
        bytes: dump.stdout.length,
        sha256: sha256(dump.stdout),
        headSeq: backupHead,
      },
      objects: {
        count: objectManifest.objectCount,
        bytes: objectManifest.bytes,
        sha256: objectManifest.sha256,
        fixtureObjectCount: objectKeys.length,
        fixtureSha256: sha256(Buffer.from(JSON.stringify(sourceObjectHashes))),
      },
    };
    evidence.checks.consistentBackupCaptured = true;

    const restoreStartedAt = Date.now();
    mc(network, `mc rm --force ${objectKeys.map(shellQuote).join(" ")}`);
    objectsDeleted = true;
    const afterDelete = mc(
      network,
      `mc find local/figma-docs --regex ${shellQuote(uuidPattern)} --print '{}'`,
    );
    assert.equal(afterDelete.trim(), "", "fixture objects remained after simulated object loss");
    const missingObjectResponse = await fetch(sourceSignedUrl);
    assert.ok(missingObjectResponse.status >= 400, "deleted object remained browser-readable");
    evidence.checks.objectLossObserved = true;

    docker(["exec", POSTGRES_CONTAINER, "createdb", "-U", "figma", "-T", "template0", restoreDatabase]);
    restoreDatabaseCreated = true;
    docker([
      "exec", "-i", POSTGRES_CONTAINER,
      "pg_restore", "-U", "figma", "-d", restoreDatabase,
      "--no-owner", "--no-acl", "--exit-on-error",
    ], { input: fs.readFileSync(dumpPath) });

    mc(
      network,
      "mc mirror --quiet --overwrite /backup/figma-docs local/figma-docs",
      [`${backupRoot}:/backup:ro`],
    );
    objectsRestored = true;
    fs.mkdirSync(verifyRoot, { recursive: true });
    mc(
      network,
      "mkdir -p /verify/figma-docs && mc mirror --quiet --overwrite local/figma-docs /verify/figma-docs",
      [`${verifyRoot}:/verify`],
    );
    const restoredObjectHashes = Object.fromEntries(objectKeys.map((objectKey) => {
      const relative = objectKey.replace(/^local\/figma-docs\//, "");
      const file = path.join(verifyRoot, "figma-docs", ...relative.split("/"));
      assert.ok(fs.existsSync(file), `restored object missing ${relative}`);
      return [relative, sha256(fs.readFileSync(file))];
    }));
    assert.deepEqual(restoredObjectHashes, sourceObjectHashes);
    evidence.checks.objectHashesRestored = true;

    const restoredHeadBeforeBoot = databaseHead(restoreDatabase, documentId);
    assert.equal(restoredHeadBeforeBoot, backupHead, "restored database head lost acknowledged edits");
    assert.equal(
      Number(psql(
        restoreDatabase,
        `SELECT COUNT(*) FROM comments WHERE document_id = '${documentId}'::uuid`,
      )),
      sourceCommentCount,
      "restored database lost comments",
    );
    evidence.checks.databaseHeadRestored = true;

    const [redisPort, natsPort, apiPort, realtimePort] = await Promise.all([
      getFreePort(), getFreePort(), getFreePort(), getFreePort(),
    ]);
    docker([
      "run", "-d", "--name", redisContainer,
      "-p", `127.0.0.1:${redisPort}:6379`,
      "redis:7-alpine", "redis-server", "--appendonly", "yes",
    ]);
    docker([
      "run", "-d", "--name", natsContainer,
      "-p", `127.0.0.1:${natsPort}:4222`,
      "nats:2.10-alpine", "-js",
    ]);
    await Promise.all([
      waitForTcp(redisPort, "recovery Redis"),
      waitForTcp(natsPort, "recovery NATS"),
    ]);

    const recoveryNode = `recovery-${suffix}`;
    const recoveryApi = `http://127.0.0.1:${apiPort}`;
    const recoveryRealtime = `http://127.0.0.1:${realtimePort}`;
    const commonEnv = {
      DATABASE_URL: `postgres://figma:figma@127.0.0.1:5432/${restoreDatabase}`,
      REDIS_URL: `redis://127.0.0.1:${redisPort}`,
      NATS_URL: `nats://127.0.0.1:${natsPort}`,
      S3_ENDPOINT: "http://127.0.0.1:9000",
      S3_REGION: "us-east-1",
      S3_FORCE_PATH_STYLE: "true",
      AWS_ACCESS_KEY_ID: "figma",
      AWS_SECRET_ACCESS_KEY: "figmadev123",
      S3_BUCKET_DOCS: "figma-docs",
      S3_BUCKET_EXPORTS: "figma-exports",
      S3_BUCKET_IMPORTS: "figma-imports",
      S3_PUBLIC_BASE: "http://127.0.0.1:9000",
      JWT_PRIVATE_KEY_PATH: path.join(BACKEND, "secrets", "jwt_private.pem"),
      JWT_PUBLIC_KEY_PATH: path.join(BACKEND, "secrets", "jwt_public.pem"),
      JWT_ISSUER: "figma-api.local",
      JWT_AUDIENCE_API: "figma-api",
      JWT_AUDIENCE_REALTIME: "realtime",
      FIGMA_REALTIME_POOL: "recovery",
      RUST_LOG: process.env.FIGMA_QA_RECOVERY_RUST_LOG || "warn",
    };
    apiChild = startService(
      path.join(BACKEND, "target", "debug", "figma-api"),
      {
        ...commonEnv,
        FIGMA_API_BIND: `127.0.0.1:${apiPort}`,
        FIGMA_REALTIME_WS_URL: `ws://127.0.0.1:${realtimePort}/ws`,
        FIGMA_REALTIME_DEFAULT_NODE_ID: recoveryNode,
        CORS_ALLOWED_ORIGINS: new URL(VIEWER_BASE).origin,
      },
      path.join(ARTIFACT_DIR, "recovery-api.log"),
    );
    await waitForHttp(`${recoveryApi}/readyz?strict=1`, "recovery API", apiChild);

    realtimeChild = startService(
      path.join(BACKEND, "target", "debug", "figma-realtime"),
      {
        ...commonEnv,
        FIGMA_REALTIME_BIND: `127.0.0.1:${realtimePort}`,
        FIGMA_REALTIME_NODE_ID: recoveryNode,
        FIGMA_REALTIME_PUBLIC_WS_URL: `ws://127.0.0.1:${realtimePort}/ws`,
      },
      path.join(ARTIFACT_DIR, "recovery-realtime.log"),
    );
    await waitForHttp(`${recoveryRealtime}/readyz?strict=1`, "recovery realtime", realtimeChild);
    evidence.restore = {
      database: restoreDatabase,
      readyMs: Date.now() - restoreStartedAt,
      recoveredApi: recoveryApi,
      recoveredRealtime: recoveryRealtime,
      redisRebuiltEmpty: true,
      natsRebuiltEmpty: true,
    };
    evidence.checks.isolatedServicesReady = true;

    const recoveredTokensA = await login(recoveryApi, ACCOUNT_A);
    const recoveredTokensB = await login(recoveryApi, ACCOUNT_B);
    const recoveredMeA = (await api(recoveryApi, "/v1/me", {
      token: recoveredTokensA.access_token,
    })).body;
    const recoveredMeB = (await api(recoveryApi, "/v1/me", {
      token: recoveredTokensB.access_token,
    })).body;
    const recoveredDocument = (await api(
      recoveryApi,
      `/v1/documents/${documentId}`,
      { token: recoveredTokensA.access_token },
    )).body;
    assert.equal(recoveredDocument.id, documentId);
    const recoveredComments = (await api(
      recoveryApi,
      `/v1/documents/${documentId}/comments?limit=100`,
      { token: recoveredTokensA.access_token },
    )).body;
    assert.deepEqual(commentFingerprint(recoveredComments), sourceCommentFingerprint);
    for (const commentId of [
      fixtureResult.canvasComment?.id,
      fixtureResult.regionComment?.id,
      fixtureResult.commentReply?.id,
    ].filter(Boolean)) {
      assert.ok(
        recoveredComments.comments.some((comment) => comment.id === commentId),
        `restored comment ${commentId} is missing`,
      );
    }
    const recoveredSessionB = (await api(
      recoveryApi,
      `/v1/documents/${documentId}/session`,
      { method: "POST", token: recoveredTokensB.access_token },
    )).body;
    assert.equal(recoveredSessionB.role, "viewer");
    evidence.checks.metadataAclAndCommentsRestored = true;

    const recoveredResolution = (await api(
      recoveryApi,
      `/v1/documents/${documentId}/assets/resolve`,
      {
        method: "POST",
        token: recoveredTokensA.access_token,
        body: { asset_urls: [canonicalUrl] },
      },
    )).body;
    const recoveredSignedUrl = recoveredResolution.assets?.[0]?.download_url || "";
    assert.match(recoveredSignedUrl, /X-Amz-Signature=/i);
    const recoveredAssetResponse = await fetch(recoveredSignedUrl);
    assert.equal(recoveredAssetResponse.status, 200);
    const recoveredAssetBytes = Buffer.from(await recoveredAssetResponse.arrayBuffer());
    const sharedAssetKey = new URL(canonicalUrl).pathname.replace(/^\/figma-docs\//, "");
    assert.equal(
      sha256(recoveredAssetBytes),
      sourceObjectHashes[sharedAssetKey],
      "restored shared image bytes differ from backup",
    );
    evidence.checks.authorizedAssetRecovered = true;

    const browserErrors = [];
    const httpFailures = [];
    browser = await chromium.launch({
      executablePath: CHROME_BIN,
      headless: true,
      args: ["--disable-background-timer-throttling"],
    });
    recoveredA = await openRecoveredViewer(
      browser,
      recoveryApi,
      recoveredTokensA,
      documentId,
      "recovery-A",
      browserErrors,
      httpFailures,
    );
    recoveredB = await openRecoveredViewer(
      browser,
      recoveryApi,
      recoveredTokensB,
      documentId,
      "recovery-B",
      browserErrors,
      httpFailures,
    );

    await waitFor(
      () => recoveredA.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some?.((viewer) => viewer.user_id === userId)
      ), recoveredMeB.id),
      "recovered peers did not observe each other",
    );
    await waitFor(
      () => recoveredB.page.evaluate((userId) => (
        window.FigmaViewerRealtime?.viewers?.some?.((viewer) => viewer.user_id === userId)
      ), recoveredMeA.id),
      "recovered viewer did not observe the editor",
    );
    evidence.checks.presenceRecovered = true;

    const sharedImageState = await waitFor(
      () => recoveredA.page.evaluate(async (nodeId) => {
        const node = window.__figmaViewerDebug?.nodeById?.get?.(nodeId);
        const paint = node?.fills?.find?.((entry) => entry?.type === "IMAGE") || null;
        const imageMap = window.__figmaViewerDebug?.documentImageMapSnapshot?.() || {};
        const runtimeUrl = imageMap[paint?.imageRef] || "";
        if (!paint || !/X-Amz-Signature=/i.test(runtimeUrl)) return null;
        const response = await fetch(runtimeUrl);
        return response.ok ? {
          canonicalUrl: paint.imageUrl,
          runtimeUrl,
          status: response.status,
        } : null;
      }, fixtureResult.sharedCanvasAsset.nodeId),
      "recovered browser did not cold-hydrate the canonical shared image",
      45_000,
    );
    assert.equal(sharedImageState.canonicalUrl, canonicalUrl);
    assert.equal(/[?#]/.test(sharedImageState.canonicalUrl), false);
    evidence.checks.browserColdAssetHydration = true;

    assert.equal(
      await recoveredA.page.locator("[data-page-id]").count(),
      3,
      "recovered editor did not restore all pages",
    );
    assert.equal(
      await recoveredB.page.locator("#add-page-button").isVisible(),
      false,
      "restored viewer ACL exposed authoring controls",
    );
    const blockedWrite = await recoveredB.page.evaluate(() => {
      const pageId = "recovery-forbidden-page";
      const result = window.FigmaViewerRealtime?.transact?.(() => {
        window.FigmaViewerRealtime?.pages?.set?.(pageId, { id: pageId, name: "Forbidden" });
      }, "backup-restore-viewer-denial");
      return {
        result,
        exists: window.FigmaViewerRealtime?.pages?.has?.(pageId) === true,
        access: window.FigmaViewerSessionAccess,
      };
    });
    assert.equal(blockedWrite.result, false);
    assert.equal(blockedWrite.exists, false);
    assert.equal(blockedWrite.access?.role, "viewer");
    evidence.checks.viewerWriteDenialRecovered = true;

    const recoveredPageName = `Post-restore edit ${Date.now()}`;
    await addPage(recoveredA.page, recoveredPageName);
    await waitFor(
      () => recoveredB.page.evaluate((expected) => {
        let found = false;
        window.FigmaViewerRealtime?.pages?.forEach?.((value) => {
          const record = typeof value?.toJSON === "function" ? value.toJSON() : value;
          if (record?.name === expected) found = true;
        });
        return found;
      }, recoveredPageName),
      "post-restore CRDT edit did not converge to the viewer",
    );
    const restoredHeadAfterWrite = await waitFor(() => {
      const head = databaseHead(restoreDatabase, documentId);
      return head > backupHead ? head : null;
    }, "post-restore edit was not durably ACKed", 30_000);
    evidence.restore.headBeforeWrite = restoredHeadBeforeBoot;
    evidence.restore.headAfterWrite = restoredHeadAfterWrite;
    evidence.checks.postRestoreWriteConvergence = true;

    await recoveredA.page.evaluate(() => window.FigmaViewerComments?.open?.());
    const resumedComment = (await api(
      recoveryApi,
      `/v1/documents/${documentId}/comments`,
      {
        method: "POST",
        token: recoveredTokensB.access_token,
        body: {
          body: `Post-restore event bridge ${Date.now()}`,
          parent_id: null,
          node_id: null,
        },
      },
    )).body;
    await recoveredA.page.locator(`[data-comment-id="${resumedComment.id}"]`).waitFor({
      state: "visible",
      timeout: 15_000,
    });
    evidence.restore.resumedCommentId = resumedComment.id;
    evidence.checks.postRestoreCommentEventBridge = true;

    const [realtimeMetrics, apiMetrics] = await Promise.all([
      fetch(`${recoveryRealtime}/metrics`).then((response) => response.text()),
      fetch(`${recoveryApi}/metrics`).then((response) => response.text()),
    ]);
    for (const required of [
      "realtime_active_connections",
      "realtime_doc_owner_leases",
      'realtime_frames_total{kind="sync_update"}',
      'realtime_frames_total{kind="subscribe_comments"}',
    ]) {
      assert.ok(realtimeMetrics.includes(required), `realtime metrics missing ${required}`);
    }
    for (const required of [
      'path="/v1/documents/{id}/session"',
      'path="/v1/documents/{id}/assets/resolve"',
      'path="/v1/documents/{id}/comments"',
    ]) {
      assert.ok(apiMetrics.includes(required), `API metrics missing ${required}`);
    }
    evidence.metrics = {
      realtimeSha256: sha256(Buffer.from(realtimeMetrics)),
      apiSha256: sha256(Buffer.from(apiMetrics)),
      requiredSeries: 7,
    };
    evidence.checks.recoveryMetricsScrapeable = true;

    await recoveredA.page.screenshot({
      path: path.join(ARTIFACT_DIR, "recovered-two-account-document.png"),
      fullPage: true,
    });
    evidence.browser = {
      errors: browserErrors,
      httpFailures,
      sharedImageState: {
        canonicalUrl: sharedImageState.canonicalUrl,
        signedRuntime: /X-Amz-Signature=/i.test(sharedImageState.runtimeUrl),
        status: sharedImageState.status,
      },
    };
    assert.deepEqual(browserErrors, []);
    assert.deepEqual(httpFailures, []);
    evidence.checks.zeroBrowserAndHttpErrors = true;
    evidence.checks.zeroRpoAtBackupHead = restoredHeadBeforeBoot === backupHead;
  } catch (error) {
    failure = error;
    evidence.error = error.stack || error.message || String(error);
  } finally {
    if (recoveredA?.context) {
      await recoveredA.context.close().catch((error) => cleanupErrors.push(error.message));
    }
    if (recoveredB?.context) {
      await recoveredB.context.close().catch((error) => cleanupErrors.push(error.message));
    }
    if (browser) {
      await browser.close().catch((error) => cleanupErrors.push(error.message));
    }
    await stopService(realtimeChild).catch((error) => cleanupErrors.push(error.message));
    await stopService(apiChild).catch((error) => cleanupErrors.push(error.message));
    for (const container of [redisContainer, natsContainer]) {
      const result = docker(["rm", "-f", container], { allowFailure: true, encoding: "utf8" });
      if (result.status !== 0 && !/No such container/i.test(String(result.stderr || ""))) {
        cleanupErrors.push(`remove ${container}: ${String(result.stderr || "").trim()}`);
      }
    }
    if (restoreDatabaseCreated) {
      const result = docker([
        "exec", POSTGRES_CONTAINER,
        "dropdb", "-U", "figma", "--force", restoreDatabase,
      ], { allowFailure: true, encoding: "utf8" });
      if (result.status !== 0) {
        cleanupErrors.push(`drop ${restoreDatabase}: ${String(result.stderr || "").trim()}`);
      }
    }

    if (objectsDeleted && !objectsRestored && objectBackupComplete) {
      try {
        const network = detectMinioNetwork();
        mc(
          network,
          "mc mirror --quiet --overwrite /backup/figma-docs local/figma-docs",
          [`${backupRoot}:/backup:ro`],
        );
        objectsRestored = true;
      } catch (error) {
        cleanupErrors.push(`emergency object restore: ${error.message}`);
      }
    }

    if (documentId && sourceToken) {
      await api(PRIMARY_API, `/v1/documents/${documentId}`, {
        method: "DELETE",
        token: sourceToken,
        allowFailure: true,
      }).catch((error) => cleanupErrors.push(`delete fixture document: ${error.message}`));
      await api(PRIMARY_API, `/v1/documents/${documentId}?purge=true`, {
        method: "DELETE",
        token: sourceToken,
        allowFailure: true,
      }).catch((error) => cleanupErrors.push(`purge fixture document: ${error.message}`));
    }
    if (workspaceId && sourceToken) {
      await api(PRIMARY_API, `/v1/workspaces/${workspaceId}`, {
        method: "DELETE",
        token: sourceToken,
        allowFailure: true,
      }).catch((error) => cleanupErrors.push(`delete fixture workspace: ${error.message}`));
    }
    if (objectKeys.length) {
      try {
        const network = detectMinioNetwork();
        mc(network, `mc rm --force ${objectKeys.map(shellQuote).join(" ")}`);
      } catch (error) {
        cleanupErrors.push(`remove fixture objects: ${error.message}`);
      }
    }

    evidence.cleanup = {
      fixtureRemoved: Boolean(documentId && workspaceId),
      restoreDatabaseDropped: restoreDatabaseCreated,
      ephemeralBrokersRemoved: true,
      objectPayloadRestoredBeforeCleanup: objectsRestored,
      errors: cleanupErrors,
    };
    evidence.completedAt = new Date().toISOString();
    evidence.elapsedMs = Date.now() - startedAt;
    if (KEEP_BACKUP) {
      evidence.backupRetainedAt = tempRoot;
    } else {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
    if (!failure && cleanupErrors.length) {
      failure = new Error(`backup/restore cleanup failed: ${cleanupErrors.join("; ")}`);
      evidence.error = failure.stack;
    }
    fs.writeFileSync(
      path.join(ARTIFACT_DIR, "result.json"),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
  }

  if (failure) throw failure;
  console.log(JSON.stringify(evidence, null, 2));
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error.stack || error);
    process.exit(1);
  },
);
