import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsModule } from './test-settings-module.mjs';
const { createSettingsPanelStore, isSettingsPreferenceValid } = settingsModule;
const model = (identity = 'one', overrides = {}) => ({ identity, security: { enabled: false, setupSecret: 'setup', confirming: false }, ...overrides });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('settings tab, theme menu and suspension have a single store owner', () => {
  const store = createSettingsPanelStore(); store.getState().show(model(), 'activity', 'invalid');
  assert.equal(store.getState().tab, 'account'); assert.equal(store.getState().variant, 'default');
  assert.equal(store.getState().navigate('security'), true); store.getState().setThemeOpen(true); store.getState().suspend(true);
  assert.equal(store.getState().themeOpen, false); assert.equal(store.getState().navigate('account'), false);
  store.getState().suspend(false); assert.equal(store.getState().navigate('account'), true);
});
test('snapshot refresh keeps the selected tab and unfinished TOTP code', () => {
  const store = createSettingsPanelStore(); store.getState().show(model(), 'security'); store.getState().editCode('۱۲٣۴۵۶');
  store.getState().update(model('one', { account: { name: 'Updated' } }));
  assert.equal(store.getState().tab, 'security'); assert.equal(store.getState().code, '123456');
  store.getState().update(model('one', { security: { enabled: true, setupSecret: '' } })); assert.equal(store.getState().code, '');
});
test('identity replacement closes a panel instead of mixing its snapshots', () => {
  const store = createSettingsPanelStore(); store.getState().show(model(), 'security'); store.getState().editCode('123456');
  store.getState().update(model('two')); assert.equal(store.getState().model, null); assert.equal(store.getState().code, '');
});
test('TOTP submit validates and deduplicates; a rejection keeps the code for correction', async () => {
  const store = createSettingsPanelStore(); store.getState().show(model(), 'security'); let calls = 0;
  const request = deferred(); const command = async code => { calls++; assert.equal(code, '123456'); return request.promise; };
  store.getState().editCode('123'); await store.getState().confirm(command); assert.equal(calls, 0);
  store.getState().editCode('123456'); const pending = store.getState().confirm(command); await store.getState().confirm(command);
  store.getState().editCode('999999'); assert.equal(store.getState().code, '123456'); assert.equal(calls, 1);
  request.resolve(false); await pending; assert.equal(store.getState().confirmBusy, false); assert.equal(store.getState().code, '123456');
});
test('old TOTP completions cannot clear a new dialog draft or unlock its pending operation', async () => {
  const store = createSettingsPanelStore(); store.getState().show(model(), 'security'); store.getState().editCode('123456');
  const old = deferred(); const pending = store.getState().confirm(() => old.promise);
  store.getState().close(); store.getState().show(model(), 'security'); store.getState().editCode('654321');
  const next = deferred(); const current = store.getState().confirm(() => next.promise);
  old.resolve(true); await pending; assert.equal(store.getState().code, '654321'); assert.equal(store.getState().confirmBusy, true);
  next.resolve(true); await current; assert.equal(store.getState().code, ''); assert.equal(store.getState().confirmBusy, false);
});
test('notification choices accept only values offered by their actual group', () => {
  assert.equal(isSettingsPreferenceValid('fileComments', 'mentions'), true);
  assert.equal(isSettingsPreferenceValid('workspace', 'mentions'), false);
  assert.equal(isSettingsPreferenceValid('unknown', 'all'), false);
});
