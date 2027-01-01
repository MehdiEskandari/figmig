import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/collection-filters/store'; export * from './src/features/collection-filters/policy'; export * from './src/legacy/collection-filters-adapter'; export { collectionFiltersStore } from './src/features/collection-filters/controller'; export { sidebarStore } from './src/features/sidebar/sidebar-store';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createCollectionFiltersStore, initialFilterValues, sortFiles, installCollectionFilterAliases, initializeCollectionFilters, collectionFiltersStore, connectCollectionFilters, sidebarStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function harness(prefs = {}) {
  const scope = { identity: 'account', workspaceId: 'workspace' }, route = { value: 'recents' }, requests = [], events = [], saved = [];
  const store = createCollectionFiltersStore({ scope: () => scope, route: () => route.value, request(url, init) { const task = deferred(); requests.push({ ...task, url, init }); return task.promise; }, persist: (key, value) => saved.push([key, value]), changed: effect => events.push(['changed', effect]), catalogChanged: kind => events.push(['catalog', kind]), dismiss: () => events.push(['dismiss']) });
  const state = () => store.getState(); state().initialize(prefs); state().syncScope();
  return { scope, route, requests, events, saved, state, store };
}
test('preference ingress validates labels and route-specific order while transient filters always start empty', () => {
  for (const input of [null, ['Alphabetical'], 42, 'sort', { sort: ['Alphabetical'], order: {}, orgFilterId: ['org'], projectSort: 'Date created' }]) {
    const values = initialFilterValues(input); assert.equal(values.labels.sort, 'Last viewed'); assert.equal(values.organization, null); assert.deepEqual(values.projectSort, { sort: 'Last modified', order: 'Newest first' });
  }
  const values = initialFilterValues({ sort: 'Alphabetical', order: 'Ascending', projectSort: 'Alphabetical', projectOrder: 'Newest first', draftsSort: 'Date created', draftsOrder: 'Oldest first', activeTagFilter: 'private', query: 'private', files: 'Design', orgFilterId: 'saved-org' });
  assert.deepEqual(values.projectSort, { sort: 'Alphabetical', order: 'A-Z' }); assert.deepEqual(values.draftsSort, { sort: 'Date created', order: 'Oldest first' });
  assert.equal(values.tag, ''); assert.equal(values.query, ''); assert.equal(values.kind, 'all-files'); assert.equal(values.organization, 'saved-org');
});
test('sort commands retain independent Recents, Drafts and Project ordering and exact persistence keys', () => {
  const h = harness(); h.state().select('sort', 'date-created'); h.state().select('order', 'ascending');
  h.route.value = 'drafts'; h.state().select('sort', 'alphabetical'); h.state().select('order', 'z-a');
  h.route.value = 'all-projects'; h.state().select('sort', 'alphabetical'); h.state().select('sort', 'last-modified');
  assert.deepEqual(h.state().values.projectSort, { sort: 'Last modified', order: 'Newest first' });
  assert.deepEqual(h.state().values.draftsSort, { sort: 'Alphabetical', order: 'Z-A' });
  assert.equal(h.state().values.labels.sort, 'Date created'); assert.equal(h.state().values.labels.order, 'Ascending');
  assert.deepEqual(h.saved, [['sort','Date created'],['order','Ascending'],['draftsSort','Alphabetical'],['draftsOrder','A-Z'],['draftsOrder','Z-A'],['projectSort','Alphabetical'],['projectOrder','A-Z'],['projectSort','Last modified'],['projectOrder','Newest first']]);
  assert.equal(h.events.filter(event => event[0] === 'changed').every(event => event[1] === 'local'), true);
});
test('menu options enforce route-specific choices and invalid input cannot mutate preferences', () => {
  const h = harness(); for (const pair of [['sort', 'last-modified'], ['files', '__proto__'], ['organizations', 'unknown'], ['__proto__', 'sort'], ['order', 'z-a'], ['sort', ['alphabetical']]]) h.state().select(...pair);
  assert.equal(h.saved.length, 0); assert.equal(h.state().values.labels.sort, 'Last viewed'); assert.equal(h.state().menu('__proto__'), null);
  h.route.value = 'all-projects'; h.state().select('sort', 'date-created'); assert.equal(h.saved.length, 0);
});
test('organization ids, including duplicate display names, remain exact and only organization changes reload documents', () => {
  const h = harness(); h.state().replaceOrganizations([{ id:'one',name:'Same' },{ id:'two',name:'Same' }]);
  h.events.length = 0; h.state().select('organizations','two'); assert.equal(h.state().menu('organizations').selected,'two'); assert.equal(h.state().values.organization,'two');
  h.state().select('audience','can-edit'); h.state().select('sharedWith','shared-by-me'); h.state().select('sharedDate','oldest-shared');
  assert.deepEqual(h.events.filter(event => event[0] === 'changed'), [['changed','documents'],['changed','labels'],['changed','labels'],['changed','labels']]);
  h.state().select('organizations','all-organizations'); assert.equal(h.state().values.organization,null); assert.deepEqual(h.saved.at(-1),['orgFilterId',null]);
});
test('toolbar and sidebar type selection share one value and neither persists transient type/query/tag', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(); h.state().select('files','figjam'); assert.equal(h.state().values.kind,'figjam'); assert.equal(h.state().values.labels.files,'FigJam');
  h.state().scheduleQuery('existing'); t.mock.timers.tick(250); h.state().scheduleQuery('obsolete');
  h.state().selectSearchType('design'); t.mock.timers.tick(250);
  assert.equal(h.state().values.query,''); assert.equal(h.state().values.kind,'design'); assert.equal(h.state().values.labels.files,'Design');
  h.state().selectTag('design'); h.state().selectTag('design'); assert.equal(h.state().values.tag,'design');
  assert.equal(h.saved.length,0); assert.equal(h.events.filter(event => event[0] === 'changed' && event[1] === 'documents').length,3);
});
test('debounced query publishes only latest input and canceled account/workspace intents never leak into a new scope', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(); h.state().scheduleQuery('obsolete'); h.state().scheduleQuery('current'); t.mock.timers.tick(249); assert.equal(h.state().values.query,''); t.mock.timers.tick(1); assert.equal(h.state().values.query,'current');
  h.state().scheduleQuery('other-workspace'); h.scope.workspaceId='next'; t.mock.timers.tick(250); assert.equal(h.state().values.query,'current');
  h.state().syncScope(); h.state().scheduleQuery('other-account'); h.scope.identity='next'; t.mock.timers.tick(250); h.state().syncScope(); assert.equal(h.state().values.query,'');
  assert.equal(h.events.filter(event => event[0] === 'changed').length,1);
});
test('hydration applies validated server values without overwriting edits made while preferences were loading', () => {
  const h = harness(); h.state().select('sort','alphabetical'); h.state().select('files','design'); h.state().selectTag('current');
  h.route.value='drafts'; h.state().select('sort','alphabetical');
  h.state().hydrate({ sort:'Date created', order:'Ascending', audience:'Can view', projectSort:'Alphabetical', projectOrder:'Z-A', draftsSort:'Date created', draftsOrder:'Oldest first', query:'server', files:'FigJam' });
  assert.equal(h.state().values.labels.sort,'Alphabetical'); assert.equal(h.state().values.labels.order,'Ascending'); assert.equal(h.state().values.labels.audience,'Can view');
  assert.deepEqual(h.state().values.draftsSort,{sort:'Alphabetical',order:'A-Z'}); assert.deepEqual(h.state().values.projectSort,{sort:'Alphabetical',order:'Z-A'});
  assert.equal(h.state().values.kind,'design'); assert.equal(h.state().values.tag,'current'); assert.equal(h.state().values.query,'');
});
test('tag catalog responses are fenced across workspace replacement even when transport ignores abort', async () => {
  const h=harness(), first=h.state().loadTags(); assert.match(h.requests[0].url,/workspaces\/workspace\/tags$/);
  h.scope.workspaceId='next'; h.state().resetWorkspace(); const second=h.state().loadTags(); assert.equal(h.requests[0].init.signal.aborted,true);
  h.requests[0].resolve(Response.json({tags:[{tag:'private',doc_count:2}]})); await first; assert.equal(h.state().tags.loading,true); assert.equal(h.state().tags.list.length,0);
  h.requests[1].resolve(Response.json({tags:[{tag:'current',doc_count:3}]})); await second; assert.deepEqual(h.state().tags.list,[{tag:'current',doc_count:3}]);
});
test('tag invalidation and overlapping same-workspace loads reject old successes and failures', async () => {
  for (const failure of [false,true]) {
    const h=harness(), first=h.state().loadTags(); await h.state().loadTags(); assert.equal(h.requests.length,1);
    h.state().invalidateTags(); const second=h.state().loadTags(); h.requests[1].resolve(Response.json({tags:[{tag:'confirmed',doc_count:1}]})); await second;
    if(failure) h.requests[0].reject(new Error('obsolete')); else h.requests[0].resolve(Response.json({tags:[{tag:'obsolete',doc_count:8}]})); await first;
    assert.equal(h.state().tags.loading,false); assert.deepEqual(h.state().tags.list,[{tag:'confirmed',doc_count:1}]);
  }
});
test('organization catalog uses latest account/read and removes missing persisted ids only from an accepted reply', async () => {
  const h=harness({orgFilterId:'kept'}), first=h.state().refreshOrganizations(), second=h.state().refreshOrganizations();
  h.requests[1].resolve(Response.json({organizations:[{id:'kept',name:'Kept organization'}]})); await second;
  h.requests[0].resolve(Response.json({organizations:[]})); await first;
  assert.equal(h.state().values.organization,'kept'); assert.equal(h.state().values.labels.organizations,'Kept organization'); assert.equal(h.saved.length,0);
  const old=h.state().refreshOrganizations(); h.scope.identity='new-account'; h.state().syncScope(); h.requests[2].resolve(Response.json({organizations:[{id:'private',name:'Private'}]})); await old;
  assert.deepEqual(h.state().organizations,[]); assert.equal(h.state().values.organization,null);
});
test('active catalog denial remains empty and retryable; absent workspaces never make a tag request', async () => {
  const h=harness(); h.scope.workspaceId=''; await h.state().loadTags(); assert.equal(h.requests.length,0);
  h.scope.workspaceId='workspace'; let pending=h.state().loadTags(); h.requests[0].resolve(Response.json({}, {status:403})); await pending; assert.equal(h.state().tags.loaded,true); assert.equal(h.state().tags.list.length,0);
  h.state().invalidateTags(); pending=h.state().loadTags(); h.requests[1].resolve(Response.json({tags:[{tag:'ok',doc_count:2},null,{tag:2},{tag:'bad-count',doc_count:'3'}]})); await pending;
  assert.deepEqual(h.state().tags.list,[{tag:'ok',doc_count:2},{tag:'bad-count',doc_count:0}]);
});
test('retiring a store cancels query and catalog owners without publishing late work', async t => {
  t.mock.timers.enable({ apis:['setTimeout'] }); const h=harness(); h.state().scheduleQuery('retired'); const tags=h.state().loadTags(), org=h.state().refreshOrganizations(); h.state().dispose(); const count=h.events.length;
  t.mock.timers.tick(250); h.requests[0].resolve(Response.json({tags:[{tag:'old'}]})); h.requests[1].resolve(Response.json({organizations:[{id:'old',name:'Old'}]})); await Promise.all([tags,org]); assert.equal(h.events.length,count); assert.equal(h.state().values.query,'');
});
test('read-only compatibility aliases cannot restore retired classic write ownership', () => {
  const previous=globalThis.window; globalThis.window={};
  try {
    initializeCollectionFilters({}); installCollectionFilterAliases();
    assert.equal(globalThis.window.activeSearchQuery,''); assert.equal(Object.getOwnPropertyDescriptor(globalThis.window,'activeSearchQuery').set,undefined);
    assert.throws(()=>{globalThis.window.activeSearchQuery='legacy';},TypeError);
    assert.throws(()=>{globalThis.window.filterState.sort='Alphabetical';},TypeError);
    assert.throws(()=>{globalThis.window.projectSortState.sort='Alphabetical';},TypeError);
    assert.equal(collectionFiltersStore.getState().values.labels.sort,'Last viewed');
  } finally { collectionFiltersStore.getState().dispose(); globalThis.window=previous; }
});
test('file sorting preserves caller-specific recency fallback, ascending semantics and immutable input', () => {
  const cards=[{title:'Beta',created_at:'2026-01-01',lastViewedAt:'2026-03-01',updated_at:'2026-01-01'},{title:'alpha',created_at:'2026-02-01',updated_at:'2026-02-01'}];
  assert.equal(sortFiles(cards,{sort:'Last viewed',order:'Descending'})[0].title,'Beta');
  assert.equal(sortFiles(cards,{sort:'Date created',order:'Oldest first'})[0].title,'Beta');
  assert.equal(sortFiles(cards,{sort:'Alphabetical',order:'A-Z'})[0].title,'alpha'); assert.equal(cards[0].title,'Beta');
});

