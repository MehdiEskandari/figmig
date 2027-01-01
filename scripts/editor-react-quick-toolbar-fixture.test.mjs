import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { createSceneHierarchyModel } from '../apps/viewer_app/viewer-app/scene-hierarchy-model.js';
import { compactPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { createVariableResolver, createVariableIdentityMap } from '../apps/viewer_app/data/variable-resolver.js';
import { buildVariableManagerRows } from '../apps/viewer_app/viewer-app/variable-manager-model.js';
import { viewerFunctionSource } from '../apps/viewer_app/viewer-app/viewer-function-test-support.mjs';
import { assertQuickToolbarFixture, createQuickToolbarFixture, createQuickToolbarPixelBuffer,
  installQuickToolbarFixtureServices, materializeQuickToolbarNodes, assertQuickToolbarImportedSiblingRecords, quickToolbarCaptureError, assertQuickToolbarImageEvidence, assertQuickToolbarCropEvidence,
  readQuickToolbarDrawPaintEvidence, assertQuickToolbarDrawPaintOwner, assertQuickToolbarDrawOpacityEvidence, quickToolbarDrawPaintUsesReact, QUICK_TOOLBAR_DRAW_SELECTORS,
  QUICK_TOOLBAR_DRAW_STYLE, QUICK_TOOLBAR_DRAW_COLLECTION, QUICK_TOOLBAR_DRAW_VARIABLE,
  QUICK_TOOLBAR_FIXTURE_NAME as NAME, QUICK_TOOLBAR_FIXTURE_MARKER as MARKER, QUICK_TOOLBAR_FIXTURE_SESSION as SESSION,
  QUICK_TOOLBAR_FIXTURE_DOCUMENT as DOCUMENT, QUICK_TOOLBAR_FIXTURE_WORKSPACE as WORKSPACE, QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT as EDITABLE,
} from './editor-react-quick-toolbar-capture.mjs';
import { applyPolygonSelectionRgba, applyPromptOperationsRgba, parseImageEditPrompt, removeBackgroundRgba } from '../apps/viewer_app/viewer-app/image-toolbar-operations.js';

test('Draw capture defaults to mounted React and permits archived native selectors only by explicit baseline opt-in', () => {
  assert.equal(quickToolbarDrawPaintUsesReact({}), true);
  assert.equal(quickToolbarDrawPaintUsesReact({ FIGMIG_EDITOR_DRAW_PAINT_REACT: '1' }), true);
  assert.equal(quickToolbarDrawPaintUsesReact({ FIGMIG_EDITOR_DRAW_PAINT_LEGACY_BASELINE: '1' }), false);
  assert.throws(() => quickToolbarDrawPaintUsesReact({ FIGMIG_EDITOR_DRAW_PAINT_REACT: '1', FIGMIG_EDITOR_DRAW_PAINT_LEGACY_BASELINE: '1' }), /mutually exclusive/);
});

test('Draw ownership evidence rejects duplicate or missing mounts, legacy fallback and lost captured focus', () => {
  const main = { ready: true, open: true, main: 1, nested: 0, total: 1, legacy: 0, legacyActive: false, triggerFocused: false, stopFocused: false };
  assertQuickToolbarDrawPaintOwner(main);
  assertQuickToolbarDrawPaintOwner({ ...main, nested: 1, total: 2 }, { nested: true });
  assertQuickToolbarDrawPaintOwner({ ...main, stopFocused: true }, { focus: 'stop' });
  const closed = { ...main, open: false, main: 0, total: 0, triggerFocused: true };
  assertQuickToolbarDrawPaintOwner(closed, { open: false, focus: 'trigger' });
  for (const patch of [{ ready: false }, { open: false }, { main: 0 }, { main: 2 }, { nested: 1 }, { total: 2 }, { legacy: 1 }, { legacyActive: true }]) {
    assert.throws(() => assertQuickToolbarDrawPaintOwner({ ...main, ...patch }));
  }
  assert.throws(() => assertQuickToolbarDrawPaintOwner(closed), /lease/);
  assert.throws(() => assertQuickToolbarDrawPaintOwner({ ...closed, triggerFocused: false }, { open: false, focus: 'trigger' }), /focus/);
  assert.throws(() => assertQuickToolbarDrawPaintOwner(main, { focus: 'stop' }), /focus/);
});

test('Draw opacity evidence requires matching field, alpha slider and actual translucent paint carriers', () => {
  const evidence = { opacity: '37', slider: '37', toolbarColor: 'rgba(213, 107, 66, 0.37)', thumbColor: 'rgba(213,107,66,.37)' };
  assertQuickToolbarDrawOpacityEvidence(evidence, 37);
  assertQuickToolbarDrawOpacityEvidence({ opacity: '48', slider: '48', toolbarColor: 'rgba(213, 107, 66, 0.48)', thumbColor: 'rgba(213,107,66,.48)' }, 48);
  for (const patch of [{ opacity: '100' }, { slider: '100' }, { toolbarColor: '#d56b42' }, { toolbarColor: 'rgba(213,107,66,1)' },
    { thumbColor: 'rgb(213,107,66)' }, { thumbColor: 'rgba(213,107,66,.48)' }]) assert.throws(() => assertQuickToolbarDrawOpacityEvidence({ ...evidence, ...patch }, 37));
  for (const percent of [NaN, 0, 100, -1, 101]) assert.throws(() => assertQuickToolbarDrawOpacityEvidence(evidence, percent), /partial alpha/);
});

test('Draw read-only evidence requires exact private manifest/session before touching canonical bridge or DOM', () => {
  const validUrl = 'http://127.0.0.1:8123/design/?manifest=/quick-toolbar-fixture.json&audit=1';
  const collect = ({ url = validUrl, marker = MARKER, nested = false, focused = 'trigger' } = {}) => {
    const calls = [], counts = new Map([[QUICK_TOOLBAR_DRAW_SELECTORS.main, 1], [QUICK_TOOLBAR_DRAW_SELECTORS.nested, nested ? 1 : 0], ['[data-paint-editor-root="true"]', nested ? 2 : 1], [QUICK_TOOLBAR_DRAW_SELECTORS.legacy, 0]]);
    const window = Object.freeze({ FigmigEditorUI: Object.freeze({ isPaintEditorReady: () => { calls.push('ready');return true; }, isPaintEditorOpen: collection => { calls.push(collection);return collection === 'drawColor'; } }),
      FigmaViewerRuntime: Object.freeze({ getStateSnapshot: () => { calls.push('snapshot');return { activeColorEditor: null }; } }) });
    const document = { querySelectorAll: selector => { assert.ok(counts.has(selector), `Unexpected selector ${selector}`);calls.push(selector);return Array(counts.get(selector)); },
      activeElement: { matches: selector => focused === 'trigger' ? selector === '[data-draw-settings-color]' : selector === '[data-paint-editor-stop="0"] .design-color-picker-stop-swatch' } };
    const context = vm.createContext({ URL, location: { href: url }, window, document, sessionStorage: { getItem: key => key === SESSION ? marker : null } });
    return { calls, read: () => vm.runInContext(`(${readQuickToolbarDrawPaintEvidence.toString()})()`, context) };
  };
  const h = collect();assertQuickToolbarDrawPaintOwner(h.read());
  // Bridge reads happen before DOM counts, followed by the native snapshot.
  assert.deepEqual(h.calls.filter(value => ['ready', 'drawColor', 'snapshot'].includes(value)), ['ready', 'drawColor', 'snapshot']);
  const nested = collect({ nested: true, focused: 'stop' });assertQuickToolbarDrawPaintOwner(nested.read(), { nested: true, focus: 'stop' });
  for (const options of [{ marker: null }, { marker: 'different' }, { url: validUrl.replace('http:', 'https:') }, { url: validUrl.replace('127.0.0.1', 'private.example') },
    { url: validUrl.replace('/design/', '/files/') }, { url: validUrl.replace('&audit=1', '') }, { url: validUrl.replace('/quick-toolbar-fixture.json', '/jobs/private/manifest.json') },
    ...['doc', 'branch-id', 'version-id', 'share'].map(key => ({ url: `${validUrl}&${key}=private` }))]) {
    const denied = collect(options);assert.throws(denied.read, /exact private/);assert.deepEqual(denied.calls, []);
  }
});

test('crop evidence verifies applied world ratio/source/center and rejects label-only, moving or malformed changes', () => {
  const original = createQuickToolbarFixture().nodes.find(node => node.id === 'toolbar-image');
  const cropped = transform => ({ ...original, fills: [{ ...original.fills[0], imageScaleMode: 'CROP', transform }] });
  const landscape = cropped({ m00: 1, m01: 0, m02: 0, m10: 0, m11: .75, m12: .125 });
  const portrait = cropped({ m00: .421875, m01: 0, m02: .2890625, m10: 0, m11: 1, m12: 0 });
  const fit = cropped({ m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 });
  assertQuickToolbarCropEvidence(landscape, original, '16:9'); assertQuickToolbarCropEvidence(portrait, original, '9:16'); assertQuickToolbarCropEvidence(fit, original, 'fit');
  assert.throws(() => assertQuickToolbarCropEvidence(fit, original, '16:9'), /selected ratio/);
  assert.throws(() => assertQuickToolbarCropEvidence(landscape, original, 'fit'));
  assert.throws(() => assertQuickToolbarCropEvidence({ ...landscape, width: 999 }, original, '16:9'), /layer width/);
  assert.throws(() => assertQuickToolbarCropEvidence({ ...landscape, fills: [{ ...landscape.fills[0], imageRef: 'replacement' }] }, original, '16:9'), /source/);
  assert.throws(() => assertQuickToolbarCropEvidence(cropped({ ...landscape.fills[0].transform, m12: 0 }), original, '16:9'), /centered/);
  assert.throws(() => assertQuickToolbarCropEvidence(cropped({ ...landscape.fills[0].transform, m00: NaN }), original, '16:9'), /finite/);
});

test('local grayscale/background evidence checks real RGB and feathered alpha, not an encoded-but-unchanged PNG', () => {
  const source = new Uint8ClampedArray(32 * 24 * 4);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) source.set(x < 16 ? [70, 128 + y * 3, 180, 255] : [220, 90, 40 + y * 4, 255], (y * 32 + x) * 4);
  const summary = pixels => {
    const alpha = Array.from(pixels).filter((_, i) => i % 4 === 3), sample = (x, y) => Array.from(pixels.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4));
    return { width: 32, height: 24, transparent: alpha.filter(v => v === 0).length, partial: alpha.filter(v => v > 0 && v < 255).length, opaque: alpha.filter(v => v === 255).length, inside: sample(10, 10), outside: sample(1, 1) };
  };
  const gray = applyPromptOperationsRgba(source, 32, 24, parseImageEditPrompt('Convert to grayscale'));
  const node = { fills: [{ type: 'IMAGE', imageRef: 'generated-private-result', imageUrl: createQuickToolbarFixture().imageMap['toolbar-pixels'], originalImageWidth: 32, originalImageHeight: 24 }] };
  assertQuickToolbarImageEvidence(node, summary(gray), 'grayscale-prompt');
  assertQuickToolbarImageEvidence(node, summary(removeBackgroundRgba(gray, 32, 24)), 'remove-background');
  assert.throws(() => assertQuickToolbarImageEvidence(node, summary(source), 'grayscale-prompt'));
  assert.throws(() => assertQuickToolbarImageEvidence(node, summary(removeBackgroundRgba(source, 32, 24)), 'remove-background'), 'Unchanged source is not removal evidence');
});

