#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const repoRoot = path.resolve(import.meta.dirname, '..');
const evidencePath = path.resolve(
  process.env.FIGMIG_VECTOR_POINT_EVIDENCE
    || path.join(
      repoRoot,
      'trash/figma-live-inspection/vector-point-lifecycle/current.json',
    ),
);
const manifestPath = String(
  process.env.FIGMIG_VECTOR_POINT_MANIFEST
    || '/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
);
const fixture = {
  pageId: '1002:6666',
  nodeId: '126:6461',
  groupId: '126:6458',
  initialPointIndex: 5,
};
const initialUrl = (
  `http://127.0.0.1:8123/design/?manifest=${encodeURIComponent(manifestPath)}`
  + '&audit=document-vector-point-lifecycle'
  + `&cb=${Date.now()}`
  + `#page=${fixture.pageId.replace(':', '-')}`
  + `&selection=${fixture.nodeId.replace(':', '-')}`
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
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 1,
});
await context.addInitScript(() => {
  if (!sessionStorage.getItem('document-vector-point-lifecycle-cleared')) {
    localStorage.clear();
    sessionStorage.setItem('document-vector-point-lifecycle-cleared', '1');
  }
  localStorage.setItem('figma.auth', JSON.stringify({
    access_token: 'document-vector-point-lifecycle-local-only',
    refresh_token: null,
    expires_at: Date.now() + 3_600_000,
  }));
});

const page = await context.newPage();
page.setDefaultTimeout(120_000);
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(error.message));
page.on('console', (message) => {
  if (
    message.type() === 'error'
    && !message.text().startsWith('Failed to load resource:')
  ) {
    consoleErrors.push(message.text());
  }
});

const evidence = {
  surface: 'Document vector-point editing lifecycle',
  fixture,
  manifestPath,
  initialUrl,
  screenSpaceChrome: null,
  checkpoints: [],
  consoleErrors,
};

async function waitForReadySelection() {
  await page.waitForFunction((nodeId) => (
    document.body.classList.contains('viewer-ready')
    && window.__figmaViewerDebug?.selectedNode?.()?.id === nodeId
  ), fixture.nodeId);
}

async function openVectorEditMode() {
  if (await page.locator('.document-vector-editor-root').count()) {
    return;
  }
  const trigger = page.locator('[data-design-action="toggle-vector-edit-mode"]');
  assert.equal(await trigger.count(), 1, 'Vector edit trigger must be unique');
  await trigger.click();
  await page.locator('.document-vector-editor-root').waitFor({ state: 'attached' });
}

async function installRealtimeHarness() {
  const installed = await page.evaluate(() => {
    if (!window.Y?.Doc) {
      return false;
    }
    const doc = new window.Y.Doc();
    const nodes = doc.getMap('nodes');
    const meta = doc.getMap('meta');
    const transactions = [];
    window.__documentVectorPointRealtimeAudit = {
      doc,
      nodes,
      transactions,
    };
    window.FigmaViewerRealtime = {
      nodes,
      meta,
      offlineStateRestored: false,
      isReady: () => true,
      canUndo: () => false,
      canRedo: () => false,
      transact(writer, origin = 'viewer', metadata = null) {
        doc.transact(writer, origin);
        transactions.push({
          origin,
          mutationToken: String(metadata?.mutationToken || ''),
          nodeIds: Array.from(nodes.keys()).sort(),
        });
        return true;
      },
    };
    window.dispatchEvent(new CustomEvent('figma:realtime-ready'));
    return true;
  });
  assert.equal(installed, true, 'The browser must expose the local Yjs runtime');
}

