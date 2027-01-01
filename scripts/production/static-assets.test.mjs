import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { assetRuntimeSource, publishStaticAssets, retainPreviousStaticAssets, rewriteHtmlAssets, rewriteStyleAssets, stagePreviousStaticAssets, validateStaticRelease } from './static-assets.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function fixture(t, { font = 'font one', config = 'window.enabled=true;', previous = null } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'figmig-static-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const inputs = {
    'runtime-config.js': config,
    'design/index.html': '<head><script src="/runtime-config.js"></script><link rel="stylesheet" href="./viewer.css"></head><script src="./viewer-app.js?v=old"></script>',
    'design/viewer-app.js': 'window.loaded=true;',
    'design/viewer.css': '@font-face{font-family:F;src:url("../fonts/one.woff2")}body{font-family:F}',
    'fonts/one.woff2': font,
    'design/offline-service-worker.js': 'self.addEventListener("fetch",()=>{});',
    'design/engine/pkg/figma_viewer_engine_bg.wasm': 'wasm bytes',
    'design/engine/pkg/figma_viewer_engine.js': 'export default function(){}',
    'design/assets/toolbar-draw/brush-presets.js': 'window.brushes=[];',
    'design/assets/toolbar-draw/pencil-presets.js': 'window.pencils=[];',
    'design/vendor/paper-core.min.js': 'window.paper={};',
    'vendor/paperjs-offset/dist/index.umd.js': 'window.offset={};',
    'vendor/opentype.js/dist/opentype.module.js': 'export default {};',
    'proto/index.html': '<head><script src="/runtime-config.js"></script></head>',
    'proto/offline-service-worker.js': 'self.addEventListener("fetch",()=>{});',
    'admin/product-maturity.json': '{"private":"catalog"}',
  };
  for (const [name, content] of Object.entries(inputs)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await fs.writeFile(path.join(root, name), content);
  }
  const release = await publishStaticAssets(root);
  const staged = previous ? await stagePreviousStaticAssets(previous.root) : null;
  try { await retainPreviousStaticAssets(root, release, staged); }
  finally { if (staged) await fs.rm(staged.directory, { recursive: true, force: true }); }
  const inventory = [];
  for (const name of await fs.readdir(root, { recursive: true })) {
    const stat = await fs.stat(path.join(root, name));
    if (stat.isFile()) inventory.push({ path: name, sha256: hash(await fs.readFile(path.join(root, name))) });
  }
  return { root, release, inventory };
}

test('production resources have verified hashes; HTML, CSS and WASM belong to that release', async (t) => {
  const { root, release, inventory } = await fixture(t);
  assert.deepEqual(validateStaticRelease(release, inventory), []);
  const html = await fs.readFile(path.join(root, 'design/index.html'), 'utf8');
  assert.ok(html.includes(release.assets['/runtime-config.js']));
  assert.ok(html.includes(release.assets['/design/viewer-app.js']));
  const css = await fs.readFile(path.join(root, release.assets['/design/viewer.css']), 'utf8');
  assert.ok(css.includes(release.assets['/fonts/one.woff2']));
  const worker = await fs.readFile(path.join(root, 'design/offline-service-worker.js'), 'utf8');
  const embedded = JSON.parse(worker.match(/^const FIGMIG_SHELL_RELEASE=(.*);\n/)[1]);
  assert.equal(embedded.buildId, release.buildId);
  assert.equal(embedded.shellHash, hash(html));
  assert.ok(embedded.core.includes(release.assets['/design/engine/pkg/figma_viewer_engine_bg.wasm']));
  assert.ok(embedded.core.includes(release.assets['/fonts/one.woff2']));
  for (const name of ['/design/assets/toolbar-draw/brush-presets.js', '/design/assets/toolbar-draw/pencil-presets.js',
    '/design/vendor/paper-core.min.js', '/vendor/paperjs-offset/dist/index.umd.js', '/vendor/opentype.js/dist/opentype.module.js']) {
    assert.ok(embedded.core.includes(release.assets[name]), `${name} remains available offline before first tool use`);
    const proto = JSON.parse((await fs.readFile(path.join(root, 'proto/offline-service-worker.js'), 'utf8')).match(/^const FIGMIG_SHELL_RELEASE=(.*);\n/)[1]);
    assert.ok(!proto.core.includes(release.assets[name]), 'prototype does not prefetch editor-only code');
  }
  assert.equal(release.assets['/admin/product-maturity.json'], undefined);
  assert.equal(release.assets['/design/offline-service-worker.js'], undefined);
});

test('unchanged bytes reuse cache keys; a font change invalidates its CSS and release, not unrelated JS', async (t) => {
  const a = await fixture(t);
  const b = await fixture(t);
  const c = await fixture(t, { font: 'font two' });
  assert.equal(a.release.buildId, b.release.buildId);
  assert.deepEqual(a.release.assets, b.release.assets);
  assert.notEqual(a.release.buildId, c.release.buildId);
  assert.notEqual(a.release.assets['/design/viewer.css'], c.release.assets['/design/viewer.css']);
  assert.equal(a.release.assets['/design/viewer-app.js'], c.release.assets['/design/viewer-app.js']);
  const d = await fixture(t, { config: 'window.enabled=false;' });
  assert.notEqual(a.release.buildId, d.release.buildId);
  assert.notEqual(a.release.assets['/runtime-config.js'], d.release.assets['/runtime-config.js']);
});

