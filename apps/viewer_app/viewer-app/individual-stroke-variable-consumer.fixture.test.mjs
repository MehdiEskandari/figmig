import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { resolveVariableBoundNode } from '../data/variable-consumption.js';
import { createVariableResolver } from '../data/variable-resolver.js';
import {
  appearanceVariableBindingForProperty,
  nodeWithoutAppearanceVariableBindings,
} from '../inspector/appearance-variable-binding-utils.js';
import { createStrokeSectionRenderer } from '../inspector/stroke-section.js';
import { nodeWithStrokeSidePreset } from './stroke-side-preset.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/ae8b445675c94feb971dde348e62011c/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const pageById = new Map(manifest.pages.map((page) => [page.id, page]));
const sourceNode = nodeById.get('4902:4151');
const resolver = createVariableResolver(manifest);
const mappedCollection = resolver.getCollection('3160:6350');
const primitiveCollection = resolver.getCollection('3148:30');
const borderVariable = resolver.getVariable('3160:6468');
const terminalVariable = resolver.getVariable('3150:878');

const STROKE_FIELDS = [
  'BORDER_TOP_WEIGHT',
  'BORDER_RIGHT_WEIGHT',
  'BORDER_BOTTOM_WEIGHT',
  'BORDER_LEFT_WEIGHT',
];

function activeModes(modeId = '3160:8') {
  return new Map([
    [mappedCollection.id, modeId],
    [primitiveCollection.id, '3148:0'],
  ]);
}

function materialize(node, modeId = '3160:8') {
  return resolveVariableBoundNode(node, activeModes(modeId), {
    resolveAlias: (variableId, modes) => resolver.resolveValue(variableId, modes),
  });
}

function sideValues(node) {
  return [
    node.strokeTopWeight,
    node.strokeRightWeight,
    node.strokeBottomWeight,
    node.strokeLeftWeight,
  ];
}

function strokeSideWeights(node) {
  const baseWeight = Number.isFinite(node?.strokeWeight) ? Math.max(node.strokeWeight, 0) : 0;
  const raw = {
    top: node?.strokeTopWeight,
    right: node?.strokeRightWeight,
    bottom: node?.strokeBottomWeight,
    left: node?.strokeLeftWeight,
  };
  const usesIndividual = Object.values(raw).some(Number.isFinite);
  return {
    top: Number.isFinite(raw.top) ? Math.max(raw.top, 0) : baseWeight,
    right: Number.isFinite(raw.right) ? Math.max(raw.right, 0) : baseWeight,
    bottom: Number.isFinite(raw.bottom) ? Math.max(raw.bottom, 0) : baseWeight,
    left: Number.isFinite(raw.left) ? Math.max(raw.left, 0) : baseWeight,
    usesIndividual,
  };
}

