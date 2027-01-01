'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync, transformSync } = require('esbuild');
const root = __dirname;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const loader = read('viewer-loader.js');
const css = read('viewer.css');
const viewer = read('viewer-app.js');
const composerSource = read('src/components/molecules/CommentsComposer.tsx');
const canvasSource = read('src/components/organisms/CommentsCanvas.tsx');
const emojiSource = read('src/components/molecules/CommentsEmojiPicker.tsx');

// Compile the real typed UI for this CommonJS contract runner, without emitting
// an app build or replacing its document/service ports with markup lookalikes.
const compiled = buildSync({ stdin: { contents: [
  "export * from './src/features/comments/store';",
  "export * from './src/features/comments/policy';",
  "export * from './src/features/comments/emoji-catalog';",
  "export * from './src/components/organisms/CommentsCanvas';",
  "export * from './src/components/organisms/CommentsPanel';",
  "export * from './src/components/molecules/CommentsThreadCard';",
  "export * from './src/components/molecules/CommentsEmojiPicker';",
  "export * from './src/components/molecules/CommentsMenu';",
  "export * from './viewer-app/comments-react-adapter.js';",
  "export * from './viewer-app/comments-account-service.js';",
  "export * from './viewer-app/comments-native-owner.js';",
  "export * from './viewer-app/comments-placement.js';",
  "export {COMMENT_EMOJI_FREQUENT_DEFAULTS} from './viewer-app/local-comment-controller.js';",
  "export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
].join('\n'), resolveDir: root }, bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'automatic' });
const compiledModule = { exports: {} };
new Function('require', 'module', 'exports', compiled.outputFiles[0].text)(require, compiledModule, compiledModule.exports);
const api = compiledModule.exports;
const { createCommentsStore, commentsStore, projectCommentsPanel, projectCommentsCanvas,
  createCommentsAccountService, createCommentPayload, updateCommentPayload,
  CommentsCanvas, CommentsPanel, CommentsThreadCard, CommentsEmojiPicker,
  createElement, renderToStaticMarkup } = api;
