import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
async function bundle(options) {
  const { outputFiles } = await build({ ...options, bundle: true, write: false, platform: 'node', format: 'esm', banner: { js: `import { createRequire as nodeRequire } from 'node:module'; const require = nodeRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` } });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const { createProfileMenuStore } = await bundle({ entryPoints: [fileURLToPath(new URL('./src/features/profile-menu/store.ts', import.meta.url))] });
function person(userId, options = {}) {
  return { userId, sessionId: `${userId}:first`, name: userId, avatarUrl: '', color: '#123456', role: 'editor', active: true, observed: false, spotlight: false, ...options };
}
function harness() {
  const calls = [], store = createProfileMenuStore();
  let snapshot = { actorKey: 'self:doc1', self: person('self'), peers: [person('ada'), person('grace')], spotlightActive: false, followerCount: 0 };
  const engine = { snapshot: () => snapshot, closeOtherMenus: () => calls.push('close-peers'),
    toggleFollow: id => calls.push(['follow', id]), toggleSpotlight: () => calls.push('spotlight'),
    requestSpotlight: id => calls.push(['ask', id]), viewProfile: id => calls.push(['profile', id]) };
  store.getState().connect(engine);
  return { store, state: () => store.getState(), engine, calls, get: () => snapshot, replace: next => { snapshot = next; } };
}
test('unconnected profile controls cannot issue engine commands', () => {
  const store = createProfileMenuStore(), s = store.getState();
  s.openMenu(); s.toggle(); s.togglePeerMenu('ada'); s.toggleFollow('ada'); s.activateCard(); s.requestSpotlight('ada'); s.viewProfile('ada');
  assert.equal(store.getState().ready, false); assert.equal(store.getState().open, false);
});
test('published presentation is detached and immutable; repeated awareness snapshots do not rerender', () => {
  const h = harness(); let renders = 0; h.store.subscribe(() => renders++);
  const old = h.state().snapshot;
  assert.equal(Object.isFrozen(old), true); assert.equal(Object.isFrozen(old.peers), true); assert.equal(Object.isFrozen(old.peers[0]), true);
  h.get().peers[0].name = 'Ada Lovelace'; assert.equal(old.peers[0].name, 'ada');
  h.state().publish(); assert.equal(h.state().snapshot.peers[0].name, 'Ada Lovelace');
  for (let index = 0; index < 100; index++) h.state().publish();
  assert.equal(renders, 1);
});
test('profile open closes competing menus and selection navigation changes only focus', () => {
  const h = harness(); h.state().openMenu();
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().open, true); assert.equal(h.state().focus.target, 'spotlight');
  h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 'follow:ada');
  h.state().navigate('End'); assert.equal(h.state().focused, 'more:grace');
  h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 'spotlight');
  h.state().navigate('ArrowUp'); assert.equal(h.state().focused, 'more:grace');
  h.state().navigate('Home'); assert.equal(h.state().focused, 'spotlight');
  assert.deepEqual(h.calls, ['close-peers']);
  h.state().close({ focusTrigger: true }); assert.equal(h.state().focus.target, 'trigger'); assert.equal(h.state().open, false);
});
test('overflow menu retargets replacement transport and reordered row by user identity', () => {
  const h = harness(); h.state().openMenu(); h.state().togglePeerMenu('ada');
  assert.deepEqual(h.state().peerMenu, { userId: 'ada', sessionId: 'ada:first', rowIndex: 0 });
  h.replace({ ...h.get(), peers: [person('grace'), person('ada', { sessionId: 'ada:replacement', name: 'Renamed' })] }); h.state().publish();
  assert.deepEqual(h.state().peerMenu, { userId: 'ada', sessionId: 'ada:replacement', rowIndex: 1 }); assert.equal(h.state().open, true);
  h.state().navigate('End'); assert.equal(h.state().focused, 'nested:profile');
  h.state().navigate('ArrowDown'); assert.equal(h.state().focused, 'nested:ask');
  h.state().closePeerMenu({ restoreFocus: true }); assert.equal(h.state().focus.target, 'more:ada');
});
test('departed peers retire nested UI and stale clicks cannot target missing users', () => {
  const h = harness(); h.state().openMenu(); h.state().togglePeerMenu('ada');
  h.replace({ ...h.get(), peers: [person('grace')] });
  h.state().requestSpotlight('ada'); h.state().toggleFollow('ada'); h.state().viewProfile('ada');
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().peerMenu, null); assert.equal(h.state().focus.target, 'spotlight');
  h.state().togglePeerMenu(''); assert.equal(h.state().peerMenu, null);
});
test('identity/document replacement closes prior menus and fences the initiating stale command', () => {
  const h = harness(); h.state().openMenu(); h.state().togglePeerMenu('ada');
  h.replace({ ...h.get(), actorKey: 'replacement:doc2', self: person('replacement') });
  h.state().toggleFollow('ada');
  assert.deepEqual(h.calls, ['close-peers']); assert.equal(h.state().open, false); assert.equal(h.state().peerMenu, null);
  h.state().openMenu(); h.state().activateCard(); assert.equal(h.calls.at(-1), 'spotlight');
});
test('selected peer card retains its current identity and closes when that peer departs', () => {
  const h = harness(); h.state().openMenu({ peerUserId: 'ada' });
  h.replace({ ...h.get(), peers: [person('ada', { name: 'Renamed', observed: true, spotlight: true })] }); h.state().publish();
  assert.equal(h.state().selectedPeerId, 'ada'); assert.equal(h.state().snapshot.peers[0].observed, true);
  h.state().activateCard(); assert.deepEqual(h.calls.at(-1), ['follow', 'ada']);
  h.replace({ ...h.get(), peers: [] }); h.state().activateCard();
  assert.equal(h.state().open, false); assert.equal(h.calls.includes('spotlight'), false);
});
test('follow and spotlight commands do not invent realtime state; profile navigation is synchronous', () => {
  const h = harness(); h.state().toggleFollow('ada');
  assert.deepEqual(h.calls, [['follow', 'ada']]); assert.equal(h.state().snapshot.peers[0].observed, false);
  h.state().openMenu(); h.state().activateCard(); assert.equal(h.state().snapshot.spotlightActive, false);
  h.state().togglePeerMenu('grace'); h.state().viewProfile('grace');
  assert.deepEqual(h.calls.at(-1), ['profile', 'grace']); assert.equal(h.state().open, false); assert.equal(h.state().focus.target, 'trigger');
  h.state().openMenu(); h.state().requestSpotlight('ada'); assert.deepEqual(h.calls.at(-1), ['ask', 'ada']); assert.equal(h.state().open, false);
});
test('reconnecting controller retires open UI and all subsequent commands use new engine', () => {
  const h = harness(), next = harness(); h.state().openMenu(); h.state().togglePeerMenu('ada');
  h.state().connect(next.engine); assert.equal(h.state().open, false); assert.equal(h.state().peerMenu, null);
  h.state().toggleFollow('grace'); assert.deepEqual(next.calls, [['follow', 'grace']]); assert.deepEqual(h.calls, ['close-peers']);
});
test('retired menu callbacks cannot request spotlight or open profiles after reconnect or actor publication', () => {
  const h = harness(), next = harness(); h.state().openMenu();
  const ask = h.state().requestSpotlight, view = h.state().viewProfile;
  h.state().connect(next.engine); ask('ada'); view('ada');
  assert.deepEqual(next.calls, []);
  h.state().openMenu(); next.replace({ ...next.get(), actorKey: 'replacement:doc2' });
  h.state().publish(); ask('ada'); view('ada');
  assert.deepEqual(next.calls, ['close-peers']); assert.equal(h.state().open, false);
  // Also fence an identity change detected only when the action reads its peer.
  h.state().openMenu(); next.replace({ ...next.get(), actorKey: 'replacement:doc3' }); ask('ada'); view('ada');
  assert.deepEqual(next.calls, ['close-peers', 'close-peers']); assert.equal(h.state().open, false);
  h.state().toggleFollow('ada'); assert.deepEqual(next.calls.at(-1), ['follow', 'ada'], 'closed-toolbar follow remains supported');
});
test('avatar media rejects executable and ambiguous URLs while preserving supported uploads', () => {
  const h = harness(); const values = ['javascript:alert(1)', 'data:text/html,hello', 'data:image/svg+xml,<svg/>', '//other.test/a.png', '/bad\\path', '/good.png', 'https://cdn.test/a.png', 'blob:http://127.0.0.1/test', 'data:image/png;base64,AA=='];
  h.replace({ ...h.get(), peers: values.map((avatarUrl, index) => person(String(index), { avatarUrl })) }); h.state().publish();
  assert.deepEqual(h.state().snapshot.peers.map(peer => peer.avatarUrl), ['', '', '', '', '', ...values.slice(5)]);
});
const rendered = await bundle({ stdin: { contents: `import { renderToStaticMarkup } from 'react-dom/server'; import { createElement } from 'react'; import { ProfileMenu } from './src/components/organisms/ProfileMenu'; import { profileMenuStore } from './src/features/profile-menu/store'; export function render(snapshot, peerUserId = '') { const noop = () => {}; profileMenuStore.getState().connect({ snapshot: () => snapshot, closeOtherMenus: noop, toggleFollow: noop, toggleSpotlight: noop, requestSpotlight: noop, viewProfile: noop }); profileMenuStore.getState().openMenu({ peerUserId }); profileMenuStore.getInitialState = profileMenuStore.getState; return renderToStaticMarkup(createElement(ProfileMenu)); }`, resolveDir: fileURLToPath(new URL('.', import.meta.url)), sourcefile: 'profile-render-test.tsx' } });
test('React renders external identities as text and exposes real peer buttons outside aria-hidden carriers', () => {
  const h = harness(); const hostile = '<img src=x onerror=alert(1)> & "Peer"';
  h.replace({ ...h.get(), peers: [person('peer"[]', { name: hostile, role: '<script>role</script>', avatarUrl: 'javascript:alert(1)' })] }); h.state().publish();
  const html = rendered.render(h.state().snapshot);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;Peer&quot;/);
  assert.doesNotMatch(html, /<script>|src="javascript:|<img src="x"/);
  assert.match(html, /data-profile-peer-stack="" style=/); assert.doesNotMatch(html, /data-profile-peer-stack="" aria-hidden/);
  assert.match(html, /role="dialog" aria-label="Multiplayer tools"/);
});
test('toolbar and participant rendering preserve overflow, sorted peers, selected card and status variants', () => {
  const h = harness(); h.replace({ ...h.get(), peers: [person('zed', { active: false }), person('bob'), person('amy'), person('cal', { active: false })], spotlightActive: true, self: person('self', { spotlight: true }), followerCount: 1 }); h.state().publish();
  const html = rendered.render(h.state().snapshot, 'bob');
  assert.match(html, /inspector-profile-user-count[^>]*>1<\/span>/); assert.match(html, /--profile-peer-count:3/);
  assert.ok(html.indexOf('aria-label="Follow amy"') < html.indexOf('aria-label="Follow bob"'));
  assert.ok(html.indexOf('aria-label="Follow bob"') < html.indexOf('aria-label="Follow cal"'));
  assert.doesNotMatch(html, /aria-label="Follow zed"/);
  assert.match(html, /Currently spotlighted, 1 follower/); assert.match(html, /data-profile-card-name="">bob<\/span>/);
  assert.match(html, /4 users found/); assert.match(html, /inspector-profile-avatar-ring/);
});
