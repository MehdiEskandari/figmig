import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  handleCodeFromName,
  handleNameFromCode,
  resizeRectWithHandle,
  selectionHandleCodeForViewportPoint,
  selectionHandleEntries,
} from '../engine-host/camera.js';
import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/0d494ba2ea1f/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const page = manifest.pages.find((entry) => entry.id === '0:1');
const wideTopBoundary = nodeById.get('22:408');
const thinMoviePic = nodeById.get('1:3');
const bounds = page.bounds;

function rectForNode(node) {
  return {
    x: Number(node.x),
    y: Number(node.y),
    w: Number(node.width),
    h: Number(node.height),
  };
}

function viewportPointForHandle(node, handle, camera) {
  const [, worldX, worldY] = selectionHandleEntries(rectForNode(node))
    .find(([code]) => handleNameFromCode(code) === handle);
  return {
    x: ((worldX - bounds.x) * camera.zoom) + camera.panX,
    y: ((worldY - bounds.y) * camera.zoom) + camera.panY,
    worldX,
    worldY,
  };
}

function resolvedHandle(node, handle, camera) {
  const point = viewportPointForHandle(node, handle, camera);
  return handleNameFromCode(selectionHandleCodeForViewportPoint(
    camera,
    rectForNode(node),
    true,
    point.x,
    point.y,
    6,
    bounds,
    'all',
  ));
}

test('real DUXFLIX boundary fixtures retain exact handle identity at far-out zoom', () => {
  assert.deepEqual(
    {
      file: manifest.sourceFile,
      page: page.name,
      wide: [wideTopBoundary.id, wideTopBoundary.name, wideTopBoundary.width, wideTopBoundary.height],
      thin: [thinMoviePic.id, thinMoviePic.name, thinMoviePic.width, thinMoviePic.height],
    },
    {
      file: 'DUXFLIX.fig',
      page: 'Page 1',
      wide: ['22:408', 'Rectangle 29', 1945, 168],
      thin: ['1:3', 'Movie Pic', 178.13, 223.44],
    },
  );

  const cases = [
    [wideTopBoundary, 0.02, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']],
    [thinMoviePic, 0.02, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']],
    [wideTopBoundary, 4, ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']],
  ];
  for (const [node, zoom, handles] of cases) {
    const camera = { zoom, panX: 540, panY: 360 };
    for (const handle of handles) {
      assert.equal(
        resolvedHandle(node, handle, camera),
        handle,
        `${node.id} ${handle} at ${zoom * 100}%`,
      );
    }
  }
});

test('bottom-corner drags mutate only their intended top-left anchored boundaries', () => {
  const camera = { zoom: 0.02, panX: 540, panY: 360 };
  const source = rectForNode(wideTopBoundary);
  for (const [handle, clientDx] of [['sw', -12], ['se', 12]]) {
    const down = viewportPointForHandle(wideTopBoundary, handle, camera);
    const actualHandle = resolvedHandle(wideTopBoundary, handle, camera);
    const resized = resizeRectWithHandle(
      source,
      handleCodeFromName(actualHandle),
      down.worldX + (clientDx / camera.zoom),
      down.worldY + (12 / camera.zoom),
    );

    assert.equal(actualHandle, handle);
    assert.equal(resized.y, source.y, `${handle} must keep the top boundary`);
    assert.equal(resized.height, source.h + (12 / camera.zoom), `${handle} must move the bottom boundary`);
    if (handle === 'se') {
      assert.equal(resized.x, source.x);
    } else {
      assert.equal(resized.x, source.x + (clientDx / camera.zoom));
    }
  }
});

test('commit, cancel, undo, redo, and reload keep one resize geometry across all surfaces', () => {
  const source = structuredClone(wideTopBoundary);
  const resizedRect = resizeRectWithHandle(
    rectForNode(source),
    handleCodeFromName('se'),
    source.x + source.width + 400,
    source.y + source.height + 300,
  );
  const resized = {
    ...source,
    x: resizedRect.x,
    y: resizedRect.y,
    width: resizedRect.width,
    height: resizedRect.height,
  };
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const presentation = createImmediateLocalPresentation();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.interactionId,
        snapshot.phase,
        snapshot.record.x,
        snapshot.record.y,
        snapshot.record.width,
        snapshot.record.height,
      ]);
      return true;
    });
  }

  const committedInteraction = 'document-native-resize:22:408:17';
  for (const entry of [
    { interactionId: committedInteraction, phase: 'start', previousRecord: source, record: source },
    { interactionId: committedInteraction, phase: 'update', previousRecord: source, record: resized },
    { interactionId: committedInteraction, phase: 'commit', previousRecord: resized, record: resized },
    { interactionId: `${committedInteraction}:undo`, phase: 'undo', previousRecord: resized, record: source },
    { interactionId: `${committedInteraction}:redo`, phase: 'redo', previousRecord: source, record: resized },
  ]) {
    assert.equal(presentation.publish({
      owner: 'document',
      targetId: source.id,
      source: 'canvas-native-resize',
      kind: 'geometry',
      ...entry,
    }).atomic, true);
  }

  const cancelledInteraction = 'document-native-resize:22:408:18';
  let lastCancelledPublication = null;
  for (const entry of [
    { phase: 'start', previousRecord: source, record: source },
    { phase: 'update', previousRecord: source, record: resized },
    { phase: 'cancel', previousRecord: resized, record: source },
  ]) {
    lastCancelledPublication = presentation.publish({
      owner: 'document',
      targetId: source.id,
      source: 'canvas-native-resize',
      kind: 'geometry',
      interactionId: cancelledInteraction,
      ...entry,
    });
    assert.equal(lastCancelledPublication.atomic, true);
  }
  assert.equal(presentation.publish({
    owner: 'document',
    targetId: source.id,
    source: 'canvas-native-resize',
    kind: 'geometry',
    interactionId: cancelledInteraction,
    phase: 'update',
    previousRecord: source,
    record: resized,
  }), lastCancelledPublication);
  assert.equal(presentation.getInstrumentation().suppressedCount, 1);

  const reloaded = JSON.parse(JSON.stringify(resized));
  assert.deepEqual(
    [reloaded.x, reloaded.y, reloaded.width, reloaded.height],
    [source.x, source.y, source.width + 400, source.height + 300],
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(
      deliveries.get(surface).map((entry) => entry.slice(1)),
      [
        ['start', source.x, source.y, source.width, source.height],
        ['update', resized.x, resized.y, resized.width, resized.height],
        ['commit', resized.x, resized.y, resized.width, resized.height],
        ['undo', source.x, source.y, source.width, source.height],
        ['redo', resized.x, resized.y, resized.width, resized.height],
        ['start', source.x, source.y, source.width, source.height],
        ['update', resized.x, resized.y, resized.width, resized.height],
        ['cancel', source.x, source.y, source.width, source.height],
      ],
      surface,
    );
  }
});