function fixtureStrokeRenderer() {
  return createStrokeSectionRenderer({
    state: {},
    utils: { formatMetric: (value) => String(value) },
    escapeHtml: (value) => String(value),
    figmaIconMarkup: (name) => `<i>${name}</i>`,
    designSectionMarkup: (_id, _title, _subtitle, body) => body,
    designControlDataAttrs: ({ property, min }) => (
      `data-design-property="${property}" data-design-min="${min}"`
    ),
    designMenuIsOpen: () => false,
    designFlyoutPosition: () => ({ left: 0, top: 0 }),
    strokeSettingsPopoverPosition: () => ({ left: 0, top: 0 }),
    getFillSectionRenderer: () => ({
      designFillRowMarkup: () => '',
      designFillHeaderActionsMarkup: () => '',
    }),
    strokeSideWeights,
    STROKE_ALIGN_OPTIONS: [{ value: 'INSIDE', label: 'Inside' }],
    STROKE_ENDPOINT_OPTIONS: [],
    STROKE_JOIN_OPTIONS: [],
    STROKE_SIDE_OPTIONS: [],
  });
}

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('real button variant preserves four decoded border bindings through a mode alias', () => {
  assert.ok(sourceNode);
  assert.equal(manifest.sourceFile, "Figma's Variables Design System_Preview (Community).fig");
  assert.equal(sourceNode.pageId, '705:8715');
  assert.equal(pageById.get(sourceNode.pageId)?.name, '🖲  Buttons ');
  assert.equal(sourceNode.parentId, '4902:4120');
  assert.equal(sourceNode.name, 'Icon=None, Type=Secondary');
  assert.equal(sourceNode.type, 'SYMBOL');
  assert.equal(sourceNode.kind, 'VARIANT');
  assert.equal(sourceNode.locked, false);
  assert.equal(sourceNode.visible, true);
  assert.deepEqual(
    sourceNode.variableBindings
      .filter((binding) => STROKE_FIELDS.includes(binding.field))
      .map((binding) => binding.field)
      .sort(),
    STROKE_FIELDS.slice().sort(),
  );
  assert.ok(sourceNode.variableBindings
    .filter((binding) => STROKE_FIELDS.includes(binding.field))
    .every((binding) => binding.value?.aliasId === borderVariable.id));

  assert.equal(borderVariable.name, 'Buttons (Primary & Secondary)/Border Weight/Border-Weight');
  assert.equal(borderVariable.resolvedType, 'FLOAT');
  assert.deepEqual(borderVariable.scopes, ['STROKE_FLOAT']);
  assert.deepEqual(
    borderVariable.values.map((entry) => [entry.modeId, entry.value.aliasId]),
    [
      ['3160:8', terminalVariable.id],
      ['3207:9', terminalVariable.id],
    ],
  );
  assert.deepEqual(
    mappedCollection.modes.map((mode) => [mode.id, mode.name]),
    [
      ['3160:8', 'Light'],
      ['3207:9', 'Dark'],
    ],
  );
  assert.equal(terminalVariable.name, 'Numbers/Sizing/Sizing-2');
  assert.equal(terminalVariable.values[0].value.numberValue, 2);
});

test('both collection modes resolve all four Canvas and Inspector side weights to 2', () => {
  const light = materialize(sourceNode, '3160:8');
  const dark = materialize(sourceNode, '3207:9');

  assert.equal(sourceNode.strokeWeight, 1, 'decoded aggregate remains a stale compatibility scalar');
  assert.deepEqual(sideValues(light), [2, 2, 2, 2]);
  assert.deepEqual(sideValues(dark), [2, 2, 2, 2]);
  assert.deepEqual(light.variableBindings, sourceNode.variableBindings);
  assert.deepEqual(dark.variableBindings, sourceNode.variableBindings);
  assert.deepEqual(
    [light.id, light.parentId, light.pageId, light.x, light.y, light.width, light.height],
    ['4902:4151', '4902:4120', '705:8715', 551, -969, 170, 56],
  );

  const markup = fixtureStrokeRenderer().designStrokeSectionMarkup(light);
  assert.equal((markup.match(/design-field--stroke-side-weight/g) || []).length, 4);
  for (const label of ['Top', 'Right', 'Bottom', 'Left']) {
    assert.match(
      markup,
      new RegExp(`value="2" aria-label="${label} stroke weight"`),
    );
  }
});

