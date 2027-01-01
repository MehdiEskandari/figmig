import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { transformPointerSample, transformReleaseNeedsUpdate } from './canvas-transform-gesture-utils.js';

import { createLocalObjectUtils } from './local-object-utils.js';
import { textPathAnchorOffset, textPathBaselineOffset, isTextOnPathNode, textOnPathSourceSnapshot, textOnPathSourceEligible, textOnPathData } from './text-on-path-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const noop = () => {};
const env = {
  transformPointerSample, transformReleaseNeedsUpdate,
  scenePointFromClient: (worldX, worldY) => ({worldX, worldY}),
  CONST: {MOVE_MARQUEE_DRAG_THRESHOLD_PX: 4},
  utils: {clamp: (v, min, max) => Math.min(max, Math.max(min, v))},
  documentRecordsEquivalent: isDeepStrictEqual, roundMetric: x => x, cloneNodeRecord: structuredClone,
  el: {sceneStage: {}, viewport: {}}, releasePointerCaptureSafe: noop, renderCanvas: noop, renderInspector: noop,
  renderQuickToolbar: noop, renderSidebarPanel: noop, endInspectorMutationPreview: noop,
  restoreLocalHistoryCursor: noop, scheduleInspectorMutationPreviewRelease: noop,
};
function load(context, ...names) {
  const values = {...env,...context};
  return Function(...Object.keys(values), names.map(n => viewerFunctionSource(source,n)).join('\n')
    + '\nreturn {' + names.join(',') + '};')(...Object.values(values));
}
const move = (clientX, clientY = clientX, type = 'pointermove') => ({clientX,clientY,pointerId:1,type,preventDefault:noop});
const up = (x, y=x) => move(x, y, 'pointerup');
const press = {pointerId:1,startClientX:0,startClientY:0,startWorldX:0,startWorldY:0};

for (const kind of ['Gap', 'Padding']) {
  test(kind + ' commits the release point, even when no pointermove was delivered', () => {
    const node = {id:'a',itemSpacing:8,paddingLeft:8};
    const nodeById = new Map([[node.id,node]]);
    const key = 'autoLayout'+kind+'Drag';
    const state = {[key]:{...press,nodeId:'a',initialGap:8,currentGap:8,side:'left',initialPadding:8,currentPadding:8}};
    const lifecycle = [];
    const api = load({
      state, nodeById,
      inspectorLayoutUi:{changeUi:noop}, beginInspectorMutationPreview:noop, setAutoLayoutHover:noop,
      autoLayoutPointerRestoreState:()=>({documentSnapshots:new Map(nodeById)}),
      syncSelectedNodeFast: fn => nodeById.set('a',fn()),
      pushLocalHistorySnapshot:()=>lifecycle.push('history'), persistLocalScene:()=>lifecycle.push('save'),
      publishAutoLayoutPointerLifecycle:(_,__,phase)=>lifecycle.push(phase),
    },'autoLayoutDragDeltaForSide','autoLayoutPaddingPropertyForSide','autoLayoutPointerDragChanged',
      'finishAutoLayout'+kind+'Drag','updateAutoLayout'+kind+'Drag');
    const finish = api['finishAutoLayout'+kind+'Drag'];
    assert.equal(finish({...up(7),pointerId:2}),false);
    assert.equal(finish(up(17)),true);
    assert.equal(nodeById.get('a')[kind === 'Gap'?'itemSpacing':'paddingLeft'],25);
    assert.equal(finish(up(20)),false);
    assert.deepEqual(lifecycle,['history','commit','save']);
  });
}

test('lasso closes at release instead of cutting the polygon at the last move', () => {
  const state = {viewport:{scale:1},vectorLasso:{...press,points:[{x:0,y:0}]}};
  const api = load({
    state, vectorLassoAudit:{}, syncVectorLassoDom:noop, syncSelectedLocalVectorInspectorDom:()=>true,
    syncLocalSelectionDom:()=>true, isDocumentVectorEditMode:()=>false, publishScenePerformanceAuditSnapshot:noop,
    vectorLassoPointEntries:()=>[{index:7,x:2,y:7},{index:8,x:12,y:6}],
  },'updateVectorLasso','finishVectorLasso','pointInsideVectorLasso');
  api.updateVectorLasso(move(10,0));
  api.updateVectorLasso(move(10,10));
  api.finishVectorLasso(up(0,10));
  assert.deepEqual(state.selectedVectorPointIndices,[7]);
});

