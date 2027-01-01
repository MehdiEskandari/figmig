#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const fixtureJob = 'ae8b445675c94feb971dde348e62011c';
const nodeId = '1311:4336';
const pageId = '1192:6610';
const originalVariableId = '3169:5268';
const trueVariableId = '4923:11714';
const falseVariableId = '3229:29595';
const evidenceDir = new URL(
  '../trash/figma-live-inspection/visibility-variable-binding-audit/',
  import.meta.url,
);
const initialUrl = (
  'http://127.0.0.1:8123/design/'
  + `?manifest=${encodeURIComponent(`/jobs/${fixtureJob}/manifest.json`)}`
  + '&restore-local-scene=1'
  + '&audit=visibility-variable-binding'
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
    access_token: 'visibility-variable-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('visibility-variable-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('visibility-variable-e2e-cleared', '1');
  }
});

const page = await context.newPage();
page.setDefaultTimeout(30_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});

const eyeSelector = '[data-design-appearance-visibility-variable="true"]';

async function waitForViewer() {
  await page.locator(eyeSelector).waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForFunction(({ nodeId: targetNodeId, pageId: targetPageId }) => (
    window.__figmaViewerDebug?.state?.pageId === targetPageId
    && window.__figmaViewerDebug?.state?.selectedId === targetNodeId
  ), { nodeId, pageId }, { timeout: 60_000 });
}

async function nodeSnapshot(label, screenshotName = '') {
  const snapshot = await page.evaluate(({ nodeId: targetNodeId, checkpointLabel }) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(targetNodeId);
    const visibleBinding = (node?.variableBindings || []).find(
      (binding) => String(binding?.field || '').toUpperCase() === 'VISIBLE',
    );
    const eye = document.querySelector('[data-design-appearance-visibility-variable="true"]');
    return {
      label: checkpointLabel,
      visible: node?.visible !== false,
      bindingId: String(visibleBinding?.value?.aliasId || visibleBinding?.value?.id || ''),
      eyeLabel: eye?.getAttribute('aria-label') || '',
      eyeBoundVariableId: eye?.dataset.designAppearanceVisibilityVariableId || '',
      previewKind: debug.state.inspectorMutationPreview?.kind || null,
      history: debug.localHistoryState(),
    };
  }, { nodeId, checkpointLabel: label });
  if (screenshotName) {
    await page.screenshot({ path: new URL(screenshotName, evidenceDir).pathname });
  }
  return snapshot;
}

async function openVisibilityPicker() {
  const eye = page.locator(eyeSelector);
  assert.equal(await eye.count(), 1);
  await eye.click({ button: 'right' });
  const picker = page.locator('[data-design-menu-popover="appearance-visibility-variable"]');
  await picker.waitFor({ state: 'visible' });
  return picker;
}

async function chooseVisibilityVariable(variableId) {
  const picker = await openVisibilityPicker();
  const nonBooleanRows = picker.locator(
    '[data-design-text-variable-id], [data-design-font-style-variable-id], [data-design-font-family-variable-id]',
  );
  assert.equal(await nonBooleanRows.count(), 0);
  const row = picker.locator(`[data-design-visibility-variable-id="${variableId}"]`);
  assert.equal(await row.count(), 1);
  await row.click();
}

async function waitForBinding(bindingId, visible) {
  await page.waitForFunction(({
    nodeId: targetNodeId,
    bindingId: expectedBindingId,
    visible: expectedVisible,
  }) => {
    const node = window.__figmaViewerDebug?.nodeById?.get(targetNodeId);
    const binding = (node?.variableBindings || []).find(
      (entry) => String(entry?.field || '').toUpperCase() === 'VISIBLE',
    );
    const actualBindingId = String(binding?.value?.aliasId || binding?.value?.id || '');
    return actualBindingId === expectedBindingId && (node?.visible !== false) === expectedVisible;
  }, { nodeId, bindingId, visible }, { timeout: 30_000 });
}

async function waitForDetached(visible) {
  await waitForBinding('', visible);
}

