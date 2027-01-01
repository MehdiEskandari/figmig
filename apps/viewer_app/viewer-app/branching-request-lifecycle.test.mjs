import { inspectorSessionHarnessSource } from './inspector-session-test-support.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { fetchBranchReviewerCandidates, buildBranchReviewRequest, updateBranchReviewerSelection } from './branch-reviewers.js';
const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const initial = source.match(/    const branching = \{\n[\s\S]*?\n    \};/)[0];
const section = source.slice(source.indexOf('    function branchingContextKey'), source.indexOf('    function versionHistoryRecordId'));
const declarations = [...section.matchAll(/    (?:async )?function (\w+)\([^\n]*\) \{\n[\s\S]*?\n    \}\n/g)].map(match => ({name:match[1],text:match[0]}));
const exposed = declarations.map(item => item.name).join(',');
const positionGuards = source.slice(source.indexOf('    function cancelInspectorPositionBeforeTransition('), source.indexOf('    function getInspectorPositionContext('));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const json = payload => ({ok:true,status:200,json:async()=>payload});
const branch = (extra={}) => ({id:'branch-a',name:'Original',status:'active',serverOwned:true,reviewStatus:'draft',createdBy:'Fixture',mainDocumentId:'doc-a',branchDocumentId:'branch-doc',...extra});
function harness(options={}) {
  const calls=[], timers=[], viewerContext={me:{id:'actor-a'},documentId:'doc-a',manifestUrl:'/manifest-a'}, state={persistenceKey:'file-a'};
  const context={AbortController,DOMException,URL,Date,Map,Set,Promise,console,viewerContext,state,
    inspectorPositionWriting:0,inspectorPositionTransitioning:false,inspectorPositionEpoch:0,
    inspectorPositionUi:{cancelInteractions:()=>calls.push(['position-cancel'])},
    inspectorPositionTransactions:{cancel:()=>calls.push(['position-transaction-cancel'])},
    window:{FigmaViewerApi:{apiFetch:async(path,init)=>{calls.push(['fetch',path,init]);return options.fetch?options.fetch(path,init):json({});}},FigmigEditorUI:{publishProjectMenu:()=>calls.push(['project'])},location:{href:'https://fixture.test/design/?doc=doc-a',assign:value=>calls.push(['navigate',value]),reload:()=>calls.push(['reload'])},history:{replaceState:()=>{}},crypto:{randomUUID:()=> 'operation-fixture'},navigator:{clipboard:{writeText:options.copy|| (async value=>calls.push(['copy',value]))}},setTimeout:callback=>{timers.push(callback);return timers.length;},clearTimeout:()=>{},requestAnimationFrame:callback=>{timers.push(callback);return timers.length;}},
    document:{body:{classList:{add:()=>{},remove:()=>{}}}},
    versionHistoryAuthor:()=> 'Fixture',currentFileName:()=> 'Main fixture',formatVersionHistoryTime:()=> 'Now',
    cloneHistoryValue:value=>structuredClone(value),renderBranchingModal:()=>calls.push(['publish']),renderSidebar:()=>calls.push(['sidebar']),flashToolHint:(...args)=>calls.push(['hint',...args]),
    openVersionHistoryDatabase:options.openDatabase|| (async()=>{throw Error('Unexpected DB');}),
    fetchBranchReviewerCandidates,buildBranchReviewRequest,updateBranchReviewerSelection,
    versionHistory:{open:false,records:[],storageScopeKey:'history-a',indexedDbHydrated:true,restoreOperationIdsByEntry:new Map(),serverPreviewCache:new Map()},
    localHistory:{undo:[],redo:[]},CONST:{LOCAL_HISTORY_LIMIT:50},
    createLocalHistorySnapshot:label=>({label,nodes:[],pages:[],localObjects:[],comments:[],rulerGuides:[]}),
    restoreLocalHistorySnapshot:(snapshot,opts)=>{calls.push(['restore',snapshot,opts]);return true;},
    render:(...args)=>calls.push(['render',...args]),persistLocalScene:()=>calls.push(['persist']),
    persistVersionHistoryRecords:()=>calls.push(['checkpoint']),versionHistoryRecordId:()=> 'checkpoint-fixture',
    loadVersionHistoryRecords:()=>{},readIndexedVersionHistoryRecords:async()=>[],versionHistoryStorageKey:()=> 'history-fixture',
  };
  vm.runInNewContext(initial+'\n'+positionGuards+'\n'+inspectorSessionHarnessSource()+'\n'+declarations.map(item=>item.text).join('\n')+'\nglobalThis.api={branching,'+exposed+'};',context);
  const api=context.api;api.ensureBranchingContext();api.branching.records=[branch()];api.branching.loaded=true;
  return {api,calls,timers,viewerContext,state,context,retire(){viewerContext.me={id:'actor-b'};api.ensureBranchingContext();viewerContext.me={id:'actor-a'};api.ensureBranchingContext();}};
}
function readContext(h) {const controller=new AbortController();return {controller,context:h.api.branchingRequestContext({signal:controller.signal,isCurrent:()=>!controller.signal.aborted})};}

