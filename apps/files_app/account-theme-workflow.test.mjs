import { settingsHarness } from './test-settings-module.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const themeSource = read('./files-theme.js');
const plan = read('./modules/modals/plan.js');
function themeHarness(saved, dark = false, denyStorage = false) {
  const classes = new Set(); const html = { dataset: {}, style: {}, classList: { add: (x) => classes.add(x), remove: (...xs) => xs.forEach((x) => classes.delete(x)) } };
  let changed;
  const media = { matches: dark, addEventListener: (_, fn) => { changed = fn; } };
  const listeners = {};
  const window = { addEventListener: (type, fn) => { listeners[type] = fn; }, document: { documentElement: html }, matchMedia: () => media, localStorage: { getItem: () => { if (denyStorage) throw Error('denied'); return saved; } } };
  vm.runInNewContext(themeSource, { window });
  return { html, classes, apply: window.FigmigFilesTheme.apply, storage: (key, newValue) => listeners.storage({key, newValue}), changeSystem: (dark) => { media.matches = dark; changed(); } };
}
test('saved light and dark palettes apply before bootstrap', () => {
  for (const mode of ['light', 'dark']) { const h = themeHarness(mode, mode === 'light'); assert.equal(h.html.dataset.resolvedTheme, mode); assert.equal(h.html.style.colorScheme, mode); }
});
test('system follows OS changes, explicit choices do not', () => {
  const h = themeHarness('system'); assert.equal(h.html.dataset.resolvedTheme, 'light');
  h.changeSystem(true); assert.equal(h.html.dataset.resolvedTheme, 'dark');
  h.apply('light'); h.changeSystem(true); assert.equal(h.html.dataset.resolvedTheme, 'light');
  h.apply('system'); assert.equal(h.html.dataset.resolvedTheme, 'dark');
  assert.deepEqual([...h.classes], ['theme-system']);
});
test('invalid preferences and blocked storage fall back safely', () => {
  for (const h of [themeHarness('bogus', true), themeHarness(null, true, true)]) { assert.equal(h.html.dataset.resolvedTheme, 'dark'); h.apply('garbage'); assert.equal(h.html.dataset.resolvedTheme, 'dark'); }
});
test('theme changes reach already open editors and clearing restores System', () => {
  const h = themeHarness('dark');
  h.storage('figma.theme', 'light'); assert.equal(h.html.dataset.resolvedTheme, 'light');
  h.storage('another.key', 'dark'); assert.equal(h.html.dataset.resolvedTheme, 'light');
  h.storage('figma.theme', 'invalid'); assert.equal(h.html.dataset.resolvedTheme, 'light');
  h.storage('figma.theme', null); h.changeSystem(true); assert.equal(h.html.dataset.resolvedTheme, 'dark');
  h.storage(null, null); h.changeSystem(false); assert.equal(h.html.dataset.resolvedTheme, 'light');
});
test('one account has no duplicate switcher; multiple accounts retain selection', () => {
  const source = plan.slice(plan.indexOf('function accountSwitcherModel'), plan.indexOf('function renderAccountPopover'));
  let accounts = [{user_id:'1', display_name:'One', email:'one@example.invalid', active:true}];
  const context = vm.createContext({loadAccounts:()=>accounts, activeAccount:()=>accounts[0], accountIdentityKey:(a)=>a.user_id, escapeHtml:(s)=>s, userAvatarModel:()=>({}),checkIcon:()=>''});
  vm.runInContext(source,context); assert.equal(context.accountSwitcherModel().length,1);
  accounts.push({user_id:'2',display_name:'Two',email:'two@example.invalid'});
  const model=context.accountSwitcherModel(); assert.equal(model[1].id,'2'); assert.equal(model[1].active,false); assert.equal(model[0].active,true);
});
test('token request retains chosen scopes and expiry', async () => {
  const h = settingsHarness(async () => Response.json({id: 'test', name: 'Read only', secret: 'one-time', token_prefix: 'prefix', created_at: '2030-01-01T00:00:00.000Z'}));
  h.open('token'); h.edit({tokenName: 'Read only', expiration: '30-days'}); h.store.getState().toggleScope('file_content:read');
  await h.store.getState().submit();
  assert.deepEqual(JSON.parse(h.requests[0].body), {name: 'Read only', scopes: ['file_content:read'], expires_at: '2030-01-31T00:00:00.000Z'});
});
test('Community creation reports server failure and keeps the form open', async () => {
  const h = settingsHarness(async () => Response.json({message: 'Handle taken'}, {status: 409}));
  h.open('community'); h.edit({handle: 'taken'}); await h.store.getState().submit();
  assert.equal(h.dismissals.length, 0); assert.equal(h.commits.length, 0); assert.equal(h.store.getState().error, 'Handle taken'); assert.equal(h.store.getState().busy, false);
});
test('Community creation shows only the profile returned by the server', async () => {
  const profile = {handle: 'my_handle', display_name: 'Name', avatar_url: null};
  const h = settingsHarness(async () => Response.json(profile)); h.open('community'); h.edit({handle: 'My_Handle'}); await h.store.getState().submit();
  assert.deepEqual(h.commits, [{kind: 'community', profile}]); assert.equal(h.dismissals[0].reason, 'saved');
});
test('2FA setup sends the re-entered password and rejects failed reauthentication', async () => {
  const h = settingsHarness(async () => Response.json({message: 'Incorrect password'}, {status: 403}));
  h.open('two-factor'); h.edit({password: 'test-password'}); await h.store.getState().submit();
  assert.equal(h.store.getState().error, 'Incorrect password'); assert.equal(JSON.parse(h.requests[0].body).current_password, 'test-password'); assert.equal(h.commits.length, 0);
});
test('failed 2FA reauthentication leaves the form open and clears the typed password', async () => {
  const h = settingsHarness(async () => { throw Error('Incorrect password'); });
  h.open('two-factor'); h.edit({password: 'test-password'}); await h.store.getState().submit();
  assert.equal(h.dismissals.length, 0); assert.equal(h.store.getState().draft.password, ''); assert.equal(h.store.getState().error, 'Incorrect password'); assert.equal(h.store.getState().busy, false);
});
