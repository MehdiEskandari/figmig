#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const manifestPath = String(process.env.FIGMIG_SNAP_MANIFEST || '').trim();
const pageId = String(process.env.FIGMIG_SNAP_PAGE || '5:54').trim();
const pixelNodeId = String(process.env.FIGMIG_PIXEL_SNAP_NODE || '128:110').trim();
const geometryNodeId = String(process.env.FIGMIG_GEOMETRY_SNAP_NODE || '1514:16467').trim();
const skipPixelCase = process.env.FIGMIG_SKIP_PIXEL === '1';
const evidenceDir = new URL(
  '../trash/figma-live-inspection/ios-canvas-snapping-audit/',
  import.meta.url,
);

assert.ok(
  manifestPath.startsWith('/jobs/') && manifestPath.endsWith('/manifest.json'),
  'set FIGMIG_SNAP_MANIFEST to the freshly converted iOS fixture manifest',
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
    access_token: 'canvas-snapping-e2e-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
  if (!sessionStorage.getItem('canvas-snapping-e2e-cleared')) {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith('figma-viewer:local-scene:')) {
        localStorage.removeItem(key);
      }
    }
    sessionStorage.setItem('canvas-snapping-e2e-cleared', '1');
  }
  localStorage.setItem('figmig.canvas-preferences.v1', JSON.stringify({
    snapToGeometry: true,
    snapToObjects: false,
    // Live Figma keeps frames/sections/components pixel-snapped even when
    // the ordinary pixel-grid preference is disabled.
    snapToPixelGrid: false,
    showDimensionsOnObjects: true,
  }));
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

function viewerUrl(nodeId, audit) {
  return (
    'http://127.0.0.1:8123/design/'
    + `?manifest=${encodeURIComponent(manifestPath)}`
    + `&audit=${encodeURIComponent(audit)}`
    + `&cb=${Date.now()}`
    + `#page=${pageId.replace(':', '-')}&selection=${nodeId.replace(':', '-')}`
  );
}

async function waitForSelection(nodeId) {
  await page.waitForFunction((selectedNodeId) => (
    window.__figmaViewerDebug?.selectedNode?.()?.id === selectedNodeId
    && !!document.querySelector('#document-selection-frame')
    && getComputedStyle(document.querySelector('#viewport')).visibility === 'visible'
  ), nodeId, { timeout: 120_000 });
}

async function readMoveState(nodeId) {
  return page.evaluate((selectedNodeId) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(selectedNodeId);
    const xInput = document.querySelector('input[aria-label="X-position"]');
    const yInput = document.querySelector('input[aria-label="Y-position"]');
    const frame = document.querySelector('#document-selection-frame');
    return {
      node: { x: node.x, y: node.y },
      scale: debug.state.viewport.scale,
      preview: debug.state.documentNodePreview
        ? {
            dx: debug.state.documentNodePreview.dx,
            dy: debug.state.documentNodePreview.dy,
          }
        : null,
      inspector: {
        x: xInput?.value || '',
        y: yInput?.value || '',
      },
      frameTransform: frame?.style.transform || '',
      snapGuides: debug.state.snapGuides || [],
      history: debug.localHistoryState?.() || null,
      selectedId: debug.selectedNode?.()?.id || '',
      activeTool: debug.state.activeTool || '',
      activeMoveTool: debug.state.activeMoveTool || '',
      nodeDrag: debug.state.nodeDrag
        ? {
            nodeId: debug.state.nodeDrag.nodeId,
            active: debug.state.nodeDrag.active,
          }
        : null,
    };
  }, nodeId);
}