for (const native of [true,false]) {
  test('returning to the original radius cancels stale edits, native=' + native,()=>{
    const snapshot = {id:'a',width:100,height:100,cornerRadius:5,
      cornerRadii:{topLeft:5,topRight:5,bottomLeft:5,bottomRight:5}};
    const nodeById = new Map([['a',snapshot]]);
    const state = {documentRadiusDrag:{...press,nodeId:'a',corner:'tl',snapshot,localStyleLiveGeometry:native}};
    let preview;
    const history = [];
    const api = load({
      state,nodeById, currentPage:noop, documentNodeSupportsRadiusHandles:()=>true,
      sceneDocumentTransformedAncestorChain:()=>[],rotateSceneDocumentPoint:p=>p,
      nodeWithGeneratedRoundedRectPath:n=>n, isNativeToolDocumentNode:()=>native,
      immediateLocalPresentation:{guardInteraction:()=>true},
      setNativeToolGeometryPreviewNode:n=>preview=n, nativeToolGeometryPreviewNode:()=>preview,
      syncSelectedNodeFast:fn=>{nodeById.set('a',fn());return nodeById.get('a');},
      syncDocumentSelectionFrameDomForNode:noop, syncDocumentRadiusDragTooltip:noop,
      syncDocumentCornerRadiusInspectorDom:noop, publishImmediateDocumentPresentation:()=>true,
      syncRadiusDragTooltip:noop, figmaCornerRadiusValue:n=>n.cornerRadius, finalizeInteractiveDerivedCaches:noop,
      commitNativeToolGeometryPreview:noop,commitNativeToolGeometryPreviewNode:noop,
      persistLocalScene:()=>history.push('save'),pushDocumentNodeChangesHistorySnapshot:()=>history.push('undo'),
    },'maxDocumentCornerRadius','signedDocumentCornerRadiusDistance','updateDocumentNodeCornerRadius',
      'updateDocumentRadiusDrag','finishDocumentRadiusDrag');
    api.updateDocumentRadiusDrag(move(26));
    assert.equal((preview||nodeById.get('a')).cornerRadius,26);
    api.updateDocumentRadiusDrag(move(5));
    assert.equal((preview||nodeById.get('a')).cornerRadius,5);
    api.finishDocumentRadiusDrag(up(5));
    assert.deepEqual(history,[]);
  });
}

for (const type of ['GRADIENT_LINEAR','GRADIENT_RADIAL','GRADIENT_ANGULAR']) {
  test(type+' keeps the same color across stops and follows the painted handle axis',()=>{
    let fill = {type,gradientHandlePositions:[{x:0,y:0},{x:1,y:0},{x:0,y:1}],
      gradientStops:[{position:0.1,color:'red'},{position:0.6,color:'blue'}]};
    const state = {gradientHandleDrag:{...press,nodeId:'a',kind:'stop',stopIndex:0,startPaint:structuredClone(fill)}};
    const api = load({
      state,selectedNode:()=>({id:'a',width:100,height:100}),normalizedRenderRect:n=>n,displayRectForNode:n=>n,
      updatePaintCollection:(_,__,f)=>{fill=f(fill);},colorPickerRealtimeOptions:o=>o,
      refreshGradientChromeForPicker:noop,renderDesignFlyouts:noop,
    },'gradientHandlePositionPoints','gradientStopsForPaint','paintWithGradientStops','updateGradientHandleDrag');
    api.updateGradientHandleDrag(move(75,-9));
    api.updateGradientHandleDrag(move(90,-9));
    assert.deepEqual(fill.gradientStops,[{position:0.6,color:'blue'},{position:0.9,color:'red'}]);
    assert.equal(state.colorPickerActiveGradientStop,1);
  });
}

