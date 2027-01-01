import assert from 'node:assert/strict';
import test from 'node:test';

import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createEditorSettingsController } from './editor-settings-controller.js';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('../src/features/editor-settings/policy.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm' });
const { nextSettingsTab, readStoredOwnerSession, smsSandboxPreset } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

test('owner session reader accepts active opaque sessions and rejects expired or malformed values', () => {
  const storage = {
    value: JSON.stringify({ access_token: 'owner-session', expires_at: Date.now() + 60_000 }),
    getItem() { return this.value; },
  };
  assert.equal(readStoredOwnerSession(storage).access_token, 'owner-session');
  storage.value = JSON.stringify({ access_token: 'expired', expires_at: Date.now() - 1 });
  assert.equal(readStoredOwnerSession(storage), null);
  storage.value = '{not json';
  assert.equal(readStoredOwnerSession(storage), null);
});

test('SMS.ir sandbox preset matches the provider built-in Verify template', () => {
  assert.deepEqual(smsSandboxPreset(), {
    template_id: '123456',
    code_parameter: 'CODE',
    base_url: 'https://api.sms.ir',
    timeout_ms: '5000',
  });
});

test('settings tab keyboard navigation wraps and supports Home/End', () => {
  assert.equal(nextSettingsTab('general', 'ArrowRight'), 'sms');
  assert.equal(nextSettingsTab('billing', 'ArrowRight'), 'general');
  assert.equal(nextSettingsTab('general', 'ArrowLeft'), 'billing');
  assert.equal(nextSettingsTab('sms', 'Home'), 'general');
  assert.equal(nextSettingsTab('sms', 'End'), 'billing');
});

test('controller remains safe when its modal root is unavailable', () => {
  const controller = createEditorSettingsController({ root: null });
  controller.open();
  assert.equal(controller.isOpen(), false);
});

 test('native settings entry point only connects typed commands and never installs another UI owner', async () => {
  let configuration, isOpen = false; const actions = [], copied = [];
  const root = new Proxy({}, { get() { throw Error('Native adapter must not read or mutate modal DOM.'); } });
  const controller = createEditorSettingsController({ root, apiBase: 'https://fixture.test///', storage: null,
    windowRef: { navigator: { clipboard: { async writeText(value) { copied.push(value); } } } }, fetchFn() {},
    editorUi: { connectEditorSettings(value) { configuration = value; }, openEditorSettings(tab) { actions.push(tab); isOpen = true; }, closeEditorSettings() { isOpen = false; }, isEditorSettingsOpen() { return isOpen; } }
  });
  assert.equal(configuration.apiBase, 'https://fixture.test'); assert.equal(configuration.storage, null);
  controller.open('sms'); assert.equal(controller.isOpen(), true); assert.deepEqual(actions, ['sms']);
  await configuration.copyText('fixture'); assert.deepEqual(copied, ['fixture']); controller.close(); assert.equal(controller.isOpen(), false);
});

test('missing or stale React settings bridge reports a refreshable interface error', () => {
  for (const editorUi of [undefined, {}, {connectEditorSettings(){}}]) assert.throws(() => createEditorSettingsController({root:{}, windowRef:{}, editorUi}), /Refresh the page/);
});
