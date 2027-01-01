import { existsSync as hasFixture } from 'node:fs';
const missingFixture = !hasFixture(new URL('../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json', import.meta.url)) && 'Optional local design not imported';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement, renderToStaticMarkup, InspectorFrameZoomSlot } from '../inspector-frame-test-support.mjs';
import { createZoomMenuUtils } from './zoom-menu-utils.js';
function harness() {
  const calls = [], state = { showPixelGrid: true, pixelPreviewMode: '1x' }; let engine;
  const utils = createZoomMenuUtils({ state, currentZoomPercent: () => 125,
    closeProfileMenu: () => calls.push('profile'), closePrototypeViewMenu: () => calls.push('prototype'),
    sceneStageCenter: () => ({ x: 320, y: 240 }), zoomAt: (...args) => calls.push(['zoomAt', ...args]),
    setZoomPercent: (...args) => calls.push(['setPercent', ...args]), runSidebarMainItemAction: action => calls.push(['action', action]),
    renderCanvas: fit => calls.push(['render', fit]), dispatchMultiplayerCursorViewportChange: () => calls.push('cursors'),
    editorUi: { connectViewOptions: value => { engine = value; }, publishViewOptions: () => calls.push('publish'), closeViewOptions: options => calls.push(['close', options]) },
  });
  return { calls, state, engine, utils };
}
test('engine snapshot reports the authoritative camera and display flags without menu state', () => {
  const h = harness(), snapshot = h.engine.snapshot();
  assert.equal(snapshot.percent, 125); assert.equal(snapshot.pixelPreview, '1x');
  assert.equal(snapshot.toggles['pixel-grid'], true); assert.equal(snapshot.toggles.rulers, false);
  assert.equal(Object.keys(snapshot.toggles).length, 10);
  h.state.pixelPreviewMode = 'unknown'; assert.equal(h.engine.snapshot().pixelPreview, 'disabled');
  h.engine.closeOtherMenus(); h.utils.renderZoomMenu(); h.utils.closeZoomMenu({ focusTrigger: true });
  assert.deepEqual(h.calls, ['profile', 'prototype', 'publish', ['close', { focusTrigger: true }]]);
});
test('zoom controls retain the camera center and deferred scene refresh policy', () => {
  const h = harness(); h.engine.zoom('zoom-in'); h.engine.zoom('zoom-out'); h.engine.zoom('zoom-200'); h.engine.setPercent(12.5);
  assert.deepEqual(h.calls, [
    ['zoomAt', 320, 240, 1.15, { deferSceneRefresh: true, sceneRefreshDelayMs: 180 }],
    ['zoomAt', 320, 240, .87, { deferSceneRefresh: true, sceneRefreshDelayMs: 180 }],
    ['setPercent', 200, 320, 240], ['setPercent', 12.5, 320, 240],
  ]);
});
test('view toggles use established engine commands and do not introduce a second document state owner', () => {
  const h = harness();
  for (const option of ['pixel-grid', 'snap-pixel-grid', 'rulers', 'property-labels', 'comments', 'show-outlines', 'outlines-hidden-layers', 'outlines-object-bounds']) h.engine.toggle(option);
  assert.deepEqual(h.calls.map(c => c[1]), ['view.toggle-pixel-grid', 'preferences.toggle-snap-pixel-grid', 'view.toggle-rulers', 'view.toggle-property-labels', 'view.toggle-comments', 'view.outline-show', 'view.outline-hidden-layers', 'view.outline-object-bounds']);
  h.engine.toggle('layout-guides'); assert.equal(h.state.showLayoutGuides, true); assert.deepEqual(h.calls.at(-1), ['render', false]);
  h.engine.toggle('multiplayer-cursors'); assert.equal(h.state.showMultiplayerCursors, true); assert.equal(h.calls.at(-1), 'cursors');
  h.engine.preview('2x'); assert.equal(h.state.pixelPreviewMode, '2x'); h.engine.preview('invalid'); assert.equal(h.state.pixelPreviewMode, '2x');
});
test('React owns the accessible percentage label and engine camera publication has no DOM writer', () => {
  const component = readFileSync(new URL('../src/components/organisms/ViewOptionsMenu.tsx', import.meta.url), 'utf8');
  const viewer = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(component, /id="zoom-value">\{state.snapshot.percent\}%/);
  assert.match(component, /aria-labelledby="inspector-zoom-trigger"/);
  assert.doesNotMatch(component.slice(component.indexOf('<Button'), component.indexOf('</Button>')), /aria-label=/);
  const publication = viewer.match(/function syncZoomPresentation\(\) \{([^}]+)\}/)?.[1] || '';
  assert.match(publication, /renderZoomMenu\(\);/);
  assert.doesNotMatch(publication, /textContent|innerHTML|setAttribute/);
  assert.doesNotMatch(viewer, /el\.zoomValue|el\.zoomMenu\?\.addEventListener/);
  const zoomSlot = renderToStaticMarkup(createElement(InspectorFrameZoomSlot));
  assert.equal((zoomSlot.match(/id="editor-view-options-root"/g) || []).length, 1);
  assert.equal((zoomSlot.match(/id="inspector-zoom-tabs-slot"/g) || []).length, 1);
  assert.doesNotMatch(index, /id="(?:editor-view-options-root|inspector-zoom-tabs-slot)"/);
  assert.ok(index.indexOf('react-dist/editor-react.js') < index.indexOf('type="module" src="./viewer-app.js'));
  assert.match(index, /class="canvas-command-toast" id="canvas-command-toast" role="alert" hidden/);
  for (const message of ['Zoom to 100%', 'Zoom to fit', 'Zoom to selection']) assert.ok(viewer.includes(`flashCanvasCommandToast('${message}', 2200)`));
});
test('iOS zoom dropdown and Shift-1 share the canonical full-page fit command', { skip: missingFixture }, () => {
  const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const iosManifest = JSON.parse(readFileSync(
    new URL(
      '../../converter_app/jobs/30e2eb6936be4fc99413837db6a934d2/manifest.json',
      import.meta.url,
    ),
    'utf8',
  ));
  const page = iosManifest.pages.find((entry) => entry.id === '0:1');
  const selected = iosManifest.nodes.find((entry) => entry.id === '1:20245');
  const selectedRoot = iosManifest.nodes.find((entry) => entry.id === '1:20235');
  assert.deepEqual(
    [
      page?.name,
      page?.nodeCount,
      page?.bounds,
      selected?.name,
      selected?.pageId,
      selectedRoot?.name,
      selectedRoot?.parentId,
      selectedRoot?.width,
      selectedRoot?.height,
    ],
    [
      'Page 1',
      503,
      { x: 0, y: 0, w: 4539, h: 2570 },
      'Metric item',
      '0:1',
      'Patient View-Home, Daily Tracker',
      '0:1',
      390,
      1085,
    ],
    'fixture must keep a selected branch whose bounds differ materially from the full page',
  );

  const h = harness(); h.engine.zoom('zoom-fit');
  assert.deepEqual(h.calls, [['action', 'view.zoom-fit']]);
  assert.match(
    viewerSource,
    /case 'view\.zoom-fit':\s*renderCanvas\(true, \{ fitFullPage: true \}\);/,
  );
  assert.match(
    viewerSource,
    /event\.shiftKey && code === 'Digit1'\) return 'view\.zoom-fit';/,
  );
  const viewportCommands = viewerSource.slice(
    viewerSource.indexOf("case 'view.zoom-in':"),
    viewerSource.indexOf("case 'clipboard.paste-over-selection':"),
  );
  assert.doesNotMatch(viewportCommands, /pushLocalHistorySnapshot|syncNodeRecord|persistLocalScene/);
  assert.match(viewportCommands, /case 'view\.zoom-selection':[\s\S]*selectedInspectorSelectionModel\(\)/);
  assert.match(viewportCommands, /selectionVisibleWorldBounds\(/);
});
