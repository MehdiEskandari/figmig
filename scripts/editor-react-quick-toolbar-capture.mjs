import { checkImageDialogControls } from './editor-react-image-dialog-checks.mjs';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { TOOLBAR_GROUP_CONFIG } from '../apps/viewer_app/viewer-app/toolbar-data.js';
import { createDrawPresetsData } from '../apps/viewer_app/viewer-app/draw-presets-data.js';

export const QUICK_TOOLBAR_FIXTURE_NAME = 'Quick Toolbar migration fixture';
export const QUICK_TOOLBAR_FIXTURE_MARKER = 'editor-quick-toolbar-v1';
export const QUICK_TOOLBAR_FIXTURE_SESSION = 'figmig:editor-quick-toolbar-fixture:v1';
export const QUICK_TOOLBAR_FIXTURE_DOCUMENT = '00000000-0000-4000-8000-000000000e61';
export const QUICK_TOOLBAR_FIXTURE_WORKSPACE = '00000000-0000-4000-8000-000000000e62';
export const QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT = '00000000-0000-4000-8000-000000000e63';
export const QUICK_TOOLBAR_DRAW_STYLE = 'toolbar-private-fill-style';
export const QUICK_TOOLBAR_DRAW_COLLECTION = 'toolbar-private-colors';
export const QUICK_TOOLBAR_DRAW_VARIABLE = 'toolbar-private-blue';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];

// Fixed 32 x 24 RGBA PNG. Keep bytes stable across Node/zlib versions because
// private upload fixtures intentionally validate the exact size and SHA-256.
export function createQuickToolbarPixelBuffer() {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAYAAACbU/80AAAA0ElEQVR4nKXDsUYAABgE4HuchoaGhoaGhpyGhoaGnIaGhoaGhoaGhigRERERERER0S8iInqLe5frIe7jA88mTWuhCp5PmtZiFbycNK2lKng1aVrLVfB60rRWquDNpGmtVsHbSdNaq4J3k6a1XgXvJ01rowo+TJrWZhV8nDStrSr4NGla21XwedK0dqrgy6Rp7VbB10nT2quCb5OmtV8F3ydN66AKfkya1mEV/Jw0raMq+DVpWsdV8HvStE6q4M+kaZ1Wwd9J0zqrgn+TpnVR/QeG67oqCL+xWgAAAABJRU5ErkJggg==', 'base64');
}

export function createQuickToolbarFixture() {
  const nodes = [];
  const add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    const node = { id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type,
      visible: true, opacity: 1, x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay), fills: solid('#5F80C1'),
      sort_index: nodes.filter(item => item.parentId === parentId).length, ...extra };
    nodes.push(node); return node;
  };
  add('frame-a', 'page-1', 'Toolbar objects', 'FRAME', 30, 35, 300, 235, { fills: solid('#303745') });
  add('toolbar-rectangle', 'frame-a', 'Rectangle <safe> & فارسی', 'RECTANGLE', 20, 25, 90, 70);
  add('toolbar-matching', 'frame-a', 'Matching rectangle', 'RECTANGLE', 145, 25, 90, 70);
  add('toolbar-vector', 'frame-a', 'Editable curve', 'VECTOR', 20, 130, 240, 65, {
    fills: [], strokes: solid('#E5984B'), strokeWeight: 8, strokeAlign: 'CENTER',
    vectorPaths: [{ svgPath: 'M 5 45 C 65 0 175 0 235 45', windingRule: 'NONZERO' }],
  });
  add('frame-b', 'page-1', 'Media objects', 'FRAME', 390, 35, 260, 385, { fills: solid('#303745') });
  const image = { type: 'IMAGE', imageRef: 'toolbar-pixels', imageWidth: 32, imageHeight: 24, scaleMode: 'FILL', visible: true, opacity: 1 };
  add('toolbar-image', 'frame-b', 'Private image', 'RECTANGLE', 30, 25, 160, 120, { fills: [image] });
  // A VIDEO paint with a real private poster exercises native crop ownership.
  // Playback/import are deliberately not claimed: this fixture has no movie.
  add('toolbar-video', 'frame-b', 'Video poster crop', 'RECTANGLE', 30, 210, 160, 120, {
    fills: [{ ...image, type: 'VIDEO', videoRef: 'toolbar-poster-only-video', duration: 1 }],
  });
  add('toolbar-other-frame', 'toolbar-other-page', 'Other page', 'FRAME', 40, 35, 220, 160);
  // Match createLocalStyleNode's native non-scene record shape. No page,
  // parent, bounds or selection is added; Draw still has a real catalog source.
  nodes.push({ id: QUICK_TOOLBAR_DRAW_STYLE, name: 'Toolbar/Private fill', type: 'ROUNDED_RECTANGLE',
    styleType: 'FILL', key: QUICK_TOOLBAR_DRAW_STYLE, version: 'local:1', parentId: null, pageId: null,
    visible: true, locked: false, opacity: 1, fills: solid('#4A8FD6'), strokes: [], effects: [] });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return { schemaVersion: 1, sourceFile: QUICK_TOOLBAR_FIXTURE_NAME,
    meta: { file_name: QUICK_TOOLBAR_FIXTURE_NAME, migration_fixture: QUICK_TOOLBAR_FIXTURE_MARKER },
    pages: [['page-1', 'Tools'], ['toolbar-other-page', 'Other page']].map(([id, name], sort_index) => ({
      id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
      topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id), bounds: { x: 0, y: 0, w: 760, h: 650 },
    })), nodes, tree: null, imageMap: { 'toolbar-pixels': `data:image/png;base64,${createQuickToolbarPixelBuffer().toString('base64')}` },
    variableCollections: [{ id: QUICK_TOOLBAR_DRAW_COLLECTION, name: 'Toolbar private colors', defaultModeId: 'toolbar-color-default',
      isPublishable: true, modes: [{ id: 'toolbar-color-default', name: 'Default' }] }],
    variables: [{ id: QUICK_TOOLBAR_DRAW_VARIABLE, name: 'Toolbar/Private blue', collectionId: QUICK_TOOLBAR_DRAW_COLLECTION,
      resolvedType: 'COLOR', scopes: ['ALL_SCOPES'], isPublishable: true,
      values: [{ modeId: 'toolbar-color-default', value: { colorValue: { r: 74 / 255, g: 143 / 255, b: 214 / 255, a: 1 } } }] }],
    fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: { version: 4, updatedAt: 1, fileName: QUICK_TOOLBAR_FIXTURE_NAME, comments: [], rulerGuides: [],
      localObjects: [{ id: 'toolbar-local-pen', pageId: 'page-1', kind: 'pen', label: 'Local editable path',
        x: 50, y: 460, width: 230, height: 80, points: [{ x: 50, y: 510 }, { x: 130, y: 460 }, { x: 205, y: 515 }, { x: 280, y: 480 }],
        closed: false, stroke: '#E29C40', strokeWeight: 7, strokes: solid('#E29C40'), fill: 'none', fills: [], visible: true, opacity: 1 }],
      documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [] },
  };
}

export async function assertQuickToolbarFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'quick-toolbar', 'Set FIGMIG_EDITOR_QUICK_TOOLBAR_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=quick-toolbar explicitly');
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:'); assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  const path = url.searchParams.get('manifest'); assert.ok(['/fixture.json', '/quick-toolbar-fixture.json'].includes(path));
  for (const key of ['doc', 'branch-id', 'version-id', 'share']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  const response = await page.request.get(new URL(path, url).href); assert.ok(response.ok());
  const fixture = await response.json(); assert.equal(fixture.sourceFile, QUICK_TOOLBAR_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, QUICK_TOOLBAR_FIXTURE_MARKER);
  return { url, fixture };
}

export const QUICK_TOOLBAR_DRAW_SELECTORS = Object.freeze({
  main: '[data-paint-host-surface="main"] [data-paint-editor-root="true"]',
  nested: '[data-paint-host-surface="stop"] [data-paint-editor-root="true"]',
  hex: '[data-paint-editor-field="hex"]',
  opacity: '[data-paint-editor-field="opacity"]',
  alpha: '[data-paint-editor-control="alpha"]',
  firstStop: '[data-paint-editor-stop="0"] [data-paint-editor-gradient-field="color"]',
  legacy: '[data-color-picker-popover="drawColor-0"]',
});

export function quickToolbarDrawPaintUsesReact(env = process.env) {
  const react = env.FIGMIG_EDITOR_DRAW_PAINT_LEGACY_BASELINE !== '1';
  assert.ok(react || env.FIGMIG_EDITOR_DRAW_PAINT_REACT !== '1', 'Draw React and archived legacy baseline modes are mutually exclusive');
  return react;
}

// Public, read-only bridge/DOM evidence; never reaches a native command, store
// mutation, synthetic event or debug-only source record. Keep the private guard
// here too so this browser-evaluated reader cannot inspect a user's document.
export function readQuickToolbarDrawPaintEvidence() {
  const url = new URL(location.href);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== '/design/' || url.searchParams.get('audit') !== '1'
    || !['/fixture.json', '/quick-toolbar-fixture.json'].includes(url.searchParams.get('manifest'))
    || ['doc', 'branch-id', 'version-id', 'share'].some(key => url.searchParams.has(key))
    || sessionStorage.getItem('figmig:editor-quick-toolbar-fixture:v1') !== 'editor-quick-toolbar-v1') throw Error('Draw evidence requires its exact private Toolbar fixture');
  const count = selector => document.querySelectorAll(selector).length;
  return {
    ready: window.FigmigEditorUI?.isPaintEditorReady?.() === true,
    open: window.FigmigEditorUI?.isPaintEditorOpen?.('drawColor') === true,
    main: count('[data-paint-host-surface="main"] [data-paint-editor-root="true"]'),
    nested: count('[data-paint-host-surface="stop"] [data-paint-editor-root="true"]'),
    total: count('[data-paint-editor-root="true"]'),
    legacy: count('[data-color-picker-popover="drawColor-0"]'),
    legacyActive: window.FigmaViewerRuntime.getStateSnapshot().activeColorEditor?.collection === 'drawColor',
    triggerFocused: document.activeElement?.matches('[data-draw-settings-color]') === true,
    stopFocused: document.activeElement?.matches('[data-paint-editor-stop="0"] .design-color-picker-stop-swatch') === true,
  };
}

export function assertQuickToolbarDrawPaintOwner(evidence, { open = true, nested = false, focus } = {}) {
  assert.equal(evidence.ready, true, 'Mounted Draw paint bridge must be ready');
  assert.equal(evidence.open, open, 'Canonical Draw lease matches the mounted surface');
  assert.equal(evidence.main, open ? 1 : 0, 'Exactly one main React picker owns Draw');
  assert.equal(evidence.nested, open && nested ? 1 : 0, 'Nested stop has one explicit React owner');
  assert.equal(evidence.total, open ? nested ? 2 : 1 : 0, 'No second or unrelated picker owner');
  assert.equal(evidence.legacy, 0, 'Retired native Draw picker markup stays absent');
  assert.equal(evidence.legacyActive, false, 'Retired native Draw picker state stays inactive');
  if (focus === 'trigger') assert.equal(evidence.triggerFocused, true, 'Close/Escape returns focus to the captured Draw color trigger');
  if (focus === 'stop') assert.equal(evidence.stopFocused, true, 'Nested Escape returns focus to its captured stop swatch');
}

