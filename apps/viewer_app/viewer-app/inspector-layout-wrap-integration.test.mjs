import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { autoLayoutLooseSelectionPlan, autoLayoutCommandCapability } from './auto-layout-command-capability.js';
import { createInspectorSessionCoordinator } from './inspector-session-coordinator.js';
import { createInspectorLayoutCommandExecutor } from './inspector-layout-command-executor.js';
import { layoutReactApi, createLayoutTestPresentation } from '../inspector/inspector-layout-react-test-support.mjs';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';
import { explicitAutoLayoutMode, resolveAutoLayoutChildContext } from './auto-layout-child-utils.js';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { inferLegacyAutoLayoutAlignment } from './auto-layout-alignment-utils.js';
import { layerTreeSceneIndexForStoredSibling, layerTreeSceneOrderFromPageRoots } from './layer-tree-order-utils.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { applyTypographyDraftToLocalTextRecord } from './typography-mutation-utils.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { planInspectorLayoutWrap } from './inspector-layout-wrap-plan.js';
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8'), bodies = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) bodies.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(visit); else if (value && typeof value === 'object') visit(value);
}
visit(parseAst(source));
const native = (name, env) => { assert.ok(bodies.has(name), name); return Function('env', `with(env){return (${bodies.get(name)});}`)(env); };
const clone = value => structuredClone(value), equivalent = (a,b) => JSON.stringify(a) === JSON.stringify(b), noop = () => {};
function harness() {
  const page = { id:'page', type:'PAGE', topLevelIds:['b','a'] };
  const documents = new Map([
    ['a',{id:'a',pageId:'page',parentId:'page',type:'FRAME',x:20,y:40,width:70,height:50,visible:true,childCount:1}],
    ['b',{id:'b',pageId:'page',parentId:'page',type:'RECTANGLE',x:130,y:20,width:40,height:80,visible:true}],
  ]);
  const state = { pageId:'page', selectedId:'a', localObjects:[], documentNodePreview:null };
  const locals = createLocalObjectRecordUtils({state,pageById:new Map([['page',page]]),currentPage:()=>page,
    sanitizeLocalObjectParentId:value=>value,worldRectForItem:record=>record,currentPageBackgroundColor:()=> '#FFF',rgbaParts:()=>({r:255,g:255,b:255,a:1})});
  state.localObjects=[locals.normalizeLocalObjectRecord({id:'local',kind:'rectangle',pageId:'page',parentId:'a',parentOwner:'document',x:25,y:45,width:10,height:10})];
  const events=[], localHistory={undo:[],redo:[]};let actor='actor-a', allowed=true, veto=false;
  const env={state,nodeById:documents,pageById:new Map([['page',page]]),pageNodeIds:new Map([['page',['a','b']]]),
    childrenById:new Map([['page',['b','a']],['a',[]]]),currentPage:()=>page,localHistory,inspectorRecordBatchDepth:0,
    autoLayoutLooseSelectionPlan,planInspectorLayoutWrap,planInspectorRecords,createSceneHierarchyModel,createLiveSceneHierarchyView,sceneNodeKey,
    computeAutoLayoutReflow,resolveAutoLayoutChildContext,resizeAffineRecordDimensions,explicitAutoLayoutMode,inferLegacyAutoLayoutAlignment,layerTreeSceneIndexForStoredSibling,layerTreeSceneOrderFromPageRoots,
    ...locals,applyTypographyDraftToLocalTextRecord,cloneNodeRecord:clone,cloneLocalObject:clone,documentRecordsEquivalent:equivalent,
    roundMetric:value=>Math.round(value*1000)/1000,localObjectForId:id=>state.localObjects.find(record=>record.id===id),
    nodeEffectivelyLocked:node=>!!node.locked,nodeEffectivelyVisible:node=>node.visible!==false,
    viewerSessionAllowsMutation:()=>allowed,getInspectorLayoutContext:()=>({scopeKey:actor}),
    prepareInspectorSessionMutation:()=>{events.push(['cancel-before-plan']); return !veto;},
    createLocalNodeId:()=> 'wrapper',nextDocumentNodeName:()=> 'Frame 1',
    inferredGridDimensions:()=>({columns:1,rows:1}),effectiveLayoutSizingModeForAxis:()=> 'FIXED',
    isHugSizingToken:value=>['AUTO','HUG'].includes(value),gridTrackSourceMetric:Number,
    withLocalHistorySuppressed:run=>run(),withRealtimeNodeMirrorSuppressed:run=>run(),
    syncNodeRecord(id,record) { assert.ok(env.inspectorRecordBatchDepth>0,'whole structural record installation remains silent');events.push(['write',id]);if(record)documents.set(id,record);else documents.delete(id);return true; },
    pushLocalHistorySnapshot(label,options) { events.push(['history']);localHistory.undo.push({label,...options,documents:clone([...documents]),locals:clone(state.localObjects),children:clone([...env.childrenById])});localHistory.redo=[]; },
    mirrorNodeMutationBatchToRealtime(entries) {events.push(['realtime',entries.map(entry=>entry.nodeId)]);env.afterMirror?.();},
    publishContextMenu:()=>events.push(['context']),syncSceneMetadata:()=>events.push(['metadata']),clearDerivedNodeCaches:()=>events.push(['cache']),
    buildComponentBrowserEntries:noop,sceneGraphView:null,
    layersUi:{changeLayerDisclosure:()=>events.push(['disclosure'])},
    setDocumentCommandSelection(ids) {state.selectedId=ids[0];events.push(['selection',...ids]);env.afterSelection?.();},
    persistLocalScene:()=>{events.push(['persist']);env.afterPersist?.();},flashToolHint:()=>events.push(['hint']),
  };
  for(const name of ['autoLayoutInfo','autoLayoutVisibleChildren','enableAutoLayoutNode','directChildLocalTransform',
    'autoLayoutPaintGeometry','autoLayoutReflowEntriesForDraft','localObjectFromInspectorDraft','addNodeToPageIndex','wrapLooseSelectionInAutoLayoutFrame']) env[name]=native(name,env);
  const solve=env.autoLayoutReflowEntriesForDraft;
  env.autoLayoutReflowEntriesForDraft=(...args)=>{events.push(['solve']);assert.equal(documents.has('wrapper'),false,'reflow plan precedes first canonical write');return solve(...args);};
  const plan=()=>autoLayoutLooseSelectionPlan({nodeById:documents,childrenById:env.childrenById,selectedIds:['a','b'],isLocked:node=>!!node.locked});
  return {env,state,documents,events,localHistory,plan,setActor:value=>{actor=value;},setAllowed:value=>{allowed=value;},setVeto:value=>{veto=value;}};
}