async function vectorHandleRects(nodeId) {
  return page.evaluate((selectedNodeId) => (
    Array.from(document.querySelectorAll(
      `.local-object-pen-point-hit[data-document-vector-point="${selectedNodeId}"]`,
    ))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const centerX = rect.x + (rect.width * 0.5);
        const centerY = rect.y + (rect.height * 0.5);
        const hit = document.elementFromPoint(centerX, centerY);
        return {
          index: Number(element.dataset.documentVectorPointIndex),
          x: centerX,
          y: centerY,
          width: rect.width,
          height: rect.height,
          hitTag: hit?.tagName || '',
          hitPoint: hit?.getAttribute?.('data-document-vector-point') || '',
          hitPointIndex: hit?.getAttribute?.('data-document-vector-point-index') || '',
          hitClass: hit?.getAttribute?.('class') || '',
          elementsAtPoint: document.elementsFromPoint(centerX, centerY).map((candidate) => ({
            tag: candidate.tagName,
            id: candidate.id || '',
            className: typeof candidate.className === 'string'
              ? candidate.className
              : candidate.getAttribute?.('class') || '',
          })),
          pointerChain: (() => {
            const chain = [];
            let current = element;
            while (current && chain.length < 8) {
              const style = getComputedStyle(current);
              const currentRect = current.getBoundingClientRect();
              chain.push({
                tag: current.tagName,
                id: current.id || '',
                className: typeof current.className === 'string'
                  ? current.className
                  : current.getAttribute?.('class') || '',
                pointerEvents: style.pointerEvents,
                visibility: style.visibility,
                display: style.display,
                opacity: style.opacity,
                overflow: style.overflow,
                clipPath: style.clipPath,
                zIndex: style.zIndex,
                rect: {
                  x: currentRect.x,
                  y: currentRect.y,
                  width: currentRect.width,
                  height: currentRect.height,
                },
              });
              current = current.parentElement;
            }
            return chain;
          })(),
        };
      })
      .filter((entry) => Number.isInteger(entry.index))
      .sort((left, right) => left.index - right.index)
  ), nodeId);
}

async function readVectorState(nodeId) {
  return page.evaluate((selectedNodeId) => {
    const debug = window.__figmaViewerDebug;
    const node = debug.nodeById.get(selectedNodeId);
    const positionInputs = Array.from(document.querySelectorAll(
      '[data-design-action="document-vector-point-position"] '
      + 'input[aria-label="X-position"], '
      + '[data-design-action="document-vector-point-position"] '
      + 'input[aria-label="Y-position"]',
    )).map((input) => ({
      ariaLabel: input.getAttribute('aria-label') || '',
      value: input.value || '',
      action: input.closest('[data-design-action]')?.dataset.designAction || '',
      property: input.closest('[data-design-property]')?.dataset.designProperty || '',
      visible: !!(input.offsetWidth || input.offsetHeight || input.getClientRects().length),
    }));
    const xInput = positionInputs.find((input) => (
      input.ariaLabel === 'X-position'
      && input.action === 'document-vector-point-position'
      && input.visible
    ));
    const yInput = positionInputs.find((input) => (
      input.ariaLabel === 'Y-position'
      && input.action === 'document-vector-point-position'
      && input.visible
    ));
    return {
      node: {
        x: Number(node?.x) || 0,
        y: Number(node?.y) || 0,
      },
      path: String(node?.vectorPaths?.[0]?.svgPath || ''),
      inspector: {
        x: xInput?.value || '',
        y: yInput?.value || '',
      },
      positionInputs,
      snapGuides: debug.state.snapGuides || [],
      drag: debug.state.documentVectorPointDrag
        ? {
            nodeId: debug.state.documentVectorPointDrag.nodeId,
            pointIndices: debug.state.documentVectorPointDrag.pointIndices,
          }
        : null,
      history: debug.localHistoryState?.() || null,
    };
  }, nodeId);
}

const evidence = {
  manifestPath,
  pageId,
  pixelNodeId,
  geometryNodeId,
  pixel: null,
  geometry: null,
  consoleErrors,
};

