import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CANVAS_PREFERENCE_DEFAULTS,
  CANVAS_PREFERENCE_STORAGE_KEY,
  persistCanvasPreferences,
  restoreCanvasPreferences,
} from './canvas-preferences-utils.js';

const viewerSource = readFileSync(
  new URL('../viewer-app.js', import.meta.url),
  'utf8',
);
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));

function sourceBetween(start, end, source = viewerSource) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

test('registered iOS Safe Area locks the decoded page and layout-guide fixture', () => {
  const page = iosManifest.pages.find((entry) => entry.id === '0:2');
  const safeArea = iosManifest.nodes.find((node) => node.id === '1342:22333');

  assert.equal(iosManifest.sourceFile, 'iOS 16 UI Kit for Figma (Community).fig');
  assert.deepEqual(
    {
      pageName: page?.name,
      pageBounds: page?.bounds,
      nodeName: safeArea?.name,
      nodeType: safeArea?.type,
      nodePageId: safeArea?.pageId,
      nodeBounds: [safeArea?.x, safeArea?.y, safeArea?.width, safeArea?.height],
      visible: safeArea?.visible,
      locked: safeArea?.locked,
      guideTypes: safeArea?.layoutGrids?.map((guide) => guide.type),
    },
    {
      pageName: 'Internal Only Canvas',
      pageBounds: { x: 0, y: 0, w: 26036, h: 2225 },
      nodeName: 'iOS Safe Area',
      nodeType: 'FRAME',
      nodePageId: '0:2',
      nodeBounds: [0, 0, 100, 100],
      visible: true,
      locked: false,
      guideTypes: ['COLUMNS', 'COLUMNS', 'COLUMNS', 'ROWS', 'ROWS'],
    },
  );
});

test('ruler visibility is a durable canvas preference without document history', () => {
  const storage = memoryStorage();
  const enabled = {
    ...CANVAS_PREFERENCE_DEFAULTS,
    showRulers: true,
  };
  assert.equal(persistCanvasPreferences(storage, enabled), true);
  assert.equal(
    JSON.parse(storage.getItem(CANVAS_PREFERENCE_STORAGE_KEY)).showRulers,
    true,
  );

  const restored = { ...CANVAS_PREFERENCE_DEFAULTS, showRulers: false };
  restoreCanvasPreferences(storage, restored);
  assert.equal(restored.showRulers, true);

  const toggleSource = sourceBetween(
    'function toggleRulersVisibility()',
    'function runSidebarMainItemAction(action)',
  );
  assert.match(toggleSource, /state\.showRulers = !state\.showRulers/);
  assert.match(toggleSource, /persistCanvasPreferences\(window\.localStorage, state\)/);
  assert.doesNotMatch(toggleSource, /pushLocalHistorySnapshot|persistLocalScene/);
});

test('ruler and guide coordinates share the page, inset, pan, and zoom calibration', () => {
  const inverseSource = sourceBetween(
    'function scenePointFromClient(clientX, clientY)',
    'const {',
  );
  const forwardSource = sourceBetween(
    'function rulerGuideScreenPosition(guide, bounds, scale, panX, panY, insets)',
    'function drawSceneRulerGuides(',
  );
  const sceneTransformSource = sourceBetween(
    'function updateSceneTransform(options = {})',
    'function commitSceneCameraTransformStats(',
  );

  assert.match(
    inverseSource,
    /clientX - rect\.left - insets\.left - state\.viewport\.panX\) \/ state\.viewport\.scale/,
  );
  assert.match(
    inverseSource,
    /clientY - rect\.top - insets\.top - state\.viewport\.panY\) \/ state\.viewport\.scale/,
  );
  assert.match(
    forwardSource,
    /insets\?\.left[\s\S]*panX[\s\S]*guide\.position[\s\S]*bounds\.x[\s\S]*\* scale/,
  );
  assert.match(
    forwardSource,
    /insets\?\.top[\s\S]*panY[\s\S]*guide\.position[\s\S]*bounds\.y[\s\S]*\* scale/,
  );
  assert.match(
    sceneTransformSource,
    /root\.style\.transform = `translate\(\$\{viewportPanX \+ insets\.left\}px, \$\{viewportPanY \+ insets\.top\}px\) scale\(\$\{state\.viewport\.scale\}\)`/,
  );
  assert.match(sceneTransformSource, /drawSceneChromeLayer\(\)/);
});

