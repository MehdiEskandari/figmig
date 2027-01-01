import test from 'node:test';
import { createInspectorLayoutScalarWriter } from './viewer-app/inspector-layout-native-commands.js';
import { nativeTextResizeMetrics } from './viewer-app/native-text-tool-utils.js';
import assert from 'node:assert/strict';
import { createLayoutTestPresentation, layoutReactApi as api, loadNativeLayoutReference, renderLayoutComponent, renderLayoutSnapshot } from './inspector/inspector-layout-react-test-support.mjs';
const { createLayoutSectionRenderer } = await loadNativeLayoutReference();

const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function owners(nodes) {
  const nodeById = new Map(nodes.map(node => [node.id, node])), childrenById = new Map(), variables = new Map();
  const autoLayoutInfo = node => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node?.layoutMode) ? node : null;
  const sizingForAxis = (node, axis) => node[axis === 'width' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'] || 'HUG';
  const parentForInspector = node => nodeById.get(node.parentId);
  const projector = createLayoutTestPresentation({
    nodeById, childrenById, autoLayoutInfo, sizingForAxis, parentForInspector,
    isAspectRatioLocked: () => false, formatMetric: String,
    variableById: variables, variableCollectionById: variables,
  });
  const native = createLayoutSectionRenderer({
    state: {}, el: {}, nodeById, childrenById, variableById: variables, variableCollectionById: variables,
    utils: { formatMetric: String, clamp: (n, a, b) => Math.min(b, Math.max(a, n)) }, escapeHtml,
    figmaIconMarkup: name => `<svg data-icon="${name}"></svg>`,
    designControlDataAttrs: ({ property, action } = {}) => `${property ? `data-design-property="${property}"` : ''} ${action ? `data-design-action="${action}"` : ''}`,
    designMenuIsOpen: () => false, autoLayoutInfo, parentNodeForInspector: parentForInspector,
    effectiveLayoutSizingModeForAxis: sizingForAxis, normalizedLayoutSizingMode: value => value,
    isAspectRatioLocked: () => false,
    textAutoResizeLabel: value => value === 'WIDTH_AND_HEIGHT' ? 'Auto width' : value === 'HEIGHT' ? 'Auto height' : 'Fixed',
  });
  return { projector, native };
}
const text = (id, options = {}) => ({ id, type: 'TEXT', width: 40.375, height: 20.625, textAutoResize: 'WIDTH_AND_HEIGHT', ...options });
function view(snapshot) {
  return renderLayoutSnapshot(snapshot);
}
function nativeInput(markup, label) {
  const tag = [...markup.matchAll(/<input\b[^>]*>/g)].map(value => value[0]).find(value => value.includes(`aria-label="${label}"`));
  assert.ok(tag, `native input ${label}`);
  return { value: tag.match(/\bvalue="([^"]*)"/)?.[1], current: Number(tag.match(/aria-valuenow="([^"]*)"/)?.[1]) };
}

test('actual Text layout labels, segment class and dimension semantics survive Atomic rendering', () => {
  const node = text('text'), { native, projector } = owners([node]), snapshot = projector.read({ node, route: 'text' });
  const old = native.designTextLayoutSectionMarkup(node), current = view(snapshot);
  for (const markup of [old, current]) {
    assert.match(markup, /design-layout-row-label design-text-layout-label[^>]*>Resizing<\/span>/);
    assert.match(markup, /class="design-layout-segmented design-text-resize-segment"/);
    assert.match(markup, /role="radiogroup" aria-label="Resizing"/);
    assert.match(markup, /design-layout-row-label design-text-layout-dimensions-label[^>]*>Resizing<\/div>/);
  }
  for (const field of snapshot.fields) {
    const input = nativeInput(old, field.label);
    assert.equal(field.editorValue, input.value);
    assert.equal(field.scrubValue, input.current);
  }
});

test('actual text-on-path has a Dimensions group without either Resizing label or segment', () => {
  const node = text('path', { shapeType: 'TEXT_ON_PATH', textOnPath: true, textAutoResize: 'NONE' });
  const { native, projector } = owners([node]), snapshot = projector.read({ node, route: 'text' });
  assert.equal(snapshot.showDimensionLabel, false);
  for (const markup of [native.designTextLayoutSectionMarkup(node), view(snapshot)]) {
    assert.match(markup, /role="group" aria-label="Dimensions"/);
    assert.doesNotMatch(markup, /design-text-layout-label|design-text-layout-dimensions-label|design-text-resize-segment|>Dimensions<|>Resizing</);
  }
});

test('mixed Text children retain native authored editor/scrub scalars and mixed sizing Hug fallback', () => {
  const parent = { id: 'parent', type: 'FRAME', layoutMode: 'HORIZONTAL' };
  const first = text('a', { parentId: parent.id, layoutSizingHorizontal: 'FIXED' });
  const second = text('b', { parentId: parent.id, width: 75.125, layoutSizingHorizontal: 'FILL' });
  const { native, projector } = owners([parent, first, second]), selection = { isMulti: true, entries: [first, second].map(inspectorNode => ({ inspectorNode })) };
  const snapshot = projector.read({ selection, route: 'text-multi' }), old = native.designMultiTextSelectionLayoutSectionMarkup(selection);
  const width = snapshot.fields.find(field => field.id === 'width'), height = snapshot.fields.find(field => field.id === 'height');
  assert.equal(width.value, null);
  assert.equal(width.display, 'Mixed');
  assert.equal(width.compactMode, 'Hug');
  assert.equal(width.editorValue, nativeInput(old, width.label).value);
  assert.equal(width.editorValue, '40.375');
  assert.equal(width.scrubValue, nativeInput(old, width.label).current);
  assert.equal(width.scrubbable, true);
  assert.equal(height.editorValue, nativeInput(old, height.label).value);
  assert.equal(height.editorValue, '21', 'shared numeric dimensions keep the native rounded editor');
  assert.match(view(snapshot), /design-text-layout-dimensions-label/);
});

