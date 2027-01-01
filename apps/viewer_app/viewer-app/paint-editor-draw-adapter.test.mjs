import assert from 'node:assert/strict';
import test from 'node:test';
import { createToolPaintTestHarness as harness } from './paint-editor-tool-test-support.mjs';

const hex = Object.freeze({ kind: 'field', field: 'hex' });

test('installed Draw factory is cold without a host/player and accepts actual illustration route', () => {
  for (const options of [{ ready: false }, { player: true }]) {
    const h = harness(options);assert.equal(h.open(), false);assert.equal(h.calls.publish, 0);
  }
  const h = harness();assert.equal(h.open(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().snapshot.variant.name, 'drawColor');assert.equal(h.ui().ui.tab, 'custom');
  assert.equal(h.ui().snapshot.color.eyedropper, false);
  assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('reselecting Draw Gradient preserves authored type, stops and backing identity after native type commands', () => {
  const h = harness({ catalog: true });assert.equal(h.open(), true);
  assert.equal(h.ui().selectTab('libraries'), true);assert.equal(h.paint().type, 'GRADIENT_LINEAR');
  for (const type of ['GRADIENT_RADIAL', 'GRADIENT_ANGULAR', 'GRADIENT_DIAMOND']) {
    assert.equal(h.ui().execute({ kind: 'paint-type', value: type }), true);
    const before = structuredClone(h.paint()), backing = h.paint();
    assert.equal(h.ui().snapshot.gradient.type, type);
    assert.equal(h.ui().selectTab('libraries'), true);
    assert.equal(h.paint().type, type);
    assert.equal(h.paint(), backing, 'An already-active Gradient tab is a true native no-op');
    assert.deepEqual(h.paint(), before);assert.equal(h.ui().snapshot.gradient.type, type);
  }
  assert.deepEqual(h.calls.reports, []);assert.equal(h.calls.legacy, 0);
});

test('actual backing initialization, solid fields and live pointer terminals preserve separate tool ink', () => {
  const h = harness();assert.equal(h.open(), true);
  assert.equal(h.edit(hex, 'FF2200').accepted, true);assert.equal(h.env.colorHexToken(h.paint().color), 'FF2200');
  assert.equal(h.edit({ kind: 'field', field: 'opacity' }, '37').accepted, true);assert.equal(h.paint().opacity, .37);
  assert.equal(h.ui().begin({ kind: 'alpha' }, 7), true);assert.equal(h.ui().previewPointer(7, .61), true);
  assert.deepEqual(h.ui().finish('pointer-cancel', 7), { status: 'cancelled', accepted: true });assert.equal(h.paint().opacity, .61);
  h.switchTool('brush');assert.equal(h.ui().editorToken, null);assert.equal(h.open(), true);
  assert.equal(h.env.colorHexToken(h.paint().color), 'AABBCC');assert.equal(h.edit(hex, '00FF00').accepted, true);
  h.switchTool('pen');assert.equal(h.open(), true);assert.equal(h.env.colorHexToken(h.paint().color), 'FF2200');
  assert.equal(h.paint().opacity, .61);assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('actual model channels, spectrum, hue and field Escape use native values and retain accepted paint', () => {
  const h = harness();h.open();assert.equal(h.ui().updateUi({ model: 'rgb' }), true);
  assert.equal(h.edit({ kind: 'field', field: 'red' }, '210').accepted, true);assert.equal(h.env.rgbaParts(h.paint().color).r, 210);
  for (const [control, value] of [[{ kind: 'spectrum' }, { x: .5, y: .2 }], [{ kind: 'hue' }, .3]]) {
    assert.equal(h.ui().begin(control, 2), true);assert.equal(h.ui().previewPointer(2, value), true);
    assert.equal(h.ui().finish('pointer-up', 2).accepted, true);
  }
  h.ui().updateUi({ model: 'hex' });assert.equal(h.ui().begin(hex), true);assert.equal(h.ui().setDraft('102030'), true);
  assert.equal(h.ui().finish('escape').accepted, true);assert.equal(h.env.colorHexToken(h.paint().color), '102030');
  assert.deepEqual(h.calls.reports, []);
});

test('native Draw tabs change paint kind, seed persisted gradients, and execute all visible gradient controls', () => {
  const h = harness();h.open();assert.equal(h.ui().selectTab('libraries'), true);
  assert.equal(h.paint().type, 'GRADIENT_LINEAR');assert.equal(h.ui().ui.tab, 'libraries');
  assert.equal(h.ui().execute({ kind: 'gradient-add', position: .4 }), true);
  assert.equal(h.paint().gradientStops.length, 3);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'position' }, '75').accepted, true);
  assert.equal(h.paint().gradientStops[1].position, .75);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'color' }, '00FF00').accepted, true);
  assert.equal(h.edit({ kind: 'gradient-field', stopIndex: 1, field: 'opacity' }, '50').accepted, true);
  for (const command of [{ kind: 'gradient-select', stopIndex: 1 }, { kind: 'gradient-reverse' }, { kind: 'gradient-rotate' },
    { kind: 'paint-type', value: 'GRADIENT_RADIAL' }, { kind: 'gradient-remove', stopIndex: 1 }]) assert.equal(h.ui().execute(command), true, command.kind);
  assert.equal(h.paint().gradientStops.length, 2);h.ui().close();assert.equal(h.open(), true);assert.equal(h.ui().ui.tab, 'libraries');
  assert.equal(h.ui().selectTab('custom'), true);assert.equal(h.paint().type, 'SOLID');assert.deepEqual(h.calls.reports, []);
});

