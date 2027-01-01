import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build } from 'esbuild';

// Real entry and stores with only the React renderer replaced. Browser tests
// separately prove DOM, focus and native transport behavior.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('./src/main.tsx', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic',
  plugins: [{ name: 'sharing-bootstrap-renderer', setup(builder) {
    builder.onResolve({ filter: /^react-dom(?:\/client)?$/ }, args => ({ path: args.path, namespace: 'bootstrap-renderer' }));
    builder.onLoad({ filter: /.*/, namespace: 'bootstrap-renderer' }, () => ({
      contents: 'export const createRoot=node=>({render:element=>globalThis.__mounts.push([node.id,element.type.name])}); export const createPortal=element=>element; export const flushSync=callback=>callback();', loader: 'js',
    }));
  } }],
});
const entry = Buffer.from(outputFiles[0].contents).toString();
function bootstrap(mode) {
  const mounts = [], window = {}, document = {
    activeElement: null,
    documentElement: { dataset: { figmigSurface: mode === 'player' ? 'prototype' : 'design' } },
    getElementById: id => mode === 'missing-host' && id === 'share-modal-root' ? null : { id, dataset: {} },
  };
  vm.runInNewContext(entry, { window, document, __mounts: mounts, require: createRequire(import.meta.url), module: { exports: {} }, exports: {}, process, console, setTimeout, clearTimeout, AbortController, URL }, { timeout: 10000 });
  return { ui: window.FigmigEditorUI, mounts };
}
function engineHarness(prototype = false) {
  const reads = [], badges = [];
  const context = { scopeKey: 'actor:document', pageId: 'page', permissionKey: 'owner:edit', available: true, prototype,
    documentId: 'document', workspaceId: 'workspace', projectId: '', canInvite: true, canReview: true, canManagePublic: true };
  const observe = (name, value) => (...args) => { reads.push(name); return typeof value === 'function' ? value(...args) : value; };
  const engine = {
    context: observe('context', () => context),
    snapshot: observe('snapshot', { fileName: 'Example', identity: { name: 'Owner', avatar: '', userId: 'owner', prototypeName: 'Owner' }, role: 'owner', links: { main: '/design/', dev: '/design/?mode=dev', prototype: '/proto/', embed: '<iframe />' } }),
    beforeOpen: observe('beforeOpen'),
    loadMembers: observe('loadMembers', async () => []),
    loadRequests: observe('loadRequests', async () => [{ id: 'pending', status: 'pending', name: 'Pending', email: '' }, { id: 'approved', status: 'approved', name: 'Done', email: '' }]),
    loadPublic: observe('loadPublic', async () => ({ enabled: false, tokens: [] })),
    loadProjects: observe('loadProjects', async () => ({ role: 'owner', projects: [] })),
    invite: observe('invite', async () => ''), updateMember: observe('updateMember', async () => {}),
    decideRequest: observe('decideRequest', async () => {}), savePublic: observe('savePublic', async () => {}),
    move: observe('move', async () => {}), deleteComment: observe('deleteComment', async () => {}),
    copy: observe('copy', async () => true), requestsChanged: count => badges.push(count),
    markCommentPromptSeen: observe('markCommentPromptSeen'), hint: observe('hint'), focusTrigger: observe('focusTrigger'),
  };
  return { engine, context, reads, badges };
}

test('real entry mounts the shared Sharing owner once in editor and prototype player', () => {
  for (const mode of ['editor', 'player']) {
    const { ui, mounts } = bootstrap(mode), h = engineHarness(mode === 'player');
    ui.connectSharing(h.engine);
    assert.equal(mounts.filter(([id, component]) => id === 'share-modal-root' && component === 'SharingDialog').length, 1);
    if (mode === 'player') assert.deepEqual(mounts.map(row => Array.from(row)), [['editor-inspector-frame-root', 'PrototypeCommentsShell'], ['viewer-comments-shell', 'CommentsPanel'], ['editor-comments-canvas-root', 'CommentsCanvas'], ['share-modal-root', 'SharingDialog']]);
    assert.equal(ui.openSharing({ view: 'comment-delete', commentId: 'thread' }), true);
    assert.equal(ui.isSharingOpen(), true);
    h.context.pageId = 'different-page';
    ui.publishSharing();
    assert.equal(ui.isSharingOpen(), false, 'An obsolete comment confirmation retires on publication');
    assert.equal(ui.openSharing(), true);
    ui.openSharingEmbed();
    assert.equal(ui.isSharingOpen(), true);
    ui.closeSharing();
    assert.equal(ui.isSharingOpen(), false);
  }
});

test('missing Sharing host mounts nothing for the feature and calls no native port', async () => {
  const { ui, mounts } = bootstrap('missing-host'), h = engineHarness();
  ui.connectSharing(h.engine);
  assert.equal(ui.openSharing(), false);
  ui.openSharingEmbed(); ui.openSharingMove(); ui.publishSharing(); ui.closeSharing();
  await ui.refreshSharingRequests();
  assert.equal(ui.isSharingOpen(), false);
  assert.equal(ui.getSharingPendingRequestCount(), 0);
  assert.deepEqual(h.reads, []);
  assert.deepEqual(h.badges, []);
  assert.equal(mounts.filter(([id]) => id === 'share-modal-root').length, 0);
});

test('background pending badge read validates scope without opening Sharing or building metadata', async () => {
  const { ui } = bootstrap('editor'), h = engineHarness();
  ui.connectSharing(h.engine);
  await ui.refreshSharingRequests();
  assert.equal(ui.getSharingPendingRequestCount(), 1);
  assert.equal(ui.isSharingOpen(), false);
  assert.equal(h.reads.includes('snapshot'), false);
  h.context.permissionKey = 'viewer:read'; h.context.canReview = false;
  assert.equal(ui.getSharingPendingRequestCount(), 0, 'The first cheap badge read retires stale reviewer results');
  assert.equal(h.badges.at(-1), 0);
});
