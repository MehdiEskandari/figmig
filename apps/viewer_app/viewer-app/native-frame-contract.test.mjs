import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { applyNativeNodeStableDefaults } from './native-node-default-utils.js';
import { nativeFrameCreationParentId } from './native-frame-creation-utils.js';
import { nativeShapeClickCreationRect } from './native-shape-tool-utils.js';

import { createLayoutNumericTestHarness, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { framePresetsReactApi, renderFramePresets } from '../inspector/inspector-frame-presets-react-test-support.mjs';
import { createInspectorFramePresetsReactAdapter } from './inspector-frame-presets-react-adapter.js';
import { FRAME_PRESET_GROUPS, DEFAULT_FRAME_PRESET_PANEL_GROUP_ID } from './inspector-options-data.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');
const iosManifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('dragged Frame creation uses pointer-down ownership and white Figma defaults', () => {
  const frame = applyNativeNodeStableDefaults({
    fills: [{ type: 'SOLID', color: '#FFFFFF' }],
    layoutMode: 'VERTICAL',
  }, 'frame');
  assert.equal(frame.fills.length, 1);
  assert.equal(frame.fills[0].type, 'SOLID');
  assert.equal(frame.fills[0].color, '#FFFFFF');
  assert.equal(frame.type, 'FRAME');
  assert.equal(frame.layoutMode, 'NONE');
  assert.equal(frame.clipsContent, true);

  const creationSource = sourceBetween(
    'function nativeDocumentNodeFromDraft(draft)',
    'function nativeDocumentNodeRecord(options = {})',
  );
  assert.match(creationSource, /const frameParentProbePoint = kind === 'frame'/);
  assert.match(creationSource, /draft\.parentProbePoint \|\| \{ x: draft\.startX, y: draft\.startY \}/);
  assert.match(
    creationSource,
    /const clickFrameRoot = kind === 'frame' && draft\.clickCreation === true;[\s\S]*?const pointParent = clickFrameRoot[\s\S]*?bestSceneParentForRect\(page\.id, parentProbeRect\)/,
  );
  assert.match(creationSource, /const extentParent = kind === 'frame'/);
  assert.match(creationSource, /nativeFrameCreationParentId\(pointParent\.id, extentParent\.id/);
  assert.match(creationSource, /kind === 'frame' \? \{ pageId: page\.id, forceNumbered: true \} : undefined/);
  assert.doesNotMatch(creationSource, /draft\.clickCreation === true[\s\S]*?stableNode\.fills/);
});

test('iOS Auto Layout fixture locks Frame click, drag, nesting, and cancel rollback ownership', () => {
  const nodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
  const parent = nodeById.get('9:1606');
  const selectedChild = nodeById.get('9:1607');
  assert.deepEqual({
    pageId: parent?.pageId,
    parent: [parent?.id, parent?.name, parent?.type, parent?.layoutMode],
    selectedChild: [selectedChild?.id, selectedChild?.name, selectedChild?.parentId],
  }, {
    pageId: '5:54',
    parent: ['9:1606', 'Content', 'FRAME', 'VERTICAL'],
    selectedChild: ['9:1607', '✏️ Title', '9:1606'],
  });
  assert.equal(nativeFrameCreationParentId('9:1607', '9:1606', {
    nodeById,
    pageId: '5:54',
    isAutoLayout: (node) => node?.layoutMode === 'HORIZONTAL' || node?.layoutMode === 'VERTICAL',
  }), '9:1606');
  assert.deepEqual(nativeShapeClickCreationRect({
    kind: 'frame',
    anchorX: 13870,
    anchorY: 1180,
    startClientX: 400,
    startClientY: 300,
    endClientX: 401,
    endClientY: 301,
    dragThreshold: 3,
  }), {
    startX: 13820,
    startY: 1130,
    endX: 13920,
    endY: 1230,
    width: 100,
    height: 100,
  });
  assert.equal(nativeShapeClickCreationRect({
    kind: 'frame',
    anchorX: 13870,
    anchorY: 1180,
    startClientX: 400,
    startClientY: 300,
    endClientX: 460,
    endClientY: 360,
    dragThreshold: 3,
  }), null);

  const restoreSource = sourceBetween(
    'function restoreDraftSelection(draft)',
    'function updateDraft(event)',
  );
  const state = {
    pageId: '5:54',
    activeLocalObjectId: null,
    selectedId: '5:54',
    selectedLayerTreeId: null,
    selectedLayerTreeIds: [],
    layerSelectionAnchorId: null,
  };
  const restore = Function(
    'state',
    `'use strict'; ${restoreSource}; return restoreDraftSelection;`,
  )(state);
  assert.equal(restore({
    tool: 'frame',
    selectionBeforeDraft: {
      activeLocalObjectId: null,
      selectedId: selectedChild.id,
      selectedLayerTreeId: selectedChild.id,
      selectedLayerTreeIds: [selectedChild.id],
      layerSelectionAnchorId: selectedChild.id,
    },
  }), true);
  assert.deepEqual({
    selectedId: state.selectedId,
    selectedLayerTreeId: state.selectedLayerTreeId,
    selectedLayerTreeIds: state.selectedLayerTreeIds,
    layerSelectionAnchorId: state.layerSelectionAnchorId,
  }, {
    selectedId: '9:1607',
    selectedLayerTreeId: '9:1607',
    selectedLayerTreeIds: ['9:1607'],
    layerSelectionAnchorId: '9:1607',
  });
});

test('cancelled Frame draft restores all selection surfaces without history or persistence', () => {
  const cancelSource = sourceBetween(
    'function cancelDraftInteraction(event = null)',
    'function startLocalDrag(objectId, event)',
  );

  assert.match(cancelSource, /const draft = state\.draftObject/);
  assert.match(cancelSource, /const previousSelectionState = captureInspectorSelectionState\(\)/);
  assert.match(cancelSource, /draft\.tool === 'frame' && restoreDraftSelection\(draft\)/);
  assert.match(cancelSource, /syncSelectionSurfaces\(\{[\s\S]*?forceInspector:\s*true/);
  assert.match(cancelSource, /preserveSceneDocumentRaster:\s*true/);
  assert.match(cancelSource, /preservePendingSceneDocumentRaster:\s*true/);
  assert.doesNotMatch(
    cancelSource,
    /pushLocalHistorySnapshot|pushLocalMutationHistorySnapshot|persistLocalScene|syncNodeRecord/,
  );
});

test('new document Frames normalize above legacy local roots in the shared Layers order', () => {
  const insertionSource = sourceBetween(
    'function normalizeInsertedDocumentNodeMixedFront(nextNode)',
    'function nativeVectorPathRecord(',
  );
  assert.match(insertionSource, /currentPageMixedHierarchy\(page\)/);
  assert.match(insertionSource, /reparentMixedHierarchyKeys\(hierarchy, \[nodeKey\], parentKey, 0\)/);
  assert.match(insertionSource, /normalizeMixedHierarchySiblings\(orderedHierarchy, parentKey\)/);
  assert.match(insertionSource, /applyMixedHierarchyMutationRecords\(mutation, page, \[parentKey\]\)/);
  assert.match(insertionSource, /const mixedOrderNormalized = normalizeInsertedDocumentNodeMixedFront\(nextNode\);[\s\S]*?if \(!mixedOrderNormalized\) \{[\s\S]*?normalizeSiblingOrder\(parentId\)/);
});

test('native Frame selection chrome uses Figma corner handles without radius handles', () => {
  const radiusSource = sourceBetween(
    'function documentNodeSupportsRadiusHandles(node)',
    'function localRadiusHandleDisplayOffset(item)',
  );
  const resizeSource = sourceBetween(
    'function documentResizeHandlesMarkup(',
    'function syncDocumentSelectionFrameDomForNode(',
  );
  assert.match(radiusSource, /documentNodeHandleKind\(node\) === 'frame'/);
  assert.match(resizeSource, /if \(kind === 'frame'\)[\s\S]*?localResizeHandlesMarkup\(item\)/);
});

test('Frame numbering is page-wide and always one-based', () => {
  const namingSource = sourceBetween(
    'function nextDocumentNodeName(',
    'function addNodeToPageIndex(',
  );
  const resolveName = Function(
    'nodes',
    `'use strict'; ${namingSource}; return nextDocumentNodeName;`,
  )([
    { pageId: 'cover', parentId: 'cover-frame', name: 'Frame 1' },
    { pageId: 'other', parentId: 'other-frame', name: 'Frame 8' },
  ]);

  assert.equal(resolveName('Frame', null, { pageId: 'cover', forceNumbered: true }), 'Frame 2');
  assert.equal(resolveName('Frame', null, { pageId: 'empty', forceNumbered: true }), 'Frame 1');
});

test('native Frame header mirrors the live empty and populated action states', () => {
  const headerSource = sourceBetween(
    'function designFrameSectionMarkup(node)',
    'function convertToSlotDialogMarkup(node)',
  );
  assert.match(headerSource, /const nativeFrameTool = String\(node\?\.nativeToolKind/);
  assert.match(headerSource, /const nativeFrameHasChildren = nativeFrameTool/);
  assert.match(headerSource, /title="Create component"/);
  assert.match(headerSource, /title="\$\{maskLabel\}" aria-label="\$\{maskLabel\}" role="checkbox"/);
  assert.match(headerSource, /nativeFrameHasChildren[\s\S]*?title="More actions"/);
  assert.doesNotMatch(headerSource, /\$\{nativeFrameTool \? `\s*<button[^`]+title="Select matching layers"/s);
  assert.match(headerSource, /\$\{nativeFrameTool \|\| importedNestedFrame \? '' : `<button[^`]+title="More actions"/s);
});

test('every nested imported Frame header mirrors the live structural action family', () => {
  const headerSource = sourceBetween(
    'function designFrameSectionMarkup(node)',
    'function convertToSlotDialogMarkup(node)',
  );
  assert.match(headerSource, /const importedNestedFrame = !!\([\s\S]*?!nativeFrameTool[\s\S]*?node\?\.type === 'FRAME'[\s\S]*?nodeById\.has\(node\.parentId\)[\s\S]*?!\['PAGE', 'CANVAS', 'DOCUMENT'\]\.includes/);
  assert.doesNotMatch(
    headerSource.slice(
      headerSource.indexOf('const importedNestedFrame = !!('),
      headerSource.indexOf('const maskLabel ='),
    ),
    /isAutoLayoutFrameDesignSelection/,
  );
  assert.match(
    headerSource,
    /importedNestedFrame \? `\s*<button[^>]+title="Select matching layers"[\s\S]*?<button[^>]+title="Create component"[\s\S]*?<button[^>]+title="\$\{maskLabel\}"[\s\S]*?primitiveShapeBooleanGroupMarkup\(node\)[\s\S]*?` : `/,
  );
  assert.match(headerSource, /nativeFrameTool \|\| importedNestedFrame \? '' : `<button[^`]+title="More actions"/s);
});

test('Frame presets resize the selected frame and close the picker', () => {
  const presetSource = viewerFunctionSource(viewerSource, 'createNativeInspectorFrameDimensions');
  assert.match(presetSource, /framePresetEntryForKey\(key\)/);
  assert.match(presetSource, /nodeWithDetachedLayoutNumericValue\(node, 'width', entry\.item\.width\)/);
  assert.match(presetSource, /nodeWithDetachedLayoutNumericValue\(next, 'height', entry\.item\.height\)/);
  assert.match(presetSource, /directAutoLayoutReflow: true/);
  assert.match(presetSource, /createInspectorLayoutTransaction/);
  assert.match(viewerFunctionSource(viewerSource, 'setActiveDesignMenu'), /openInspectorFrameDimensions/);
});

test('Atomic Frame preset browser preserves resting rows, native hover CSS and session-wide banner dismissal', () => {
  const scope = { scopeKey: 'file:actor', pageId: 'page', selectionKey: '', routeKey: 'frame', generation: 1, available: true, editable: true };
  const store = framePresetsReactApi.createInspectorFramePresetsStore();
  const engine = createInspectorFramePresetsReactAdapter({ context: () => scope,
    groups: FRAME_PRESET_GROUPS, defaultGroup: DEFAULT_FRAME_PRESET_PANEL_GROUP_ID,
    ownsAnchor: () => false, insert: () => assert.fail('Presentation cannot insert'),
    companion: () => assert.fail('Presentation cannot request a companion flow'),
  });
  store.getState().connect(engine);
  const markup = () => renderFramePresets(store), token = store.getState().token;
  const rowSizeCssStart = viewerCss.indexOf('.frame-preset-row-size {');
  const rowSizeCss = viewerCss.slice(rowSizeCssStart, viewerCss.indexOf('}', rowSizeCssStart) + 1);
  assert.doesNotMatch(markup(), /class="frame-preset-row[^"]*is-active/);
  assert.match(viewerCss, /\.frame-preset-browser \{[\s\S]*?margin-top: 0;/);
  assert.match(viewerCss, /\.frame-preset-group-heading \{[\s\S]*?font-size: 11px;[\s\S]*?font-weight: 400;/);
  assert.match(viewerCss, /\.frame-preset-list-item \{[\s\S]*?width: 240px;[\s\S]*?padding: 0 8px 0 24px;/);
  assert.match(viewerCss, /\.frame-preset-list-item:hover,[\s\S]*?background: #383838;/);
  assert.match(markup(), /frame-preset-row-size">402<span aria-hidden="true">\u200a×\u200a<\/span>874/);
  assert.match(viewerCss, /\.frame-preset-row-size \{[\s\S]*?color: rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);/);
  assert.doesNotMatch(rowSizeCss, /font-variant-numeric: tabular-nums;/);
  assert.match(viewerCss, /\.frame-preset-banner-item \{[\s\S]*?margin: 8px 8px -4px;/);
  assert.match(viewerCss, /\.frame-preset-banner \{[\s\S]*?display: flex;[\s\S]*?flex-direction: column;[\s\S]*?position: relative;[\s\S]*?border-radius: 5px;[\s\S]*?background: #383838;/);
  assert.match(viewerCss, /\.frame-preset-banner-content \{[\s\S]*?flex: 0 0 100%;[\s\S]*?padding: 4px 8px;/);
  assert.match(viewerCss, /\.frame-preset-banner-dismiss \{[\s\S]*?position: absolute;[\s\S]*?top: 8px;[\s\S]*?right: 8px;/);
  assert.equal(store.getState().toggle(token, 'desktop'), true);
  assert.match(markup(), /frame-preset-banner-message" role="status" aria-relevant="all"/);
  assert.equal(store.getState().dismiss(token), true);
  for (const group of FRAME_PRESET_GROUPS.filter(group => group.banner)) {
    assert.equal(store.getState().toggle(token, group.id), true);
    assert.doesNotMatch(markup(), /class="frame-preset-banner"/);
  }
  scope.editable = false;store.getState().publish();
  assert.match(markup(), /class="frame-preset-row" type="button" disabled=""/);
  store.getState().disconnect();engine.dispose();
});

test('Frame preset creation uses the native document pipeline and Figma completion lifecycle', () => {
  const presetSource = sourceBetween(
    'function preferredFramePresetInsertRect(',
    'function renderDesignPagePanel(',
  );
  const structuralSource = sourceBetween(
    'function structuralMutationFinalize(',
    'function wrapNodeSelection(',
  );
  assert.match(presetSource, /const gap = 40/);
  assert.match(presetSource, /viewportRect\.y \+ \(\(viewportRect\.h - height\) \/ 2\)/);
  assert.match(presetSource, /if \(!centeredRectCollides\) \{\s*return centeredRect;/);
  assert.match(presetSource, /framePresetRectRight\(occupiedUnion\) \+ gap/);
  assert.doesNotMatch(presetSource, /const scanStep = 32/);
  assert.match(presetSource, /const topGutter = 13/);
  assert.match(presetSource, /const rightGutter = 13/);
  assert.match(presetSource, /const bottomGutter = 75/);
  assert.match(presetSource, /const availableWidth = Math\.max\(usableWidth - \(rightGutter \* 2\), 1\)/);
  assert.match(presetSource, /const horizontalFitScale = availableWidth \/ createdWidth/);
  assert.match(presetSource, /const verticalFitScale = availableHeight \/ createdHeight/);
  assert.match(presetSource, /const rightAlignCreatedFrame = horizontalFitOwns \|\| createdWidth >= createdHeight/);
  assert.match(presetSource, /if \(nextScale >= state\.viewport\.scale - 0\.0001\) \{\s*return true;/);
  assert.match(presetSource, /const createdWidth = Math\.max\(Number\(createdSceneRect\.w \?\? createdSceneRect\.width\) \|\| 0, 1\)/);
  assert.match(presetSource, /const createdHeight = Math\.max\(Number\(createdSceneRect\.h \?\? createdSceneRect\.height\) \|\| 0, 1\)/);
  assert.match(presetSource, /state\.viewport\.panX = targetRight - \(\(createdSceneRect\.x \+ createdWidth\) \* nextScale\)/);
  assert.match(presetSource, /const targetCreatedCenterX = usableWidth \* 0\.706/);
  assert.match(presetSource, /state\.viewport\.panY = topGutter - \(createdSceneRect\.y \* nextScale\)/);
  assert.match(presetSource, /parityTraceLog\('frame-preset-camera'/);
  assert.match(presetSource, /function nextFramePresetNodeName\(/);
  assert.match(presetSource, /return `\$\{base\} - \$\{maxSuffix \+ 1\}`/);
  assert.match(presetSource, /const nextNode = nativeDocumentNodeFromDraft\(/);
  assert.match(presetSource, /insertNativeDocumentNode\(nextNode, \{ historyLabel: 'create frame preset' \}\)/);
  assert.doesNotMatch(presetSource, /normalizeLocalObjectRecord\(/);
  assert.match(presetSource, /structuralMutationFinalize\(insertedNode\.id,[\s\S]*?render: false/);
  assert.match(presetSource, /setFramePresetCreatedCamera\(/);
  assert.match(presetSource, /setActiveTool\('move'/);
  assert.match(structuralSource, /if \(options\.render === false\) \{\s*return;/);
});

test('Frame dimensions retain their persistent React editor and exactly one native terminal', async () => {
  const h = await createLayoutNumericTestHarness({ node: { type: 'FRAME', name: 'Fixture frame', clipsContent: true } });
  try {
    const html = renderLayoutSnapshot(h.store.getState().snapshot);
    assert.match(html, /design-field--persistent-editor/);
    assert.match(html, /data-inspector-layout-focus="field:width"/);
    assert.equal(h.store.getState().beginEdit('width'), true);
    assert.equal(h.store.getState().setDraft('306'), true);
    assert.equal(h.calls.length, 1, 'Frame geometry previews as the user types');
    assert.equal(h.record().width, 306);
    assert.deepEqual(h.terminals, [], 'Live preview does not commit before Enter or blur');
    assert.equal(h.store.getState().finishEdit(), true);
    assert.equal(h.record().width, 306);
    assert.deepEqual(h.record(), { ...h.original[0], width: 306 });
    assert.equal(h.history.undo.length, 1);assert.deepEqual(h.terminals, ['commit']);
    h.store.getState().finishEdit();
    assert.equal(h.history.undo.length, 1);assert.deepEqual(h.terminals, ['commit'], 'Following blur cannot create another transaction');
  } finally { h.dispose(); }
  // The retained non-React Inspector still preserves its persistent text/style
  // editor boundary. Frame fields above cannot enter this native delegate.
  const closeEditorSource = sourceBetween('function closeInlineFieldEditor(field, shouldCommit)', 'function closeActiveDesignFlyouts()');
  assert.match(closeEditorSource, /const hasUnopenedPersistentEdit = shouldCommit/);
  assert.match(closeEditorSource, /field\.classList\.contains\('design-field--persistent-editor'\)/);
  assert.match(closeEditorSource, /document\.activeElement === editor \|\| editor\.value !== editor\.defaultValue/);
  assert.match(closeEditorSource, /!hasLiveMutationValue[\s\S]*?!hasUnopenedPersistentEdit/);
});
