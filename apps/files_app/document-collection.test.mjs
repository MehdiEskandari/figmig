import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/document-collection/store';export * from './src/features/document-collection/api';export * from './src/features/document-collection/fallback';export * from './src/features/document-collection/presentation';export * from './src/features/file-metadata/store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createDocumentCollectionStore, createFileMetadataStore, collectionOptions, documentListUrl, decodeDocument, fetchDocumentPage, fetchOneDocument, readCollection, documentMatches, documentToCard, relativeDocumentTime, initialLetterTile } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const reply = (documents = [], next_offset = null) => Response.json({ documents, next_offset });
const doc = (id, extra = {}) => ({ id, workspace_id: 'workspace', name: id, your_role: 'owner', ...extra });
const signal = () => new AbortController().signal;
function harness(overrides = {}) {
 const scope = { identity: 'account', userId: 'user', workspaceId: 'workspace', route: 'project', tab: 'recently-viewed', trashTab: 'files', projectId: 'first', projectFilter: '', organization: '', tag: '', query: '', ...overrides };
 const requests = [], cached = []; let projectTrash = 0;
 const metadata = createFileMetadataStore({ scope: () => ({ identity: scope.identity, workspaceId: scope.workspaceId, view: JSON.stringify(scope) }), file: () => null });
 const host = { scope: () => scope, request(url, init) { const next = deferred(); requests.push({ ...next, url, init }); return next.promise; }, starred: id => id === 'starred', captureRead: () => metadata.getState().captureRead(), acceptsRead: ticket => metadata.getState().acceptsRead(ticket), shouldRefreshRead: ticket => metadata.getState().shouldRefreshRead(ticket), cache: async (...args) => cached.push(args), changed() {}, projectTrash: async () => { projectTrash++; } };
 const store = createDocumentCollectionStore(host);
 return { scope, requests, cached, metadata, host, store, state: () => store.getState(), projectTrash: () => projectTrash };
}

