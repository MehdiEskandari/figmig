import test from 'node:test';
import assert from 'node:assert/strict';
import { readPrototypePlayerPresentation, copyPrototypePlayerSnapshot, readPlayerRichNodes,
  readPlayerSemanticTree } from './prototype-player-presentation.js';
import { readPrototypeInlinePreviewPresentation, copyPrototypeInlinePreviewSnapshot } from './prototype-inline-preview-presentation.js';
import { prototypeInlinePreviewGeometry } from './prototype-inline-preview-geometry.js';

function input() {
  return { version: 1, available: true,
    context: { scopeKey: 's', sessionKey: 'session', surface: 'prototype', mode: 'present', embedded: false },
    state: { prototypePlaybackActive: true, prototypePlaybackScaleMode: 'fit', prototypePlaybackAccessibilitySettings: { screenReaders: true } },
    frame: { id: 'one', name: 'Frame', secret: 'record' }, frames: [{ id: 'one' }, { id: 'two' }], frameKey: 'frame-1',
    navigation: { previousEnabled: false, nextEnabled: true }, title: 'Title', identityName: 'Mina',
    filesHref: '/files/', editorHref: '/design/?doc=x', flowCatalogKey: 'flows-1',
    flowModel: { flows: [{ nodeId: 'one', name: 'Flow', active: true }], active: { nodeId: 'one', secret: {} } },
    descriptionNodes: [{ key: 'p', kind: 'p', children: [{ key: 't', kind: 'text', text: 'Text' }] }],
    semanticKey: 'semantic-1', semanticModel: { key: 'article', kind: 'article', role: 'article', name: 'Frame',
      node: { id: 'one', recordOnly: true }, children: [{ key: 'action', kind: 'interaction', role: 'link',
        name: 'Next', href: '#prototype-two', node: { id: 'button' }, actions: [{}], children: [] }] },
    capabilities: { restart: true, exit: true, share: true, comments: true, fullscreen: true, offline: true },
    offline: { phase: 'idle', requestKey: '' }, layout: { footerCenterOffset: 10, commentsWidth: 240 } };
}
function onlyScalars(value) {
  if (value === null || ['string', 'boolean', 'number'].includes(typeof value)) return;
  assert.ok(Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype);
  assert.ok(Object.isFrozen(value)); Object.values(value).forEach(onlyScalars);
}
test('complete Player DTO is detached frozen scalar data; private record/action fields never leave projection', () => {
  const native = input(), before = JSON.stringify(native), result = readPrototypePlayerPresentation(native);
  assert.ok(result); onlyScalars(result); assert.equal(JSON.stringify(native), before);
  assert.equal(result.navigation.count, 2); assert.equal(result.header.identityInitial, 'M');
  assert.equal(result.accessibility.tree.children[0].kind, 'interaction');
  assert.equal('node' in result.accessibility.tree, false); assert.equal('actions' in result.accessibility.tree.children[0], false);
  native.frame.name = 'Foreign'; native.semanticModel.node.id = 'foreign'; native.descriptionNodes[0].children[0].text = 'foreign';
  native.layout.commentsWidth = 99; native.flowModel.flows[0].name = 'foreign';
  assert.equal(result.navigation.frameName, 'Frame'); assert.equal(result.accessibility.tree.nodeId, 'one');
  assert.equal(result.flows.description[0].children[0].text, 'Text'); assert.equal(result.layout.commentsWidth, 240);
  assert.equal(result.flows.entries[0].name, 'Flow');
});
for (const scale of ['fit', 'fill', 'actual', 'width', 'responsive']) test(`native scale mode ${scale} retained`, () => {
  const native = input(); native.state.prototypePlaybackScaleMode = scale;
  assert.equal(readPrototypePlayerPresentation(native).options.scaleMode, scale);
});
test('readonly view availability is explicit and independent of authored edit role', () => {
  const native = input(); native.context.role = 'viewer'; native.editable = false;
  assert.equal(readPrototypePlayerPresentation(native).context.available, true);
  native.available = false; const denied = readPrototypePlayerPresentation(native);
  assert.equal(denied.shared.shareAvailable, false); assert.equal(denied.navigation.nextEnabled, false);
});
test('actual preset labels and navigation geometry policy preserve leading/trailing distinctions', () => {
  const native = input(); native.deviceSettings = { mode: 'PRESET', value: 'phone', preset: { identifier: 'p', deviceName: 'Phone', frameWidth: 390, frameHeight: 844 } };
  native.capabilities.deviceFrame = true;
  const result = readPrototypePlayerPresentation(native);
  assert.equal(result.device.defaultLabel, 'Phone 390×844'); assert.equal(result.device.nextScaleMode, 'fill');
  assert.equal(result.navigation.controlsVisible, true); assert.equal(result.navigation.counterVisible, false);
  assert.equal(result.navigation.leadingDividerVisible, true); assert.equal(result.navigation.trailingDividerVisible, false);
  native.navigation.nextEnabled = false;
  assert.equal(readPrototypePlayerPresentation(native).navigation.controlsVisible, false);
  native.hasFlow = true; assert.equal(readPrototypePlayerPresentation(native).navigation.controlsVisible, true);
  native.context.mode = 'preview'; assert.equal(readPrototypePlayerPresentation(native).device.available, false);
});
test('anonymous deep-link Flow catalog and all seven native accessibility defaults remain scalar', () => {
  const native = input(); native.flowModel = { flows: [], active: null }; native.flowDeepLink = true;
  native.state.prototypePlaybackAccessibilitySettings = {};
  const result = readPrototypePlayerPresentation(native);
  assert.equal(result.flows.anonymousDeepLink, true); assert.equal(result.flows.available, true);
  assert.equal(Object.keys(result.accessibility.settings).length, 7); assert.equal(result.accessibility.settings.autoFollowSpotlight, true);
  assert.equal(result.accessibility.tree, null); assert.equal(result.accessibility.enabled, false);
});
test('rich description preserves complete allowed hierarchy and safe links, never injected HTML', () => {
  const nodes = [{ key: 'ul', kind: 'ul', children: [{ key: 'li', kind: 'li', children: [
    { key: 'a', kind: 'a', href: 'mailto:hello@example.test', children: [{ key: 'b', kind: 'b', children: [{ key: 't', kind: 'text', text: '<b>plain</b>' }] }] },
  ] }] }];
  assert.equal(readPlayerRichNodes(nodes)[0].children[0].children[0].href, 'mailto:hello@example.test');
  nodes[0].children[0].children[0].href = 'javascript:alert(1)';
  assert.equal(readPlayerRichNodes(nodes)[0].children[0].children[0].href, '');
  assert.throws(() => readPlayerRichNodes([{ key: 'script', kind: 'script' }]));
  assert.throws(() => readPlayerRichNodes([{ key: 'x', kind: 'br' }, { key: 'x', kind: 'br' }]));
});
for (const kind of ['article', 'paragraph', 'text', 'image', 'hyperlink', 'interaction']) test(`native semantic ${kind} remains exact`, () => {
  const result = readPlayerSemanticTree({ key: 'k', kind, role: 'link', node: { id: 'private' }, href: 'tel:+123', children: [] });
  assert.equal(result.kind, kind); assert.equal(result.href, 'tel:+123'); assert.equal(result.nodeId, 'private');
});
test('cycles and non-finite/invalid scalar versions fail closed without altering native roots', () => {
  const native = input(); native.semanticModel.children.push(native.semanticModel);
  assert.equal(readPrototypePlayerPresentation(native), null);
  for (const version of [NaN, Infinity, -1, 1.5, '1']) assert.equal(readPrototypePlayerPresentation({ ...input(), version }), null);
  assert.equal(readPrototypePlayerPresentation({ ...input(), layout: { commentsWidth: Infinity } }), null);
  assert.equal(readPrototypePlayerPresentation({ ...input(), context: { scopeKey: '', sessionKey: 's', mode: 'present' } }), null);
});
test('copying an already projected snapshot removes added private roots and rejects corrupted scalar shape', () => {
  const scalar = readPrototypePlayerPresentation(input());
  const copied = copyPrototypePlayerSnapshot({ ...scalar, native: { secret: true }, header: { ...scalar.header, record: {} } });
  onlyScalars(copied); assert.equal('native' in copied, false); assert.equal('record' in copied.header, false);
  assert.equal(copyPrototypePlayerSnapshot({ ...scalar, navigation: { ...scalar.navigation, count: NaN } }), null);
});
test('omitted raw startup intent is explicitly closed and never inferred from Flow IDs or live UI', () => {
  const native = input(); native.flowDeepLink = true;
  native.state.prototypePlaybackFlowSidebarOpen = true; native.state.prototypePlaybackChromeVisible = true;
  const result = readPrototypePlayerPresentation(native);
  assert.deepEqual(result.startupUi, { flowSidebarOpen: false, chromeVisible: false });
  const oldRaw = { ...result }; delete oldRaw.startupUi;
  assert.deepEqual(copyPrototypePlayerSnapshot(oldRaw).startupUi, result.startupUi);
});
for (const flowSidebarOpen of [false, true]) for (const chromeVisible of [false, true]) {
  test(`explicit startup ${flowSidebarOpen}/${chromeVisible} remains detached opening intent`, () => {
    const native = input(); native.startupUi = { flowSidebarOpen, chromeVisible };
    const before = JSON.stringify(native), result = readPrototypePlayerPresentation(native);
    assert.equal(JSON.stringify(native), before); assert.deepEqual(result.startupUi, native.startupUi);
    assert.notEqual(result.startupUi, native.startupUi); assert.ok(Object.isFrozen(result.startupUi));
    const copied = copyPrototypePlayerSnapshot(result); assert.deepEqual(copied.startupUi, result.startupUi);
    assert.notEqual(copied.startupUi, result.startupUi);
    native.startupUi.flowSidebarOpen = !flowSidebarOpen; native.startupUi.chromeVisible = !chromeVisible;
    assert.deepEqual(result.startupUi, { flowSidebarOpen, chromeVisible });
  });
}
for (const startupUi of [undefined, null, [], {}, { flowSidebarOpen: true }, { chromeVisible: false },
  { flowSidebarOpen: 1, chromeVisible: false }, { flowSidebarOpen: false, chromeVisible: 'false' },
  { flowSidebarOpen: false, chromeVisible: false, nodeId: 'one' }]) {
  test(`supplied invalid startup intent ${JSON.stringify(startupUi)} rejects projection and copying`, () => {
    const native = { ...input(), startupUi }, scalar = readPrototypePlayerPresentation(input());
    assert.equal(readPrototypePlayerPresentation(native), null);
    assert.equal(copyPrototypePlayerSnapshot({ ...scalar, startupUi }), null);
  });
}