test('cancel restores the gradient, its style binding and Redo only while the same edit owns them', () => {
  const startRecord = {id:'a',fillStyleRef:'style',fills:[{type:'GRADIENT_LINEAR'}]};
  const lastRecord = {...startRecord,fillStyleRef:null,fills:[{type:'GRADIENT_LINEAR',opacity:0.7}]};
  const historyEntry = {};
  const historyCursor = {undoLength:0,redo:['redo']};
  const drag = {...press, startRecord,lastRecord,historyEntry,historyCursor,stopIndex:0,nodeId:'a',interactionId:'drag'};
  const state = {gradientHandleDrag:drag,paintMutationPreview:{interactionId:'drag'}};
  const nodeById = new Map([['a',lastRecord]]);
  const localHistory = {undo:[historyEntry],redo:[]};
  const api = load({
    state,localHistory,nodeById,
    syncNodeBranchRecordsFast: ([{nodeId,node}],options) => {
      assert.equal(options.phase,'cancel');
      nodeById.set(nodeId,node);
      return true;
    },
    endPaintMutationPreview: options=>{assert.equal(options.persist,false);state.paintMutationPreview=null;},
    refreshGradientChromeForPicker:noop, renderDesignFlyouts:noop,
  },'restoreLocalHistoryCursor','cancelGradientHandleDrag');
  assert.equal(api.cancelGradientHandleDrag(),true);
  assert.equal(nodeById.get('a'),startRecord);
  assert.equal(state.paintMutationPreview,null);
  assert.deepEqual(localHistory,{undo:[],redo:['redo']});
  const peer = {...lastRecord,name:'newer edit'};
  nodeById.set('a',peer);
  state.gradientHandleDrag = drag;
  api.cancelGradientHandleDrag();
  assert.equal(nodeById.get('a'),peer);
});

test('unexpected capture loss cancels only the matching canvas gesture', () => {
  const state = {nodeRotate:press};
  const calls = [];
  const api = load({state,cancelPrimaryPointerAction:event=>calls.push(event)},
    'activeCanvasHandleGesture','cancelInterruptedCanvasHandle');
  const loss = {type:'lostpointercapture',pointerId:1,target:env.el.sceneStage};
  api.cancelInterruptedCanvasHandle({...loss,pointerId:2});
  api.cancelInterruptedCanvasHandle({...loss,target:{}});
  assert.equal(calls.length,0);
  api.cancelInterruptedCanvasHandle(loss);
  assert.deepEqual(calls,[loss]);
  state.nodeRotate=null;
  api.cancelInterruptedCanvasHandle(loss);
  assert.deepEqual(calls,[loss]);
});

test('Text on path creates editable text from a local Pen segment without consuming the stroke', () => {
  const page = {id:'page'};
  const item = {kind:'pen', pageId:page.id, id:'stroke', points:[{x:10,y:15},{x:110,y:15},{x:110,y:115}]};
  const state = {pageId:page.id,viewport:{scale:2},localObjects:[item]};
  const nodeById = new Map();
  const results = [];
  const api = load({
    state,nodeById,localHistory:{undo:[],redo:[]},...createLocalObjectUtils({state,nodeById}),currentPage:()=>page,
    viewerSessionAllowsMutation:()=>true,prepareInspectorSessionMutation:()=>true,
    selectedNode:noop,canvasMathHost:noop,createLocalNodeId:()=> 'fresh', cloneHistoryValue:structuredClone,
    textOnPathSourceSnapshot,textOnPathSourceEligible,textOnPathData, localSolidPaint:noop,localDefaultInkColor:noop,
    nativeTextToolTypographyPatch:()=>({fontSize:16,lineHeightPx:20}),resolveStyleNode:noop,clonePaintEntries:structuredClone,
    insertNativeDocumentNode:node=>{results.push(node);return node;},syncSceneMetadata:noop,clearDerivedNodeCaches:noop,
    buildComponentBrowserEntries:noop,sceneGraphView:null,returnToMoveToolAfterCreation:noop,focusDocumentSelection:noop,
    persistLocalScene:noop,openLocalTextEditor: e=>results.push(e),flashToolHint:noop,
    nativeDocumentLocalPosition:()=>({x:10,y:15}), nextDocumentNodeName:()=>'', localObjectKindLabel:noop,
    cloneVectorPathList:structuredClone,
  },'vectorCubicPointAt','vectorSegmentHitAtPoint','pathBoundsForPoints','relativePointsForPath','pathDataForPoints',
    'nativeVectorPathRecord','nativeDocumentNodeRecord','localPenTextPathTarget',
    'documentTextOnPathTargetAtClientPoint','captureTextCreation','createDocumentTextOnPathAt');
  assert.equal(api.createDocumentTextOnPathAt(move(60,15)),true);
  assert.equal(textOnPathData(results[0]),'M 0 0 L 100 0 L 100 100');
  assert.equal(results[1].documentNodeId,'fresh');
  assert.equal(results[1].createdByTextTool,true);
  assert.equal(state.localObjects[0],item);
  const target = (worldX,worldY)=>api.localPenTextPathTarget({worldX,worldY},4);
  assert.ok(target(110,15));
  assert.ok(target(60,19));
  assert.equal(target(60,20),null);
  assert.equal(target(60,65),null);
  item.closed = true;
  assert.ok(target(60,65));
  item.closed = false;
  item.points = [{x:10,y:15,controlOut:{x:10,y:115}},{x:110,y:15,controlIn:{x:110,y:115}}];
  assert.ok(api.createDocumentTextOnPathAt(move(60,90)));
  assert.equal(textOnPathData(results[2]),'M 0 0 C 0 100 100 100 100 0');
  item.pageId = 'other';
  assert.equal(target(60,90),null);
  item.pageId = page.id;
  item.locked = true;
  assert.equal(target(60,90),null);
  item.locked = false;
  item.visible = false;
  assert.equal(target(60,90),null);
});

