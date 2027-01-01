#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const fixtureJob = 'ae8b445675c94feb971dde348e62011c';
const nodeId = '4965:57502';
const collectionId = '3150:860';
const lightModeId = '3150:1';
const evidenceDir = new URL(
  '../trash/figma-live-inspection/variables-mode-persistence-audit/',
  import.meta.url,
);
const initialUrl = (
  'http://127.0.0.1:8123/design/'
  + `?manifest=${encodeURIComponent(`/jobs/${fixtureJob}/manifest.json`)}`
  + `&selection=${nodeId.replace(':', '-')}`
  + '&audit=variables-mode-persistence'
  + `&cb=${Date.now()}`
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
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'variables-mode-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('variables-mode-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('variables-mode-e2e-cleared', '1');
  }
});

const page = await context.newPage();
page.setDefaultTimeout(30_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

async function waitForViewer() {
  await page.locator(
    `[data-design-menu-trigger="appearance-variable-mode:${collectionId}"]`,
  ).waitFor({ state: 'visible', timeout: 60_000 });
}

function closeColor(actual, expected, tolerance = 2) {
  return actual?.length === 4
    && expected.every((value, index) => Math.abs(actual[index] - value) <= tolerance);
}

async function snapshot(label, screenshotName = '') {
  const state = await page.evaluate(({
    nodeId: selectedNodeId,
    collectionId: setId,
    checkpointLabel,
  }) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(selectedNodeId);
    const frame = document.getElementById('document-selection-frame');
    const canvas = document.getElementById('scene-document-canvas');
    const frameRect = frame.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    const x = Math.round(frameRect.left + Math.min(24, frameRect.width * 0.12));
    const y = Math.round(frameRect.top + Math.min(10, frameRect.height * 0.25));
    const canvasX = Math.floor((x - canvasRect.left) * canvas.width / canvasRect.width);
    const canvasY = Math.floor((y - canvasRect.top) * canvas.height / canvasRect.height);
    const trigger = document.querySelector(
      `[data-design-menu-trigger="appearance-variable-mode:${setId}"]`,
    );
    return {
      label: checkpointLabel,
      x,
      y,
      row: trigger?.textContent?.trim() || '',
      modeEntries: node?.variableModeBySet || null,
      rawPaintBindings: {
        fills: (node?.fills || []).map((paint) => ({
          type: paint?.type || '',
          color: paint?.color || '',
          colorVariableId: paint?.colorVariableId || '',
        })),
        strokes: (node?.strokes || []).map((paint) => ({
          type: paint?.type || '',
          color: paint?.color || '',
          colorVariableId: paint?.colorVariableId || '',
        })),
      },
      styleIdentity: {
        fillStyleRef: node?.fillStyleRef || null,
        strokeStyleRef: node?.strokeStyleRef || null,
        instanceOverrideStyleRefs: (node?.instanceOverrides || [])
          .map((entry) => ({
            pathKey: entry?.pathKey || '',
            fillStyleRef: entry?.fillStyleRef || null,
            strokeStyleRef: entry?.strokeStyleRef || null,
            textStyleRef: entry?.textStyleRef || null,
          }))
          .filter((entry) => entry.fillStyleRef || entry.strokeStyleRef || entry.textStyleRef),
      },
      inspectorVariableRows: Array.from(
        document.querySelectorAll(
          '.design-fill-row.is-variable-paint .design-fill-value-button.has-variable',
        ),
      ).map((element) => element.getAttribute('aria-label') || ''),
      backingPixel: Array.from(
        canvas.getContext('2d').getImageData(canvasX, canvasY, 1, 1).data,
      ),
      previewKind: debug.state.inspectorMutationPreview?.kind || null,
      previewClasses: Array.from(
        document.querySelectorAll('[class*="interactive-inspector"]'),
      ).map((element) => element.className),
      previewContainsPlaceholder: (
        document.querySelector('.document-node-preview-root--interactive-inspector')
          ?.textContent || ''
      ).includes('Find your favorite'),
      history: debug.localHistoryState(),
      raster: debug.sceneDocumentRasterState(),
    };
  }, { nodeId, collectionId, checkpointLabel: label });

  const screenshotBuffer = await page.screenshot(
    screenshotName ? { path: new URL(screenshotName, evidenceDir).pathname } : {},
  );
  state.compositePixel = await page.evaluate(async ({ encoded, x, y }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${encoded}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(x, y, 1, 1).data);
  }, {
    encoded: screenshotBuffer.toString('base64'),
    x: state.x,
    y: state.y,
  });
  return state;
}