test('All, side-only, and Custom presets use resolved 2px values with field-specific binding ownership', () => {
  const resolved = materialize(sourceNode);
  const expectations = {
    ALL: {
      weights: [2, 2, 2, 2],
      bindings: STROKE_FIELDS,
    },
    TOP: {
      weights: [2, 0, 0, 0],
      bindings: ['BORDER_TOP_WEIGHT'],
    },
    RIGHT: {
      weights: [0, 2, 0, 0],
      bindings: ['BORDER_RIGHT_WEIGHT'],
    },
    BOTTOM: {
      weights: [0, 0, 2, 0],
      bindings: ['BORDER_BOTTOM_WEIGHT'],
    },
    LEFT: {
      weights: [0, 0, 0, 2],
      bindings: ['BORDER_LEFT_WEIGHT'],
    },
    CUSTOM: {
      weights: [2, 2, 2, 2],
      bindings: STROKE_FIELDS,
    },
  };
  const unrelatedBindings = sourceNode.variableBindings.filter(
    (binding) => !STROKE_FIELDS.includes(binding.field),
  );
  const render = fixtureStrokeRenderer();
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  try {
    for (const [mode, expectation] of Object.entries(expectations)) {
      const rawPreset = nodeWithStrokeSidePreset(sourceNode, mode, resolved);
      const materializedPreset = materialize(rawPreset);
      assert.equal(rawPreset.strokeWeight, 2, `${mode} must not reuse decoded strokeWeight 1`);
      assert.deepEqual(sideValues(materializedPreset), expectation.weights, mode);
      assert.deepEqual(
        rawPreset.variableBindings
          .filter((binding) => STROKE_FIELDS.includes(binding.field))
          .map((binding) => binding.field)
          .sort(),
        expectation.bindings.slice().sort(),
        mode,
      );
      assert.deepEqual(
        rawPreset.variableBindings.filter((binding) => !STROKE_FIELDS.includes(binding.field)),
        unrelatedBindings,
        `${mode} preserves layout and corner bindings`,
      );
      assert.deepEqual(
        [
          materializedPreset.id,
          materializedPreset.name,
          materializedPreset.parentId,
          materializedPreset.pageId,
          materializedPreset.x,
          materializedPreset.y,
          materializedPreset.width,
          materializedPreset.height,
        ],
        [
          sourceNode.id,
          sourceNode.name,
          sourceNode.parentId,
          sourceNode.pageId,
          sourceNode.x,
          sourceNode.y,
          sourceNode.width,
          sourceNode.height,
        ],
        `${mode} leaves Layers identity and geometry unchanged`,
      );

      const menu = render.designStrokeIndividualPopoverMarkup(
        materializedPreset,
        { left: 1200, right: 1224, top: 400, bottom: 424 },
      );
      assert.match(
        menu,
        new RegExp(`aria-checked="true"[^>]*data-design-value="${mode}"`),
      );
      const section = render.designStrokeSectionMarkup(materializedPreset);
      assert.match(section, /design-field--stroke-weight[\s\S]*?<strong>2<\/strong>/);
      if (mode === 'CUSTOM') {
        assert.equal((section.match(/design-field--stroke-side-weight/g) || []).length, 4);
        for (const label of ['Top', 'Right', 'Bottom', 'Left']) {
          assert.match(
            section,
            new RegExp(`value="2" aria-label="${label} stroke weight"`),
          );
        }
      } else {
        assert.equal((section.match(/design-field--stroke-side-weight/g) || []).length, 0);
      }
    }
  } finally {
    globalThis.window = previousWindow;
  }
  assert.equal(sourceNode.strokeWeight, 1);
  assert.equal(sourceNode.strokeSideMode, undefined);
  assert.deepEqual(sourceNode.variableBindings.length, 10);
});

test('every preset survives undo, redo, reload, and stale ingress without resolver contamination', () => {
  const baseline = JSON.parse(JSON.stringify(sourceNode));
  const resolved = materialize(sourceNode);
  const expectedByMode = {
    ALL: [2, 2, 2, 2],
    TOP: [2, 0, 0, 0],
    RIGHT: [0, 2, 0, 0],
    BOTTOM: [0, 0, 2, 0],
    LEFT: [0, 0, 0, 2],
    CUSTOM: [2, 2, 2, 2],
  };

  for (const [mode, expected] of Object.entries(expectedByMode)) {
    const redoRecord = JSON.parse(JSON.stringify(
      nodeWithStrokeSidePreset(sourceNode, mode, resolved),
    ));
    const undo = materialize(JSON.parse(JSON.stringify(baseline)));
    const redo = materialize(redoRecord);
    const reloaded = materialize(JSON.parse(JSON.stringify(redoRecord)));
    const staleIngress = materialize(JSON.parse(JSON.stringify(baseline)));
    assert.deepEqual(sideValues(undo), [2, 2, 2, 2], `${mode} undo`);
    assert.deepEqual(sideValues(redo), expected, `${mode} redo`);
    assert.deepEqual(sideValues(reloaded), expected, `${mode} reload`);
    assert.deepEqual(sideValues(staleIngress), [2, 2, 2, 2], `${mode} stale ingress`);
    assert.deepEqual(sideValues(materialize(redoRecord)), expected, `${mode} after stale ingress`);
  }
});

