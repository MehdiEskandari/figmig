import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

async function load(relative) {
  const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL(relative, import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
}
const { createDialogStore } = await load('src/features/dialogs/dialog-store.ts');
const { createToastStore } = await load('src/features/feedback/toast-store.ts');
const confirm = { kind: 'confirm', title: 'Delete', message: 'Delete this?', confirmLabel: 'Delete', cancelLabel: 'Cancel', tone: 'danger', initialFocus: 'cancel' };
const prompt = { kind: 'prompt', title: 'Name', message: '', inputLabel: 'Name', initialValue: 'Draft', confirmLabel: 'Save', cancelLabel: 'Cancel' };

test('confirmation requires explicit submit; dismissal and replacement never authorize an old action', async () => {
  const store = createDialogStore();
  const first = store.getState().show(confirm);
  store.getState().dismiss('alert');
  assert.equal(store.getState().model.kind, 'confirm');
  const second = store.getState().show(prompt);
  assert.equal(await first, false);
  assert.equal(store.getState().model.kind, 'prompt');
  store.getState().dismiss(); assert.equal(await second, null);
  const third = store.getState().show(confirm);
  assert.equal(store.getState().submit(), true); assert.equal(await third, true);
  assert.equal(store.getState().submit(), false); assert.equal(store.getState().model, null);
});

test('prompt validation keeps the draft and pending result; correction clears the error and submits once', async () => {
  const store = createDialogStore(); let settled = false;
  const result = store.getState().show({ ...prompt, validate: value => value.trim() ? '' : 'Name is required' }).then(value => { settled = true; return value; });
  store.getState().setDraft(' '); assert.equal(store.getState().submit(), false);
  await Promise.resolve(); assert.equal(settled, false);
  assert.equal(store.getState().draft, ' '); assert.equal(store.getState().error, 'Name is required');
  store.getState().setDraft('Actual name'); assert.equal(store.getState().error, '');
  assert.equal(store.getState().submit(), true); assert.equal(await result, 'Actual name');
  assert.equal(store.getState().draft, '');
});

test('unexpected validation failures remain visible and independent stores do not share dialog state', async () => {
  const first = createDialogStore(); const second = createDialogStore();
  const result = first.getState().show({ ...prompt, validate() { throw Error('offline'); } });
  assert.equal(first.getState().submit(), false); assert.ok(first.getState().error.includes('validate'));
  assert.equal(second.getState().model, null);
  first.getState().dismiss(); assert.equal(await result, null);
});

function toastHarness() {
  let serial = 0; const pending = new Map();
  const store = createToastStore({ setTimeout: (callback, delay) => { const id = ++serial; pending.set(id, { callback, delay }); return id; }, clearTimeout: id => pending.delete(id) });
  return { store, pending, expire() { const [id, { callback }] = pending.entries().next().value; pending.delete(id); callback(); } };
}
test('a new toast retires the previous timer; sticky progress stays visible until replaced or dismissed', () => {
  const { store, pending, expire } = toastHarness();
  store.getState().show({ message: 'First', durationMs: 10 });
  store.getState().show({ message: 'New', durationMs: 100 });
  assert.equal(pending.size, 1); assert.equal([...pending.values()][0].delay, 100);
  store.getState().show({ message: 'Converting', sticky: true });
  assert.equal(pending.size, 0); assert.equal(store.getState().model.message, 'Converting');
  store.getState().show({ message: 'Done' }); expire(); assert.equal(store.getState().model, null);
  store.getState().show({ message: 'Again' }); store.getState().dismiss(); assert.equal(pending.size, 0);
});
test('cancel consumes the callback before running it, even when invoked twice or replaced from the callback', () => {
  const { store } = toastHarness(); let cancelled = 0;
  store.getState().show({ message: 'Uploading', sticky: true, onCancel() { cancelled++; store.getState().show({ message: 'Cancelled', sticky: true }); } });
  store.getState().cancel(); store.getState().cancel();
  assert.equal(cancelled, 1); assert.equal(store.getState().model.message, 'Cancelled');
  store.getState().dismiss();
});