test('private pixel evidence rejects metadata-only edits and proves complementary native Erase/Isolate alpha', () => {
  const fixture = createQuickToolbarFixture(), source = new Uint8ClampedArray(32 * 24 * 4);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) source.set(x < 16 ? [70, 128 + y * 3, 180, 255] : [220, 90, 40 + y * 4, 255], (y * 32 + x) * 4);
  const path = [{ x: 25 / 160, y: 28 / 120 }, { x: 85 / 160, y: 28 / 120 }, { x: 85 / 160, y: 85 / 120 }, { x: 25 / 160, y: 85 / 120 }];
  const summary = pixels => {
    const alpha = Array.from(pixels).filter((_, index) => index % 4 === 3), sample = (x, y) => Array.from(pixels.slice((y * 32 + x) * 4, (y * 32 + x) * 4 + 4));
    return { width: 32, height: 24, transparent: alpha.filter(value => value === 0).length, opaque: alpha.filter(value => value === 255).length, partial: alpha.filter(value => value > 0 && value < 255).length, inside: sample(10, 10), outside: sample(1, 1) };
  };
  const node = { fills: [{ type: 'IMAGE', imageRef: 'new-private-result', imageUrl: fixture.imageMap['toolbar-pixels'], originalImageWidth: 32, originalImageHeight: 24 }] };
  const erased = summary(applyPolygonSelectionRgba(source, 32, 24, path, 'erase')), isolated = summary(applyPolygonSelectionRgba(source, 32, 24, path, 'isolate'));
  assertQuickToolbarImageEvidence(node, erased, 'erase'); assertQuickToolbarImageEvidence(node, isolated, 'isolate');
  assert.equal(erased.transparent, isolated.opaque); assert.equal(erased.opaque, isolated.transparent);
  assert.throws(() => assertQuickToolbarImageEvidence(node, summary(source), 'erase'), /removed and retained/);
  assert.throws(() => assertQuickToolbarImageEvidence(node, isolated, 'erase'));
  assert.throws(() => assertQuickToolbarImageEvidence({ fills: [{ ...node.fills[0], imageUrl: 'https://provider.test/private.png' }] }, erased, 'erase'), /private local/);
  assert.throws(() => assertQuickToolbarImageEvidence({ fills: [{ ...node.fills[0], imageRef: 'toolbar-pixels' }] }, erased, 'erase'));
});

