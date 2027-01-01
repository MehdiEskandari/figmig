#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const fixtureJob = 'ae8b445675c94feb971dde348e62011c';
const pageId = '705:8714';
const collectionId = '3148:30';
const variableId = '3153:1059';
const localSceneKey = (
  'figma-viewer:local-scene:'
  + `http://127.0.0.1:8123/jobs/${fixtureJob}/manifest.json`
);
const allowedColorScopes = [
  'ALL_SCOPES',
  'ALL_FILLS',
  'FRAME_FILL',
  'SHAPE_FILL',
  'TEXT_FILL',
  'STROKE_COLOR',
  'EFFECT_COLOR',
];
const originalScopes = ['ALL_FILLS', 'STROKE'];
const editedScopes = ['ALL_FILLS', 'STROKE_COLOR', 'EFFECT_COLOR'];
const evidenceDir = new URL(
  '../trash/figma-live-inspection/variables-agent5-p0/',
  import.meta.url,
);
const initialUrl = (
  'http://127.0.0.1:8123/design/'
  + `?manifest=${encodeURIComponent(`/jobs/${fixtureJob}/manifest.json`)}`
  + '&restore-local-scene=1'
  + '&audit=variable-scope-authoring'
  + `&cb=${Date.now()}`
  + `#page=${pageId.replace(':', '-')}`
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
await context.addInitScript(({ key }) => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'variable-scope-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('variable-scope-e2e-cleared')) {
    localStorage.removeItem(key);
    sessionStorage.setItem('variable-scope-e2e-cleared', '1');
  }
}, { key: localSceneKey });

const page = await context.newPage();
page.setDefaultTimeout(30_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

async function waitForViewer() {
  await page.waitForFunction((expectedPageId) => (
    window.__figmaViewerDebug?.state?.pageId === expectedPageId
  ), pageId, { timeout: 60_000 });
}

async function openScopeEditor() {
  await page.locator('.sidebar-left-rail-button--variables').click();
  await page.locator(
    `[data-design-variable-collection="${collectionId}"]`,
  ).click();
  await page.locator(
    `[data-design-variable-edit="${variableId}"]`,
  ).click();
  await page.locator('[data-design-variable-editor-tab="scope"]').click();
  await page.locator(
    `[data-design-variable-editor-scope="${variableId}"][value="EFFECT_COLOR"]`,
  ).waitFor({ state: 'attached' });
}

async function snapshot(label) {
  return page.evaluate(({
    checkpointLabel,
    key,
    targetVariableId,
  }) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(targetVariableId);
    const persisted = localStorage.getItem(key);
    const variableState = persisted ? JSON.parse(persisted).variableState : null;
    const override = variableState?.variableOverrides
      ?.find((candidate) => candidate.id === targetVariableId) || null;
    const scopeInputs = Array.from(document.querySelectorAll(
      `[data-design-variable-editor-scope="${targetVariableId}"]`,
    ));
    return {
      label: checkpointLabel,
      options: scopeInputs.map((input) => input.value),
      checked: scopeInputs.filter((input) => input.checked).map((input) => input.value),
      effectChecked: scopeInputs
        .find((input) => input.value === 'EFFECT_COLOR')?.checked ?? null,
      runtimeImportedScopes: node?.variableScopes || null,
      persistedOverrideScopes: override?.scopes || null,
      history: debug.localHistoryState(),
      exactKeyPresent: localStorage.getItem(key) !== null,
      localSceneKeys: Object.keys(localStorage)
        .filter((candidate) => candidate.startsWith('figma-viewer:local-scene:')),
    };
  }, {
    checkpointLabel: label,
    key: localSceneKey,
    targetVariableId: variableId,
  });
}

async function waitForEffectScope(checked) {
  await page.waitForFunction(({
    expected,
    targetVariableId,
  }) => (
    document.querySelector(
      `[data-design-variable-editor-scope="${targetVariableId}"]`
      + '[value="EFFECT_COLOR"]',
    )?.checked === expected
  ), { expected: checked, targetVariableId: variableId });
}

function assertColorScopeRestriction(checkpoint) {
  assert.deepEqual(checkpoint.options, allowedColorScopes);
  assert.equal(checkpoint.options.includes('WIDTH_HEIGHT'), false);
  assert.equal(checkpoint.options.includes('GAP'), false);
  assert.equal(checkpoint.options.includes('TEXT_CONTENT'), false);
}

