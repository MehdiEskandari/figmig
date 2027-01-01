#!/usr/bin/env node
// Phase 1 runtime verification — Layers drag-to-reorder + image-row semantics.
//
// Boots the converter, loads an existing converted job into the viewer, and
// asserts:
//   1. App bootstraps with no genuine console/page errors (additive changes safe).
//   2. Layers panel renders rows marked draggable="true" (drag source wired).
//   3. An image-filled Figma shape uses the exact semantic Image icon contract;
//      standard Layers rows do not add raster-thumbnail carriers.
//   4. A sibling reorder via HTML5 drag-and-drop flips sibling order, and
//      Undo (Cmd/Ctrl+Z) restores it.
//
// Per project memory: verify via DOM/markup, not screenshots.
//
// Notes baked in from a diagnostic pass:
//  - viewer-loader redirects to /login unless `figma.auth` is seeded in localStorage;
//  - persistLocalScene writes mutated scenes to localStorage, so each run clears the
//    `figma-viewer:local-scene:*` keys to start from the fresh manifest;
//  - undo restores data but not node expansion, so we compare the relative DOM
//    order of the two moved siblings, not the full row array.

"use strict";

const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const CHROME_BIN = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const HEADED = process.env.HEADED === "1";
const JOB_ID = process.env.PHASE1_JOB_ID || "333ff5678878";
const IMAGE_PAGE_ID = process.env.PHASE1_IMAGE_PAGE_ID || "0-1";
const IMAGE_NODE_ID = process.env.PHASE1_IMAGE_NODE_ID || "4957-45569";

const serverHandle = { child: null };
let browser = null;
let exitCode = 0;
const log = (...a) => console.log("[verify]", ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cssEscape = (s) => String(s).replace(/["\\]/g, "\\$&");

// Benign console noise unrelated to the Phase 1 change. We filter on BOTH the
// message text and the resource URL, because the pre-auth redirect aborts some
// requests and external font hosts are unreachable in the sandbox.
const BENIGN_TEXT = /ERR_ABORTED|net::ERR_|static\.figma\.com|fonts\.(googleapis|gstatic)\.com/i;
const BENIGN_URL = /static\.figma\.com|fonts\.(googleapis|gstatic)\.com|\/design\/[A-Za-z0-9_.-]+\.js|\/jobs\/[^/]+\/manifest\.json|\/login\/?|\.woff2?$|\.ttf$|\/favicon\.ico$/i;

function getFreePort(host) {
  return new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.once("error", reject);
    s.listen(0, host, () => { const { port } = s.address(); s.close((e) => (e ? reject(e) : resolve(port))); });
  });
}
async function waitFor(fn, msg, timeoutMs = 30000) {
  const start = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - start > timeoutMs) throw new Error(msg); await wait(150); }
}
async function startServer(port) {
  const child = spawn("python3", ["apps/converter_app/server.py", "--host", HOST, "--port", String(port)], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  serverHandle.child = child;
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error("server exited early");
    try { return (await (await fetch(`http://${HOST}:${port}/health`)).json()).ok; } catch { return false; }
  }, `converter not healthy on ${port}`, 30000);
}
async function cleanup() {
  try { if (browser) await browser.close(); } catch {}
  try { const c = serverHandle.child; if (c && c.exitCode === null) { c.kill("SIGTERM"); await Promise.race([new Promise((r) => c.once("exit", r)), wait(1500)]); if (c.exitCode === null) c.kill("SIGKILL"); } } catch {}
}

const results = [];
const gate = (name, ok, detail) => { results.push({ name, ok, detail: detail || "" }); log(`${ok ? "PASS" : "FAIL"} — ${name}${detail ? ": " + detail : ""}`); };

