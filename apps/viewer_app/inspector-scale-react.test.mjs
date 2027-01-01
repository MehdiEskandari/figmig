import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInspectorScaleReactAdapter } from './viewer-app/inspector-scale-react-adapter.js';
import { parseInspectorScaleField } from './viewer-app/inspector-scale-field-policy.js';
import { scalePublicationTouchesSession } from './viewer-app/inspector-scale-source-revision.js';
import { createImmediateLocalPresentation } from './state/immediate-local-presentation.js';
import { viewerFunctionSource } from './viewer-app/viewer-function-test-support.mjs';
import { SCALE_ANCHORS, scaleRectFromFactor, scaleDocumentBranchSnapshots } from './viewer-app/scale-tool-utils.js';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/inspector-scale/store';",
  resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorScaleStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function fixture() {
  const context = { scopeKey: 'file:actor', pageId: 'page', selectionKey: 'root', routeKey: 'scale', generation: 1,
    sessionKey: 'native-session', sourceRevision: '0', editable: true, available: true };
  const values = { width: 100, height: 50, factor: 1 }, options = Object.freeze([0.25, 0.5, 1, 2, 3, 10]);
  const anchor = { isConnected: true, getBoundingClientRect: () => ({ right: 200, bottom: 300 }) }, writes = [], errors = [];
  let before = null, during = null, anchorIndex = 4;
  const engine = createInspectorScaleReactAdapter({ context: () => ({ ...context }), factorOptions: options, ownsAnchor: value => value === anchor,
    read: () => ({ values: Object.freeze({ ...values }), display: Object.freeze({ width: String(values.width), height: String(values.height), factor: `${values.factor}x` }),
      anchorIndex, anchors: Object.freeze(SCALE_ANCHORS.map(row => Object.freeze({ ...row }))), factorOptions: options }),
    execute(command, guard) {
      before?.();if (!guard()) return false;
      if (command.kind === 'close') { context.available = false;return true; }
      if (command.kind === 'interact') return true;
      if (command.kind === 'anchor') { anchorIndex = command.index;return true; }
      const factor = command.kind === 'factor' ? command.value : command.field === 'factor' ? command.value : command.value / (command.field === 'width' ? 100 : 50);
      values.factor = factor;values.width = 100 * factor;values.height = 50 * factor;
      context.sourceRevision = String(Number(context.sourceRevision) + 1);writes.push(command);during?.();return true;
    },
  });
  const store = createInspectorScaleStore(error => errors.push(error));store.getState().connect(engine);
  return { context, values, anchor, writes, errors, engine, store, token: () => store.getState().token,
    before: callback => { before = callback; }, during: callback => { during = callback; } };
}