test('late server rename JSON cannot mutate a replacement actor/document or announce success',async()=>{
  const body=deferred(),h=harness({fetch:()=>({ok:true,status:200,json:()=>body.promise})});
  const old=h.api.branching.records[0],running=h.api.renameLocalBranch(old.id,'New');await tick();h.retire();
  const replacement=branch({name:'Replacement context'});h.api.branching.records=[replacement];
  body.resolve({id:old.id,name:'Late',status:'active'});assert.equal(await running,false);
  assert.equal(old.name,'Original');assert.equal(replacement.name,'Replacement context');assert.equal(h.calls.some(call=>call[0]==='hint'||call[0]==='sidebar'),false);
});
test('issued rename can complete in its current document without controlling a newer modal',async()=>{
  const body=deferred(),h=harness({fetch:()=>({ok:true,status:200,json:()=>body.promise})});
  const running=h.api.renameLocalBranch('branch-a','Accepted');await tick();body.resolve({id:'branch-a',name:'Accepted',status:'active'});
  assert.equal(await running,true);assert.equal(h.api.branching.records[0].name,'Accepted');
  assert.equal(h.calls.filter(call=>call[0]==='fetch').length,1);
  assert.doesNotMatch(section.slice(section.indexOf('    async function renameLocalBranch'),section.indexOf('    async function archiveLocalBranch')),/closeBranchingModal|openBranchingManager/);
});
test('cancelled list request cannot block reopen or overwrite the new list/loading state',async()=>{
  const first=deferred(),second=deferred();let count=0;
  const h=harness({fetch:()=>++count===1?first.promise:second.promise});h.api.branching.loaded=false;
  const old=readContext(h),oldLoad=h.api.loadBranchingRecords(old.context);old.controller.abort();
  const fresh=readContext(h),freshLoad=h.api.loadBranchingRecords(fresh.context);
  first.resolve(json({branches:[{id:'obsolete',name:'Old'}]}));await oldLoad;
  assert.equal(h.api.branching.loading,true);assert.equal(h.api.branching.loaded,false);
  second.resolve(json({branches:[{id:'fresh',name:'Fresh'}]}));await freshLoad;
  assert.equal(h.api.branching.loading,false);assert.equal(h.api.branching.records[0].id,'fresh');
});
test('cancelled review body cannot replace a newly reopened review cache',async()=>{
  const oldBody=deferred();let count=0;
  const h=harness({fetch:()=>++count===1?{ok:true,status:200,json:()=>oldBody.promise}:json({changed_count:2,changes:[],branch:{review_status:'approved'}})});
  const old=readContext(h),oldRead=h.api.loadServerBranchReview('branch-a',old.context);await tick();old.controller.abort();
  await h.api.loadServerBranchReview('branch-a',readContext(h).context);
  oldBody.resolve({changed_count:99,changes:[],branch:{review_status:'draft'}});assert.equal(await oldRead,null);
  assert.equal(h.api.branching.serverReviewById.get('branch-a').changed_count,2);assert.equal(h.api.branching.records[0].reviewStatus,'approved');
});
test('reviewer request pagination cannot dispatch further requests after scope retirement',async()=>{
  const body=deferred(),h=harness({fetch:()=>({ok:true,status:200,json:()=>body.promise})});
  const pending=h.api.loadServerBranchReviewerCandidates('branch-a');await tick();h.retire();
  body.resolve({workspace_id:'workspace-a'});await pending;
  assert.equal(h.calls.filter(call=>call[0]==='fetch').length,1);assert.equal(h.api.branching.reviewerCandidatesById.size,0);
});
test('old reviewer completion cannot clear reopened same-branch loading or publish old candidates',async()=>{
  const bodies=[deferred(),deferred()];let count=0;
  const h=harness({fetch:path=>path==='/v1/documents/doc-a'?{ok:true,status:200,json:()=>bodies[count++].promise}:json(path.includes('/members')?{members:[{user_id:'peer',display_name:'Peer'}]}:{shares:[]})});
  const old=readContext(h),first=h.api.loadServerBranchReviewerCandidates('branch-a',{},old.context);await tick();old.controller.abort();
  const fresh=readContext(h),second=h.api.loadServerBranchReviewerCandidates('branch-a',{},fresh.context);await tick();
  bodies[0].resolve({workspace_id:'workspace-a'});await first;
  assert.equal(h.api.branching.reviewerLoadingId,'branch-a');
  bodies[1].resolve({workspace_id:'workspace-a'});await second;
  assert.equal(h.api.branching.reviewerLoadingId,'');assert.equal(h.api.branching.reviewerCandidatesById.get('branch-a')[0].id,'peer');
});
test('retired IndexedDB opening cannot write replacement document records under the captured key',async()=>{
  const database=deferred(),calls=[],h=harness({openDatabase:()=>database.promise});
  const writing=h.api.writeBranchingRecords();h.retire();h.state.persistenceKey='file-b';
  database.resolve({transaction(){calls.push('transaction');throw Error('must not run');},close(){calls.push('close');}});
  await assert.rejects(writing,{name:'AbortError'});assert.deepEqual(calls,['close']);
});
test('deferred reload after update-from-main is fenced even after a successful response',async()=>{
  const h=harness();h.api.branching.serverReviewById.set('branch-a',{changes:[],main_head_seq:1,branch_head_seq:2});
  assert.equal(await h.api.updateServerBranchFromMain('branch-a'),true);assert.equal(h.timers.length,1);
  h.retire();h.timers[0]();assert.equal(h.calls.some(call=>call[0]==='reload'),false);
});
test('active-branch changes preserve command scope and metadata uses API change_kind without copying replicas',()=>{
  const h=harness(),owner=h.api.branchingRequestContext();h.api.branching.activeId='branch-a';assert.equal(owner.isCurrent(),true);
  h.api.branching.serverReviewById.set('branch-a',{changes:[{page_id:'page-a',change_kind:'modified',conflict:true}],changed_count:1});
  const snapshot=h.api.getBranchingSnapshot('branch-a');assert.equal(snapshot.review.changes[0].kind,'modified');assert.equal(snapshot.review.ready,true);
  assert.equal(JSON.stringify(snapshot).includes('baseSnapshot'),false);assert.equal(snapshot.activeBranchId,'branch-a');
});
test('adapter creation defers later-declared native menu closures until an action actually occurs',()=>{
  assert.match(section,/closeOtherMenus: \(\) => closeSidebarProjectMenu\(\)/);
  assert.doesNotMatch(section,/branching\.(modalMode|tab|rowMenuId|renameId|reviewId|reviewOperation)/);
  assert.doesNotMatch(source,/branchingModalRoot.*(?:innerHTML|addEventListener)/);
});

