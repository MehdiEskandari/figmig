#!/usr/bin/env node

"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const ONLINE_HOST = "parity-online.test";
const DEFAULT_CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function step(message) {
  console.log(`[parity-ops-e2e] ${message}`);
}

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
    await wait(100);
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
  if (child.exitCode === null) {
    child.kill("SIGKILL");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      wait(1500),
    ]);
  }
}

function writeFile(root, relativePath, content) {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function createParityFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "figma-parity-ops-e2e-"));
  writeFile(root, "src/owner.js", "export const parityOwner = true;\n");
  writeFile(root, "evidence/live.txt", "Live Figma reference fixture.\n");
  writeFile(root, "evidence/local-after.txt", "Local after fixture.\n");
  writeFile(root, "apps/admin_app/product-maturity.json", `${JSON.stringify({
    lastVerified: "2026-01-01",
    statusScale: {
      operational: { label: "Operational", score: 100 },
      substantial: { label: "Substantial", score: 80 },
      partial: { label: "Partial", score: 55 },
      shell: { label: "Shell", score: 25 },
      unavailable: { label: "Unavailable", score: 0 },
      unverified: { label: "Unverified", score: 0 },
    },
    validation: {
      label: "Fixture validation",
      checks: [],
    },
    capabilities: [{
      id: "canvas",
      name: "Canvas parity",
      status: "partial",
      confidence: "medium",
      summary: "Fixture capability before publication.",
      nextMilestone: "Fixture milestone before publication.",
      evidence: [],
      blockers: [],
    }],
  }, null, 2)}\n`);
  writeFile(root, "docs/reference/product-maturity.md", `---
id: fixture-product-maturity
last_verified: 2026-01-01
---

# Product Maturity

| Product pillar | Status | Current evidence | Main distance from Figma |
| --- | --- | --- | --- |
| Canvas parity | \`Partial\` | Before publication. | Before publication. |
`);
  writeFile(
    root,
    "scripts/run-with-node-sqlite.sh",
    fs.readFileSync(path.join(ROOT, "scripts/run-with-node-sqlite.sh"), "utf8"),
  );
  fs.chmodSync(path.join(root, "scripts/run-with-node-sqlite.sh"), 0o755);
  writeFile(root, ".codex/config.toml", `[mcp_servers.parity_ops]
command = "./scripts/run-with-node-sqlite.sh"
args = ["${path.join(ROOT, "scripts/parity-ops-mcp.mjs").replaceAll("\\", "\\\\")}"]
cwd = "${root.replaceAll("\\", "\\\\")}"
required = false
default_tools_approval_mode = "auto"
tool_timeout_sec = 30

[mcp_servers.parity_ops.tools.parity_publish_assessment]
approval_mode = "prompt"
`);
  return {
    root,
    stateDir: path.join(root, ".state"),
    reportPath: path.join(root, "docs/operations/parity-ops-progress.md"),
  };
}