test('editing Top detaches only its binding and remains materialized across undo, redo, reload, and stale ingress', () => {
  const baseline = JSON.parse(JSON.stringify(sourceNode));
  const detached = nodeWithoutAppearanceVariableBindings(sourceNode, 'strokeTopWeight');
  const edited = {
    ...detached,
    strokeTopWeight: 3,
  };

  assert.equal(
    appearanceVariableBindingForProperty(sourceNode, 'strokeTopWeight')?.aliasId,
    borderVariable.id,
  );
  assert.equal(
    appearanceVariableBindingForProperty(edited, 'strokeTopWeight'),
    null,
  );
  assert.deepEqual(
    edited.variableBindings
      .filter((binding) => STROKE_FIELDS.includes(binding.field))
      .map((binding) => binding.field)
      .sort(),
    ['BORDER_BOTTOM_WEIGHT', 'BORDER_LEFT_WEIGHT', 'BORDER_RIGHT_WEIGHT'].sort(),
  );
  for (const preservedField of [
    'STACK_SPACING',
    'HEIGHT',
    'RECTANGLE_TOP_LEFT_CORNER_RADIUS',
    'RECTANGLE_TOP_RIGHT_CORNER_RADIUS',
    'RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS',
    'RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS',
  ]) {
    assert.deepEqual(
      edited.variableBindings.find((binding) => binding.field === preservedField),
      sourceNode.variableBindings.find((binding) => binding.field === preservedField),
    );
  }

  const sameFrame = materialize(edited);
  assert.deepEqual(sideValues(sameFrame), [3, 2, 2, 2]);
  assert.deepEqual(
    [sameFrame.id, sameFrame.name, sameFrame.parentId, sameFrame.pageId],
    [sourceNode.id, sourceNode.name, sourceNode.parentId, sourceNode.pageId],
    'the Layers identity and ancestry are unchanged by a paint-only edit',
  );
  assert.deepEqual(
    [sameFrame.x, sameFrame.y, sameFrame.width, sameFrame.height],
    [sourceNode.x, sourceNode.y, sourceNode.width, sourceNode.height],
  );

  const undo = materialize(JSON.parse(JSON.stringify(baseline)));
  const redoRecord = JSON.parse(JSON.stringify(edited));
  const redo = materialize(redoRecord);
  const reloaded = materialize(JSON.parse(JSON.stringify(redoRecord)));
  const staleIngress = materialize(JSON.parse(JSON.stringify(baseline)));
  assert.deepEqual(sideValues(undo), [2, 2, 2, 2]);
  assert.deepEqual(sideValues(redo), [3, 2, 2, 2]);
  assert.deepEqual(sideValues(reloaded), [3, 2, 2, 2]);
  assert.deepEqual(sideValues(staleIngress), [2, 2, 2, 2]);
  assert.deepEqual(sideValues(materialize(redoRecord)), [3, 2, 2, 2]);
  assert.deepEqual(sourceNode.variableBindings, baseline.variableBindings);

  const editedMarkup = fixtureStrokeRenderer().designStrokeSectionMarkup(sameFrame);
  assert.match(editedMarkup, /value="3" aria-label="Top stroke weight"/);
  for (const label of ['Right', 'Bottom', 'Left']) {
    assert.match(
      editedMarkup,
      new RegExp(`value="2" aria-label="${label} stroke weight"`),
    );
  }
});

