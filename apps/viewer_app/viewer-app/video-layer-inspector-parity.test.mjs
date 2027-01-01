import { renderHeader } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { figmaIconMarkup } from './figma-icon-markup.js';
import { createPositionTestPresentation, renderPositionSnapshot } from '../inspector/inspector-position-react-test-support.mjs';
import { layerRow, renderLayersRows, renderLayerControls } from './layers-test-support.mjs';
import { toolbarHarness } from './quick-toolbar-test-support.mjs';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.join(here, '..', 'viewer-app.js'), 'utf8');
const viewerCss = fs.readFileSync(path.join(here, '..', 'viewer.css'), 'utf8');


function sourceBetween(start, end) {
  const declaration = /^function\s+([A-Za-z_$][\w$]*)\(/.exec(start);
  if (declaration) return viewerFunctionSource(viewerSource, declaration[1]);
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source start: ${start}`);
  assert.ok(endIndex > startIndex, `missing source end: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

test('migrated Layers preserves captured video, directly hidden and inherited SVG paths', () => {
  const row = layerRow('video', { glyph: { kind: 'static', key: 'video' }, directlyHidden: true, visibility: 'hidden-direct' });
  const markup = renderLayersRows([row]);
  assert.match(markup, /M4\.5 4h7/);
  assert.match(markup, /M9\.5 8l-\.972\.583/);
  assert.match(markup, /data-testid="hidden-icon"/);
  assert.match(markup, /M2\.159 6\.058c-\.14-\.292/);
  assert.match(renderLayerControls({ ...row, directlyHidden: false, visibility: 'hidden-inherited' }), /M8 10a2 2 0 1 0 0-4/);
});

test('video selection owns the exact three-action Inspector header and no resting bottom Crop pill', () => {
  const videoHeader = crop => renderHeader({ ports: { video: () => true, cropActive: () => crop, primitiveTitle: () => 'Video' } });
  const header = videoHeader(false);
  const quickToolbar = sourceBetween('function getQuickToolbarPresentation(', 'function validateQuickToolbarCommand(');
  const inspectorClicks = sourceBetween(
    `const selectMatchingLayers = event.target.closest('[data-design-action="select-matching-layers"]')`,
    `const selectionActions = event.target.closest('[data-design-action="open-selection-actions"]')`,
  );
  assert.deepEqual([...header.matchAll(/data-testid="([^"]+)"/g)].map(match => match[1]),
    ['toolbar-action-select-matching', 'toolbar-action-crop-image', 'selection-actions-overflow-menu-button']);
  assert.match(header, /aria-label="Crop image"[^>]*data-design-action="crop-image"[^>]*>[\s\S]*?M8\.5 5a\.5\.5/);
  assert.match(quickToolbar, /image: \{ visible: imageVisible && \(!video \|\| !!state\.imageToolbarMode\)/);
  const toolbar = toolbarHarness({ image: { visible: false, video: true, mode: '', cropZoom: 0, cropScale: 1, cropPreset: 'freeform', areaSelected: false } });
  assert.match(toolbar.markup().match(/<div[^>]*id="quick-toolbar-image-actions"[^>]*>/)?.[0] || '', /hidden=""/);
  toolbar.update({ image: { visible: true, video: true, mode: 'crop', cropZoom: 0, cropScale: 1, cropPreset: 'freeform', areaSelected: false } });
  assert.doesNotMatch(toolbar.markup().match(/<div[^>]*id="quick-toolbar-image-actions"[^>]*>/)?.[0] || '', /hidden=""/);
  assert.match(toolbar.markup(), /data-mode="crop"/);
  toolbar.state().disconnect();
  assert.match(inspectorClicks, /data-design-action="crop-image"[\s\S]*enterImageToolbarMode\('crop'\)/);
  assert.match(figmaIconMarkup('cropImage'), /M8\.5 5a\.5\.5 0 0 1 \.5\.5V15/);
  assert.match(viewerSource, /nodeHasVideoPaint\(node\) && designSelectionHasVariantOwner\(node\)/);
  assert.match(viewerSource, /const typeSuffix = nodeHasVideoPaint\(node\) && !\([\s\S]*state\.imageToolbarMode === 'crop'[\s\S]*\) \? ' · Video' : ''/);
  const activeHeader = videoHeader(true);
  assert.match(activeHeader, /aria-pressed="true"[^>]*toolbar-action-crop-image/);
  assert.equal((activeHeader.match(/<button /g) || []).length, 1);
  assert.match(inspectorClicks, /enterImageToolbarMode\('crop'\)[\s\S]*renderInspector\(\)[\s\S]*setActiveColorEditor\('fills', index\)/);
  assert.match(viewerSource, /state\.imageToolbarMode === 'crop'[\s\S]*String\(paint\?\.type \|\| ''\)\.toUpperCase\(\) !== 'VIDEO'[\s\S]*closeImageToolbarMode/);
  assert.match(viewerSource, /const closingVideoCrop = state\.imageToolbarMode === 'crop'[\s\S]*focusActiveColorEditorDialog\(state\.activeColorEditor\)/);
  assert.match(sourceBetween('function readInspectorPositionPresentation()', 'function readInspectorPositionTarget('), /crop: state\.imageToolbarMode === 'crop'/);
  const node = { id: 'video', type: 'RECTANGLE', parentId: 'frame', x: 10, y: 20, rotation: 0, fills: [{ type: 'VIDEO' }] };
  const presentation = createPositionTestPresentation({ nodeById: new Map([['frame', { id: 'frame', type: 'FRAME' }]]) });
  for (const crop of [false, true]) {
    const snapshot = presentation.read({ node, crop });
    assert.equal(snapshot.rotateEnabled, !crop);
    assert.equal(snapshot.flipEnabled, !crop);
    const markup = renderPositionSnapshot(snapshot);
    for (const title of ['Rotate 90˚ right', 'Flip horizontal', 'Flip vertical']) {
      const button = markup.match(new RegExp(`<button[^>]*title="${title}"[^>]*>`))?.[0];
      assert.ok(button, title);
      assert.equal(button.includes('disabled=""'), crop, `${title} follows native crop capability`);
    }
  }
});

test('Prototype Video toggles use Figma current 24px on and off SVGs', () => {
  const sections = [];
  for (const [loop, muted] of [[true, false], [false, true]]) {
    const node = { id: 'video', type: 'RECTANGLE', parentId: 'frame', pageId: 'page',
      fills: [{ type: 'VIDEO' }], videoPlayback: { autoplay: true, loop, muted } };
    const snapshot = projectPrototypeFixture({ page: { id: 'page' }, node,
      nodes: [node, { id: 'frame', type: 'FRAME', parentId: 'page', pageId: 'page' }] });
    assert.deepEqual(snapshot.node.video, { autoplay: true, loop, sound: !muted });
    const markup = renderPrototypeComponent('InspectorPrototypeVideo', {
      node: snapshot.node, editable: snapshot.editable, command() {},
    });
    const checkbox = label => markup.match(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`))?.[0] || '';
    assert.equal(checkbox('Loop').includes('checked=""'), loop);
    assert.equal(checkbox('Sound').includes('checked=""'), !muted);
    assert.equal(checkbox('Autoplay').includes('checked=""'), true);
    assert.match(markup, loop ? /M9\.146 6\.146/ : /M17\.854 6\.854/);
    assert.match(markup, muted ? /M12\.147 12\.975/ : /m9 15 2 2 1 1V6/);
    sections.push(markup);
  }
  const videoSection = sections.join('\n');

  assert.match(videoSection, /width="24" height="24"[^>]*data-fpl-icon-size="24"/);
  assert.match(videoSection, /M9\.146 6\.146a\.5\.5 0 0 1 \.708 0/);
  assert.match(videoSection, /M17\.854 6\.854a\.5\.5 0 0 0-\.708-\.708/);
  assert.match(videoSection, /m9 15 2 2 1 1V6/);
  assert.match(videoSection, /M12\.147 12\.975a\.5\.5 0 0 1 \.853\.353V18/);
  assert.match(
    viewerCss,
    /\.prototype-video-actions label\s*\{[^}]*--fpl-icon-color:\s*currentColor;[^}]*color:\s*var\(--ui-text, #ffffff\);/s,
  );
  assert.doesNotMatch(
    viewerCss,
    /\.prototype-video-actions label:has\(input:checked\)\s*\{[^}]*color:/s,
  );
  assert.match(
    viewerCss,
    /\.prototype-video-actions input\s*\{[^}]*inset:\s*0;[^}]*width:\s*24px;[^}]*height:\s*24px;/s,
  );
});

test('hidden selected component rows use Figma component-tertiary color', () => {
  assert.match(
    viewerCss,
    /\.layer-row\.is-selected\.layer-row--hidden\.layer-row--accent\s*\{[^}]*color:\s*rgb\(127, 105, 155\);[^}]*--layer-icon-color:\s*rgb\(127, 105, 155\);/s,
  );
  assert.match(
    viewerCss,
    /\.design-frame-header-actions \.design-icon-button\s*\{[^}]*--fpl-icon-color:\s*currentColor;/s,
  );
});

test('effective locks suppress the dimension badge in every selection-chrome owner', () => {
  const previewSync = sourceBetween(
    'function syncDocumentNodePreviewInteractionVisuals(preview = state.documentNodePreview)',
    'function renderDocumentNodePreviewMarkup(',
  );
  const domFrame = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(',
  );
  const inspectorPreview = sourceBetween(
    'function updateInspectorPreviewChrome(options = {})',
    'function refreshSelectionChromeFast(options = {})',
  );

  assert.match(previewSync, /showSelectedSizeBadge[\s\S]*!nodeEffectivelyLocked\(selected\)/);
  assert.match(domFrame, /const showSizePill = \([\s\S]*!nodeEffectivelyLocked\(chromeNode\)/);
  assert.match(
    viewerSource,
    /selectionBadge: state\.showDimensionsOnObjects[^\n]*\n\s*&& editingDocumentTextNodeId !== selected\.id\n\s*&& !nodeEffectivelyLocked\(selected\)/,
  );
  assert.match(inspectorPreview, /showSelectedSizeBadge[\s\S]*!nodeEffectivelyLocked\(selected\)/);
});