test('dismissing empty Text restores only its own creation and the original document path', () => {
  for (const mode of ['new', 'path', 'newer history', 'peer text']) {
    const source = mode === 'path' ? {id:'a', type:'VECTOR', vectorPaths:[{svgPath:'M0 0 L12 0'}]} : null;
    const nodeById = new Map([['a',{id:'a',type:'TEXT',text:mode === 'peer text' ? 'Remote' : ''}]]);
    const state = {localTextEditor:{documentNodeId:'a',createdByTextTool:!source}};
    const localHistory = {undo:['previous'],redo:['redo']};
    const creation = load({localHistory},'captureTextCreation').captureTextCreation('a',source);
    creation.entry = {};
    localHistory.undo.push(creation.entry);
    localHistory.redo = [];
    if (mode === 'newer history') localHistory.undo.push('other');
    let selected;
    const api = load({
      state, localHistory, nodeById, pendingTextCreation:creation, localTextEditorValue:()=>'',
      finishTextEditorPresentationInteraction:noop, captureInspectorSelectionState:noop,
      withLocalHistorySuppressed:fn=>fn(), deleteNodeBranch:id=>nodeById.delete(id),
      syncNodeRecord:(id,value)=>nodeById.set(id,value), syncSceneMetadata:noop, clearDerivedNodeCaches:noop,
      buildComponentBrowserEntries:noop, sceneGraphView:null, selectCurrentPageForInspector:noop,
      focusDocumentSelection:id=>{selected=id;}, returnToMoveToolAfterCreation:noop, persistLocalScene:noop,
      syncSelectionSurfaces:noop,
    },'discardEmptyCreatedDocumentText');
    assert.equal(api.discardEmptyCreatedDocumentText(),mode !== 'peer text');
    if (mode === 'peer text') {
      assert.equal(nodeById.get('a').text,'Remote');
      continue;
    }
    assert.equal(state.localTextEditor,null);
    assert.deepEqual(nodeById.get('a'),source || undefined);
    assert.equal(selected,source?.id);
    if (mode === 'newer history') assert.equal(localHistory.undo.at(-1),'other');
    else assert.deepEqual(localHistory,{undo:['previous'],redo:['redo']});
  }
});