test('direct side edits use the normal appearance, Canvas, history, realtime, persistence, and restore owners', () => {
  const commitSource = sourceBetween(
    'async function commitNumericScrubValue',
    'function designInlineFieldLiveCommitKind',
  );
  assert.match(commitSource, /const strokeWeightProperty = \[/);
  for (const property of [
    'strokeWeight',
    'strokeTopWeight',
    'strokeRightWeight',
    'strokeBottomWeight',
    'strokeLeftWeight',
  ]) {
    assert.match(commitSource, new RegExp(`'${property}'`));
  }
  assert.match(
    commitSource,
    /strokeWeightProperty[\s\S]*?nodeWithoutAppearanceVariableBindings\(node, property\)/,
  );
  assert.match(
    commitSource,
    /kind: typographyMutationKindForProperty\(property\) \|\| 'appearance'/,
  );

  const renderResolutionSource = sourceBetween(
    'function resolveNodeVariablePaints',
    'function collectPageRenderableNodes',
  );
  assert.match(
    renderResolutionSource,
    /resolveNodeVariableBindings\(node, modeMap\)/,
  );
  const canvasStrokeSource = sourceBetween(
    'function boxStrokeStyle',
    'function hasAuthoredStrokePathGeometry',
  );
  assert.match(canvasStrokeSource, /const weights = strokeSideWeights\(node\)/);
  assert.match(
    canvasStrokeSource,
    /border-width:\$\{sides\[0\]\}px \$\{sides\[1\]\}px \$\{sides\[2\]\}px \$\{sides\[3\]\}px/,
  );

  const interactiveSource = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  assert.match(interactiveSource, /pushLocalHistorySnapshot\(/);
  assert.match(interactiveSource, /syncSelectedNodeFast\(/);
  assert.match(interactiveSource, /scheduleInspectorMutationRefresh\(/);

  const fastSyncSource = sourceBetween(
    'function syncSelectedNodeFast',
    'function clearDerivedNodeCaches',
  );
  assert.match(fastSyncSource, /applyMixedAutoLayoutEntries\(nextEntries,\s*\{/);
  assert.match(fastSyncSource, /clearDerivedNodeCaches\(/);
  assert.match(fastSyncSource, /publishImmediateDocumentPresentation\(/);

  const mixedSyncSource = sourceBetween(
    'function applyMixedAutoLayoutEntries',
    'function syncSelectedNodeFast',
  );
  assert.match(mixedSyncSource, /mirrorNodeMutationBatchToRealtime\(/);

  const commitOwnerSource = sourceBetween(
    'function commitSelectedNodeMutation',
    'function layoutGuideEntriesForNodeWithWorldRect',
  );
  assert.match(commitOwnerSource, /persistLocalScene\(\)/);

  const restoreSource = sourceBetween(
    'function restoreLocalHistorySnapshot',
    'function undoLocalHistory',
  );
  assert.match(restoreSource, /mirrorNodeMutationBatchToRealtime\(/);
  assert.match(restoreSource, /persistLocalScene\(\)/);
  assert.match(restoreSource, /renderSidebarPanel\(\)/);
  assert.match(restoreSource, /renderInspector\(\)/);
  assert.match(restoreSource, /renderCanvas\(false,/);

  const realtimeSource = sourceBetween(
    'function applyRealtimeNodeSnapshot',
    'function applyRealtimeNodeEntry',
  );
  assert.match(realtimeSource, /applyRealtimeAutoLayoutContainerReflows\(/);
  assert.match(realtimeSource, /clearDerivedNodeCaches\(\)/);
  assert.match(realtimeSource, /sceneGraphView = null/);
  assert.doesNotMatch(commitSource, /componentProperty|component-property/);
});

test('preset actions resolve active modes before entering the shared appearance lifecycle', () => {
  const choiceSource = sourceBetween(
    'const choiceNode = commitSelectedNodeMutation',
    'if (\n        choiceNode\n        && state.draftObject?.tool',
  );
  assert.match(
    choiceSource,
    /if \(action === 'set-stroke-sides'\)[\s\S]*?nodeWithStrokeSidePreset\(/,
  );
  assert.match(
    choiceSource,
    /resolveNodeVariableBindings\(node, activeVariableModesForNode\(node\)\)/,
  );
  assert.match(choiceSource, /kind: previewKind/);
  assert.match(
    viewerSource,
    /function commitSelectedNodeMutation\([\s\S]*?updateSelectedNodeInteractive\([\s\S]*?persistLocalScene\(\)/,
  );
  assert.match(
    viewerSource,
    /function applyRealtimeNodeSnapshot\([\s\S]*?clearDerivedNodeCaches\(\)[\s\S]*?sceneGraphView = null/,
  );
});
