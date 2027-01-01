import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createInspectorFrameFixture, inspectorFrameFixtureUrl, assertInspectorFrameFixture, inspectorFramePresentHref, assertInspectorResizeEvidence, inspectorFrameCaptureError, INSPECTOR_FRAME_STABLE_HOSTS } from './editor-react-inspector-frame-capture.mjs';
const href = 'http://127.0.0.1:8123/design/?manifest=/inspector-frame-fixture.json&audit=1&restore-local-scene=0';

test('Inspector fixture is deterministic, self-contained and owns real page/selection/presentable frame hierarchy', () => {
  const fixture = createInspectorFrameFixture(); assert.deepEqual(fixture, createInspectorFrameFixture());
  const ids = new Set(fixture.nodes.map(node => node.id)); assert.equal(ids.size, fixture.nodes.length); assert.equal(fixture.pages.length, 2);
  assert.deepEqual(fixture.imageMap, {}); assert.equal(fixture.fontFaceCss, ''); assert.equal(fixture.nodes.find(node => node.id === 'frame-a').prototypeStartingPoint.name, 'Inspector flow');
  for (const node of fixture.nodes) {
    const parent = fixture.nodes.find(item => item.id === node.parentId), page = fixture.pages.find(item => item.id === node.pageId);
    assert.ok(page); assert.ok(parent || page.id === node.parentId); assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02); assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.childCount, fixture.nodes.filter(child => child.parentId === node.id).length); assert.equal(node.width, node.localWidth); assert.equal(node.height, node.localHeight);
  }
  for (const page of fixture.pages) assert.deepEqual(page.topLevelIds, fixture.nodes.filter(node => node.parentId === page.id).map(node => node.id));
  assert.match(fixture.nodes[0].name, /<safe>.*فارسی/);
});

