#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const fixtureJob = 'ae8b445675c94feb971dde348e62011c';
const pageId = '705:8714';
const nodeId = '33:537';
const variableId = '4951:32271';
const localSceneKey = (
  'figma-viewer:local-scene:'
  + `http://127.0.0.1:8123/jobs/${fixtureJob}/manifest.json`
);
const evidenceDir = new URL(
  '../trash/figma-live-inspection/variables-agent5-p0/',
  import.meta.url,
);
const initialUrl = (
  'http://127.0.0.1:8123/design/'
  + `?manifest=${encodeURIComponent(`/jobs/${fixtureJob}/manifest.json`)}`
  + '&restore-local-scene=1'
  + '&audit=number-variable-detach'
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
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'number-variable-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('number-variable-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('number-variable-e2e-cleared', '1');
  }
});

const page = await context.newPage();
page.setDefaultTimeout(30_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

function bindingForField(snapshot, field) {
  return snapshot.bindings.find((binding) => binding.field === field) || null;
}

async function waitForViewer() {
  await page.waitForFunction(({ nodeId: targetNodeId, pageId: targetPageId }) => (
    window.__figmaViewerDebug?.state?.pageId === targetPageId
    && window.__figmaViewerDebug?.state?.selectedId === targetNodeId
  ), { nodeId, pageId }, { timeout: 60_000 });
}

async function snapshot(label) {
  return page.evaluate(({ label: checkpointLabel, nodeId: targetNodeId }) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(targetNodeId);
    const field = (property) => document.querySelector(`[data-design-property="${property}"]`);
    return {
      label: checkpointLabel,
      width: node?.width,
      height: node?.height,
      bindings: (node?.variableBindings || []).map((binding) => ({
        field: String(binding?.field || '').toUpperCase(),
        id: String(binding?.value?.aliasId || binding?.value?.id || ''),
      })),
      widthCarrier: field('width')?.dataset.layoutVariableCarrier || '',
      heightCarrier: field('height')?.dataset.layoutVariableCarrier || '',
      widthInput: field('width')?.querySelector('input')?.value || '',
      heightInput: field('height')?.querySelector('input')?.value || '',
      previewKind: debug.state.inspectorMutationPreview?.kind || null,
      history: debug.localHistoryState(),
    };
  }, { label, nodeId });
}

function assertBaseline(checkpoint) {
  assert.equal(checkpoint.width, 24);
  assert.equal(checkpoint.height, 24);
  assert.equal(bindingForField(checkpoint, 'WIDTH')?.id, variableId);
  assert.equal(bindingForField(checkpoint, 'HEIGHT')?.id, variableId);
}

function assertWidthDetached(checkpoint) {
  assert.equal(checkpoint.width, 24);
  assert.equal(checkpoint.height, 24);
  assert.equal(bindingForField(checkpoint, 'WIDTH'), null);
  assert.equal(bindingForField(checkpoint, 'HEIGHT')?.id, variableId);
}

async function waitForBindings(widthBound) {
  await page.waitForFunction(({
    nodeId: targetNodeId,
    widthBound: expectedWidthBound,
    variableId: expectedVariableId,
  }) => {
    const node = window.__figmaViewerDebug?.nodeById?.get(targetNodeId);
    const bindings = (node?.variableBindings || []).map((binding) => ({
      field: String(binding?.field || '').toUpperCase(),
      id: String(binding?.value?.aliasId || binding?.value?.id || ''),
    }));
    const width = bindings.find((binding) => binding.field === 'WIDTH') || null;
    const height = bindings.find((binding) => binding.field === 'HEIGHT') || null;
    return (
      node?.width === 24
      && node?.height === 24
      && (expectedWidthBound ? width?.id === expectedVariableId : width === null)
      && height?.id === expectedVariableId
    );
  }, { nodeId, widthBound, variableId }, { timeout: 30_000 });
}

const evidence = {
  fixtureJob,
  pageId,
  nodeId,
  variableId,
  initialUrl,
  checkpoints: [],
  consoleErrors,
};

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(800);

  await page.locator(
    '[data-design-property="width"].design-layout-field--bound-dimension',
  ).waitFor({ state: 'visible', timeout: 60_000 });
  const initial = await snapshot('initial-both-bound');
  assertBaseline(initial);
  evidence.checkpoints.push(initial);

  const widthField = page.locator(
    '[data-design-property="width"].design-layout-field--bound-dimension',
  );
  await widthField.hover();
  const detach = widthField.locator(
    '[data-design-action="set-layout-dimension-variable"][data-design-value="detach"]',
  );
  await detach.waitFor({ state: 'visible' });
  assert.equal(
    await widthField.locator('.design-layout-field-menu-button').evaluate(
      (button) => getComputedStyle(button).visibility,
    ),
    'hidden',
  );

  const immediate = await page.evaluate(({ nodeId: targetNodeId }) => {
    document.querySelector(
      '[data-design-property="width"] '
      + '[data-design-action="set-layout-dimension-variable"][data-design-value="detach"]',
    ).click();
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(targetNodeId);
    const field = (property) => document.querySelector(`[data-design-property="${property}"]`);
    return {
      label: 'width-detach-immediate',
      width: node?.width,
      height: node?.height,
      bindings: (node?.variableBindings || []).map((binding) => ({
        field: String(binding?.field || '').toUpperCase(),
        id: String(binding?.value?.aliasId || binding?.value?.id || ''),
      })),
      widthCarrier: field('width')?.dataset.layoutVariableCarrier || '',
      heightCarrier: field('height')?.dataset.layoutVariableCarrier || '',
      previewKind: debug.state.inspectorMutationPreview?.kind || null,
      history: debug.localHistoryState(),
    };
  }, { nodeId });
  assertWidthDetached(immediate);
  assert.equal(immediate.widthCarrier, '');
  assert.equal(immediate.heightCarrier, variableId);
  assert.equal(immediate.previewKind, 'position');
  assert.equal(immediate.history.undo, 1);
  evidence.checkpoints.push(immediate);

  await waitForBindings(false);
  const detached = await snapshot('width-detach-settled');
  assertWidthDetached(detached);
  assert.equal(detached.widthInput, '24');
  evidence.checkpoints.push(detached);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForBindings(true);
  const undo = await snapshot('undo-restores-width-binding');
  assertBaseline(undo);
  evidence.checkpoints.push(undo);

  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForBindings(false);
  const redo = await snapshot('redo-detaches-width-only');
  assertWidthDetached(redo);
  evidence.checkpoints.push(redo);

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await waitForBindings(false);
  const reload = await snapshot('reload-persists-width-detach');
  assertWidthDetached(reload);
  evidence.checkpoints.push(reload);

  await page.evaluate((key) => localStorage.removeItem(key), localSceneKey);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await waitForBindings(true);
  const restored = await snapshot('isolated-baseline-restored');
  restored.localScenePresent = await page.evaluate(
    (key) => localStorage.getItem(key) !== null,
    localSceneKey,
  );
  assertBaseline(restored);
  assert.equal(restored.localScenePresent, false);
  evidence.checkpoints.push(restored);

  await writeFile(
    new URL('width-variable-detach-e2e.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    ok: true,
    evidence: new URL('width-variable-detach-e2e.json', evidenceDir).pathname,
    checkpoints: evidence.checkpoints,
    consoleErrors: consoleErrors.length,
  }, null, 2));
} finally {
  await page.evaluate((key) => localStorage.removeItem(key), localSceneKey).catch(() => {});
  await browser.close();
}