async function snapshot(label) {
  const value = await page.evaluate(({ nodeId, groupId }) => {
    const debug = window.__figmaViewerDebug;
    const node = structuredClone(debug.nodeById.get(nodeId));
    const group = structuredClone(debug.nodeById.get(groupId));
    const realtimeAudit = window.__documentVectorPointRealtimeAudit;
    const realtimeNode = realtimeAudit?.nodes?.get(nodeId);
    const realtimeGroup = realtimeAudit?.nodes?.get(groupId);
    return {
      node,
      group,
      vectorPath: node?.vectorPaths?.[0]?.svgPath || '',
      nodeBounds: [node?.x, node?.y, node?.width, node?.height],
      groupBounds: [group?.x, group?.y, group?.width, group?.height],
      vectorEditNodeId: debug.state.vectorEditNodeId || '',
      selectedPointIndices: debug.state.selectedVectorPointIndices.slice(),
      drag: debug.state.documentVectorPointDrag
        ? {
            pointerId: debug.state.documentVectorPointDrag.pointerId,
            nodeId: debug.state.documentVectorPointDrag.nodeId,
            interactionId: debug.state.documentVectorPointDrag.interactionId,
          }
        : null,
      presentation: (() => {
        try {
          return JSON.parse(
            document.documentElement.dataset.viewerImmediatePresentationAudit || 'null',
          );
        } catch (_error) {
          return null;
        }
      })(),
      history: debug.localHistoryState(),
      realtime: realtimeAudit
        ? {
            node: realtimeNode?.toJSON?.() || structuredClone(realtimeNode || null),
            group: realtimeGroup?.toJSON?.() || structuredClone(realtimeGroup || null),
            transactions: structuredClone(realtimeAudit.transactions),
          }
        : null,
    };
  }, fixture);
  evidence.checkpoints.push({
    label,
    nodeBounds: value.nodeBounds,
    groupBounds: value.groupBounds,
    vectorPath: value.vectorPath,
    vectorEditNodeId: value.vectorEditNodeId,
    selectedPointIndices: value.selectedPointIndices,
    drag: value.drag,
    presentation: value.presentation
      ? {
          event: value.presentation.event,
          interactionId: value.presentation.interactionId,
          phase: value.presentation.phase,
          source: value.presentation.source,
          kind: value.presentation.kind,
          atomic: value.presentation.atomic,
        }
      : null,
    history: value.history,
    realtime: value.realtime
      ? {
          transactionCount: value.realtime.transactions.length,
          transactionOrigins: value.realtime.transactions.map((entry) => entry.origin),
          latestNodeIds: value.realtime.transactions.at(-1)?.nodeIds || [],
        }
      : null,
  });
  return value;
}

function assertRealtimeMatches(snapshotValue) {
  assert.ok(snapshotValue.realtime, 'Realtime harness must remain bound');
  assert.deepEqual(snapshotValue.realtime.node, snapshotValue.node);
  assert.deepEqual(snapshotValue.realtime.group, snapshotValue.group);
  assert.deepEqual(
    snapshotValue.realtime.transactions.at(-1)?.nodeIds,
    [fixture.groupId, fixture.nodeId].sort(),
  );
}

async function pointHitLocator(preferredIndex = null) {
  const index = Number.isInteger(preferredIndex)
    ? preferredIndex
    : await page.evaluate(() => (
        window.__figmaViewerDebug.state.selectedVectorPointIndices[0]
      ));
  const resolvedIndex = Number.isInteger(index)
    ? index
    : fixture.initialPointIndex;
  const locator = page.locator(
    `.local-object-pen-point-hit[data-document-vector-point-index="${resolvedIndex}"]`,
  );
  assert.equal(
    await locator.count(),
    1,
    `Expected one retained hit target for vector point ${resolvedIndex}`,
  );
  return locator;
}

async function beginPointDrag(deltaX, deltaY, preferredIndex = null) {
  const locator = await pointHitLocator(preferredIndex);
  const box = await locator.boundingBox();
  assert.ok(box, 'Selected vector point must have a browser hit box');
  const point = {
    x: box.x + (box.width / 2),
    y: box.y + (box.height / 2),
  };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + deltaX, point.y + deltaY, { steps: 4 });
  await page.waitForFunction(() => (
    !!window.__figmaViewerDebug.state.documentVectorPointDrag
  ));
  return {
    point,
    current: {
      x: point.x + deltaX,
      y: point.y + deltaY,
    },
  };
}