(async () => {
  const port = await getFreePort(HOST);
  log(`converter on ${HOST}:${port}`);
  await startServer(port);
  log(`Chrome (${HEADED ? "headed" : "headless"})`);
  browser = await chromium.launch({ executablePath: CHROME_BIN, headless: !HEADED, args: ["--no-first-run", "--no-default-browser-check", "--enable-unsafe-swiftshader", "--use-gl=angle"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  const pageErrors = [];
  // ConsoleMessage.url() is a method on some Playwright builds and a property on
  // others; read it defensively so a console event never crashes the harness.
  const msgUrl = (m) => { try { return (typeof m.url === "function" ? m.url() : m.url) || (m.location ? m.location().url : "") || ""; } catch { return ""; } };
  page.on("console", (m) => { if (m.type() === "error") { try { consoleErrors.push({ text: m.text(), url: msgUrl(m) }); } catch {} } });
  page.on("pageerror", (e) => pageErrors.push(String(e && e.stack ? e.stack : e)));

  const viewerUrl = `http://${HOST}:${port}/design/?manifest=/jobs/${JOB_ID}/manifest.json#page=${IMAGE_PAGE_ID}&selection=${IMAGE_NODE_ID}`;

  // Seed auth (same-origin) + clear any persisted mutated scene from prior runs.
  await page.goto(viewerUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.evaluate(() => {
    const auth = { access_token: "t", refresh_token: "r", expires_at: Date.now() + 36e5 };
    localStorage.setItem("figma.auth", JSON.stringify(auth));
    localStorage.setItem("figma.accounts", JSON.stringify([{ ...auth, active: true, email: "p@t", name: "P" }]));
    Object.keys(localStorage).filter((k) => k.startsWith("figma-viewer:local-scene:")).forEach((k) => localStorage.removeItem(k));
    return true;
  });
  log("navigating (authed, fresh scene)");
  await page.goto(viewerUrl, { waitUntil: "domcontentloaded", timeout: 30000 });

  // Per project memory: a backgrounded/throttled tab stalls the rAF-driven WebGL
  // page raster, so thumbnails (which crop that raster) never populate. Force the
  // page lifecycle to "active" over CDP.
  try {
    const client = await page.context().newCDPSession(page);
    await client.send("Page.setWebLifecycleState", { state: "active" });
    log("page lifecycle set to active");
  } catch (e) { log("could not set lifecycle active:", e.message); }

  log("waiting for layers panel rows...");
  await page.waitForSelector(".layer-row[data-node-id]", { timeout: 45000 });
  await wait(2000);

  const counts = await page.evaluate(() => ({
    totalRows: document.querySelectorAll(".layer-row[data-node-id]").length,
    draggableRows: document.querySelectorAll('.layer-row[data-node-id][draggable="true"]').length,
  }));
  const imageRow = await page.evaluate((nodeId) => {
    const row = document.querySelector(`.layer-row[data-node-id="${CSS.escape(nodeId.replace('-', ':'))}"]`)
      || document.querySelector(`.layer-row[data-node-id="${CSS.escape(nodeId)}"]`);
    return {
      exists: !!row,
      imageIcon: !!row?.querySelector('.layer-icon--image'),
      thumbnailCount: row?.querySelectorAll('.layer-thumbnail-slot, img, canvas').length || 0,
    };
  }, IMAGE_NODE_ID);
  log("counts:", JSON.stringify(counts));
  log("image row:", JSON.stringify(imageRow));

  // ── Reorder + undo.
  const fullOrder = () => page.evaluate(() =>
    Array.from(document.querySelectorAll('.layer-row[data-node-id]')).map((r) => r.dataset.nodeId));

  // Any two DOM-adjacent draggable rows at the same depth are siblings.
  const pair = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.layer-row[data-node-id][draggable="true"]'))
      .map((r) => ({ id: r.dataset.nodeId, depth: Number(r.getAttribute("data-depth") || "0") }));
    for (let k = 0; k + 1 < rows.length; k++) {
      if (rows[k].depth === rows[k + 1].depth) return [rows[k].id, rows[k + 1].id];
    }
    return null;
  });

  let reorderOk = false;
  let reorderDetail = "no adjacent sibling pair found";
  let undoOk = false;
  let undoDetail = "skipped";
  if (pair) {
    const [a, b] = pair; // B is immediately after A
    log(`reorder: drag "${b}" to before sibling "${a}"`);
    await page.locator(`.layer-row[data-node-id="${cssEscape(b)}"]`).first()
      .dragTo(page.locator(`.layer-row[data-node-id="${cssEscape(a)}"]`).first(), { targetPosition: { x: 12, y: 3 }, force: true, timeout: 15000 });
    await wait(1500);
    const after = await fullOrder();
    reorderOk = after.indexOf(b) >= 0 && after.indexOf(a) >= 0 && after.indexOf(b) < after.indexOf(a);
    reorderDetail = reorderOk ? "sibling order flipped (B now before A)" : `sibling order did NOT flip (A idx ${after.indexOf(a)} B idx ${after.indexOf(b)})`;
    log(reorderDetail);

    if (reorderOk) {
      await page.keyboard.press("Meta+z");
      await wait(1500);
      const undone = await fullOrder();
      // Compare only the relative order of A and B — robust to expansion changes
      // (reparentLayerNode expands nodes; undo restores data but not expansion).
      undoOk = undone.indexOf(a) >= 0 && undone.indexOf(b) >= 0 && undone.indexOf(a) < undone.indexOf(b);
      undoDetail = undoOk ? "sibling order restored (A before B)" : `sibling order NOT restored after undo (A idx ${undone.indexOf(a)} B idx ${undone.indexOf(b)})`;
      log(undoDetail);
    } else {
      undoDetail = "skipped (reorder did not flip)";
    }
  } else {
    log("no adjacent sibling pair found; skipping reorder/undo gates");
  }

  // ── Evaluate gates.
  const isBenign = (e) => BENIGN_TEXT.test(e.text) || BENIGN_URL.test(e.url);
  const genuineConsole = consoleErrors.filter((e) => !isBenign(e));
  const genuinePage = pageErrors.filter((t) => !BENIGN_TEXT.test(t));
  if (genuineConsole.length) log("genuine console errors:", JSON.stringify(genuineConsole.slice(0, 8)));
  gate("console error-free (genuine)", genuineConsole.length === 0, genuineConsole.length ? genuineConsole.slice(0, 5).map((e) => e.text).join(" | ") : "0 genuine errors");
  gate("page error-free (genuine)", genuinePage.length === 0, genuinePage.length ? genuinePage.slice(0, 3).join(" | ") : "0 errors");
  gate("layers panel renders rows", counts.totalRows > 0, `${counts.totalRows} rows`);
  gate("drag source wired (draggable rows)", counts.draggableRows > 0, `${counts.draggableRows} draggable rows`);
  gate("image-filled shape uses Image icon", imageRow.exists && imageRow.imageIcon, JSON.stringify(imageRow));
  gate("standard image row has no raster thumbnail", imageRow.thumbnailCount === 0, `${imageRow.thumbnailCount} raster carrier(s)`);
  gate("sibling reorder via DnD", reorderOk, reorderDetail);
  gate("undo restores sibling order", undoOk, undoDetail);

  exitCode = results.some((r) => !r.ok) ? 1 : 0;
  console.log("\n==== SUMMARY ====");
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
  console.log(`\nresult: ${exitCode === 0 ? "ALL GATES PASSED" : "ONE OR MORE GATES FAILED"}`);
})().catch((e) => { console.error("[verify] FATAL:", e); exitCode = 2; }).finally(async () => { await cleanup(); process.exit(exitCode); });