test('actor replacement clears touched preference ownership while workspace changes retain the current actor edits', () => {
  const h=harness(); h.state().select('sort','alphabetical'); h.route.value='drafts'; h.state().select('sort','alphabetical');
  h.scope.workspaceId='other-workspace'; h.state().syncScope(); h.state().hydrate({sort:'Date created',draftsSort:'Date created',draftsOrder:'Oldest first'});
  assert.equal(h.state().values.labels.sort,'Alphabetical'); assert.equal(h.state().values.draftsSort.sort,'Alphabetical');
  h.scope.identity='other-account'; h.state().syncScope();
  assert.equal(h.state().values.labels.sort,'Last viewed'); assert.deepEqual(h.state().values.draftsSort,{sort:'Last modified',order:'Newest first'});
  h.state().hydrate({sort:'Date created',draftsSort:'Date created',draftsOrder:'Oldest first'});
  assert.equal(h.state().values.labels.sort,'Date created'); assert.deepEqual(h.state().values.draftsSort,{sort:'Date created',order:'Oldest first'});
});

test('scope retirement restores the visible sidebar draft to its committed query and retires suggestions', t => {
  t.mock.timers.enable({apis:['setTimeout']}); const scope={identity:'account',workspaceId:'first'};
  connectCollectionFilters({scope:()=>scope,route:()=> 'recents',request:async()=>Response.json({}),persist(){},changed(){},catalogChanged(){},dismiss(){}});
  initializeCollectionFilters({}); collectionFiltersStore.getState().syncScope();
  sidebarStore.getState().setSearch('committed'); collectionFiltersStore.getState().scheduleQuery('committed'); t.mock.timers.tick(250);
  sidebarStore.getState().setSearch('never committed'); collectionFiltersStore.getState().scheduleQuery('never committed');
  scope.workspaceId='second'; collectionFiltersStore.getState().syncScope(); t.mock.timers.tick(250);
  assert.equal(sidebarStore.getState().searchValue,'committed'); assert.equal(sidebarStore.getState().searchOpen,false);
  scope.identity='other'; collectionFiltersStore.getState().syncScope(); assert.equal(sidebarStore.getState().searchValue,'');
  collectionFiltersStore.getState().dispose();
});

test('resolved organization catalogs replace the initial optional Community imports placeholder', () => {
  const h=harness(); h.state().initialize({},true);
  assert.equal(h.state().menu('organizations').options.some(row=>row.value==='community-imports'),true);
  h.state().replaceOrganizations([{id:'real',name:'Real'}]);
  assert.deepEqual(h.state().menu('organizations').options.map(row=>row.value),['all-organizations','real']);
});

test('hydration establishes the incoming actor before applying preferences even before the next render sync', () => {
  const h=harness(); h.state().select('sort','alphabetical'); h.route.value='drafts'; h.state().select('sort','alphabetical');
  h.scope.identity='incoming-account';
  h.state().hydrate({sort:'Date created',order:'Ascending',draftsSort:'Date created',draftsOrder:'Oldest first',orgFilterId:'incoming-org'});
  h.state().syncScope();
  assert.equal(h.state().values.labels.sort,'Date created'); assert.equal(h.state().values.labels.order,'Ascending');
  assert.deepEqual(h.state().values.draftsSort,{sort:'Date created',order:'Oldest first'}); assert.equal(h.state().values.organization,'incoming-org');
});