test('private Inspector URL guard rejects live, unrelated and widened scopes before manifest access', async () => {
  const oldCapture = process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE, oldFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  try {
    delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; delete process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE; let reads = 0;
    const page = value => ({ url: () => value, request: { get: async () => { reads++; return { ok: () => true, json: async () => createInspectorFrameFixture() }; } } });
    await assert.rejects(assertInspectorFrameFixture(page(href)), /explicitly/); assert.equal(reads, 0);
    process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE = '1';
    for (const value of [href.replace('127.0.0.1', 'example.com'), href.replace('http:', 'https:'), href.replace('/design/', '/files/'), href.replace('/inspector-frame-fixture.json', '/jobs/private/manifest.json'), href.replace('&audit=1', ''), ...['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session'].map(key => `${href}&${key}=private`)]) {
      await assert.rejects(assertInspectorFrameFixture(page(value))); assert.equal(reads, 0);
    }
    const result = await assertInspectorFrameFixture(page(href)); assert.equal(result.fixture.meta.migration_fixture, 'editor-inspector-frame-v1'); assert.equal(reads, 1);
    process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'inspector-frame'; delete process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE; await assertInspectorFrameFixture(page(href)); assert.equal(reads, 2);
    await assert.rejects(assertInspectorFrameFixture({ ...page(href), request: { get: async () => ({ ok: () => true, json: async () => ({ sourceFile: 'Real file', meta: {} }) }) } }));
  } finally {
    if (oldCapture === undefined) delete process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE; else process.env.FIGMIG_EDITOR_INSPECTOR_FRAME_CAPTURE = oldCapture;
    if (oldFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = oldFocus;
  }
});

test('player URL uses the native Present builder and cannot widen the private manifest/session target', () => {
  const fixture = createInspectorFrameFixture(), player = inspectorFramePresentHref(href, fixture), url = inspectorFrameFixtureUrl(player, { player: true });
  assert.equal(url.pathname, '/proto/'); assert.equal(url.searchParams.get('manifest'), '/inspector-frame-fixture.json'); assert.equal(url.searchParams.get('prototype-flow-session'), 'frame-a'); assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present');
  const hash = new URLSearchParams(url.hash.slice(1)); assert.equal(hash.get('selection'), 'frame-a'); assert.equal(hash.get('page'), 'page-1');
  assert.throws(() => inspectorFrameFixtureUrl(player)); assert.throws(() => inspectorFrameFixtureUrl(href, { player: true }));
  assert.throws(() => inspectorFrameFixtureUrl(player.replace('prototype-flow-session=frame-a', 'prototype-flow-session=private'), { player: true }));
  assert.throws(() => inspectorFramePresentHref(`${href}&doc=private`, fixture)); assert.throws(() => inspectorFramePresentHref(href, { ...fixture, meta: {} }));
});

const geometry = (width = 280) => ({ width, cssWidth: width, selectedId: 'inspector-rectangle', nodeRect: { x: 72, y: 75, width: 135, height: 90 }, viewport: { scale: 1.2, panX: 30, panY: 40 }, point: { x: 211.4, y: 222.1 } });
test('resize evidence requires real width/CSS agreement, unchanged document and selection, scale and camera compensation', () => {
  const before = geometry(), after = geometry(364); assertInspectorResizeEvidence(before, after, 364);
  for (const value of [ { ...after, width: 363 }, { ...after, cssWidth: 363 }, { ...after, selectedId: 'different' }, { ...after, nodeRect: { ...after.nodeRect, x: 73 } }, { ...after, viewport: { ...after.viewport, scale: 1.21 } }, { ...after, point: { ...after.point, x: 211.6 } }, { ...after, point: { ...after.point, y: NaN } } ]) assert.throws(() => assertInspectorResizeEvidence(before, value, 364));
  assertInspectorResizeEvidence(before, { ...after, point: { x: 211.41, y: 222.11 } }, 364);
  assert.throws(() => assertInspectorResizeEvidence({ ...before, nodeRect: null }, { ...after, nodeRect: null }, 364), /real native/);
});

test('permanent host proof includes native body and existing shared child roots without inventing duplicate owners', () => {
  assert.ok(Object.isFrozen(INSPECTOR_FRAME_STABLE_HOSTS)); assert.equal(new Set(INSPECTOR_FRAME_STABLE_HOSTS).size, INSPECTOR_FRAME_STABLE_HOSTS.length);
  for (const id of ['inspector-body', 'viewer-comments-shell', 'editor-profile-menu-root', 'editor-prototype-launch-root', 'editor-view-options-root', 'editor-version-history-root']) assert.ok(INSPECTOR_FRAME_STABLE_HOSTS.includes(id));
});

test('capture diagnostics preserve both original and cleanup cause in bounded text', () => {
  const error = new Error('resize original'); error.stack = `resize original\n${'frame\n'.repeat(3000)}`;
  const value = inspectorFrameCaptureError(error, 'pointer phase'); assert.match(value, /pointer phase/); assert.match(value, /resize original/); assert.ok(value.length < 5150);
  assert.match(inspectorFrameCaptureError(Error('cleanup failed'), 'cleanup'), /cleanup.*cleanup failed/s);
});

test('Inspector capture depends only on actual public production runtime read methods and UI gestures', async () => {
  const [capture, viewer] = await Promise.all([readFile(new URL('./editor-react-inspector-frame-capture.mjs', import.meta.url), 'utf8'), readFile(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8')]);
  const runtime = viewer.match(/const viewerRuntimeApi = Object\.freeze\(\{([\s\S]*?)\n    \}\);/)?.[1]; assert.ok(runtime);
  const publicMethods = new Set([...runtime.matchAll(/\b(\w+): viewerDebugApi\./g)].map(match => match[1]));
  for (const method of ['getStateSnapshot', 'clientPointFromWorld', 'getCollaborationNodeRect']) assert.ok(publicMethods.has(method), `Missing production runtime read ${method}`);
  assert.doesNotMatch(capture, /__viewerDebug|force:\s*true|dispatchEvent\(|navigator\.clipboard|FigmaViewerApp\.(bootstrapViewer|set)/);
});
