import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createSharingNativeOwner } from './sharing-native-owner.js';
import { createClipboardTextController } from './clipboard-text-controller.js';
const { outputFiles } = await build({ stdin: { contents: "export {createSharingStore} from './src/features/sharing/store';", resolveDir: fileURLToPath(new URL('..', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createSharingStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const between = (start, end) => { const a = source.indexOf(start), b = source.indexOf(end, a + start.length); assert.ok(a >= 0 && b > a, start); return source.slice(a, b); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const ok = value => ({ ok: true, status: 200, json: async () => value });
function harness(options = {}) {
  const store = createSharingStore({ schedule: () => 1, cancel() {} }), calls = [];
  const native = { ready: true, host: true, page: 'page', prototype: false, scope: 'actor:doc:branch', viewer: { documentId: 'doc', workspaceId: 'workspace', projectId: '', yourRole: 'owner', me: { id: 'me', email: 'user@example.test' } }, access: { role: 'owner', mode: 'edit' }, metadataReads: 0 };
  const editorUi = { connectSharing: engine => store.getState().connect(engine), openSharing: value => store.getState().show(value), openSharingEmbed: () => store.getState().showEmbed(), openSharingMove: () => store.getState().showMove(), closeSharing: value => store.getState().close(value?.focusTrigger), publishSharing: () => store.getState().publish(), isSharingOpen: () => store.getState().isOpen(), refreshSharingRequests: () => store.getState().refreshRequests(), getSharingPendingRequestCount: () => { store.getState().isOpen(); return store.getState().requests.filter(row => row.status === 'pending').length; } };
  const ports = { isReady: () => native.ready, hasHost: () => native.host, getViewerContext: () => native.viewer, getAccess: () => native.access, getPageId: () => native.page, isPrototypePlayback: () => native.prototype, getScopeKey: () => native.scope, getIdentity: () => { native.metadataReads++; return { name: 'You', avatar: '/avatar' }; }, getFileName: () => 'File', getManifestMeta: () => ({ author: 'Author' }), getLink: mode => `local/#${mode || 'main'}`, getEmbedCode: () => '<iframe />', closePeers: () => calls.push('close-peers'), apiFetch: async path => {
    calls.push(['request', path]);
    if (path === '/v1/me/feature-flags') return ok({ flags: { public_share: true } });
    if (path === '/v1/documents/doc/edit-requests') return ok({ requests: [{ id: 'request', status: 'pending' }] });
    if (path === '/v1/workspaces/workspace') return ok({ your_role: 'editor' });
    if (path === '/v1/workspaces/workspace/projects') return ok({ projects: [{ id: 'destination', name: 'Destination' }] });
    return ok({});
  }, copyText: async () => true, deleteComment: async () => true, commitLocation: value => { calls.push(['move', value]); native.viewer.workspaceId = value.workspaceId; native.viewer.projectId = value.projectId; }, renderRequestBadge: count => calls.push(['badge', count]), markCommentPromptSeen: () => calls.push('seen'), hint: value => calls.push(['hint', value]), focusTrigger: () => calls.push('focus'), editorUi, ...options.ports };
  Object.assign(native, options.native); const owner = createSharingNativeOwner(ports);
  return { store, state: () => store.getState(), native, calls, ports, owner, open: async value => { owner.openShareModal(value); await tick(); } };
}
test('cold and hostless native Sharing never reads late document getters, while player remains available', () => {
  let reads = 0; const forbidden = () => { reads++; throw Error('late bootstrap read'); };
  for (const native of [{ ready: false }, { host: false }]) {
    const h = harness({ native, ports: { getViewerContext: forbidden, getAccess: forbidden, getScopeKey: forbidden } });
    assert.equal(h.owner.context().available, false); h.owner.renderShareModal(); assert.equal(h.owner.openShareModal(), false); assert.equal(reads, 0);
  }
  const player = harness({ native: { prototype: true } }); assert.equal(player.owner.context().available, true); assert.equal(player.owner.openShareModal(), true); assert.equal(player.state().context.prototype, true); assert.equal(player.state().snapshot.links.main, 'local/#prototype');
});
test('snapshot preserves literal native URLs, identity fallbacks and metadata laziness while closed', async () => {
  const h = harness(); for (let i = 0; i < 10; i++) h.owner.renderShareModal(); assert.equal(h.native.metadataReads, 0);
  await h.open(); assert.equal(h.native.metadataReads, 1); assert.equal(h.state().snapshot.identity.prototypeName, 'user@example.test'); assert.deepEqual(h.state().snapshot.links, { main: 'local/#main', dev: 'local/#dev', prototype: 'local/#prototype', embed: '<iframe />' }); assert.equal(h.calls[0], 'close-peers');
  h.native.viewer.me = {}; assert.equal(h.owner.snapshot().identity.prototypeName, 'Author'); assert.equal(h.owner.context().canManagePublic, true, 'Role capability must not depend on an unloaded feature flag');
});
test('closed reviewer resource publishes native badge and permission transition clears it without a metadata projection', async () => {
  const h = harness(); await h.owner.loadDocumentEditRequests(); assert.equal(h.owner.pendingRequestCount(), 1); assert.equal(h.state().open, false); assert.equal(h.native.metadataReads, 0); assert.deepEqual(h.calls.at(-1), ['badge', 1]);
  h.native.access = { role: 'viewer', mode: 'view' }; h.owner.renderShareModal(); assert.equal(h.owner.pendingRequestCount(), 0); assert.deepEqual(h.calls.at(-1), ['badge', 0]); assert.equal(h.native.metadataReads, 0);
});
test('native move commits own project change once but retired page ABA response cannot commit', async () => {
  for (const retire of [false, true]) {
    const held = deferred(), h = harness();
    // Reconnect the same store through its real adapter with a held transport.
    const original = h.ports.apiFetch; h.state().disconnect();
    h.ports.apiFetch = (path, init) => init?.method === 'PATCH' ? held.promise : original(path, init); h.owner = createSharingNativeOwner(h.ports);
    h.owner.openShareMoveModal(); await tick(); assert.equal(h.state().projectId, 'destination'); const pending = h.state().submitMove();
    if (retire) { h.native.page = 'other'; h.owner.renderShareModal(); h.native.page = 'page'; h.owner.renderShareModal(); }
    held.resolve(ok({ project_id: 'destination', workspace_id: 'workspace' })); assert.equal(await pending, !retire); assert.equal(h.calls.filter(row => Array.isArray(row) && row[0] === 'move').length, retire ? 0 : 1); assert.equal(h.native.viewer.projectId, retire ? '' : 'destination');
    if (!retire) assert.equal(h.state().view, 'main');
  }
});
test('native Sharing copy forwards lifetime into the real rejected clipboard fallback', async () => {
  const held = deferred(), fallback = [], clipboard = createClipboardTextController({ navigatorApi: { clipboard: { writeText: () => held.promise } }, ownerDocument: { createElement: () => { fallback.push('textarea'); return {}; } } });
  const h = harness({ ports: { copyText: (value, options) => clipboard.copyTextToClipboard(value, options) } }); await h.open(); const pending = h.state().copy('main'); h.native.page = 'other'; h.owner.renderShareModal(); held.reject(Error('denied')); assert.equal(await pending, false); assert.deepEqual(fallback, []); assert.equal(h.calls.some(row => row[0] === 'hint'), false);
});
test('native confirmation waits for persistence and converts a current false result into retained error UI', async () => {
  for (const retire of [false, true]) {
    const held = deferred(); let captured; const h = harness({ ports: { deleteComment: (id, op) => { captured = { id, op }; return held.promise; } } });
    await h.open({ view: 'comment-delete', commentId: 'captured-root' }); const pending = h.state().confirmDelete(); assert.equal(captured.id, 'captured-root'); assert.equal(h.state().deleteBusy, true);
    if (retire) { h.owner.closeShareModal(); await h.open({ view: 'comment-delete', commentId: 'new-root' }); }
    held.resolve(false); assert.equal(await pending, false); assert.equal(h.state().open, true); assert.equal(h.state().commentId, retire ? 'new-root' : 'captured-root'); assert.equal(h.state().toast, retire ? '' : 'The comment could not be deleted.');
  }
});
test('actual native registration preserves all peer closures, direct captured root deletion, guarded clipboard and movement event', async () => {
  const calls = [], viewerContext = { documentId: 'doc' }, state = { pageId: 'page', prototypePlaybackActive: true }, el = { shareModalRoot: {}, shareTrigger: { focus: () => calls.push('focus') } }; let config;
  const names = ['closeUrlImportModal', 'closeContextMenu', 'closeZoomMenu', 'closePrototypeViewMenu', 'closeProfileMenu', 'closeSidebarProjectMenu', 'closeMissingFontsModal'];
  const dependencies = { createSharingNativeOwner: value => { config = value; return {}; }, sharingPresentationReady: true, el, viewerContext, state, window: { FigmaViewerSessionAccess: {}, dispatchEvent: event => calls.push(['event', event]) }, CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } }, fileHeaderContextKey: () => 'scope', shareModalIdentity: () => ({}), currentFileName: () => 'File', data: { meta: {} }, shareModalLinkUrl: () => '', shareModalEmbedCode: () => '', shareApiFetch: () => {}, copyTextToClipboard: (...args) => calls.push(['copy', ...args]), deleteComment: (...args) => calls.push(['delete', ...args]), renderDocumentEditRequestBadge: () => {}, flashToolHint: () => {}, ...Object.fromEntries(names.map(name => [name, (...args) => calls.push([name, ...args])])) };
  Function(...Object.keys(dependencies), between('    const sharingUi = createSharingNativeOwner(', "    immediateLocalPresentation.subscribe('selection', renderShareModal);"))(...Object.values(dependencies));
  config.closePeers(); assert.deepEqual(calls.map(row => row[0]), names); const op = { signal: new AbortController().signal, isCurrent: () => true }; config.copyText('literal', op); config.deleteComment('captured', op); assert.equal(calls.at(-2)[2], op); assert.equal(calls.at(-1)[2], op);
  const location = { documentId: 'doc', workspaceId: 'workspace', projectId: 'destination' }; config.commitLocation(location, op); assert.equal(viewerContext.projectId, 'destination'); assert.equal(calls.at(-1)[1].type, 'figma:document-location-changed');
  config.commitLocation({ ...location, projectId: 'stale' }, { ...op, isCurrent: () => false }); assert.equal(viewerContext.projectId, 'destination'); config.focusTrigger(); assert.notEqual(calls.at(-1), 'focus');
});

test('actual player capture handler leaves Sharing keys to React and preserves outside player/escape ownership', async () => {
  let closes = 0, publications = 0, cancels = 0;
  const sharingSelector = '#share-modal-root [data-share-modal-shell]';
  const commentsSelector = '#editor-comments-carrier, #viewer-comments-shell, #viewer-comment-row-menu, #viewer-comment-resolution-toast';
  class Target {
    constructor(surface) { this.surface = surface; }
    closest(selector) {
      return (selector.includes(sharingSelector) && this.surface === 'sharing')
        || (selector.includes(commentsSelector) && this.surface === 'comments') ? this : null;
    }
  }
  let ports;
  const env = {
    state: { prototypePlaybackActive: true }, sharingUi: { isShareModalOpen: () => true },
    Element: Target, closeShareModal: () => closes++,
    window: { FigmigEditorUI: { configurePrototypePlayer: value => { ports = value; } } },
    prototypePlayerLiveBinding: { cancel: () => cancels++ }, publishPrototypePlayerReact: () => publications++,
  };
  const configure = between('    window.FigmigEditorUI?.configurePrototypePlayer?.({', '    connectPrototypePlayerReact();');
  Function(...Object.keys(env), viewerFunctionSource(source, 'handlePrototypePlaybackNativeKeydown') + '\n' + configure)(...Object.values(env));
  assert.match(source, /window\.addEventListener\('keydown', handlePrototypePlayerKeydown, true\)/);
  const event = (surface, key) => ({
    key, target: new Target(surface), defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; },
  });
  for (const surface of ['sharing', 'comments']) for (const key of ['ArrowLeft', 'ArrowRight', ' ', 'r', 'z', 'c', 'Escape', 'Tab']) {
    const input = event(surface, key);
    assert.equal(ports.sharedKeyboard(input), true);
    assert.equal(input.defaultPrevented || input.stopped, false);
  }
  assert.equal(closes, 0);
  const escape = event('canvas', 'Escape');
  assert.equal(ports.sharedKeyboard(escape), false);
  assert.equal(ports.nativeKeyboard(escape), true);
  assert.equal(escape.defaultPrevented && escape.stopped, true);
  assert.deepEqual([closes, publications, cancels], [1, 1, 1]);
});