test('collection options preserve project, draft, trash, search, tag, organization and shared route precedence', () => {
 const {scope} = harness({route:'recents',query:'  hello  ',tag:'design',projectFilter:'project'});
 let options=collectionOptions(scope); let url=new URL(documentListUrl(scope.workspaceId,options),'https://fixture.test');
 assert.equal(url.searchParams.get('recent'),'true'); assert.equal(url.searchParams.has('workspace'),false); assert.equal(url.searchParams.get('query'),'hello'); assert.equal(url.searchParams.get('project'),'project'); assert.equal(url.searchParams.get('tag'),'design');
 options=collectionOptions({...scope,organization:'org',tab:'shared-files'});url=new URL(documentListUrl('workspace',options,200),'https://fixture.test');assert.equal(url.searchParams.get('organization'),'org');assert.equal(url.searchParams.has('workspace'),false);assert.equal(url.searchParams.get('shared_with_me'),'true');assert.equal(url.searchParams.get('offset'),'200');assert.equal(url.searchParams.has('recent'),false);
 assert.equal(collectionOptions({...scope,route:'drafts'}).drafts,true);assert.equal(collectionOptions({...scope,route:'trash'}).trash,true);assert.deepEqual(collectionOptions({...scope,route:'all-projects'}),{});assert.equal(collectionOptions({...scope,route:'project'}).project,'first');
});
test('document decoder rejects malformed rows instead of turning a broken reply into empty success', () => {
 for(const value of [null,{},doc('../escape'),doc('ok',{workspace_id:null}),doc('ok',{name:7}),doc('ok',{tags:'tag'}),doc('ok',{your_role:'root'}),doc('ok',{updated_at:42})]) assert.throws(()=>decodeDocument(value),/verified/);
 const source=doc('ok',{tags:['design']});const decoded=decodeDocument(source);source.tags.push('later');assert.deepEqual(decoded.tags,['design']);
});
test('page decoder rejects duplicate IDs and non-progressing or malformed pagination',async()=>{
 for(const data of [{}, {documents:[doc('same'),doc('same')]}, {documents:[],next_offset:0},{documents:[],next_offset:'200'}, {documents:[],next_offset:1.5}]) await assert.rejects(fetchDocumentPage(async()=>Response.json(data),'workspace',{},signal()),/verified/);
 await assert.rejects(fetchDocumentPage(async()=>reply([],200),'workspace',{},signal(),200),/verified/);
 await assert.rejects(fetchOneDocument(async()=>Response.json(doc('different')),'wanted',signal()),/verified/);
 assert.deepEqual(await fetchDocumentPage(async()=>reply(),'workspace',{},signal()),{documents:[],nextOffset:null});
});
test('late project responses cannot publish, cache or end the latest loading state',async()=>{
 const h=harness(),first=h.state().load();h.scope.projectId='second';const second=h.state().load();assert.equal(h.requests[0].init.signal.aborted,true);
 h.requests[0].resolve(reply([doc('old')]));await first;assert.equal(h.state().loading,true);assert.equal(h.state().cards.length,0);assert.equal(h.cached.length,0);
 h.requests[1].resolve(reply([doc('new')]));await second;assert.equal(h.state().loading,false);assert.equal(h.state().cards[0].id,'new');assert.equal(h.cached.length,1);
});
test('a delayed recent-list fallback cannot replace a newer collection',async()=>{
 const h=harness({route:'recents'});const first=h.state().load();h.requests[0].resolve(Response.json({}, {status:503}));await new Promise(setImmediate);assert.equal(h.requests.length,2);
 h.scope.route='drafts';const second=h.state().load();h.requests[2].resolve(reply([doc('new')]));await second;h.requests[1].resolve(reply([doc('old')]));await first;assert.equal(h.state().cards[0].id,'new');assert.equal(h.state().warning,'');assert.equal(h.cached.length,1);
});
test('confirmed metadata revision invalidates older reads and refreshes without caching stale rows',async()=>{
 const h=harness();h.state().replace([documentToCard(doc('confirmed'))]);const first=h.state().load();h.metadata.getState().invalidateReads();h.requests[0].resolve(reply([doc('stale')]));await first;
 assert.equal(h.state().cards[0].id,'confirmed');assert.equal(h.cached.length,0);assert.equal(h.requests.length,2);h.requests[1].resolve(reply([doc('fresh')]));await new Promise(setImmediate);assert.equal(h.state().cards[0].id,'fresh');assert.equal(h.state().loading,false);
});
test('account replacement clears prior collection and prevents both publication and late cache commits',async()=>{
 const h=harness();const first=h.state().load();h.scope.identity='replacement';h.state().replace([documentToCard(doc('replacement'))]);h.requests[0].resolve(reply([doc('private-old')]));await first;assert.equal(h.state().cards[0].id,'replacement');assert.equal(h.cached.length,0);
 const fresh=h.state().load();h.requests[1].resolve(reply([doc('fresh')]));await fresh;const guard=h.cached[0][4];assert.equal(guard(),true);h.scope.identity='third';assert.equal(guard(),false);h.state().sync();assert.equal(h.state().cards.length,0);
});
test('pagination appends unique records, preserves first confirmed metadata, and coalesces repeated more clicks',async()=>{
 const h=harness();let pending=h.state().load();h.requests[0].resolve(reply([doc('one')],200));await pending;
 pending=h.state().more();const repeated=h.state().more();assert.equal(h.requests.length,2);assert.equal(h.state().loadingMore,true);assert.match(h.requests[1].url,/offset=200/);h.requests[1].resolve(reply([doc('one',{name:'older'}),doc('two')],400));await Promise.all([pending,repeated]);assert.deepEqual(h.state().cards.map(row=>row.title),['one','two']);assert.equal(h.state().nextOffset,400);assert.match(h.cached[1][1],/offset:200/);assert.deepEqual(h.cached[1][3].map(row=>row.id),['one','two']);
});
test('more failure retains known cards and retries the same offset, while denial retires rows',async()=>{
 const h=harness();let pending=h.state().load();h.requests[0].resolve(reply([doc('one')],200));await pending;
 pending=h.state().more();h.requests[1].resolve(Response.json({}, {status:503}));await pending;assert.equal(h.state().cards[0].id,'one');assert.match(h.state().moreError,/503/);assert.equal(h.state().nextOffset,200);
 pending=h.state().more();assert.equal(h.requests[2].url,h.requests[1].url);h.requests[2].resolve(Response.json({}, {status:403}));await pending;assert.equal(h.state().cards.length,0);assert.equal(h.state().nextOffset,null);assert.match(h.state().error,/access/);
});
test('primary errors are distinct from successful empty data and retry clears the failure',async()=>{
 const h=harness();let pending=h.state().load();h.requests[0].resolve(Response.json({broken:true}));await pending;assert.match(h.state().error,/verified/);assert.equal(h.state().loading,false);
 pending=h.state().load();h.requests[1].resolve(reply());await pending;assert.equal(h.state().error,'');assert.equal(h.state().cards.length,0);
});
test('all collection scope dimensions cancel pending work; same-scope sync retains it',()=>{
 for(const key of ['identity','userId','workspaceId','route','tab','trashTab','projectId','projectFilter','organization','tag','query']){
  const h=harness();void h.state().load();h.state().sync();assert.equal(h.requests[0].init.signal.aborted,false);h.scope[key]='changed';h.state().sync();assert.equal(h.requests[0].init.signal.aborted,true);assert.equal(h.state().cards.length,0);h.requests[0].resolve(reply());
 }
});
test('workspace absence and administration avoid document reads; project trash keeps its own owner',async()=>{
 for(const changes of [{identity:''},{workspaceId:''},{route:'admin'},{route:'org-admin'},{route:'trash',trashTab:'projects'}]){
  const h=harness(changes);await h.state().load();assert.equal(h.requests.length,0);assert.equal(h.state().loading,false);assert.equal(h.projectTrash(),changes.trashTab?1:0);
 }
});
test('recent compatibility fallback is explicitly marked and retains workspace-scoped pagination',async()=>{
 const {scope}=harness({route:'recents'}),seen=[];const request=async url=>{seen.push(url);return seen.length<3?Response.json({}, {status:501}):reply([doc('local')],200);};
 const result=await readCollection(request,scope,collectionOptions(scope),signal());assert.equal(result.nextOffset,200);assert.equal(result.options.allWorkspaces,false);assert.equal(result.options.recent,false);assert.match(result.warning,/workspace files/);assert.match(seen[1],/workspace=workspace/);assert.doesNotMatch(seen[2],/recent=/);
});
test('auth denial, rate limits and malformed global lists cannot masquerade as compatibility fallback',async()=>{
 const {scope}=harness({route:'recents'});
 for(const status of [401,403,429,200]){let calls=0;await assert.rejects(readCollection(async()=>{calls++;return Response.json({}, {status});},scope,collectionOptions(scope),signal()));assert.equal(calls,1);}
});
test('shared fallback discovers notification workspaces, merges pages and fetches only missing documents without owning notification state',async()=>{
 const {scope}=harness({route:'recents',tab:'shared-files',query:'design',tag:'review'}),seen=[];
 const request=async raw=>{seen.push(raw);const url=new URL(raw,'https://fixture.test');if(url.pathname==='/v1/notifications')return Response.json({notifications:[{kind:'document_shared',workspace_id:'other',document_id:'missing'},{kind:'comment',document_id:'ignored'}]});if(url.pathname==='/v1/documents/missing')return Response.json(doc('missing',{name:'Design Missing',tags:['review'],owner_user_id:'other'}));if(!url.searchParams.has('workspace'))return Response.json({}, {status:501});if(url.searchParams.get('workspace')==='other')return reply([doc('own',{name:'Design own',tags:['review'],owner_user_id:'user'})]);return reply([doc('found',{name:'Design found',tags:['review'],owner_user_id:'other'})]);};
 const result=await readCollection(request,scope,collectionOptions(scope),signal());assert.deepEqual(result.documents.map(row=>row.id),['found','missing']);assert.match(result.warning,/global list/);assert.equal(result.nextOffset,null);assert.equal(seen.filter(url=>url==='/v1/documents/missing').length,1);assert.ok(seen.some(url=>url.includes('workspace=other')));
});
test('partial shared fallback remains visibly incomplete and total transport failure remains an error',async()=>{
 const {scope}=harness({route:'recents',tab:'shared-files'});let calls=0;
 const result=await readCollection(async()=>{calls++;if(calls===3)return reply([doc('available')]);return Response.json({}, {status:503});},scope,collectionOptions(scope),signal());assert.match(result.warning,/Some shared files/);assert.equal(result.documents[0].id,'available');
 await assert.rejects(readCollection(async()=>{throw Error('offline');},scope,collectionOptions(scope),signal()),/offline/);
});
test('shared fallback caps repeated pages and reports incomplete discovery',async()=>{
 const {scope}=harness({route:'recents',tab:'shared-files'});let pages=0;
 const result=await readCollection(async raw=>{if(raw.startsWith('/v1/notifications'))return Response.json({notifications:[]});const url=new URL(raw,'https://fixture.test');if(!url.searchParams.has('workspace'))return Response.json({}, {status:501});pages++;return reply([doc(`doc-${pages}`)],pages*200);},scope,collectionOptions(scope),signal());assert.equal(pages,10);assert.equal(result.documents.length,10);assert.match(result.warning,/Some shared files/);
});
test('fallback local matching preserves filters and excludes deleted or self-owned shared rows',()=>{
 const row=doc('one',{name:'Design system',tags:['review'],project_id:'project',owner_user_id:'other'});assert.equal(documentMatches(row,{query:'DESIGN',tag:'review',project:'project',sharedWithMe:true},'user'),true);assert.equal(documentMatches({...row,deleted_at:'today'},{},'user'),false);assert.equal(documentMatches(row,{drafts:true}),false);assert.equal(documentMatches(row,{sharedWithMe:true},'other'),false);assert.equal(documentMatches(row,{query:'missing'}),false);
});
test('presentation retains explicit metadata, stars and trash and safely encodes XML and emoji initials',()=>{
 const card=documentToCard(doc('starred',{tags:['design'],thumbnail_url:'/thumb',manifest_url:'/manifest',deleted_at:'today'}),true);assert.equal(card.starred,true);assert.equal(card.isTrashed,true);assert.equal(card.thumb,'/thumb');assert.equal(card.manifestUrl,'/manifest');assert.deepEqual(card.tags,['design']);
 assert.match(decodeURIComponent(initialLetterTile('<script','id')),/>&lt;<\/text>/);assert.match(decodeURIComponent(initialLetterTile('😀 design','id')),/😀/);assert.equal(relativeDocumentTime('invalid'),'');assert.equal(relativeDocumentTime('2026-01-01T00:00:00Z',Date.parse('2026-01-01T01:00:00Z')),'Edited 1 hour ago');
});