export function assertQuickToolbarDrawOpacityEvidence(evidence, percent) {
  assert.ok(Number.isFinite(percent) && percent > 0 && percent < 100, 'The opacity probe must exercise partial alpha');
  assert.equal(evidence.opacity, String(percent), 'Draw opacity field retains the accepted native value');
  assert.equal(evidence.slider, String(percent), 'Draw alpha slider reflects the accepted native opacity');
  for (const key of ['toolbarColor', 'thumbColor']) {
    const match = String(evidence[key] || '').trim().match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/);
    assert.ok(match, `${key} must paint actual partial alpha, not an opaque color with only a changed label`);
    assert.equal(Number(match[1]), percent / 100, `${key} preserves the accepted alpha`);
  }
}

export function materializeQuickToolbarNodes(fixture, scene) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const record of scene?.documentState?.updatedNodes || []) { assert.ok(nodes.has(record.id), 'Updated node must exist in the fixture'); nodes.set(record.id, expandPersistedNodeRecord(record, nodes.get(record.id))); }
  for (const record of scene?.documentState?.addedNodes || []) { assert.ok(!nodes.has(record.id), 'Added node must be new'); nodes.set(record.id, structuredClone(record)); }
  for (const id of scene?.documentState?.removedNodeIds || []) nodes.delete(id);
  return nodes;
}

// Reads the real editable fixture's durable owner. A doc-backed viewer stores
// Yjs updates in IndexedDB rather than duplicating them in local-scene JSON.
// Apply only those stored bytes to a detached Y.Doc; never the live editor doc.
export async function readQuickToolbarDurableRecords() {
  const url = new URL(location.href), documentId = '00000000-0000-4000-8000-000000000e63';
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/design/'
    || url.searchParams.get('doc') !== documentId || url.searchParams.get('audit') !== '1'
    || !['/fixture.json', '/quick-toolbar-fixture.json'].includes(url.searchParams.get('manifest'))
    || ['branch-id', 'version-id', 'share'].some(key => url.searchParams.has(key))
    || sessionStorage.getItem('figmig:editor-quick-toolbar-fixture:v1') !== 'editor-quick-toolbar-v1') throw Error('Durable Toolbar reader requires its exact private editable fixture');
  const realtime = window.FigmaViewerRealtime;
  if (realtime?.documentId !== documentId || realtime?.offlineChanges?.durable !== true || !window.Y?.Doc || !window.Y?.applyUpdateV2) throw Error('Private editable fixture has no durable Yjs owner');
  const names = new Set((await indexedDB.databases()).map(item => item.name));
  const read = async (name, store, request) => {
    if (!names.has(name)) return null;
    const database = await new Promise((resolve, reject) => { const opening = indexedDB.open(name); opening.onsuccess = () => resolve(opening.result); opening.onerror = () => reject(opening.error); });
    try {
      if (!database.objectStoreNames.contains(store)) return null;
      return await new Promise((resolve, reject) => { const transaction = database.transaction(store, 'readonly'), pending = request(transaction.objectStore(store)); let result;
        pending.onsuccess = () => { result = pending.result; }; pending.onerror = () => reject(pending.error);
        transaction.oncomplete = () => resolve(result); transaction.onerror = transaction.onabort = () => reject(transaction.error || Error('Durable fixture read failed'));
      });
    } finally { database.close(); }
  };
  const checkpoint = await read('figma-viewer-offline-documents', 'realtime-checkpoints', store => store.get(documentId));
  const updates = await read('figma-viewer-realtime', 'pending-yjs-updates', store => store.index('scopeKey').getAll(`${documentId}\u0000page-1`)) || [];
  const isolated = new window.Y.Doc();
  try {
    if (checkpoint?.documentId === documentId && Number(checkpoint.realtimeDocumentRevision) === 1 && checkpoint.realtimeState) window.Y.applyUpdateV2(isolated, new Uint8Array(checkpoint.realtimeState));
    for (const entry of updates.sort((a, b) => Number(a.createdAt) - Number(b.createdAt) || String(a.id).localeCompare(String(b.id)))) {
      if (entry.documentId !== documentId || entry.pageId !== 'page-1' || entry.scopeKey !== `${documentId}\u0000page-1`) throw Error('Private durable update escaped its document scope');
      window.Y.applyUpdateV2(isolated, new Uint8Array(entry.update));
    }
    return { records: Object.entries(isolated.getMap('nodes').toJSON()), updates: updates.length, checkpoint: !!checkpoint?.realtimeState };
  } finally { isolated.destroy(); }
}

export function materializeQuickToolbarDurableNodes(fixture, evidence) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const [id, record] of evidence.records) {
    assert.equal(typeof id, 'string');
    if (record === null) nodes.delete(id);
    else { assert.equal(record.id, id, 'Durable node identity must match its Yjs key'); nodes.set(id, structuredClone(record)); }
  }
  return nodes;
}

export function assertQuickToolbarImportedSiblingRecords(before, after, inserted, orderedPageRoots) {
  assert.equal(inserted.index, 0, 'Native appended Layers root is inserted at scene back');
  assert.equal(inserted.parentPosition, 'idx:00000000');
  for (const [id, record] of before) {
    const index = orderedPageRoots.indexOf(id);
    const expected = index >= 0 ? { ...record, index: index + 1, parentPosition: `idx:${String(index + 1).padStart(8, '0')}` } : record;
    assert.deepEqual(after.get(id), expected, `Image import preserves ${id} with only exact page-root order normalization`);
  }
}

export function assertQuickToolbarImageEvidence(node, pixels, action) {
  const paint = node?.fills?.find(item => item.type === 'IMAGE');
  assert.ok(paint, `${action}: result must retain a real image fill`);
  assert.match(paint.imageUrl || '', /^data:image\/png;base64,/, `${action}: private local encoding, never a provider URL`);
  assert.notEqual(paint.imageRef, 'toolbar-pixels');
  const [width, height] = action === 'boost-resolution' ? [64, 48] : action === 'expand' ? [64, 56] : [32, 24];
  assert.equal(paint.originalImageWidth, width); assert.equal(paint.originalImageHeight, height);
  assert.equal(pixels.width, width); assert.equal(pixels.height, height);
  assert.equal(pixels.transparent + pixels.partial + pixels.opaque, width * height);
  if (action === 'erase' || action === 'isolate') {
    assert.ok(pixels.transparent > 0 && pixels.opaque > 0, `${action}: output must contain both removed and retained pixels`);
    assert.equal(pixels.inside[3], action === 'erase' ? 0 : 255);
    assert.equal(pixels.outside[3], action === 'erase' ? 255 : 0);
  } else if (action === 'boost-resolution') {
    assert.equal(pixels.opaque, width * height, 'Boost must preserve the opaque source');
  } else if (action === 'expand') {
    assert.deepEqual(pixels.originalSample, [70, 158, 180, 255], 'Expand preserves the original image in its padded center');
  } else if (action === 'grayscale-prompt') {
    assert.equal(pixels.opaque, width * height);
    assert.deepEqual(pixels.inside, [141, 141, 141, 255], 'The supported local prompt changes actual RGB channels');
    assert.deepEqual(pixels.outside, [122, 122, 122, 255]);
  } else if (action === 'remove-background') {
    // This deliberately uses the preceding grayscale result. Its border flood
    // has deterministic removed/feathered pixels, without a provider or AI claim.
    assert.equal(pixels.transparent, 656); assert.equal(pixels.partial, 112); assert.equal(pixels.opaque, 0);
    assert.equal(pixels.inside[3], 0); assert.equal(pixels.outside[3], 0);
  } else assert.fail(`Unsupported private pixel evidence ${action}`);
}

export function assertQuickToolbarCropEvidence(node, original, expected) {
  const paint = node?.fills?.[0], before = original?.fills?.[0];
  assert.equal(paint?.type, 'IMAGE'); assert.equal(paint.imageRef, before?.imageRef, 'Crop preserves the actual image source');
  for (const key of ['x', 'y', 'width', 'height', 'parentId', 'localTransform', 'absoluteTransform']) assert.deepEqual(node[key], original[key], `Crop preserves layer ${key}`);
  assert.equal(String(paint.imageScaleMode || paint.scaleMode).toUpperCase(), 'CROP');
  const t = paint.transform; assert.ok(t && ['m00', 'm01', 'm02', 'm10', 'm11', 'm12'].every(key => Number.isFinite(t[key])), 'Crop has a complete finite transform');
  assert.equal(t.m01, 0); assert.equal(t.m10, 0);
  if (expected === 'fit') assert.deepEqual(t, { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 });
  else {
    const [w, h] = expected.split(':').map(Number);
    assert.ok(Math.abs(node.width * t.m00 / (node.height * t.m11) - w / h) < 0.015, `Persisted ${expected} uses the selected ratio`);
    assert.ok(t.m00 > 0 && t.m11 > 0 && t.m00 <= 1 && t.m11 <= 1);
    assert.ok(Math.abs(t.m02 + t.m00 / 2 - .5) < .001 && Math.abs(t.m12 + t.m11 / 2 - .5) < .001, 'The fixture crop stays centered');
  }
}