test('immutable validation fails on stale aliases, modified bytes, and unowned fingerprints', async (t) => {
  const { release, inventory } = await fixture(t);
  const target = release.assets['/design/viewer-app.js'].slice(1);
  const damaged = inventory.map((file) => file.path === target ? { ...file, sha256: '0'.repeat(64) } : file);
  assert.ok(validateStaticRelease(release, damaged).length > 0);
  const stale = inventory.map((file) => file.path === 'design/viewer-app.js' ? { ...file, sha256: '0'.repeat(64) } : file);
  assert.ok(validateStaticRelease(release, stale).length > 0);
  assert.ok(validateStaticRelease(release, [...inventory, { path: `secret.${'1'.repeat(64)}.js`, sha256: '1'.repeat(64) }]).length > 0);
});

test('rewriting preserves navigation, capabilities, external and inline-data URLs', () => {
  const assets = { '/design/app.js': '/design/app.hash.js', '/fonts/f.woff2': '/fonts/f.hash.woff2' };
  const source = '<a href="./app.js">download</a><script src="./app.js?token=secret"></script><script src="https://other.test/design/app.js"></script><script src="./app.js?v=old"></script>';
  assert.equal(rewriteHtmlAssets(source, 'design/index.html', assets), source.replace('./app.js?v=old', '/design/app.hash.js'));
  const css = 'a{src:url("../fonts/f.woff2");mask:url(#mask);background:url(data:image/png,abc)}';
  assert.equal(rewriteStyleAssets(css, 'design/viewer.css', assets), css.replace('../fonts/f.woff2', '/fonts/f.hash.woff2'));
});

test('runtime resolver pins engine JS and WASM without rewriting user assets or signed URLs', () => {
  const assets = { '/design/engine/pkg/engine.wasm': '/design/engine/pkg/engine.hash.wasm' };
  const context = vm.createContext({ URL, window: { location: new URL('https://app.test/design/?doc=a') }, document: { baseURI: 'https://app.test/design/?doc=a' } });
  vm.runInContext(assetRuntimeSource('release', assets), context);
  const api = context.window.FigmigAssets;
  assert.equal(api.resolve('./engine/pkg/engine.wasm?v=2'), 'https://app.test/design/engine/pkg/engine.hash.wasm');
  for (const url of ['https://other.test/design/engine/pkg/engine.wasm', '/design/engine/pkg/engine.wasm?token=private', '/jobs/private/image.png', 'data:application/wasm,abc']) assert.equal(api.resolve(url), url);
  assert.equal(Object.isFrozen(api), true);
  assert.equal(Object.isFrozen(api.urls), true);
});

test('rolling releases keep the previous immutable dependencies, bounded to one distinct generation', async (t) => {
  const a = await fixture(t);
  const b = await fixture(t, { font: 'font two', previous: a });
  assert.equal(b.release.retainedBuildId, a.release.buildId);
  const oldFont = a.release.assets['/fonts/one.woff2'];
  assert.equal(await fs.readFile(path.join(b.root, oldFont), 'utf8'), 'font one');
  assert.deepEqual(validateStaticRelease(b.release, b.inventory), []);
  const rebuildB = await fixture(t, { font: 'font two', previous: b });
  assert.equal(rebuildB.release.buildId, b.release.buildId);
  assert.deepEqual(rebuildB.release.retainedIntegrity, b.release.retainedIntegrity);
  const c = await fixture(t, { font: 'font three', previous: rebuildB });
  assert.equal(c.release.retainedBuildId, b.release.buildId);
  assert.equal(c.release.retainedIntegrity[oldFont], undefined);
  await assert.rejects(fs.stat(path.join(c.root, oldFont)), { code: 'ENOENT' });
  assert.deepEqual(validateStaticRelease(c.release, c.inventory), []);
});

test('previous releases fail closed on corrupt bytes, traversal paths and symlink escapes', async (t) => {
  const a = await fixture(t);
  await fs.writeFile(path.join(a.root, a.release.assets['/fonts/one.woff2']), 'corrupted');
  await assert.rejects(stagePreviousStaticAssets(a.root), /does not match/);
  const b = await fixture(t);
  b.release.integrity[`/../outside.${'e'.repeat(64)}.js`] = 'e'.repeat(64);
  await fs.writeFile(path.join(b.root, 'static-assets.json'), JSON.stringify(b.release));
  await assert.rejects(stagePreviousStaticAssets(b.root), /Invalid previous immutable path/);
  const c = await fixture(t);
  const file = path.join(c.root, c.release.assets['/fonts/one.woff2']);
  await fs.unlink(file);
  await fs.symlink(path.join(a.root, 'runtime-config.js'), file);
  await assert.rejects(stagePreviousStaticAssets(c.root), /escapes its release/);
});
