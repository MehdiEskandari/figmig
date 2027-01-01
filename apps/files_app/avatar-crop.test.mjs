import test from 'node:test';
import assert from 'node:assert/strict';
import { settingsModule } from './test-settings-module.mjs';
const { avatarGeometry, paintAvatar, readAvatarFile, exportAvatar, pickAvatarFile, createAvatarStore, uploadAvatar } = settingsModule;
const deferred = () => { let resolve; let reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; };
const file = new File(['image'], 'avatar.png', { type: 'image/png' });
function browser(t, { width = 800, height = 600, broken = false } = {}) {
  const originals = new Map(['Image', 'document', 'window'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => originals.forEach((descriptor, key) => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]));
  const revoked = [], paints = [];
  t.mock.method(URL, 'createObjectURL', () => 'blob:fixture');
  t.mock.method(URL, 'revokeObjectURL', value => revoked.push(value));
  globalThis.Image = class { naturalWidth = width; naturalHeight = height; set src(_) { queueMicrotask(() => broken ? this.onerror() : this.onload()); } };
  class Element extends EventTarget {
    children = []; files = [];
    append(node) { this.children.push(node); node.parent = this; }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); }
    click() {}
    getContext() { return { drawImage: (...args) => paints.push({ size: this.width, args }) }; }
    toBlob(callback) { callback(new Blob(['PNG'], { type: 'image/png' })); }
  }
  globalThis.window = new EventTarget();
  globalThis.document = { body: new Element(), createElement: () => new Element() };
  return { revoked, paints, Element, image: new Image() };
}
function harness(overrides = {}) {
  let identity = 'first'; let available = true; let releases = 0;
  const commits = [], dismissals = [], errors = [], uploads = [];
  const selected = { image: { naturalWidth: 800, naturalHeight: 600 }, release() { releases++; } };
  const host = { identity: () => identity, available: () => available,
    pick: async () => file, read: async () => selected, export: async () => file,
    upload: async (file, signal) => { uploads.push({ file, signal }); return { id: 'first', name: 'Name', url: '/avatar.png' }; },
    opened() {}, commit: value => commits.push(value), dismissed: reason => dismissals.push(reason), error: message => errors.push(message), ...overrides };
  return { store: createAvatarStore(host), selected, commits, dismissals, errors, uploads,
    identity: value => { identity = value; }, available: value => { available = value; }, releases: () => releases };
}