// Private transport only: no editor state or native command injection. All
// clipboard operations are fixture-local; access requests never contact a user.
export function installQuickToolbarFixtureServices({ marker, sessionKey, documentId, workspaceId, fixtureName, uploadBytes = [], uploadSha = '' }) {
  const url = new URL(location.href), manifest = url.searchParams.get('manifest'), doc = url.searchParams.get('doc');
  const editableDocumentId = '00000000-0000-4000-8000-000000000e63', editable = doc === editableDocumentId;
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.pathname !== '/design/'
    || url.searchParams.get('audit') !== '1' || !['/fixture.json', '/quick-toolbar-fixture.json'].includes(manifest)
    || ['branch-id', 'version-id', 'share'].some(key => url.searchParams.has(key))
    || documentId !== '00000000-0000-4000-8000-000000000e61' || workspaceId !== '00000000-0000-4000-8000-000000000e62'
    || doc !== null && doc !== documentId && !editable || sessionStorage.getItem(sessionKey) !== marker) return;
  // The editable service accepts exactly the checked-in deterministic private
  // PNG. Caller parameters cannot broaden it into an arbitrary upload proxy.
  const uploadEnabled = editable && uploadSha === '9afe81786e85f0888c352aaef6f873beb9055e30b301ed7509d8d24d44d9b68c'
    && uploadBytes.length === 265 && uploadBytes.every(value => Number.isInteger(value) && value >= 0 && value <= 255);
  window.FIGMA_API_BASE = url.origin;
  const releases = [];
  const service = window.__editorQuickToolbarFixture = { clipboard: [], fallbackCopies: [], calls: [], unexpected: [], request: null, uploads: [], completedUploads: 0, holdUpload: false, chooserClicks: [], chooserEvents: [],
    releaseUploads() { releases.splice(0).forEach(release => release()); } };
  if (typeof HTMLInputElement !== 'undefined') {
    const nativeInputClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (...args) {
      if (this.id === 'quick-image-file-input') service.chooserClicks.push({ connected: this.isConnected, current: document.getElementById(this.id) === this, disabled: this.disabled, activeGesture: navigator.userActivation?.isActive === true });
      return nativeInputClick.apply(this, args);
    };
  }
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async value => { service.clipboard.push(String(value)); }, readText: async () => service.clipboard.at(-1) || '',
  } });
  const exec = document.execCommand?.bind(document);
  document.execCommand = (command, ...args) => { if (String(command).toLowerCase() === 'copy') { service.fallbackCopies.push(String(document.activeElement?.value || '')); return true; } return exec?.(command, ...args) || false; };
  const nativeFetch = window.fetch.bind(window), base = `/v1/documents/${doc || documentId}`, workspace = `/v1/workspaces/${workspaceId}`;
  const assetUrl = `${url.origin}/assets/${editableDocumentId}/${uploadSha}.png`;
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.fetch = async (input, init = {}) => {
    const target = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href), method = String(init.method || input?.method || 'GET').toUpperCase();
    if (target.origin === url.origin && !target.pathname.startsWith('/v1/')) return nativeFetch(input, init);
    const path = target.pathname; service.calls.push({ path, method });
    if (target.origin !== url.origin || !doc) { service.unexpected.push({ path: target.href, method }); return response(501, {}); }
    if (path === '/v1/me') return response(200, { id: 'toolbar-fixture-viewer', display_name: 'Private Viewer', email: 'viewer@example.test' });
    if (path === '/v1/me/feature-flags') return response(200, { flags: { public_share: false } });
    if (path === '/v1/me/notification-prefs') return response(200, { preferences: {} });
    if (path === '/v1/auth/job-assets/session' && method === 'POST') return response(204);
    if (path === base && method === 'GET') return response(200, { id: doc, workspace_id: workspaceId, name: fixtureName, owner_user_id: 'toolbar-fixture-owner', your_role: editable ? 'editor' : 'viewer', kind: 'design', schema_version: 1, document_revision: 1, manifest_url: new URL(manifest, url).href });
    if (path === `${base}/session`) return response(503, { message: 'Private fixture has no realtime provider.' });
    if (path === `${base}/viewed` || path.endsWith('/read')) return response(204);
    if (path === workspace) return response(200, { id: workspaceId, name: 'Private workspace', your_role: editable ? 'editor' : 'viewer' });
    if (uploadEnabled && path === `${base}/assets` && method === 'POST') {
      const body = init.body, entries = typeof body?.entries === 'function' ? [...body.entries()] : [], file = entries[0]?.[1];
      const valid = entries.length === 1 && entries[0][0] === 'file' && ['private-toolbar-import.png', 'private-toolbar-held.png'].includes(file?.name)
        && file?.type === 'image/png' && file.size === uploadBytes.length && typeof file.arrayBuffer === 'function';
      const bytes = valid ? Array.from(new Uint8Array(await file.arrayBuffer())) : [];
      if (!valid || bytes.length !== uploadBytes.length || bytes.some((byte, index) => byte !== uploadBytes[index])) {
        service.unexpected.push({ path, method, reason: 'Unexpected upload body' }); return response(400, { detail: 'Private fixture accepts only its exact PNG File' });
      }
      service.uploads.push({ path, method, field: entries[0][0], name: file.name, type: file.type, size: file.size, bytes });
      // Intentionally ignore AbortSignal while held to exercise native late
      // response fencing, without giving the test any document command port.
      if (service.holdUpload) await new Promise(resolve => releases.push(resolve));
      service.completedUploads++;
      return response(200, { asset_url: assetUrl, download_url: assetUrl, sha256: uploadSha, content_type: 'image/png' });
    }
    if (uploadEnabled && path === `${base}/assets/resolve` && method === 'POST') {
      let body; try { body = JSON.parse(init.body); } catch { /* Invalid private request is rejected below. */ }
      if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.asset_urls) || body.asset_urls.length !== 1 || body.asset_urls[0] !== assetUrl) {
        service.unexpected.push({ path, method, reason: 'Unexpected asset resolution body' }); return response(400, {});
      }
      return response(200, { assets: [{ asset_url: assetUrl, download_url: assetUrl }] });
    }
    const lists = new Map([[`${base}/viewers`, 'viewers'], [`${base}/versions`, 'versions'], [`${base}/branches`, 'branches'], [`${base}/comments`, 'comments'], [`${base}/share`, 'shares'], [`${workspace}/members`, 'members'], [`${workspace}/projects`, 'projects']]);
    if (method === 'GET' && lists.has(path)) return response(200, { [lists.get(path)]: [] });
    if (editable && path === `${base}/edit-requests` && method === 'GET') return response(200, { requests: [] });
    if (path === `${base}/edit-requests/mine` && method === 'GET') return response(200, { request: service.request });
    if (path === `${base}/edit-requests` && method === 'POST') {
      if (service.request) return response(409, {});
      service.request = { id: 'toolbar-private-edit-request', status: 'pending' }; return response(200, service.request);
    }
    service.unexpected.push({ path, method }); return response(501, { message: 'Unexpected private Toolbar fixture API.' });
  };
}

export function quickToolbarCaptureError(error, phase) { return `[${String(phase).slice(0, 140)}] ${String(error?.stack || error).slice(0, 5000)}`; }