const evidence = {
  fixtureJob,
  nodeId,
  pageId,
  originalVariableId,
  trueVariableId,
  falseVariableId,
  initialUrl,
  checkpoints: [],
  consoleErrors,
};

try {
  await page.goto(initialUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await waitForViewer();
  await page.waitForTimeout(800);

  const initial = await nodeSnapshot('initial-bound', '01-initial-bound.png');
  assert.equal(initial.bindingId, originalVariableId);
  assert.equal(initial.visible, true);
  evidence.checkpoints.push(initial);

  const initialPicker = await openVisibilityPicker();
  const detach = initialPicker.locator('[data-design-visibility-variable-detach]');
  assert.equal(await detach.count(), 1);
  assert.equal(await detach.getAttribute('aria-label'), 'Detach variable');
  await detach.click();
  await waitForDetached(true);
  const detached = await nodeSnapshot('detached-preserves-visible', '02-detached.png');
  assert.equal(detached.bindingId, '');
  assert.equal(detached.visible, true);
  evidence.checkpoints.push(detached);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForBinding(originalVariableId, true);
  evidence.checkpoints.push(await nodeSnapshot('undo-restores-original-binding'));
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForDetached(true);
  evidence.checkpoints.push(await nodeSnapshot('redo-detaches'));

  await chooseVisibilityVariable(trueVariableId);
  await waitForBinding(trueVariableId, true);
  const trueBound = await nodeSnapshot('true-binding-immediate', '03-true-binding.png');
  assert.equal(trueBound.previewKind, 'appearance');
  evidence.checkpoints.push(trueBound);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForViewer();
  await waitForBinding(trueVariableId, true);
  evidence.checkpoints.push(await nodeSnapshot('true-binding-reload'));

  await chooseVisibilityVariable(falseVariableId);
  await waitForBinding(falseVariableId, false);
  const falseBound = await nodeSnapshot('false-binding-immediate', '04-false-binding.png');
  assert.equal(falseBound.previewKind, 'appearance');
  evidence.checkpoints.push(falseBound);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForBinding(trueVariableId, true);
  evidence.checkpoints.push(await nodeSnapshot('undo-false-to-true'));
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForBinding(falseVariableId, false);
  evidence.checkpoints.push(await nodeSnapshot('redo-true-to-false'));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForViewer();
  await waitForBinding(falseVariableId, false);
  evidence.checkpoints.push(await nodeSnapshot('false-binding-reload'));

  const eye = page.locator(eyeSelector);
  assert.equal(await eye.count(), 1);
  await eye.click();
  await page.waitForTimeout(100);
  const manualToggleImmediate = await nodeSnapshot('manual-toggle-immediate');
  assert.deepEqual(
    { bindingId: manualToggleImmediate.bindingId, visible: manualToggleImmediate.visible },
    { bindingId: '', visible: true },
    `manual bound-visibility toggle did not detach in the event turn: ${JSON.stringify(manualToggleImmediate)}`,
  );
  await waitForDetached(true);
  const manualToggle = await nodeSnapshot('manual-toggle-detaches-and-shows', '05-manual-toggle.png');
  assert.equal(manualToggle.bindingId, '');
  assert.equal(manualToggle.visible, true);
  evidence.checkpoints.push(manualToggle);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  await waitForBinding(falseVariableId, false);
  evidence.checkpoints.push(await nodeSnapshot('undo-manual-toggle'));
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await waitForDetached(true);
  evidence.checkpoints.push(await nodeSnapshot('redo-manual-toggle'));

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForViewer();
  await waitForDetached(true);
  evidence.checkpoints.push(await nodeSnapshot('manual-toggle-reload'));

  await writeFile(
    new URL('visibility-variable-binding-e2e.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    ok: true,
    evidence: new URL('visibility-variable-binding-e2e.json', evidenceDir).pathname,
    checkpoints: evidence.checkpoints.map((entry) => ({
      label: entry.label,
      visible: entry.visible,
      bindingId: entry.bindingId,
      previewKind: entry.previewKind,
    })),
    consoleErrors: consoleErrors.length,
  }, null, 2));
} finally {
  await browser.close();
}