async function finishPointDrag() {
  await page.mouse.up();
  await page.waitForFunction(() => (
    !window.__figmaViewerDebug.state.documentVectorPointDrag
  ));
}

try {
  await page.goto(initialUrl, {
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForReadySelection();
  await installRealtimeHarness();
  await openVectorEditMode();

  const initialScale = await page.evaluate(() => (
    Number(window.__figmaViewerDebug?.state?.viewport?.scale) || 1
  ));
  await page.keyboard.press('Shift+2');
  await page.waitForFunction((baselineScale) => (
    (Number(window.__figmaViewerDebug?.state?.viewport?.scale) || 0) > baselineScale * 5
  ), initialScale);
  const screenSpaceChrome = await page.evaluate((pointIndex) => {
    const painted = document.querySelector(
      `.local-object-pen-point[data-document-vector-point-index="${pointIndex}"]`,
    );
    const hit = document.querySelector(
      `.local-object-pen-point-hit[data-document-vector-point-index="${pointIndex}"]`,
    );
    const rect = (element) => {
      const box = element?.getBoundingClientRect?.();
      return box
        ? {
            x: box.x,
            y: box.y,
            width: box.width,
            height: box.height,
          }
        : null;
    };
    return {
      viewportScale: Number(window.__figmaViewerDebug?.state?.viewport?.scale) || 0,
      painted: rect(painted),
      hit: rect(hit),
      paintedRadiusWorld: Number(painted?.getAttribute?.('r')),
      hitRadiusWorld: Number(hit?.getAttribute?.('r')),
    };
  }, fixture.initialPointIndex);
  evidence.screenSpaceChrome = screenSpaceChrome;
  assert.ok(screenSpaceChrome.viewportScale > initialScale * 5);
  assert.ok(screenSpaceChrome.painted);
  assert.ok(screenSpaceChrome.hit);
  assert.ok(
    screenSpaceChrome.painted.width >= 7.5
      && screenSpaceChrome.painted.width <= 8.5
      && screenSpaceChrome.painted.height >= 7.5
      && screenSpaceChrome.painted.height <= 8.5,
    `Painted vector point must remain about 8px, got ${JSON.stringify(screenSpaceChrome.painted)}`,
  );
  assert.ok(
    screenSpaceChrome.hit.width >= 13.5
      && screenSpaceChrome.hit.width <= 14.5
      && screenSpaceChrome.hit.height >= 13.5
      && screenSpaceChrome.hit.height <= 14.5,
    `Vector point hit target must remain about 14px, got ${JSON.stringify(screenSpaceChrome.hit)}`,
  );
  await page.keyboard.press('Meta+0');
  await page.waitForFunction(() => (
    Math.abs((Number(window.__figmaViewerDebug?.state?.viewport?.scale) || 0) - 1) < 0.01
  ));

  const baseline = await snapshot('baseline');
  assert.deepEqual(baseline.history, { undo: 0, redo: 0, applying: false });
  assert.deepEqual(baseline.selectedPointIndices, []);
  assert.deepEqual(baseline.nodeBounds, [15654, 619, 11.43, 2.29]);
  assert.deepEqual(baseline.groupBounds, [15652, 619, 18.76, 30.48]);

  await beginPointDrag(-40, 10, fixture.initialPointIndex);
  const dragPreview = await snapshot('drag-preview');
  assert.notDeepEqual(dragPreview.nodeBounds, baseline.nodeBounds);
  assert.notDeepEqual(dragPreview.groupBounds, baseline.groupBounds);
  assert.ok(dragPreview.drag.interactionId);
  assert.equal(dragPreview.presentation?.interactionId, dragPreview.drag.interactionId);
  assert.equal(dragPreview.presentation?.phase, 'update');
  assert.equal(dragPreview.presentation?.source, 'canvas-vector-point');
  assertRealtimeMatches(dragPreview);
  await finishPointDrag();
  const dragged = await snapshot('drag-committed');
  assert.notEqual(dragged.vectorPath, baseline.vectorPath);
  assert.notDeepEqual(dragged.nodeBounds, baseline.nodeBounds);
  assert.notDeepEqual(dragged.groupBounds, baseline.groupBounds);
  assert.deepEqual(dragged.history, { undo: 1, redo: 0, applying: false });
  assert.ok(dragged.selectedPointIndices.length > 0);
  assert.equal(dragged.presentation?.interactionId, dragPreview.drag.interactionId);
  assert.equal(dragged.presentation?.phase, 'commit');
  assert.equal(dragged.presentation?.source, 'canvas-vector-point');
  assertRealtimeMatches(dragged);

  const pointerCancelDrag = await beginPointDrag(-24, -18);
  const pointerCancelPreview = await snapshot('pointercancel-preview');
  assert.notDeepEqual(pointerCancelPreview.nodeBounds, dragged.nodeBounds);
  assert.notEqual(pointerCancelPreview.drag.interactionId, dragPreview.drag.interactionId);
  await page.evaluate(({ pointerId, clientX, clientY }) => {
    document.dispatchEvent(new PointerEvent('pointercancel', {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: 'mouse',
      clientX,
      clientY,
    }));
  }, {
    pointerId: pointerCancelPreview.drag.pointerId,
    clientX: pointerCancelDrag.current.x,
    clientY: pointerCancelDrag.current.y,
  });
  await page.mouse.up();
  const pointerCancelled = await snapshot('pointercancel-restored');
  assert.deepEqual(pointerCancelled.node, dragged.node);
  assert.deepEqual(pointerCancelled.group, dragged.group);
  assert.deepEqual(pointerCancelled.history, dragged.history);
  assert.equal(pointerCancelled.drag, null);
  assert.equal(pointerCancelled.presentation?.interactionId, pointerCancelPreview.drag.interactionId);
  assert.equal(pointerCancelled.presentation?.phase, 'cancel');
  assertRealtimeMatches(pointerCancelled);

  await beginPointDrag(28, 16);
  const escapePreview = await snapshot('escape-preview');
  assert.notDeepEqual(escapePreview.nodeBounds, dragged.nodeBounds);
  assert.notEqual(escapePreview.drag.interactionId, pointerCancelPreview.drag.interactionId);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const escapeCancelled = await snapshot('escape-restored');
  assert.deepEqual(escapeCancelled.node, dragged.node);
  assert.deepEqual(escapeCancelled.group, dragged.group);
  assert.deepEqual(escapeCancelled.history, dragged.history);
  assert.equal(escapeCancelled.drag, null);
  assert.equal(escapeCancelled.presentation?.interactionId, escapePreview.drag.interactionId);
  assert.equal(escapeCancelled.presentation?.phase, 'cancel');
  assertRealtimeMatches(escapeCancelled);

  await page.keyboard.press('ArrowRight');
  const nudged = await snapshot('keyboard-nudged');
  assert.notEqual(nudged.vectorPath, dragged.vectorPath);
  assert.notDeepEqual(nudged.nodeBounds, dragged.nodeBounds);
  assert.notDeepEqual(nudged.groupBounds, dragged.groupBounds);
  assert.deepEqual(nudged.history, { undo: 2, redo: 0, applying: false });
  assertRealtimeMatches(nudged);

  await page.keyboard.press('Meta+z');
  const undoNudge = await snapshot('undo-nudge');
  assert.deepEqual(undoNudge.node, dragged.node);
  assert.deepEqual(undoNudge.group, dragged.group);
  assert.deepEqual(undoNudge.history, { undo: 1, redo: 1, applying: false });
  assert.equal(undoNudge.vectorEditNodeId, fixture.nodeId);
  assert.deepEqual(undoNudge.selectedPointIndices, dragged.selectedPointIndices);
  assertRealtimeMatches(undoNudge);

  await page.keyboard.press('Meta+z');
  const undoDrag = await snapshot('undo-drag');
  assert.deepEqual(undoDrag.node, baseline.node);
  assert.deepEqual(undoDrag.group, baseline.group);
  assert.deepEqual(undoDrag.history, { undo: 0, redo: 2, applying: false });
  assert.equal(undoDrag.vectorEditNodeId, fixture.nodeId);
  assert.deepEqual(undoDrag.selectedPointIndices, []);
  assertRealtimeMatches(undoDrag);

  await page.keyboard.press('Meta+Shift+z');
  const redoDrag = await snapshot('redo-drag');
  assert.deepEqual(redoDrag.node, dragged.node);
  assert.deepEqual(redoDrag.group, dragged.group);
  assert.deepEqual(redoDrag.history, { undo: 1, redo: 1, applying: false });
  assert.deepEqual(redoDrag.selectedPointIndices, dragged.selectedPointIndices);
  assertRealtimeMatches(redoDrag);

  await page.keyboard.press('Meta+Shift+z');
  const redoNudge = await snapshot('redo-nudge');
  assert.deepEqual(redoNudge.node, nudged.node);
  assert.deepEqual(redoNudge.group, nudged.group);
  assert.deepEqual(redoNudge.history, { undo: 2, redo: 0, applying: false });
  assert.deepEqual(redoNudge.selectedPointIndices, nudged.selectedPointIndices);
  assertRealtimeMatches(redoNudge);

  await page.reload({
    waitUntil: 'domcontentloaded',
    timeout: 120_000,
  });
  await waitForReadySelection();
  const reloaded = await snapshot('reload-restored');
  assert.deepEqual(reloaded.node, nudged.node);
  assert.deepEqual(reloaded.group, nudged.group);
  assert.deepEqual(reloaded.history, { undo: 2, redo: 0, applying: false });
  assert.deepEqual(reloaded.selectedPointIndices, []);
  assert.equal(reloaded.vectorEditNodeId, '');

  await page.keyboard.press('Meta+z');
  const reloadContextRestored = await snapshot('reload-undo-context-restored');
  assert.deepEqual(reloadContextRestored.node, nudged.node);
  assert.deepEqual(reloadContextRestored.group, nudged.group);
  assert.deepEqual(reloadContextRestored.history, { undo: 2, redo: 0, applying: false });
  assert.equal(reloadContextRestored.vectorEditNodeId, fixture.nodeId);
  assert.deepEqual(reloadContextRestored.selectedPointIndices, nudged.selectedPointIndices);

  await page.keyboard.press('Meta+z');
  const reloadUndoNudge = await snapshot('reload-undo-nudge');
  assert.deepEqual(reloadUndoNudge.node, dragged.node);
  assert.deepEqual(reloadUndoNudge.group, dragged.group);
  assert.deepEqual(reloadUndoNudge.history, { undo: 1, redo: 1, applying: false });
  assert.equal(reloadUndoNudge.vectorEditNodeId, fixture.nodeId);
  assert.deepEqual(reloadUndoNudge.selectedPointIndices, dragged.selectedPointIndices);

  await page.keyboard.press('Meta+Shift+z');
  const reloadRedoNudge = await snapshot('reload-redo-nudge');
  assert.deepEqual(reloadRedoNudge.node, nudged.node);
  assert.deepEqual(reloadRedoNudge.group, nudged.group);
  assert.deepEqual(reloadRedoNudge.history, { undo: 2, redo: 0, applying: false });
  assert.equal(reloadRedoNudge.vectorEditNodeId, fixture.nodeId);
  assert.deepEqual(reloadRedoNudge.selectedPointIndices, nudged.selectedPointIndices);

  assert.deepEqual(consoleErrors, []);
  evidence.status = 'passed';
} catch (error) {
  evidence.status = 'failed';
  evidence.error = error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { message: String(error) };
  throw error;
} finally {
  await fs.mkdir(path.dirname(evidencePath), { recursive: true });
  await fs.writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  await browser.close();
}

console.log(JSON.stringify({
  status: evidence.status,
  checkpoints: evidence.checkpoints.map((entry) => entry.label),
  evidencePath,
}, null, 2));