export async function captureQuickToolbar({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertQuickToolbarFixture(page), originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const uploadBuffer = createQuickToolbarPixelBuffer(), uploadSha = createHash('sha256').update(uploadBuffer).digest('hex');
  const uploadAssetUrl = `${url.origin}/assets/${QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT}/${uploadSha}.png`;
  const uploadAssetRoute = async route => {
    const current = new URL(page.url());
    if (route.request().method() !== 'GET' || current.origin !== url.origin || current.pathname !== '/design/'
      || current.searchParams.get('doc') !== QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT
      || current.searchParams.get('audit') !== '1' || current.searchParams.get('manifest') !== url.searchParams.get('manifest')) {
      await route.abort('blockedbyclient'); throw new Error('Private Toolbar asset route escaped its editable fixture');
    }
    await route.fulfill({ status: 200, contentType: 'image/png', body: uploadBuffer });
  };
  const root = page.locator('#quick-toolbar'), row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  let phase = 'fixture setup', failure;
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport'); return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { phase = name; await settle(); await shot(name); };
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const select = async id => { await row(id).locator('.layer-name').click(); await settle(); };
  const expand = async id => { if (await row(id).getAttribute('aria-expanded') !== 'true') await row(id).locator('[data-toggle-id]').click(); await settle(); };
  const file = async () => { await page.locator('[data-sidebar-mode="file"]:visible').first().click(); await expand('frame-a'); await expand('frame-b'); };
  const scene = () => page.evaluate(fileName => [localStorage, sessionStorage].flatMap(store => Object.keys(store).filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } })).filter(record => record?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, QUICK_TOOLBAR_FIXTURE_NAME);
  const nodes = async () => new URL(page.url()).searchParams.get('doc') === QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT
    ? materializeQuickToolbarDurableNodes(fixture, await page.evaluate(readQuickToolbarDurableRecords))
    : materializeQuickToolbarNodes(fixture, await scene());
  const eventually = async (read, accepted, label) => { const deadline = Date.now() + 20000; let value; do { value = await read(); if (accepted(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline); assert.fail(`${label}: ${JSON.stringify(value)}`); };
  const history = async redo => { await canvasFocus(); await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle(); };
  const mode = async value => { await root.locator(`[data-toolbar-mode-option="${value}"]`).click(); await settle(); assert.equal((await state()).activeToolbarMode, value); };
  const group = async (key, value) => {
    const menu = TOOLBAR_GROUP_CONFIG[key].menuName, panel = root.locator(`[data-toolbar-menu="${menu}"]`);
    await root.locator(`[data-toolbar-menu-name="${menu}"]`).click(); await panel.waitFor({ state: 'visible' });
    await panel.locator(`[data-toolbar-item-value="${value}"]`).click(); await panel.waitFor({ state: 'hidden' }); await settle();
  };
  const move = () => group('move', 'move');
  const point = (x, y) => page.evaluate(({ x, y }) => { const point = window.FigmaViewerRuntime.clientPointFromWorld(x, y), rect = window.FigmaViewerRuntime.getCanvasClientRect(), px = point.clientX ?? point.x, py = point.clientY ?? point.y; if (![px, py].every(Number.isFinite) || px <= rect.left || px >= rect.right || py <= rect.top || py >= rect.bottom) throw Error('Fixture gesture is outside the canvas'); return { x: px, y: py }; }, { x, y });
  const actions = async () => { await root.locator('[data-quick-tool="actions"]').click(); await root.locator('[data-toolbar-menu="actions"]').waitFor({ state: 'visible' }); await settle(); };
  const closeActions = async () => { await root.locator('[data-quick-actions-search]').focus(); await page.keyboard.press('Escape'); await root.locator('[data-toolbar-menu="actions"]').waitFor({ state: 'hidden' }); await settle(); };
  const documentRoundTrip = async (id, invoke, changed, name, verify = async () => {}) => {
    phase = name; const before = (await nodes()).get(id); await invoke(); await settle();
    const after = await eventually(async () => ({ scene: await scene(), node: (await nodes()).get(id) }), value => value.scene?.version === 4 && changed(value.node), `${name}: real persisted result`);
    await verify(after.node);
    await capture(name); await history(false); await eventually(async () => (await nodes()).get(id), value => isDeepStrictEqual(value, before), `${name}: one Undo restores complete record`);
    await history(true); await eventually(async () => (await nodes()).get(id), value => isDeepStrictEqual(value, after.node), `${name}: one Redo restores complete result`);
    await history(false); await eventually(async () => (await nodes()).get(id), value => isDeepStrictEqual(value, before), `${name}: cleanup Undo`);
    return after.node;
  };
  const imagePixels = async node => {
    const source = node?.fills?.find(paint => paint.type === 'IMAGE')?.imageUrl;
    assert.match(source || '', /^data:image\/png;base64,/, 'Only the private encoded result may be decoded');
    return page.evaluate(async source => {
      const decoded = new Image(); decoded.src = source; await decoded.decode();
      const canvas = document.createElement('canvas'); canvas.width = decoded.naturalWidth; canvas.height = decoded.naturalHeight;
      if (canvas.width > 128 || canvas.height > 128) throw Error('Private pixel evidence exceeds the fixture bounds');
      const context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(decoded, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let transparent = 0, partial = 0, opaque = 0;
      for (let i = 3; i < pixels.length; i += 4) { if (!pixels[i]) transparent++; else if (pixels[i] === 255) opaque++; else partial++; }
      const sample = (x, y) => Array.from(pixels.slice((y * canvas.width + x) * 4, (y * canvas.width + x) * 4 + 4));
      return { width: canvas.width, height: canvas.height, transparent, partial, opaque, inside: sample(10, 10), outside: sample(1, 1), originalSample: sample(24, 26) };
    }, source);
  };
  try {
    await page.addInitScript(installQuickToolbarFixtureServices, { marker: QUICK_TOOLBAR_FIXTURE_MARKER, sessionKey: QUICK_TOOLBAR_FIXTURE_SESSION, documentId: QUICK_TOOLBAR_FIXTURE_DOCUMENT, workspaceId: QUICK_TOOLBAR_FIXTURE_WORKSPACE, fixtureName: QUICK_TOOLBAR_FIXTURE_NAME, uploadBytes: [...uploadBuffer], uploadSha });
    await page.goto(manifestUrl); await page.evaluate(({ key, marker }) => {
      for (const store of [localStorage, sessionStorage]) for (const name of Object.keys(store)) if (name.startsWith('figma-viewer:local-scene:')) store.removeItem(name);
      sessionStorage.setItem(key, marker);
    }, { key: QUICK_TOOLBAR_FIXTURE_SESSION, marker: QUICK_TOOLBAR_FIXTURE_MARKER });
    const privateUrl = new URL(url); privateUrl.searchParams.delete('restore-local-scene'); privateUrl.hash = 'page=page-1';
    await page.goto(privateUrl.href); await settle(); await file();
    assert.equal(await page.evaluate(() => Array.isArray(window.__editorQuickToolbarFixture?.clipboard)), true);
    if (expectReact) assert.equal(await root.getAttribute('data-editor-quick-toolbar'), 'react');

    phase = 'all native tool groups';
    for (const [key, config] of Object.entries(TOOLBAR_GROUP_CONFIG)) {
      await root.locator(`[data-toolbar-menu-name="${config.menuName}"]`).click();
      const panel = root.locator(`[data-toolbar-menu="${config.menuName}"]`); await panel.waitFor({ state: 'visible' });
      assert.deepEqual(await panel.locator('[data-toolbar-item-value]').evaluateAll(items => items.map(item => item.dataset.toolbarItemValue)), Object.keys(config.items));
      await capture(`toolbar-${key}-menu`); await root.locator(`[data-toolbar-menu-name="${config.menuName}"]`).click();
      for (const [value, item] of Object.entries(config.items)) {
        if (value === 'image') {
          await root.locator(`[data-toolbar-menu-name="${config.menuName}"]`).click();
          const [chooser] = await Promise.all([page.waitForEvent('filechooser'), panel.locator('[data-toolbar-item-value="image"]').click()]); await chooser.setFiles([]);
          if (await panel.isVisible()) await root.locator(`[data-toolbar-menu-name="${config.menuName}"]`).click();
          continue;
        }
        await group(key, value); assert.equal((await state()).activeTool, key);
        assert.equal(await root.locator(`[data-toolbar-primary="${key}"]`).getAttribute('aria-label'), item.label);
      }
    }
    await move(); checks.push('All 17 native group choices retain catalog labels/order and actual tool selection; Image/video opens and cancels the real chooser without uploading');

    phase = 'generic menu keyboard';
    const shapeToggle = root.locator('[data-toolbar-menu-name="shape-tools"]'), shapeMenu = root.locator('[data-toolbar-menu="shape-tools"]');
    await shapeToggle.focus(); await page.keyboard.press('ArrowDown'); await settle();
    if (expectReact) {
      assert.equal(await shapeMenu.isVisible(), true); await page.keyboard.press('End'); await settle();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-toolbar-item-value')), 'image');
      await page.keyboard.press('Home'); await settle(); await page.keyboard.press('Space'); await settle();
      assert.equal(await root.locator('[data-toolbar-primary="shape"]').getAttribute('aria-label'), 'Rectangle');
      checks.push('React generic menu keyboard opens from trigger, roves End/Home and activates Space once before canvas shortcuts');
    } else {
      assert.equal(await shapeMenu.isVisible(), false, 'Native generic trigger ArrowDown is explicitly unavailable');
      checks.push('Native-unavailable: generic menu trigger ArrowDown has no native owner; React acceptance requires actual keyboard open/roving/activation');
    }
    await move();

    phase = 'toolbar rectangle creation';
    // Earlier scale/tool choices can move the camera. Fit through the real
    // canvas shortcut before drawing into the fixture's empty lower-right gap.
    await canvasFocus(); await page.keyboard.press('Shift+1'); await settle();
    const beforeCreate = await nodes(); await group('shape', 'rectangle');
    const createStart = await point(410, 475), createEnd = await point(500, 525);
    for (const value of [createStart, createEnd]) { value.x = Math.round(value.x); value.y = Math.round(value.y); }
    const expectedCreation = await page.evaluate(({ start, end }) => {
      const a = window.FigmaViewerRuntime.scenePointFromClient(start.x, start.y), b = window.FigmaViewerRuntime.scenePointFromClient(end.x, end.y);
      return { x: a.worldX, y: a.worldY, width: b.worldX - a.worldX, height: b.worldY - a.worldY };
    }, { start: createStart, end: createEnd });
    await page.mouse.move(createStart.x, createStart.y); await page.mouse.down(); await page.mouse.move(createEnd.x, createEnd.y, { steps: 8 }); await page.mouse.up(); await settle();
    const created = await eventually(async () => ({ selected: (await state()).selectedId, records: [...(await nodes()).values()] }), value => value.selected && !beforeCreate.has(value.selected) && value.records.some(node => node.id === value.selected), 'Toolbar rectangle is selected and persisted by the native owner');
    const createdNodes = new Map(created.records.map(node => [node.id, node])), addedRectangle = createdNodes.get(created.selected);
    assert.equal(createdNodes.size, beforeCreate.size + 1); assert.equal(addedRectangle.type, 'RECTANGLE'); assert.equal(addedRectangle.parentId, 'page-1');
    for (const [key, value] of Object.entries(expectedCreation)) assert.ok(Math.abs(addedRectangle[key] - value) <= 1.01, `Rectangle ${key} must reflect the actual native pointer coordinates`);
    assert.ok(addedRectangle.fills?.some(paint => paint.type === 'SOLID' && paint.visible !== false));
    for (const [id, record] of beforeCreate) assert.deepEqual(createdNodes.get(id), record, `Drawing cannot change fixture record ${id}`);
    await capture('toolbar-native-rectangle-created'); await history(false); await eventually(nodes, value => isDeepStrictEqual(value, beforeCreate), 'One creation Undo removes the complete rectangle');
    await history(true); await eventually(nodes, value => isDeepStrictEqual(value, createdNodes), 'One creation Redo restores the complete rectangle');
    await history(false); await eventually(nodes, value => isDeepStrictEqual(value, beforeCreate), 'Creation cleanup restores fixture records'); await move();
    checks.push('Toolbar Rectangle creates one actual native document layer with pointer-derived geometry and paint, preserves existing records, and passes full-document persisted Undo/Redo');

    phase = 'Actions actual visible filtering'; await select('toolbar-rectangle'); await actions();
    const search = root.locator('[data-quick-actions-search]'), panel = root.locator('[data-toolbar-menu="actions"]');
    assert.equal(await panel.locator('[data-quick-actions-plugin]').count(), 3); assert.equal(await panel.locator('[data-quick-actions-command]').count(), 10);
    const assertActionFilter = async (expected, label) => {
      await settle();
      assert.equal(await panel.locator('.quick-actions-row:not([hidden])').count(), expected, `${label}: exact native semantic filter`);
      assert.equal(await panel.locator('[data-quick-actions-empty]').evaluate(element => element.hidden), expected !== 0);
      if (expectReact) {
        assert.equal(await panel.locator('.quick-actions-row:visible').count(), expected, `${label}: React must hide nonmatching rows in the real layout`);
        assert.equal(await panel.locator('[data-quick-actions-empty]').isVisible(), expected === 0);
      } else {
        // Failed first baseline and screenshot preserve this actual native bug.
        // Authored display:flex/grid overrides the UA [hidden] presentation.
        assert.equal(await panel.locator('.quick-actions-row:visible').count(), 13, `${label}: record the known native CSS defect, never pass it as filtering parity`);
        assert.equal(await panel.locator('[data-quick-actions-empty]').isVisible(), true, 'Native hidden empty message incorrectly remains laid out');
      }
    };
    await search.fill('vector'); await assertActionFilter(3, 'Vector query');
    await search.fill('not-present-in-fixture'); await assertActionFilter(0, 'Empty query');
    await search.fill(''); await panel.locator('[data-quick-actions-tab="assets"]').click(); await assertActionFilter(0, 'Assets tab');
    await panel.locator('[data-quick-actions-tab="plugins"]').click(); await assertActionFilter(3, 'Plugins tab');
    if (!expectReact) checks.push('Native defect qualified: semantic filters are 3/0/3 but all 13 rows and hidden empty message remain visible because authored CSS overrides [hidden]; React must repair actual visibility');
    await panel.locator('[data-quick-actions-tab="all"]').click(); await capture('toolbar-actions');
    await panel.locator('[data-quick-actions-plugin]').first().click(); await panel.waitFor({ state: 'hidden' });
    assert.match(await root.locator('#quick-tool-hint').innerText(), /plugin runtime/i);
    checks.push('Actions retains 3 plugin placeholders, 10 commands, native filter/empty/category behavior and the unavailable-plugin hint');
    await select('toolbar-rectangle'); await actions(); await search.fill('hide');
    await page.keyboard.press('ArrowDown'); await settle(); assert.equal(await search.evaluate(element => element === document.activeElement), true);
    await closeActions();
    await documentRoundTrip('toolbar-rectangle', async () => { await select('toolbar-rectangle'); await actions(); await panel.locator('[data-quick-actions-command="selection.toggle-visibility"]').click(); }, node => node?.visible === false, 'toolbar-action-visibility-history');
    checks.push('A real Actions command reaches native persistence and one Undo/Redo restores complete before/after records');

    phase = 'mode routing and Dev clipboard';
    await mode('motion'); await capture('toolbar-mode-motion');
    await mode('design'); await select('toolbar-rectangle'); await mode('handoff');
    const copies = await page.evaluate(() => window.__editorQuickToolbarFixture.clipboard.length);
    await root.locator('[data-dev-copy-colors]').click(); await eventually(() => page.evaluate(() => window.__editorQuickToolbarFixture.clipboard), values => values.length === copies + 1, 'Copy colors reaches only the private clipboard');
    await capture('toolbar-mode-dev'); await mode('design');
    checks.push('Motion/Dev/Design route through native mode state and Dev Copy colors writes once to the fixture clipboard');

    phase = 'Draw settings and presets'; await mode('illustration');
    const presets = createDrawPresetsData();
    for (const tool of ['brush', 'pencil']) {
      await root.locator(`[data-draw-tool="${tool}"]`).click();
      const trigger = root.locator('[data-draw-brush-trigger]'); await trigger.click();
      const menu = root.locator('[data-draw-brush-menu]'); await menu.waitFor({ state: 'visible' });
      const options = menu.locator(`[data-draw-${tool}-option]`), expected = tool === 'brush' ? presets.DRAW_BRUSH_PRESETS : presets.DRAW_PENCIL_PRESETS;
      assert.deepEqual(await options.evaluateAll((items, key) => items.map(item => item.getAttribute(key)), `data-draw-${tool}-option`), expected.map(item => item.id));
      await capture(`toolbar-${tool}-presets`); const chosen = expected.at(-1); await menu.locator(`[data-draw-${tool}-option="${chosen.id}"]`).click();
      await menu.waitFor({ state: 'hidden' }); assert.equal(await trigger.getAttribute('aria-label'), chosen.label);
      await root.locator('[data-draw-size-input]').fill('23'); await root.locator('[data-draw-size-input]').press('Tab'); await settle();
      assert.equal(await root.locator('[data-draw-size-range]').inputValue(), '23');
    }
    if (process.env.FIGMIG_EDITOR_DRAW_PAINT_CAPTURE === '1') {
      phase = 'Draw shared paint editor';
      const reactPaint = quickToolbarDrawPaintUsesReact();
      const beforePaintNodes = await nodes(), beforePaintLocals = (await scene())?.localObjects;
      const picker = page.locator(reactPaint ? QUICK_TOOLBAR_DRAW_SELECTORS.main : QUICK_TOOLBAR_DRAW_SELECTORS.legacy);
      const hex = picker.locator(reactPaint ? QUICK_TOOLBAR_DRAW_SELECTORS.hex : '[data-color-picker-field="hex"]');
      const owner = async options => assertQuickToolbarDrawPaintOwner(await page.evaluate(readQuickToolbarDrawPaintEvidence), options);
      const tab = value => reactPaint ? picker.getByRole('tab', { name: value === 'libraries' ? 'Gradient' : 'Solid', exact: true }) : picker.locator(`[data-color-picker-tab="${value}"]`);
      const colors = [['pen', 'D56B42'], ['brush', '4A8FD6'], ['pencil', '85C899']];
      const open = async () => {
        await root.locator('[data-draw-settings-color]').click();
        await picker.waitFor({ state: 'visible' });await settle();
        if (reactPaint) await owner();
        else assert.equal((await state()).activeColorEditor?.collection, 'drawColor');
      };
      const close = async () => {
        await picker.getByRole('button', { name: 'Close', exact: true }).click();
        await picker.waitFor({ state: 'hidden' });await settle();
        if (reactPaint) await owner({ open: false, focus: 'trigger' });
        else assert.equal((await state()).activeColorEditor, null);
      };
      const opacity = picker.locator(QUICK_TOOLBAR_DRAW_SELECTORS.opacity);
      const alpha = picker.locator(QUICK_TOOLBAR_DRAW_SELECTORS.alpha);
      const assertOpacity = async percent => {
        await settle();
        assertQuickToolbarDrawOpacityEvidence({ opacity: await opacity.inputValue(), slider: await alpha.getAttribute('aria-valuenow'),
          toolbarColor: await root.locator('[data-draw-settings-color]').evaluate(element => getComputedStyle(element).getPropertyValue('--draw-color')),
          thumbColor: await alpha.locator('.design-color-slider-thumb').evaluate(element => getComputedStyle(element).getPropertyValue('--thumb-color')) }, percent);
      };
      for (const [tool, color] of colors) {
        await root.locator(`[data-draw-tool="${tool}"]`).click();await open();
        await hex.fill(color);await hex.press('Enter');await settle();
        assert.equal(await hex.inputValue(), color);
        assert.equal(await root.locator('[data-draw-settings-color]').getAttribute('data-draw-paint-type'), 'solid');
        await capture(`toolbar-draw-${tool}-paint`);await close();
      }
      for (const [tool, color] of colors) {
        await root.locator(`[data-draw-tool="${tool}"]`).click();await open();
        assert.equal(await hex.inputValue(), color, 'Tool switch restores its own paint');
        await close();
      }
      if (reactPaint) {
        await root.locator('[data-draw-tool="pen"]').click();await open();
        await opacity.fill('37');await opacity.press('Enter');await assertOpacity(37);
        await capture('toolbar-draw-solid-opacity');await close();await open();await assertOpacity(37);
        await hex.fill('C96B42');await hex.press('Enter');await assertOpacity(37);
        await hex.fill('D56B42');await hex.press('Enter');await assertOpacity(37);
        // Real keyboard input on the mounted slider, including its native
        // Shift step. No synthetic event or direct Draw state write.
        await alpha.press('ArrowRight');await assertOpacity(38);
        await alpha.press('Shift+ArrowRight');await assertOpacity(48);
        await capture('toolbar-draw-solid-alpha');await close();await open();await assertOpacity(48);await close();
        for (const [tool, color] of colors.slice(1)) {
          await root.locator(`[data-draw-tool="${tool}"]`).click();await open();
          assert.equal(await hex.inputValue(), color);assert.equal(await opacity.inputValue(), '100');
          assert.equal(await alpha.getAttribute('aria-valuenow'), '100');await close();
        }
        await root.locator('[data-draw-tool="pen"]').click();await open();await assertOpacity(48);await close();
        checks.push('Draw opacity37 survives Enter/color changes/reopen with real toolbar and slider-thumb alpha; trusted slider Arrow and Shift+Arrow produce38/48 and leave Brush/Pencil opacity100');
      }
      await root.locator('[data-draw-tool="pen"]').click();await open();
      await tab('libraries').click();await settle();
      assert.equal(await root.locator('[data-draw-settings-color]').getAttribute('data-draw-paint-type'), 'gradient');
      const firstStop = picker.locator(reactPaint ? QUICK_TOOLBAR_DRAW_SELECTORS.firstStop : '[data-color-picker-gradient-field="color"][data-color-picker-gradient-stop-index="0"]');
      await firstStop.fill('AB78C8');await firstStop.press('Enter');await settle();
      await capture('toolbar-draw-gradient-paint');await close();await open();
      assert.equal(await tab('libraries').getAttribute('aria-selected'), 'true');
      assert.equal(await firstStop.inputValue(), 'AB78C8', 'Gradient stop survives repeated read/open cycles');
      if (reactPaint) {
        const type = picker.locator('.design-color-picker-gradient-type');
        const typeMenu = picker.locator('.design-color-picker-gradient-type-menu');
        for (const label of ['Radial', 'Angular', 'Diamond']) {
          await type.click();await typeMenu.waitFor({ state: 'visible' });
          await typeMenu.getByRole('option', { name: label, exact: true }).click();await settle();
          assert.equal((await type.innerText()).trim(), label, 'The chosen native gradient type is reflected immediately');
          assert.deepEqual(await typeMenu.locator('[aria-selected="true"]').allTextContents(), [label]);
          await tab('libraries').click();await settle();
          assert.equal((await type.innerText()).trim(), label, 'Repeated active Gradient tab does not overwrite the authored type with Linear');
          await close();await open();
          assert.equal((await type.innerText()).trim(), label, 'The stored gradient type survives editor close/reopen');
          assert.equal(await firstStop.inputValue(), 'AB78C8', 'Changing type retains the actual first stop');
        }
        await capture('toolbar-draw-gradient-type');
        checks.push('Actual Draw type choices Radial/Angular/Diamond stay selected immediately and after reopen while the captured gradient stop remains unchanged');
        const nested = page.locator(QUICK_TOOLBAR_DRAW_SELECTORS.nested);
        await picker.locator('[data-paint-editor-stop="0"] .design-color-picker-stop-swatch').click();
        await nested.waitFor({ state: 'visible' });await settle();await owner({ nested: true });
        const nestedHex = nested.locator(QUICK_TOOLBAR_DRAW_SELECTORS.hex);
        assert.equal(await nestedHex.inputValue(), 'AB78C8');
        await nestedHex.fill('62AADD');await nestedHex.press('Enter');await settle();
        assert.equal(await nestedHex.inputValue(), '62AADD');
        assert.equal(await firstStop.inputValue(), '62AADD', 'Nested edit updates the actual captured parent stop');
        await capture('toolbar-draw-nested-stop-paint');
        await page.keyboard.press('Escape');await nested.waitFor({ state: 'hidden' });await settle();
        await owner({ focus: 'stop' });
        await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await settle();
        await owner({ open: false, focus: 'trigger' });
        await open();assert.equal(await firstStop.inputValue(), '62AADD', 'Nested stop survives main editor retirement/reopen');
        checks.push('Mounted Draw has one main React picker and one nested stop lease; real nested edit persists and Escape restores stop/trigger focus without legacy DOM/state');
      }
      await tab('custom').click();await settle();
      assert.equal(await root.locator('[data-draw-settings-color]').getAttribute('data-draw-paint-type'), 'solid');
      await close();
      if (reactPaint) {
        // A normal tool click produces pointerdown, native scope retirement and
        // the old input's blur. Do not manufacture a detached callback/event.
        await open();assert.notEqual(await hex.inputValue(), 'F04189');
        const oldField = await hex.elementHandle();assert.ok(oldField);
        await hex.fill('F04189');assert.equal(await hex.inputValue(), 'F04189');
        await root.locator('[data-draw-tool="brush"]').click();await settle();
        await picker.waitFor({ state: 'hidden' });await owner({ open: false });
        assert.equal(await oldField.evaluate(element => element.isConnected), false, 'Outgoing draft editor is detached on actual tool switch');
        await oldField.dispose();
        await open();assert.equal(await hex.inputValue(), '4A8FD6', 'Outgoing Pen draft/blur cannot write the new Brush owner');
        await hex.fill('589ED7');await hex.press('Enter');await settle();await close();
        await root.locator('[data-draw-tool="pen"]').click();await open();
        assert.equal(await hex.inputValue(), 'F04189', 'Native Draw retains accepted preview ink in the original Pen owner on retirement');
        await close();await root.locator('[data-draw-tool="brush"]').click();await open();
        assert.equal(await hex.inputValue(), '589ED7', 'A later accepted Brush edit survives old owner retirement');
        await page.keyboard.press('Escape');await picker.waitFor({ state: 'hidden' });await settle();
        await owner({ open: false, focus: 'trigger' });
        await root.locator('[data-draw-tool="pencil"]').click();await open();
        assert.equal(await hex.inputValue(), '85C899', 'Third tool paint remains unchanged');await close();
        checks.push('Actual tool click retires the Pen editor before its old blur can affect Brush; accepted native preview ink stays with Pen, and independent tool values plus Close/Escape focus survive reopen');
      }
      assert.deepEqual(await nodes(), beforePaintNodes, 'Tool paint editing cannot mutate any document node');
      assert.deepEqual((await scene())?.localObjects, beforePaintLocals, 'Tool paint editing cannot mutate local objects');
      checks.push('Draw shared paint editor retains independent Pen/Brush/Pencil colors and gradient stop through close/reopen, without document/local writes');
      await root.locator('[data-draw-tool="pencil"]').click();await settle();
    }
    phase = 'Draw banner and Pen close';
    await root.locator('[data-draw-settings-close-banner]').click(); assert.equal(await root.locator('[data-draw-settings-banner]').isVisible(), false);
    await root.locator('[data-draw-tool="pen"]').click(); assert.equal(await root.locator('[data-draw-brush-trigger]').isVisible(), false);
    await root.locator('[data-draw-pen-close]').click(); assert.equal((await state()).activeToolbarMode, 'design'); assert.equal((await state()).activeTool, 'move');
    if (expectReact) {
      await row('frame-a').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#sidebar-panel .draw-layer-row:visible').count(), 0, 'Pen close restores actual Layers along with Design mode');
    } else {
      assert.equal(await row('frame-a').count(), 0);
      assert.ok(await page.locator('#sidebar-panel .draw-layer-row:visible').count() > 0);
      checks.push('NATIVE DEFECT: Pen close sets Design mode but leaves stale Draw thumbnails; actual Draw then Design mode controls restore Layers for the remaining baseline');
      await capture('toolbar-native-stale-draw-sidebar');
      await mode('illustration'); await mode('design');
    }
    checks.push('Draw exposes the actual 25 brush/3 pencil presets, native chosen labels and stroke size, banner dismissal and Pen close-to-Design behavior');

    // Restore disclosure through actual controls after the native mode change.
    phase = 'document vector entry and width profile'; await file(); await select('toolbar-vector');
    await page.locator('[data-design-action="toggle-vector-edit-mode"]:visible').first().click();
    const vector = root.locator('#quick-toolbar-vector-edit-row'); await vector.waitFor({ state: 'visible' });
    assert.equal(await page.locator('.document-vector-editor-root').count(), 1);
    for (const tool of ['lasso', 'paint', 'bend', 'cut', 'move']) { await vector.locator(`[data-vector-edit-tool="${tool}"]`).click(); await settle(); assert.equal(await page.locator('.document-vector-editor-root').getAttribute('data-vector-edit-tool'), tool); }
    await vector.locator('[data-vector-edit-tool="more"]').click(); await vector.locator('[data-vector-more-action="variable-width"]').click();
    await vector.locator('[data-vector-edit-tool="more-width"]').waitFor(); await capture('toolbar-vector-width-profile');
    await vector.locator('[data-vector-edit-tool="more-width"]').click(); assert.equal(await vector.locator('[data-vector-more-action="variable-width"]').getAttribute('aria-checked'), 'true');
    await vector.locator('[data-vector-more-action="shape-builder"]').click(); await capture('toolbar-vector-shape-builder');
    await vector.locator('[data-vector-edit-tool="close"]').click(); await vector.waitFor({ state: 'hidden' });
    await select('layer-local:toolbar-local-pen'); await page.locator('[data-design-action="toggle-local-vector-edit-mode"]:visible').first().click(); await vector.waitFor({ state: 'visible' });
    assert.equal((await state()).activeLocalObjectId, 'toolbar-local-pen'); await capture('toolbar-vector-local'); await vector.locator('[data-vector-edit-tool="close"]').click();
    checks.push('Document/local vectors enter through actual inspector controls; native vector tools, Variable width and Shape builder retain their selection-specific toolbar owners');

    phase = 'image crop and source lifecycle'; await move(); await select('toolbar-image');
    const image = root.locator('#quick-toolbar-image-actions'), secondary = root.locator('#quick-toolbar-image-secondary');
    assert.equal(await image.isVisible(), true); await image.locator('[data-image-toolbar-action="more"]').click();
    assert.deepEqual(await root.locator('[data-image-toolbar-menu-action]:visible').evaluateAll(items => items.map(item => item.dataset.imageToolbarMenuAction)), ['expand', 'boost-resolution', 'vectorize']);
    await capture('toolbar-image-more'); await image.locator('[data-image-toolbar-action="more"]').click();
    const originalImage = (await nodes()).get('toolbar-image');
    await image.locator('[data-image-toolbar-action="crop"]').click();
    await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click();
    await root.locator('[data-image-toolbar-crop-preset-submenu="landscape"]').hover();
    assert.equal(await root.locator('[data-image-toolbar-crop-preset="16:9"]').isVisible(), true); await capture('toolbar-crop-landscape');
    await root.locator('[data-image-toolbar-crop-preset-submenu="portrait"]').hover(); assert.equal(await root.locator('[data-image-toolbar-crop-preset="9:16"]').isVisible(), true);
    await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click();
    if (expectReact) {
      await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click();
      await root.locator('[data-image-toolbar-crop-preset-submenu="landscape"]').focus(); await page.keyboard.press('ArrowRight'); await settle();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-image-toolbar-crop-preset')), '16:9');
      await page.keyboard.press('ArrowLeft'); await settle();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-image-toolbar-crop-preset-submenu')), 'landscape');
      await page.keyboard.press('Escape'); await settle();
      assert.equal(await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').getAttribute('aria-expanded'), 'false');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-image-toolbar-secondary')), 'crop-presets');
      checks.push('React crop menu ArrowRight/Left and Escape retain the correct child/family/trigger focus before canvas shortcuts');
    }
    const slider = secondary.locator('[data-image-toolbar-crop-zoom]'), dragSlider = async () => { const box = await slider.boundingBox(); assert.ok(box); await page.mouse.move(box.x + 16, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + 16 + 46, box.y + box.height / 2, { steps: 8 }); await page.mouse.up(); await settle(); assert.ok(Number(await slider.getAttribute('aria-valuenow')) > 1); };
    await dragSlider(); await capture('toolbar-crop-preview'); await secondary.locator('[data-image-toolbar-secondary="cancel"]').click();
    await eventually(async () => (await nodes()).get('toolbar-image'), value => isDeepStrictEqual(value, originalImage), 'Crop Cancel restores the complete original image record');
    await documentRoundTrip('toolbar-image', async () => { await select('toolbar-image'); await image.locator('[data-image-toolbar-action="crop"]').click(); await dragSlider(); await secondary.locator('[data-image-toolbar-secondary="done"]').click(); }, node => !isDeepStrictEqual(node, originalImage), 'toolbar-crop-done-history');
    const chooseCropRatio = async ratio => {
      await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click();
      await root.locator(`[data-image-toolbar-crop-preset-submenu="${ratio === '9:16' ? 'portrait' : 'landscape'}"]`).hover();
      await root.locator(`[data-image-toolbar-crop-preset="${ratio}"]`).click(); await settle();
      assert.equal(await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').getAttribute('aria-expanded'), 'false');
    };
    if (expectReact) {
      await documentRoundTrip('toolbar-image', async () => {
        await select('toolbar-image'); await image.locator('[data-image-toolbar-action="crop"]').click(); await chooseCropRatio('16:9');
        const startZoom = await slider.getAttribute('aria-valuenow'), box = await slider.boundingBox(); assert.ok(box);
        // CDP dispatches genuine browser touch input, including a trusted
        // pointercancel terminal; no synthetic DOM event or editor mutation.
        const touch = await page.context().newCDPSession(page);
        await slider.evaluate(element => { element.__toolbarPointerCancelEvidence = null; element.addEventListener('pointercancel', event => { element.__toolbarPointerCancelEvidence = { trusted: event.isTrusted, type: event.pointerType, id: event.pointerId }; }, { once: true }); });
        try {
          await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
          const point = { x: box.x + 90, y: box.y + box.height / 2, id: 1 };
          await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
          await eventually(() => slider.getAttribute('aria-valuenow'), value => value !== startZoom, 'Trusted crop touch creates a real zoom preview');
          await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 3 }] });
          await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }); await settle();
          const cancellation = await slider.evaluate(element => element.__toolbarPointerCancelEvidence);
          assert.equal(cancellation?.trusted, true); assert.equal(cancellation.type, 'touch'); assert.ok(cancellation.id > 0);
          assert.equal(await slider.getAttribute('aria-valuenow'), startZoom, 'pointercancel restores the pre-touch ratio zoom');
        } finally {
          await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }).catch(() => {});
          await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false }); await touch.detach();
        }
        await secondary.locator('[data-image-toolbar-secondary="done"]').click();
      }, node => !isDeepStrictEqual(node, originalImage), 'toolbar-crop-ratio-pointer-cancel-history', node => assertQuickToolbarCropEvidence(node, originalImage, '16:9'));
      checks.push('Actual 16:9 Crop survives a trusted touch pointercancel with its prior zoom intact; Done persists the exact centered ratio and one Undo/Redo restores complete records');
      for (const desired of ['9:16', 'fit']) {
        await documentRoundTrip('toolbar-image', async () => {
          await select('toolbar-image'); await image.locator('[data-image-toolbar-action="crop"]').click(); await chooseCropRatio('9:16');
          if (desired === 'fit') { await secondary.locator('[data-image-toolbar-secondary="fit"]').click(); await settle(); assert.equal(Number(await slider.getAttribute('aria-valuenow')), 1); }
          await secondary.locator('[data-image-toolbar-secondary="done"]').click();
        }, node => !isDeepStrictEqual(node, originalImage), `toolbar-crop-${desired.replace(':', '-')}-history`, node => assertQuickToolbarCropEvidence(node, originalImage, desired));
      }
      checks.push('Actual portrait 9:16 and Resize to fit apply centered crop/identity transforms while keeping the original source and layer geometry; both pass full-record Undo/Redo');
    }
    const selectArea = async () => {
      await select('toolbar-image'); await image.locator('[data-image-toolbar-action="select-area"]').click();
      assert.equal(await secondary.locator('[data-image-toolbar-secondary="erase"]').getAttribute('aria-disabled'), 'true');
      const from = await point(445, 88), to = await point(505, 145); await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, from.y, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 3 }); await page.mouse.move(from.x, to.y, { steps: 3 }); await page.mouse.move(from.x, from.y, { steps: 3 }); await page.mouse.up(); await settle();
      assert.equal(await secondary.locator('[data-image-toolbar-secondary="erase"]').getAttribute('aria-disabled'), 'false'); assert.equal(await secondary.locator('[data-image-toolbar-secondary="isolate"]').getAttribute('aria-disabled'), 'false');
    };
    await selectArea();
    await capture('toolbar-image-area'); await secondary.locator('[data-image-toolbar-secondary="cancel"]').click();
    checks.push('Image More, both crop-ratio families, real slider preview/Cancel/Done and one Undo/Redo preserve native records; actual area gesture enables Erase/Isolate');

    phase = 'private native image pixels';
    const changedImage = node => /^data:image\/png;base64,/.test(node?.fills?.[0]?.imageUrl || '');
    const moreAction = async action => { await select('toolbar-image'); await image.locator('[data-image-toolbar-action="more"]').click(); await root.locator(`[data-image-toolbar-menu-action="${action}"]`).click(); };
    await documentRoundTrip('toolbar-image', async () => { await selectArea(); await secondary.locator('[data-image-toolbar-secondary="erase"]').click(); }, changedImage, 'toolbar-image-erase-history', async node => {
      assertQuickToolbarImageEvidence(node, await imagePixels(node), 'erase');
      for (const key of ['x', 'y', 'width', 'height', 'parentId']) assert.deepEqual(node[key], originalImage[key]);
    });
    checks.push('Actual Erase encodes private PNG pixels with a transparent selected interior and retained exterior; one Undo/Redo restores complete persisted records');

    phase = 'private native isolate';
    const beforeIsolate = await nodes(); await selectArea(); await secondary.locator('[data-image-toolbar-secondary="isolate"]').click();
    const isolated = await eventually(async () => ({ selected: (await state()).selectedId, records: [...(await nodes()).values()] }), value => value.selected && !beforeIsolate.has(value.selected) && changedImage(value.records.find(node => node.id === value.selected)), 'Isolate persists the selected new image branch');
    const afterIsolate = new Map(isolated.records.map(node => [node.id, node])), added = isolated.records.filter(node => !beforeIsolate.has(node.id));
    assert.equal(added.length, 1); assert.equal(added[0].id, isolated.selected); assert.equal(added[0].parentId, originalImage.parentId);
    assert.deepEqual(afterIsolate.get('toolbar-image'), beforeIsolate.get('toolbar-image'), 'Isolate leaves the source record untouched');
    for (const [id, record] of beforeIsolate) if (id !== originalImage.parentId) assert.deepEqual(afterIsolate.get(id), record, `Isolate cannot change unrelated record ${id}`);
    assertQuickToolbarImageEvidence(added[0], await imagePixels(added[0]), 'isolate'); await capture('toolbar-image-isolate-history');
    await history(false); await eventually(nodes, value => isDeepStrictEqual(value, beforeIsolate), 'One Isolate Undo restores the full document');
    await history(true); await eventually(nodes, value => isDeepStrictEqual(value, afterIsolate), 'One Isolate Redo restores the complete added branch');
    await history(false); await eventually(nodes, value => isDeepStrictEqual(value, beforeIsolate), 'Isolate cleanup restores the document');
    checks.push('Actual Isolate creates exactly one selected image sibling with complementary alpha, preserves source/unrelated records, and restores the full document with one Undo/Redo');

    for (const action of ['expand', 'boost-resolution']) {
      const beforeRect = await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('toolbar-image'));
      await documentRoundTrip('toolbar-image', () => moreAction(action), changedImage, `toolbar-image-${action}-history`, async node => {
        assertQuickToolbarImageEvidence(node, await imagePixels(node), action);
        const rect = await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('toolbar-image'));
        if (action === 'expand') {
          assert.equal(node.width, 320); assert.equal(node.height, 280);
          assert.ok(Math.abs(rect.x + rect.width / 2 - beforeRect.x - beforeRect.width / 2) < 0.01, 'Expand keeps the actual native world center X');
          assert.ok(Math.abs(rect.y + rect.height / 2 - beforeRect.y - beforeRect.height / 2) < 0.01, 'Expand keeps the actual native world center Y');
        } else assert.deepEqual(rect, beforeRect, 'Boost changes encoded resolution without moving or resizing the layer');
      });
    }
    checks.push('Actual Expand and Boost encode 64×56/64×48 PNGs, preserve original center/content or layer geometry, and pass complete-record persisted Undo/Redo');

    if (expectReact) {
      phase = 'React image dialog controls';
      await select('toolbar-image');
      await checkImageDialogControls({ page, image, moreAction, nodes, state, settle, eventually, capture, checks });
      const gray = await documentRoundTrip('toolbar-image', async () => {
        await select('toolbar-image'); await image.locator('[data-image-toolbar-action="edit-prompt"]').click();
        const form = page.locator('[data-image-toolbar-prompt-form]'); await form.waitFor({ state: 'visible' });
        await form.locator('[data-image-toolbar-prompt-input]').fill('Convert to grayscale'); await form.locator('button[type="submit"]').click(); await form.waitFor({ state: 'hidden' });
      }, changedImage, 'toolbar-image-grayscale-prompt-history', async node => assertQuickToolbarImageEvidence(node, await imagePixels(node), 'grayscale-prompt'));
      await history(true); await eventually(async () => (await nodes()).get('toolbar-image'), node => isDeepStrictEqual(node, gray), 'Restore actual grayscale source for background removal');
      await documentRoundTrip('toolbar-image', async () => {
        await select('toolbar-image'); await image.locator('[data-image-toolbar-action="remove-background"]').click();
      }, node => changedImage(node) && !isDeepStrictEqual(node, gray), 'toolbar-image-remove-background-history', async node => assertQuickToolbarImageEvidence(node, await imagePixels(node), 'remove-background'));
      await history(false); await eventually(async () => (await nodes()).get('toolbar-image'), node => isDeepStrictEqual(node, originalImage), 'Prompt/background cleanup restores original source');
      checks.push('Native Edit with prompt applies supported local grayscale RGB values, then Remove Background produces measured removed/feathered PNG alpha; each actual control passes one persisted Undo/Redo without a provider');
    }

    await documentRoundTrip('toolbar-image', async () => {
      await moreAction('vectorize'); const form = page.locator('[data-image-toolbar-vector-form]'); await form.waitFor({ state: 'visible' });
      await form.locator('button[type="submit"]').click(); await form.waitFor({ state: 'hidden' });
    }, node => node?.type === 'VECTOR', 'toolbar-image-vectorize-history', async node => {
      assert.ok(node.vectorPaths?.length > 0); assert.ok(node.vectorPaths.every(path => typeof path.svgPath === 'string' && path.svgPath.length > 0));
      assert.ok(node.fills.length > 0 && node.fills.every(paint => paint.type === 'SOLID'));
      assert.equal(node.vectorViewWidth, 32); assert.equal(node.vectorViewHeight, 24);
      for (const key of ['x', 'y', 'width', 'height', 'parentId']) assert.deepEqual(node[key], originalImage[key]);
      for (const key of ['imageRef', 'imageHash', 'imageUrl']) assert.equal(Object.hasOwn(node, key), false);
      const inspector = page.locator('#inspector-body');
      await eventually(() => inspector.locator('.design-component-header-title').allTextContents(), titles => titles.includes('Vector path'), 'Vectorize republishes the actual Vector path Inspector header');
      assert.equal(await inspector.locator('.design-fill-image-chit').count(), 0, 'Inspector retires the old Image fill');
      assert.equal(await inspector.locator('[data-design-fill-hex-input][data-design-collection="fills"]').count(), node.fills.length, 'Inspector exposes every converted solid fill');
    });
    checks.push('Actual Vectorize submits the native dialog and replaces the private raster with editable painted paths; source dimensions/geometry and one persisted Undo/Redo remain exact');

    phase = 'encoded image reload'; await moreAction('boost-resolution');
    const persistedBoost = await eventually(async () => (await nodes()).get('toolbar-image'), changedImage, 'Boost reload precondition is persisted');
    const geometryBeforeReload = await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('toolbar-image'));
    await page.reload(); await settle(); await file(); await select('toolbar-image');
    assert.deepEqual((await nodes()).get('toolbar-image'), persistedBoost);
    assertQuickToolbarImageEvidence(persistedBoost, await imagePixels(persistedBoost), 'boost-resolution');
    assert.equal((await state()).selectedId, 'toolbar-image');
    assert.equal((await state()).selectedType, persistedBoost.type);
    assert.deepEqual(await page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('toolbar-image')), geometryBeforeReload, 'Reload restores the actual native world geometry');
    await capture('toolbar-image-boost-reloaded');
    checks.push('A fresh viewer reload restores native image selection/geometry and retains the exact persisted PNG result, which decodes at its new resolution');

    if (expectReact) {
      phase = 'committed crop reload'; await image.locator('[data-image-toolbar-action="crop"]').click(); await chooseCropRatio('16:9'); await secondary.locator('[data-image-toolbar-secondary="done"]').click();
      const crop = await eventually(async () => (await nodes()).get('toolbar-image'), node => !isDeepStrictEqual(node, persistedBoost), 'Ratio commit persists before reload');
      assertQuickToolbarCropEvidence(crop, persistedBoost, '16:9');
      await page.reload(); await settle(); await file(); await select('toolbar-image');
      assert.deepEqual((await nodes()).get('toolbar-image'), crop); assertQuickToolbarCropEvidence((await nodes()).get('toolbar-image'), persistedBoost, '16:9');
      await image.locator('[data-image-toolbar-action="crop"]').click(); await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click();
      await root.locator('[data-image-toolbar-crop-preset-submenu="landscape"]').hover();
      assert.equal(await root.locator('[data-image-toolbar-crop-preset="16:9"]').getAttribute('aria-checked'), 'true', 'Reopened UI reads the restored crop transform');
      await capture('toolbar-crop-ratio-reloaded'); await secondary.locator('[data-image-toolbar-secondary="crop-presets"]').click(); await secondary.locator('[data-image-toolbar-secondary="cancel"]').click();
      assert.deepEqual((await nodes()).get('toolbar-image'), crop, 'Cancel after reload restores the saved crop, not the manifest original');
      checks.push('A fresh reload restores the complete persisted 16:9 crop and its checked ratio in the reopened UI; Cancel preserves that saved crop and encoded image source');
    }

    await select('toolbar-video'); assert.equal(await image.isVisible(), false, 'Native poster-only VIDEO has no image-only action row before crop');
    await canvasFocus(); await page.keyboard.press('Enter'); await settle();
    assert.equal(await secondary.getAttribute('data-mode'), 'crop'); assert.equal(await image.getAttribute('aria-label'), 'Video');
    for (const action of ['select-area', 'remove-background', 'edit-prompt', 'more']) assert.equal(await image.locator(`[data-image-toolbar-action="${action}"]`).isVisible(), false);
    await capture('toolbar-video-crop'); await secondary.locator('[data-image-toolbar-secondary="cancel"]').click();
    checks.push('Native VIDEO paint crop retains video-only controls using a private poster; actual movie playback/import is explicitly outside this fixture');

    phase = 'native readonly document access';
    assert.deepEqual(await page.evaluate(() => window.__editorQuickToolbarFixture.unexpected), []);
    await page.goto(manifestUrl); const readonlyUrl = new URL(privateUrl); readonlyUrl.searchParams.set('doc', QUICK_TOOLBAR_FIXTURE_DOCUMENT); await page.goto(readonlyUrl.href); await settle();
    assert.equal(await page.locator('body').evaluate(element => element.classList.contains('viewer-mode-readonly')), true);
    for (const value of ['illustration', 'motion']) assert.equal(await root.locator(`[data-toolbar-mode-option="${value}"]`).isDisabled(), true);
    for (const tool of ['move', 'hand']) { await root.locator(`[data-readonly-navigation-tool="${tool}"]`).click(); assert.equal((await state()).activeMoveTool, tool); }
    const request = root.locator('[data-edit-access-request]'); await request.waitFor({ state: 'visible' }); assert.equal(await request.innerText(), 'Ask to edit'); await request.click();
    await eventually(() => request.isDisabled(), value => value, 'Private access request enters pending');
    assert.equal(await page.evaluate(() => window.__editorQuickToolbarFixture.calls.filter(call => call.method === 'POST' && call.path.endsWith('/edit-requests')).length), 1);
    await capture('toolbar-readonly-access-request');
    assert.deepEqual(await page.evaluate(() => window.__editorQuickToolbarFixture.unexpected), []);
    checks.push('Real document-loader viewer permissions preserve Move/Hand, disable Draw/Motion and submit exactly one request to the isolated private transport');

    if (expectReact) {
      phase = 'private editable chooser import';
      await page.goto(manifestUrl);
      await page.evaluate(fileName => {
        for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith('figma-viewer:local-scene:')) {
          try { if (JSON.parse(store.getItem(key))?.fileName === fileName) store.removeItem(key); } catch { /* Preserve unrelated storage. */ }
        }
      }, QUICK_TOOLBAR_FIXTURE_NAME);
      await page.route(uploadAssetUrl, uploadAssetRoute);
      const editableUrl = new URL(privateUrl); editableUrl.searchParams.set('doc', QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT);
      await page.goto(editableUrl.href); await settle(); await file(); await select('toolbar-image');
      assert.equal(await page.locator('body').evaluate(element => element.classList.contains('viewer-mode-readonly')), false);
      const chooseFile = async name => {
        const menu = TOOLBAR_GROUP_CONFIG.shape.menuName, panel = root.locator(`[data-toolbar-menu="${menu}"]`);
        await root.locator(`[data-toolbar-menu-name="${menu}"]`).click(); await panel.waitFor({ state: 'visible' });
        // Passive observations at each propagation boundary distinguish a native
        // capture veto from a typed command rejection; never dispatch a command.
        await panel.locator('[data-toolbar-item-value="image"]').evaluate(item => {
          const service = window.__editorQuickToolbarFixture;
          service.chooserEvents = [];
          const bounds = item.getBoundingClientRect(), style = getComputedStyle(item), menu = item.closest('[data-toolbar-menu]');
          service.chooserGeometry = { item: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, display: style.display, visibility: style.visibility, pointerEvents: style.pointerEvents, inert: !!item.closest('[inert]'), disabled: item.getAttribute('aria-disabled') }, menuZ: menu && getComputedStyle(menu).zIndex, imageZ: document.querySelector('#quick-toolbar-image-actions') && getComputedStyle(document.querySelector('#quick-toolbar-image-actions')).zIndex, hitStack: document.elementsFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2).slice(0, 8).map(node => ({ tag: node.tagName, id: node.id, className: node.getAttribute('class'), action: node.getAttribute('data-image-toolbar-action') })) };
          const describe = node => node instanceof Element ? `${node.tagName.toLowerCase()}#${node.id || ''}[${node.getAttribute('data-toolbar-item-value') || node.getAttribute('data-toolbar-menu') || ''}]` : node === window ? 'window' : 'document';
          const observe = (owner, label, capture) => {
            for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) owner.addEventListener(type, event => {
              if (!item.contains(event.target) && event.target !== item) return;
              service.chooserEvents.push({ at: `${label}:${capture ? 'capture' : 'bubble'}`, type, trusted: event.isTrusted, target: describe(event.target), prevented: event.defaultPrevented, stopped: event.cancelBubble, connected: item.isConnected, menuHidden: item.closest('[data-toolbar-menu]')?.hidden, readonly: document.body.classList.contains('viewer-mode-readonly') });
              if (service.chooserEvents.length > 60) service.chooserEvents.shift();
            }, { capture, passive: true });
          };
          for (const [owner, label] of [[window, 'window'], [document, 'document'], [document.getElementById('editor-quick-toolbar-root'), 'react-root'], [item.closest('#quick-toolbar'), 'toolbar'], [item, 'item']]) if (owner) { observe(owner, label, true); observe(owner, label, false); }
        });
        assert.equal(await panel.locator('[data-toolbar-item-value="image"]').evaluate(item => { const rect = item.getBoundingClientRect(); return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('[data-toolbar-item-value="image"]') === item; }), true, 'The open group menu owns the image item hit target above the selected-image action row');
        if (name === 'private-toolbar-import.png') await capture('toolbar-shape-menu-over-selected-image');
        const [chooser] = await Promise.all([page.waitForEvent('filechooser'), panel.locator('[data-toolbar-item-value="image"]').click({ timeout: 8000 })]);
        await chooser.setFiles({ name, mimeType: 'image/png', buffer: uploadBuffer });
      };
      const beforeImport = await nodes(); await chooseFile('private-toolbar-import.png'); phase = 'private editable placement persistence';
      await eventually(() => root.locator('#quick-tool-hint').innerText(), value => /Click to place the image/.test(value), 'Actual chooser completes native preparation');
      const upload = await page.evaluate(() => window.__editorQuickToolbarFixture.uploads);
      assert.equal(upload.length, 1); assert.deepEqual(upload[0], { path: `/v1/documents/${QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT}/assets`, method: 'POST', field: 'file', name: 'private-toolbar-import.png', type: 'image/png', size: uploadBuffer.length, bytes: [...uploadBuffer] });
      await canvasFocus(); await page.keyboard.press('Shift+1'); await settle();
      const placement = await point(550, 490), world = await page.evaluate(p => window.FigmaViewerRuntime.scenePointFromClient(p.x, p.y), placement);
      await page.mouse.click(placement.x, placement.y); await settle();
      const imported = await eventually(async () => ({ selected: (await state()).selectedId, records: [...(await nodes()).values()] }), value => value.selected && !beforeImport.has(value.selected) && value.records.some(node => node.id === value.selected), 'Chooser result becomes a selected native layer in the actual durable outbox/checkpoint');
      const importedNodes = new Map(imported.records.map(node => [node.id, node])), added = imported.records.filter(node => !beforeImport.has(node.id));
      assert.equal(added.length, 1); const importedNode = added[0]; assert.equal(importedNode.id, imported.selected); assert.equal(importedNode.parentId, 'page-1'); assert.equal(importedNode.type, 'RECTANGLE');
      assert.equal(importedNode.width, 32); assert.equal(importedNode.height, 24);
      assert.ok(Math.abs(importedNode.x - (world.worldX - 16)) < .02); assert.ok(Math.abs(importedNode.y - (world.worldY - 12)) < .02);
      assert.equal(importedNode.fills[0].type, 'IMAGE'); assert.equal(importedNode.fills[0].imageUrl, uploadAssetUrl);
      assert.equal(importedNode.fills[0].originalImageWidth, 32); assert.equal(importedNode.fills[0].originalImageHeight, 24);
      assertQuickToolbarImportedSiblingRecords(beforeImport, importedNodes, importedNode, fixture.pages.find(page => page.id === 'page-1').topLevelIds);
      await capture('toolbar-chooser-image-imported');
      await history(false); await eventually(nodes, value => isDeepStrictEqual(value, beforeImport), 'One import Undo restores the full document');
      await history(true); await eventually(nodes, value => isDeepStrictEqual(value, importedNodes), 'One import Redo restores the full image record');
      const rectBeforeReload = await page.evaluate(id => window.FigmaViewerRuntime.getCollaborationNodeRect(id), importedNode.id);
      await page.reload(); await settle(); await file(); await select(importedNode.id);
      assert.deepEqual(await nodes(), importedNodes, 'Imported node survives actual document reload');
      assert.deepEqual(await page.evaluate(id => window.FigmaViewerRuntime.getCollaborationNodeRect(id), importedNode.id), rectBeforeReload);
      await eventually(() => page.locator('#inspector-body .design-fill-image-chit img').evaluateAll(images => images.map(image => ({ complete: image.complete, width: image.naturalWidth, height: image.naturalHeight }))), images => images.some(image => image.complete && image.width === 32 && image.height === 24), 'Reloaded canonical upload resolves to the actual private PNG');
      await eventually(() => page.evaluate(() => window.__editorQuickToolbarFixture.calls), calls => calls.some(call => call.path.endsWith('/assets/resolve') && call.method === 'POST'), 'Cold reload uses the native document asset resolver');
      await capture('toolbar-chooser-image-reloaded');
      checks.push('A real PNG FileList chooser POSTs exact private multipart bytes to the editable document, inserts one 32×24 IMAGE layer at native pointer geometry, passes full-document durable IndexedDB Undo/Redo, and reloads through canonical asset resolution');

      phase = 'held chooser upload page retirement';
      const beforeHeld = await nodes(); await select('toolbar-image');
      await page.evaluate(() => { window.__editorQuickToolbarFixture.holdUpload = true; });
      await chooseFile('private-toolbar-held.png');
      await eventually(() => page.evaluate(() => window.__editorQuickToolbarFixture.uploads.length), count => count === 1, 'Second private document load holds its actual upload');
      await page.locator('[data-page-id="toolbar-other-page"]').click(); await settle();
      await page.locator('[data-page-id="page-1"]').click(); await settle(); await file(); await select('frame-a');
      const afterPageReturn = await state();
      await page.evaluate(() => window.__editorQuickToolbarFixture.releaseUploads());
      await eventually(() => page.evaluate(() => window.__editorQuickToolbarFixture.completedUploads), count => count === 1, 'Abort-ignoring upload response is released'); await settle();
      const afterLate = await state();
      for (const key of ['pageId', 'selectedId', 'activeTool', 'activeToolbarMode', 'activeShape']) assert.deepEqual(afterLate[key], afterPageReturn[key], `Retired upload cannot change ${key}`);
      assert.deepEqual(await nodes(), beforeHeld, 'Retired upload cannot insert or mutate a node');
      assert.doesNotMatch(await root.locator('#quick-tool-hint').innerText(), /Click to place .*image/, 'Retired upload cannot advertise a new pending placement');
      assert.deepEqual(await page.evaluate(() => window.__editorQuickToolbarFixture.unexpected), []);
      checks.push('An actual held chooser upload completes after Page A→B→A but cannot queue placement, switch tools/selection or mutate persisted records; only the private transport deliberately ignores abort');
    }
  } catch (error) {
    failure = new Error(quickToolbarCaptureError(error, phase), { cause: error }); console.error('Quick Toolbar capture failure', failure.message);
    try { console.error('Quick Toolbar fixture evidence', JSON.stringify({ phase, runtime: await state(), chooserClicks: await page.evaluate(() => window.__editorQuickToolbarFixture?.chooserClicks), chooserEvents: await page.evaluate(() => window.__editorQuickToolbarFixture?.chooserEvents), chooserGeometry: await page.evaluate(() => window.__editorQuickToolbarFixture?.chooserGeometry), access: await page.evaluate(() => window.FigmaViewerSessionAccess), menus: await root.locator('[data-toolbar-menu]').evaluateAll(items => items.map(item => ({ name: item.dataset.toolbarMenu, hidden: item.hidden }))) })); } catch { /* Keep original failure. */ }
    try { if (new URL(page.url()).searchParams.get('doc') === QUICK_TOOLBAR_FIXTURE_EDITABLE_DOCUMENT) console.error('Quick Toolbar durable record evidence', JSON.stringify(await page.evaluate(readQuickToolbarDurableRecords))); } catch { /* Keep original failure. */ }
    try { await shot('quick-toolbar-failure'); } catch { /* Keep original failure. */ }
  } finally {
    const failures = [], clean = async (name, run) => { try { await run(); } catch (error) { const detail = quickToolbarCaptureError(error, name); console.error(detail); failures.push(new Error(detail, { cause: error })); } };
    await clean('cleanup inert manifest', () => page.goto(manifestUrl));
    await clean('cleanup private upload route', () => page.unroute(uploadAssetUrl, uploadAssetRoute));
    await clean('cleanup original storage', () => page.evaluate(({ local, session }) => { localStorage.clear(); sessionStorage.clear(); for (const [key, value] of local) localStorage.setItem(key, value); for (const [key, value] of session) sessionStorage.setItem(key, value); }, storage));
    await clean('cleanup original URL', async () => { await page.goto(originalUrl); await settle(); });
    if (failures.length) failure = new AggregateError([failure, ...failures].filter(Boolean), [failure, ...failures].filter(Boolean).map(error => error.message).join('\n'));
  }
  if (failure) throw failure;
  checks.push('Private Toolbar fixture restores URL and both storage areas; its clipboard/API interception retires with its session marker');
}