commentsStore.getInitialState = commentsStore.getState;
const render = (Component, props) => renderToStaticMarkup(createElement(Component, props));
function rootEventHandler(source, eventName, dependencies) {
  const match = source.match(new RegExp(`${eventName}=\\{(\\(event\\)\\s*=>\\s*\\{[\\s\\S]*?\\n      \\})\\}`));
  assert.ok(match, `${eventName} root callback must exist`);
  const code = transformSync(`const handler = ${match[1]};`, { loader: 'tsx', format: 'cjs' }).code;
  return new Function(...Object.keys(dependencies), `${code}; return handler;`)(...Object.values(dependencies));
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const author = { key: 'me', name: 'Owner', avatarUrl: '' };
const thread = { id: 'thread', revision: 'r1', kind: 'thread' };
function uiHarness(t, store = createCommentsStore()) {
  const context = { scopeKey: 'actor:doc:branch', pageId: 'page', permissionKey: 'owner', available: true, panelVisible: true, player: false, canCompose: true, canAttach: true };
  const calls = [], targetIds = new Set(['thread', 'entry', 'draft']);
  let panel = projectCommentsPanel({ threads: [{ ...thread, ordinal: 1, pageId: 'page', pageLabel: 'Page', author, authors: [author], text: 'Root', searchText: 'root reply owner', active: true, updatedAt: 10, canResolve: true, canDelete: true }], canMarkAllRead: true });
  let canvas = projectCommentsCanvas({ pins: [{ ...thread, kind: 'comment', label: '1', title: 'Comment 1', text: 'Root', active: true, canEdit: true, canDelete: true, canResolve: true, entries: [{ id: 'entry', revision: 'r1', author, text: 'Reply', canEdit: true, canDelete: true, reactions: [{ emoji: '👍', count: 2, mine: true }] }], placement: { x: 12, y: 24, inverseScale: 2 } }], composerPlacement: { x: 10, y: 20, side: 'right', inverseScale: 2 }, currentAuthor: author, frequentEmojis: ['👍'], mentions: [{ id: 'user', name: 'Peer', email: 'peer@example.test' }] });
  const engine = { context: () => context, readPanel: () => panel, readCanvas: () => canvas,
    targetCurrent: target => targetIds.has(target.id) && target.revision === 'r1', measureSurface: () => null,
    execute: (command, operation) => { calls.push({ command, operation }); return true; },
    uploadAttachment: async file => ({ id: file.name, url: `/asset/${file.name}`, name: file.name, assetUrl: `/asset/${file.name}`, contentType: file.type, byteSize: file.size, sha256: file.name }),
    typing() {}, clearTyping() {}, rememberEmoji: emoji => calls.push({ emoji }) };
  store.getState().connect(engine);
  t.after(() => store.getState().disconnect());
  return { store, state: () => store.getState(), engine, context, calls,
    get panel() { return panel; }, get canvas() { return canvas; },
    setPanel(value) { panel = projectCommentsPanel(value); store.getState().publishPanel(); },
    setCanvas(value) { canvas = projectCommentsCanvas(value); store.getState().publishCanvas(); },
    open(sessionId = 'session') { store.getState().openComposer({ sessionId, target: { id: 'draft', revision: 'r1', kind: 'composer' }, kind: 'comment', label: 'New comment', pinLabel: '+', targetLabel: '', text: 'A draft', attachments: [] }); } };
}
function serviceHarness(t, options = {}) {
  let records = options.records || [{ id: 'root / 1', body: 'Root', author_user_id: 'me', reactions: {}, read_at: 'read' }];
  let metadata = { me: { id: 'me' }, mentionCandidates: [], notificationMode: 'everything', notificationModeExplicit: false };
  const requests = [], context = { scope: 'actor:doc:page', mounted: true };
  const service = createCommentsAccountService({ documentId: 'doc', workspaceId: 'workspace', role: options.role || 'owner',
    getScope: () => context.scope, isMounted: () => context.mounted,
    getRecords: () => records, setRecords: value => { records = value; }, getMetadata: () => metadata, setMetadata: value => { metadata = { ...metadata, ...value }; },
    render() {}, publish() {}, renderMenus() {}, now: () => 'read-now',
    apiFetch: async (url, init = {}) => { requests.push({ url, init }); const data = options.response ? await options.response(url, init) : { comments: records }; return { ok: true, status: 200, json: async () => data }; },
  });
  t.after(() => service.dispose());
  return { service, requests, context, get records() { return records; }, get metadata() { return metadata; } };
}

test('canvas thread renders reaction tallies, own-reaction state and the real picker', t => {
  const h = uiHarness(t, commentsStore);
  const markup = render(CommentsCanvas);
  assert.match(markup, /class="comment-thread-dialog-reaction is-mine"/);
  assert.match(markup, /<span[^>]*>👍<\/span><strong>2<\/strong>/);
  assert.match(markup, /data-comment-thread-reaction-picker="entry"/);
  h.state().setReactionPicker('entry');
  assert.match(render(CommentsCanvas), /role="menu" aria-label="Add a reaction"/);
  assert.match(css, /\.comment-thread-dialog-reaction\.is-mine/);
});

test('reactions reach the exact persisted add/remove endpoints and preserve canonical tallies', async t => {
  const h = serviceHarness(t);
  assert.equal(await h.service.setReaction('root / 1', '👍', true), true);
  assert.deepEqual(h.records[0].reactions['👍'], { count: 1, me_reacted: true });
  assert.equal(await h.service.setReaction('root / 1', '👍', false), true);
  assert.equal(h.records[0].reactions['👍'], undefined);
  const writes = h.requests.filter(request => request.init.method);
  assert.deepEqual(writes.map(request => [request.url, request.init.method]), [
    ['/v1/comments/root%20%2F%201/reactions', 'POST'], ['/v1/comments/root%20%2F%201/reactions/%F0%9F%91%8D', 'DELETE'],
  ]);
  assert.deepEqual(JSON.parse(writes[0].init.body), { emoji: '👍' });
  assert.match(loader, /listen\(window, 'figma:comment-event'/);
});

test('headless comment refresh coalesces reads and keeps scoped visibility/recovery cleanup', async t => {
  const held = deferred(), h = serviceHarness(t, { response: () => held.promise });
  const first = h.service.refresh(), second = h.service.refresh();
  assert.equal(h.requests.length, 1);
  held.resolve({ comments: [{ id: 'refreshed', body: 'Server snapshot' }] });
  await Promise.all([first, second]);
  assert.equal(h.records[0].id, 'refreshed');
  const mount = loader.slice(loader.indexOf('function mountCommentsPanel('), loader.indexOf('// ── /M14.5'));
  assert.match(mount, /FigmaViewerInspector\?\.openCommentsPanel\?\.\(options\)/);
  assert.match(mount, /FigmaViewerInspector\?\.closeCommentsPanel\?\.\(\)/);
  assert.match(mount, /isMounted\(\) && !host\.hidden && document\.visibilityState !== 'hidden'/);
  assert.match(mount, /setInterval\(refreshVisible, 15_000\)/);
  assert.match(mount, /listen\(document, 'visibilitychange', refreshVisible\)/);
  assert.match(mount, /clearInterval\(refreshTimer\)/);
  assert.match(mount, /commentService\.dispose\(\)/);
  assert.doesNotMatch(mount, /(?:innerHTML|insertAdjacentHTML|createElement)\s*\(?/);
});

test('composer emoji and mentions use real UI and workspace member metadata', async t => {
  const service = serviceHarness(t, { response: () => ({ members: [{ user_id: 'peer', display_name: 'Peer', email: 'peer@example.test' }, { user_id: 'without-email' }] }) });
  assert.deepEqual(await service.service.loadMentionCandidates(), [{ userId: 'peer', displayName: 'Peer', email: 'peer@example.test' }]);
  assert.equal(service.requests[0].url, '/v1/workspaces/workspace/members?limit=200');
  const h = uiHarness(t, commentsStore); h.open();
  h.state().setComposerPicker('mention');
  const mention = render(CommentsCanvas);
  for (const action of ['emoji', 'mention', 'attach']) assert.match(mention, new RegExp(`data-comment-compose-action="${action}"`));
  assert.match(mention, /comment-compose-picker--mention/); assert.match(mention, /peer@example\.test/);
  h.state().setComposerPicker('emoji'); assert.match(render(CommentsCanvas), /comment-compose-picker--emoji/);
});

test('mention insertion uses the captured caret and restores that exact selection', t => {
  const h = uiHarness(t); h.open();
  h.state().setComposerText('Before after');
  class Element { closest(selector) { return selector === '[data-comment-compose-action]' ? this : null; } }
  const pointer = rootEventHandler(composerSource, 'onPointerDown', {
    Element, store: h.store, input: { current: { selectionStart: 7, selectionEnd: 7 } },
  });
  let stopped = 0;
  pointer({ target: new Element(), stopPropagation() { stopped++; } });
  assert.equal(stopped, 1);
  assert.equal(h.state().composer.selectionStart, 7);
  assert.equal(h.state().composer.selectionEnd, 7);
  h.state().setComposerPicker('mention');
  assert.equal(h.state().composer.text, 'Before @after', 'The toolbar starts a mention at the captured caret');
  h.state().insertComposer('peer@example.test', true);
  assert.equal(h.state().composer.text, 'Before @peer@example.test after');
  assert.deepEqual(h.state().focus.select, { start: 26, end: 26 });
  assert.equal(h.state().focus.selector, '[data-comment-compose-input="true"]');
  assert.equal(h.state().composer.picker, '');
  h.state().insertComposer('👍'); assert.deepEqual(h.calls.filter(value => value.emoji), [{ emoji: '👍' }]);
  assert.match(composerSource, /onSelect=[\s\S]*?setComposerSelection/);
});

test('attachments upload through the real service and render/remove with exact persistence metadata', async t => {
  const service = serviceHarness(t, { response: () => ({ asset_url: '/asset', content_type: 'image/png', byte_size: 3, sha256: 'sha' }) });
  const uploaded = await service.service.uploadAttachment(new File(['png'], 'image.png', { type: 'image/png' }));
  assert.equal(service.requests[0].url, '/v1/documents/doc/assets?purpose=comment');
  assert.equal(service.requests[0].init.body.get('file').name, 'image.png');
  assert.equal(uploaded.download_url, '/asset');
  await assert.rejects(service.service.uploadAttachment(new File(['text'], 'no.txt', { type: 'text/plain' })), /PNG, JPEG, and GIF/);
  const h = uiHarness(t, commentsStore); h.open();
  await h.state().upload(Array.from({ length: 6 }, (_, index) => new File(['png'], `${index}.png`, { type: 'image/png' })));
  assert.equal(h.state().composer.attachments.length, 5);
  assert.equal((render(CommentsCanvas).match(/data-comment-compose-remove-attachment=/g) || []).length, 5);
  h.state().removeAttachment(2);
  assert.deepEqual(h.state().composer.attachments.map(value => value.id), ['0.png', '1.png', '3.png', '4.png']);
  const persisted = createCommentPayload({ body: 'Attached', attachments: Array(6).fill(uploaded) });
  assert.deepEqual(persisted.attachments, Array(5).fill({ asset_url: '/asset', content_type: 'image/png', byte_size: 3, sha256: 'sha' }));
  assert.match(composerSource, /onDrop=[\s\S]*?\.upload\(files\)/);
  assert.match(composerSource, /onPaste=[\s\S]*?\.upload\(images\)/);
});

test('slow submissions cannot duplicate posts or clear a replacement composer draft', async t => {
  const h = uiHarness(t), held = deferred(); let command, operation, count = 0;
  h.engine.execute = (value, op) => { count++; command = value; operation = op; return held.promise; };
  h.open('old'); h.state().setComposerText('  Captured message  ');
  const submission = h.state().submitComposer();
  assert.equal(await h.state().submitComposer(), false); assert.equal(count, 1);
  assert.equal(command.text, 'Captured message'); assert.equal(command.sessionId, 'old');
  h.open('new'); h.state().setComposerText('New draft');
  assert.equal(operation.signal.aborted, true);
  held.resolve(true); assert.equal(await submission, false);
  assert.equal(h.state().composer.text, 'New draft'); assert.equal(h.state().composer.sessionId, 'new');
  assert.deepEqual(h.state().pending, {}); assert.equal(h.state().error, '');
});

test('canvas comment payloads preserve page/world anchors and the native domain owns reconciliation', () => {
  const payload = createCommentPayload({ body: 'Pin', nodeId: 'node', pageId: 'page', x: 12, y: 24, offsetX: 3, offsetY: 4 });
  assert.deepEqual(payload, { body: 'Pin', node_id: 'node', page_id: 'page', position_x: 12, position_y: 24, anchor_offset_x: 3, anchor_offset_y: 4 });
  assert.deepEqual(updateCommentPayload('pin', { nodeId: null, offsetX: null, offsetY: null }), { id: 'pin', payload: { detach_node: true, clear_anchor_offset: true } });
  assert.match(loader, /figma:comments-snapshot-changed/); assert.match(loader, /figma:server-comment-focus-request/);
  assert.match(viewer, /const commentsUi = createCommentsDomainController\(/);
  assert.match(viewer, /setComments, syncServerSnapshot: syncServerCommentSnapshot, normalizeServerComment: serverCommentRecord/);
  assert.match(viewer, /anchorOffsetX/); assert.match(viewer, /beginServerCommentPinDrag/); assert.match(viewer, /finishServerCommentPinDrag/);
  assert.match(viewer, /commentsUi\.moveComment\(drag\.original, finalComment, patch/);
  assert.match(viewer, /source: 'comment-navigation'/);
});

test('comment pins and floating controls own their pointer sequence above the canvas', () => {
  const begin = viewer.indexOf('function beginServerCommentPinDrag(event)'), end = viewer.indexOf('function updateServerCommentPinDrag(event)');
  assert.ok(begin >= 0 && end > begin);
  const body = viewer.slice(begin, end);
  assert.match(body, /event\.stopPropagation\(\)/); assert.doesNotMatch(body, /event\.preventDefault\(\)/);
  assert.match(viewer, /'\.comment-pin-shell, \[data-comment-thread-dialog\], \[data-comment-compose-shell="true"\]'/);
  assert.match(canvasSource, /onPointerDown=\{\(event\)\s*=>\s*event\.stopPropagation\(\)\}/);
  assert.match(composerSource, /onPointerDown=[\s\S]*?event\.stopPropagation\(\)/);
  assert.match(read('src/components/molecules/CommentsCanvasThread.tsx'), /onPointerDown=\{\(event\)\s*=>\s*event\.stopPropagation\(\)\}/);
});

test('reaction child metrics and measured above/below placement preserve native geometry', () => {
  assert.match(css, /\.comment-thread-dialog-reaction > span \{/); assert.match(css, /flex: 0 0 18px/);
  assert.match(css, /font-family: EmojiMart/); assert.match(css, /\.comment-thread-dialog-reaction strong \{[^}]*padding-left: 4px/s);
  assert.match(css, /\.comment-thread-dialog-reaction \{[^}]*gap: 0/s); assert.match(css, /\.comment-thread-reaction-picker\.is-below/);
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const viewport = rect(0, 0, 800, 600), surface = rect(100, 0, 300, 200);
  for (const [top, side] of [[40, 'below'], [550, 'above']]) {
    const anchor = rect(100, top, 32, 32);
    const result = api.resolveCommentsSurfacePlacement({ kind: 'reaction', anchor, surface, container: anchor, scaleX: 1, scaleY: 1 }, { viewport });
    assert.equal(result.side, side); assert.equal(result.offsetX, 0); assert.equal(result.offsetY, 0);
  }
});

test('emoji catalog, search and keyboard grid stay with the actual React picker', t => {
  const h = uiHarness(t, commentsStore), catalog = api.commentEmojiCatalog(['👍']);
  assert.deepEqual(api.COMMENT_EMOJI_FREQUENT_DEFAULTS, ['➕', '👍', '👎', '👀', '😍', '😂', '🔥', '😀', '😅']);
  assert.ok(catalog[0].emojis[0].searchText.includes('+1'));
  h.state().setEmojiQuery('+1');
  const markup = render(CommentsEmojiPicker, { frequent: ['👍'], onChoose() {}, onClose() {} });
  assert.match(markup, /aria-label="Search for emojis"/); assert.match(markup, /placeholder="Search"/);
  assert.match(markup, /data-comment-emoji-search-terms=/); assert.match(markup, /data-comment-emoji="👍"/);
  assert.doesNotMatch(markup, /data-comment-emoji-custom/);
  const navigation = [], chosen = [], search = { current: {} };
  let active = 0;
  const items = Array.from({ length: 20 }, (_, index) => ({ emoji: `emoji-${index}` }));
  const buttons = items.map((_, index) => ({ scrollIntoView: options => navigation.push(['scroll', index, options]), focus: options => navigation.push(['focus', index, options]) }));
  const key = (value, composing = false, inSearch = true) => {
    const handler = rootEventHandler(emojiSource, 'onKeyDown', {
      items, active, search, root: { current: { querySelectorAll: selector => { assert.equal(selector, '[data-comment-emoji]:not([hidden])'); return buttons; } } },
      setActive: value => { active = value; }, onChoose: value => chosen.push(value), onClose() {},
    });
    const event = { key: value, nativeEvent: { isComposing: composing }, target: inSearch ? search.current : buttons[active],
      stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } };
    handler(event); return event;
  };
  assert.equal(key('ArrowDown').prevented, true); assert.equal(active, 9);
  assert.deepEqual(navigation.pop(), ['scroll', 9, { block: 'nearest' }]);
  assert.equal(key('ArrowUp').prevented, true); assert.equal(active, 0);
  key('End', false, false); assert.equal(active, 19);
  assert.deepEqual(navigation.pop(), ['focus', 19, { preventScroll: true }]);
  key('Home'); assert.equal(active, 0);
  key('Enter'); assert.deepEqual(chosen, ['emoji-0']);
  const composing = key('ArrowDown', true); assert.equal(active, 0); assert.equal(composing.prevented, undefined);
  assert.match(css, /\.comment-emoji-category-tab \{[^}]*width: 34px;[^}]*height: 28px/s);
  assert.match(css, /\.comment-emoji-search-shell input \{[^}]*width: 310px;[^}]*height: 37px/s);
  assert.match(css, /grid-template-columns: repeat\(9, 34px\)/); assert.match(css, /\.comment-emoji-grid-button\[aria-selected="true"\]/);
});

test('drag regions retain native gesture ownership and exact persisted/rendered bounds', t => {
  const payload = createCommentPayload({ body: 'Region', regionWidth: 120, regionHeight: 48 });
  assert.deepEqual(payload, { body: 'Region', region_width: 120, region_height: 48 });
  assert.deepEqual(updateCommentPayload('pin', { regionWidth: null, regionHeight: null }), { id: 'pin', payload: { clear_region: true } });
  const h = uiHarness(t, commentsStore);
  h.setCanvas({ ...h.canvas, regions: [{ id: 'region', x: 20, y: 40, width: 120, height: 48 }, { id: '', x: 5, y: 6, width: 7, height: 8, draft: true }] });
  const markup = render(CommentsCanvas);
  assert.match(markup, /data-comment-region-id="region" style="left:20px;top:40px;width:120px;height:48px"/);
  assert.match(markup, /data-comment-region-draft="true" style="left:5px;top:6px;width:7px;height:8px"/);
  assert.match(viewer, /startCommentRegionDraft/); assert.match(viewer, /finishCommentRegionDraft/); assert.match(viewer, /state\.commentRegionDraft/);
  assert.match(css, /\.comment-region-outline/);
});

test('realtime reconnect keeps retrying at a capped cadence until a terminal session response', () => {
  assert.match(loader, /const RECONNECT_MAX_BACKOFF_MS = 30_000/);
  assert.match(
    loader,
    /Math\.pow\(2, Math\.min\(reconnectAttempt, 15\)\) \* 1000/,
  );
  assert.match(loader, /RECONNECT_MAX_BACKOFF_MS/);
  assert.doesNotMatch(loader, /MAX_RECONNECT_ATTEMPTS/);
  assert.doesNotMatch(loader, /realtime giving up after/);
  assert.match(
    loader,
    /mint\.info\.action === 'login' \|\| mint\.info\.action === 'plan'/,
  );
});

test('offline session minting cannot strand collaboration bootstrap on a pending fetch', () => {
  assert.match(loader, /const REALTIME_SESSION_MINT_TIMEOUT_MS = 10_000/);
  assert.match(loader, /navigator\.onLine === false/);
  assert.match(loader, /realtime session mint skipped while offline/);
  assert.match(loader, /const controller = new AbortController\(\)/);
  assert.match(loader, /controller\.abort\(\)/);
  assert.match(loader, /Promise\.race\(\[request, timeout\]\)/);
  assert.match(loader, /signal: controller\.signal/);
  assert.match(loader, /realtime session mint timed out/);
});

test('precise and durable permission events coalesce without overlapping session mints', () => {
  assert.match(loader, /const PERMISSION_REFRESH_DEBOUNCE_MS = 350/);
  assert.match(loader, /let permissionRefreshTimer = null/);
  assert.match(loader, /window\.clearTimeout\(permissionRefreshTimer\)/);
  assert.match(loader, /pendingPermissionRefreshReason = String\(reason \|\| 'permission-change'\)/);
  assert.match(loader, /}, PERMISSION_REFRESH_DEBOUNCE_MS\)/);
  assert.match(loader, /if \(permissionRefreshTimer\) return;[\s\S]*?scheduleReconnect\('server-migrate'/);
  assert.match(loader, /let reconnectMintInFlight = false/);
  assert.match(loader, /if \(reconnectMintInFlight\)/);
  assert.match(loader, /if \(reconnectAfterMintReason\)/);
  assert.match(loader, /Discard its[\s\S]*?instead of ever building two pipelines/);
});

test('document revision cursor fences missed restore and merge events across reconnect', () => {
  assert.match(loader, /DOCUMENT_REVISION_STORAGE_PREFIX = 'figma\.realtime\.document-revision\.'/);
  assert.match(loader, /readDocumentRevisionCursor\(doc\.id\)/);
  assert.match(loader, /rememberInitialDocumentRevision\(loadedDocumentRevision\)/);
  assert.match(loader, /rememberInitialDocumentRevision\(session\?\.document_revision\)/);
  assert.match(loader, /observeDocumentRevision\(mint\.session\?\.document_revision, 'session-reconnect'\)/);
  assert.match(loader, /observeDocumentRevision\(status\.documentRevision, 'open-doc'\)/);
  assert.match(loader, /reloadForDocumentRevision\(null, 'doc-event'/);
  assert.match(loader, /clearDocumentRevisionCursor\(doc\.id\)/);
  assert.match(loader, /reason: 'document-revision-changed'/);
  assert.match(loader, /window\.setTimeout\(reload, 1500\)/);
});

test('page lifecycle closes clean reloads without breaking cancelled unsaved navigation', () => {
  assert.match(loader, /const hasPendingUnloadWork = \(\) =>/);
  assert.match(loader, /if \(warnUnsavedBeforeUnload\(event\)\) return;/);
  assert.match(loader, /handleUnload\(\);/);
  assert.match(loader, /rawWs\.close\(1000, 'page_unload'\)/);
  assert.match(loader, /window\.addEventListener\('beforeunload', handleBeforeUnload\)/);
  assert.match(loader, /window\.addEventListener\('pagehide', handleUnload\)/);
  assert.match(loader, /window\.addEventListener\('pageshow', handlePageShow\)/);
  assert.match(loader, /scheduleReconnect\('bfcache-pageshow', \{ immediate: true \}\)/);
  assert.match(loader, /startAwarenessHeartbeat\(\)/);
});

test('total access revocation quarantines edits and destroys the stale document heap', () => {
  assert.match(loader, /const hardCloseRevokedDocument = \(mint\) =>/);
  assert.match(loader, /const isAccessLossStatus = \(mint\) =>/);
  assert.match(loader, /mint\?\.status === 403/);
  assert.match(loader, /mint\?\.status === 404/);
  assert.match(loader, /isPublicShareMode\(\) && mint\?\.status === 401/);
  assert.match(loader, /document-access-revoked-guard/);
  assert.match(loader, /reason: 'access-revoked'/);
  assert.match(loader, /realtimeOutbox\.quarantine/);
  assert.match(loader, /window\.location\.reload\(\)/);
  assert.match(loader, /expirePublicShareSession\(\)/);
  assert.match(loader, /window\.setTimeout\(reloadWithoutStaleDocument, 1500\)/);
});


test('thread unread state and per-file notification preferences persist through real service APIs', async t => {
  const h = serviceHarness(t, { records: [{ id: 'root', body: 'Root', author_user_id: 'me' }, { id: 'reply', parent_id: 'root', body: 'Reply', author_user_id: 'me' }, { id: 'unrelated', body: 'Other' }] });
  assert.equal(await h.service.markThreadRead('reply'), true);
  assert.deepEqual(h.records.map(value => value.read_at), ['read-now', 'read-now', undefined]);
  assert.equal(await h.service.markThreadUnread('reply'), true);
  assert.deepEqual(h.records.map(value => value.read_at), [null, null, undefined]);
  assert.equal(await h.service.markAllCommentsRead(), true);
  assert.ok(h.records.every(value => value.read_at === 'read-now'));
  assert.deepEqual(h.requests.map(value => [value.url, value.init.method]), [
    ['/v1/comments/root/read', 'POST'], ['/v1/comments/root/read', 'DELETE'], ['/v1/documents/doc/comments/read', 'POST'],
  ]);
  assert.equal(await h.service.persistNotificationMode('nothing'), true);
  const preference = h.requests.at(-1);
  assert.equal(preference.url, '/v1/me/notification-prefs'); assert.equal(preference.init.method, 'PATCH');
  assert.deepEqual(JSON.parse(preference.init.body), { prefs: { 'email.comments.file.doc.everything': false, 'email.comments.file.doc.mentions': false, 'email.comments.file.doc.nothing': true } });
  assert.equal(h.metadata.notificationMode, 'nothing');
  for (const [role, authored, expected] of [['owner', 0, 'everything'], ['editor', 1, 'mentions'], ['editor', 2, 'everything']]) {
    const defaults = serviceHarness(t, { role, records: Array.from({ length: authored }, (_, index) => ({ id: `authored:${index}`, author_user_id: 'me' })) });
    defaults.service.syncDefaultNotificationMode();
    assert.equal(defaults.metadata.notificationMode, expected);
  }
  h.service.syncDefaultNotificationMode();
  assert.equal(h.metadata.notificationMode, 'nothing', 'An explicit preference survives automatic defaults');
  const ui = uiHarness(t, commentsStore); ui.state().openMenu('settings');
  assert.match(render(CommentsPanel), /data-vc-mark-all-read=""/);
  assert.match(css, /\.viewer-comment-thread\.is-unread \.viewer-comment-unread/);
});

test('native aggregate projection and React cards retain thread menus, deep links and resolution undo', async t => {
  const context = { scopeKey: 'document', pageId: 'page', available: true };
  const records = [{ id: 'thread', body: 'Root', author_user_id: 'me', author_display_name: 'Owner', page_id: 'page', created_at: '2026-01-01T00:00:00Z', read_at: 'read' }, { id: 'reply', parent_id: 'thread', body: 'Reply', author_user_id: 'peer', author_display_name: 'Peer', page_id: 'page', created_at: '2026-01-02T00:00:00Z', attachments: [{ asset_url: '/asset' }] }];
  const projection = api.createCommentsNativePresentation({ getContext: () => context, getRecordsVersion: () => 1, readRecords: () => ({ mode: 'account', panelRecords: records, canvasRecords: [] }), getCurrentUserId: () => 'me', getActiveId: () => 'thread', getPanelOptions: () => ({ visible: true }), getCanvasLayout: () => ({ pins: [], regions: [] }), getCapabilities: () => ({ canResolve: true, canDelete: true }), getPageLabel: () => 'Page', getTimeLabel: () => 'Just now', getCurrentAuthor: () => author, getMentions: () => [], getFrequentEmojis: () => [] });
  const card = projection.panel().threads[0];
  assert.equal(card.replyCount, 1); assert.equal(card.attachmentCount, 1); assert.equal(card.unread, true);
  assert.deepEqual(card.authors.map(value => value.name), ['Owner', 'Peer']);
  const timers = [];
  const h = uiHarness(t, createCommentsStore({ setTimer(callback, delay) { timers.push({ callback, delay }); return timers.length; }, clearTimer() {} }));
  for (const local of [false, true]) {
    const markup = render(CommentsThreadCard, { card, local, menu: 'panel-thread:thread' });
    for (const name of ['id', 'surface', 'reply-count', 'more', 'menu', 'action']) assert.match(markup, new RegExp(`data-vc-thread-${name}=`));
    assert.match(markup, /Copy link/); assert.match(markup, /Delete thread/); assert.match(markup, /1 reply/);
  }
  assert.doesNotMatch(render(CommentsThreadCard, { card: { ...card, canResolve: false }, local: false, menu: '' }), /data-vc-toggle-resolve/);
  assert.match(render(CommentsThreadCard, { card: { ...card, canResolve: false }, local: true, menu: '' }), /data-vc-toggle-resolve="thread"[^>]*disabled=""/);
  const cards = [card, { ...card, id: 'resolved', resolved: true }];
  assert.deepEqual(api.visibleCommentCards(cards, api.initialCommentFilters(), 'page').map(value => value.id), ['thread']);
  assert.equal(api.visibleCommentCards(cards, { ...api.initialCommentFilters(), resolved: true }, 'page').length, 2);
  await h.state().dispatch({ kind: 'resolve', target: thread, resolved: true });
  assert.equal(h.state().toast.message, 'Comment resolved'); assert.equal(timers.at(-1).delay, 5000);
  assert.equal(await h.state().undoResolve(), true);
  assert.deepEqual(h.calls.map(value => [value.command.kind, value.command.resolved]), [['resolve', true], ['resolve', false]]);
  await h.state().dispatch({ kind: 'copy-link', target: thread });
  assert.equal(h.state().toast.message, 'Link to selection copied to clipboard'); assert.equal(timers.at(-1).delay, 3000);
  timers.at(-1).callback(); assert.equal(h.state().toast, null);
  assert.match(loader, /url\.hash = `comment=\$\{encodeURIComponent\(rootId\)\}`/);
  assert.match(loader, /listen\(window, 'hashchange', focusLinkedComment\)/);
  assert.match(loader, /const rootId = rootCommentId\(requestedId\)/);
  assert.match(loader, /markThreadRead\(rootId, operation\)/);
  assert.match(read('src/components/organisms/CommentsPanel.tsx'), /data-vc-resolve-undo=""/);
  assert.match(css, /\.viewer-comment-thread__inner \{[\s\S]*?width: 224px/);
  assert.match(css, /\.viewer-comment-thread:hover \.viewer-comment-thread__inner \{[\s\S]*?background: #383838/);
  assert.match(css, /\.viewer-comment-thread\.is-selected \.viewer-comment-thread__inner/); assert.match(css, /background: #394360/);
  assert.match(css, /\.viewer-comment-card-controls \{[\s\S]*?gap: 8px;[\s\S]*?opacity: 0/);
  assert.match(css, /\.viewer-comment-row-menu \{[\s\S]*?min-width: 113px/);
  assert.match(css, /\.viewer-comment-resolution-toast \{[\s\S]*?height: 40px/);
  assert.match(css, /\.viewer-comment-thread\.is-resolved \{[\s\S]*?opacity: 1/);
});

test('React panel menus preserve focus restoration, disabled-item navigation and filter lifecycle', t => {
  const h = uiHarness(t, commentsStore);
  assert.deepEqual(h.state().filters, { query: '', sort: 'date', resolved: false, mine: false, page: false });
  h.state().openMenu('filter');
  assert.equal(h.state().focus.selector, '[data-comments-menu-key="filter"]');
  assert.match(render(CommentsPanel), /id="viewer-comments-panel"[^>]*tabindex="-1"/);
  const previousDocument = global.document, rows = [];
  global.document = { activeElement: null };
  try {
    for (const disabled of [false, true, false]) rows.push({ disabled, tabIndex: -1, getAttribute: () => null, focus() { global.document.activeElement = this; } });
    const event = key => ({ key, nativeEvent: {}, currentTarget: { querySelectorAll: () => rows }, stopPropagation() { this.stopped = true; }, preventDefault() { this.prevented = true; } });
    for (const [key, index] of [['ArrowDown', 0], ['ArrowDown', 2], ['ArrowDown', 0], ['End', 2], ['Home', 0]]) {
      const value = event(key); api.handleCommentsMenuKeydown(value);
      assert.equal(global.document.activeElement, rows[index]); assert.equal(value.prevented, true); assert.equal(value.stopped, true);
    }
    api.handleCommentsMenuKeydown(event('Escape'));
    assert.equal(h.state().menu, ''); assert.equal(h.state().focus.selector, '[data-comments-menu-trigger="filter"]');
    h.state().openMenu('settings'); api.handleCommentsMenuKeydown(event('Tab')); assert.equal(h.state().menu, '');
  } finally { if (previousDocument === undefined) delete global.document; else global.document = previousDocument; }
  h.state().openMenu('filter'); h.state().setFilter('resolved', true);
  assert.equal(h.state().menu, ''); assert.equal(h.state().filters.resolved, true);
  assert.match(viewer, /window\.FigmaViewerCommentsVisibility = \{/);
  assert.match(viewer, /event\.shiftKey && code === 'KeyC'\) return 'view\.toggle-comments'/);
  assert.match(loader, /figma:comments-visibility-changed/);
  assert.match(css, /\.viewer-comments-search:focus-within/); assert.match(css, /background: #394360/);
  assert.match(css, /grid-template-columns: 16px minmax\(0, 1fr\)/); assert.match(css, /\.viewer-comments-menu__item\[aria-disabled="true"\]/);
});