function startMcpClient(fixture) {
  const child = spawn(process.execPath, [path.join(ROOT, "scripts/parity-ops-mcp.mjs")], {
    cwd: fixture.root,
    env: {
      ...process.env,
      FIGMA_PARITY_OPS_REPO_ROOT: fixture.root,
      FIGMA_PARITY_OPS_STATE_DIR: fixture.stateDir,
      FIGMA_PARITY_OPS_REPORT_PATH: fixture.reportPath,
      FIGMA_PARITY_OPS_SEED: "0",
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const reader = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  const messages = [];
  const waiters = [];
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  reader.on("line", (line) => {
    messages.push(JSON.parse(line));
    waiters.splice(0).forEach((resolve) => resolve());
  });
  let nextId = 1;

  async function call(method, params = {}) {
    const id = nextId++;
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    const startedAt = Date.now();
    while (Date.now() - startedAt < 5000) {
      const message = messages.find((entry) => entry.id === id);
      if (message) {
        if (message.error) throw new Error(message.error.message);
        return message.result;
      }
      if (child.exitCode !== null) {
        throw new Error(`MCP exited early (${child.exitCode}).\n${stderr}`);
      }
      await new Promise((resolve) => waiters.push(resolve));
    }
    throw new Error(`MCP response timed out for ${method}.\n${stderr}`);
  }

  async function initialize() {
    const result = await call("initialize", {
      protocolVersion: "2024-11-05",
      clientInfo: { name: "parity-browser-e2e", version: "1.0.0" },
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    return result;
  }

  async function tool(name, args = {}) {
    const result = await call("tools/call", {
      name,
      arguments: args,
    });
    return JSON.parse(result.content[0].text);
  }

  async function stop() {
    if (child.exitCode !== null) return;
    child.stdin.end();
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      wait(1500),
    ]);
    if (child.exitCode === null) child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      wait(1500),
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }

  return { child, call, initialize, tool, stop };
}

async function startParityOps(port, fixture) {
  const moduleUrl = pathToFileURL(path.join(ROOT, "scripts/parity-ops/server.mjs")).href;
  const { createParityOpsServer } = await import(moduleUrl);
  const instance = createParityOpsServer({
    repoRoot: fixture.root,
    stateDir: fixture.stateDir,
    reportPath: fixture.reportPath,
    seed: false,
  });
  await new Promise((resolve, reject) => {
    instance.server.once("error", reject);
    instance.server.listen(port, HOST, resolve);
  });
  return instance;
}

async function stopServer(server) {
  if (!server.listening) return;
  await new Promise((resolve) => server.close(resolve));
}

async function apiJson(baseUrl, route, init = {}) {
  const response = await fetch(`${baseUrl}${route}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

async function installAdminMocks(context, parityBase) {
  await context.addInitScript(({ parityUrl }) => {
    window.localStorage.setItem("figma.admin_session", JSON.stringify({
      access_token: "parity-e2e-session",
      expires_at: Date.now() + 60 * 60 * 1000,
    }));
    window.FIGMA_API_BASE = `${window.location.origin}/mock-api`;
    window.FIGMA_PARITY_OPS_BASE = parityUrl;
    window.__PARITY_CODEX_LINKS__ = [];
    window.__PARITY_CURRENT_CHAT_PROMPTS__ = [];
    window.PARITY_OPS_OPEN_CODEX = (url) => {
      window.__PARITY_CODEX_LINKS__.push(url);
    };
    window.PARITY_OPS_SEND_TO_CURRENT_CHAT = (prompt, metadata) => {
      window.__PARITY_CURRENT_CHAT_PROMPTS__.push({ prompt, metadata });
      return true;
    };
  }, { parityUrl: parityBase });

  await context.route("**/mock-api/**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const adminPath = requestUrl.pathname.replace(/^\/mock-api/, "");
    let payload = { ok: true };
    if (adminPath === "/v1/app-admin/session") {
      payload = {
        ok: true,
        total_users: 1,
        active_users: 1,
        disabled_users: 0,
        online_24h_users: 1,
      };
    } else if (adminPath === "/readyz") {
      payload = { status: "ready" };
    } else if (adminPath === "/healthz/deep") {
      payload = { status: "ok", uptime_seconds: 42, dependencies: [] };
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });

  // The Admin shell starts the parity-corpus dashboard alongside Parity Ops.
  // Keep that independent converter-backed surface deterministic in this
  // isolated workflow test instead of allowing its unavailable backend to add
  // unrelated 503 console errors on initial load and reload.
  await context.route("**/api/admin/parity-corpus", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ files: [] }),
    });
  });
}

async function submitDialog(page) {
  await page.locator("#parityDialogSubmit").click();
  await page.locator("#parityOpsDialog").waitFor({ state: "hidden" });
}

async function openParityDialog(page, action) {
  await page.locator(`[data-parity-action="${action}"]`).first().click();
  await page.locator("#parityOpsDialog").waitFor({ state: "visible" });
}

async function assertNoHorizontalOverflow(page) {
  const result = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
    parityWidth: document.querySelector("#parityView")?.scrollWidth || 0,
  }));
  assert.ok(
    result.documentWidth <= result.viewport + 1,
    `document overflowed: ${JSON.stringify(result)}`,
  );
  assert.ok(
    result.parityWidth <= result.viewport + 1,
    `Parity Ops overflowed: ${JSON.stringify(result)}`,
  );
}

async function run() {
  const converterPort = await getFreePort();
  const parityPort = await getFreePort();
  const fixture = createParityFixture();
  const parityBase = `http://${HOST}:${parityPort}`;
  let converter;
  let parity;
  let mcp;
  let browser;
  try {
    step("starting isolated sidecar and browser host");
    parity = await startParityOps(parityPort, fixture);
    converter = await startConverter(converterPort);
    const health = await apiJson(parityBase, "/healthz");
    assert.deepEqual(
      { mode: health.mode, local_only: health.local_only },
      { mode: "local-staging", local_only: true },
    );

    const launchOptions = {
      headless: true,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
        "--enable-unsafe-swiftshader",
        "--use-gl=angle",
        `--host-resolver-rules=MAP ${ONLINE_HOST} ${HOST}`,
      ],
    };
    const chromeBin = process.env.CHROME_BIN
      || (fs.existsSync(DEFAULT_CHROME_BIN) ? DEFAULT_CHROME_BIN : "");
    if (chromeBin) launchOptions.executablePath = chromeBin;
    browser = await chromium.launch(launchOptions);

    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await installAdminMocks(context, parityBase);
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        const location = message.location();
        const source = location.url
          ? ` (${location.url}:${Number(location.lineNumber) + 1}:${Number(location.columnNumber) + 1})`
          : "";
        consoleErrors.push(`${message.text()}${source}`);
      }
    });
    page.on("pageerror", (error) => {
      pageErrors.push(error.stack || error.message);
    });

    step("opening authenticated local admin workspace");
    await page.goto(`http://${HOST}:${converterPort}/admin/#parity`, {
      waitUntil: "domcontentloaded",
    });
    await page.locator("#app[data-state='ready']").waitFor();
    await page.locator("#parityOpsNavItem").waitFor({ state: "visible" });
    await page.locator("#parityView").waitFor({ state: "visible" });
    await page.getByText("No parity goals yet", { exact: true }).waitFor();
    const initialDashboard = await apiJson(parityBase, "/api/dashboard");
    assert.equal(initialDashboard.preflight.ready, true);
    assert.equal(initialDashboard.preflight.protocol.toolCount, 19);

    step("composing an executable mission");
    await openParityDialog(page, "compose-mission");
    await page.locator('input[name="goal_title"]').fill("Canvas parity E2E");
    await page.locator('select[name="capability_id"]').selectOption("canvas");
    await page.locator('textarea[name="goal_description"]').fill("Local-only workflow verification.");
    await page.locator('input[name="target_url"]').fill("https://www.figma.com/design/parity-fixture");
    await page.locator('input[name="local_url"]').fill(`http://${HOST}:${converterPort}/design/`);
    await page.locator('input[name="task_title"]').fill("Prove strict local workflow");
    await page.locator('textarea[name="task_description"]').fill("Exercise todos, proof, validation, assessment, completion, and publication.");
    await page.locator('textarea[name="acceptance"]').fill("The fixture reaches zero scoped parity and evidence gaps with concrete artifacts.");
    await page.locator('textarea[name="owner_paths"]').fill("src/owner.js");
    await page.locator('textarea[name="validation_commands"]').fill("node --check src/owner.js");
    await page.locator('textarea[name="todos"]').fill("Trace active owner\nVerify live and local states");
    await submitDialog(page);
    await page.getByRole("heading", { name: "Canvas parity E2E", exact: true }).waitFor();
    await page.getByRole("heading", { name: "Prove strict local workflow", exact: true }).waitFor();
    await page.getByText("19 tools verified", { exact: true }).first().waitFor();

    let dashboard = await apiJson(parityBase, "/api/dashboard");
    const goal = dashboard.goals.find((entry) => entry.title === "Canvas parity E2E");
    const task = goal.tasks.find((entry) => entry.title === "Prove strict local workflow");
    assert.equal(task.progress, 0);

    step("sending the selected mission into the current Codex conversation");
    await page.locator('[data-parity-action="send-current-chat"]').first().click();
    await page.getByText("Inserted into this Codex chat", { exact: true }).waitFor();
    const currentChatPayload = await page.evaluate(() => window.__PARITY_CURRENT_CHAT_PROMPTS__[0]);
    assert.match(currentChatPayload.prompt, /First call parity_dashboard/);
    assert.match(currentChatPayload.prompt, /parity_start_agent/);
    assert.match(currentChatPayload.prompt, /Goal: Canvas parity E2E/);
    assert.match(currentChatPayload.prompt, /Task: Prove strict local workflow/);
    assert.equal(currentChatPayload.metadata.goalId, goal.id);
    assert.equal(currentChatPayload.metadata.taskId, task.id);
    assert.match(
      await page.locator(".parity-connection-list article").filter({ hasText: "Current composer" }).innerText(),
      /direct/,
    );
    assert.equal((await apiJson(parityBase, "/api/dashboard")).handoffs.length, 0);

    step("launching exact Codex handoff and proving reload-safe replacement");
    await page.locator('[data-parity-action="launch-selected"]').first().click();
    await waitFor(
      async () => (await page.evaluate(() => window.__PARITY_CODEX_LINKS__.length)) === 1,
      "Codex deep link was not opened",
    );
    const firstCodexLink = await page.evaluate(() => window.__PARITY_CODEX_LINKS__[0]);
    assert.match(firstCodexLink, /^codex:\/\/threads\/new\?/);
    const firstCodexUrl = new URL(firstCodexLink);
    const firstPrompt = firstCodexUrl.searchParams.get("prompt");
    const firstHandoffId = firstPrompt.match(/Handoff ID: ([^\n]+)/)?.[1];
    assert.ok(firstHandoffId);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator("#app[data-state='ready']").waitFor();
    await page.locator("#parityView").waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Replace Codex link", exact: true }).first().waitFor();
    await page.getByRole("button", { name: "Replace Codex link", exact: true }).first().click();
    await waitFor(
      async () => (await page.evaluate(() => window.__PARITY_CODEX_LINKS__.length)) === 1,
      "replacement Codex deep link was not opened",
    );
    const codexLink = await page.evaluate(() => window.__PARITY_CODEX_LINKS__[0]);
    const codexUrl = new URL(codexLink);
    assert.equal(codexUrl.searchParams.get("path"), fixture.root);
    const codexPrompt = codexUrl.searchParams.get("prompt");
    assert.match(codexPrompt, /@Chrome Start Parity Ops autopilot/);
    assert.match(codexPrompt, /parity_claim_handoff/);
    assert.match(codexPrompt, /Goal: Canvas parity E2E/);
    assert.match(codexPrompt, /Task: Prove strict local workflow/);
    const handoffId = codexPrompt.match(/Handoff ID: ([^\n]+)/)?.[1];
    const claimToken = codexPrompt.match(/Claim token: ([^\n]+)/)?.[1];
    assert.ok(handoffId);
    assert.ok(claimToken);
    dashboard = await apiJson(parityBase, "/api/dashboard");
    assert.equal(
      dashboard.handoffs.find((entry) => entry.id === firstHandoffId).effective_status,
      "cancelled",
    );
    const queuedHandoff = dashboard.handoffs.find((entry) => entry.id === handoffId);
    assert.equal(queuedHandoff.effective_status, "queued");

    step("claiming through the real project MCP transport");
    mcp = startMcpClient(fixture);
    const initialized = await mcp.initialize();
    assert.equal(initialized.serverInfo.name, "figma-viewer-parity-ops");
    const listed = await mcp.call("tools/list");
    assert.equal(listed.tools.length, 19);
    assert.ok(listed.tools.some((tool) => tool.name === "parity_claim_handoff"));
    const claim = await mcp.tool("parity_claim_handoff", {
      handoff_id: handoffId,
      claim_token: claimToken,
      name: "Codex E2E autopilot",
      thread_id: "thread_e2e_autopilot",
    });
    const agent = claim.agent;
    assert.equal(claim.task.id, task.id);
    assert.ok(agent.client_id);
    await page.getByText("Codex E2E autopilot", { exact: true }).waitFor();
    await page.getByText("Codex is working", { exact: true }).first().waitFor();
    await page.getByText("connected", { exact: true }).last().waitFor();
    assert.equal(
      await page.locator(".parity-connection-list article").filter({ hasText: "Realtime events" }).locator("span").textContent(),
      "live",
    );

    step("proving subagent hierarchy and the two-way operator loop");
    const subagent = await mcp.tool("parity_start_agent", {
      name: "Codex E2E visual subagent",
      goal_id: goal.id,
      task_id: task.id,
      parent_agent_id: agent.id,
      current_step: "Comparing the selected live and local states.",
    });
    await page.getByText("Codex E2E visual subagent", { exact: true }).waitFor();
    await page.getByText("Subagent of Codex E2E autopilot · runtime-owned", { exact: true }).waitFor();

    const decision = await mcp.tool("parity_request_decision", {
      agent_id: subagent.id,
      question: "Which selected-state variant is authoritative for this fixture?",
      context: "The compact and expanded shells are both available.",
      options: ["Compact selected state", "Expanded inspector state"],
      recommended_option: "Compact selected state",
      blocking: true,
    });
    await page.getByText(decision.question, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Compact selected state · recommended", exact: true }).click();
    await waitFor(async () => {
      const current = await apiJson(parityBase, "/api/dashboard");
      return current.decisions.find((entry) => entry.id === decision.id)?.status === "resolved";
    }, "dashboard decision was not resolved");

    const subagentCard = page.locator(".parity-agent").filter({ hasText: "Codex E2E visual subagent" });
    await subagentCard.getByRole("button", { name: "Resume", exact: true }).click();
    await waitFor(async () => {
      const current = await apiJson(parityBase, "/api/dashboard");
      return current.directives.some((entry) =>
        entry.agent_id === subagent.id && entry.kind === "resume" && entry.status === "pending");
    }, "resume directive was not queued");
    const inbox = await mcp.tool("parity_agent_inbox", { agent_id: subagent.id });
    const resumeDirective = inbox.pending_directives.find((entry) => entry.kind === "resume");
    assert.ok(resumeDirective);
    await mcp.tool("parity_ack_directive", {
      agent_id: subagent.id,
      directive_id: resumeDirective.id,
      status: "completed",
      note: "Continuing with the compact selected state.",
    });
    await waitFor(async () => {
      const current = await apiJson(parityBase, "/api/dashboard");
      return current.agents.find((entry) => entry.id === subagent.id)?.status === "active";
    }, "subagent did not resume");

    await subagentCard.getByRole("button", { name: "Instruct", exact: true }).click();
    await page.locator("#parityOpsDialog").waitFor({ state: "visible" });
    await page.locator('textarea[name="message"]').fill(
      "Capture the final selected-state screenshot before reporting completion.",
    );
    await submitDialog(page);
    await waitFor(async () => {
      const current = await apiJson(parityBase, "/api/dashboard");
      return current.directives.some((entry) =>
        entry.agent_id === subagent.id && entry.kind === "instruction" && entry.status === "pending");
    }, "instruction directive was not queued");
    const instructionInbox = await mcp.tool("parity_agent_inbox", { agent_id: subagent.id });
    const instruction = instructionInbox.pending_directives.find((entry) => entry.kind === "instruction");
    assert.ok(instruction);
    assert.match(instruction.message, /final selected-state screenshot/);
    await mcp.tool("parity_ack_directive", {
      agent_id: subagent.id,
      directive_id: instruction.id,
      status: "completed",
      note: "Screenshot capture added to the final proof step.",
    });

    if (process.env.PARITY_OPS_E2E_SCREENSHOT) {
      await page.screenshot({
        path: path.resolve(process.env.PARITY_OPS_E2E_SCREENSHOT),
        fullPage: true,
      });
    }

    step("completing todos under the claimed autopilot agent");

    while (await page.locator('.parity-todo input[type="checkbox"]:not(:checked)').count()) {
      const remaining = await page.locator('.parity-todo input[type="checkbox"]:not(:checked)').count();
      await page.locator('.parity-todo input[type="checkbox"]:not(:checked)').first().check();
      await waitFor(
        async () => await page.locator('.parity-todo input[type="checkbox"]:not(:checked)').count() < remaining,
        "todo did not update",
      );
    }
    await waitFor(
      async () => (await page.locator(".parity-task-score strong").textContent()).trim() === "50%",
      "todo progress did not reach 50%",
    );

    step("recording evidence, validation, and assessment");
    await openParityDialog(page, "add-evidence");
    await page.locator('select[name="kind"]').selectOption("live_reference");
    await page.locator('input[name="path"]').fill("evidence/live.txt");
    await page.locator('textarea[name="notes"]').fill("Same-state Figma reference fixture.");
    await submitDialog(page);

    await openParityDialog(page, "add-evidence");
    await page.locator('select[name="kind"]').selectOption("local_after");
    await page.locator('input[name="path"]').fill("evidence/local-after.txt");
    await page.locator('textarea[name="notes"]').fill("Local state after the scoped implementation.");
    await submitDialog(page);

    await openParityDialog(page, "record-validation");
    assert.equal(
      await page.locator('input[name="command"]').inputValue(),
      "node --check src/owner.js",
    );
    await page.locator('textarea[name="output_excerpt"]').fill("Syntax check passed.");
    await submitDialog(page);

    await openParityDialog(page, "assess-task");
    await page.locator('input[name="parity_gap"]').fill("0");
    await page.locator('input[name="evidence_gap"]').fill("0");
    await page.locator('textarea[name="result_summary"]').fill(
      "The scoped live and local states match, with all required artifacts and validation recorded.",
    );
    await submitDialog(page);
    await page.getByRole("heading", { name: "Ready to complete", exact: true }).waitFor();

    step("completing task and checking active-agent publication block");
    await page.locator('[data-parity-action="complete-task"]').click();
    await page.locator(".parity-badge.is-done").waitFor();
    dashboard = await apiJson(parityBase, "/api/dashboard");
    const blockedPublishedGoal = dashboard.goals.find((entry) => entry.id === goal.id);
    assert.equal(blockedPublishedGoal.gate.canPublish, false);
    assert.ok(blockedPublishedGoal.gate.failures.includes("2 agent session(s) are still active"));
    assert.equal(await page.locator('[data-parity-action="publish"]').isDisabled(), true);
    await page.getByText("2 agent session(s) are still active", { exact: false }).waitFor();

    step("finishing agent and publishing assessment");
    await subagentCard.getByRole("button", { name: "Stop", exact: true }).click();
    await waitFor(async () => {
      const current = await apiJson(parityBase, "/api/dashboard");
      return current.directives.some((entry) =>
        entry.agent_id === subagent.id && entry.kind === "stop" && entry.status === "pending");
    }, "stop directive was not queued");
    const stopInbox = await mcp.tool("parity_agent_inbox", { agent_id: subagent.id });
    const stopDirective = stopInbox.pending_directives.find((entry) => entry.kind === "stop");
    assert.ok(stopDirective);
    await mcp.tool("parity_ack_directive", {
      agent_id: subagent.id,
      directive_id: stopDirective.id,
      status: "completed",
      note: "Visual audit and evidence capture are complete.",
    });
    await mcp.tool("parity_agent_heartbeat", {
      agent_id: agent.id,
      status: "completed",
      current_step: "Workflow proof complete",
      last_message: "No remaining scoped drift.",
    });
    await waitFor(
      async () => !(await page.locator('[data-parity-action="publish"]').isDisabled()),
      "publication did not become available automatically after the agent completed",
    );

    await openParityDialog(page, "publish");
    await page.locator('select[name="status"]').selectOption("substantial");
    await page.locator('textarea[name="summary"]').fill(
      "Canvas parity is substantial for the audited E2E fixture scope.",
    );
    await page.locator('textarea[name="next_milestone"]').fill(
      "Expand the same workflow to multi-selection transforms.",
    );
    await page.locator('input[name="actor"]').fill("browser E2E");
    await submitDialog(page);

    dashboard = await apiJson(parityBase, "/api/dashboard");
    const publishedGoal = dashboard.goals.find((entry) => entry.id === goal.id);
    assert.equal(publishedGoal.status, "completed");
    assert.equal(publishedGoal.progress, 100);
    assert.equal(publishedGoal.parity_gap, 0);
    assert.equal(publishedGoal.evidence_gap, 0);
    assert.equal(publishedGoal.tasks[0].status, "done");
    assert.equal(publishedGoal.tasks[0].gate.canComplete, true);

    const catalog = JSON.parse(
      fs.readFileSync(path.join(fixture.root, "apps/admin_app/product-maturity.json"), "utf8"),
    );
    assert.equal(catalog.capabilities[0].status, "substantial");
    assert.equal(fs.existsSync(fixture.reportPath), true);
    assert.match(fs.readFileSync(fixture.reportPath, "utf8"), /Overall progress \| 100%/);
    const publications = fs.readdirSync(
      path.join(fixture.root, "docs/operations/parity-ops-publications"),
    );
    assert.equal(publications.length, 1);

    step("checking mobile containment");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    await assertNoHorizontalOverflow(page);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    await context.close();

    step("checking non-loopback admin hides local workspace");
    const onlineContext = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    await installAdminMocks(onlineContext, parityBase);
    const onlinePage = await onlineContext.newPage();
    await onlinePage.goto(`http://${ONLINE_HOST}:${converterPort}/admin/#parity`, {
      waitUntil: "domcontentloaded",
    });
    await onlinePage.locator("#app[data-state='ready']").waitFor();
    await onlinePage.locator("#overviewView").waitFor({ state: "visible" });
    assert.equal(await onlinePage.locator("#parityOpsNavItem").isHidden(), true);
    assert.equal(new URL(onlinePage.url()).hash, "#overview");
    await onlineContext.close();

    console.log("Parity Ops verified mission composition, connection, reload-safe handoff, real MCP claim, subagents, operator decisions, agent directives, strict gates, responsive layout, publication, and online hiding passed.");
  } finally {
    step("cleaning up isolated processes");
    if (mcp) await mcp.stop();
    if (browser) {
      await Promise.race([
        browser.close(),
        wait(3000),
      ]);
    }
    if (parity) {
      await Promise.race([
        stopServer(parity.server),
        wait(3000),
      ]);
    }
    await stopProcess(converter);
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
}

run().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
