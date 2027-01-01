import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({ stdin: { contents: "export * from './src/features/navigation/routes'; export * from './src/features/navigation/store'; export { startFilesNavigation, connectFilesNavigation } from './src/legacy/navigation-adapter';", resolveDir: fileURLToPath(new URL('.', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createNavigationStore, parseFilesHash, filesHash, initialFilesNavigation, startFilesNavigation, connectFilesNavigation } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
function harness() {
  const events = [], host = {
    replaceHash: hash => events.push(['hash', hash]), persistRoute: route => events.push(['persist', route]),
    changed: state => events.push(['changed', state.route, state.projectId]),
    loadDocuments: () => events.push(['documents']), loadProjects: () => events.push(['projects']),
  };
  const store = createNavigationStore(host);
  return { events, host, state: () => store.getState() };
}
test('all public routes round-trip, including encoded opaque resource identities', () => {
  for (const hash of ['#recently-viewed', '#shared-files', '#shared-projects', '#drafts', '#trash/files', '#trash/projects', '#all-projects', '#project/opaque%3Aid', '#admin/npm-registry', '#org-admin/org%3Aid/audit-log']) {
    assert.equal(filesHash(parseFilesHash(hash)), hash);
  }
  assert.equal(parseFilesHash('#project/react%2Dproject').projectId, 'react-project');
});
test('malformed resource URLs and unknown tabs resolve safely without decoding exceptions', () => {
  for (const hash of ['#project/%E0%A4%A', '#project/%2Fprivate', '#project/%00', '#project']) assert.equal(parseFilesHash(hash).route, 'all-projects');
  for (const hash of ['#org-admin', '#org-admin/%2F']) assert.equal(parseFilesHash(hash).route, 'recents');
  assert.equal(parseFilesHash('#admin/unknown').adminPage, 'dashboard');
  assert.equal(parseFilesHash('#org-admin/organization/unknown').orgTab, 'overview');
  assert.equal(parseFilesHash('#trash/unknown').trashTab, 'files');
});
test('URL intent wins over saved defaults; persisted admin or resource routes cannot bootstrap without a URL', () => {
  assert.equal(initialFilesNavigation('#drafts', 'trash').route, 'drafts');
  assert.equal(initialFilesNavigation('', 'trash').route, 'trash');
  for (const saved of ['admin', 'org-admin', 'project', {}, ['trash'], ['drafts'], null, 0, 'unknown']) assert.equal(initialFilesNavigation('', saved).route, 'recents');
  assert.equal(initialFilesNavigation('#invite=opaque', 'trash').route, 'recents');
});
test('late saved-page hydration changes presentation once without history, persistence or collection reads', () => {
  const h = harness(); h.state().initialize('', 'drafts');
  assert.equal(h.state().hydratePreference('trash'), true);
  assert.deepEqual(h.state().current, initialFilesNavigation('', 'trash'));
  assert.deepEqual(h.events, [['changed', 'trash', null]]);
  assert.equal(h.state().hydratePreference('trash'), false);
  for (const saved of ['admin', 'org-admin', 'project', {}, ['trash'], null, 0, 'unknown']) assert.equal(h.state().hydratePreference(saved), false);
  assert.deepEqual(h.events, [['changed', 'trash', null]]);
});
test('every explicit initial hash blocks saved-page hydration, including handoff and malformed hashes', () => {
  for (const hash of ['#project/product', '#admin/people', '#trash/projects', '#invite=handoff', '#not-a-route', '#project/%E0%A4%A']) {
    const h = harness(); h.state().initialize(hash, 'drafts'); const before = h.state().current;
    assert.equal(h.state().hydratePreference('trash'), false, hash);
    assert.deepEqual(h.state().current, before); assert.deepEqual(h.events, []);
  }
});
test('explicit navigation intent wins over delayed preferences even for no-op choices and an empty Back hash', () => {
  for (const navigate of [s => s.page('drafts'), s => s.filesTab('recently-viewed'), s => s.admin('people'), s => s.acceptHash(''), s => s.page('recents')]) {
    const h = harness(); h.state().initialize('', 'recents'); navigate(h.state());
    const before = { ...h.state().current }, events = [...h.events];
    assert.equal(h.state().hydratePreference('trash'), false);
    assert.deepEqual(h.state().current, before); assert.deepEqual(h.events, events);
  }
  const h = harness(); h.state().initialize('', 'trash'); h.state().trashTab('files');
  assert.equal(h.state().hydratePreference('drafts'), false);
});
test('invalid navigation attempts do not block preferences; retries preserve intent until a new lifecycle initializes', () => {
  const h = harness(); h.state().initialize('', 'drafts'); h.state().page('invalid'); h.state().filesTab('invalid'); h.state().admin('invalid'); h.state().project('../invalid');
  assert.equal(h.state().hydratePreference('trash'), true);
  h.state().page('drafts');
  assert.equal(h.state().hydratePreference('trash'), false);
  assert.equal(h.state().hydratePreference('all-projects'), false);
  h.state().initialize('', 'recents');
  assert.equal(h.state().hydratePreference('all-projects'), true);
  assert.equal(h.state().current.route, 'all-projects');
});
test('UI and hash project transitions retire the old scope before refreshing both project metadata and documents', () => {
  for (const fromHash of [false, true]) {
    const h = harness();
    if (fromHash) h.state().acceptHash('#project/product'); else h.state().project('product');
    assert.equal(h.state().current.projectId, 'product');
    assert.equal(h.state().current.projectFilterId, 'product');
    assert.deepEqual(h.events.filter(e => e[0] !== 'hash'), [['changed', 'project', 'product'], ['projects'], ['documents']]);
    assert.equal(h.events.some(e => e[0] === 'hash'), !fromHash);
  }
});
test('all-projects hash navigation refreshes document previews just like sidebar navigation', () => {
  for (const fromHash of [false, true]) {
    const h = harness();
    if (fromHash) h.state().acceptHash('#all-projects'); else h.state().page('all-projects');
    assert.deepEqual(h.events.filter(e => ['changed', 'projects', 'documents'].includes(e[0])), [['changed', 'all-projects', null], ['projects'], ['documents']]);
  }
});
test('leaving a project through a files tab clears both resource and filter while preserving independent Trash selection', () => {
  const h = harness(); h.state().page('trash'); h.state().trashTab('projects'); h.state().project('product'); h.state().filesTab('shared-files');
  const state = h.state().current;
  assert.equal(state.route, 'recents'); assert.equal(state.tab, 'shared-files');
  assert.equal(state.projectId, null); assert.equal(state.projectFilterId, null); assert.equal(state.trashTab, 'projects');
});
test('admin and organization changes never request file lists or persist resource routes', () => {
  const h = harness(); h.state().admin('content'); h.state().organization('org', 'workspaces'); h.state().organizationTab('audit-log');
  assert.equal(h.events.some(e => ['persist', 'documents', 'projects'].includes(e[0])), false);
  assert.equal(h.state().current.orgTab, 'audit-log');
  h.state().page('recents'); h.state().page('org-admin'); assert.equal(h.state().current.orgId, 'org');
});
test('invalid and repeated collection commands do not dispatch duplicate reads', () => {
  const h = harness(); h.state().page('invalid'); h.state().filesTab('invalid'); h.state().admin('invalid'); h.state().project('../invalid'); h.state().trashTab('projects'); h.state().filesTab('recently-viewed');
  assert.deepEqual(h.events, [['persist', 'recents']]);
  h.state().page('drafts'); const before = [...h.events]; h.state().page('drafts'); assert.deepEqual(h.events, [...before, ['persist', 'drafts']]);
});
test('explicit unchanged page choices persist intent without changing history, chrome or requesting data', () => {
  for (const route of ['recents', 'drafts', 'trash', 'all-projects']) {
    const h = harness(); h.state().initialize('', route); h.state().page(route);
    assert.deepEqual(h.events, [['persist', route]]);
  }
  const h = harness(); h.state().initialize('', 'trash'); h.state().trashTab('files');
  assert.deepEqual(h.events, [['persist', 'trash']]);
});
test('hash callbacks never rewrite invitation tokens or create new browser history entries', () => {
  const h = harness(); h.state().acceptHash('#invite=private-token');
  assert.equal(h.events.some(e => e[0] === 'hash'), false);
  assert.equal(h.state().current.route, 'recents');
});
test('project filter retirement is scoped to the confirmed project mutation', () => {
  const h = harness(); h.state().project('current'); h.state().clearProjectFilter('other'); assert.equal(h.state().current.projectFilterId, 'current');
  h.state().clearProjectFilter('current'); assert.equal(h.state().current.projectFilterId, null); assert.equal(h.state().current.projectId, 'current');
});

test('reconnecting the browser listener keeps one owner and disposing stops route dispatch', () => {
  const prior = globalThis.window;
  const target = new EventTarget(); target.location = { hash: '#drafts' }; globalThis.window = target;
  let reads = 0;
  connectFilesNavigation({ replaceHash() {}, persistRoute() {}, changed() {}, loadDocuments() { reads++; }, loadProjects() {} });
  try {
    const oldDispose = startFilesNavigation(); const dispose = startFilesNavigation();
    oldDispose(); target.dispatchEvent(new Event('hashchange')); assert.equal(reads, 1);
    dispose(); target.dispatchEvent(new Event('hashchange')); assert.equal(reads, 1);
  } finally { globalThis.window = prior; }
});