test('initial avatar preview center-crops landscape and portrait images', () => {
  const landscape = avatarGeometry(800, 600); assert.equal(landscape.height, 200); assert.ok(Math.abs(landscape.x + 100 / 3) < 1e-9);
  const portrait = avatarGeometry(600, 800); assert.equal(portrait.width, 200); assert.equal(portrait.y, landscape.x);
});
test('avatar slider keeps logarithmic absolute scale and clamps its limits', () => {
  assert.equal(avatarGeometry(800, 600, -.5).width, 8); assert.equal(avatarGeometry(800, 600, 0).width, 800);
  assert.ok(Math.abs(avatarGeometry(800, 600, .103).width - 800 * 10 ** .412) < 1e-8);
  assert.equal(avatarGeometry(800, 600, -1).width, 8); assert.equal(avatarGeometry(800, 600, 2).width, 8000000);
});
test('500px avatar export uses the exact preview transform and PNG file contract', async t => {
  const { Element, image, paints } = browser(t); const transform = { zoom: .1, x: 35, y: -20 };
  paintAvatar(new Element(), image, transform); const output = await exportAvatar(image, transform);
  assert.equal(output.type, 'image/png'); assert.equal(output.name, 'avatar.png'); assert.equal(paints[1].size, 500);
  for (let i = 1; i < 5; i++) assert.equal(paints[1].args[i], paints[0].args[i] * 2.5);
});
test('invalid file type/size are rejected before creating a preview URL', async t => {
  browser(t); await assert.rejects(readAvatarFile(new File(['<svg>'], 'a.svg', { type: 'image/svg+xml' })), /PNG/);
  await assert.rejects(readAvatarFile(new File([new Uint8Array(2097153)], 'big.png', { type: 'image/png' })), /2 MB/);
  assert.equal(URL.createObjectURL.mock.callCount(), 0);
});
for (const options of [{ width: 499 }, { height: 499 }, { broken: true }, { width: 10000, height: 10000 }]) {
  test(`invalid decoded avatar releases its URL: ${JSON.stringify(options)}`, async t => {
    const { revoked } = browser(t, options); await assert.rejects(readAvatarFile(file)); assert.deepEqual(revoked, ['blob:fixture']);
  });
}
test('valid avatar URL lives until its owner releases it, at most once', async t => {
  const { revoked } = browser(t); const selected = await readAvatarFile(file); assert.equal(revoked.length, 0);
  selected.release(); selected.release(); assert.deepEqual(revoked, ['blob:fixture']);
});
test('picker cancellation and abort remove their temporary input', async t => {
  browser(t); const controller = new AbortController(); const cancelled = pickAvatarFile(controller.signal);
  document.body.children[0].dispatchEvent(new Event('cancel')); assert.equal(await cancelled, null); assert.equal(document.body.children.length, 0);
  const aborted = pickAvatarFile(controller.signal); controller.abort(); assert.equal(await aborted, null); assert.equal(document.body.children.length, 0);
});
test('closing the crop releases the image and never sends an upload', async () => {
  const h = harness(); await h.store.getState().open(); h.store.getState().zoomTo(.103); h.store.getState().position(20, -10);
  assert.equal(h.store.getState().close(), true); assert.equal(h.uploads.length, 0); assert.equal(h.releases(), 1);
  assert.equal(h.store.getState().selected, null); assert.equal(h.store.getState().zoom, null);
});
test('save snapshots the crop, blocks duplicate submits/edits/cancel, and retires its image', async () => {
  const pending = deferred(); let calls = 0; let transform;
  const h = harness({ export: async (_, crop) => { transform = crop; return file; }, upload: async () => { calls++; return pending.promise; } });
  await h.store.getState().open(); h.store.getState().zoomTo(.103); h.store.getState().position(20, -10);
  const first = h.store.getState().save(); await h.store.getState().save(); await Promise.resolve();
  assert.equal(calls, 1); assert.equal(h.store.getState().close(), false); h.store.getState().position(9, 9);
  assert.deepEqual(transform, { zoom: .103, x: 20, y: -10 }); assert.equal(h.store.getState().x, 20);
  pending.resolve({ id: 'first', name: 'A', url: '/a.png' }); await first;
  assert.equal(h.commits.length, 1); assert.deepEqual(h.dismissals, ['saved']); assert.equal(h.releases(), 1);
});
test('upload failure keeps the exact edited crop and permits retry', async () => {
  let calls = 0; const h = harness({ upload: async () => { if (++calls === 1) throw new Error('Temporary failure'); return { id: 'first', url: '/a.png' }; } });
  await h.store.getState().open(); h.store.getState().position(25, -5); await h.store.getState().save();
  assert.equal(h.store.getState().error, 'Temporary failure'); assert.equal(h.store.getState().x, 25); assert.equal(h.releases(), 0);
  await h.store.getState().save(); assert.equal(calls, 2); assert.equal(h.commits.length, 1);
});
test('identity change during decode releases the late image and cannot open a crop', async () => {
  const pending = deferred(); const h = harness({ read: () => pending.promise }); const opening = h.store.getState().open();
  await Promise.resolve(); h.identity('second'); pending.resolve(h.selected); await opening;
  assert.equal(h.store.getState().phase, 'idle'); assert.equal(h.releases(), 1); assert.deepEqual(h.dismissals, ['identity']);
});
test('leaving the originating settings surface cancels a pending decode without publishing or an identity warning', async () => {
  const pending = deferred(); const h = harness({ read: () => pending.promise }); const opening = h.store.getState().open();
  await Promise.resolve(); h.available(false); pending.resolve(h.selected); await opening;
  assert.equal(h.store.getState().phase, 'idle'); assert.equal(h.releases(), 1); assert.deepEqual(h.dismissals, ['close']); assert.equal(h.errors.length, 0);
});
test('identity change during upload suppresses profile publication', async () => {
  const pending = deferred(); const h = harness({ upload: () => pending.promise }); await h.store.getState().open(); const save = h.store.getState().save();
  await Promise.resolve(); h.identity('second'); pending.resolve({ id: 'first', url: '/a.png' }); await save;
  assert.equal(h.commits.length, 0); assert.equal(h.releases(), 1); assert.deepEqual(h.dismissals, ['identity']);
});
test('a closed/reopened crop cannot be cleared by an old export completion', async () => {
  const pending = deferred(); let exports = 0; const h = harness({ export: () => ++exports === 1 ? pending.promise : Promise.resolve(file) });
  await h.store.getState().open(); const old = h.store.getState().save(); h.store.getState().close(true);
  await h.store.getState().open(); h.store.getState().position(20, 30); pending.resolve(file); await old;
  assert.equal(h.store.getState().phase, 'editing'); assert.equal(h.store.getState().x, 20); assert.equal(h.uploads.length, 0);
});
test('avatar upload uses multipart without overriding the browser boundary and validates its response', async () => {
  const signal = new AbortController().signal;
  const profile = await uploadAvatar(async (url, init) => {
    assert.equal(url, '/v1/me/avatar'); assert.equal(init.method, 'POST'); assert.equal(init.signal, signal); assert.equal(init.headers, undefined);
    assert.equal(init.body.get('file').name, 'avatar.png'); return Response.json({ id: 'first', display_name: 'Name', avatar_url: '/a.png' });
  }, file, signal);
  assert.deepEqual(profile, { id: 'first', name: 'Name', url: '/a.png' });
  await assert.rejects(uploadAvatar(async () => Response.json({}), file, signal), /updated profile/);
  await assert.rejects(uploadAvatar(async () => Response.json({}, { status: 429 }), file, signal), /Too many uploads/);
});