test('actual native wrap plans complete document/local reflow before one structural history and silent installation',()=>{
  const h=harness(), before={documents:clone([...h.documents]),locals:clone(h.state.localObjects)};
  h.env.afterMirror=()=>{
    assert.equal(h.documents.get('a').parentId,'wrapper');assert.equal(h.documents.get('b').parentId,'wrapper');
    assert.deepEqual(h.env.childrenById.get('wrapper'),['a','b']);
    assert.equal(h.documents.get('a').y,20);assert.equal(h.state.localObjects[0].y,25);
  };
  assert.equal(h.env.wrapLooseSelectionInAutoLayoutFrame(h.plan(),{isCurrent:()=>h.state.selectedId==='a'}),'wrapper');
  assert.equal(h.localHistory.undo.length,1);assert.equal(h.localHistory.undo[0].historyDomain,'layers-structure');
  assert.deepEqual(h.localHistory.undo[0].documents,before.documents);assert.deepEqual(h.localHistory.undo[0].locals,before.locals);
  assert.ok(h.events.findIndex(event=>event[0]==='solve')<h.events.findIndex(event=>event[0]==='history'));
  assert.ok(h.events.findIndex(event=>event[0]==='history')<h.events.findIndex(event=>event[0]==='write'));
  assert.equal(h.events.filter(event=>event[0]==='realtime').length,1);
  assert.equal(h.state.selectedId,'wrapper');assert.ok(h.events.some(event=>event[0]==='persist'),'intentional selection may retire UI context without blocking own success');
});

test('missing or newly locked requested member and publishing-owner veto reject wrap without history or partial records',()=>{
  for(const change of ['missing','locked','busy']) {
    const h=harness(), plan=h.plan();
    if(change==='missing')h.documents.delete('b');if(change==='locked')h.documents.set('b',{...h.documents.get('b'),locked:true});if(change==='busy')h.setVeto(true);
    const before=clone([...h.documents]);assert.equal(h.env.wrapLooseSelectionInAutoLayoutFrame(plan),null);
    assert.deepEqual([...h.documents],before);assert.equal(h.localHistory.undo.length,0);assert.equal(h.events.some(event=>event[0]==='write'),false);
  }
});

