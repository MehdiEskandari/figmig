import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const source = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const slice = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const native = [
  slice('    const versionHistory = {', '    const branching = {'),
  slice('    function captureVersionHistoryRequestOwner(', '    function branchingStorageKey('),
  slice('    function resetVersionHistoryScope()', '    function captureActiveBranchSnapshot('),
  slice('    async function saveVersionHistoryDialog(request)', '    async function runVersionHistoryAction('),
].join('\n');
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve=yes; reject=no; }); return {promise,resolve,reject}; }
const tick = () => new Promise(resolve => setImmediate(resolve));
class MutationError extends Error { constructor(status) { super(`mutation ${status}`); this.status=status; } }
function harness() {
  const requests=[], mutations=[], notices=[], renders=[];
  const scope={ me:{id:'owner-a'},documentId:'doc/a',manifestUrl:'manifest-a' }, branching={activeId:''};
  const sandbox={ viewerContext:scope, branching, ServerVersionMutationError:MutationError,
    window:{FigmaViewerApi:{apiFetch:(path)=>{const request=deferred();requests.push({path,...request});return request.promise;}},FigmigEditorUI:{publishVersionHistory:()=>renders.push('publish')}},
    normalizeServerVersionRecord: row=>({id:row.id,serverSnapshotSeq:row.snapshot_seq,createdAt:row.createdAt||1,kind:'named'}),
    renderVersionHistoryView:()=>renders.push('render'), previewVersionHistoryEntry:id=>renders.push(`preview:${id}`), syncVersionHistoryUrl:value=>renders.push(`url:${value}`),
    flashToolHint:message=>notices.push(message),
    createNamedServerVersion:input=>{const request=deferred();mutations.push({input,kind:'create',...request});return request.promise;},
    updateNamedServerVersion:input=>{const request=deferred();mutations.push({input,kind:'edit',...request});return request.promise;},
    persistVersionHistoryRecords:()=>renders.push('persist'), createLocalHistorySnapshot:title=>({title}), cloneHistoryValue:value=>structuredClone(value), versionHistoryRecordId:()=>`local-${renders.length}`,
  };
  vm.createContext(sandbox); vm.runInContext(`${native}\nthis.api={history:versionHistory,load:loadServerVersionHistory,reset:resetVersionHistoryScope,save:saveVersionHistoryDialog};`,sandbox);
  return {...sandbox.api,scope,branching,requests,mutations,notices,renders,sandbox};
}
const response = (versions, options={}) => ({ok:options.ok!==false,status:options.status||200,json:async()=>({versions})});
const request = (title='Fixture') => ({mode:'add',entryId:'',title,description:'Description',operationId:'op-fixture'});
test('native list transport captures encoded document identity and only the latest overlapping load publishes', async () => {
  const h=harness(), old=h.load(), current=h.load();
  assert.equal(h.requests[0].path,'/v1/documents/doc%2Fa/versions'); assert.equal(h.history.serverLoading,true);
  h.requests[0].resolve(response([{id:'obsolete',snapshot_seq:12}])); assert.equal((await old).length,0);
  assert.equal(h.history.serverLoading,true); assert.equal(h.history.serverRecords.length,0);
  h.requests[1].resolve(response([{id:'new',snapshot_seq:20}])); await current;
  assert.equal(h.history.serverRecords[0].id,'new'); assert.equal(h.history.serverHeadSeq,20); assert.equal(h.history.serverLoading,false);
});
test('list body completion cannot publish after a scope reset or clear a new loading operation', async () => {
  const h=harness(), body=deferred(), old=h.load(); h.requests[0].resolve({ok:true,json:()=>body.promise}); await tick();
  h.branching.activeId='branch-b'; h.reset(); const current=h.load();
  body.resolve({versions:[{id:'obsolete-body',snapshot_seq:99}]}); await old;
  assert.equal(h.history.serverLoading,true); assert.equal(h.history.serverRecords.length,0); assert.equal(h.history.serverHeadSeq,0);
  h.requests[1].resolve(response([{id:'branch-b',snapshot_seq:2}])); await current; assert.equal(h.history.serverRecords[0].id,'branch-b');
});
test('late failed lists leave replacement timeline and pending preview ownership intact', async () => {
  const h=harness(), old=h.load(); h.reset(); const current=h.load(); h.requests[1].resolve(response([{id:'new',snapshot_seq:8}])); await current;
  h.history.pendingEntryId='new'; h.history.open=true; h.history.indexedDbHydrated=true; h.requests[0].reject(Error('obsolete offline')); await old;
  assert.equal(h.history.serverRecords[0].id,'new'); assert.equal(h.history.pendingEntryId,'new'); assert.equal(h.renders.includes('url:'),false);
});
test('actor, document, manifest and branch identity each fence a held response before mutation', async () => {
  for (const change of [h=>h.scope.me.id='owner-b',h=>h.scope.documentId='doc-b',h=>h.scope.manifestUrl='manifest-b',h=>h.branching.activeId='branch-b']) {
    const h=harness(), old=h.load(); change(h); h.requests[0].resolve(response([{id:'old',snapshot_seq:12}])); await old;
    assert.equal(h.history.serverRecords.length,0); assert.equal(h.history.serverHeadSeq,0);
  }
});
test('scope generation defeats an away-and-back identity cycle for list and mutation work', async () => {
  const h=harness(), oldList=h.load(), oldSave=h.save(request());
  h.branching.activeId='other'; h.reset(); h.branching.activeId=''; h.reset();
  h.requests[0].resolve(response([{id:'old-list',snapshot_seq:10}])); h.mutations[0].resolve({id:'old-save',snapshot_seq:11});
  await oldList; assert.equal(await oldSave,false); assert.equal(h.history.serverRecords.length,0); assert.equal(h.history.serverLoading,false); assert.equal(h.history.serverMutationBusy,false); assert.deepEqual(h.notices,[]);
});
test('old save success cannot replace a new timeline or release its mutation lock', async () => {
  const h=harness(), old=h.save(request('Old')); assert.equal(h.mutations[0].input.documentId,'doc/a');
  h.scope.documentId='doc/b'; h.reset(); const current=h.save(request('New'));
  h.mutations[0].resolve({id:'old',snapshot_seq:99}); assert.equal(await old,false);
  assert.equal(h.history.serverMutationBusy,true); assert.equal(h.history.serverHeadSeq,0); assert.equal(h.history.serverRecords.length,0); assert.deepEqual(h.notices,[]);
  h.mutations[1].resolve({id:'new',snapshot_seq:2}); assert.equal(await current,true);
  assert.equal(h.history.serverRecords[0].id,'new'); assert.equal(h.history.serverHeadSeq,2); assert.equal(h.history.serverMutationBusy,false); assert.equal(h.notices.length,1);
});
test('stale save failures and conflicts cannot issue reloads, hints or clear newer busy state', async () => {
  for (const error of [Error('offline'),new MutationError(409)]) {
    const h=harness(), old=h.save(request('Old')); h.reset(); const current=h.save(request('New'));
    h.mutations[0].reject(error); assert.equal(await old,false); assert.equal(h.history.serverMutationBusy,true); assert.equal(h.requests.length,0); assert.deepEqual(h.notices,[]);
    h.mutations[1].resolve({id:'new',snapshot_seq:2}); await current;
  }
});
test('a current conflict reloads its timeline but a later scope reset fences that reload and its final hint', async () => {
  const h=harness(), pending=h.save(request()); h.mutations[0].reject(new MutationError(409)); await tick(); assert.equal(h.requests.length,1);
  h.reset(); const current=h.save(request('After conflict')); h.requests[0].resolve(response([{id:'conflict-old',snapshot_seq:30}]));
  assert.equal(await pending,false); assert.equal(h.history.serverMutationBusy,true); assert.equal(h.history.serverRecords.length,0); assert.deepEqual(h.notices,[]);
  h.mutations[1].resolve({id:'current',snapshot_seq:3}); await current;
});
test('current edit/create success and current failure retain original persistence and retry behavior', async () => {
  const h=harness(); h.history.serverHeadSeq=4; h.history.entriesById.set('version-a',{id:'version-a',kind:'named',serverOwned:true,serverSnapshotSeq:3});
  const pending=h.save({...request(),mode:'edit',entryId:'version-a'}); assert.equal(h.mutations[0].kind,'edit'); assert.equal(h.mutations[0].input.snapshotSeq,3);
  h.mutations[0].resolve({id:'version-a',snapshot_seq:3}); assert.equal(await pending,true); assert.equal(h.history.serverHeadSeq,4); assert.match(h.notices[0],/information updated/);
  const failed=h.save(request()); h.mutations[1].reject(Error('offline')); await assert.rejects(failed,/offline/); assert.equal(h.history.serverMutationBusy,false);
  h.scope.documentId=''; assert.equal(await h.save(request('Local')),true); assert.equal(h.history.records[0].title,'Local'); assert.ok(h.renders.includes('persist'));
});