test('viewer locks the resolved handle at pointerdown and camera preservation is origin-gated', () => {
  const startResize = viewerSource.slice(
    viewerSource.indexOf('function startNodeResize(handle, event)'),
    viewerSource.indexOf('function cancelNodeResize(event = null)'),
  );
  const updateResize = viewerSource.slice(
    viewerSource.indexOf('function updateNodeResize(event)'),
    viewerSource.indexOf('function finishNodeResize(event)'),
  );
  const preserveCamera = viewerSource.slice(
    viewerSource.indexOf('function preserveViewportAfterBoundsOriginShift('),
    viewerSource.indexOf('function nodeRenderableWorldRect('),
  );

  assert.match(startResize, /state\.nodeResize = \{[\s\S]*?\n\s*handle,/);
  assert.match(updateResize, /resizeNodeRecord\([\s\S]*?state\.nodeResize\.handle/);
  assert.doesNotMatch(updateResize, /selectionHandleAtClientPoint/);
  assert.match(updateResize, /if \(previousSceneBounds && nextSceneBounds && !sceneBoundsMatch\(/);
  assert.match(preserveCamera, /const dx = .*nextBounds\.x.*previousBounds\.x/);
  assert.match(preserveCamera, /const dy = .*nextBounds\.y.*previousBounds\.y/);
  assert.match(preserveCamera, /if \(Math\.abs\(dx\) <= 0\.001 && Math\.abs\(dy\) <= 0\.001\) \{\s*return false;/);
});

test('native creation preserves the viewport when the new page bounds move its origin', () => {
  const insertion = viewerSource.slice(
    viewerSource.indexOf('function insertNativeDocumentNode(nextNode, options = {})'),
    viewerSource.indexOf('function nativeVectorPathRecord('),
  );

  assert.match(insertion, /const previousSceneBounds = page\?\.id === nextNode\.pageId[\s\S]*?pageBounds\(page\)/);
  assert.match(insertion, /const nextSceneBounds = previousSceneBounds \? pageBounds\(page\) : null;/);
  assert.match(insertion, /!sceneBoundsMatch\(previousSceneBounds, nextSceneBounds\)/);
  assert.match(insertion, /preserveViewportAfterBoundsOriginShift\(previousSceneBounds, nextSceneBounds\)/);
  assert.match(insertion, /syncSceneStageDomBounds\(page, sceneDomBounds\(page\)\)/);
  assert.match(insertion, /syncSceneRootTransformStyle\(\)/);
  assert.match(insertion, /syncSceneSnapshotBoundsForPageBounds\(/);
});

test('native creation marks its undo snapshot as structural before altering the Layer tree', () => {
  const insertion = viewerSource.slice(
    viewerSource.indexOf('function insertNativeDocumentNode(nextNode, options = {})'),
    viewerSource.indexOf('function nativeVectorPathRecord('),
  );

  assert.match(
    insertion,
    /pushLocalHistorySnapshot\(options\.historyLabel \|\| `create \$\{String\(nextNode\.type \|\| 'node'\)\.toLowerCase\(\)\}`, \{\s*historyDomain: options\.historyDomain \|\| 'layers-structure',/,
  );
});

test('full-history restore refreshes the Layers panel after a page tree change', () => {
  const restore = viewerSource.slice(
    viewerSource.indexOf('function restoreLocalHistorySnapshot(snapshot)'),
    viewerSource.indexOf('function undoLocalHistory()'),
  );

  assert.match(
    restore,
    /previousHistoryPageId !== state\.pageId[\s\S]*?previousHistoryPagesSignature !== persistenceSignature\(data\.pages \|\| \[\]\)[\s\S]*?renderSidebar\(\);[\s\S]*?renderSidebarPanel\(\);/,
  );
});

test('ordinary rectangle-like selection chrome keeps Figma-style invisible side resize targets', () => {
  const resizeMarkup = viewerSource.slice(
    viewerSource.indexOf('function localResizeHandlesMarkup(item)'),
    viewerSource.indexOf('function localObjectSupportsRadiusHandles(item)'),
  );

  for (const handle of ['n', 'e', 's', 'w']) {
    assert.match(
      resizeMarkup,
      new RegExp(`local-resize-handle--side\\$\\{passiveClass\\}\\" data-local-handle=\\"${handle}\\"`),
      `side ${handle} must be a first-class resize target`,
    );
  }
  assert.match(
    resizeMarkup,
    /transformedResizeCursor\('e', cursorRotation\)/,
    'the side target retains the transformed directional cursor',
  );
  const nativeResizeMarkup = viewerSource.slice(
    viewerSource.indexOf('function documentResizeHandlesMarkup('),
    viewerSource.indexOf('function documentTextPathControlsMarkup('),
  );
  for (const handle of ['n', 'e', 's', 'w']) {
    assert.match(nativeResizeMarkup, new RegExp(`local-resize-handle--side" data-document-handle="${handle}"`));
  }
});

test('overlapping DOM resize targets resolve from pointer geometry rather than paint order', () => {
  const chromePointerDown = viewerSource.slice(
    viewerSource.indexOf('function handleDocumentChromePointerDown(event)'),
    viewerSource.indexOf("el.sceneStageContent?.addEventListener('pointerdown'"),
  );

  assert.match(
    chromePointerDown,
    /const resolvedHandle = selectionHandleAtClientPoint\(event\.clientX, event\.clientY\)\s*\|\| \(isFigmaNativeLineNode\(selectedNode\(\)\) \? documentHandleEl\.dataset\.documentHandle : null\);/,
  );
  assert.match(chromePointerDown, /startNodeResize\(resolvedHandle, event\)/);
});
