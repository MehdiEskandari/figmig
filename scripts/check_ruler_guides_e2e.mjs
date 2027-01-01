#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const manifestPath = String(process.env.FIGMIG_RULER_MANIFEST || '').trim();
const pageId = String(process.env.FIGMIG_RULER_PAGE || '5:54').trim();
const nodeId = String(process.env.FIGMIG_RULER_NODE || '128:110').trim();
const evidenceDir = new URL(
  '../trash/figma-live-inspection/ios-ruler-guide-audit/',
  import.meta.url,
);

assert.ok(
  manifestPath.startsWith('/jobs/') && manifestPath.endsWith('/manifest.json'),
  'set FIGMIG_RULER_MANIFEST to the freshly converted iOS fixture manifest',
);

await mkdir(evidenceDir, { recursive: true });
const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle'],
});
const context = await browser.newContext({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'ruler-guides-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('ruler-guides-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('ruler-guides-e2e-cleared', '1');
  }
});

const page = await context.newPage();
page.setDefaultTimeout(60_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) {
    consoleErrors.push(message.text());
  }
});

function viewerUrl() {
  return (
    'http://127.0.0.1:8123/design/'
    + `?manifest=${encodeURIComponent(manifestPath)}`
    + `&audit=${encodeURIComponent('ruler-guides-physical')}`
    + `&cb=${Date.now()}`
    + `#page=${pageId.replace(':', '-')}&selection=${nodeId.replace(':', '-')}`
  );
}

async function waitForReadySelection() {
  await page.waitForFunction((selectedNodeId) => (
    window.__figmaViewerDebug?.selectedNode?.()?.id === selectedNodeId
    && !!document.querySelector('#document-selection-frame')
    && getComputedStyle(document.querySelector('#viewport')).visibility === 'visible'
  ), nodeId, { timeout: 120_000 });
}

async function readGuideState() {
  return page.evaluate(() => {
    const debug = window.__figmaViewerDebug;
    const sourceZones = Array.from(document.querySelectorAll('[data-ruler-guide-source]'))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          orientation: element.dataset.rulerGuideSource,
          rect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
        };
      });
    const handles = Array.from(document.querySelectorAll('[data-ruler-guide-id]'))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const x = rect.x + (rect.width * 0.5);
        const y = rect.y + (rect.height * 0.5);
        const hit = document.elementFromPoint(x, y);
        return {
          id: element.dataset.rulerGuideId,
          rect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
          hitId: hit?.getAttribute?.('data-ruler-guide-id') || '',
        };
      });
    const stageRect = document.querySelector('#scene-stage')?.getBoundingClientRect();
    return {
      showRulers: debug.state.showRulers === true,
      guides: (debug.state.rulerGuides || []).map((guide) => ({ ...guide })),
      drag: debug.state.rulerGuideDrag ? { ...debug.state.rulerGuideDrag } : null,
      sourceZones,
      handles,
      history: debug.localHistoryState?.() || null,
      stageRect: stageRect
        ? {
            left: stageRect.left,
            top: stageRect.top,
            right: stageRect.right,
            bottom: stageRect.bottom,
            width: stageRect.width,
            height: stageRect.height,
          }
        : null,
    };
  });
}

const evidence = {
  manifestPath,
  pageId,
  nodeId,
  checkpoints: {},
  consoleErrors,
};

