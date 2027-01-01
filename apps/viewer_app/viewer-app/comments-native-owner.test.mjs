import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createCommentsNativeOwner, createCommentsNativePresentation } from './comments-native-owner.js';

const { outputFiles } = await build({ stdin: { contents: "export {createCommentsStore} from './src/features/comments/store';export {visibleCommentCards} from './src/features/comments/policy';", resolveDir: fileURLToPath(new URL('../', import.meta.url)) }, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createCommentsStore, visibleCommentCards } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const deferred = () => { let resolve; const promise = new Promise(value => resolve = value); return { promise, resolve }; };
function setup(options = {}) {
  const context = { scopeKey: 'actor:document:branch', pageId: 'page', permissionKey: 'owner', available: true, panelVisible: true, player: false, canCompose: true, canAttach: true };
  const state = { revision: 1, mode: 'local', activeId: 'root', reads: 0, layouts: 0, composer: null,
    records: [{ id: 'root', text: 'Root', pageId: 'page', createdAt: 10, updatedAt: 20, authorId: 'me', authorName: 'Me', replies: [{ id: 'reply', text: 'Reply', createdAt: 11, authorId: 'peer', authorName: 'Peer' }] }], canvasRecords: [] };
  const deps = { getContext: () => context, getRecordsVersion: () => state.revision,
    readRecords: () => { state.reads++; return { mode: state.mode, panelRecords: state.records, canvasRecords: state.canvasRecords }; },
    getCurrentUserId: () => 'me', getActiveId: () => state.activeId,
    getPanelOptions: () => ({ visible: true, notification: 'everything', canMarkAllRead: true }),
    getCanvasLayout: () => { state.layouts++; return { pins: [{ id: 'root', label: '1', title: 'Comment 1', active: state.activeId === 'root', placement: { x: 10, y: 20, inverseScale: 2 } }], regions: [], composerPlacement: { x: 1, y: 2 } }; },
    getCapabilities: () => ({ canEdit: true, canDelete: true, canResolve: true, canRead: true, canReply: true, canReact: true }),
    getPageLabel: record => record.pageId || record.page_id || 'Page', getTimeLabel: record => String(record.createdAt || record.created_at || ''),
    getCurrentAuthor: () => ({ name: 'Me', key: 'me', avatarUrl: '' }), getMentions: () => [], getFrequentEmojis: () => ['👍'],
    getComposerDescriptor: () => state.composer, ...options,
  };
  const presentation = createCommentsNativePresentation(deps);
  return { context, state, deps, presentation };
}
function connect(h, commands, uploadAttachment = async () => ({})) {
  const store = createCommentsStore(), ui = {
    connectComments: engine => store.getState().connect(engine),
    publishCommentsPanel: () => store.getState().publishPanel(), publishCommentsCanvas: () => store.getState().publishCanvas(),
    openCommentsComposer: seed => store.getState().openComposer(seed),
    readCommentsComposer: () => store.getState().composer, isCommentsComposing: () => store.getState().isComposing(), closeCommentsMenus: () => store.getState().closeMenus(),
    cancelCommentsComposer: options => store.getState().cancelComposer(options), handleCommentsEscape: () => store.getState().handleEscape(),
  };
  const owner = createCommentsNativeOwner({ ...h.deps, isReady: () => true, hasHost: () => true, commands, uploadAttachment, editorUi: ui });
  const open = (sessionId = 'draft') => {
    const target = { id: sessionId, revision: 'composer:1', kind: 'composer' };
    h.state.composer = { sessionId, target, sourceTarget: owner.target('root') };
    owner.openComposer({ sessionId, target, text: 'Captured text', kind: 'comment', label: 'Comment', pinLabel: '+', targetLabel: '', attachments: [] });
    return target;
  };
  return { store, owner, open };
}

test('local projection preserves embedded plus flat replies, root filters, ordinals and native capabilities', () => {
  const h = setup(); h.state.records.push({ id: 'flat', parentId: 'root', text: 'Flat', createdAt: 12, pageId: 'other', authorId: 'peer' }, { id: 'annotation', kind: 'annotation', text: 'Note', createdAt: 1 });
  const panel = h.presentation.panel(), card = panel.threads[0];
  assert.equal(panel.threads.length, 1); assert.equal(card.replyCount, 2); assert.equal(card.ordinal, 1); assert.equal(card.authors.length, 2);
  assert.equal(card.filterPolicy, 'local'); assert.equal(card.searchEntries[2].fields[0], 'Flat'); assert.equal(card.updatedAt, 20);
  assert.equal(card.canResolve, true); assert.ok(Object.isFrozen(card.searchEntries[2].fields));
  h.state.records[0].text = 'Changed without publication'; assert.equal(card.text, 'Root');
});
test('account projection uses raw resolved/reply records, thread unread state and per-entry combined filters', () => {
  const h = setup(); h.state.mode = 'account'; h.state.records = [
    { id: 'root', body: 'Owner root', page_id: 'other', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-02-01T00:00:00Z', read_at: 'yes', author_user_id: 'owner', author_display_name: 'Owner', author_email: 'owner@example.test', author_avatar_url: '/owner.png' },
    { id: 'reply', parent_id: 'root', body: 'Needle', page_id: 'page', author_user_id: 'me', author_display_name: 'Me', author_email: 'me@example.test', created_at: '2026-01-02T00:00:00Z', attachments: [{ asset_url: '/asset', byte_size: 8 }] },
    { id: 'resolved', body: 'Resolved', resolved_at: 'yes', created_at: '2026-01-03T00:00:00Z' },
  ];
  const panel = h.presentation.panel(), card = panel.threads.find(value => value.id === 'root');
  assert.equal(card.author.name, 'Owner'); assert.equal(card.author.avatarUrl, '/owner.png'); assert.equal(card.searchEntries[1].fields[2], 'me@example.test');
  assert.equal(card.unread, true); assert.equal(card.updatedAt, Date.parse('2026-01-01T00:00:00Z')); assert.equal(card.attachmentCount, 1); assert.equal(card.mine, false);
  assert.equal(visibleCommentCards(panel.threads, { query: 'needle', mine: true, page: true, resolved: false, sort: 'date' }, 'page').length, 1);
  assert.equal(panel.threads.find(value => value.id === 'resolved').resolved, true);
  assert.equal(h.presentation.canvas().pins[0].entries[0].author.name, 'Owner');
});
test('server refresh clones preserve source versions while edits, deletion and reintroduction retire old targets', () => {
  const h = setup(), original = h.presentation.target('root'), reply = h.presentation.target('reply', 'entry');
  h.state.records = structuredClone(h.state.records); h.state.revision++; assert.deepEqual(h.presentation.target('root'), original);
  h.state.records[0].replies[0].text = 'Changed'; h.state.revision++; assert.equal(h.presentation.targetCurrent(original), false); assert.equal(h.presentation.targetCurrent(reply), false);
  const changed = h.presentation.target('root'), saved = structuredClone(h.state.records); h.state.records = []; h.state.revision++; assert.equal(h.presentation.target('root'), null);
  h.state.records = saved; h.state.revision++; assert.notEqual(h.presentation.target('root').revision, changed.revision);
});
test('page/camera publication avoids record rescans; unavailable readiness calls no native readers', () => {
  const h = setup(); h.presentation.panel(); for (let i = 0; i < 20; i++) h.presentation.canvas();
  assert.equal(h.state.reads, 1); assert.equal(h.state.layouts, 20);
  h.context.available = false; h.presentation.panel(); h.presentation.canvas(); assert.equal(h.state.reads, 1); assert.equal(h.state.layouts, 20);
  let engine; createCommentsNativeOwner({ ...h.deps, isReady: () => false, hasHost: () => { throw Error('Host must not read before ready'); }, commands: {}, getContext: () => { throw Error('Late context'); }, editorUi: Object.fromEntries(['connectComments', 'publishCommentsPanel', 'publishCommentsCanvas', 'openCommentsComposer', 'readCommentsComposer', 'isCommentsComposing', 'closeCommentsMenus', 'cancelCommentsComposer', 'handleCommentsEscape'].map(key => [key, value => { if (key === 'connectComments') engine = value; }])) });
  assert.equal(engine.context().available, false); assert.equal(engine.readPanel().threads.length, 0); assert.equal(engine.readCanvas().pins.length, 0);
});
test('canvas projection includes local pending/annotation records and detached canonical attachments/reactions', () => {
  const h = setup({ getCanvasLayout: () => ({ pins: [{ id: 'pending', label: '…', title: 'Me', placement: { x: 4, y: 8, inverseScale: 4 }, active: false }, { id: 'annotation', placement: { x: 9, y: 10 } }], regions: [{ id: 'pending', x: 4, y: 8, width: 20, height: 10 }] }) });
  h.state.mode = 'account'; h.state.canvasRecords = [{ id: 'pending', text: 'Offline', pageId: 'page', serverPending: true, serverComment: true, syncError: true, attachments: [{ asset_url: '/private', download_url: '/download', content_type: 'image/png', byte_size: 42, sha256: 'hash', secret: 'excluded' }], reactions: { '❤️': { count: 2, me_reacted: true }, '👍': { count: 1 } } }, { id: 'annotation', kind: 'annotation', text: 'Note', targetLabel: 'Frame' }];
  const canvas = h.presentation.canvas(), pin = canvas.pins[0]; assert.equal(pin.pending, true); assert.equal(pin.syncError, true); assert.equal(pin.server, true);
  assert.deepEqual(pin.entries[0].reactions.map(value => value.emoji), ['👍', '❤️']); assert.equal(pin.entries[0].reactions[1].mine, true); assert.equal(pin.attachments[0].assetUrl, '/private'); assert.equal('secret' in pin.attachments[0], false);
  assert.equal(canvas.pins[1].server, false); assert.equal(canvas.pins[1].kind, 'annotation'); assert.equal(canvas.regions[0].width, 20);
});
test('held reply checks captured target and permission before final write; page ABA cannot publish into replacement', async () => {
  const h = setup(), held = deferred(); let ticket, writes = 0;
  const c = connect(h, { reply: async (_command, operation) => { ticket = operation; await held.promise; return operation.commit(() => { writes++; }); } });
  const target = c.owner.target('root'); c.store.getState().setReply(target, 'Old reply'); const work = c.store.getState().submitReply();
  h.context.pageId = 'other'; c.owner.publishCanvas(); h.context.pageId = 'page'; c.owner.publishCanvas(); c.store.getState().setReply(c.owner.target('root'), 'New reply');
  held.resolve(); assert.equal(await work, false); assert.equal(ticket.isCurrent(), false); assert.equal(writes, 0); assert.equal(c.store.getState().reply.text, 'New reply');
});
test('successful own mutation acknowledges before synchronous publication and cannot write again', async () => {
  const h = setup(); let ticket;
  const c = connect(h, { submit: (_command, operation) => { ticket = operation; return operation.commit(() => { h.state.records[0].text = 'Saved'; h.state.revision++; h.state.composer = null; }, () => c.owner.publishCanvas()); } });
  c.open(); assert.equal(await c.store.getState().submitComposer(), true); assert.equal(c.store.getState().composer, null); assert.equal(h.state.records[0].text, 'Saved');
  assert.equal(ticket.isCurrent(), false); assert.equal(ticket.commit(() => assert.fail('Second write')), false); assert.deepEqual(c.store.getState().pending, {});
});
test('replacement source or permission rejects pending commit without publishing error into another draft', async () => {
  for (const change of ['source', 'permission']) {
    const h = setup(), held = deferred(); let writes = 0;
    const c = connect(h, { submit: async (_command, ticket) => { await held.promise; return ticket.commit(() => writes++); } });
    c.open('old'); const work = c.store.getState().submitComposer();
    if (change === 'source') { h.state.records[0].text = 'Remote'; h.state.revision++; } else { h.context.permissionKey = 'viewer'; h.context.canCompose = false; }
    c.owner.publishCanvas(); held.resolve(); assert.equal(await work, false); assert.equal(writes, 0); assert.equal(c.store.getState().error, '');
  }
});
test('captured upload descriptor and staged service guard cannot attach old response to newer composer', async () => {
  const h = setup(), held = deferred(); let ticket;
  const c = connect(h, { submit: () => true }, async (_file, operation) => { ticket = operation; await held.promise; return { asset_url: '/asset', download_url: '/download', content_type: 'image/png', byte_size: 7, name: 'old.png' }; });
  c.open('old'); const work = c.store.getState().upload([{ name: 'old.png', type: 'image/png' }]);
  assert.equal(ticket.composer.sessionId, 'old'); c.open('new'); held.resolve(); assert.equal(await work, false); assert.equal(ticket.isCurrent(), false); assert.equal(c.store.getState().composer.sessionId, 'new'); assert.equal(c.store.getState().composer.attachments.length, 0);
});
test('native capability validation is repeated after awaits and captured delete targets never use later selection', async () => {
  let allowed = true; const h = setup({ getCapabilities: () => ({ canDelete: allowed }) }), held = deferred(); let captured, writes = 0;
  const c = connect(h, { delete: async (command, ticket) => { captured = command.target.id; await held.promise; return ticket.commit(() => writes++); } });
  const work = c.store.getState().dispatch({ kind: 'delete', target: c.owner.target('reply', 'entry') });
  h.state.activeId = 'elsewhere'; allowed = false; held.resolve(); assert.equal(await work, false); assert.equal(captured, 'reply'); assert.equal(writes, 0);
});

test('cold restore epoch fences identical records without treating ordinary server clones as replacement', () => {
 let epoch=0;const h=setup({getRecordsEpoch:()=>epoch}),old=h.presentation.target('root');
 h.state.records=structuredClone(h.state.records);h.state.revision++;assert.deepEqual(h.presentation.target('root'),old);
 epoch++;assert.equal(h.presentation.targetCurrent(old),false);
});
test('typing cleanup captures the original realtime context and does not target the replacement page', () => {
 const calls=[],h=setup({typing:(...args)=>calls.push(['typing',...args]),clearTyping:(...args)=>calls.push(['clear',...args])});
 const c=connect(h,{submit:()=>true});c.open();c.store.getState().setComposerText('Writing');
 h.context.pageId='replacement';c.owner.publishCanvas();
 assert.equal(calls[0][3].pageId,'page');assert.equal(calls[1][2].pageId,'page');assert.equal(calls[1][1].id,'draft');
});

test('canvas account replies retain native depth-first order while local canvas uses embedded reply records', () => {
 const h=setup();h.state.mode='account';h.state.records=[{id:'root',body:'Root',created_at:1},{id:'a',parent_id:'root',body:'A',created_at:2},{id:'b',parent_id:'root',body:'B',created_at:3},{id:'nested',parent_id:'a',body:'Nested',created_at:4}];
 assert.deepEqual(h.presentation.canvas().pins[0].entries.map(entry=>entry.id),['root','a','nested','b']);
 assert.deepEqual(h.presentation.panel().threads[0].searchEntries.map(entry=>entry.fields[0]),['Root','A','B','Nested']);
 const local=setup();local.state.records.push({id:'flat',parentId:'root',text:'Flat',createdAt:12});
 assert.equal(local.presentation.panel().threads[0].replyCount,2);
 assert.deepEqual(local.presentation.canvas().pins[0].entries.map(entry=>entry.id),['root','reply']);
});