test('nested Custom/field edits keep parent gradient tab and pin the stop on the shared capture', () => {
  const h = harness({ gradient: true });assert.equal(h.open(), true);assert.equal(h.ui().ui.tab, 'libraries');
  assert.equal(h.ui().updateUi({ gradientStopColorOpen: 1 }), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.ui().nestedSnapshot.target.gradientStopIndex, 1);
  assert.equal(h.ui().execute({ kind: 'select-tab', tab: 'custom', gradientStopIndex: 1 }), true);
  assert.equal(h.ui().ui.tab, 'libraries');assert.equal(h.paint().type, 'GRADIENT_LINEAR');
  assert.equal(h.edit({ ...hex, gradientStopIndex: 1 }, 'AABBCC').accepted, true);
  assert.equal(h.env.colorHexToken(h.paint().gradientStops[1].color), 'AABBCC');
  assert.equal(h.ui().nestedSnapshot.color.hex, 'AABBCC');assert.equal(h.ui().ui.tab, 'libraries');
  assert.deepEqual(h.calls.reports, []);
});

test('idle close updates native toolbar and unsupported entrances/commands never mutate backing', () => {
  const h = harness();h.open();const before = structuredClone(h.paint());
  const toolbar = h.calls.toolbar;h.ui().close();assert.equal(h.calls.toolbar, toolbar + 1);h.open();
  for (const command of [{ kind: 'blend', value: 'MULTIPLY' }, { kind: 'media-rotate' }, { kind: 'create-definition' }])
    assert.equal(h.ui().execute(command), false);
  assert.deepEqual(h.paint(), before);
  assert.equal(h.engine.open({ collection: 'fills', index: 0 }), null);assert.deepEqual(h.calls.reports, []);
});

test('real local style IDs and variable definitions remain canonical guarded Draw dependencies', () => {
  const h = harness({ catalog: true });assert.equal(h.open(), true, h.calls.reports.map(String).join('\n'));
  assert.equal(h.edit(hex, '00AA44').accepted, true);assert.equal(h.env.colorHexToken(h.paint().color), '00AA44');
  const style = h.api.nodes[0];assert.equal(h.env.readPaintAuxiliaryVersion('style', style.id, style) !== null, true);
  const next = { ...style };h.api.nodes[0] = next;h.api.styleNodeByRef.set(style.id, next);h.api.nodeById.set(style.id, next);
  h.ui().publish();assert.equal(h.ui().editorToken, null);assert.deepEqual(h.calls.reports, []);
});

test('held EyeDropper accepts only captured tool/actor/permission and keeps later tool ink untouched', async () => {
  const h = harness({ eyedropper: true });h.open();assert.equal(h.ui().snapshot.color.eyedropper, true);
  let result = h.ui().request({ kind: 'eyedropper' });h.calls.samples[0].resolve({ sRGBHex: '#F04189' });
  assert.equal(await result, true);assert.equal(h.env.colorHexToken(h.paint().color), 'F04189');
  result = h.ui().request({ kind: 'eyedropper' });h.switchTool('brush');h.open();
  h.calls.samples[1].resolve({ sRGBHex: '#000000' });assert.equal(await result, false);assert.equal(h.env.colorHexToken(h.paint().color), 'AABBCC');
  result = h.ui().request({ kind: 'eyedropper' });h.changeActor();h.calls.samples[2].resolve({ sRGBHex: '#000000' });assert.equal(await result, false);
  h.open();result = h.ui().request({ kind: 'eyedropper' });h.permission(false);h.calls.samples[3].resolve({ sRGBHex: '#000000' });assert.equal(await result, false);
  assert.deepEqual(h.calls.reports, []);
});

test('page/tool ABA and same-record foreign replacement retire the real typed owner', () => {
  const h = harness();h.open();const original = h.state.drawToolPaints.pen;
  h.api.pageSwitchSettleToken += 2;h.ui().publish();assert.equal(h.ui().editorToken, null);
  h.open();h.api.inspectorAppearanceEpoch += 2;h.ui().publish();assert.equal(h.ui().editorToken, null);
  h.open();h.state.drawToolPaints.pen = { ...original };h.ui().publish();assert.equal(h.ui().editorToken, null);
  assert.deepEqual(h.calls.reports, []);
});

test('existing native Draw writer and repeated normalizing reads preserve authored solid alpha', () => {
  const h = harness();h.env.activeDrawPaint();
  h.env.updateDrawPaint(paint => ({ ...paint, color: '#AABBCC', opacity: .37 }), { skipFlyoutRender: true });
  assert.equal(h.paint().opacity, .37);
  const retained = h.paint();
  for (let read = 0; read < 3; read++) {
    assert.equal(h.env.activeDrawPaint().opacity, .37);assert.equal(h.paint(), retained);
    assert.equal(h.env.activeDrawOpacity(), .37);
  }
  assert.equal(h.open(), true);assert.equal(h.ui().snapshot.color.opacity, .37);
  assert.equal(h.calls.legacy, 0);assert.deepEqual(h.calls.reports, []);
});

test('close publication cannot retire a newer reentrant editor or publish twice for an old token', () => {
  const h = harness();h.open();const old = h.ui().editorToken;
  h.onPublish(() => { h.onPublish(null);h.state.activeDrawTool = 'brush';h.api.inspectorAppearanceEpoch++;assert.equal(h.open(), true); });
  h.ui().close();const replacement = h.ui().editorToken;
  assert.ok(replacement);assert.notEqual(replacement, old);assert.equal(h.ui().snapshot.color.hex, 'AABBCC');
  const count = h.calls.publish;h.engine.close(old, 'retire');
  assert.equal(h.calls.publish, count);assert.equal(h.ui().editorToken, replacement);
  assert.deepEqual(h.calls.reports, []);
});