async function chooseMode(modeId) {
  return page.evaluate(({ collectionId: setId, modeId: nextModeId }) => {
    document.querySelector(
      `[data-design-menu-trigger="appearance-variable-mode:${setId}"]`,
    ).click();
    const option = document.querySelector(
      `[data-design-action="set-appearance-variable-mode"]`
      + `[data-design-property="${setId}"]`
      + `[data-design-value="${nextModeId}"]`,
    );
    const startedAt = performance.now();
    option.click();
    return {
      eventTurnMs: performance.now() - startedAt,
      previewKind: window.__figmaViewerDebug?.state?.inspectorMutationPreview?.kind || null,
      previewClasses: Array.from(
        document.querySelectorAll('[class*="interactive-inspector"]'),
      ).map((element) => element.className),
    };
  }, { collectionId, modeId });
}

async function waitForSettledMode(modeId) {
  await page.waitForFunction(({ nodeId: selectedNodeId, collectionId: setId, modeId: expected }) => {
    const node = window.__figmaViewerDebug?.nodeById?.get(selectedNodeId);
    const mode = (node?.variableModeBySet || [])
      .find((entry) => String(entry?.setId || '') === setId)?.modeId || 'INHERIT';
    const raster = window.__figmaViewerDebug?.sceneDocumentRasterState?.();
    return mode === expected && raster?.pendingMarkup === false;
  }, { nodeId, collectionId, modeId }, { timeout: 30_000 });
  await page.waitForTimeout(80);
}