test('Boost and Expand evidence requires real encoded dimensions, retained pixels and a complete pixel census', () => {
  const url = createQuickToolbarFixture().imageMap['toolbar-pixels'], node = (width, height) => ({ fills: [{ type: 'IMAGE', imageRef: 'private-result', imageUrl: url, originalImageWidth: width, originalImageHeight: height }] });
  const boost = { width: 64, height: 48, transparent: 0, partial: 0, opaque: 3072 };
  assertQuickToolbarImageEvidence(node(64, 48), boost, 'boost-resolution');
  assert.throws(() => assertQuickToolbarImageEvidence(node(64, 48), { ...boost, width: 32 }, 'boost-resolution'));
  assert.throws(() => assertQuickToolbarImageEvidence(node(64, 48), { ...boost, opaque: 3071 }, 'boost-resolution'));
  const expand = { width: 64, height: 56, transparent: 0, partial: 2816, opaque: 768, originalSample: [70, 158, 180, 255] };
  assertQuickToolbarImageEvidence(node(64, 56), expand, 'expand');
  assert.throws(() => assertQuickToolbarImageEvidence(node(64, 56), { ...expand, originalSample: [0, 0, 0, 0] }, 'expand'), /padded center/);
});

test('private Toolbar fixture enters the real hierarchy with genuine document/local/vector/media owners', () => {
  const fixture = createQuickToolbarFixture(), records = new Map(fixture.nodes.map(node => [node.id, node])), children = new Map();
  for (const node of records.values()) { if (!children.has(node.parentId)) children.set(node.parentId, []); children.get(node.parentId).push(node.id); }
  const tree = createSceneHierarchyModel({ pageId: 'page-1', documentById: records, documentChildrenByParent: children, rootDocumentIds: fixture.pages[0].topLevelIds, localObjects: fixture.figmigEditorState.localObjects });
  assert.equal(tree.entry('local:toolbar-local-pen').parentKey, '');
  assert.ok(tree.childKeys('document:frame-b').includes('document:toolbar-image'));
  assert.equal(fixture.sourceFile, NAME); assert.equal(fixture.meta.migration_fixture, MARKER);
  assert.equal(records.size, fixture.nodes.length); assert.equal(fixture.figmigEditorState.fileName, NAME);
  for (const node of records.values()) {
    if (node.styleType) {
      assert.equal(node.parentId, null);assert.equal(node.pageId, null);assert.equal(node.childCount, 0);continue;
    }
    const parent = records.get(node.parentId); assert.ok(parent || fixture.pages.some(page => page.id === node.parentId));
    assert.equal(node.x, (parent?.x || 0) + node.localTransform.m02); assert.equal(node.y, (parent?.y || 0) + node.localTransform.m12);
    assert.equal(node.childCount, (children.get(node.id) || []).length);
  }
  const vector = records.get('toolbar-vector'); assert.equal(vector.type, 'VECTOR'); assert.equal(vector.vectorPaths.length, 1); assert.equal(vector.strokeWeight, 8);
  const local = fixture.figmigEditorState.localObjects[0]; assert.equal(local.kind, 'pen'); assert.equal(local.strokeWeight, 7);
  assert.ok(local.points.every(point => point.x >= local.x && point.x <= local.x + local.width && point.y >= local.y && point.y <= local.y + local.height));
  assert.equal(records.get('toolbar-video').fills[0].type, 'VIDEO'); assert.equal(records.get('toolbar-video').fills[0].imageRef, 'toolbar-pixels');
  assert.equal(Object.keys(fixture.imageMap).length, 1, 'No invented movie or remote source is claimed');
  assert.ok(Object.values(fixture.imageMap).every(value => value.startsWith('data:image/png;base64,')));
});