test('nonchild mixed Text keeps Mixed entry and shared resize-mode labels rather than primary-only Hug', () => {
  const first = text('a'), second = text('b', { width: 75.125, textAutoResize: 'NONE' });
  const { native, projector } = owners([first, second]), selection = { isMulti: true, entries: [first, second].map(inspectorNode => ({ inspectorNode })) };
  const snapshot = projector.read({ selection, route: 'text-multi' }), old = native.designMultiTextSelectionLayoutSectionMarkup(selection);
  const width = snapshot.fields.find(field => field.id === 'width');
  assert.equal(width.editorValue, nativeInput(old, width.label).value);
  assert.equal(width.editorValue, 'Mixed');
  assert.equal(width.scrubValue, nativeInput(old, width.label).current);
  assert.equal(width.scrubbable, true);
  assert.equal(snapshot.fields.every(field => field.compactMode === ''), true);
  for (const markup of [old, view(snapshot)]) assert.match(markup, /design-layout-field--mixed-text-dimension/);
});

test('single Text child distinguishes rounded entry from authored scrub value exactly as native', () => {
  const parent = { id: 'parent', type: 'FRAME', layoutMode: 'HORIZONTAL' }, node = text('a', { parentId: parent.id });
  const { native, projector } = owners([parent, node]), snapshot = projector.read({ node, route: 'text' });
  const old = native.designTextLayoutSectionMarkup(node);
  for (const field of snapshot.fields) {
    assert.equal(field.editorValue, nativeInput(old, field.label).value);
    assert.equal(field.scrubValue, nativeInput(old, field.label).current);
  }
});

test('fixed text exposes direct width and height inputs with unrounded editable values', () => {
  const node = text('nav', { textAutoResize: 'NONE', width: 300, height: 76.25 });
  const { projector } = owners([node]);
  const snapshot = projector.read({ node, route: 'text' });
  assert.equal(snapshot.textResize.find(option => option.selected).value, 'Fixed size');
  const current = view(snapshot);
  for (const field of snapshot.fields) {
    assert.equal(field.editable, true);
    assert.equal(field.persistent, true);
    assert.equal(field.scrubbable, true);
    assert.equal(nativeInput(current, field.label).value, String(node[field.id]));
  }
  const auto = projector.read({ node: { ...node, textAutoResize: 'HEIGHT' }, route: 'text' });
  assert.deepEqual(auto.fields.map(field => field.persistent), [true, false]);
  assert.equal(auto.fields[1].compactMode, 'Hug');
});

test('typing dimensions honors each text resize mode and reversing a scrub restores the original box', () => {
  const sources = ['NONE', 'HEIGHT', 'WIDTH_AND_HEIGHT'].map((mode, index) => text(String(index), {
    textAutoResize: mode, width: 100, height: 24, text: 'abcd efgh', localWidth: 100, localHeight: 24,
  }));
  let records = sources;
  const write = createInspectorLayoutScalarWriter({
    readSelection: () => ({ node: records[0], selection: { entries: records, isMulti: true } }),
    numericValue: (record, property, value) => ({ ...record, [property]: value }),
    autoSizeText: (_source, next) => {
      const metrics = nativeTextResizeMetrics({ ...next, mode: next.textAutoResize, fontSize: 16,
        lineHeightPx: 24, measureLine: line => line.length * 10 });
      return { ...next, height: metrics.height, localHeight: metrics.height };
    },
    isNativeTool: () => false, requiresReflow: () => true, directReflow: () => false,
    isPadding: () => false, format: String,
    commitSelection: (_selection, mutate) => { records = records.map(mutate); return true; },
  });
  const scrub = { target: { kind: 'property', property: 'width' } };
  const lifecycle = { isCurrent: () => true };
  for (const width of [55, 45]) {
    assert.equal(write(scrub, width, lifecycle), true);
    assert.deepEqual(records.map(node => node.localWidth), [width, width, width]);
    assert.deepEqual(records.map(node => node.height), [24, 48, 48]);
    assert.deepEqual(records.map(node => node.textAutoResize), ['NONE', 'HEIGHT', 'HEIGHT']);
  }
  assert.equal(write(scrub, 100, lifecycle), true);
  assert.deepEqual(records, sources);
  assert.equal(write({ target: { kind: 'property', property: 'height' } }, 60, lifecycle), true);
  assert.ok(records.every(node => node.height === 60 && node.localHeight === 60 && node.textAutoResize === 'NONE'));
});

test('auto-width first digit retains the original input position through its mode transition', () => {
  const node = text('label');
  const { projector } = owners([node]);
  const before = projector.read({ node, route: 'text' });
  const snapshot = projector.read({ node: { ...node, textAutoResize: 'HEIGHT', width: 3 }, route: 'text' });
  const edit = { field: before.fields[0], draft: '3', dirty: true, explicit: true, value: 3 };
  const editing = renderLayoutComponent(api.InspectorLayoutBody, { snapshot, enabled: true }, { snapshot, edit });
  assert.match(editing, /design-layout-field--text-dimension[^"]*is-inline-editing[^"]*" data-inspector-layout-field="width"/);
  assert.match(view(snapshot), /design-layout-field--persistent-editor[^"]*" data-inspector-layout-field="width"/);
});