function memoryDatabase(writes) {
  return async()=>({close(){},transaction(){const transaction={objectStore:()=>({put:(value,key)=>{writes.push({value:structuredClone(value),key});queueMicrotask(()=>transaction.oncomplete());}})};return transaction;}});
}
test('local branch create, archive, restore, Main and merge retain independent replicas and history checkpoints',async()=>{
  const writes=[],h=harness({openDatabase:memoryDatabase(writes)});h.viewerContext.documentId='';h.api.ensureBranchingContext();h.api.branching.loaded=true;
  let document={nodes:[{id:'node-a',x:0}],pages:[{id:'page-a'}],localObjects:[],comments:[],rulerGuides:[],pageId:'page-a',selectedId:'node-a'};
  h.context.createLocalHistorySnapshot=label=>({...structuredClone(document),label});
  h.context.restoreLocalHistorySnapshot=(snapshot,options)=>{assert.equal(options.persist,false);assert.equal(options.render,false);document=structuredClone(snapshot);return true;};
  assert.equal(await h.api.createLocalBranch('Experiment'),true);
  const record=h.api.branching.records[0],id=record.id;
  assert.equal(h.api.branching.activeId,id);assert.equal(record.baseSnapshot.nodes[0].x,0);
  document.nodes[0].x=42;h.context.localHistory.undo.push({label:'Branch edit'});
  assert.equal(await h.api.archiveLocalBranch(id),true);assert.equal(h.api.branching.activeId,'');assert.equal(record.status,'archived');
  assert.equal(document.nodes[0].x,0);assert.equal(record.snapshot.nodes[0].x,42);assert.equal(record.baseSnapshot.nodes[0].x,0);
  assert.equal(await h.api.restoreArchivedBranch(id),true);assert.equal(await h.api.openLocalBranch(id),true);
  assert.equal(document.nodes[0].x,42);assert.equal(h.context.localHistory.undo.at(-1).label,'Branch edit');
  assert.equal(await h.api.openMainFile(),true);assert.equal(document.nodes[0].x,0);
  assert.equal(await h.api.mergeLocalBranch(id),true);assert.equal(record.status,'merged');assert.equal(h.api.branching.activeId,'');
  assert.equal(document.nodes[0].x,42);assert.equal(h.context.localHistory.undo.at(-1).nodes[0].x,0);
  assert.equal(h.context.localHistory.undo.at(-1).label,'Before merging Experiment');
  assert.equal(h.context.versionHistory.records[0].title,'Branch merged · Experiment');
  assert.equal(writes.every(write=>write.key==='file-a:branches:v1'),true);assert.equal(writes.at(-1).value.branches[0].status,'merged');
  assert.equal(h.calls.filter(call=>call[0]==='persist').length,1);
});
test('local conflicting merge leaves Main and the branch unchanged with its review still actionable',async()=>{
  const h=harness();h.viewerContext.documentId='';h.api.ensureBranchingContext();h.api.branching.loaded=true;
  const snapshot=x=>({nodes:[{id:'node-a',x}],pages:[],localObjects:[],comments:[],rulerGuides:[]});
  const record=branch({serverOwned:false,baseSnapshot:snapshot(0),snapshot:snapshot(2)});h.api.branching.records=[record];
  h.context.createLocalHistorySnapshot=()=>snapshot(1);
  assert.equal(await h.api.mergeLocalBranch(record.id),false);assert.equal(record.status,'active');
  assert.equal(h.calls.some(call=>call[0]==='restore'||call[0]==='persist'),false);
  assert.equal(h.api.getBranchingSnapshot(record.id).review.localConflicts[0].key,'node-a');
});

