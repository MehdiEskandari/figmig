import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const between = (start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from >= 0 && to > from, `${start} source boundary`);
  return source.slice(from, to);
};

function liveField() {
  const attributes = new Map();
  const editor = { value: '15°', dataset: {}, setAttribute: (key, value) => attributes.set(key, value) };
  const strong = { textContent: '15°' };
  const input = { dataset: {} };
  const field = {
    dataset: {},
    querySelector: (selector) => ({ '.design-input strong': strong, '.design-input': input, '.design-inline-editor': editor })[selector],
    querySelectorAll: () => [editor],
  };
  const context = vm.createContext({
    el: { inspectorBody: { querySelectorAll: () => [field] } },
    document: { activeElement: null },
    roundMetric: (value) => Math.round(value * 100) / 100,
    isFigmaNativeLineNode: (node) => node?.nativeToolKind === 'line',
    utils: { formatMetric: String, formatDegrees: (value) => `${value}°` },
    immediateInspectorNumericFields: new Set(['rotation']),
  });
  vm.runInContext(between('function designInspectorRotationValue(', 'function applyInspectorGeometryPreviewValues('), context);
  vm.runInContext(between('function updateDesignPropertyFieldPreview(', 'function designInspectorDisplayRectForPosition('), context);
  const numericSink = between('changedFields.forEach((property) => {', "if (snapshot.kind === 'vector')");
  return {
    context, editor, strong, input, field, attributes,
    publish(node) {
      context.inspectorNode = node;
      context.changedFields = ['rotation'];
      vm.runInContext(numericSink, context);
    },
  };
}

test('live affine resize update, commit and cancel show the same rotation as a full Inspector render', () => {
  const ui = liveField();
  for (const [phase, stored, displayed] of [['update', 165, -165], ['commit', 165, -165], ['cancel', 345, 15]]) {
    ui.publish({ type: 'RECTANGLE', affineTransformOwned: true, rotation: stored });
    assert.equal(ui.editor.value, `${displayed}°`, phase);
    assert.equal(ui.strong.textContent, `${displayed}°`, phase);
    assert.equal(ui.field.dataset.designCurrentValue, String(displayed), phase);
    assert.equal(ui.input.dataset.designCurrentValue, String(displayed), phase);
    assert.equal(ui.attributes.get('aria-valuenow'), String(displayed), phase);
    assert.equal(ui.attributes.get('aria-valuetext'), `${displayed}°`, phase);
  }
});

test('native lines keep their own angle convention and a focused field keeps pending input', () => {
  const ui = liveField();
  ui.publish({ type: 'LINE', nativeToolKind: 'line', rotation: 345 });
  assert.equal(ui.editor.value, '-15°');
  ui.context.document.activeElement = ui.editor;
  ui.editor.value = '12.';
  ui.publish({ type: 'RECTANGLE', rotation: 345 });
  assert.equal(ui.editor.value, '12.');
  assert.equal(ui.attributes.get('aria-valuenow'), '15');
});
