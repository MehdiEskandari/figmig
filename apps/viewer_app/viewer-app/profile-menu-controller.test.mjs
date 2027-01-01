import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createObservedFollowUiController, createProfileMenuController } from './profile-menu-controller.js';
import '../presence-roster.js';
const { collapsePresenceSessions } = globalThis.FigmaPresenceRoster;
const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
test('peer overflow menu keeps the measured live Figma anchor and nested paint geometry', () => {
  assert.match(
    viewerCss,
    /\.inspector-profile-peer-menu\s*\{[\s\S]*?top:\s*var\(--profile-peer-menu-top,\s*132px\);[\s\S]*?right:\s*16px;[\s\S]*?width:\s*115px;[\s\S]*?padding:\s*8px 0;[\s\S]*?overflow:\s*auto;/,
  );
  assert.match(
    viewerCss,
    /\.inspector-profile-peer-menu-item\s*\{[\s\S]*?width:\s*calc\(100% - 16px\);[\s\S]*?margin:\s*0 8px;[\s\S]*?padding:\s*4px 8px;/,
  );
  assert.match(
    viewerCss,
    /\.inspector-profile-participant-row\.is-menu-open\s*\.inspector-profile-participant-more\s*\{\s*background:\s*transparent;/,
  );
});

test('observed follow UI restores the user\'s prior minimized state after unfollow', () => {
  let minimized = false;
  let following = false;
  const calls = [];
  const controller = createObservedFollowUiController({
    getUiMinimized: () => minimized,
    setUiMinimized(value) {
      minimized = value;
      calls.push(value);
    },
    isFollowingPeer: () => following,
  });

  assert.deepEqual(controller.sync(), { following: false, restoreMinimized: null });
  following = true;
  assert.deepEqual(controller.sync(), { following: true, restoreMinimized: false });
  assert.equal(minimized, true);
  following = false;
  assert.deepEqual(controller.sync(), { following: false, restoreMinimized: null });
  assert.equal(minimized, false);
  assert.deepEqual(calls, [true, false]);

  minimized = true;
  following = true;
  controller.sync();
  following = false;
  controller.sync();
  assert.equal(minimized, true);
});


function harness({ viewers = [], collapse = true, me = { id: 'self', display_name: 'Me' } } = {}) {
  let engine;
  const calls = [], viewerContext = { me, documentId: 'doc-one' };
  const windowRef = {
    FigmaViewerRealtime: { viewers, colorForUserId: () => '#123456', isSpotlightActive: () => false,
      toggleObservedUser: id => calls.push(['follow', id]), toggleSpotlight: () => calls.push('spotlight'), requestSpotlight: id => calls.push(['ask', id]) },
    ...(collapse ? { FigmaPresenceRoster: { collapsePresenceSessions } } : {}),
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    dispatchEvent: event => calls.push(['event', event.type, event.detail]), open: (...args) => calls.push(['open', ...args]),
  };
  const controller = createProfileMenuController({
    viewerContext, windowRef, spotlightFollowerCount: () => 2,
    closeZoomMenu: options => calls.push(['close-zoom', options]), closePrototypeViewMenu: () => calls.push('close-prototype'),
    renderSpotlightStatusBar: () => calls.push('status'), syncObservedFollowUi: () => calls.push('sync-follow'),
    editorUi: { connectProfileMenu: next => { engine = next; }, publishProfileMenu: () => calls.push('publish'), closeProfileMenu: options => calls.push(['close', options]) },
  });
  return { controller, engine, calls, windowRef, viewerContext };
}
test('profile adapter publishes immutable presentation from all supported roster containers', () => {
  const rows = [{ user_id: 'ada', display_name: 'Ada', role: 'EDITOR', session_id: 'a1' }, { user_id: 'grace', email: 'grace@example.com' }];
  const h = harness({ viewers: rows });
  const first = h.engine.snapshot();
  assert.equal(first.self.userId, 'self'); assert.equal(first.self.name, 'Me'); assert.equal(first.peers[0].role, 'editor');
  assert.equal(first.peers[1].name, 'grace@example.com'); assert.equal(first.followerCount, 2);
  assert.equal(Object.isFrozen(first.peers[0]), true); assert.equal(Object.isFrozen(first.peers), true); assert.equal(Object.isFrozen(first), true);
  rows[0].display_name = 'Ada changed'; assert.equal(first.peers[0].name, 'Ada');
  h.windowRef.FigmaViewerRealtime.viewers = new Map([['a', rows[0]], ['b', rows[1]], ['empty', null]]);
  assert.equal(h.engine.snapshot().peers.length, 2);
  h.windowRef.FigmaViewerRealtime.viewers = { a: rows[0], b: rows[1], empty: null };
  assert.equal(h.engine.snapshot().peers.length, 2);
  h.windowRef.FigmaViewerRealtime.viewers = 'unsupported'; assert.deepEqual(h.engine.snapshot().peers, []);
});
test('realtime roster collapses duplicate self/peer sessions and preserves newest active representative', () => {
  const h = harness({ viewers: [
    { user_id: 'self', session_id: 'self:other-tab' },
    { user_id: 'ada', session_id: 'ada:old', display_name: 'Ada', spotlight: true, observed: true, last_active: 1 },
    { user_id: 'ada', session_id: 'ada:new', display_name: 'Ada', active: true, last_active: 2 },
  ] });
  const snapshot = h.engine.snapshot(); assert.equal(snapshot.peers.length, 1);
  assert.equal(snapshot.peers[0].sessionId, 'ada:new'); assert.equal(snapshot.peers[0].spotlight, true); assert.equal(snapshot.peers[0].observed, true);
  h.windowRef.FigmaViewerRealtime.viewers = [{ user_id: 'ada', session_id: 'ada:replacement' }];
  assert.equal(h.engine.snapshot().peers[0].sessionId, 'ada:replacement');
});
test('standalone roster fallback excludes self and duplicate users without collapsing anonymous guests', () => {
  const h = harness({ collapse: false, viewers: [{ user_id: 'self' }, { user_id: 'ada' }, { user_id: 'ada' }, { name: 'Guest' }, { name: 'Guest' }] });
  assert.equal(h.engine.snapshot().peers.length, 3);
});
test('self profile falls back through email and guest and actor key includes current document identity', () => {
  const h = harness({ me: { id: 'email-only', email: 'email@example.com', avatar_url: '/me.png' } });
  const initial = h.engine.snapshot(); assert.equal(initial.self.name, 'email@example.com'); assert.equal(initial.self.avatarUrl, '/me.png');
  h.viewerContext.documentId = 'doc-two'; assert.notEqual(h.engine.snapshot().actorKey, initial.actorKey);
  h.viewerContext.me = null; assert.equal(h.engine.snapshot().self.name, 'You');
});
test('follow and spotlight dispatch through current realtime owner and status/minimized follow synchronization', () => {
  const h = harness({ viewers: [{ user_id: 'ada' }] });
  h.engine.toggleFollow('ada'); h.engine.toggleSpotlight(); h.engine.requestSpotlight('ada');
  assert.deepEqual(h.calls, [['follow', 'ada'], 'sync-follow', 'spotlight', 'status', ['ask', 'ada']]);
  h.windowRef.FigmaViewerRealtime.observedUserId = 'ada'; h.windowRef.FigmaViewerRealtime.isSpotlightActive = () => true;
  const snapshot = h.engine.snapshot(); assert.equal(snapshot.peers[0].observed, true); assert.equal(snapshot.self.spotlight, true); assert.equal(snapshot.spotlightActive, true);
});
test('profile requests stay in the originating activation and preserve safe structured identity text', () => {
  const name = '<img src=x onerror=alert(1)>', h = harness({ viewers: [{ user_id: 'ada', display_name: name }] });
  h.engine.viewProfile('ada');
  assert.deepEqual(h.calls, [['event', 'figma:view-profile-requested', { userId: 'ada', displayName: name }], ['open', '/files/', '_blank', 'noopener']]);
  h.windowRef.FigmaViewerRealtime.viewers = [];
  h.engine.toggleFollow('ada'); h.engine.requestSpotlight('ada'); h.engine.viewProfile('ada'); assert.equal(h.calls.length, 2);
});
test('controller delegates UI commands without retaining a second open state or HTML renderer', () => {
  const h = harness(); h.engine.closeOtherMenus(); h.controller.renderProfileAvatars(); h.controller.renderProfileMenu(); h.controller.closeProfileMenu({ focusTrigger: true });
  assert.deepEqual(h.calls, [['close-zoom', { restoreInput: true }], 'close-prototype', 'publish', 'publish', 'status', ['close', { focusTrigger: true }]]);
  assert.deepEqual(Object.keys(h.controller).sort(), ['closeProfileMenu', 'renderProfileAvatars', 'renderProfileMenu']);
});
