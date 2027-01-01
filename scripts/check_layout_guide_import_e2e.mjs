#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const manifestPath = String(process.env.FIGMIG_LAYOUT_GUIDE_MANIFEST || '').trim();
const nodeId = String(process.env.FIGMIG_LAYOUT_GUIDE_NODE || '8:890').trim();
const pageId = String(process.env.FIGMIG_LAYOUT_GUIDE_PAGE || '5:54').trim();
const evidenceDir = new URL(
  '../trash/figma-live-inspection/ios-layout-guide-audit/',
  import.meta.url,
);

assert.ok(
  manifestPath.startsWith('/jobs/') && manifestPath.endsWith('/manifest.json'),
  'set FIGMIG_LAYOUT_GUIDE_MANIFEST to a freshly converted iOS fixture manifest',
);

const viewerUrl = (
  'http://127.0.0.1:8123/design/'
  + `?manifest=${encodeURIComponent(manifestPath)}`
  + '&audit=ios-layout-guide-import-e2e'
  + `&cb=${Date.now()}`
  + `#page=${pageId.replace(':', '-')}&selection=${nodeId.replace(':', '-')}`
);

await mkdir(evidenceDir, { recursive: true });
const health = await fetch('http://127.0.0.1:8123/health').catch(() => null);
assert.equal(health?.ok, true, 'start the local converter/viewer on port 8123 first');

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle'],
});
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'layout-guide-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('layout-guide-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('layout-guide-e2e-cleared', '1');
  }
});

const page = await context.newPage();
page.setDefaultTimeout(30_000);
const consoleErrors = [];
const resourceErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (message.text().startsWith('Failed to load resource:')) {
    resourceErrors.push(message.text());
    return;
  }
  consoleErrors.push(message.text());
});

async function waitForGuideRow() {
  const row = page.locator('[data-design-layout-guide-row="0"]');
  await row.waitFor({
    state: 'attached',
    timeout: 60_000,
  });
  if (!(await row.isVisible())) {
    await page.locator(
      '[data-action="toggle-design-section"][data-section-id="layoutGuide"]',
    ).click();
  }
  await row.waitFor({ state: 'visible' });
}

async function snapshot(label) {
  return page.evaluate(({ selectedNodeId, checkpoint }) => {
    const debug = window.__figmaViewerDebug;
    const node = debug?.nodeById?.get(selectedNodeId);
    const guideEntries = (debug?.getSceneChromeSnapshot?.()?.layoutGuides || [])
      .filter((entry) => entry?.nodeId === selectedNodeId);
    const row = document.querySelector('[data-design-layout-guide-row="0"]');
    const typeButton = row?.querySelector('[data-design-menu-trigger="layout-guide-type-0"]');
    return {
      label: checkpoint,
      selectedId: debug?.selectedNode?.()?.id || '',
      guide: node?.layoutGrids?.[0] || null,
      guideEntries,
      rowClass: row?.className || '',
      rowLabel: typeButton?.textContent?.trim() || '',
      history: debug?.localHistoryState?.() || null,
    };
  }, { selectedNodeId: nodeId, checkpoint: label });
}

const evidence = {
  manifestPath,
  pageId,
  nodeId,
  viewerUrl,
  checkpoints: [],
  settings: null,
  persistenceBeforeReload: null,
  reloadPersistencePassed: null,
  persistenceAfterFreshToggle: null,
  directReloadPersistencePassed: null,
  consoleErrors,
  resourceErrors,
};