test('capture follows foreign preview cancellation and pure reflow refuses an absent affected record before history',()=>{
  const h=harness(), old=h.plan();h.env.prepareInspectorSessionMutation=()=>{h.documents.set('a',{...h.documents.get('a'),x:30});return true;};
  assert.equal(h.env.wrapLooseSelectionInAutoLayoutFrame(old),'wrapper');assert.equal(h.documents.get('wrapper').x,30);
  assert.equal(h.localHistory.undo[0].documents.find(([id])=>id==='a')[1].x,30);
  const rejected=harness();rejected.env.autoLayoutReflowEntriesForDraft=()=>[{nodeId:'missing',node:{id:'missing',pageId:'page'}}];
  assert.equal(rejected.env.wrapLooseSelectionInAutoLayoutFrame(rejected.plan()),null);assert.equal(rejected.localHistory.undo.length,0);assert.equal(rejected.events.some(event=>event[0]==='write'),false);
});

test('after complete structural publication an actor or source replacement suppresses old selection/persist/hint without rollback',()=>{
  for(const replacement of ['actor','record','selection']) {
    const h=harness();h.env.afterMirror=()=>{
      if(replacement==='actor')h.setActor('actor-b');
      if(replacement==='record')h.documents.set('a',{...h.documents.get('a'),name:'peer'});
      if(replacement==='selection')h.state.selectedId='b';
    };
    assert.equal(h.env.wrapLooseSelectionInAutoLayoutFrame(h.plan(),{isCurrent:()=>h.state.selectedId==='a'}),'wrapper');
    assert.equal(h.localHistory.undo.length,1);assert.equal(h.documents.get('a').parentId,'wrapper');
    assert.equal(h.events.some(event=>['selection','persist','hint'].includes(event[0])),false);
    if(replacement==='record')assert.equal(h.documents.get('a').name,'peer');
  }
});


test('intentional wrapper selection cannot authorize later persistence or hint after a reentrant selection replaces it',()=>{
  for(const phase of ['selection','persist']) {
    const h=harness();
    h.env[phase==='selection'?'afterSelection':'afterPersist']=()=>{h.state.selectedId='b';};
    assert.equal(h.env.wrapLooseSelectionInAutoLayoutFrame(h.plan(),{isCurrent:()=>h.state.selectedId==='a'}),'wrapper');
    assert.equal(h.documents.get('a').parentId,'wrapper','already-published structure remains committed');
    assert.equal(h.state.selectedId,'b','newer selection survives');
    assert.equal(h.events.filter(event=>event[0]==='persist').length,phase==='selection'?0:1);
    assert.equal(h.events.some(event=>event[0]==='hint'),false);
  }
});

