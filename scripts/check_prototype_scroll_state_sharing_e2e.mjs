#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.resolve(
  process.env.FIGMIG_PROTOTYPE_SCROLL_STATE_EVIDENCE_DIR
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/prototype-runtime-2026-07-28/scroll-state-sharing-e2e',
    ),
);
const fixture = {
  pageId: '32:1260',
  firstFrameId: '557:1757',
  secondFrameId: '557:1806',
  firstScrollId: '557:1770',
  secondScrollId: '557:1819',
  sourceScrollId: '557:1819',
  firstFrameName: 'Landing / Start',
  secondFrameName: 'Landing / Detail',
  sceneOrigin: { x: 0, y: 0 },
};

await fs.mkdir(evidenceDir, { recursive: true });
const manifest = JSON.parse(await fs.readFile(
  path.join(
    repoRoot,
    'apps/converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  ),
  'utf8',
));
const nodeById = new Map((manifest.nodes || []).map((node) => [String(node.id), node]));
const firstFrame = nodeById.get(fixture.firstFrameId);
const secondFrame = nodeById.get(fixture.secondFrameId);
const sourceScroll = nodeById.get(fixture.sourceScrollId);
const firstScrollDonor = nodeById.get(fixture.firstScrollId);
assert.ok(
  firstFrame && secondFrame && sourceScroll && firstScrollDonor,
  'Videos scroll-state fixture must exist',
);

firstFrame.name = fixture.firstFrameName;
secondFrame.name = fixture.secondFrameName;
const firstScroll = structuredClone(sourceScroll);
const donorIndex = firstScrollDonor.index;
const donorParent = nodeById.get(String(firstScrollDonor.parentId || ''));
firstScroll.id = fixture.firstScrollId;
firstScroll.index = donorIndex;
firstScroll.parentId = fixture.firstFrameId;
firstScroll.parentPosition = 'scroll-state-sharing-fixture';
firstScroll.name = sourceScroll.name;
const firstFrameX = Number(firstFrame.x) || 0;
const secondFrameX = Number(secondFrame.x) || 0;
const relativeX = (Number(sourceScroll.x) || 0) - secondFrameX;
firstScroll.x = firstFrameX + relativeX;
firstScroll.localTransform = {
  ...(firstScroll.localTransform || {}),
  m02: relativeX,
};
firstScroll.absoluteTransform = {
  ...(firstScroll.absoluteTransform || {}),
  m02: firstScroll.x,
};
Object.assign(firstScrollDonor, firstScroll);
firstFrame.childCount = (Number(firstFrame.childCount) || 0) + 1;
if (donorParent) {
  donorParent.childCount = Math.max((Number(donorParent.childCount) || 1) - 1, 0);
}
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
  'Scroll-state fixture server must bind to a local port',
);
const manifestUrl = `http://127.0.0.1:${fixtureAddress.port}/manifest.json`;
const initialUrl = process.env.FIGMIG_PROTOTYPE_SCROLL_STATE_URL || (
  `http://127.0.0.1:8123/design/?manifest=${manifestUrl}`
  + '&cb=prototype-scroll-state-sharing-1'
  + '&audit=prototype-scroll-state-sharing'
  + '&restore-local-scene=0'
  + `#page=${fixture.pageId.replace(':', '-')}`
  + `&selection=${fixture.firstFrameId.replace(':', '-')}`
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
    access_token: 'prototype-scroll-state-sharing-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});
const page = await context.newPage();
page.setDefaultTimeout(20_000);

const evidence = {
  initialUrl,
  fixture,
  checkpoints: [],
  runtimeErrors: [],
  resourceErrors: [],
};
page.on('console', (message) => {
  if (message.type() === 'error') {
    const errorText = message.text();
    if (errorText.startsWith('Failed to load resource:')) {
      evidence.resourceErrors.push(errorText);
    } else {
      evidence.runtimeErrors.push(errorText);
    }
  }
});
page.on('pageerror', (error) => {
  evidence.runtimeErrors.push(error.message);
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
  const started = await page.evaluate((frameId) => (
    window.__figmaViewerDebug?.startPrototypePlaybackForTest?.(frameId, 'present') === true
  ), fixture.firstFrameId);
  assert.equal(started, true, 'Prototype playback must start on the first matching frame');
  await page.locator('.app.prototype-playback-active').waitFor({
    state: 'attached',
    timeout: 30_000,
  });
  await page.waitForFunction(
    (frameId) => (
      document.querySelector('#prototype-playback-chrome')
        ?.getAttribute('data-prototype-playback-frame-id') === frameId
    ),
    fixture.firstFrameId,
  );
  await page.waitForTimeout(400);
}

async function scrollPoint(nodeId) {
  const point = await page.evaluate(() => ({
    // Both synthetic matching frames use the decoded 1280×720 frame and
    // place the 624×421 scroll instance at the same frame-relative location.
    // The fixed 1920×1080 harness fits that point at this stable viewport ratio.
    x: window.innerWidth * 0.635,
    y: window.innerHeight * 0.52,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  }));
  assert.ok(
    point.x >= 0
      && point.y >= 0
      && point.x <= point.viewportWidth
      && point.y <= point.viewportHeight,
    `Scroll point must be visible: ${JSON.stringify({ nodeId, point })}`,
  );
  return point;
}

function parseOffset(value) {
  const [x, y] = String(value || '').split(',').map(Number);
  return {
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
  };
}

async function playbackSnapshot(label) {
  const snapshot = await page.evaluate(() => {
    const chrome = document.querySelector('#prototype-playback-chrome');
    return {
      frameId: chrome?.getAttribute('data-prototype-playback-frame-id') || '',
      frameIndex: Number(
        chrome?.getAttribute('data-prototype-playback-frame-index') || 0,
      ),
      manualScrollContainerId: (
        chrome?.getAttribute('data-prototype-playback-manual-scroll-container-id') || ''
      ),
      manualScrollOffset: (
        chrome?.getAttribute('data-prototype-playback-manual-scroll-offset') || ''
      ),
      manualScrollRange: (
        chrome?.getAttribute('data-prototype-playback-manual-scroll-range') || ''
      ),
    };
  });
  evidence.checkpoints.push({ label, snapshot });
  return snapshot;
}

async function exerciseScrollSharing(prefix) {
  const firstPoint = await scrollPoint(fixture.firstScrollId);
  await page.mouse.move(firstPoint.x, firstPoint.y);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(450);
  const firstScrolled = await playbackSnapshot(`${prefix}-first-scrolled`);
  const firstOffset = parseOffset(firstScrolled.manualScrollOffset);
  assert.ok(
    firstOffset.y <= -300,
    `First matching scroll layer must move: ${JSON.stringify(firstScrolled)}`,
  );
  await page.screenshot({
    path: path.join(evidenceDir, `${prefix}-first-scrolled.png`),
  });

  await page.locator('#prototype-playback-next').click({ force: true });
  await page.waitForFunction(
    (frameId) => (
      document.querySelector('#prototype-playback-chrome')
        ?.getAttribute('data-prototype-playback-frame-id') === frameId
    ),
    fixture.secondFrameId,
  );
  await page.waitForTimeout(350);

  const secondPoint = await scrollPoint(fixture.secondScrollId);
  await page.mouse.move(secondPoint.x, secondPoint.y);
  await page.mouse.wheel(0, 1);
  await page.waitForTimeout(450);
  const secondInherited = await playbackSnapshot(`${prefix}-second-inherited`);
  const inheritedOffset = parseOffset(secondInherited.manualScrollOffset);
  await page.screenshot({
    path: path.join(evidenceDir, `${prefix}-second-inherited.png`),
  });
  assert.ok(
    inheritedOffset.y <= firstOffset.y,
    'Matching scroll layer paths must share the memorized offset by default: '
      + JSON.stringify({ firstScrolled, secondInherited }),
  );

  await page.locator('#prototype-playback-restart').click({ force: true });
  await page.waitForFunction(
    (frameId) => (
      document.querySelector('#prototype-playback-chrome')
        ?.getAttribute('data-prototype-playback-frame-id') === frameId
    ),
    fixture.firstFrameId,
  );
  await page.waitForTimeout(350);
  const restartedPoint = await scrollPoint(fixture.firstScrollId);
  await page.mouse.move(restartedPoint.x, restartedPoint.y);
  await page.mouse.wheel(0, 1);
  await page.waitForTimeout(350);
  const restarted = await playbackSnapshot(`${prefix}-restarted`);
  const restartedOffset = parseOffset(restarted.manualScrollOffset);
  assert.ok(
    restartedOffset.y >= -2 && restartedOffset.y < 0,
    `Restart must clear memorized and shared offsets: ${JSON.stringify(restarted)}`,
  );
}

try {
  await page.goto(initialUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForViewer();
  await startPlayback();
  await exerciseScrollSharing('01-first-load');

  await page.reload({
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForViewer();
  await startPlayback();
  await exerciseScrollSharing('02-reload');

  assert.deepEqual(
    evidence.runtimeErrors,
    [],
    'Prototype scroll sharing must not raise runtime errors',
  );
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