test('Scale parses complete bounded expressions and rejects partial inputs, junk and incompatible units', () => {
  for (const [field, text, result] of [['factor', '1.25x', 1.25], ['factor', '2*(3+1)X', 8], ['factor', '1e-3x', 0.001],
    ['width', '2*(30px+20px)', 100], ['height', '1,5*20', 30], ['factor', '0', 0], ['width', '-5', -5], ['factor', '--3', 3]])
    assert.equal(parseInspectorScaleField(field, text), result);
  for (const text of ['3junk', 'https://a/3', '2+', '1e', '-', '2/0', 'Infinity', '2x+1x', '150%', '2px', '2°'])
    assert.equal(parseInspectorScaleField('factor', text), null, text);
  assert.equal(parseInspectorScaleField('width', '50%'), null);
  assert.equal(parseInspectorScaleField('height', '3x'), null);
  assert.equal(parseInspectorScaleField('factor', '1'.repeat(513)), null);
});
test('Scale retains authored drafts through native publications, commits once and does not write on invalid/IME-like partial cancellation', () => {
  const h = fixture(), token = h.token();h.store.getState().begin(token, 'factor');h.store.getState().draft(token, 'factor', '2x');
  h.store.getState().publish();assert.equal(h.store.getState().edit.draft, '2x');
  assert.equal(h.store.getState().finish(token, 'factor', h.anchor, 'enter'), true);
  assert.equal(h.store.getState().snapshot.values.width, 200);assert.equal(h.store.getState().token, token);
  assert.equal(h.store.getState().finish(token, 'factor', h.anchor, 'blur'), true);assert.equal(h.writes.length, 1);
  h.store.getState().begin(token, 'width');h.store.getState().draft(token, 'width', '3+');
  assert.equal(h.store.getState().finish(token, 'width', h.anchor, 'enter'), false);assert.equal(h.store.getState().edit.invalid, true);
  assert.equal(h.store.getState().finish(token, 'width', h.anchor, 'escape'), true);assert.equal(h.store.getState().edit, null);
  assert.equal(h.writes.length, 1);assert.deepEqual(h.errors, []);
});
test('Scale observes and latches every source/scope departure, including branch revisions and readonly ABA', () => {
  for (const field of ['scopeKey','pageId','selectionKey','routeKey','generation','sessionKey','sourceRevision','editable','available']) {
    const h = fixture(), token = h.token(), old = h.context[field];
    h.context[field] = typeof old === 'boolean' ? !old : typeof old === 'number' ? old + 1 : old + ':other';
    assert.equal(h.engine.isCurrent(token), false, field);h.context[field] = old;
    assert.equal(h.engine.isCurrent(token), false, field);assert.equal(h.store.getState().command(token, { kind: 'factor', value: 2 }, h.anchor), false);
    assert.deepEqual(h.writes, []);
  }
});
test('Scale rejects foreign anchors, unknown factor/anchor intents, reentry and pre-write actor changes', () => {
  const h = fixture(), token = h.token();
  for (const command of [{ kind: 'factor', value: 17 }, { kind: 'anchor', index: -1 }, { kind: 'anchor', index: 2.5 }, { kind: 'field', field: 'bad', value: 2 }, { kind: 'unknown' }])
    assert.equal(h.store.getState().command(token, command, h.anchor), false);
  assert.equal(h.store.getState().command(token, { kind: 'factor', value: 2 }, {}), false);
  h.during(() => { h.store.getState().publish();assert.equal(h.store.getState().command(token, { kind: 'factor', value: 3 }, h.anchor), false); });
  assert.equal(h.store.getState().command(token, { kind: 'factor', value: 2 }, h.anchor), true);assert.equal(h.writes.length, 1);
  h.before(() => { h.context.scopeKey = 'different-actor'; });
  assert.equal(h.store.getState().command(token, { kind: 'factor', value: 3 }, h.anchor), false);assert.equal(h.writes.length, 1);
});
test('readonly Scale can inspect anchors and close; scope loss retires menus and drafts', () => {
  const h = fixture();h.context.editable = false;h.store.getState().publish();const token = h.token();
  assert.equal(h.store.getState().begin(token, 'factor'), false);
  assert.equal(h.store.getState().command(token, { kind: 'factor', value: 2 }, h.anchor), false);
  assert.equal(h.store.getState().command(token, { kind: 'anchor', index: 0 }, h.anchor), true);
  assert.equal(h.store.getState().snapshot.anchorIndex, 0);assert.equal(h.store.getState().openMenu(token, h.anchor), true);
  h.context.available = false;h.store.getState().publish();assert.equal(h.store.getState().menu, null);assert.equal(h.store.getState().token, null);
  assert.deepEqual(h.writes, []);
});
test('Scale cohort observation consumes actual native packets and ignores unrelated owners plus its own preparation phase', () => {
  const session = { owner: 'document', sourceId: 'root', baselineSnapshots: new Map([['root',{}],['child',{}]]) }, seen = [];
  const immediate = createImmediateLocalPresentation();immediate.subscribe('inspector', packet => seen.push(scalePublicationTouchesSession(packet, session)));
  for (const [owner,targetId,source,phase,parentId] of [['document','child','inspector-document-scale','start',null],
    ['document','child','canvas','update',null],['document','new-child','structure','commit','root'],['document','other','canvas','update',null],['local','child','canvas','update',null]])
    immediate.publish({ owner, targetId, source, phase, kind: 'geometry', record: { id: targetId, parentId }, previousRecord: { id: targetId } });
  assert.deepEqual(seen, [false,true,true,false,false]);
});
test('actual native Scale applies its real branch math and rejects a revoked source after preparing geometry before history/installation', () => {
  const source = readFileSync(new URL('./viewer-app.js', import.meta.url), 'utf8');
  for (const revoke of [false,true]) {
    const root = { id:'root', parentId:'page', pageId:'page', type:'FRAME', x:10,y:20,width:100,height:50,strokeWeight:2 };
    const child = { id:'child', parentId:'root', pageId:'page', type:'RECTANGLE', x:30,y:30,width:20,height:10,strokeWeight:1 };
    const baseline = new Map([['root',root],['child',child]]), records = new Map([...baseline].map(([id,node])=>[id,structuredClone(node)]));
    const session = { key:'document:root', owner:'document', sourceId:'root', rootIds:['root'], baselineRoot:structuredClone(root), baselineSnapshots:baseline, factor:1,anchorIndex:0,interacted:false };
    const phases = [], writes = [];let allowed = true;
    const env = { performance, ensureScaleToolSession:()=>session, scaleToolCurrentBranchSnapshots:()=>new Map([...records].map(([id,node])=>[id,structuredClone(node)])),
      nextImmediatePointerInteractionId:()=> 'actual:scale', publishScaleToolSessionPhase:(_session,_before,options)=>phases.push(options.phase),
      scaleToolAudit: { factorCommits:0,fastCommits:0,fullCommits:0,maxApplyMs:0 }, CONST:{DOCUMENT_RESIZE_MIN_SIZE:1},
      scaleRectFromFactor,scaleDocumentBranchSnapshots,roundScaleMetric:value=>Math.round(value*1e6)/1e6,
      normalizedNativeToolGeometryNode(node) { if(revoke)allowed=false;return node; },nodeWithGeneratedRoundedRectPath:node=>node,
      scaleToolFastDocumentCommitEligible:()=>false,
      syncNodeBranchRecords(entries) { writes.push(entries);entries.forEach(entry=>records.set(entry.nodeId,entry.node));return true; },
      roundMetric:(value,precision=2)=>Math.round(value*10**precision)/10**precision,
      syncScaleToolInspectorDom(){},publishScenePerformanceAuditSnapshot(){},
    };
    const apply = Function('env',`with(env){return (${viewerFunctionSource(source,'applyScaleToolFactor')});}`)(env);
    assert.equal(apply(2,{isCurrent:()=>allowed}),!revoke);
    assert.deepEqual(phases,revoke?['start','cancel']:['start','commit']);
    if(revoke) {assert.deepEqual(writes,[]);assert.equal(session.factor,1);assert.equal(session.interacted,false);assert.deepEqual([...records],[...baseline]);}
    else {assert.equal(writes.length,1);assert.equal(records.get('root').width,200);assert.equal(records.get('child').width,40);assert.equal(records.get('child').strokeWeight,2);}
  }
});
test('actual installed Scale factory retains the native session/catalog and fences role loss without DOM event replay', () => {
  const source = readFileSync(new URL('./viewer-app.js', import.meta.url),'utf8');
  const root={id:'root',pageId:'page',width:100,height:50},page={id:'page'},anchor={isConnected:true},store=createInspectorScaleStore(),writes=[];
  const session={key:'document:root',owner:'document',sourceId:'root',factor:1,anchorIndex:4,baselineRoot:root,baselineSnapshots:new Map([['root',root]])};
  const identities=new WeakMap();let identity=0,editable=true,actor=0;
  const env={state:{selectedId:'root',selectedLayerTreeIds:['root'],activeTool:'move',activeMoveTool:'scale',activeToolbarMode:'design'},
    inspectorScaleReady:true,inspectorScaleAttached:true,inspectorScaleSourceEpoch:0,inspectorPositionRecordVersions:new Map(),nativeInspectorScale:null,
    prototypePlayerSurface:false,versionHistory:{open:false},currentPage:()=>page,ensureScaleToolSession:()=>session,
    nodeById:new Map([['root',root]]),contextMenuIdentity(value){if(!value)return 0;if(!identities.has(value))identities.set(value,++identity);return identities.get(value);},
    fileHeaderContextKey:()=> 'file',viewerSessionAllowsMutation:()=>editable,inspectorUiValue:()=>({tab:'design'}),
    localObjectForId:()=>null,scaleToolCurrentRect:()=>({width:root.width,height:root.height}),SCALE_ANCHORS,createInspectorScaleReactAdapter,
    utils:{formatMetric:String},roundMetric:v=>v,scaleToolFactorLabel:v=>`${v}x`,publishInspectorScale:()=>store.getState().publish(),
    document:{getElementById:()=>({contains:value=>value===anchor})},
    window:{FigmaViewerComments:{service:{getScopeEpoch:()=>actor}},FigmigEditorUI:{connectInspectorScale:engine=>store.getState().connect(engine)}},
    setActiveToolbarGroupItem(){env.state.activeMoveTool='move';},
    applyScaleToolFactor(value,options){if(!options.isCurrent())return false;writes.push(value);session.factor=value;root.width=100*value;root.height=50*value;env.inspectorScaleSourceEpoch++;return true;},
  };
  for(const name of ['getInspectorScaleContext','createNativeInspectorScale'])env[name]=Function('env',`with(env){return (${viewerFunctionSource(source,name)});}`)(env);
  env.createNativeInspectorScale();const token=store.getState().token;
  assert.equal(store.getState().snapshot.anchors.length,9);assert.equal(store.getState().snapshot.factorOptions.length,9);
  assert.equal(store.getState().command(token,{kind:'field',field:'width',value:100},anchor),true);assert.deepEqual(writes,[]);
  assert.equal(store.getState().command(token,{kind:'field',field:'height',value:100},anchor),true);assert.deepEqual(writes,[2]);
  assert.equal(store.getState().token,token);assert.equal(store.getState().snapshot.values.width,200);
  editable=false;assert.equal(store.getState().command(token,{kind:'factor',value:3},anchor),false);editable=true;actor++;
  assert.equal(store.getState().command(token,{kind:'factor',value:3},anchor),false);assert.deepEqual(writes,[2]);
});