try {
  await page.goto(viewerUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForGuideRow();
  await page.waitForTimeout(800);

  const imported = await snapshot('imported');
  assert.equal(imported.selectedId, nodeId);
  assert.equal(imported.rowLabel, '5 columns');
  assert.equal(imported.guide?.type, 'COLUMNS');
  assert.equal(imported.guide?.alignment, 'STRETCH');
  assert.equal(imported.guide?.count, 5);
  assert.equal(imported.guide?.margin, 0);
  assert.equal(imported.guide?.gutterSize, 1);
  assert.equal(imported.guide?.color, 'rgba(255, 0, 0, 0.1)');
  assert.equal(imported.guideEntries.length, 1);
  assert.deepEqual(imported.guideEntries[0]?.worldRect, {
    x: 12962,
    y: 1537,
    w: 393,
    h: 50,
  });
  evidence.checkpoints.push(imported);
  await page.screenshot({
    path: new URL('local-after-step-1-five-columns.png', evidenceDir).pathname,
  });

  await page.locator('[data-design-menu-trigger="layout-guide-settings-0"]').click();
  await page.locator('[role="dialog"][aria-label="Layout guide settings"]').waitFor({
    state: 'visible',
  });
  evidence.settings = await page.evaluate(() => {
    const dialog = document.querySelector(
      '[role="dialog"][aria-label="Layout guide settings"]',
    );
    const rect = dialog.getBoundingClientRect();
    const controls = Object.fromEntries(
      Array.from(dialog.querySelectorAll('[data-design-layout-guide-field]'))
        .map((input) => [
          input.dataset.designLayoutGuideField,
          {
            value: input.value,
            placeholder: input.placeholder,
            disabled: input.disabled,
            ariaLabel: input.getAttribute('aria-label'),
          },
        ]),
    );
    return {
      rect: {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      },
      type: dialog.querySelector('[aria-label="Layout guide type"]')
        ?.textContent?.trim() || '',
      stripeType: dialog.querySelector('[aria-label="Layout guide stripe type"]')
        ?.textContent?.trim() || '',
      controls,
    };
  });
  assert.equal(evidence.settings.type, 'Columns');
  assert.equal(evidence.settings.stripeType, 'Stretch');
  assert.deepEqual(evidence.settings.controls.count, {
    value: '5',
    placeholder: '',
    disabled: false,
    ariaLabel: 'Layout guide count',
  });
  assert.deepEqual(evidence.settings.controls.hex, {
    value: 'FF0000',
    placeholder: '',
    disabled: false,
    ariaLabel: 'Layout guide color hex',
  });
  assert.deepEqual(evidence.settings.controls.opacity, {
    value: '10',
    placeholder: '',
    disabled: false,
    ariaLabel: 'Layout guide opacity',
  });
  assert.deepEqual(evidence.settings.controls.size, {
    value: '',
    placeholder: 'Auto',
    disabled: true,
    ariaLabel: 'Layout guide width',
  });
  assert.equal(evidence.settings.controls.margin.value, '0');
  assert.equal(evidence.settings.controls.gutter.value, '1');
  assert.equal(evidence.settings.rect.width, 240);
  assert.equal(evidence.settings.rect.height, 256);
  await page.screenshot({
    path: new URL('local-after-step-1-five-columns-settings.png', evidenceDir).pathname,
  });
  await page.locator('[data-design-layout-guide-settings-close]').click();

  const hiddenImmediate = await page.evaluate(({ selectedNodeId }) => {
    const button = document.querySelector('[data-design-layout-guide-visibility="0"]');
    const startedAt = performance.now();
    button.click();
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(selectedNodeId);
    return {
      eventTurnMs: performance.now() - startedAt,
      visible: node.layoutGrids[0].visible,
      targetChromeEntries: debug.getSceneChromeSnapshot().layoutGuides
        .filter((entry) => entry?.nodeId === selectedNodeId).length,
      rowClass: document.querySelector('[data-design-layout-guide-row="0"]').className,
    };
  }, { selectedNodeId: nodeId });
  assert.equal(hiddenImmediate.visible, false);
  assert.equal(hiddenImmediate.targetChromeEntries, 0);
  assert.match(hiddenImmediate.rowClass, /\bis-hidden\b/);
  assert.ok(Number.isFinite(hiddenImmediate.eventTurnMs));
  evidence.checkpoints.push({
    ...(await snapshot('hidden-immediate')),
    actionTiming: hiddenImmediate,
  });

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await page.waitForFunction(({ selectedNodeId }) => (
    window.__figmaViewerDebug.nodeById.get(selectedNodeId)?.layoutGrids?.[0]?.visible === true
  ), { selectedNodeId: nodeId });
  const undo = await snapshot('undo-visible');
  assert.equal(undo.guide?.visible, true);
  assert.equal(undo.guideEntries.length, 1);
  evidence.checkpoints.push(undo);

  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await page.waitForFunction(({ selectedNodeId }) => (
    window.__figmaViewerDebug.nodeById.get(selectedNodeId)?.layoutGrids?.[0]?.visible === false
  ), { selectedNodeId: nodeId });
  const redo = await snapshot('redo-hidden');
  assert.equal(redo.guide?.visible, false);
  assert.equal(redo.guideEntries.length, 0);
  evidence.checkpoints.push(redo);

  evidence.persistenceBeforeReload = await page.evaluate(({ selectedNodeId }) => {
    const debugSnapshot = window.FigmaViewerApp.persistLocalSceneForTest();
    const persistenceKey = window.__figmaViewerDebug?.state?.persistenceKey || '';
    const stored = JSON.parse(localStorage.getItem(persistenceKey) || 'null');
    const updated = Array.isArray(stored?.documentState?.updatedNodes)
      ? stored.documentState.updatedNodes.find((node) => node?.id === selectedNodeId)
      : null;
    return {
      status: debugSnapshot?.status || '',
      identity: debugSnapshot?.identity || '',
      documentChangeCount: debugSnapshot?.documentChangeCount || 0,
      error: debugSnapshot?.error || null,
      hasStoredTarget: !!updated,
      storedTargetVisible: updated?.layoutGrids?.[0]?.visible,
    };
  }, { selectedNodeId: nodeId });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForGuideRow();
  const reload = await snapshot('reload-hidden');
  assert.equal(reload.selectedId, nodeId);
  assert.equal(reload.rowLabel, '5 columns');
  evidence.reloadPersistencePassed = (
    reload.guide?.visible === false
    && reload.guideEntries.length === 0
  );
  evidence.checkpoints.push(reload);
  await page.evaluate(() => window.FigmaViewerApp.waitForDocumentRevealReady());
  await page.waitForTimeout(120);
  await page.screenshot({
    path: new URL('local-after-reload-hidden.png', evidenceDir).pathname,
  });

  if (!evidence.reloadPersistencePassed) {
    await page.locator('[data-design-layout-guide-visibility="0"]').click();
    evidence.persistenceAfterFreshToggle = await page.evaluate(({ selectedNodeId }) => {
      const debugSnapshot = window.FigmaViewerApp.persistLocalSceneForTest();
      const persistenceKey = window.__figmaViewerDebug?.state?.persistenceKey || '';
      const stored = JSON.parse(localStorage.getItem(persistenceKey) || 'null');
      const updated = Array.isArray(stored?.documentState?.updatedNodes)
        ? stored.documentState.updatedNodes.find((node) => node?.id === selectedNodeId)
        : null;
      return {
        status: debugSnapshot?.status || '',
        identity: debugSnapshot?.identity || '',
        documentChangeCount: debugSnapshot?.documentChangeCount || 0,
        error: debugSnapshot?.error || null,
        hasStoredTarget: !!updated,
        storedTargetVisible: updated?.layoutGrids?.[0]?.visible,
      };
    }, { selectedNodeId: nodeId });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitForGuideRow();
    const directReload = await snapshot('fresh-toggle-reload');
    evidence.directReloadPersistencePassed = (
      directReload.guide?.visible === false
      && directReload.guideEntries.length === 0
    );
    evidence.checkpoints.push(directReload);
  }

  assert.deepEqual(consoleErrors, []);
  await writeFile(
    new URL('local-after-layout-guide-lifecycle.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    importLifecycleOk: true,
    reloadPersistencePassed: evidence.reloadPersistencePassed,
    directReloadPersistencePassed: evidence.directReloadPersistencePassed,
    manifestPath,
    pageId,
    nodeId,
    checkpoints: evidence.checkpoints.map((entry) => entry.label),
    settings: evidence.settings,
    persistenceBeforeReload: evidence.persistenceBeforeReload,
    persistenceAfterFreshToggle: evidence.persistenceAfterFreshToggle,
    consoleErrors,
    resourceErrorCount: resourceErrors.length,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