try {
  await page.goto(viewerUrl(), {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await waitForReadySelection();
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(250);

  const hidden = await readGuideState();
  assert.equal(hidden.showRulers, false);
  assert.equal(hidden.sourceZones.length, 0);

  await page.keyboard.press('Shift+R');
  await page.waitForFunction(() => (
    window.__figmaViewerDebug?.state?.showRulers === true
    && document.querySelectorAll('[data-ruler-guide-source]').length === 2
  ));
  const visible = await readGuideState();
  const verticalSource = visible.sourceZones.find((zone) => zone.orientation === 'vertical');
  assert.ok(verticalSource && visible.stageRect, 'vertical ruler source must be physically available');
  evidence.checkpoints.hidden = hidden;
  evidence.checkpoints.visible = visible;

  const selectionBox = await page.locator('#document-selection-frame').boundingBox();
  assert.ok(selectionBox && selectionBox.width > 20 && selectionBox.height > 20);
  const createStart = {
    x: verticalSource.rect.x + (verticalSource.rect.width * 0.5),
    y: verticalSource.rect.y + Math.min(80, verticalSource.rect.height * 0.2),
  };
  const createTarget = {
    x: selectionBox.x + Math.min(selectionBox.width * 0.35, 160),
    y: selectionBox.y + Math.min(selectionBox.height * 0.35, 120),
  };
  await page.mouse.move(createStart.x, createStart.y);
  await page.mouse.down();
  await page.mouse.move(createTarget.x, createTarget.y, { steps: 4 });
  const createSameTurn = await readGuideState();
  assert.equal(createSameTurn.drag?.orientation, 'vertical');
  assert.ok(Number.isFinite(createSameTurn.drag?.position));
  await page.mouse.up();
  await page.waitForFunction(() => window.__figmaViewerDebug?.state?.rulerGuides?.length === 1);
  const created = await readGuideState();
  assert.equal(created.guides[0].orientation, 'vertical');
  assert.equal(created.handles.length, 1);
  assert.equal(created.handles[0].hitId, created.guides[0].id);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const addUndone = await readGuideState();
  assert.equal(addUndone.guides.length, 0);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  await page.waitForFunction(() => window.__figmaViewerDebug?.state?.rulerGuides?.length === 1);
  const addRedone = await readGuideState();
  assert.equal(addRedone.guides[0].id, created.guides[0].id);

  const moveHandle = addRedone.handles[0];
  const moveStart = {
    x: moveHandle.rect.x + (moveHandle.rect.width * 0.5),
    y: moveHandle.rect.y + Math.min(50, moveHandle.rect.height * 0.4),
  };
  await page.mouse.move(moveStart.x, moveStart.y);
  await page.mouse.down();
  await page.mouse.move(moveStart.x + 37, moveStart.y, { steps: 4 });
  const moveSameTurn = await readGuideState();
  assert.equal(moveSameTurn.drag?.guideId, created.guides[0].id);
  assert.notEqual(moveSameTurn.drag?.position, created.guides[0].position);
  await page.mouse.up();
  await page.waitForFunction((originalPosition) => (
    window.__figmaViewerDebug?.state?.rulerGuides?.length === 1
    && window.__figmaViewerDebug.state.rulerGuides[0].position !== originalPosition
  ), created.guides[0].position);
  const moved = await readGuideState();

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const moveUndone = await readGuideState();
  assert.equal(moveUndone.guides[0].position, created.guides[0].position);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  const moveRedone = await readGuideState();
  assert.equal(moveRedone.guides[0].position, moved.guides[0].position);

  const removeHandle = moveRedone.handles[0];
  const removeStart = {
    x: removeHandle.rect.x + (removeHandle.rect.width * 0.5),
    y: removeHandle.rect.y + Math.min(50, removeHandle.rect.height * 0.4),
  };
  await page.mouse.move(removeStart.x, removeStart.y);
  await page.mouse.down();
  await page.mouse.move(moveRedone.stageRect.left + 5, removeStart.y, { steps: 4 });
  const removeSameTurn = await readGuideState();
  assert.equal(removeSameTurn.drag?.guideId, created.guides[0].id);
  await page.mouse.up();
  await page.waitForFunction(() => window.__figmaViewerDebug?.state?.rulerGuides?.length === 0);
  const removed = await readGuideState();

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const removeUndone = await readGuideState();
  assert.equal(removeUndone.guides[0].position, moved.guides[0].position);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  const removeRedone = await readGuideState();
  assert.equal(removeRedone.guides.length, 0);
  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const restoredBeforeReload = await readGuideState();
  assert.equal(restoredBeforeReload.guides[0].position, moved.guides[0].position);

  const persistence = await page.evaluate((expectedGuideId) => {
    const snapshot = window.FigmaViewerApp.persistLocalSceneForTest();
    const key = window.__figmaViewerDebug.state.persistenceKey;
    const stored = JSON.parse(localStorage.getItem(key) || 'null');
    return {
      snapshot,
      storedGuide: stored?.rulerGuides?.find((guide) => guide?.id === expectedGuideId) || null,
    };
  }, created.guides[0].id);
  assert.equal(persistence.snapshot?.status, 'saved');
  assert.equal(persistence.storedGuide?.position, moved.guides[0].position);
  assert.ok(Number(persistence.snapshot?.serializedBytes) < 100_000);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForReadySelection();
  await page.waitForFunction(({ expectedGuideId, expectedPosition }) => (
    window.__figmaViewerDebug?.state?.rulerGuides?.some((guide) => (
      guide?.id === expectedGuideId && guide.position === expectedPosition
    ))
  ), {
    expectedGuideId: created.guides[0].id,
    expectedPosition: moved.guides[0].position,
  });
  const reloaded = await readGuideState();
  assert.equal(
    reloaded.guides.find((guide) => guide.id === created.guides[0].id)?.position,
    moved.guides[0].position,
  );

  evidence.checkpoints.createSameTurn = createSameTurn;
  evidence.checkpoints.created = created;
  evidence.checkpoints.addUndone = addUndone;
  evidence.checkpoints.addRedone = addRedone;
  evidence.checkpoints.moveSameTurn = moveSameTurn;
  evidence.checkpoints.moved = moved;
  evidence.checkpoints.moveUndone = moveUndone;
  evidence.checkpoints.moveRedone = moveRedone;
  evidence.checkpoints.removeSameTurn = removeSameTurn;
  evidence.checkpoints.removed = removed;
  evidence.checkpoints.removeUndone = removeUndone;
  evidence.checkpoints.removeRedone = removeRedone;
  evidence.checkpoints.restoredBeforeReload = restoredBeforeReload;
  evidence.checkpoints.persistence = persistence;
  evidence.checkpoints.reloaded = reloaded;

  await page.screenshot({
    path: new URL('local-after-ruler-guide-reload.png', evidenceDir).pathname,
  });
  assert.deepEqual(consoleErrors, []);
  await writeFile(
    new URL('local-after-ruler-guide-lifecycle.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    rulerVisibilityShortcutOk: true,
    guideCreatePhysicalOk: true,
    guideMovePhysicalOk: true,
    guideRemovePhysicalOk: true,
    guideHistoryOk: true,
    guideReloadOk: true,
    manifestPath,
    pageId,
    nodeId,
    created: created.guides[0],
    moved: moved.guides[0],
    persistence: persistence.snapshot,
    reload: reloaded.guides.find((guide) => guide.id === created.guides[0].id),
    consoleErrors,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
