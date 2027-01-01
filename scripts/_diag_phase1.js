#!/usr/bin/env node
"use strict";
const { spawn } = require("child_process");
const net = require("net");
const path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..");
const HOST = "127.0.0.1";
const CHROME_BIN = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const JOB_ID = process.env.PHASE1_JOB_ID || "a6c438f51b7c";
const sh = { child: null };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cssEscape = (s) => String(s).replace(/["\\]/g, "\\$&");
const freePort = (h) => new Promise((res, rej) => { const s = net.createServer(); s.unref(); s.once("error", rej); s.listen(0, h, () => { const { port } = s.address(); s.close((e) => (e ? rej(e) : res(port))); }); });
const rec = (page, id) => page.evaluate((nid) => { const r = window.__viewerDebug?.getNodeDebugRecord?.(nid); return r ? { id: r.id, parentId: r.parentId, children: r.children } : null; }, id);
const hist = (page) => page.evaluate(() => JSON.stringify(window.__figmaViewerDebug?.localHistoryState?.() || {}));
const thumbs = (page) => page.evaluate(() => { const s = Array.from(document.querySelectorAll(".layer-thumbnail-slot")); return { count: s.length, withImg: s.filter((x) => (getComputedStyle(x).backgroundImage || "none") !== "none").length }; });
(async () => {
  const port = await freePort(HOST);
  const child = spawn("python3", ["apps/converter_app/server.py", "--host", HOST, "--port", String(port)], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
  sh.child = child;
  for (let i = 0; i < 200; i++) { try { if ((await (await fetch(`http://${HOST}:${port}/health`)).json()).ok) break; } catch {} await wait(150); }
  const browser = await chromium.launch({ executablePath: CHROME_BIN, headless: true, args: ["--no-first-run", "--no-default-browser-check", "--enable-unsafe-swiftshader", "--use-gl=angle"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const url = `http://${HOST}:${port}/design/?manifest=/jobs/${JOB_ID}/manifest.json`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { const a = { access_token: "t", refresh_token: "r", expires_at: Date.now() + 36e5 }; localStorage.setItem("figma.auth", JSON.stringify(a)); localStorage.setItem("figma.accounts", JSON.stringify([{ ...a, active: true, email: "p@t", name: "P" }])); Object.keys(localStorage).filter((k) => k.startsWith("figma-viewer:local-scene:")).forEach((k) => localStorage.removeItem(k)); });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  try { const c = await page.context().newCDPSession(page); await c.send("Page.setWebLifecycleState", { state: "active" }); } catch {}
  await page.waitForSelector(".layer-row[data-node-id]", { timeout: 45000 });
  await wait(2500);

  const pair = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.layer-row[data-node-id][draggable="true"]')).map((r) => ({ id: r.dataset.nodeId, depth: Number(r.getAttribute("data-depth") || "0") }));
    for (let k = 0; k + 1 < rows.length; k++) if (rows[k].depth === rows[k + 1].depth) return [rows[k].id, rows[k + 1].id];
    return null;
  });
  console.log("pair(A,B) =", JSON.stringify(pair));
  if (!pair) { console.log("no pair"); await browser.close(); child.kill("SIGKILL"); process.exit(0); }
  const [a, b] = pair;
  const ra = await rec(page, a), rb = await rec(page, b);
  console.log("A record:", JSON.stringify(ra));
  console.log("B record:", JSON.stringify(rb));
  const sameParent = ra?.parentId && ra.parentId === rb?.parentId;
  console.log("sameParent?", sameParent, "parent=", ra?.parentId);

  const childrenOf = (page, pid) => page.evaluate((p) => window.__viewerDebug?.getNodeDebugRecord?.(p)?.children || null, pid);
  console.log("--- BEFORE ---");
  console.log("hist", await hist(page));
  console.log("children(P) before =", JSON.stringify(sameParent ? await childrenOf(page, ra.parentId) : null));
  console.log("thumbs before =", JSON.stringify(await thumbs(page)));

  await page.locator(`.layer-row[data-node-id="${cssEscape(b)}"]`).first()
    .dragTo(page.locator(`.layer-row[data-node-id="${cssEscape(a)}"]`).first(), { targetPosition: { x: 12, y: 3 }, force: true, timeout: 15000 });
  await wait(1500);
  console.log("--- AFTER REORDER ---");
  console.log("hist", await hist(page));
  console.log("children(P) after  =", JSON.stringify(sameParent ? await childrenOf(page, ra.parentId) : null));
  console.log("thumbs after reorder =", JSON.stringify(await thumbs(page)));

  console.log("--- UNDO (Meta+z) ---");
  await page.keyboard.press("Meta+z");
  await wait(1500);
  console.log("hist", await hist(page));
  console.log("children(P) undo   =", JSON.stringify(sameParent ? await childrenOf(page, ra.parentId) : null));

  console.log("--- UNDO (Control+z) if needed ---");
  await page.keyboard.press("Control+z");
  await wait(1500);
  console.log("hist", await hist(page));
  console.log("children(P) ctrl-z =", JSON.stringify(sameParent ? await childrenOf(page, ra.parentId) : null));

  await browser.close();
  try { child.kill("SIGKILL"); } catch {}
  process.exit(0);
})().catch((e) => { console.error("FATAL", e); try { sh.child?.kill("SIGKILL"); } catch {} process.exit(2); });