const evidence = {
  fixtureJob,
  nodeId,
  collectionId,
  inheritedMode: '3170:2',
  lightModeId,
  initialUrl,
  checkpoints: [],
  consoleErrors,
};

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(1_200);

  const initial = await snapshot('initial-auto-dark', '04-e2e-initial-auto-dark.png');
  assert.equal(initial.row, 'Auto (Dark Mode)');
  assert.equal(initial.modeEntries, null);
  assert.deepEqual(initial.rawPaintBindings, {
    fills: [{
      type: 'SOLID',
      color: 'rgba(51, 39, 44, 1)',
      colorVariableId: '3160:4563',
    }],
    strokes: [{
      type: 'SOLID',
      color: 'rgba(202, 195, 198, 1)',
      colorVariableId: '3189:5794',
    }],
  });
  assert.deepEqual(initial.styleIdentity, {
    fillStyleRef: null,
    strokeStyleRef: null,
    instanceOverrideStyleRefs: [{
      pathKey: '3189:6584',
      fillStyleRef: {
        assetId: '2da0d66708dee1ba09a46f7ba74db9941203e8cb@7:45',
        key: '2da0d66708dee1ba09a46f7ba74db9941203e8cb',
        version: '7:45',
      },
      strokeStyleRef: null,
      textStyleRef: null,
    }],
  });
  assert.equal(initial.inspectorVariableRows.length, 2);
  assert.ok(initial.inspectorVariableRows.some((label) => label.includes('value #33272C · 100%')));
  assert.ok(initial.inspectorVariableRows.some((label) => label.includes('value #CAC3C6 · 100%')));
  assert.ok(closeColor(initial.compositePixel, [51, 39, 44, 255]));
  evidence.checkpoints.push(initial);

  const lightTiming = await chooseMode(lightModeId);
  const lightImmediate = await snapshot(
    'light-immediate',
    '05-e2e-light-immediate.png',
  );
  lightImmediate.actionTiming = lightTiming;
  assert.ok(
    lightTiming.eventTurnMs < 500,
    `Light preview event turn took ${lightTiming.eventTurnMs.toFixed(2)}ms`,
  );
  assert.equal(lightTiming.previewKind, 'variable-mode');
  assert.equal(lightImmediate.row, 'Light Mode');
  assert.deepEqual(lightImmediate.modeEntries, [{ setId: collectionId, modeId: lightModeId }]);
  assert.equal(lightImmediate.previewKind, 'variable-mode');
  assert.ok(lightImmediate.inspectorVariableRows.some((label) => label.includes('value #FFF · 100%')));
  assert.ok(lightImmediate.inspectorVariableRows.some((label) => label.includes('value #DDD8DA · 100%')));
  assert.ok(lightImmediate.previewClasses.some((name) => (
    String(name).includes('document-node-preview-root--interactive-inspector')
  )));
  assert.equal(lightImmediate.previewContainsPlaceholder, true);
  assert.ok(
    !lightImmediate.previewClasses.some((name) => (
      String(name).includes('document-node-raster-preview--interactive-inspector')
    )),
    'mode preview must not replay the stale pre-mutation raster crop',
  );
  assert.ok(closeColor(lightImmediate.backingPixel, [51, 39, 44, 255]));
  assert.ok(closeColor(lightImmediate.compositePixel, [255, 255, 255, 255]));
  evidence.checkpoints.push(lightImmediate);

  await waitForSettledMode(lightModeId);
  const lightSettled = await snapshot('light-settled');
  assert.ok(closeColor(lightSettled.backingPixel, [255, 255, 255, 255]));
  assert.ok(closeColor(lightSettled.compositePixel, [255, 255, 255, 255]));
  evidence.checkpoints.push(lightSettled);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForSettledMode('INHERIT');
  const undoToAuto = await snapshot('undo-to-auto');
  assert.equal(undoToAuto.row, 'Auto (Dark Mode)');
  assert.ok(closeColor(undoToAuto.compositePixel, [51, 39, 44, 255]));
  evidence.checkpoints.push(undoToAuto);

  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForSettledMode(lightModeId);
  const redoToLight = await snapshot('redo-to-light');
  assert.equal(redoToLight.row, 'Light Mode');
  assert.ok(closeColor(redoToLight.compositePixel, [255, 255, 255, 255]));
  evidence.checkpoints.push(redoToLight);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForViewer();
  await waitForSettledMode(lightModeId);
  const lightReload = await snapshot('light-reload', '06-e2e-light-reload.png');
  assert.equal(lightReload.row, 'Light Mode');
  assert.ok(lightReload.inspectorVariableRows.some((label) => label.includes('value #FFF · 100%')));
  assert.ok(lightReload.inspectorVariableRows.some((label) => label.includes('value #DDD8DA · 100%')));
  assert.ok(closeColor(lightReload.backingPixel, [255, 255, 255, 255]));
  assert.ok(
    lightReload.compositePixel.slice(0, 3).every((channel) => channel >= 200),
    `light reload pixel was ${JSON.stringify(lightReload.compositePixel)}`,
  );
  evidence.checkpoints.push(lightReload);

  const autoTiming = await chooseMode('INHERIT');
  const autoImmediate = await snapshot(
    'auto-immediate',
    '07-e2e-auto-immediate.png',
  );
  autoImmediate.actionTiming = autoTiming;
  assert.ok(
    autoTiming.eventTurnMs < 500,
    `Auto preview event turn took ${autoTiming.eventTurnMs.toFixed(2)}ms`,
  );
  assert.equal(autoTiming.previewKind, 'variable-mode');
  assert.equal(autoImmediate.row, 'Auto (Dark Mode)');
  assert.deepEqual(autoImmediate.modeEntries, []);
  assert.equal(autoImmediate.previewKind, 'variable-mode');
  assert.ok(autoImmediate.previewClasses.some((name) => (
    String(name).includes('document-node-preview-root--interactive-inspector')
  )));
  assert.equal(autoImmediate.previewContainsPlaceholder, true);
  assert.ok(closeColor(autoImmediate.backingPixel, [255, 255, 255, 255]));
  assert.ok(closeColor(autoImmediate.compositePixel, [51, 39, 44, 255]));
  evidence.checkpoints.push(autoImmediate);

  await waitForSettledMode('INHERIT');
  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForSettledMode(lightModeId);
  const undoClear = await snapshot('undo-clear-to-light');
  assert.equal(undoClear.row, 'Light Mode');
  assert.ok(closeColor(undoClear.compositePixel, [255, 255, 255, 255]));
  evidence.checkpoints.push(undoClear);

  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForSettledMode('INHERIT');
  const redoClear = await snapshot('redo-clear-to-auto');
  assert.equal(redoClear.row, 'Auto (Dark Mode)');
  assert.ok(closeColor(redoClear.compositePixel, [51, 39, 44, 255]));
  evidence.checkpoints.push(redoClear);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForViewer();
  await waitForSettledMode('INHERIT');
  const autoReload = await snapshot('auto-reload', '08-e2e-auto-reload.png');
  assert.equal(autoReload.row, 'Auto (Dark Mode)');
  assert.deepEqual(autoReload.modeEntries, []);
  assert.ok(autoReload.inspectorVariableRows.some((label) => label.includes('value #33272C · 100%')));
  assert.ok(autoReload.inspectorVariableRows.some((label) => label.includes('value #CAC3C6 · 100%')));
  assert.ok(closeColor(autoReload.backingPixel, [51, 39, 44, 255]));
  assert.ok(autoReload.compositePixel.slice(0, 3).every((channel) => channel < 100));
  evidence.checkpoints.push(autoReload);

  for (const checkpoint of evidence.checkpoints) {
    assert.deepEqual(
      checkpoint.rawPaintBindings,
      initial.rawPaintBindings,
      `${checkpoint.label} changed imported fill/stroke binding carriers`,
    );
    assert.deepEqual(
      checkpoint.styleIdentity,
      initial.styleIdentity,
      `${checkpoint.label} changed attached style identity`,
    );
    assert.equal(
      checkpoint.inspectorVariableRows.length,
      2,
      `${checkpoint.label} lost an Inspector variable paint carrier`,
    );
  }

  await writeFile(
    new URL('variable-mode-persistence-e2e.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    ok: true,
    evidence: new URL('variable-mode-persistence-e2e.json', evidenceDir).pathname,
    checkpoints: evidence.checkpoints.map((entry) => ({
      label: entry.label,
      row: entry.row,
      backingPixel: entry.backingPixel,
      compositePixel: entry.compositePixel,
      previewKind: entry.previewKind,
    })),
    consoleErrors: consoleErrors.length,
  }, null, 2));
} finally {
  await browser.close();
}