test('Draw fixture has genuine non-scene local style and canonical color definitions without adding page geometry', async () => {
  const fixture = createQuickToolbarFixture(), style = fixture.nodes.find(node => node.id === QUICK_TOOLBAR_DRAW_STYLE);
  assert.equal(style.styleType, 'FILL');assert.equal(style.type, 'ROUNDED_RECTANGLE');
  assert.equal(style.parentId, null);assert.equal(style.pageId, null);assert.equal(style.version, 'local:1');
  for (const field of ['x', 'y', 'width', 'height', 'absoluteTransform', 'localTransform']) assert.equal(Object.hasOwn(style, field), false);
  assert.deepEqual(fixture.pages[0].topLevelIds, ['frame-a', 'frame-b']);
  assert.equal(fixture.pages.reduce((sum, page) => sum + page.nodeCount, 0), fixture.nodes.length - 1);
  for (const page of fixture.pages) assert.equal(page.topLevelIds.includes(style.id), false);
  const resolver = createVariableResolver(fixture), definitions = resolver.getAllVariables(), identity = createVariableIdentityMap(definitions);
  assert.equal(identity.get(QUICK_TOOLBAR_DRAW_VARIABLE), definitions[0]);
  assert.equal(resolver.resolveColor(QUICK_TOOLBAR_DRAW_VARIABLE), 'rgba(74, 143, 214, 1)');
  const rows = buildVariableManagerRows(fixture.variableCollections, definitions);
  assert.equal(rows[0].id, QUICK_TOOLBAR_DRAW_COLLECTION);assert.equal(rows[0].variables[0].id, QUICK_TOOLBAR_DRAW_VARIABLE);
  const source = await readFile(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8');
  const env = { styleNodeByRef: new Map([[style.id, style]]), nodes: fixture.nodes };
  for (const name of ['styleRefLookupKey', 'resolveStyleNode', 'localStyleNodes']) env[name] = Function('env', `with(env){return (${viewerFunctionSource(source, name)});}`)(env);
  assert.equal(env.resolveStyleNode({ nodeId: style.id }), style);
  assert.equal(env.resolveStyleNode(style.id), null, 'Native style-ref resolver is not a scalar-ID reader');
  assert.deepEqual(env.localStyleNodes('FILL'), [style]);
});

test('fixture PNG has complete deterministic chunks, valid checksums and exact opaque 32 by 24 pixels', () => {
  const png = createQuickToolbarPixelBuffer(); assert.deepEqual(png, createQuickToolbarPixelBuffer());
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const chunks = [], crc = bytes => { let current = -1; for (const byte of bytes) { current ^= byte; for (let bit = 0; bit < 8; bit++) current = (current >>> 1) ^ (current & 1 ? 0xedb88320 : 0); } return (current ^ -1) >>> 0; };
  let offset = 8; while (offset < png.length) { const length = png.readUInt32BE(offset), type = png.toString('ascii', offset + 4, offset + 8), data = png.subarray(offset + 8, offset + 8 + length); assert.equal(png.readUInt32BE(offset + 8 + length), crc(png.subarray(offset + 4, offset + 8 + length))); chunks.push({ type, data }); offset += 12 + length; }
  assert.equal(offset, png.length); assert.deepEqual(chunks.map(chunk => chunk.type), ['IHDR', 'IDAT', 'IEND']);
  assert.equal(chunks[0].data.readUInt32BE(), 32); assert.equal(chunks[0].data.readUInt32BE(4), 24);
  const pixels = inflateSync(chunks[1].data); assert.equal(pixels.length, 24 * 129);
  for (let y = 0; y < 24; y++) { assert.equal(pixels[y * 129], 0); for (let x = 0; x < 32; x++) assert.equal(pixels[y * 129 + 1 + x * 4 + 3], 255); }
  assert.notDeepEqual([...pixels.subarray(1, 5)], [...pixels.subarray(65, 69)]);
});

test('Toolbar capture rejects remote, real document, branch, version, share and unflagged contexts before requests', async () => {
  const previousCapture = process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE, previousFocus = process.env.FIGMIG_EDITOR_FOCUS_CHECK;
  let requests = 0;
  const page = url => ({ url: () => url, request: { get: async () => { requests++; return { ok: () => true, json: async () => createQuickToolbarFixture() }; } } });
  const url = 'http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1';
  try {
    delete process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE; delete process.env.FIGMIG_EDITOR_FOCUS_CHECK;
    await assert.rejects(assertQuickToolbarFixture(page(url)), /explicitly/); process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE = '1';
    for (const invalid of ['https://example.com/design/?manifest=/fixture.json&audit=1', url.replace('127.0.0.1', '127.0.0.1.evil.test'), url.replace('http:', 'https:'), url.replace('/design/', '/files/'), url.replace('&audit=1', ''), url.replace('/fixture.json', '/jobs/private/manifest.json'), url.replace('/fixture.json', 'https://outside.test/fixture.json'), ...['doc', 'branch-id', 'version-id', 'share'].map(key => `${url}&${key}=real`)]) await assert.rejects(assertQuickToolbarFixture(page(invalid)));
    assert.equal(requests, 0); await assertQuickToolbarFixture(page(url)); assert.equal(requests, 1);
    delete process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE; process.env.FIGMIG_EDITOR_FOCUS_CHECK = 'quick-toolbar'; await assertQuickToolbarFixture(page(url.replace('/fixture.json', '/quick-toolbar-fixture.json')));
    const wrong = page(url); wrong.request.get = async () => ({ ok: () => true, json: async () => ({ ...createQuickToolbarFixture(), meta: { migration_fixture: 'unrelated' } }) }); await assert.rejects(assertQuickToolbarFixture(wrong));
  } finally {
    if (previousCapture === undefined) delete process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE; else process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE = previousCapture;
    if (previousFocus === undefined) delete process.env.FIGMIG_EDITOR_FOCUS_CHECK; else process.env.FIGMIG_EDITOR_FOCUS_CHECK = previousFocus;
  }
});

test('persisted Toolbar evidence expands real compact changes and refuses fabricated update/add owners', () => {
  const fixture = createQuickToolbarFixture(), original = fixture.nodes.find(node => node.id === 'toolbar-image');
  const changed = { ...original, visible: false }; delete changed.fills;
  const result = materializeQuickToolbarNodes(fixture, { documentState: { updatedNodes: [compactPersistedNodeRecord(original, changed)], removedNodeIds: ['toolbar-matching'] } });
  assert.deepEqual(result.get(original.id), changed); assert.equal(result.has('toolbar-matching'), false); assert.ok(original.fills.length);
  assert.throws(() => materializeQuickToolbarNodes(fixture, { documentState: { updatedNodes: [{ id: 'invented' }] } }), /must exist/);
  assert.throws(() => materializeQuickToolbarNodes(fixture, { documentState: { addedNodes: [original] } }), /must be new/);
});

function serviceHarness({ url = `http://127.0.0.1:8123/design/?manifest=/quick-toolbar-fixture.json&audit=1&doc=${DOCUMENT}`, marker = MARKER, documentId = DOCUMENT, workspaceId = WORKSPACE, uploadBytes = [...createQuickToolbarPixelBuffer()], uploadSha = createHash('sha256').update(createQuickToolbarPixelBuffer()).digest('hex') } = {}) {
  let reads = 0, writes = 0; const fetches = [];
  const clipboard = { readText() { reads++; throw Error('OS clipboard read'); }, writeText() { writes++; throw Error('OS clipboard write'); } };
  const navigator = { clipboard }, document = { activeElement: { value: 'Private fallback' }, execCommand() { writes++; throw Error('OS fallback'); } };
  const nativeFetch = (...args) => { fetches.push(args); return Promise.resolve(new Response('private static file')); }, window = { fetch: nativeFetch };
  const context = vm.createContext({ URL, Response, location: { href: url }, window, document, navigator, sessionStorage: { getItem: key => key === SESSION ? marker : null } });
  vm.runInContext(`(${installQuickToolbarFixtureServices.toString()})(${JSON.stringify({ marker: MARKER, sessionKey: SESSION, documentId, workspaceId, fixtureName: NAME, uploadBytes, uploadSha })})`, context);
  return { window, navigator, document, clipboard, nativeFetch, fetches, reads: () => reads, writes: () => writes };
}

test('private Toolbar services require exact opted-in URL, session and fixture IDs without touching other sessions', () => {
  for (const options of [{ marker: null }, { marker: 'wrong' }, { documentId: 'real' }, { workspaceId: 'real' },
    ...['https://example.com/design/?manifest=/quick-toolbar-fixture.json&audit=1', 'http://localhost/design/?manifest=/jobs/private/manifest.json&audit=1', 'http://localhost/design/?manifest=/quick-toolbar-fixture.json', 'http://localhost/files/?manifest=/quick-toolbar-fixture.json&audit=1', ...['doc', 'branch-id', 'version-id', 'share'].map(key => `http://localhost/design/?manifest=/quick-toolbar-fixture.json&audit=1&${key}=real`)].map(url => ({ url }))]) {
    const h = serviceHarness(options); assert.equal(h.navigator.clipboard, h.clipboard); assert.equal(h.window.fetch, h.nativeFetch); assert.equal(h.window.__editorQuickToolbarFixture, undefined); assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
  }
});

test('actual fixture clipboard payloads and legacy fallback remain private without permission or OS effects', async () => {
  const h = serviceHarness(); await h.navigator.clipboard.writeText('#5F80C1'); assert.equal(await h.navigator.clipboard.readText(), '#5F80C1');
  assert.equal(h.document.execCommand('copy'), true); assert.deepEqual([...h.window.__editorQuickToolbarFixture.clipboard], ['#5F80C1']); assert.deepEqual([...h.window.__editorQuickToolbarFixture.fallbackCopies], ['Private fallback']);
  assert.equal(h.reads(), 0); assert.equal(h.writes(), 0);
});

test('readonly fixture transport returns viewer metadata and one pending request while unknown writes fail closed', async () => {
  const h = serviceHarness(), get = (path, init) => h.window.fetch(path, init), base = `/v1/documents/${DOCUMENT}`;
  const doc = await (await get(base)).json(); assert.equal(doc.your_role, 'viewer'); assert.equal(doc.id, DOCUMENT); assert.equal(doc.manifest_url, 'http://127.0.0.1:8123/quick-toolbar-fixture.json');
  assert.equal((await get(`${base}/session`, { method: 'POST' })).status, 503);
  assert.equal((await (await get(`${base}/edit-requests/mine`)).json()).request, null);
  const pending = await (await get(`${base}/edit-requests`, { method: 'POST' })).json(); assert.equal(pending.status, 'pending');
  assert.equal((await get(`${base}/edit-requests`, { method: 'POST' })).status, 409);
  assert.deepEqual((await (await get(`${base}/edit-requests/mine`)).json()).request, pending);
  assert.equal((await get(`${base}/assets`, { method: 'POST' })).status, 501); assert.equal((await get('https://external.test/v1/me')).status, 501); assert.equal((await get('/v1/documents/real', { method: 'PATCH' })).status, 501);
  assert.equal(h.fetches.length, 0, 'No API call reaches any real server'); assert.equal(h.window.__editorQuickToolbarFixture.unexpected.length, 3);
  await get('/viewer.css'); assert.equal(h.fetches.length, 1, 'Only same-origin static assets pass through');
});

test('manifest mode cannot silently authorize even the fake document API without the exact readonly document URL', async () => {
  const h = serviceHarness({ url: 'http://localhost/design/?manifest=/fixture.json&audit=1' });
  assert.equal((await h.window.fetch(`/v1/documents/${DOCUMENT}`)).status, 501); assert.equal(h.fetches.length, 0); assert.equal(h.window.__editorQuickToolbarFixture.unexpected.length, 1);
});

test('editable private upload accepts the exact real File/FormData bytes and canonical resolve body only', async () => {
  const url = `http://127.0.0.1:8123/design/?manifest=/quick-toolbar-fixture.json&audit=1&doc=${EDITABLE}`;
  const h = serviceHarness({ url }), base = `/v1/documents/${EDITABLE}`, pixels = createQuickToolbarPixelBuffer(), sha = createHash('sha256').update(pixels).digest('hex');
  const get = (path, options) => h.window.fetch(path, options), form = (bytes = pixels, name = 'private-toolbar-import.png', type = 'image/png') => { const value = new FormData(); value.append('file', new File([bytes], name, { type })); return value; };
  assert.equal((await (await get(base)).json()).your_role, 'editor');
  const uploaded = await (await get(`${base}/assets`, { method: 'POST', body: form() })).json();
  assert.equal(uploaded.asset_url, `http://127.0.0.1:8123/assets/${EDITABLE}/${sha}.png`); assert.equal(uploaded.download_url, uploaded.asset_url); assert.equal(uploaded.sha256, sha);
  const [actual] = h.window.__editorQuickToolbarFixture.uploads; assert.deepEqual([...actual.bytes], [...pixels]); assert.equal(actual.size, pixels.length); assert.equal(actual.name, 'private-toolbar-import.png');
  const resolved = await (await get(`${base}/assets/resolve`, { method: 'POST', body: JSON.stringify({ asset_urls: [uploaded.asset_url] }) })).json();
  assert.deepEqual(resolved.assets, [{ asset_url: uploaded.asset_url, download_url: uploaded.asset_url }]);
  const damaged = Buffer.from(pixels); damaged[damaged.length - 1] ^= 1;
  for (const body of [form(damaged), form(pixels, 'private-user-image.png'), form(pixels, 'private-toolbar-import.png', 'image/jpeg'), 'not FormData']) assert.equal((await get(`${base}/assets`, { method: 'POST', body })).status, 400);
  const extra = form(); extra.append('other', 'unexpected'); assert.equal((await get(`${base}/assets`, { method: 'POST', body: extra })).status, 400);
  for (const body of [{ asset_urls: ['https://external.test/private.png'] }, { asset_urls: [uploaded.asset_url], extra: true }, { asset_urls: [] }]) assert.equal((await get(`${base}/assets/resolve`, { method: 'POST', body: JSON.stringify(body) })).status, 400);
  assert.equal((await get(`/v1/documents/${DOCUMENT}/assets`, { method: 'POST', body: form() })).status, 501);
  assert.equal(h.window.__editorQuickToolbarFixture.uploads.length, 1); assert.equal(h.fetches.length, 0, 'No private API request goes to a real server');
  const readonly = serviceHarness(); assert.equal((await readonly.window.fetch(`/v1/documents/${DOCUMENT}/assets`, { method: 'POST', body: form() })).status, 501);
});

test('held private upload deliberately ignores abort but has no insertion or document command port', async () => {
  const h = serviceHarness({ url: `http://localhost/design/?manifest=/fixture.json&audit=1&doc=${EDITABLE}` }), service = h.window.__editorQuickToolbarFixture;
  service.holdUpload = true; const form = new FormData(); form.append('file', new File([createQuickToolbarPixelBuffer()], 'private-toolbar-held.png', { type: 'image/png' }));
  const abort = new AbortController(), pending = h.window.fetch(`/v1/documents/${EDITABLE}/assets`, { method: 'POST', body: form, signal: abort.signal });
  for (let step = 0; step < 50 && !service.uploads.length; step++) await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(service.uploads.length, 1); assert.equal(service.completedUploads, 0); abort.abort(); service.releaseUploads();
  assert.equal((await pending).status, 200); assert.equal(service.completedUploads, 1); assert.deepEqual([...service.unexpected], []); assert.equal(h.fetches.length, 0);
});

test('bounded Toolbar diagnostics preserve original and cleanup causes', () => {
  const error = new Error('Original toolbar cause'); error.stack = `Original toolbar cause\n${'frame\n'.repeat(3000)}`;
  const text = quickToolbarCaptureError(error, 'crop gesture'); assert.match(text, /crop gesture/); assert.match(text, /Original toolbar cause/); assert.ok(text.length < 5150);
  assert.match(quickToolbarCaptureError(new Error('restore failed'), 'cleanup'), /cleanup.*restore failed/s);
});

test('Toolbar capture reads only the public production runtime contract, never debug-only node access', async () => {
  const [capture, viewer] = await Promise.all([readFile(new URL('./editor-react-quick-toolbar-capture.mjs', import.meta.url), 'utf8'), readFile(new URL('../apps/viewer_app/viewer-app.js', import.meta.url), 'utf8')]);
  const runtime = viewer.match(/const viewerRuntimeApi = Object\.freeze\(\{([\s\S]*?)\n    \}\);/)?.[1]; assert.ok(runtime, 'Production runtime export owner must remain identifiable');
  const publicMethods = new Set([...runtime.matchAll(/\b(\w+): viewerDebugApi\./g)].map(match => match[1]));
  const used = new Set([...capture.matchAll(/window\.FigmaViewerRuntime\.(\w+)\(/g)].map(match => match[1]));
  assert.ok(used.has('getCollaborationNodeRect')); assert.ok(!capture.includes('__viewerDebug'));
  for (const method of used) assert.ok(publicMethods.has(method), `Toolbar capture requires missing production runtime method ${method}`);
});

test('editable persistence evidence reads real checkpoint/outbox bytes into an isolated Y.Doc without touching the mounted doc', async () => {
  const Y = await import('yjs');
  const source = new Y.Doc(), nodes = source.getMap('nodes'), edits = [];
  nodes.set('toolbar-image', { id: 'toolbar-image', type: 'RECTANGLE', width: 160, name: 'before' });
  const checkpoint = { documentId: EDITABLE, realtimeDocumentRevision: 1, realtimeState: Y.encodeStateAsUpdateV2(source) };
  source.on('updateV2', update => edits.push({ id: String(edits.length), documentId: EDITABLE, pageId: 'page-1', scopeKey: `${EDITABLE}\0page-1`, createdAt: edits.length + 1, update }));
  nodes.set('new-upload', { id: 'new-upload', type: 'RECTANGLE', width: 32, height: 24, fills: [{ type: 'IMAGE', imageUrl: 'private' }] });
  nodes.set('toolbar-image', { id: 'toolbar-image', type: 'RECTANGLE', width: 160, name: 'after' });
  nodes.set('toolbar-matching', null);
  const original = Y.encodeStateAsUpdateV2(source), reads = [], closed = [];
  const databases = ['figma-viewer-offline-documents', 'figma-viewer-realtime'];
  const indexedDB = {
    databases: async () => databases.map(name => ({ name })),
    open(name) {
      const opening = {};
      queueMicrotask(() => { opening.result = {
        objectStoreNames: { contains: store => ['realtime-checkpoints', 'pending-yjs-updates'].includes(store) }, close: () => closed.push(name),
        transaction(store, mode) {
          assert.equal(mode, 'readonly'); reads.push([name, store, mode]);
          const transaction = {};
          const request = result => { const pending = {}; queueMicrotask(() => { pending.result = result; pending.onsuccess(); queueMicrotask(() => transaction.oncomplete()); }); return pending; };
          transaction.objectStore = () => ({ get: key => { assert.equal(key, EDITABLE); return request(checkpoint); }, index: key => { assert.equal(key, 'scopeKey'); return { getAll: key => { assert.equal(key, `${EDITABLE}\0page-1`); return request(edits); } }; } }); return transaction;
        },
      }; opening.onsuccess(); }); return opening;
    },
  };
  const context = { location: { href: `http://127.0.0.1:1234/design/?audit=1&manifest=/fixture.json&doc=${EDITABLE}` }, sessionStorage: { getItem: key => key === SESSION ? MARKER : null }, URL, Uint8Array, indexedDB, window: { Y, FigmaViewerRealtime: { documentId: EDITABLE, offlineChanges: { durable: true }, doc: source } } };
  const { readQuickToolbarDurableRecords, materializeQuickToolbarDurableNodes } = await import('./editor-react-quick-toolbar-capture.mjs');
  const read = vm.runInNewContext(`(${readQuickToolbarDurableRecords.toString()})`, context);
  const evidence = await read(); assert.equal(evidence.updates, 3); assert.equal(evidence.checkpoint, true); assert.equal(reads.length, 2); assert.equal(closed.length, 2);
  const materialized = materializeQuickToolbarDurableNodes(createQuickToolbarFixture(), evidence);
  assert.equal(materialized.get('new-upload').width, 32); assert.equal(materialized.get('toolbar-image').name, 'after'); assert.equal(materialized.has('toolbar-matching'), false);
  assert.deepEqual(Y.encodeStateAsUpdateV2(source), original, 'The live document is never passed to applyUpdate');
  edits[0].documentId = DOCUMENT; await assert.rejects(read(), /escaped its document/);
  context.location.href = `https://private.example/design/?audit=1&manifest=/fixture.json&doc=${EDITABLE}`;
  const previousReads = reads.length; await assert.rejects(read(), /exact private editable fixture/); assert.equal(reads.length, previousReads);
  source.destroy();
});

test('image insertion evidence permits exact native page-root order normalization and rejects any other record change', () => {
  const fixture = createQuickToolbarFixture(), before = new Map(fixture.nodes.map(node => [node.id, node])), roots = fixture.pages[0].topLevelIds;
  const after = new Map([...before].map(([id, node]) => [id, roots.includes(id) ? { ...node, index: roots.indexOf(id) + 1, parentPosition: `idx:${String(roots.indexOf(id) + 1).padStart(8, '0')}` } : structuredClone(node)]));
  const inserted = { id: 'new-image', index: 0, parentPosition: 'idx:00000000' }; after.set(inserted.id, inserted);
  assertQuickToolbarImportedSiblingRecords(before, after, inserted, roots);
  after.set('toolbar-image', { ...after.get('toolbar-image'), width: 999 }); assert.throws(() => assertQuickToolbarImportedSiblingRecords(before, after, inserted, roots));
  after.set('toolbar-image', before.get('toolbar-image')); after.set('frame-a', { ...after.get('frame-a'), index: 99 }); assert.throws(() => assertQuickToolbarImportedSiblingRecords(before, after, inserted, roots));
});

test('background edit-request badge poll is allowed only for the exact editable document GET', async () => {
  const h = serviceHarness({ url: `http://127.0.0.1:8123/design/?manifest=/fixture.json&audit=1&doc=${EDITABLE}` });
  const response = await h.window.fetch(`/v1/documents/${EDITABLE}/edit-requests`); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { requests: [] });
  assert.equal(h.window.__editorQuickToolbarFixture.unexpected.length, 0);
  assert.equal((await h.window.fetch(`/v1/documents/${DOCUMENT}/edit-requests`)).status, 501);
  assert.equal((await h.window.fetch(`/v1/documents/${EDITABLE}/edit-requests`, { method: 'PATCH' })).status, 501);
  const readonly = serviceHarness(); assert.equal((await readonly.window.fetch(`/v1/documents/${DOCUMENT}/edit-requests`)).status, 501);
  assert.equal(h.fetches.length, 0);
});
