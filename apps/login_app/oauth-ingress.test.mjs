import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { memoryStorage } from './test-auth-module.mjs';
const head = readFileSync(new URL('../files_app/index.html', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function ingress({ initial = {}, hash = '#auth=oauth&access_token=fixture-new&expires_in=3600', failKey = '', stripFails = false } = {}) {
  const storage = memoryStorage(initial), persistent = memoryStorage(), dataset = {}, redirects = [];
  let failure = !!failKey;
  const set = storage.setItem;
  storage.setItem = (key, value) => { if (failure && key === failKey) { failure = false; throw new Error('Fixture quota failure'); } set(key, value); };
  const location = { pathname: '/files/', search: '?workspace=allowed', hash, replace: value => redirects.push(value) };
  const window = { location, sessionStorage: storage, localStorage: persistent, history: { replaceState(_state, _title, value) {
    if (stripFails) throw new Error('Fixture history unavailable');
    const url = new URL(value, 'https://app.example.test'); Object.assign(location, { pathname: url.pathname, search: url.search, hash: url.hash });
  } } };
  vm.runInNewContext(head, { window, document: { documentElement: { dataset, style: {} } }, URLSearchParams, Date });
  return { storage, dataset, location, redirects };
}
const before = {
  'figma.auth': JSON.stringify({ access_token: 'fixture-old', expires_at: 9999999999999 }),
  'figma.viewer.auth': JSON.stringify({ access_token: 'fixture-old', expires_at: 9999999999999 }),
  'figma.accounts': JSON.stringify([{ user_id: 'old-user', access_token: 'fixture-old', expires_at: 9999999999999, active: true }]),
};
test('Files OAuth ingress strips credentials and atomically selects the callback account in all tab mirrors', () => {
  const result = ingress({ initial: before });
  assert.equal(result.location.hash, ''); assert.equal(result.location.search, '?workspace=allowed');
  assert.equal(result.dataset.figmigOauthCallback, 'true');
  assert.equal(result.storage.getItem('figma.auth'), result.storage.getItem('figma.viewer.auth'));
  const accounts = JSON.parse(result.storage.getItem('figma.accounts'));
  assert.equal(accounts.length, 2); assert.equal(accounts[0].active, false);
  assert.equal(accounts[1].active, true); assert.equal(accounts[1].access_token, 'fixture-new');
  assert.deepEqual(result.redirects, []);
});
test('each failed OAuth mirror write restores the old account selection and cannot authorize a return', () => {
  for (const failKey of Object.keys(before)) {
    const result = ingress({ initial: before, failKey });
    assert.equal(result.location.hash, ''); assert.equal(result.dataset.figmigOauthCallback, undefined);
    for (const [key, value] of Object.entries(before)) assert.equal(result.storage.getItem(key), value, `${failKey}: ${key}`);
  }
});
test('an anonymous partial OAuth commit leaves no credentials or secret-bearing Login return', () => {
  for (const failKey of Object.keys(before)) {
    const result = ingress({ failKey });
    assert.equal(result.dataset.figmigOauthCallback, undefined);
    for (const key of Object.keys(before)) assert.equal(result.storage.getItem(key), null);
    assert.equal(result.redirects.length, 1);
    assert.doesNotMatch(result.redirects[0], /access_token|fixture-new|auth%3Doauth/);
  }
});
test('ambiguous or malformed callbacks are stripped without replacing the selected identity', () => {
  for (const hash of ['#auth=oauth&auth=oauth&access_token=new', '#auth=oauth&access_token=one&access_token=two', '#auth=oauth&access_token=space%20token', '#auth=oauth&access_token=new&expires_in=Infinity', '#auth=oauth&access_token=new&expires_in=-1']) {
    const result = ingress({ initial: before, hash });
    assert.equal(result.location.hash, ''); assert.equal(result.dataset.figmigOauthCallback, undefined);
    for (const [key, value] of Object.entries(before)) assert.equal(result.storage.getItem(key), value);
  }
});
test('a callback that cannot be stripped never commits or authorizes a return', () => {
  const result = ingress({ initial: before, stripFails: true });
  assert.equal(result.dataset.figmigOauthCallback, undefined);
  for (const [key, value] of Object.entries(before)) assert.equal(result.storage.getItem(key), value);
});
test('anonymous Files gate preserves real route hashes instead of rewriting them as query keys', () => {
  for (const hash of ['#drafts', '#trash/projects', '#project/opaque%3Aid', '#admin/people']) {
    const result = ingress({ hash });
    const destination = new URL(result.redirects[0], 'https://app.example.test').searchParams.get('return');
    assert.equal(destination, `/files/?workspace=allowed${hash}`);
  }
});
test('even an unstrippable anonymous OAuth callback cannot leak its bearer into Login return', () => {
  const result = ingress({ stripFails: true });
  assert.equal(result.dataset.figmigOauthCallback, undefined);
  assert.equal(result.redirects.length, 1);
  assert.doesNotMatch(result.redirects[0], /fixture-new|access_token|auth%3Doauth/);
});
