#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const evidenceDir = path.resolve(
  process.env.FIGMIG_PROTOTYPE_DOC_RECOVERY_EVIDENCE_DIR
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/prototype-authoring-2026-07-28/doc-recovery-wire',
    ),
);
const documentId = '019f9fdb-0812-7f11-b286-c8ac04808200';
const sourceNodeId = '1045:2262';
const destinationNodeId = '1045:2265';
const manifestUrl = (
  'http://127.0.0.1:8123/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'
);
const initialUrl = (
  `http://127.0.0.1:8123/design/?doc=${documentId}`
  + '&cb=prototype-doc-recovery-145'
  + '&audit=prototype-authoring'
  + '#page=32-1261&selection=1045-2262'
);

await fs.mkdir(evidenceDir, { recursive: true });
const manifest = JSON.parse(await fs.readFile(
  path.join(
    repoRoot,
    'apps/converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  ),
  'utf8',
));
const baselineSource = (manifest.nodes || []).find((node) => node?.id === sourceNodeId);
assert.ok(baselineSource, 'fixture source node must exist in the pristine manifest');
assert.equal(baselineSource.prototypeInteractions?.[0]?.actions?.[0]?.destinationId, destinationNodeId);

const staleSource = structuredClone(baselineSource);
staleSource.prototypeInteractions = [];
const staleScene = {
  version: 4,
  updatedAt: Date.now() + 1_000,
  fileName: 'Videos in prototypes playground (Community).fig',
  comments: [],
  localObjects: [],
  rulerGuides: [],
  variableState: null,
  motionKeyframes: {},
  motionValuesByNode: {},
  motionDurationMs: 2_000,
  motionZoomPercent: 100,
  motionLoop: false,
  motionAutoKeyframe: false,
  documentState: {
    addedNodes: [],
    updatedNodes: [staleSource],
    removedNodeIds: [],
  },
  pendingRealtimeMutations: [],
  pendingRealtimeNodeIds: [],
  pageState: null,
  sidebarProjectStarred: false,
  sidebarFileColorProfile: 'srgb',
  sidebarPagesHeight: 240,
};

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
await context.addInitScript(({ auth, persistenceKey, scene }) => {
  window.localStorage.setItem('figma.auth', JSON.stringify(auth));
  window.localStorage.setItem(persistenceKey, JSON.stringify(scene));
}, {
  auth: {
    access_token: 'prototype-doc-recovery-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  },
  persistenceKey: `figma-viewer:local-scene:document:${documentId}`,
  scene: staleScene,
});
await context.route('http://127.0.0.1:8080/**', async (route) => {
  const request = route.request();
  const url = new URL(request.url());
  const pathname = url.pathname;
  const method = request.method();
  const json = (status, body) => route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

  if (method === 'GET' && pathname === `/v1/documents/${documentId}`) {
    await json(200, {
      id: documentId,
      workspace_id: '00000000-0000-0000-0000-000000000001',
      project_id: null,
      name: 'Videos in prototypes playground (Community)',
      manifest_url: manifestUrl,
      your_role: 'editor',
      document_revision: 1,
    });
    return;
  }
  if (method === 'GET' && pathname === '/v1/me') {
    await json(200, {
      id: '00000000-0000-0000-0000-000000000002',
      display_name: 'Prototype recovery audit',
    });
    return;
  }
  if (method === 'POST' && pathname === `/v1/documents/${documentId}/viewed`) {
    await route.fulfill({ status: 204, body: '' });
    return;
  }
  if (method === 'POST' && pathname === `/v1/documents/${documentId}/session`) {
    await json(503, { code: 'audit_injected_realtime', message: 'audit injects an empty map' });
    return;
  }
  await json(404, { code: 'audit_unhandled_api', path: pathname });
});

const page = await context.newPage();
page.setDefaultTimeout(20_000);
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(error.message));

async function wireSnapshot() {
  return page.evaluate(() => {
    const connection = document.querySelector('.prototype-canvas-connection');
    const wire = connection?.querySelector('.prototype-canvas-connection-wire');
    const hit = connection?.querySelector('.prototype-canvas-connection-wire-hit');
    return {
      connectionCount: document.querySelectorAll('.prototype-canvas-connection').length,
      overlayCount: document.querySelectorAll(
        '[data-prototype-canvas-connections="true"]',
      ).length,
      sourceNodeId: connection?.getAttribute('data-prototype-connection-source') || '',
      destinationNodeId: connection?.getAttribute('data-prototype-connection-destination') || '',
      wirePath: wire?.getAttribute('d') || '',
      hitPath: hit?.getAttribute('d') || '',
      editorVisible: !!document.querySelector('.prototype-interaction-editor'),
    };
  });
}

const result = {
  initialUrl,
  sourceNodeId,
  destinationNodeId,
  before: null,
  after: null,
  clicked: null,
  consoleErrors,
};

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  await page.waitForFunction(
    () => document.body.classList.contains('viewer-ready'),
    null,
    { timeout: 120_000 },
  );
  const prototypeTab = page.locator('[data-inspector-tab="prototype"]');
  assert.equal(await prototypeTab.count(), 1);
  await prototypeTab.click();
  await page.locator('[data-prototype-canvas-connections="true"]').waitFor({
    state: 'attached',
  });
  await page.keyboard.press('Meta+0');

  result.before = await wireSnapshot();
  assert.equal(result.before.connectionCount, 0);
  await page.screenshot({ path: path.join(evidenceDir, '01-before-realtime-recovery.png') });

  await page.evaluate((docId) => {
    const ydoc = new window.Y.Doc();
    const nodes = ydoc.getMap('nodes');
    const meta = ydoc.getMap('meta');
    const pages = ydoc.getMap('pages');
    window.FigmaViewerRealtime = {
      documentId: docId,
      nodes,
      meta,
      pages,
      offlineChanges: { durable: true },
      offlineStateRestored: false,
      isReady: () => true,
      transact(callback, origin) {
        ydoc.transact(callback, origin);
        return true;
      },
    };
    window.dispatchEvent(new CustomEvent('figma:realtime-ready', {
      detail: { documentId: docId, audit: true },
    }));
  }, documentId);

  await page.waitForFunction(
    () => document.querySelectorAll('.prototype-canvas-connection').length === 1,
  );
  result.after = await wireSnapshot();
  assert.equal(result.after.connectionCount, 1);
  assert.equal(result.after.sourceNodeId, sourceNodeId);
  assert.equal(result.after.destinationNodeId, destinationNodeId);
  assert.equal(result.after.wirePath, 'M 4951.02 1264.18 L 4784 1264');
  assert.equal(result.after.hitPath, result.after.wirePath);
  await page.screenshot({ path: path.join(evidenceDir, '02-after-realtime-recovery.png') });

  const wireHit = page.locator(
    `.prototype-canvas-connection-wire-hit[data-prototype-connection-source="${sourceNodeId}"]`,
  );
  assert.equal(await wireHit.count(), 1);
  const box = await wireHit.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0);
  const center = { x: box.x + (box.width / 2), y: box.y + (box.height / 2) };
  const hitAudit = await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    return {
      tagName: target?.tagName || '',
      className: target?.getAttribute?.('class') || '',
      selectable: target?.getAttribute?.('data-prototype-connection-select') || '',
    };
  }, center);
  assert.equal(hitAudit.selectable, 'true');
  await page.mouse.click(center.x, center.y);
  await page.locator('.prototype-interaction-editor').waitFor({ state: 'visible' });
  result.clicked = {
    ...hitAudit,
    editorVisible: true,
  };
  await page.screenshot({ path: path.join(evidenceDir, '03-wire-clicked.png') });
  await fs.writeFile(
    path.join(evidenceDir, 'result.json'),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  await page.screenshot({
    path: path.join(evidenceDir, 'failure.png'),
  }).catch(() => {});
  result.error = error instanceof Error ? error.stack : String(error);
  await fs.writeFile(
    path.join(evidenceDir, 'result.json'),
    `${JSON.stringify(result, null, 2)}\n`,
  );
  console.error(result.error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
