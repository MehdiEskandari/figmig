import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  selectionTransformRotationDegrees,
  transformedResizeCursor,
} from './selection-handle-cursor-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('real iOS rotated instance is a visible unlocked selection-handle fixture', () => {
  const page = iosManifest.pages.find((entry) => entry.id === '1002:6668');
  const node = iosManifest.nodes.find((entry) => entry.id === '1340:17064');
  assert.deepEqual(
    {
      file: iosManifest.meta.file_name,
      page: page?.name,
      node: [
        node?.name,
        node?.type,
        node?.pageId,
        node?.parentId,
        node?.rotation,
        node?.locked === true,
        node?.visible !== false,
        node?.width,
        node?.height,
        node?.localWidth,
        node?.localHeight,
      ],
    },
    {
      file: 'iOS 16 UI Kit for Figma (Community)',
      page: '🖼 File Thumbnail',
      node: [
        'Messages',
        'INSTANCE',
        '1002:6668',
        '1340:19374',
        3,
        false,
        true,
        437.05,
        871.4,
        393,
        852,
      ],
    },
  );
});

test('resize cursor follows the rendered transform axis instead of the raw handle name', () => {
  const decodedMatrix = iosManifest.nodes.find((entry) => entry.id === '1340:17064')?.absoluteTransform;
  assert.ok(Math.abs(selectionTransformRotationDegrees(decodedMatrix) - 3) < 0.01);
  assert.equal(transformedResizeCursor('e', 3), 'var(--figma-cursor-resize-ew)');
  assert.equal(transformedResizeCursor('n', 3), 'var(--figma-cursor-resize-ns)');

  const editedRotation = selectionTransformRotationDegrees('matrix(0.669131, 0.743145, -0.743145, 0.669131, 0, 0)');
  assert.ok(Math.abs(editedRotation - 48) < 0.01);
  assert.equal(transformedResizeCursor('e', editedRotation), 'var(--figma-cursor-resize-nwse)');
  assert.equal(transformedResizeCursor('n', editedRotation), 'var(--figma-cursor-resize-nesw)');
  assert.equal(transformedResizeCursor('nw', editedRotation), 'var(--figma-cursor-resize-ns)');
});

test('DOM and stage handle cursors share the selected transform orientation', () => {
  const selectionMarkup = sourceBetween(
    'function renderDocumentSelectionFrameMarkup(sceneBounds, options = {})',
    'function refreshDocumentSelectionFrameDom(',
  );
  const selectionSync = sourceBetween(
    'function syncDocumentSelectionFrameDomForNode(',
    'function localDraftFrameHandlesMarkup(',
  );
  const cursorOwner = sourceBetween(
    'function resizeCursorForHandle(handle, rotationDegrees = 0)',
    'function pointInsideScreenRect(',
  );
  const hoverOwner = sourceBetween(
    'function updateSelectionResizeCursor(clientX, clientY)',
    'function selectedNodeDragCandidateAtClientPoint(',
  );

  assert.match(selectionMarkup, /selectionTransformRotationDegrees\([\s\S]*documentResizeHandlesMarkup\(chromeNode, width, height, handleCursorRotation\)/);
  assert.match(selectionSync, /handleEl\.style\.cursor = transformedResizeCursor\([\s\S]*selectionTransformRotationDegrees\(selectionBaseTransform\)/);
  assert.match(cursorOwner, /return transformedResizeCursor\(handle, rotationDegrees\)/);
  assert.match(hoverOwner, /resizeCursorForHandle\([\s\S]*currentSelectionHandleCursorRotation\(\)/);
});

test('resize and rotate own pointer capture through every terminal path', () => {
  const resizeStart = sourceBetween('function startNodeResize(handle, event)', 'function cancelNodeResize(');
  const resizeCancel = sourceBetween('function cancelNodeResize(event = null)', 'function updateNodeResize(');
  const resizeFinish = sourceBetween('function finishNodeResize(event)', 'function rotatedNodeRecord(');
  const rotateStart = sourceBetween('function startNodeRotate(handle, event)', 'function cancelNodeRotate(');
  const rotateCancel = sourceBetween('function cancelNodeRotate(event = null)', 'function updateNodeRotate(');
  const rotateFinish = sourceBetween('function finishNodeRotate(event)', 'function nodeSupportsDocumentDrag(');
  const pointerLeave = sourceBetween(
    "el.sceneStage.addEventListener('pointerleave',",
    "document.addEventListener('keydown', updateDevModeMeasurementModifier",
  );

  assert.match(resizeStart, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(resizeCancel, /releasePointerCaptureSafe\(el\.sceneStage, resizeState\.pointerId\)/);
  assert.match(resizeFinish, /releasePointerCaptureSafe\(el\.sceneStage, resizeState\.pointerId\)/);
  assert.match(rotateStart, /setPointerCaptureSafe\(el\.sceneStage, event\.pointerId\)/);
  assert.match(rotateCancel, /releasePointerCaptureSafe\(el\.sceneStage, rotateState\.pointerId\)/);
  assert.match(rotateFinish, /releasePointerCaptureSafe\(el\.sceneStage, rotateState\.pointerId\)/);
  assert.match(pointerLeave, /if \(!state\.nodeResize && !state\.nodeRotate\) \{\s+el\.sceneStage\.style\.cursor = ''/);
});

test('selection, tool, page, and window blur cancel transform sessions before handoff', () => {
  const selectionCommit = sourceBetween(
    'const selectionController = createSelectionController(state, {',
    'const performanceAuditBeaconEnabled',
  );
  const toolSwitch = sourceBetween('function setActiveTool(nextTool, options = {})', 'function setActiveToolbarGroupItem(');
  const pageSwitch = sourceBetween('function switchToPage(pageId, options = {})', 'function createPageCommand(');
  const blurOwner = sourceBetween(
    "document.addEventListener('keydown', updateViewportZoomModifier, true);",
    "document.addEventListener('keydown', handleEditorShortcutKeydown);",
  );
  const cancelOwner = sourceBetween(
    'function cancelCanvasTransformPointerSessions()',
    'function localTextEditorValue()',
  );

  assert.match(cancelOwner, /cancelNodeResize\(\)[\s\S]*cancelNodeRotate\(\)/);
  assert.match(selectionCommit, /selectionChanged[\s\S]*cancelCanvasTransformPointerSessions\(\)/);
  assert.ok(toolSwitch.indexOf('cancelCanvasTransformPointerSessions()') < toolSwitch.indexOf('state.activeTool = nextTool'));
  assert.ok(pageSwitch.indexOf('cancelCanvasTransformPointerSessions()') < pageSwitch.indexOf('state.pageId = page.id'));
  assert.match(blurOwner, /window\.addEventListener\('blur', \(\) => \{\s+cancelCanvasTransformPointerSessions\(\)/);
});