function previewInput() {
  return { available: true, version: 1, scopeKey: 'scope', openingKey: 'open-1', childKey: 'load-1',
    session: { nodeId: 'frame', pageId: 'page', name: 'Flow', previewHref: 'http://localhost/design/?prototype-flow-session=frame', presentHref: 'http://localhost/proto/?prototype-flow-session=frame' },
    page: { id: 'page', prototypeDeviceValue: 'Presentation' }, frame: { id: 'frame', width: 320, height: 480 }, viewportWidth: 1000, viewportHeight: 800,
    load: { phase: 'ready' }, navigation: { frameId: 'next', previousEnabled: true, nextEnabled: false },
    capabilities: { previous: true, next: true, restart: true, retry: true, present: true, close: true } };
}
test('Preview projects actual native geometry and detached opening/load controls without Window', () => {
  const native = previewInput(); native.session.window = { secret: true };
  const before = JSON.stringify(native), result = readPrototypeInlinePreviewPresentation(native);
  assert.ok(result); onlyScalars(result); assert.equal(JSON.stringify(native), before);
  const geometry = prototypeInlinePreviewGeometry({ page: native.page, frame: native.frame, viewportWidth: 1000, viewportHeight: 800 });
  assert.equal(result.geometry.mode, geometry.mode); assert.equal(result.geometry.dialogWidth, geometry.dialogWidth);
  assert.equal(result.geometry.dialogHeight, geometry.dialogHeight); assert.equal(result.controls.previous, true);
  assert.equal(result.controls.next, false); assert.equal(result.controls.restart, true); assert.equal(result.controls.retry, false);
  native.frame.width = 900; native.session.name = 'foreign'; assert.equal(result.name, 'Flow');
  assert.equal('window' in result, false); assert.equal('session' in result, false);
});
for (const phase of ['idle', 'loading', 'ready', 'error']) test(`Preview load ${phase} keeps restart/retry mutually exclusive`, () => {
  const native = previewInput(); native.load.phase = phase;
  const result = readPrototypeInlinePreviewPresentation(native);
  assert.equal(result.controls.restart, phase === 'ready'); assert.equal(result.controls.retry, phase !== 'ready');
  assert.equal(result.load.phase, phase);
});
test('Preview closed state and exact opening scalar requirements; unsafe routes are denied', () => {
  const closed = readPrototypeInlinePreviewPresentation({ available: false, version: 0 });
  assert.ok(closed); assert.equal(closed.open, false); assert.equal(closed.geometry, null);
  assert.equal(closed.controls.close, false);
  assert.equal(readPrototypeInlinePreviewPresentation({ ...previewInput(), openingKey: '' }), null);
  const unsafe = previewInput(); unsafe.session.previewHref = 'javascript:alert(1)';
  assert.equal(readPrototypeInlinePreviewPresentation(unsafe), null);
  assert.equal(readPrototypeInlinePreviewPresentation({ ...previewInput(), geometry: { mode: 'invented' } }), null);
});
test('Preview snapshot copier never traverses extra native source/iframe roots', () => {
  const result = readPrototypeInlinePreviewPresentation(previewInput());
  const copied = copyPrototypeInlinePreviewSnapshot({ ...result, iframeWindow: { secret: true } });
  onlyScalars(copied); assert.equal('iframeWindow' in copied, false);
  assert.equal(copyPrototypeInlinePreviewSnapshot({ ...result, load: { phase: 'other', message: '' } }), null);
});
for (const [mode,page] of [
  ['custom', { prototypeDeviceValue: 'Custom size', prototypeDeviceWidth: 500, prototypeDeviceHeight: 500, prototypeDeviceOrientation: 'LANDSCAPE' }],
  ['preset', { prototypeDevice: { type: 'PRESET', size: { x: 360, y: 800 }, presetIdentifier: 'GOOGLE_ANDROID_L_GREY', rotation: 'NONE' } }],
]) test(`Preview ${mode} uses complete actual native device/aperture geometry`, () => {
  const native = previewInput(); native.page = { id: 'page', ...page };
  const before = JSON.stringify(native);
  const expected = prototypeInlinePreviewGeometry({ page: native.page, frame: native.frame,
    viewportWidth: native.viewportWidth, viewportHeight: native.viewportHeight });
  const result = readPrototypeInlinePreviewPresentation(native);
  assert.ok(expected); assert.ok(result); assert.equal(result.geometry.mode, mode);
  assert.equal(result.geometry.dialogWidth, expected.dialogWidth); assert.equal(result.geometry.dialogHeight, expected.dialogHeight);
  assert.deepEqual(result.geometry.deviceRect, expected.deviceRect || null);
  assert.deepEqual(result.geometry.contentRect, expected.contentRect || null);
  assert.deepEqual(result.geometry.sourceImageRect, expected.sourceImageRect || null);
  assert.equal(result.geometry.frameHref, expected.frameUrl || ''); assert.equal(JSON.stringify(native), before);
});
