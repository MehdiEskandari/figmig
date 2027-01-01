import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as Y from 'yjs';
import { writeSharedRecord, sharedRecordToPlain } from './realtime-record-map.js';
import * as options from './inspector-options-data.js';
import { buildSelectionExportPlan } from './export-selection-utils.js';
import { createExportArchive, EXPORT_ARTIFACT_MAX_BYTES, EXPORT_ARCHIVE_MAX_BYTES } from './export-archive.js';
import { createCapturedExportOperation } from './export-operation.js';
import { sanitizeDownloadFilename } from './export-utils.js';
import { createInspectorExportNativeTestHarness, renderInspectorExportHost } from './inspector-export-react-test-support.mjs';
import { createInspectorEffectsNativeTestHarness } from './inspector-effects-react-test-support.mjs';

import { createLayoutNumericTestHarness } from '../inspector/inspector-layout-react-test-support.mjs';

const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `missing ${start}`);
  return source.slice(a, b);
}
const clone = (value) => JSON.parse(JSON.stringify(value));

test('typing loose-selection spacing stays pending until Enter instead of losing later digits', async () => {
  const children = [
    { id: 'a', type: 'RECTANGLE', pageId: 'page', parentId: 'set', x: 0, y: 0, width: 50, height: 20 },
    { id: 'b', type: 'RECTANGLE', pageId: 'page', parentId: 'set', x: 0, y: 40, width: 50, height: 20 },
  ];
  const h = await createLayoutNumericTestHarness({ records: children, selectedIds: ['a', 'b'] });
  try {
    assert.equal(h.store.getState().beginEdit('spacing:selection:y'), true);
    assert.equal(h.store.getState().edit.field.fixedScrub, false);
    for (const value of ['1', '10', '100', '100.']) {
      assert.equal(h.store.getState().setDraft(value), true);
      assert.equal(h.store.getState().edit.draft, value);
      assert.equal(h.calls.length, 0, 'Pending spacing must not mutate or remount the editor');
      assert.deepEqual(h.records(), h.original);
    }
    assert.equal(h.store.getState().finishEdit(), true);
    assert.equal(h.record('b').y, 120);assert.equal(h.record('a').y, 0);
    assert.equal(h.calls.length, 1);assert.equal(h.history.undo.length, 1);
    assert.deepEqual(h.terminals, ['commit']);
  } finally { h.dispose(); }
});

test('component-set spacing retains live typing and its native fixed-speed scrub policy', async () => {
  const children = [
    { id: 'a', type: 'RECTANGLE', pageId: 'page', parentId: 'set', x: 0, y: 0, width: 50, height: 20 },
    { id: 'b', type: 'RECTANGLE', pageId: 'page', parentId: 'set', x: 0, y: 40, width: 50, height: 20 },
  ];
  const set = await createLayoutNumericTestHarness({ records: [
    { id: 'set', type: 'COMPONENT_SET', kind: 'COMPONENT_SET', pageId: 'page', x: 0, y: 0, width: 100, height: 100 }, ...children,
  ] });
  try {
    assert.equal(set.store.getState().beginEdit('spacing:component-set:y'), true);
    assert.equal(set.store.getState().edit.field.fixedScrub, true, 'Component set spacing retains its fixed-speed policy');
    assert.equal(set.store.getState().setDraft('30'), true);
    assert.equal(set.record('b').y, 50, 'Component spacing remains a live numeric owner');
    set.store.getState().finishEdit(true);assert.deepEqual(set.records(), set.original);
  } finally { set.dispose(); }
});

test('Inspector selection geometry cannot include shadow overflow in spacing or transforms', () => {
  const records = [
    { id: 'a', pageId: 'page', x: -225, y: -355, width: 300, height: 52, effects: [{ type: 'DROP_SHADOW', radius: 4 }] },
    { id: 'b', pageId: 'page', x: -369, y: -216, width: 300, height: 220, effects: [{ type: 'DROP_SHADOW', radius: 4 }] },
  ];
  const state = { selectedLayerTreeId: 'a' };
  let direct = null;
  const deps = {
    state, nodeById: new Map(records.map((node) => [node.id, node])),
    currentPage: () => ({ id: 'page' }), concreteSingleDocumentSelectionId: () => direct,
    inspectorNodeForDocumentNode: (node) => node,
    clipRectFromNode: ({ x, y, width, height }) => ({ x, y, width, height }),
    displayRectForNode: () => { throw Error('paint overflow is not Inspector geometry'); },
    normalizedRenderRect: (rect) => rect,
    sceneDocumentProjectedWorldRect: (_node, rect, options) => {
      assert.equal(options.applyOwnTransform, true);
      return { ...rect, x: rect.x + 100 };
    },
    isFigmaNativeLineNode: () => false, sceneNodeKey: (owner, id) => `${owner}:${id}`,
    nodeEffectivelyLocked: () => false, documentNodeSelectableForMove: () => true,
    buildLayerTreeForPage: () => ({ byId: new Map(), sceneHierarchy: { entry: () => null } }),
    selectedMixedSceneEntries: () => records.map((node) => ({ kind: 'document', targetId: node.id, treeId: node.id, pageId: 'page' })),
  };
  const getSelection = Function(...Object.keys(deps), `${between('function selectedInspectorSelectionModel()', 'function inspectorSelectionPreviewRecords(')}; return selectedInspectorSelectionModel;`)(...Object.values(deps));
  const multi = getSelection();
  assert.equal(multi.entries[1].worldRect.y - (multi.entries[0].worldRect.y + multi.entries[0].worldRect.height), 87);
  assert.equal(multi.entries[0].worldRect.x, -125);
  direct = 'a';
  assert.deepEqual(getSelection().primary.worldRect, multi.entries[0].worldRect);
});

