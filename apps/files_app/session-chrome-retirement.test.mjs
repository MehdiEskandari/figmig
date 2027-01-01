import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
function declaration(path, name) {
  const source = read(path), start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  // Host declarations close at column zero; nested blocks are indented.
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, name);
  return source.slice(start, end + 2);
}

test('account retirement republishes workspace, admin, title, logo, toolbar and starred chrome without old labels', () => {
  const calls = [], sidebar = { workspace: { label: 'Private team', logoUrl: '/private-logo' }, starred: [{ id: 'private-doc' }] };
  const toolbar = { workspace: { initial: 'P' }, title: 'Private team' }, nodes = {};
  let host;
  const app = new Proxy({
    connectFilesContext: value => { host = value; },
    syncCollectionFilters: () => { calls.push('filters'); nodes.apiOrganizations = []; },
    syncProjectCollection: () => { calls.push('projects'); },
    updateSidebar: value => Object.assign(sidebar, value), updateToolbar: value => Object.assign(toolbar, value),
  }, { get: (target, name) => name in target ? target[name] : () => { calls.push(name); } });
  Object.assign(nodes, {
    window: { FigmigFilesReact: app }, document: { title: 'Private team Admin Console - Figmig Files' },
    workspaceMenuItems: [{ id: 'old', label: 'Private team', initial: 'P', planLabel: 'Professional', planTone: 'professional' }],
    apiWorkspaces: [], apiWorkspaceId: null, activeWorkspaceId: null, apiOrganizations: [{ id: 'old-org', name: 'Private org' }],
    activePageRoute: 'admin', activeAdminPage: 'billing', activeFilesTab: 'recently-viewed', activeTrashTab: 'files', projectFavoriteActive: false,
    filesApp: null, filesMain: null, grid: { setAttribute() {} }, fileCards: [], starredDocIds: new Set(),
    accountProfile: { name: 'Replacement account', email: '', user_id: 'next' },
    _userAvatarColorFor: () => ({ bg: '#000', color: '#fff' }),
    isPaidPlan: () => false, FigmaFilesContextWorkflow: { freePlanUpgradeNudge: () => ({ hidden: true }) },
    filterState: { sort: 'Last viewed' }, filesTabConfigs: { 'recently-viewed': { ariaLabel: 'Recently viewed files' } }, adminConsolePages: [],
    syncFilterLabels() {}, setFilesRouteLoading() {}, renderCards() {}, FIGMA_VIEWER_PATH: '/design/',
  });
  const context = vm.createContext(nodes);
  for (const [path, names] of [
    ['./modules/modals/plan.js', ['currentWorkspace', 'activePageTitle', 'syncSidebarPlanState', 'syncDesignPillState', 'syncWorkspaceRow', 'syncSidebarRoutes', 'syncPageChrome']],
    ['./modules/docs/stars.js', ['rebuildWorkspaceMenuFromApi']], ['./modules/docs/core-state.js', ['syncAdminSidebarChrome']],
    ['./modules/ui/avatar.js', ['syncProfileChrome']], ['./modules/contexts/menus.js', ['renderStarredSidebarList']],
  ]) for (const name of names) vm.runInContext(declaration(path, name), context);
  const source = read('./modules/admin/org-admin.js');
  vm.runInContext(source.slice(source.indexOf('window.FigmigFilesReact.connectFilesContext({'), source.indexOf('// Synthetic Trash role')), context);
  host.retired();
  assert.equal(nodes.workspaceMenuItems.length, 0);
  assert.equal(sidebar.workspace.label, 'Workspace'); assert.equal(sidebar.workspace.logoUrl, '');
  assert.equal(sidebar.admin.title, 'Workspace admin'); assert.equal(sidebar.plan.showAdmin, false);
  assert.equal(toolbar.workspace.initial, '?'); assert.equal(toolbar.title, 'Admin');
  assert.equal(nodes.document.title, 'Workspace Admin Console - Figmig Files');
  assert.equal(sidebar.starred.length, 0); assert.equal(nodes.apiOrganizations.length, 0);
  assert.ok(calls.indexOf('filters') < calls.indexOf('syncFileMetadata'));
  assert.ok(calls.includes('syncFileCreation')); assert.ok(calls.includes('syncWorkspaceLifecycle')); assert.ok(calls.includes('closeFilesMenus'));
});

test('collection filter host scope follows session identity rather than reusable opaque credential text', () => {
  let identity = '1:account-a', host;
  const source = read('./modules/bootstrap/files-cards.js');
  vm.runInNewContext(source.slice(0, source.indexOf('window.FigmigFilesReact.connectProjectCollection')), {
    window: { FigmigFilesReact: { connectCollectionFilters: value => { host = value; } } },
    apiWorkspaceId: 'space', settingsFormIdentity: () => identity,
  });
  const first = host.scope(); identity = '2:account-b';
  assert.notEqual(host.scope().identity, first.identity); assert.equal(host.scope().workspaceId, 'space');
  assert.equal(host.scope().identity, '2:account-b');
});