const evidence = {
  fixtureJob,
  pageId,
  collectionId,
  variableId,
  variableName: 'Color/Gray Scale/Gray-900',
  originalScopes,
  editedScopes,
  initialUrl,
  checkpoints: [],
  consoleErrors,
};

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(500);
  await openScopeEditor();

  const initial = await snapshot('initial-imported-color-scopes');
  assertColorScopeRestriction(initial);
  assert.equal(initial.effectChecked, false);
  assert.deepEqual(initial.runtimeImportedScopes, originalScopes);
  assert.equal(initial.persistedOverrideScopes, null);
  assert.deepEqual(initial.history, { undo: 0, redo: 0, applying: false });
  evidence.checkpoints.push(initial);

  const immediate = await page.evaluate(({
    key,
    targetVariableId,
  }) => {
    const input = document.querySelector(
      `[data-design-variable-editor-scope="${targetVariableId}"]`
      + '[value="EFFECT_COLOR"]',
    );
    const startedAt = performance.now();
    input.click();
    const persisted = JSON.parse(localStorage.getItem(key));
    const override = persisted.variableState.variableOverrides
      .find((candidate) => candidate.id === targetVariableId);
    return {
      label: 'effect-color-enable-immediate',
      eventTurnMs: performance.now() - startedAt,
      effectChecked: input.checked,
      persistedOverrideScopes: override?.scopes || null,
      history: window.__figmaViewerDebug.localHistoryState(),
    };
  }, { key: localSceneKey, targetVariableId: variableId });
  assert.equal(immediate.effectChecked, true);
  assert.deepEqual(immediate.persistedOverrideScopes, editedScopes);
  assert.deepEqual(immediate.history, { undo: 1, redo: 0, applying: false });
  evidence.checkpoints.push(immediate);

  await waitForEffectScope(true);
  const settled = await snapshot('effect-color-enabled-settled');
  assertColorScopeRestriction(settled);
  assert.equal(settled.effectChecked, true);
  assert.deepEqual(settled.persistedOverrideScopes, editedScopes);
  evidence.checkpoints.push(settled);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForEffectScope(false);
  const undo = await snapshot('undo-restores-original-scopes');
  assert.equal(undo.effectChecked, false);
  assert.equal(undo.persistedOverrideScopes, null);
  assert.deepEqual(undo.history, { undo: 0, redo: 1, applying: false });
  evidence.checkpoints.push(undo);

  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForEffectScope(true);
  const redo = await snapshot('redo-restores-effect-scope');
  assert.equal(redo.effectChecked, true);
  assert.deepEqual(redo.persistedOverrideScopes, editedScopes);
  assert.deepEqual(redo.history, { undo: 1, redo: 0, applying: false });
  evidence.checkpoints.push(redo);

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(500);
  await openScopeEditor();
  const reloaded = await snapshot('reload-persists-effect-scope');
  assertColorScopeRestriction(reloaded);
  assert.equal(reloaded.effectChecked, true);
  assert.deepEqual(reloaded.persistedOverrideScopes, editedScopes);
  evidence.checkpoints.push(reloaded);

  await page.evaluate((key) => localStorage.removeItem(key), localSceneKey);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(500);
  await openScopeEditor();
  const cleanup = await snapshot('cleanup-restores-imported-baseline');
  assertColorScopeRestriction(cleanup);
  assert.equal(cleanup.effectChecked, false);
  assert.deepEqual(cleanup.runtimeImportedScopes, originalScopes);
  assert.equal(cleanup.persistedOverrideScopes, null);
  assert.equal(cleanup.exactKeyPresent, false);
  assert.deepEqual(cleanup.localSceneKeys, []);
  assert.deepEqual(cleanup.history, { undo: 0, redo: 0, applying: false });
  evidence.checkpoints.push(cleanup);
} finally {
  if (!page.isClosed()) {
    await page.evaluate((key) => localStorage.removeItem(key), localSceneKey)
      .catch(() => {});
  }
  await browser.close();
}

await writeFile(
  new URL('variable-scope-authoring-e2e.json', evidenceDir),
  `${JSON.stringify(evidence, null, 2)}\n`,
  'utf8',
);

console.log(JSON.stringify({
  ok: true,
  checkpoints: evidence.checkpoints.length,
  consoleErrors: evidence.consoleErrors.length,
  evidence: new URL('variable-scope-authoring-e2e.json', evidenceDir).pathname,
}));