test('new Inspector and style-editor shadows use the live Figma 0/4/4/0 default', () => {
  let changed;
  const runtime = Function('inspectorEffectsCommands', 'cloneEffectList', 'commitSelectedNodeMutation', 'renderInspector', `
    ${between('function addEffectLayer(', 'function formatList(')}
    ${between('function defaultEffectStyleEditorRecord()', 'function openEffectStyleEditor(')}
    return { addEffectLayer, defaultEffectStyleEditorRecord };
  `)(createInspectorEffectsNativeTestHarness().env.inspectorEffectsCommands, clone, (mutate) => { changed = mutate({ effects: [] }); }, () => {});
  runtime.addEffectLayer();
  assert.deepEqual(changed.effects, [runtime.defaultEffectStyleEditorRecord()]);
  assert.deepEqual(changed.effects[0], {
    type: 'DROP_SHADOW', radius: 4, spread: 0, offset: { x: 0, y: 4 },
    color: 'rgba(0,0,0,0.25)', blendMode: 'NORMAL', visible: true, showShadowBehindNode: false,
  });
});

function harness({local=false}={}) {
  const records=[{id:'a',pageId:'page',width:300.125,height:52,x:-225,name:'A',type:'RECTANGLE'}, {id:'b',pageId:'page',width:300.125,height:220,x:-369,name:'B',type:'RECTANGLE'}];
  const author=new Y.Doc(),receiver=new Y.Doc(),shared=author.getMap('nodes'),batches=[],renders=[];
  author.on('update',update=>Y.applyUpdate(receiver,update));
  const h=createInspectorExportNativeTestHarness({documents:local?[clone(records[0])]:clone(records),locals:local?[{...clone(records[1]),kind:'rectangle',label:'B'}]:[],selectedIds:['a','b'],ports:{
    mirrorNodeMutationBatchToRealtime:changes=>{batches.push(clone(changes));author.transact(()=>changes.forEach(({nodeId,node})=>writeSharedRecord(shared,nodeId,node)),'export-test');},
    persistLocalScene:()=>renders.push('persist'),clearDerivedNodeCaches:()=>{throw Error('unexpected canvas rebuild');},localObjectFromInspectorDraft:()=>{throw Error('unexpected geometry projection');}
  }});
  h.env.publishInspectorSections=()=>{renders.push('inspector');h.env.publishInspectorExport();};
  return {...h,nodeById:h.env.nodeById,state:h.env.state,history:h.env.localHistory.undo,batches,renders,receiver,author,
    command:command=>h.store.getState().command(h.store.getState().token,command),normalize:h.env.createDefaultExportSetting};
}

test('actual selection commit owns every preset in one history/realtime batch without a canvas rebuild', () => {
  const h=harness();try{
    for(let i=0;i<3;i++)assert.equal(h.command({kind:'add'}),true);assert.equal(h.history.length,3);assert.equal(h.batches.length,3);assert.ok(h.batches.every(batch=>batch.length===2));
    for(const node of h.nodeById.values()){assert.deepEqual(node.exportSettings.map(setting=>[setting.constraintValue,setting.suffix]),[[3,'@3x'],[2,'@2x'],[1,'']]);assert.equal(node.width,300.125);assert.deepEqual(sharedRecordToPlain(h.receiver.getMap('nodes').get(node.id)),node);}
    const before=clone([...h.nodeById.values()]);assert.equal(h.command({kind:'format',index:0,value:'SVG'}),true);assert.ok([...h.nodeById.values()].every(node=>node.exportSettings[0].format==='SVG'));
    assert.deepEqual(h.history.at(-1).document,before);assert.equal(h.command({kind:'remove',index:1}),true);assert.ok([...h.nodeById.values()].every(node=>node.exportSettings.length===2));
    assert.equal(h.history.length,5);assert.equal(h.renders.filter(name=>name==='inspector').length,5);assert.equal(h.env.documentContentRevision,0);assert.deepEqual(h.errors,[]);
  }finally{h.author.destroy();h.receiver.destroy();}
});