test('live path text and the document render use identical curved runs with independent path IDs', () => {
  const identity = value => value;
  const empty = () => '';
  const node = { id: 'a', type: 'TEXT', textOnPath: true, x: 25, y: 30, width: 120, height: 45,
    textPathData: 'M 0 0 L 120 45', textAlignHorizontal: 'CENTER', text: 'Figmig trial', fills: [{}] };
  const api = load({
    state: { selectedId: 'a', pageId: 'p' }, isTextOnPathNode, textOnPathData, textPathAnchorOffset, textPathBaselineOffset,
    visibleRectForNode: identity, sceneDocumentRenderVisibleRect: identity, sceneDocumentNodeRenderOrigin: identity,
    sceneDocumentNodeLocalWidth: n => n.width, sceneDocumentNodeLocalHeight: n => n.height,
    sceneFontFamilyCssValue: () => 'Inter', textFontWeight: () => 400, textFontStyle: () => 'normal',
    sceneTextEffectiveLetterSpacingPx: () => 0, visibleSolidPaint: paints => paints[0], fallbackVectorColor: empty,
    paintCssColorWithOpacity: () => '#111', utils: { clampUnitOpacity: () => 1 },
    sanitizeSvgId: identity, escapeHtml: identity, sceneOffsetX: identity, sceneOffsetY: identity,
    sceneDocumentNodeBlendStyleAttr: empty, textKerningCss: empty, textFontFeatureSettingsCss: empty,
    textDecorationAdvancedCss: empty, renderedTextContent: n => n.text,
  }, 'renderTextOverlayNode', 'renderTextOnPathSvgNode');
  const preview = api.renderTextOverlayNode(node, new Set(), new Set(), {});
  const scene = api.renderTextOnPathSvgNode(node, {});
  assert.match(preview, /text-overlay-node is-selected/);
  assert.match(preview, /left:25px;top:30px/);
  for (const [markup, prefix] of [[preview, 'preview'], [scene, 'scene-doc']]) {
    assert.ok(markup.includes('href="#' + prefix + '-text-path-p-a"'));
    assert.match(markup, /<textPath .*startOffset="50%".*text-anchor="middle".*>Figmig trial<\/textPath>/);
  }
});

test('only a live single leaf may defer resize paint, and a newer page supersedes its refresh', () => {
  for (const mode of ['leaf', 'switch', 'unsafe', 'siblings', 'frame', 'missing-preview']) {
    const node = { id: 'a', type: mode === 'frame' ? 'FRAME' : 'RECTANGLE', pageId: 'p', width: 110 };
    const state = {
      nodeResize: { nodeId: 'a', pointerId: 1, active: true, changed: true, snapshot: { ...node, width: 100 } },
      pageId: 'p', selectedId: 'a',
      inspectorMutationPreview: mode === 'missing-preview' ? null : { kind: 'layout', nodeId: 'a' },
    };
    const frames = [], calls = [];
    const api = load({
      state, nodeById: new Map([['a', node]]), nodeRecordGeometryChanged: () => true,
      transformReleaseNeedsUpdate: () => false, clearAndSyncSmartGuides: noop, el: { sceneStage: null },
      incrementalDeriveNodeIsSafe: () => mode !== 'unsafe', pendingSoftDeriveNodeIds: mode === 'siblings' ? ['a', 'b'] : ['a'],
      documentContentRevision: 7, documentBranchCommitRefreshToken: 0,
      window: { requestAnimationFrame: callback => frames.push(callback) },
      finalizeInteractiveDerivedCaches: () => calls.push('derive'), persistLocalScene: () => calls.push('save'),
      renderSidebarPanel: () => calls.push('layers'), renderInspector: () => calls.push('inspector'),
      renderCanvas: () => calls.push('draw'), refreshAfterNodeMutation: options => {
        assert.equal(options.preserveCurrentCanvasOnPendingRaster, true);
        calls.push('refresh');
      },
    }, 'finishNodeResize', 'scheduleDocumentBranchCommitRefresh');
    assert.equal(api.finishNodeResize(up(110)), true);
    assert.equal(state.nodeResize, null);
    if (mode === 'leaf' || mode === 'switch') {
      frames.shift()();
      assert.deepEqual(calls, ['save']);
      if (mode === 'switch') state.pageId = 'other';
      frames.shift()();
      assert.deepEqual(calls, mode === 'switch' ? ['save'] : ['save', 'refresh']);
    } else {
      assert.deepEqual(calls, ['derive', 'save', 'layers', 'inspector', 'draw'], mode);
    }
    assert.equal(frames.length, 0);
  }
});