test('selection hierarchy outlines include ruler insets in their screen projection', () => {
  const hierarchySource = sourceBetween(
    'function drawSceneSelectionHierarchy(ctx, chromeSnapshot, stageRect, scale, panX, panY)',
    'function drawSceneConstraintGuides(',
  );

  assert.match(hierarchySource, /const insets = canvasChromeInsets\(\)/);
  assert.match(hierarchySource, /const projectedPanX = panX \+ insets\.left/);
  assert.match(hierarchySource, /const projectedPanY = panY \+ insets\.top/);
  assert.match(
    hierarchySource,
    /rectInViewportSpace\([\s\S]*entry\.worldRect[\s\S]*projectedPanX[\s\S]*projectedPanY/,
  );
  assert.match(
    hierarchySource,
    /entry\.worldQuad[\s\S]*rectInViewportSpace\([\s\S]*projectedPanX, projectedPanY/,
  );
});

test('Auto Layout canvas controls include ruler insets in every screen projection', () => {
  const controlsSource = sourceBetween(
    'function drawSceneAutoLayoutControls(ctx, chromeSnapshot, stageRect, scale, panX, panY)',
    'function drawSceneSelectionDevIcon(',
  );

  assert.match(controlsSource, /const insets = canvasChromeInsets\(\)/);
  assert.match(controlsSource, /const projectedPanX = panX \+ insets\.left/);
  assert.match(controlsSource, /const projectedPanY = panY \+ insets\.top/);
  assert.doesNotMatch(
    controlsSource,
    /rectInViewportSpace\([\s\S]*?\bpanX,\s*panY\b/,
  );
  const projections = [...controlsSource.matchAll(/rectInViewportSpace\(([\s\S]*?)\);/g)];
  assert.equal(projections.length, 6);
  projections.forEach(([, argumentsSource]) => {
    assert.match(argumentsSource, /projectedPanX[\s\S]*projectedPanY/);
  });
});

test('CPU badge, Layout guides, and gradient chrome share the ruler-aware projection', () => {
  const layoutGuideSource = sourceBetween(
    'function drawSceneLayoutGuides(ctx, chromeSnapshot, stageRect, scale, panX, panY)',
    'function drawScenePixelGrid(',
  );
  const gradientDrawSource = sourceBetween(
    'function drawSceneGradientChrome(ctx, chromeSnapshot, stageRect, scale, panX, panY)',
    'function gradientChromeViewportPoints(',
  );
  const gradientHitSource = sourceBetween(
    'function gradientChromeViewportPoints(',
    'function gradientHandleAtClientPoint(',
  );
  const chromeLayerSource = sourceBetween(
    'function drawSceneChromeLayer()',
    'function syncZoomPresentation()',
  );

  for (const source of [layoutGuideSource, gradientDrawSource]) {
    assert.match(source, /const insets = canvasChromeInsets\(\)/);
    assert.match(source, /const projectedPanX = panX \+ insets\.left/);
    assert.match(source, /const projectedPanY = panY \+ insets\.top/);
    assert.match(source, /rectInViewportSpace\([\s\S]*projectedPanX[\s\S]*projectedPanY/);
  }
  assert.match(gradientHitSource, /panX = null, panY = null/);
  assert.match(gradientHitSource, /state\.viewport\.panX \+ insets\.left/);
  assert.match(gradientHitSource, /state\.viewport\.panY \+ insets\.top/);
  assert.match(
    chromeLayerSource,
    /rectInViewportSpace\(\s*badge\.worldRect,[\s\S]*viewportPanX \+ insets\.left,[\s\S]*viewportPanY \+ insets\.top/,
  );
});

test('text parity evidence uses the same ruler-aware projection as painted scene content', () => {
  const traceSource = sourceBetween(
    'function parityTraceTextMetrics(node, sceneBounds = null, extras = {})',
    'function parityTraceTextNode(eventName, node, sceneBounds = null, extras = {})',
  );

  assert.match(traceSource, /rectInViewportSpace\(worldRect, pageBoundsValue\)/);
  assert.doesNotMatch(
    traceSource,
    /rectInViewportSpace\([^)]*state\.viewport\.panX[^)]*state\.viewport\.panY/,
  );
});

test('guide drag cancel owns Escape, pointer cancel, page switch, and window blur', () => {
  const cancelSource = sourceBetween(
    'function cancelRulerGuideDrag(event = null)',
    'function commitRulerGuideDrag(event)',
  );
  const pageSwitchSource = sourceBetween(
    'function switchToPage(pageId, options = {})',
    'function createPageCommand(options = {})',
  );
  const focusLossSource = sourceBetween(
    "document.addEventListener('keyup', updateDevModeMeasurementModifier, true);",
    "document.addEventListener('keydown', handleEditorShortcutKeydown);",
  );
  const primaryCancelSource = sourceBetween(
    'function cancelPrimaryPointerAction(event = null)',
    'function completePointerAction(event)',
  );

  assert.match(cancelSource, /state\.rulerGuideDrag = null/);
  assert.match(cancelSource, /releasePointerCaptureSafe\(el\.sceneStageContent, drag\.pointerId\)/);
  assert.doesNotMatch(cancelSource, /pushLocalHistorySnapshot|persistLocalScene|state\.rulerGuides\s*=/);
  assert.match(pageSwitchSource, /cancelRulerGuideDrag\(\)[\s\S]*state\.pageId = page\.id/);
  assert.match(
    focusLossSource,
    /window\.addEventListener\('blur', \(\) => \{[\s\S]*?cancelRulerGuideDrag\(\)/,
  );
  assert.match(primaryCancelSource, /cancelRulerGuideDrag\(event\)/);
});

test('committed ruler guides remain page-scoped, undoable, and reload-persisted', () => {
  const commitSource = sourceBetween(
    'function commitRulerGuideDrag(event)',
    'function startViewportPan(event)',
  );
  const persistenceSource = sourceBetween(
    'function persistLocalScene()',
    'function portableEditorStateForStorage()',
  );
  const restoreSource = sourceBetween(
    'function restoreLocalScene()',
    'function replaceLocalObjectsState(',
  );

  assert.match(commitSource, /pageId: drag\.pageId/);
  assert.match(commitSource, /pushLocalHistorySnapshot\(committedGuide \? 'move ruler guide' : 'remove ruler guide'\)/);
  assert.match(commitSource, /pushLocalHistorySnapshot\('add ruler guide'\)/);
  assert.match(commitSource, /persistLocalScene\(\)/);
  assert.match(persistenceSource, /rulerGuides: state\.rulerGuides/);
  assert.match(restoreSource, /state\.rulerGuides = normalizeRulerGuidesCollection\(parsed\.rulerGuides\)/);
});
