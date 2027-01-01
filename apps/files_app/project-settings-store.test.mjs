import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('src/features/projects/project-settings-store.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'esm', target: 'es2022' });
const { createProjectSettingsStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);
const model = { id: 'project', workspaceId: 'workspace', name: 'Design', description: '', canEdit: true, canTrash: true };
const deferred = () => { let resolve, reject; const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; }); return { promise, resolve, reject }; };

test('settings keep the description hint out of drafts, validate names and submit canonical values once', async () => {
  const store = createProjectSettingsStore(); const get = store.getState;
  get().present(model); get().navigate('description'); assert.equal(get().draft, '');
  get().navigate('name'); get().edit('   ');
  const pending = deferred(); let calls = 0;
  const commands = { save: async (scope, change) => { calls++; assert.equal(scope.workspaceId, 'workspace'); assert.deepEqual(change, { name: 'Updated' }); return pending.promise; } };
  assert.equal(await get().submit(commands), null); assert.match(get().error, /empty/); assert.equal(calls, 0);
  get().edit('  Updated  '); const submitted = get().submit(commands);
  assert.equal(await get().submit(commands), null); assert.equal(calls, 1);
  get().navigate('overview'); get().edit('Changed while busy');
  assert.equal(get().page, 'name'); assert.equal(get().draft, '  Updated  ');
  pending.resolve({ ...model, name: 'Server canonical' });
  assert.equal(await submitted, 'saved'); assert.equal(get().model.name, 'Server canonical'); assert.equal(get().page, 'overview');
});

test('failed settings save retains the draft for retry; clearing a description sends null', async () => {
  const store = createProjectSettingsStore(); const get = store.getState;
  get().present({ ...model, description: 'Old description' }); get().navigate('description'); get().edit(' ');
  await get().submit({ save: async () => { throw new Error('Permission changed'); } });
  assert.equal(get().draft, ' '); assert.equal(get().model.description, 'Old description'); assert.equal(get().error, 'Permission changed'); assert.equal(get().busy, false);
  assert.equal(await get().submit({ save: async (_, change) => { assert.deepEqual(change, { description: null }); return model; } }), 'saved');
  assert.equal(get().model.description, ''); assert.equal(get().error, '');
});

test('a late settings result or failure cannot update a closed or reopened dialog', async () => {
  for (const outcome of ['resolve', 'reject']) {
    const store = createProjectSettingsStore(); const get = store.getState; const pending = deferred();
    get().present(model); get().navigate('name'); get().edit('Pending');
    const submitted = get().submit({ save: () => pending.promise });
    get().close(); get().present({ ...model, name: 'Reopened', workspaceId: 'another' }); get().navigate('description'); get().edit('New draft');
    pending[outcome](outcome === 'resolve' ? { ...model, name: 'Old result' } : new Error('Old failure'));
    assert.equal(await submitted, null); assert.equal(get().model.name, 'Reopened'); assert.equal(get().draft, 'New draft'); assert.equal(get().error, ''); assert.equal(get().busy, false);
  }
});

test('viewer mutations and editor trash are blocked; failed trash remains retryable and stale deletion cannot close a new dialog', async () => {
  const store = createProjectSettingsStore(); const get = store.getState;
  get().present({ ...model, canEdit: false, canTrash: false });
  for (const page of ['name', 'description', 'trash']) { get().navigate(page); assert.equal(get().page, 'overview'); }
  get().present({ ...model, canTrash: false }); get().navigate('trash'); assert.equal(get().page, 'overview');
  get().present(model); get().navigate('trash');
  await get().submit({ trash: async () => { throw new Error('Delete failed'); } });
  assert.equal(get().page, 'trash'); assert.equal(get().error, 'Delete failed');
  const pending = deferred(); const submitted = get().submit({ trash: () => pending.promise });
  get().close(); get().present(model); pending.resolve(); assert.equal(await submitted, null); assert.equal(get().model.id, model.id);
});

test('closing or replacing settings aborts the actual pending transport and keeps a new request independent', async () => {
  for (const replace of [false, true]) {
    const store = createProjectSettingsStore(), get = store.getState, old = deferred(), fresh = deferred(); let signal, nextSignal;
    get().present(model); get().navigate('name'); get().edit('Old');
    const first = get().submit({ save: (_, __, current) => { signal = current; return old.promise; } });
    if (!replace) get().close();
    get().present(model); assert.equal(signal.aborted, true);
    get().navigate('description'); get().edit('New');
    const second = get().submit({ save: (_, __, current) => { nextSignal = current; return fresh.promise; } });
    old.resolve({ ...model, name: 'Late' }); await first;
    assert.equal(nextSignal.aborted, false); assert.equal(get().busy, true); assert.equal(get().draft, 'New');
    fresh.resolve({ ...model, description: 'Canonical' }); assert.equal(await second, 'saved'); assert.equal(get().model.description, 'Canonical');
  }
});

test('settings refresh updates canonical metadata without replacing drafts and permission loss aborts pending edits', async () => {
  for (const page of ['name', 'trash']) {
    const store = createProjectSettingsStore(), get = store.getState, pending = deferred(); let signal;
    get().present(model); get().navigate(page); if (page === 'name') get().edit('Unsaved');
    get().sync({ ...model, description: 'Refreshed metadata' });
    assert.equal(get().model.description, 'Refreshed metadata'); assert.equal(get().draft, page === 'name' ? 'Unsaved' : '');
    const submitted = get().submit({ save: (_, __, current) => { signal = current; return pending.promise; }, trash: (_, current) => { signal = current; return pending.promise; } });
    get().sync({ ...model, canEdit: false, canTrash: false });
    assert.equal(signal.aborted, true); assert.equal(get().busy, false); assert.match(get().error, /permissions changed/);
    assert.equal(await get().submit({}), null);
    pending.resolve({ ...model, name: 'Late' }); assert.equal(await submitted, null); assert.equal(get().model.name, 'Design');
    assert.match(get().error, /permissions changed/); assert.equal(get().draft, page === 'name' ? 'Unsaved' : '');
  }
});

test('a replacement project model closes settings and aborts its pending write', async () => {
  const store = createProjectSettingsStore(), get = store.getState, pending = deferred(); let signal;
  get().present(model); get().navigate('trash');
  const submitted = get().submit({ trash: (_, current) => { signal = current; return pending.promise; } });
  get().sync({ ...model, id: 'another-project' }); assert.equal(get().model, null); assert.equal(signal.aborted, true);
  pending.resolve(); assert.equal(await submitted, null);
});
