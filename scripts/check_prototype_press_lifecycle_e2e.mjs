#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.resolve(
  process.env.FIGMIG_PROTOTYPE_PRESS_EVIDENCE_DIR
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/prototype-runtime-2026-07-28/press-lifecycle-e2e',
    ),
);
const fixture = {
  pageId: '62:3206',
  frameId: '238:2076',
  sourceNodeId: '919:5837',
  sourceVariantId: '559:1665',
  destinationVariantId: '559:1712',
  interactionId: '601:1329',
  sceneOrigin: { x: -1009, y: -1024 },
  sourceCenter: { x: 2300.54, y: 188.15 },
};

await fs.mkdir(evidenceDir, { recursive: true });
const manifest = JSON.parse(await fs.readFile(
  path.join(
    repoRoot,
    'apps/converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  ),
  'utf8',
));
let mutatedInteractionCount = 0;
for (const node of manifest.nodes || []) {
  for (const interaction of node.prototypeInteractions || []) {
    if (String(interaction?.id || '') === fixture.interactionId) {
      interaction.event = {
        ...(interaction.event || {}),
        interactionType: 'ON_PRESS',
      };
      mutatedInteractionCount += 1;
    }
  }
}
assert.ok(mutatedInteractionCount > 0, 'Press fixture must replace decoded hover interactions');
const fixtureManifestBody = JSON.stringify(manifest);
const fixtureServer = http.createServer((request, response) => {
  if (request.url !== '/manifest.json') {
    response.writeHead(404, {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    });
    response.end('Not found');
    return;
  }
  response.writeHead(200, {
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(fixtureManifestBody);
});
await new Promise((resolve, reject) => {
  fixtureServer.once('error', reject);
  fixtureServer.listen(0, '127.0.0.1', resolve);
});
const fixtureAddress = fixtureServer.address();
assert.ok(
  fixtureAddress && typeof fixtureAddress === 'object',
  'Press fixture server must bind to a local port',
);
const manifestUrl = `http://127.0.0.1:${fixtureAddress.port}/manifest.json`;
const initialUrl = process.env.FIGMIG_PROTOTYPE_PRESS_URL || (
  `http://127.0.0.1:8123/design/?manifest=${manifestUrl}`
  + '&cb=prototype-press-lifecycle-1'
  + '&audit=prototype-press-lifecycle'
  + '#page=62-3206&selection=238-2076'
);

const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN
    || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: [
    '--no-first-run',
    '--no-default-browser-check',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
  ],
});
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  window.localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'prototype-press-lifecycle-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});
const page = await context.newPage();
page.setDefaultTimeout(20_000);

const evidence = {
  initialUrl,
  fixture,
  mutatedInteractionCount,
  checkpoints: [],
  consoleErrors: [],
};
page.on('console', (message) => {
  if (message.type() === 'error') {
    evidence.consoleErrors.push(message.text());
  }
});
page.on('pageerror', (error) => {
  evidence.consoleErrors.push(error.message);
});

async function waitForViewer() {
  await page.waitForFunction(
    () => document.body.classList.contains('viewer-ready'),
    null,
    { timeout: 120_000 },
  );
  await page.locator('#scene-stage-content #scene-root').waitFor({
    state: 'attached',
    timeout: 120_000,
  });
}

async function startPlayback() {
  const present = page.locator('#inspector-present-primary');
  assert.equal(await present.count(), 1, 'Present control must be unique');
  await present.click();
  await page.locator('.app.prototype-playback-active').waitFor({
    state: 'attached',
    timeout: 30_000,
  });
  await page.waitForTimeout(400);
}

async function playbackSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const chrome = document.querySelector('#prototype-playback-chrome');
    const sceneRoot = document.querySelector('#scene-root');
    const sceneRect = sceneRoot?.getBoundingClientRect?.();
    return {
      active: document.querySelector('.app')?.classList.contains('prototype-playback-active')
        || false,
      frameId: chrome?.getAttribute('data-prototype-playback-frame-id') || '',
      swapCount: Number(
        chrome?.getAttribute('data-prototype-playback-swap-count') || 0,
      ),
      swapDestinationId: (
        chrome?.getAttribute('data-prototype-playback-swap-destination-id') || ''
      ),
      hoveredNodeId: (
        chrome?.getAttribute('data-prototype-playback-hovered-node-id') || ''
      ),
      scene: sceneRect
        ? {
            x: sceneRect.x,
            y: sceneRect.y,
            width: sceneRect.width,
            height: sceneRect.height,
            localWidth: Number.parseFloat(sceneRoot.style.width) || 0,
            localHeight: Number.parseFloat(sceneRoot.style.height) || 0,
          }
        : null,
    };
  });
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function worldToClient(worldPoint) {
  return page.evaluate(({ point, sceneOrigin }) => {
    const root = document.querySelector('#scene-root');
    if (!root) return null;
    const rect = root.getBoundingClientRect();
    const sceneWidth = Number.parseFloat(root.style.width) || 1;
    const sceneHeight = Number.parseFloat(root.style.height) || 1;
    return {
      x: rect.left + ((point.x - sceneOrigin.x) * (rect.width / sceneWidth)),
      y: rect.top + ((point.y - sceneOrigin.y) * (rect.height / sceneHeight)),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  }, { point: worldPoint, sceneOrigin: fixture.sceneOrigin });
}

async function exercisePressLifecycle(prefix) {
  const initial = await playbackSnapshot(`${prefix}-initial`);
  assert.equal(initial.active, true);
  assert.equal(initial.frameId, fixture.frameId);
  assert.equal(initial.swapCount, 0);

  const point = await worldToClient(fixture.sourceCenter);
  assert.ok(point, 'Press target must resolve into the scene');
  assert.ok(
    point.x >= 0
      && point.y >= 0
      && point.x <= point.viewportWidth
      && point.y <= point.viewportHeight,
    `Press target must be visible: ${JSON.stringify(point)}`,
  );

  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(100);
  const beforeDown = await playbackSnapshot(`${prefix}-before-down`);
  assert.equal(beforeDown.swapCount, 0, 'Press fixture must not enter on pointer hover');
  await page.mouse.down();
  await page.waitForTimeout(350);
  const pressed = await playbackSnapshot(`${prefix}-pressed`);
  assert.equal(pressed.swapCount, 1);
  assert.equal(pressed.swapDestinationId, fixture.destinationVariantId);
  await page.screenshot({
    path: path.join(evidenceDir, `${prefix}-pressed.png`),
  });

  await page.mouse.up();
  await page.waitForTimeout(350);
  const released = await playbackSnapshot(`${prefix}-released`);
  await page.screenshot({
    path: path.join(evidenceDir, `${prefix}-released.png`),
  });
  assert.equal(
    released.swapCount,
    0,
    'While pressing must restore the original component state on release',
  );
  assert.equal(released.swapDestinationId, '');

  await page.mouse.down();
  await page.waitForTimeout(350);
  const cancelledPress = await playbackSnapshot(`${prefix}-cancel-pressed`);
  assert.equal(cancelledPress.swapCount, 1);
  assert.equal(cancelledPress.swapDestinationId, fixture.destinationVariantId);
  await page.locator('#viewport').dispatchEvent('pointercancel', {
    pointerId: 1,
    clientX: point.x,
    clientY: point.y,
    bubbles: true,
  });
  await page.waitForTimeout(350);
  const cancelled = await playbackSnapshot(`${prefix}-cancelled`);
  assert.equal(
    cancelled.swapCount,
    0,
    'While pressing must restore the original component state on pointer cancellation',
  );
  assert.equal(cancelled.swapDestinationId, '');
  await page.mouse.up();
}

try {
  await page.goto(initialUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForViewer();
  await startPlayback();
  await exercisePressLifecycle('01-first-load');

  await page.reload({
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForViewer();
  await startPlayback();
  await exercisePressLifecycle('02-reload');

  evidence.result = 'passed';
} catch (error) {
  evidence.result = 'failed';
  evidence.error = error?.stack || String(error);
  try {
    await page.screenshot({
      path: path.join(evidenceDir, 'failure.png'),
    });
  } catch {
    // Page setup may have failed before a screenshot target existed.
  }
  throw error;
} finally {
  await fs.writeFile(
    path.join(evidenceDir, 'result.json'),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  await context.close();
  await browser.close();
  await new Promise((resolve) => fixtureServer.close(resolve));
}

console.log(JSON.stringify({
  ok: true,
  evidenceDir,
  checkpoints: evidence.checkpoints.map(({ label }) => label),
}, null, 2));
