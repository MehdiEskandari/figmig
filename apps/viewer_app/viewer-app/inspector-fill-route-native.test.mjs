import test from 'node:test';
import assert from 'node:assert/strict';
import { installedNative } from './inspector-appearance-native-test-support.mjs';
import { buildMixedInspectorSelectionAggregate } from './mixed-inspector-selection-utils.js';
import { mixedTextSelectionNodes, mixedTextSelectionHeaderMarkup } from './mixed-text-inspector.js';
import { createMixedInspectorUtilitySectionsRenderer } from './mixed-inspector-utility-sections.js';

const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true });
function fixture({ type = 'TEXT', second = [solid('#445566')], scale = false } = {}) {
  const nodes = [[solid('#112233')], second].map((fills, index) => ({
    id: `text-${index}`, type, pageId: 'page', parentId: null, text: `Label ${index}`,
    x: index * 120, y: 0, width: 100, height: 24, fills, strokes: [], effects: [],
  }));
  const entries = nodes.map((record, index) => ({ owner: 'document', sourceId: record.id,
    record, inspectorNode: record, primary: index === 0 }));
  const selection = { entries, primary: entries[0] };
  const env = {
    state: { activeTool: 'move', activeMoveTool: scale ? 'scale' : 'move' },
    childrenById: new Map(), buildMixedInspectorSelectionAggregate,
    mixedTextSelectionNodes, mixedTextSelectionHeaderMarkup, createMixedInspectorUtilitySectionsRenderer,
    isTextDesignSelection: node => node?.type === 'TEXT',
    figmaIconMarkup: () => '', designMenuIsOpen: () => false,
    designSectionMarkup: () => '', sharedSelectionEffectStyle: () => null,
    inspectorMixedEffectsPresentationAction: () => null,
    canCreateBooleanOperation: () => false, selectedDocumentCommandIds: () => [],
    documentSelectionCanWrapInSection: () => false, mixedSelectionFrameHeaderMarkup: () => '',
    inspectorScaleSlotMarkup: installedNative('inspectorScaleSlotMarkup', {}),
    inspectorPositionSlotMarkup: () => '', inspectorLayoutSlotMarkup: () => '', inspectorAppearanceSlotMarkup: () => '',
    inspectorTypographySlotMarkup: installedNative('inspectorTypographySlotMarkup', {}),
    getFillSectionRenderer: () => assert.fail('The mixed Text route must not recreate the replaced native Fill controls'),
    designStrokeSectionMarkup: () => '', designSelectionColorsSectionMarkup: () => '',
    inspectorExportSlotMarkup: () => '',
    inspectorEffectsSlotMarkup: installedNative('inspectorEffectsSlotMarkup', {}),
  };
  env.selectionHeaderSource = null;
  env.selectionHeaderScope = () => ({ pageId: 'page', selectionKey: 'mixed' });
  env.selectionHeaderSlotMarkup = installedNative('selectionHeaderSlotMarkup', env);
  env.inspectorFillSlotMarkup = installedNative('inspectorFillSlotMarkup', env);
  const render = installedNative('designMultiSelectionPanelMarkup', env);
  return { nodes, selection, render: () => render(selection) };
}

for (const [label, second] of [
  ['different colors', [solid('#445566')]],
  ['different paint counts', [solid('#445566'), solid('#778899')]],
  ['different paint kinds', [{ type: 'GRADIENT_LINEAR', stops: [{ position: 0, color: '#123456' }, { position: 1, color: '#654321' }] }]],
]) test(`actual mixed Text panel retains exactly one React Fill island for ${label}`, () => {
  const f = fixture({ second }), before = structuredClone(f.nodes);
  assert.equal(buildMixedInspectorSelectionAggregate(f.selection.entries).__mixedSelectionValues.fills.kind, 'mixed');
  const html = f.render();
  assert.match(html, /data-design-mixed-text-selection="true"/);
  assert.equal([...html.matchAll(/data-inspector-react-slot="fill"/g)].length, 1);
  assert.doesNotMatch(html, /data-design-add="fills"|data-design-paint-editor-open/);
  assert.deepEqual(f.nodes, before, 'Route rendering cannot modify text or authored paints');
});

test('uniform mixed Text and ordinary mixed selection keep the same retained Fill island', () => {
  for (const options of [{ second: [solid('#112233')] }, { type: 'RECTANGLE' }]) {
    const html = fixture(options).render();
    assert.equal([...html.matchAll(/data-inspector-react-slot="fill"/g)].length, 1);
  }
});

test('Scale route does not mount editable Fill controls for a mixed Text selection', () => {
  const html = fixture({ scale: true }).render();
  assert.equal([...html.matchAll(/data-inspector-react-slot="scale"/g)].length, 1);
  assert.doesNotMatch(html, /data-inspector-react-slot="fill"/);
});