try {
  if (!skipPixelCase) {
    await page.goto(viewerUrl(pixelNodeId, 'pixel-snap-physical'), {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await waitForSelection(pixelNodeId);
  await page.keyboard.press('Shift+2');
  await page.waitForTimeout(350);

  const selectionFrame = page.locator('#document-selection-frame');
  const box = await selectionFrame.boundingBox();
  assert.ok(box && box.width > 10 && box.height > 10, 'selected pixel-snap node must be visible');
  const before = await readMoveState(pixelNodeId);
  const rawWorldDelta = { x: 5.2, y: 3.3 };
  const start = {
    x: box.x + Math.min(14, box.width * 0.12),
    y: box.y + Math.min(14, box.height * 0.12),
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(
    start.x + (rawWorldDelta.x * before.scale),
    start.y + (rawWorldDelta.y * before.scale),
    { steps: 3 },
  );
  const sameTurn = await readMoveState(pixelNodeId);
  assert.ok(
    sameTurn.preview,
    `pointer move must publish a document preview: ${JSON.stringify(sameTurn)}`,
  );
  assert.equal(before.node.x + sameTurn.preview.dx, Math.round(before.node.x + sameTurn.preview.dx));
  assert.equal(before.node.y + sameTurn.preview.dy, Math.round(before.node.y + sameTurn.preview.dy));
  assert.equal(
    Number(sameTurn.inspector.x),
    Number(before.inspector.x) + sameTurn.preview.dx,
  );
  assert.equal(
    Number(sameTurn.inspector.y),
    Number(before.inspector.y) + sameTurn.preview.dy,
  );

  await page.mouse.up();
  await page.waitForTimeout(120);
  const committed = await readMoveState(pixelNodeId);
  assert.equal(committed.node.x, Math.round(committed.node.x));
  assert.equal(committed.node.y, Math.round(committed.node.y));

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const undone = await readMoveState(pixelNodeId);
  assert.deepEqual(undone.node, before.node);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  const redone = await readMoveState(pixelNodeId);
  assert.deepEqual(redone.node, committed.node);

  const persistence = await page.evaluate((selectedNodeId) => {
    const snapshot = window.FigmaViewerApp.persistLocalSceneForTest();
    const key = window.__figmaViewerDebug.state.persistenceKey;
    const stored = JSON.parse(localStorage.getItem(key) || 'null');
    const updated = stored?.documentState?.updatedNodes?.find((node) => node?.id === selectedNodeId);
    return {
      snapshot,
      storedNode: updated ? { x: updated.x, y: updated.y } : null,
    };
  }, pixelNodeId);
  assert.deepEqual(persistence.storedNode, committed.node);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForSelection(pixelNodeId);
  const reloaded = await readMoveState(pixelNodeId);
  assert.deepEqual(reloaded.node, committed.node);

  evidence.pixel = {
    url: page.url(),
    rawWorldDelta,
    before,
    sameTurn,
    committed,
    undone,
    redone,
    persistence,
    reloaded,
  };
    await page.screenshot({
      path: new URL('local-after-pixel-snap-reload.png', evidenceDir).pathname,
    });
  }

  if (!skipPixelCase) {
    await page.evaluate(() => {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith('figma-viewer:local-scene:')) {
          localStorage.removeItem(key);
        }
      }
      localStorage.setItem('figmig.canvas-preferences.v1', JSON.stringify({
        snapToGeometry: true,
        snapToObjects: false,
        snapToPixelGrid: false,
        showDimensionsOnObjects: true,
      }));
    });
  }
  await page.goto(viewerUrl(geometryNodeId, 'geometry-snap-physical'), {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  await waitForSelection(geometryNodeId);
  await page.keyboard.press('Shift+2');
  assert.equal(
    await page.locator('.document-vector-editor-root').count(),
    0,
    'normal vector selection must not publish an interactive vector-editor carrier',
  );
  await page.keyboard.press('Enter');
  await page.waitForFunction((selectedNodeId) => (
    document.querySelectorAll(`[data-document-vector-point="${selectedNodeId}"]`).length >= 4
  ), geometryNodeId, { timeout: 60_000 });

  const geometryBefore = await readVectorState(geometryNodeId);
  const initialHandles = await vectorHandleRects(geometryNodeId);
  const originHandle = initialHandles.find((handle) => handle.index === 0);
  const targetHandle = initialHandles.find((handle) => handle.index === 2);
  assert.ok(originHandle && targetHandle, 'geometry fixture must expose rectangular anchors 0 and 2');

  await page.mouse.move(originHandle.x, originHandle.y);
  await page.mouse.down();
  await page.mouse.move(targetHandle.x - 2, targetHandle.y - 2, { steps: 3 });
  const geometrySameTurn = await readVectorState(geometryNodeId);
  assert.equal(
    geometrySameTurn.drag?.nodeId,
    geometryNodeId,
    `geometry anchor pointerdown missed: ${JSON.stringify(initialHandles)}`,
  );
  assert.equal(
    geometrySameTurn.snapGuides.length,
    2,
    `geometry snap guides must publish in the same turn: ${JSON.stringify(geometrySameTurn)}`,
  );
  const geometryXGuide = geometrySameTurn.snapGuides.find((guide) => guide.axis === 'x');
  const geometryYGuide = geometrySameTurn.snapGuides.find((guide) => guide.axis === 'y');
  assert.equal(
    Number(geometrySameTurn.inspector.x),
    geometryXGuide?.value,
    `geometry X must publish in the same turn: ${JSON.stringify(geometrySameTurn)}`,
  );
  assert.equal(
    Number(geometrySameTurn.inspector.y),
    geometryYGuide?.value,
    `geometry Y must publish in the same turn: ${JSON.stringify(geometrySameTurn)}`,
  );
  await page.mouse.up();
  const geometryCommitted = await readVectorState(geometryNodeId);
  assert.notEqual(geometryCommitted.path, geometryBefore.path);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const geometryUndone = await readVectorState(geometryNodeId);
  assert.equal(geometryUndone.path, geometryBefore.path);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  const geometryRedone = await readVectorState(geometryNodeId);
  assert.equal(geometryRedone.path, geometryCommitted.path);
  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());

  const controlHandles = await vectorHandleRects(geometryNodeId);
  const controlOrigin = controlHandles.find((handle) => handle.index === 0);
  const controlTarget = controlHandles.find((handle) => handle.index === 2);
  assert.ok(controlOrigin && controlTarget, 'geometry handles must survive undo');
  await page.mouse.move(controlOrigin.x, controlOrigin.y);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(controlTarget.x - 2, controlTarget.y - 2, { steps: 3 });
  const controlSameTurn = await readVectorState(geometryNodeId);
  assert.equal(controlSameTurn.drag?.nodeId, geometryNodeId);
  assert.deepEqual(controlSameTurn.snapGuides, []);
  assert.notEqual(Number(controlSameTurn.inspector.x), geometryXGuide?.value);
  assert.notEqual(Number(controlSameTurn.inspector.y), geometryYGuide?.value);
  await page.mouse.up();
  await page.keyboard.up('Control');
  const controlCommitted = await readVectorState(geometryNodeId);
  assert.notEqual(controlCommitted.path, geometryBefore.path);
  assert.notEqual(controlCommitted.path, geometryCommitted.path);

  await page.evaluate(() => window.__figmaViewerDebug.undoLocalHistory());
  const controlUndone = await readVectorState(geometryNodeId);
  assert.equal(controlUndone.path, geometryBefore.path);
  await page.evaluate(() => window.__figmaViewerDebug.redoLocalHistory());
  const controlRedone = await readVectorState(geometryNodeId);
  assert.equal(controlRedone.path, controlCommitted.path);
  const controlPersistence = await page.evaluate((selectedNodeId) => {
    const snapshot = window.FigmaViewerApp.persistLocalSceneForTest();
    const key = window.__figmaViewerDebug.state.persistenceKey;
    const stored = JSON.parse(localStorage.getItem(key) || 'null');
    const updated = stored?.documentState?.updatedNodes?.find((node) => node?.id === selectedNodeId);
    const state = window.__figmaViewerDebug.state;
    const stateSizes = Object.fromEntries([
      'comments',
      'localObjects',
      'rulerGuides',
      'motionKeyframes',
      'motionValuesByNode',
    ].map((field) => [field, JSON.stringify(state[field] ?? null).length]));
    return {
      snapshot,
      storedPath: String(updated?.vectorPaths?.[0]?.svgPath || ''),
      storedPayloadBytes: JSON.stringify(stored).length,
      currentNodeBytes: JSON.stringify(window.__figmaViewerDebug.nodeById.get(selectedNodeId)).length,
      stateSizes,
      storageEntries: Array.from({ length: localStorage.length }, (_value, index) => {
        const entryKey = localStorage.key(index);
        return {
          key: entryKey,
          bytes: String(localStorage.getItem(entryKey) || '').length,
        };
      }),
    };
  }, geometryNodeId);
  assert.equal(
    controlPersistence.storedPath,
    controlCommitted.path,
    `Control path must be durable before reload: ${JSON.stringify(controlPersistence)}`,
  );
  assert.ok(
    Number(controlPersistence.snapshot?.serializedBytes) < 100_000,
    `Control persistence must stay bounded: ${JSON.stringify(controlPersistence.snapshot)}`,
  );
  assert.deepEqual(
    controlPersistence.snapshot?.documentRecords?.map((record) => record.id),
    [geometryNodeId],
    `Control persistence must contain only the edited vector: ${JSON.stringify(controlPersistence.snapshot)}`,
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForSelection(geometryNodeId);
  await page.waitForFunction(({ selectedNodeId, expectedPath }) => (
    String(
      window.__figmaViewerDebug?.nodeById
        ?.get(selectedNodeId)
        ?.vectorPaths?.[0]?.svgPath || '',
    ) === expectedPath
  ), {
    selectedNodeId: geometryNodeId,
    expectedPath: controlCommitted.path,
  }, { timeout: 60_000 });
  const controlReloaded = await readVectorState(geometryNodeId);
  assert.equal(controlReloaded.path, controlCommitted.path);

  evidence.geometry = {
    url: page.url(),
    initialHandles,
    before: geometryBefore,
    sameTurn: geometrySameTurn,
    committed: geometryCommitted,
    undone: geometryUndone,
    redone: geometryRedone,
    controlSameTurn,
    controlCommitted,
    controlUndone,
    controlRedone,
    controlPersistence,
    controlReloaded,
  };
  await page.screenshot({
    path: new URL('local-after-geometry-control-reload.png', evidenceDir).pathname,
  });
  assert.deepEqual(consoleErrors, []);
  await writeFile(
    new URL('local-after-canvas-snapping-lifecycle.json', evidenceDir),
    `${JSON.stringify(evidence, null, 2)}\n`,
  );
  console.log(JSON.stringify({
    pixelSnapPhysicalGestureOk: skipPixelCase ? 'skipped' : true,
    geometrySnapPhysicalGestureOk: true,
    controlTemporaryOverrideOk: true,
    manifestPath,
    pageId,
    pixelNodeId,
    before: evidence.pixel?.before?.node || null,
    sameTurn: evidence.pixel
      ? {
          preview: evidence.pixel.sameTurn.preview,
          inspector: evidence.pixel.sameTurn.inspector,
        }
      : null,
    committed: evidence.pixel?.committed?.node || null,
    undo: evidence.pixel?.undone?.node || null,
    redo: evidence.pixel?.redone?.node || null,
    reload: evidence.pixel?.reloaded?.node || null,
    persistenceStatus: evidence.pixel?.persistence?.snapshot?.status || '',
    geometrySameTurn: {
      inspector: geometrySameTurn.inspector,
      guides: geometrySameTurn.snapGuides,
    },
    controlSameTurn: {
      inspector: controlSameTurn.inspector,
      guides: controlSameTurn.snapGuides,
    },
    geometryUndoRedoReload: {
      undoRestored: geometryUndone.path === geometryBefore.path,
      redoRestored: geometryRedone.path === geometryCommitted.path,
      controlReloaded: controlReloaded.path === controlCommitted.path,
    },
    consoleErrors,
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