test('mixed imported/local export replaces different lists without changing either geometry', () => {
  const h=harness({local:true});try{
    h.nodeById.get('a').exportSettings=[h.normalize({format:'SVG'})];h.store.getState().publish();const before=clone(h.state.localObjects[0]);
    assert.equal(h.store.getState().snapshot.mixed,true);assert.equal(h.command({kind:'add'}),true);assert.equal(h.store.getState().snapshot.mixed,false);
    const expected=[h.normalize()];assert.deepEqual(h.nodeById.get('a').exportSettings,expected);assert.deepEqual(h.state.localObjects[0],{...before,exportSettings:expected});
    assert.equal(h.history.length,1);assert.equal(h.env.documentContentRevision,0);assert.deepEqual(h.errors,[]);
  }finally{h.author.destroy();h.receiver.destroy();}
});

test('multi export renders real rows or mixed guidance without a primary-layer preview', () => {
  const h=harness();try{
    assert.equal(h.command({kind:'add'}),true);h.env.buildCurrentFrameExportPayload=()=>{throw Error('multi preview must not build a raster');};
    const shared=renderInspectorExportHost(h.store);assert.match(shared,/Export 2 layers/);assert.match(shared,/data-design-export-add="true"/);assert.match(shared,/design-export-row/);assert.doesNotMatch(shared,/design-export-preview/);
    h.nodeById.get('b').exportSettings[0]={...h.nodeById.get('b').exportSettings[0],format:'SVG'};h.store.getState().publish();const mixed=renderInspectorExportHost(h.store);
    assert.match(mixed,/Click \+ to replace mixed export settings/);assert.doesNotMatch(mixed,/design-export-row/);assert.doesNotMatch(mixed,/design-export-preview/);assert.deepEqual(h.errors,[]);
  }finally{h.author.destroy();h.receiver.destroy();}
});

test('actual Export dispatcher collects every row, publishes once and rejects changed-page batches', async () => {
  const nodes = [{ id: 'a', name: 'A', exportSettings: [{ format: 'PNG' }, { format: 'SVG' }] },
    { id: 'b', name: 'B', exportSettings: [{ format: 'JPG' }] }];
  const calls = [], downloads = [], hints = [];
  let page = 'page';
  const deps = { selectedInspectorSelectionModel: () => ({ isMulti: true, entries: nodes.map((inspectorNode) => ({ inspectorNode })) }),
    currentPage: () => ({ id: page }), buildSelectionExportPlan, createDefaultExportSetting: (value) => ({ ...value }),
    createInspectorExportOperation: () => createCapturedExportOperation(() => ({ page })),
    flashToolHint: (message) => hints.push(message),
    exportNodeWithSetting: async (node, setting, collect) => { calls.push([node.id, setting.format, collect]);
      return { filename: `${node.name}.${setting.format}`, blob: new Blob([setting.format]) }; },
    createExportArchive, sanitizeDownloadFilename, EXPORT_ARCHIVE_MAX_BYTES, EXPORT_ARTIFACT_MAX_BYTES,
    triggerBlobDownload: (blob, filename) => { downloads.push({ blob, filename }); return true; },
  };
  const run = Function(...Object.keys(deps), `let inspectorExportOperation = null;
    ${between('let inspectorExportRunning = false;', 'async function exportNodeWithSetting(')}
    return runSelectedNodeExport;`)(...Object.values(deps));
  assert.equal(await run(null), true);
  assert.deepEqual(calls, [['a', 'PNG', true], ['a', 'SVG', true], ['b', 'JPG', true]]);
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].blob.type, 'application/zip');
  const singleDeps = { ...deps,
    selectedInspectorSelectionModel: () => ({ isMulti: false, entries: [] }),
    exportSettingsOwnerForSource: (node) => node,
  };
  const single = Function(...Object.keys(singleDeps), `let inspectorExportOperation = null;
    ${between('let inspectorExportRunning = false;', 'async function exportNodeWithSetting(')}
    return runSelectedNodeExport;`)(...Object.values(singleDeps));
  const asset = { id: 'dev-asset', name: 'Dev asset' };
  assert.equal(await single(asset), true, 'single Dev Mode assets retain their default PNG download');
  assert.deepEqual(calls.at(-1), ['dev-asset', 'PNG', false]);
  assert.equal(asset.exportSettings, undefined, 'downloading does not author a preset');
  assert.equal(downloads.length, 1, 'a single download needs no archive');
  deps.exportNodeWithSetting = async () => { page = 'other'; return { filename: 'one', blob: new Blob(['a']) }; };
  const interrupted = Function(...Object.keys(deps), `let inspectorExportOperation = null;
    ${between('let inspectorExportRunning = false;', 'async function exportNodeWithSetting(')}
    return runSelectedNodeExport;`)(...Object.values(deps));
  assert.equal(await interrupted(null), false);
  assert.equal(downloads.length, 1, 'no partial archive can be published');
  assert.equal(hints.at(-1), 'Exported 3 files.', 'a retired run cannot overwrite the current workflow hint');
});