function registeredWrapHarness() {
  const h=harness(), {env,state,documents}=h;
  documents.set('frame',{id:'frame',pageId:'page',parentId:'page',type:'FRAME',x:30,y:30,width:320,height:270,childCount:2});
  for(const [id,x,width] of [['a',54,90],['b',200,110]]) documents.set(id,{id,pageId:'page',parentId:'frame',type:'RECTANGLE',x,y:60,width,height:60,visible:true});
  env.childrenById.set('page',['frame']);env.childrenById.set('frame',['a','b']);env.childrenById.set('a',[]);
  state.localObjects=[env.normalizeLocalObjectRecord({id:'local',kind:'rectangle',pageId:'page',parentId:'frame',x:54,y:160,width:90,height:65})];
  state.selectedId='b';state.selectedLayerTreeIds=['a','b'];state.selectedLayerTreeId='b';
  env.inspectorLayoutEpoch=0;env.inspectorLayoutReady=true;env.inspectorLayoutAttached=true;env.prototypePlayerSurface=false;
  state.activeToolbarMode='design';env.versionHistory={open:false};env.inspectorUiValue=()=>({tab:'design'});
  env.fileHeaderContextKey=()=> 'document';env.window={};env.contextMenuIdentity=()=> '';
  env.inspectorSessions=createInspectorSessionCoordinator();env.prepareInspectorSessionMutation=native('prepareInspectorSessionMutation',env);
  env.getInspectorLayoutContext=native('getInspectorLayoutContext',env);
  env.selectedInspectorSelectionModel=()=>{const entries=state.selectedLayerTreeIds.map(id=>({owner:'document',sourceId:id,inspectorNode:documents.get(id)}));return{isMulti:true,entries,rootEntries:entries};};
  env.autoLayoutCommandCapability=autoLayoutCommandCapability;
  for(const name of ['looseAutoLayoutPlanForEntries','autoLayoutSelectionCommandPlan','executeInspectorLayoutFlow','pushLocalHistorySnapshot'])env[name]=native(name,env);
  env.CONST={LOCAL_HISTORY_LIMIT:100};h.localHistory.suppressRecordDepth=0;
  env.createLocalHistorySnapshot=(label,options)=>({label,...options,documents:clone([...documents])});
  env.data={pages:[env.currentPage()],stats:{}};env.nodes=[...documents.values()];
  env.currentPage=()=>env.pageById.get(state.pageId);
  env.pageFirstVisitReadiness={prune:()=>({releasedPending:false})};
  env.syncSceneMetadata=native('syncSceneMetadata',env);
  env.setMixedSceneCommandSelection=ids=>{state.selectedId=ids[0];state.selectedLayerTreeId=ids[0];state.selectedLayerTreeIds=ids.slice();h.events.push(['selection',...ids]);return true;};
  env.setDocumentCommandSelection=native('setDocumentCommandSelection',env);
  const store=layoutReactApi.createInspectorLayoutStore();
  env.inspectorLayoutWriting=0;env.inspectorLayoutInteractionId=null;env.inspectorLayoutTransactions={cancel:()=>true};
  env.inspectorLayoutUi={cancelInteractions:()=>store.getState().cancelInteractions()};
  env.cancelInspectorLayoutBeforeTransition=native('cancelInspectorLayoutBeforeTransition',env);
  env.inspectorSessions.register('layout',{interactionId:()=>env.inspectorLayoutInteractionId,writing:()=>env.inspectorLayoutWriting>0,
    requestCancel:()=>env.inspectorLayoutTransactions.cancel(),cancel:env.cancelInspectorLayoutBeforeTransition});
  const projector=createLayoutTestPresentation({nodeById:documents,childrenById:env.childrenById,autoLayoutInfo:env.autoLayoutInfo});
  const read=()=>projector.read({active:true,route:'multi',node:documents.get(state.selectedId),selection:env.selectedInspectorSelectionModel()});
  const execute=createInspectorLayoutCommandExecutor({getContext:env.getInspectorLayoutContext,
    read,flow:env.executeInspectorLayoutFlow});
  store.getState().connect({context:env.getInspectorLayoutContext,read,execute,menu:()=>[],variables:()=>[],format:String,parse:Number,
    begin:()=>{throw Error('structural command must not enter a scalar session');},preview:()=>false,finish:()=>true,hover:noop,uiChanged:noop});
  return {...h,store};
}

test('registered Toggle command wraps loose peers under a real frame through the current coordinator and history boundary',()=>{
  const h=registeredWrapHarness(),{store,documents,state}=h, previousPage=h.env.currentPage();
  assert.equal(store.getState().execute({kind:'toggle-auto-layout'}),true);
  assert.equal(documents.get('a').parentId,'wrapper');assert.equal(documents.get('b').parentId,'wrapper');
  assert.equal(h.localHistory.undo.length,1);assert.equal(state.selectedId,'wrapper');
  assert.notEqual(h.env.currentPage(),previousPage,'native metadata replaces the page identity during its own write');
  assert.equal(h.events.filter(event=>event[0]==='persist').length,1);
  assert.equal(h.events.filter(event=>event[0]==='hint').length,1);
});

test('metadata acknowledgement never adopts a later foreign page replacement or navigation',()=>{
  for(const phase of ['before-metadata','after-metadata','after-selection']) {
    const h=registeredWrapHarness(),{env,state,store}=h;
    const replace=()=>env.pageById.set('page',{...env.currentPage(),name:'foreign page'});
    if(phase==='before-metadata')env.publishContextMenu=replace;
    if(phase==='after-metadata')env.pageFirstVisitReadiness.prune=()=>{replace();return{releasedPending:false};};
    if(phase==='after-selection'){
      const select=env.setMixedSceneCommandSelection;
      env.setMixedSceneCommandSelection=(...args)=>{select(...args);replace();return true;};
    }
    assert.equal(store.getState().execute({kind:'toggle-auto-layout'}),true,'already installed structure remains committed');
    assert.equal(env.currentPage().name,'foreign page');
    assert.equal(state.selectedId,phase==='after-selection'?'wrapper':'b');
    assert.equal(h.events.some(event=>['persist','hint'].includes(event[0])),false,phase);
  }
});