test('actual branch and Main navigation cancel Position before capturing outgoing history and replacing records',async()=>{
  for(const destination of ['branch','main']){
    const h=harness({openDatabase:memoryDatabase([])});h.viewerContext.documentId='';h.api.ensureBranchingContext();h.api.branching.loaded=true;
    const snapshot=x=>({nodes:[{id:'node-a',x}],pages:[],localObjects:[],comments:[],rulerGuides:[]});
    const record=branch({serverOwned:false,baseSnapshot:snapshot(0),snapshot:snapshot(20)});
    h.api.branching.records=[record];h.api.branching.mainSnapshot=snapshot(0);
    h.api.branching.activeId=destination==='main'?record.id:'';
    let document=snapshot(99);const order=[];
    h.context.inspectorPositionUi.cancelInteractions=()=>{order.push('cancel-ui');document=snapshot(10);};
    h.context.inspectorPositionTransactions.cancel=()=>order.push('cancel-transaction');
    h.context.createLocalHistorySnapshot=label=>{order.push('snapshot');return {...structuredClone(document),label};};
    h.context.restoreLocalHistorySnapshot=value=>{order.push('restore');document=structuredClone(value);return true;};
    assert.equal(await(destination==='main'?h.api.openMainFile():h.api.openLocalBranch(record.id)),true);
    assert.deepEqual(order.slice(0,3),['cancel-ui','cancel-transaction','snapshot']);
    assert.ok(order.indexOf('restore')>order.indexOf('snapshot'));
    assert.equal((destination==='main'?record.snapshot:h.api.branching.mainSnapshot).nodes[0].x,10,'Outgoing replica excludes the cancelled preview');
    assert.equal(document.nodes[0].x,destination==='main'?0:20);
  }
});
