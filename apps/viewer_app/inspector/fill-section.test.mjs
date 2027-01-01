import { existsSync as hasFixture } from 'node:fs';
const missingFixture = !hasFixture(new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url)) && 'Optional local design not imported';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  createFillSectionRenderer,
  frameSupportsBackgroundVisibleInExports,
  fillReorderDestinationSourceIndex,
} from './fill-section.js';
import { createFillSectionTestRenderer } from '../viewer-app/inspector-fill-test-renderer.mjs';
import { buildMixedInspectorSelectionAggregate } from '../viewer-app/mixed-inspector-selection-utils.js';
import { viewerFunctionSource } from '../viewer-app/viewer-function-test-support.mjs';
import * as utils from '../core/utils.js';

const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');
const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const assetDataSource = fs.readFileSync(new URL('../viewer-app/assets-data.js', import.meta.url), 'utf8');
const stateSource = fs.readFileSync(new URL('../state/create-state.js', import.meta.url), 'utf8');

function renderer(overrides = {}) {
  const deps = {
    state: {},
    utils: { clamp: (value, min, max) => Math.min(Math.max(value, min), max) },
    escapeHtml: (value) => String(value),
    figmaIconMarkup: (name) => `<i>${name}</i>`,
    designMenuIsOpen: () => false,
    designSectionMarkup: (_id, _title, _subtitle, body) => body,
    paintDisplayColor: (paint, fallback) => paint?.color || fallback,
    paintPreviewBackground: (_paint, color) => color,
    assetPreviewUrlForPaint: () => '',
    designVariableNameForColor: () => '',
    designVariableNameForPaint: () => '',
    designVariableInspectorLabel: (value) => value,
    colorHexToken: () => 'FFFFFF',
    paintKindLabel: (paint) => paint?.type === 'GRADIENT_LINEAR' ? 'Linear gradient' : 'Paint',
    selectedId: () => 'selected',
    ...overrides,
  };
  return { ...createFillSectionRenderer(deps), ...createFillSectionTestRenderer(deps) };
}

function opacityControl(markup) {
  return markup.match(/<(?:button|label)\s+class="design-fill-opacity-scrub[\s\S]*?<\/(?:button|label)>/)?.[0] || '';
}

test('ordinary mixed Fill never presents the primary paint or linked style as shared', () => {
  const entries = [
    { inspectorNode: { type: 'VECTOR', fills: [{ type: 'SOLID', color: '#123456' }], fillStyleName: 'Primary style' } },
    { inspectorNode: { type: 'RECTANGLE', fills: [{ type: 'SOLID', color: '#ABCDEF' }] } },
  ];
  const aggregate = buildMixedInspectorSelectionAggregate(entries);
  const markup = renderer().renderSection(aggregate);
  assert.match(markup, /Click \+ to replace mixed content/);
  assert.doesNotMatch(markup, /Primary style|123456|ABCDEF|data-inspector-fill-field="hex"/);
  assert.deepEqual(aggregate.fills, entries[0].inspectorNode.fills, 'the internal edit template is retained');
});

function replacementHarness(records, overrides = {}) {
  const events = [];
  let current = structuredClone(records);
  const selection = { isMulti: true, entries: records.map((record) => ({ inspectorNode: record })) };
  const dependencies = {
    buildMixedInspectorSelectionAggregate,
    viewerSessionAllowsMutation: () => true,
    paintInspectorPresentationUpdate: () => ({ interactionId: 'mixed-fill-test', phase: 'update' }),
    beginMixedPaintInspectorPresentationPreview: (_selection, _presentation, options) => events.push(['begin', options]),
    nodeWithDetachedPaintStyle: (node, collection, paints) => {
      const copy = { ...node, [collection]: paints };
      delete copy.fillStyleRef;
      delete copy.fillStyleName;
      return copy;
    },
    commitSelectedNodeMutation: (mutator, _target, options) => {
      events.push(['mutation', options]);
      current = current.map(mutator);
      return current[0];
    },
    finishPaintInspectorPresentationInteraction: (...args) => events.push(['finish', ...args]),
    renderInspectorForDiscreteLiveMutation: () => events.push(['inspector']),
    scheduleInspectorMutationRefresh: (options) => events.push(['draw', options]),
    scheduleInspectorMutationPreviewRelease: () => events.push(['release']),
    setActiveColorEditor: (...args) => events.push(['picker', ...args]),
    ...overrides,
  };
  const start = viewerSource.indexOf('function replaceMixedSelectionFills(');
  const end = viewerSource.indexOf('function addPaintLayer(', start);
  assert.ok(start >= 0 && end > start);
  const run = new Function(...Object.keys(dependencies), `return (${viewerSource.slice(start, end).trim()});`)(...Object.values(dependencies));
  return { events, selection, run, records: () => current };
}

test('mixed Fill replacement commits one shared stack, preserves other fields and reconciles before opening the picker', () => {
  const original = [
    { id: 'a', width: 80, fills: [{ type: 'SOLID', color: '#fff' }], strokes: [{ type: 'SOLID', color: '#000' }], fillStyleRef: { nodeId: 'style' }, fillStyleName: 'Style' },
    { id: 'b', width: 100, fills: [{ type: 'GRADIENT_LINEAR', stops: [] }, { type: 'SOLID', color: '#f00' }] },
    { id: 'c', width: 120, fills: [] },
  ];
  const copy = structuredClone(original);
  const h = replacementHarness(original);
  assert.equal(h.run(h.selection), true);
  assert.deepEqual(original, copy);
  assert.deepEqual(h.records().map((node) => node.fills.length), [1, 1, 1]);
  assert.deepEqual(h.records().map((node) => node.fills), Array(3).fill(h.records()[0].fills));
  assert.notEqual(h.records()[0].fills, h.records()[1].fills, 'paint records are not shared by reference');
  assert.deepEqual(h.records().map(({ fills, fillStyleRef, fillStyleName, ...rest }) => rest), original.map(({ fills, fillStyleRef, fillStyleName, ...rest }) => rest));
  assert.ok(h.records().every((node) => !node.fillStyleRef && !node.fillStyleName));
  assert.deepEqual(h.events.map(([type]) => type), ['begin', 'mutation', 'finish', 'inspector', 'draw', 'release', 'picker']);
  assert.equal(h.events[0][1].source, 'inspector-selection-paints');
  assert.equal(h.events[1][1].source, 'inspector-selection-paints');
  assert.equal(h.events[1][1].historyLabel, 'replace mixed fills');
  assert.equal(h.events[1][1].interactionId, 'mixed-fill-test');
  assert.equal(h.events[1][1].persist, false);
  assert.deepEqual(h.events[2], ['finish', 'fills', 0, 'commit']);
  assert.deepEqual(h.events.at(-1), ['picker', 'fills', 0]);
});

test('shared and single Fill selections retain the existing append command', () => {
  const h = replacementHarness([{ fills: [] }, { fills: [] }]);
  assert.equal(h.run(h.selection), false);
  assert.equal(h.run({ ...h.selection, isMulti: false }), false);
  assert.deepEqual(h.events, []);
});

test('mixed Fill replacement cannot mutate a locked, read-only, or expired presentation selection', () => {
  const records = [{ fills: [] }, { fills: [{ type: 'SOLID', color: '#fff' }] }];
  for (const reason of ['locked', 'read-only', 'expired']) {
    const h = replacementHarness(records, reason === 'read-only'
      ? { viewerSessionAllowsMutation: () => false }
      : reason === 'expired' ? { paintInspectorPresentationUpdate: () => null } : {});
    if (reason === 'locked') h.selection.entries[1].locked = true;
    assert.equal(h.run(h.selection), true, `${reason} must not fall through to append`);
    assert.deepEqual(h.events, []);
    assert.deepEqual(h.records(), records);
  }
});

test('mixed paint publications paint every selected owner and retain the canvas while a batch is unavailable', () => {
  const start = viewerSource.indexOf("immediateLocalPresentation.subscribe('canvas',");
  const end = viewerSource.indexOf("immediateLocalPresentation.subscribe('selection',", start);
  assert.ok(start >= 0 && end > start);
  for (const owner of ['document', 'local']) {
    for (const ready of [true, false]) {
      const events = [];
      let present;
      const dependencies = {
        immediateLocalPresentation: { subscribe: (_surface, callback) => { present = callback; } },
        committedLocalScenePaintIds: new Set(),
        localScenePaintPreviewIds: new Set(),
        syncLocalObjectsDom: (ids) => { events.push(['local', ids]); return true; },
        syncInspectorDimensionPreviewSceneBounds: () => events.push(['bounds']),
        renderRealtimeIngressPreviewLayer: (snapshot) => { events.push(['batch', snapshot]); return ready; },
        renderCanvas: (full, options) => events.push(['canonical', full, options]),
        document: { querySelector: () => { throw Error('mixed paints reached the primary-only preview'); } },
      };
      new Function(...Object.keys(dependencies), viewerSource.slice(start, end))(...Object.values(dependencies));
      const snapshot = {
        owner, source: 'inspector-selection-paints', kind: 'appearance',
        derived: { presentationEntries: [
          { owner: 'document', targetId: 'a' }, { owner: 'document', targetId: 'b' },
          { owner: 'document', targetId: 'c' }, { owner: 'local', targetId: 'd' },
        ] },
      };
      assert.equal(present(snapshot), true);
      assert.deepEqual(events.map(([kind]) => kind), ready
        ? ['local', 'bounds', 'batch'] : ['local', 'bounds', 'batch', 'canonical']);
      assert.deepEqual(events[0][1], ['d']);
      assert.equal(events[2][1], snapshot, 'the complete publication reaches one ordered painter');
      if (!ready) {
        assert.equal(events[3][1], false);
        assert.equal(events[3][2].skipInspector, true);
        assert.equal(events[3][2].preserveCurrentCanvasOnPendingRaster, true);
      }
    }
  }
});

test('history closes color suggestions before compact document or local records replace their paint slot', () => {
  const start = viewerSource.indexOf('function restoreLocalHistorySnapshot(');
  const end = viewerSource.indexOf('function undoLocalHistory(', start);
  assert.ok(start >= 0 && end > start);
  for (const kind of ['document-node-changes', 'local-objects']) {
    let suggestionsOpen = true;
    let restored = false;
    let transitionAllowed = true;
    let frameCancellations = 0;
    const state = {};
    const restore = (snapshot) => {
      assert.equal(suggestionsOpen, false, 'the old input must not retain its suggestion popup');
      assert.equal(snapshot.kind, kind);
      restored = true;
      return true;
    };
    const dependencies = {
      state,
      cancelInspectorSessionsBeforeTransition: () => transitionAllowed,
      window: { FigmigEditorUI: { cancelInspectorFrameInteractions: () => { frameCancellations += 1; } } },
      clearPaintMutationRefresh: () => {},
      closeFillHexAutocomplete: () => { suggestionsOpen = false; },
      endPaintMutationPreview: () => {},
      endInspectorMutationPreview: () => {},
      restoreDocumentNodeChangesHistorySnapshot: restore,
      restoreLocalObjectsHistorySnapshot: restore,
    };
    const run = new Function(...Object.keys(dependencies), `return (${viewerSource.slice(start, end).trim()});`)(...Object.values(dependencies));
    assert.equal(run(null), false);
    assert.equal(suggestionsOpen, true, 'an absent history entry is a no-op');
    transitionAllowed = false;
    assert.equal(run({ kind }), false, 'an unresolved Inspector session denies history replacement');
    assert.equal(suggestionsOpen, true);
    assert.equal(restored, false);
    assert.equal(frameCancellations, 0);
    transitionAllowed = true;
    assert.equal(run({ kind }), true);
    assert.equal(restored, true);
    assert.equal(frameCancellations, 1);
    assert.equal(state.documentNodePreview, null);
  }
});

test('Fill header opens the shared styles and variables picker instead of a native create-style prompt', () => {
  const markup = renderer().designFillHeaderActionsMarkup('fills', 'fill');

  assert.match(markup, /aria-label="Fill, Apply styles and variables"/);
  assert.match(markup, /data-design-menu-trigger="paint-apply-styles-fills"/);
  assert.match(markup, /aria-haspopup="dialog"/);
  assert.doesNotMatch(markup, /data-design-create-style/);
});

test('linked Fill style uses Figma consumed-style presentation and removes the whole binding atomically', () => {
  const markup = renderer({
    designSectionMarkup: (_id, _title, _subtitle, body, _actions, options = {}) => (
      `<section class="${options.className || ''}">${body}</section>`
    ),
  }).renderSection({
    id: '38:2686',
    fillStyleRef: { nodeId: '5:3624' },
    fillStyleName: 'System Background/Light/Primary',
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
  });

  assert.match(markup, /design-fill-section--consumed-style/);
  assert.match(markup, /aria-label="System Background\/Light\/Primary"/);
  assert.match(markup, /data-inspector-fill-action="open-library"/);
  assert.match(markup, /class="design-fill-consumed-style-swatch"/);
  assert.match(markup, /aria-label="Remove"[^>]*data-inspector-fill-action="remove-style"/);
  assert.doesNotMatch(markup, /aria-label="Add fill"|data-inspector-fill-field="hex"|data-inspector-fill-reorder/);

  assert.match(
    viewerSource,
    /function removeSelectedPaintStyle\(collection = 'fills'\)[\s\S]*nodeWithDetachedPaintStyle\(node, paintCollection, \[\]\)[\s\S]*historyLabel: `remove \$\{paintCollection === 'strokes' \? 'stroke' : 'fill'\} style`/,
  );
  assert.match(
    viewerSource,
    /data-design-paint-style-remove[\s\S]*removeSelectedPaintStyle\(paintStyleRemove\.dataset\.designPaintStyleRemove \|\| 'fills'\)/,
  );
  assert.match(viewerCss, /\.design-fill-consumed-style-swatch\s*\{[^}]*width:\s*16px;[^}]*height:\s*16px;[^}]*border-radius:\s*50%;/s);
});

test('unresolved Fill style identity fails closed to editable materialized paints', () => {
  const markup = renderer().renderSection({
    id: 'unresolved-style',
    fillStyleRef: { nodeId: 'missing' },
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
  });

  assert.match(markup, /data-inspector-fill-field="hex"/);
  assert.match(markup, /data-inspector-fill-reorder="true"/);
  assert.doesNotMatch(markup, /design-fill-section--consumed-style/);
});

test('Fill rows mirror the top-first visual stack while retaining source mutation indices', () => {
  const markup = renderer({ assetPreviewUrlForPaint: () => '/image.png' }).renderSection({
    id: '23:3133', type: 'RECTANGLE', fills: [
      { type: 'SOLID', color: '#fff', opacity: 1 },
      { type: 'IMAGE', imageRef: 'fixture-image', opacity: 1 },
    ],
  });
  const imageIndex = markup.indexOf('design-fill-value-type">Image');
  const solidIndex = markup.indexOf('data-inspector-fill-field="hex"');
  assert.ok(imageIndex >= 0 && solidIndex > imageIndex);
  assert.deepEqual([...markup.matchAll(/data-inspector-fill-index="(\d+)"/g)].map(match => Number(match[1])), [1, 0]);
});

test('top-first Fill dragging converts the visual destination back to source stack order', () => {
  const displaySourceIndices = [2, 1, 0];

  assert.equal(
    fillReorderDestinationSourceIndex(displaySourceIndices, 2, 0, 'after'),
    0,
  );
  assert.equal(
    fillReorderDestinationSourceIndex(displaySourceIndices, 0, 2, 'before'),
    2,
  );
  assert.equal(
    fillReorderDestinationSourceIndex(displaySourceIndices, 1, 1, 'before'),
    null,
  );
});

test('adding a Fill appends the new top paint and preserves the immediate preview owner', () => {
  const addPaintLayer = viewerSource.slice(
    viewerSource.indexOf('function addPaintLayer('),
    viewerSource.indexOf('function addEffectLayer(', viewerSource.indexOf('function addPaintLayer(')),
  );
  const refreshAfterNodeMutation = viewerSource.slice(
    viewerSource.indexOf('function refreshAfterNodeMutation('),
    viewerSource.indexOf('function updateNodeById(', viewerSource.indexOf('function refreshAfterNodeMutation(')),
  );
  const commitSelectedNodeMutation = viewerSource.slice(
    viewerSource.indexOf('function commitSelectedNodeMutation('),
    viewerSource.indexOf('function layoutGuideEntriesForNodeWithWorldRect(', viewerSource.indexOf('function commitSelectedNodeMutation(')),
  );

  assert.match(addPaintLayer, /beginPaintMutationPreview\(collection, readPaintCollection\(selected, collection\)\.length\)/);
  assert.match(addPaintLayer, /paints\.push\(nextPaint\)/);
  assert.doesNotMatch(addPaintLayer, /paints\.unshift\(nextPaint\)/);
  assert.match(addPaintLayer, /commitSelectedNodeMutation\([\s\S]*preserveCurrentCanvasOnPendingRaster:\s*collection === 'fills'/);
  assert.match(addPaintLayer, /renderInteractivePaintPreviewLayer\(\)[\s\S]*schedulePaintMutationPreviewRelease\(\)/);
  assert.match(refreshAfterNodeMutation, /renderCanvas\(false,\s*\{[\s\S]*preserveCurrentCanvasOnPendingRaster:/);
  assert.match(commitSelectedNodeMutation, /const nextNode = updateSelectedNode\([\s\S]*if \(nextNode\)\s*\{\s*persistLocalScene\(\)/);
});

test('single-selection paint opacity keeps its continuous scrub carrier', () => {
  const markup = renderer().designFillRowMarkup(
    { type: 'SOLID', color: '#fff', opacity: 0.5 },
    0,
    'fills',
    { node: { id: 'single' } },
  );
  const opacity = opacityControl(markup);

  assert.match(opacity, /class="design-fill-opacity-scrub is-scrubbable"/);
  assert.match(opacity, /aria-label="Opacity"/);
  assert.match(opacity, /data-design-action="paint-opacity"/);
  assert.match(opacity, /data-design-step="0.004"/);
  assert.match(opacity, /data-design-current-value="0.5"/);
  assert.match(opacity, /class="design-fill-opacity-input"/);
  assert.match(opacity, /data-design-fill-opacity-input="true"/);
  assert.match(opacity, /value="50"/);
  assert.match(opacity, /class="design-fill-opacity-handle"/);
  assert.doesNotMatch(opacity, /data-design-paint-editor-open/);
});

test('Fill visibility uses the Figma checkbox semantics and paint-specific icons', () => {
  const visibleMarkup = renderer().designFillRowMarkup(
    { type: 'SOLID', color: '#fff', opacity: 0.5 },
    0,
    'fills',
    { node: { id: 'visible' } },
  );
  const hiddenMarkup = renderer().designFillRowMarkup(
    { type: 'SOLID', color: '#fff', opacity: 0.5, visible: false },
    0,
    'fills',
    { node: { id: 'hidden' } },
  );

  assert.match(visibleMarkup, /title="Toggle visibility"/);
  assert.match(visibleMarkup, /aria-label="Toggle visibility"/);
  assert.match(visibleMarkup, /role="checkbox"/);
  assert.match(visibleMarkup, /aria-checked="true"/);
  assert.match(visibleMarkup, /<i>paintEye<\/i>/);
  assert.match(hiddenMarkup, /class="design-fill-row is-hidden/);
  assert.match(hiddenMarkup, /aria-checked="false"/);
  assert.match(hiddenMarkup, /<i>paintEyeDisabled<\/i>/);
});

test('mixed paint opacity opens the typed paint editor without entering scrub preview', () => {
  const markup = renderer().designFillRowMarkup(
    { type: 'SOLID', color: '#fff', opacity: 1 },
    2,
    'strokes',
    { node: { id: '__mixed__', __mixedSelection: true } },
  );
  const opacity = opacityControl(markup);

  assert.match(opacity, /class="design-fill-opacity-scrub"/);
  assert.doesNotMatch(opacity, /is-scrubbable/);
  assert.doesNotMatch(opacity, /data-design-action="paint-opacity"/);
  assert.doesNotMatch(opacity, /data-design-current-value/);
  assert.match(opacity, /data-design-paint-editor-open="true"/);
  assert.match(opacity, /data-design-collection="strokes"/);
  assert.match(opacity, /data-design-index="2"/);
});

test('mixed Fill omits the single-layer Show in exports row', () => {
  const markup = renderer().renderSection({
    id: '__mixed__',
    __mixedSelection: true,
    __mixedSelectionValues: { fills: { kind: 'shared', compatible: true } },
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
  });

  assert.doesNotMatch(markup, /Show in exports/);
  assert.doesNotMatch(markup, /data-design-fill-export/);
});

test('mixed text Fill uses the replacement helper without borrowing a primary paint row', () => {
  const node = { id: 'mixed', __mixedSelection: true, __mixedSelectionValues: { fills: { kind: 'mixed', compatible: true } } };
  const r = renderer(), markup = r.renderSection(node);
  assert.match(markup, /data-design-section="fill"/);
  assert.match(markup, /data-inspector-fill-action="disclosure"/);
  assert.match(markup, /aria-label="Style"/);
  assert.match(markup, /aria-label="Add fill"/);
  assert.match(markup, /Click \+ to replace mixed content/);
  assert.doesNotMatch(markup, /class="design-fill-row/);
  assert.equal(r.readSection(node).disclosure.fixedOpen, false);
  assert.equal(r.readSection(node).disclosure.defaultOpen, true);
});

test('text Fill omits Show in exports while retaining its paint row', () => {
  const markup = renderer().renderSection({
    id: 'text',
    type: 'TEXT',
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
  });

  assert.match(markup, /class="design-fill-row/);
  assert.doesNotMatch(markup, /Show in exports/);
  assert.doesNotMatch(markup, /data-design-fill-export/);
});

test('empty line Fill stays collapsed without help or export controls', () => {
  const node = { id: 'line', type: 'LINE', fills: [] }, r = renderer();
  const markup = r.renderSection(node);
  assert.deepEqual(r.readSection(node).disclosure, { defaultOpen: false, fixedOpen: false, forceClosed: true, semanticHeading: true });
  assert.match(markup, /data-open="false"/);
  assert.doesNotMatch(markup, /Supports solid colors|Show in exports|export-visibility/);
});

test('empty frame Fill stays collapsed without help or export controls', () => {
  const node = { id: 'component-set', type: 'FRAME', fills: [] }, r = renderer();
  const markup = r.renderSection(node);
  assert.deepEqual(r.readSection(node).disclosure, { defaultOpen: false, fixedOpen: false, forceClosed: true, semanticHeading: true });
  assert.match(markup, /data-open="false"/);
  assert.doesNotMatch(markup, /Supports solid colors|Show in exports|export-visibility/);
});

test('export-configured frame Fill exposes the Figma Show in exports default and persisted state', () => {
  const markup = renderer().renderSection({
    id: 'frame',
    type: 'FRAME',
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
    exportSettings: [{ format: 'PNG', constraintMode: 'scale', constraintValue: 1 }],
  });
  const hiddenMarkup = renderer().renderSection({
    id: 'frame',
    type: 'FRAME',
    backgroundVisible: false,
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
    exportSettings: [{ format: 'PNG', constraintMode: 'scale', constraintValue: 1 }],
  });

  assert.equal(frameSupportsBackgroundVisibleInExports({
    type: 'FRAME',
    fills: [{ type: 'SOLID' }],
    exportSettings: [{ format: 'PNG', constraintMode: 'scale', constraintValue: 1 }],
  }), true);
  assert.match(markup, /title="Include the canvas or group background in exports"/);
  assert.match(markup, /aria-label="Show in exports"/);
  assert.match(markup, /data-inspector-fill-action="export-visibility"/);
  assert.match(markup, /data-inspector-fill-action="export-visibility"[\s\S]*checked/);
  assert.doesNotMatch(hiddenMarkup, /data-inspector-fill-action="export-visibility"[\s\S]*checked/);
  assert.doesNotMatch(viewerSource, /data-design-fill-export|fillExportCheckbox/);
  assert.match(viewerCss, /\.design-fill-export-visibility\s*\{[\s\S]*?height:\s*32px/);
});

test('real iOS filled frames expose Show in exports only while export settings exist', { skip: missingFixture }, () => {
  const manifest = JSON.parse(fs.readFileSync(new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ), 'utf8'));
  const nodes = new Map(manifest.nodes.map((node) => [node.id, node]));
  const cases = [
    ['1151:9407', 'Sheets', true],
    ['1169:9457', 'FloatingSheet', false],
    ['1169:9459', 'Component', false],
    ['128:110', 'Apple Resources', false],
  ];
  for (const [id, name, expected] of cases) {
    const node = nodes.get(id);
    assert.equal(node.name, name);
    assert.equal(node.type, 'FRAME');
    assert.ok(node.fills.length);
    assert.equal(frameSupportsBackgroundVisibleInExports(node), expected);
    assert.equal(renderer().renderSection(node).includes('Show in exports'), expected);
  }

  const floatingSheet = nodes.get('1169:9457');
  const configured = { ...floatingSheet, exportSettings: nodes.get('1151:9407').exportSettings };
  assert.match(renderer().renderSection(configured), /Show in exports/);
  assert.doesNotMatch(renderer().renderSection({ ...configured, exportSettings: [] }), /Show in exports/);
});

test('rectangle Fill omits the frame-only Show in exports control', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    type: 'RECTANGLE',
    fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }],
  });

  assert.doesNotMatch(markup, /Show in exports|data-design-fill-export/);
});

test('imported component Fill omits the frame-only Show in exports control', () => {
  const node = { id: 'component', type: 'SYMBOL', fills: [{ type: 'SOLID', color: '#fff', opacity: 1 }] }, r = renderer();
  assert.deepEqual(r.readSection(node).disclosure, { defaultOpen: true, fixedOpen: true, forceClosed: false, semanticHeading: true });
  assert.doesNotMatch(r.renderSection(node), /Show in exports|export-visibility/);
});

test('bound variable paint uses one variable carrier without overlapping hex or opacity controls', () => {
  const markup = renderer({
    designVariableNameForPaint: () => 'Colors/Container Colors/Container Background/Container-Surface-Primary',
    designVariableInspectorLabel: (value) => value,
  }).designFillRowMarkup(
    { type: 'SOLID', color: '#fff', opacity: 1, colorVariableId: 'variable-white' },
    0,
    'fills',
    { node: { id: '__mixed__', __mixedSelection: true } },
  );

  assert.match(markup, /class="design-fill-row[^\"]*is-variable-paint/);
  assert.match(markup, /aria-label="Color Variable Colors\/Container Colors\/Container Background\/Container-Surface-Primary with value #FFF · 100%"/);
  assert.match(markup, /class="design-fill-variable-detach"/);
  assert.match(markup, /aria-label="Detach variable"/);
  assert.match(markup, /data-design-fill-variable-detach="true"/);
  assert.doesNotMatch(markup, /data-design-fill-hex-input/);
  assert.doesNotMatch(markup, /design-fill-opacity-scrub/);
});

test('bound variable detach appears only for the active paint row', () => {
  assert.match(viewerCss, /\.design-fill-value-button\.has-variable\s*\{[\s\S]*?width:\s*156px/);
  assert.match(viewerCss, /\.design-fill-variable-detach\s*\{[\s\S]*?display:\s*none/);
  assert.match(viewerCss, /\.design-fill-row\.is-active \.design-fill-value-button\.has-variable\s*\{\s*width:\s*128px/);
  assert.match(viewerCss, /\.design-fill-row\.is-active \.design-fill-variable-detach\s*\{\s*display:\s*inline-flex/);
});

test('bound variable paint opens a bottom-aligned Libraries picker without the paint mode row', () => {
  assert.match(viewerSource, /state\.colorPickerTab = paintColorVariableId\(paint\) \? 'libraries' : 'custom'/);
  assert.match(viewerSource, /variableBoundPicker[\s\S]*?inspectorVariableColorPickerPopoverPosition\(menuId, width, height\)/);
  assert.match(viewerSource, /inspectorLeft - width - 1/);
  assert.match(viewerSource, /window\.innerHeight - height - 16/);
  assert.match(viewerSource, /variant\.showPaintTypeControls === false \|\| activePickerTab === 'libraries'/);
  assert.match(viewerCss, /\.design-color-picker-library-field \.design-fill-picker-select\s*\{[\s\S]*?width:\s*auto;[\s\S]*?gap:\s*0;[\s\S]*?padding:\s*0 0 0 8px;[\s\S]*?font-weight:\s*450/);
  assert.match(viewerSource, /data-color-picker-library-filter-value="\$\{escapeHtml\(activeLibraryFilter\)\}"/);
  assert.match(viewerSource, /data-color-picker-library-provider="true"/);
  assert.match(viewerSource, /figmaIconMarkup\('variableLibrary'\)/);
  assert.match(viewerSource, /colorVariableLibraryMenuSelectedOffset\(/);
  assert.match(viewerSource, /colorVariableLibraryProviderControlWidth\(/);
  assert.match(viewerCss, /\.design-color-picker-library-field \.design-fill-picker-select:is\(\[data-color-picker-library-filter-value="local"\], \[data-paint-editor-library-source="local"\]\)\s*\{\s*width:\s*130\.265625px/);
  assert.match(viewerCss, /\.design-color-picker-library-provider-icon\s*\{[\s\S]*?width:\s*16px;[\s\S]*?height:\s*16px;[\s\S]*?margin:\s*4px/);
  assert.match(viewerCss, /\.design-color-picker-library-field \.design-fill-picker-select:is\(\[data-color-picker-library-provider="true"\], \[data-paint-editor-library-provider="true"\]\)\[style\]\s*\{[^}]*width:\s*var\(--design-color-picker-library-provider-control-width\)/);
  assert.match(viewerCss, /\.design-color-picker-library-grid-toggle\s*\{[\s\S]*?margin-right:\s*4px/);
  assert.match(viewerCss, /\.design-color-picker-library-row\s*\{[\s\S]*?grid-template-columns:\s*24px 160px 12px;[\s\S]*?gap:\s*8px;[\s\S]*?padding:\s*0 4px 0 16px/);
  assert.match(viewerCss, /\.design-color-picker-library-swatch\s*\{[\s\S]*?justify-self:\s*center;[\s\S]*?border-radius:\s*20%;[\s\S]*?box-shadow:\s*none/);
  assert.match(viewerSource, /role="listbox" aria-label="Variable set"/);
  assert.match(viewerSource, /role="option" aria-selected=/);
  assert.match(viewerSource, /Created in this file/);
  assert.match(viewerSource, /colorVariableLibraryFilterOptions\(variableLibraries\)/);
  assert.match(viewerSource, /colorVariableCollectionsForFilter\(/);
  assert.match(viewerSource, /canonicalColorVariableId\(variableById, paintColorVariableId\(item\)\)/);
  assert.doesNotMatch(viewerSource, /label: "Masoud Pakbaz's team library", separatorBefore: true/);
  assert.match(viewerSource, /state\.colorPickerLibraryFilter = libraryFilter\.dataset\.colorPickerLibraryFilter \|\| 'all'/);
  assert.match(viewerSource, /state\.colorPickerLibraryScrollToSelection = state\.colorPickerLibraryFilter === 'local'/);
  assert.match(viewerSource, /state\.colorPickerLibraryScrollToSelection !== true/);
  assert.match(viewerSource, /active\.offsetTop - list\.offsetTop/);
  assert.match(viewerCss, /\.design-color-picker-library-menu\s*\{[\s\S]*?top:\s*calc\(1px - var\(--design-color-picker-library-menu-selected-offset, 0px\)\);[\s\S]*?width:\s*205\.546875px;[\s\S]*?height:\s*166px;[\s\S]*?padding:\s*8px 0;[\s\S]*?border-radius:\s*13px;[\s\S]*?background:\s*#1e1e1e/);
  assert.match(viewerCss, /\.design-color-picker-library-menu-option\s*\{[\s\S]*?grid-template-columns:\s*16px minmax\(0, 1fr\);[\s\S]*?gap:\s*4px;[\s\S]*?height:\s*24px;[\s\S]*?padding:\s*0 32px 0 12px/);
  assert.match(viewerSource, /for \(let index = 0; index < entries\.length; index \+= 6\)/);
  assert.match(viewerSource, /design-color-picker-library-grid-row/);
  assert.match(viewerSource, /design-color-picker-library-grid-item/);
  assert.match(viewerCss, /\.design-color-picker-library-section\.is-grid\s*\{[\s\S]*?display:\s*block;[\s\S]*?padding:\s*16px 0 8px/);
  assert.match(viewerCss, /\.design-color-picker-library-grid-row\s*\{[\s\S]*?gap:\s*8px;[\s\S]*?height:\s*36px;[\s\S]*?padding:\s*0 0 0 16px/);
  assert.match(viewerCss, /\.design-color-picker-library-grid-item\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*28px/);
  assert.match(viewerCss, /\.design-color-picker-library-grid-swatch\s*\{[\s\S]*?border-radius:\s*5px;[\s\S]*?box-shadow:\s*none/);
  assert.match(viewerSource, /const libraryGridActive = state\.colorPickerLibrariesGrid === true && !librarySearchQuery/);
  assert.match(viewerSource, /colorVariableLibraryGridToggleLabel\(state\.colorPickerLibrariesGrid\)/);
  assert.match(viewerSource, /librarySearchQuery \? '' : `<div class="design-color-picker-library-section-heading">/);
  assert.match(viewerSource, /librarySearchQuery \? '' : `<button class="design-fill-picker-head-action design-color-picker-library-grid-toggle/);
  assert.match(viewerSource, /activePickerTab === 'libraries' && librarySearchQuery \? ' is-library-searching' : ''/);
  assert.match(viewerCss, /\.design-color-picker-popover\.is-library-searching\s*\{\s*height:\s*auto !important/);
});

test('applying a color variable resolves the displayed selection mode before mutating its source', () => {
  assert.match(viewerSource, /const modeTarget = collection === 'designPencilStrokes' \? target : \(selectedNode\(\) \|\| target\)/);
  assert.match(viewerSource, /variableResolver\.resolveColor\(variable\.id, activeVariableModesForNode\(modeTarget\)\)/);
});

test('plain solid paint never inherits a variable carrier from a matching color value', () => {
  const markup = renderer({
    designVariableNameForColor: () => 'light/gray/50',
    designVariableNameForPaint: () => '',
  }).designFillRowMarkup(
    { type: 'SOLID', color: '#FFFFFF', opacity: 1 },
    0,
    'fills',
    { node: { id: 'new-frame' } },
  );

  assert.doesNotMatch(markup, /is-variable-paint/);
  assert.doesNotMatch(markup, /light\/gray\/50/);
  assert.match(markup, /data-design-fill-hex-input="true"/);
  assert.match(markup, /aria-autocomplete="list"/);
  assert.match(markup, /aria-haspopup="listbox"/);
  assert.match(markup, /aria-controls="design-fill-hex-autocomplete-listbox"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /value="FFFFFF"/);
});

test('active solid Color autocomplete exposes the open listbox state', () => {
  const markup = renderer({
    state: {
      fillHexAutocomplete: {
        nodeId: 'selected',
        collection: 'fills',
        index: 0,
      },
    },
  }).designFillRowMarkup(
    { type: 'SOLID', color: '#FFFFFF', opacity: 1 },
    0,
    'fills',
    { node: { id: 'selected' } },
  );

  assert.match(markup, /aria-expanded="true"/);
});

test('Custom color controls preserve Figma slider geometry and input semantics', () => {
  assert.match(viewerSource, /role="slider"[\s\S]*?aria-label="Hue"[\s\S]*?aria-valuemax="359"/);
  assert.match(viewerSource, /role="slider"[\s\S]*?aria-label="Opacity"[\s\S]*?aria-valuemax="100"/);
  assert.match(viewerSource, /role="combobox" aria-label="Color format"/);
  assert.match(viewerSource, /type="text" role="spinbutton"[\s\S]*?aria-label="Opacity"/);
  assert.match(viewerCss, /\.design-color-slider\s*\{[\s\S]*?width:\s*calc\(100% \+ 8px\);[\s\S]*?height:\s*24px;[\s\S]*?margin-left:\s*-4px/);
  assert.match(viewerCss, /\.design-color-slider::before\s*\{[\s\S]*?left:\s*4px;[\s\S]*?width:\s*calc\(100% - 8px\);[\s\S]*?height:\s*16px/);
  assert.match(viewerCss, /\.design-color-slider-thumb\s*\{[\s\S]*?left:\s*calc\(4px \+ var\(--slider-value, 0\) \* \(100% - 24px\)\);[\s\S]*?width:\s*16px;[\s\S]*?border:\s*4px solid var\(--ui-border, #ffffff\)/);
  assert.match(viewerCss, /\.design-fill-picker-opacity-wrap\s*\{[\s\S]*?grid-template-columns:\s*40px 14px/);
});

test('On this page swatches are cached from rendered page paints and ranked by actual usage', () => {
  assert.match(viewerSource, /function currentPageColorSwatches\(\)/);
  assert.match(viewerSource, /designPageSwatchCache\.revision === documentContentRevision/);
  assert.match(viewerSource, /const renderableNodes = collectPageRenderableNodes\(page\)/);
  assert.match(viewerSource, /const key = `color:\$\{hex\}:\$\{Math\.round\(opacity \* 1000\)\}`/);
  assert.match(viewerSource, /right\.usageCount - left\.usageCount/);
  assert.match(viewerSource, /const activeColorSwatches = variant\.name === 'drawColor'/);
  assert.match(viewerSource, /activeSwatchSet === 'page'[\s\S]*?livePageSwatches[\s\S]*?currentPageColorSwatches\(\)/);
  assert.match(assetDataSource, /variablesPreviewPage:\s*\[[\s\S]*?'FFFFFF'[\s\S]*?'00D084'[\s\S]*?'508FED'/);
  assert.match(viewerCss, /\.design-color-picker-body\s*\{[\s\S]*?align-content:\s*start/);
});

test('Custom blend menu exposes every Figma group with exact scroll-surface geometry', () => {
  assert.match(viewerSource, /const blendModeGroups = APPEARANCE_BLEND_MODE_GROUPS/);
  assert.match(viewerSource, /role="menu" aria-label="Blend mode"/);
  assert.match(viewerSource, /role="menuitemcheckbox" aria-checked=/);
  assert.match(viewerSource, /design-color-picker-mode-popover-check\$\{active \? ' is-visible' : ''\}/);
  assert.match(viewerCss, /\.design-color-picker-mode-popover\s*\{[\s\S]*?left:\s*180px;[\s\S]*?top:\s*76px;[\s\S]*?width:\s*113\.171875px;[\s\S]*?border-radius:\s*13px;[\s\S]*?padding:\s*8px 0;[\s\S]*?background:\s*#1e1e1e/);
  assert.match(viewerCss, /\.design-color-picker-mode-popover-group \+ \.design-color-picker-mode-popover-group\s*\{\s*margin-top:\s*7px/);
  assert.match(viewerCss, /\.design-color-picker-mode-popover-group:not\(\.is-last\)\s*\{\s*padding-bottom:\s*8px/);
  assert.match(viewerCss, /\.design-color-picker-mode-popover-row\s*\{[\s\S]*?height:\s*24px/);
});

test('Custom contrast controls retain live ratio, details, and settings semantics', () => {
  assert.match(viewerSource, /colorContrastRatio\(thumbColor, contrastBackground\)/);
  assert.match(viewerSource, /contrastThresholdForCategory\(contrastCategory, contrastContext, contrastLevel\)/);
  assert.match(viewerSource, /role="group" aria-label="Color Contrast Menu"/);
  assert.match(viewerSource, /aria-haspopup="dialog" aria-expanded="\$\{state\.colorPickerContrastDetailsOpen/);
  assert.match(viewerSource, /role="dialog" aria-label="Contrast colors"/);
  assert.match(viewerSource, /role="menu" aria-label="Contrast settings"/);
  assert.match(viewerSource, /\['auto', contrastAutoCategoryLabel\]/);
  assert.match(viewerSource, /contrastLevelLabel\('AA', contrastCategory, contrastContext\)/);
  assert.match(viewerSource, /contrastLevelLabel\('AAA', contrastCategory, contrastContext\)/);
  assert.match(viewerSource, /state\.colorPickerContrastDetailsOpen = !state\.colorPickerContrastDetailsOpen/);
  assert.match(viewerSource, /state\.colorPickerContrastSettingsOpen = !state\.colorPickerContrastSettingsOpen/);
  assert.match(viewerCss, /\.design-color-picker-contrast-panel\s*\{[\s\S]*?height:\s*48px;[\s\S]*?padding:\s*0 8px/);
  assert.match(viewerCss, /\.design-color-picker-contrast-details\s*\{[\s\S]*?left:\s*-176px;[\s\S]*?top:\s*81px;[\s\S]*?width:\s*180px;[\s\S]*?height:\s*80px/);
  assert.match(viewerCss, /\.design-color-picker-contrast-settings-menu\s*\{[\s\S]*?left:\s*120px;[\s\S]*?top:\s*122px;[\s\S]*?width:\s*200px;[\s\S]*?height:\s*225px/);
});

test('Color-format selector is a Figma-sized listbox rather than a generic menu', () => {
  assert.match(viewerSource, /role="combobox" aria-label="Color format" aria-haspopup="listbox"/);
  assert.match(viewerSource, /class="design-color-model-menu" role="listbox" aria-label="Color format"/);
  assert.match(viewerSource, /role="option" aria-selected="\$\{val === colorModel \? 'true' : 'false'\}"/);
  assert.match(viewerCss, /\.design-color-model-menu\s*\{[\s\S]*?left:\s*8px;[\s\S]*?top:\s*0;[\s\S]*?width:\s*86\.609375px;[\s\S]*?height:\s*136px;[\s\S]*?padding:\s*8px 0;[\s\S]*?border-radius:\s*13px/);
  assert.match(viewerCss, /\.design-color-model-option\s*\{[\s\S]*?grid-template-columns:\s*16px minmax\(0, 1fr\);[\s\S]*?gap:\s*4px;[\s\S]*?width:\s*86\.609375px;[\s\S]*?height:\s*24px;[\s\S]*?padding:\s*0 32px 0 12px/);
});

test('Swatch-set selector matches live listbox geometry and wires all six datasets', () => {
  assert.match(viewerSource, /\{ value: 'page', label: 'On this page' \}/);
  assert.match(viewerSource, /\{ value: 'local', label: 'Created in this file' \}/);
  assert.match(viewerSource, /\{ value: 'ios', label: 'iOS and iPadOS 27', separatorBefore: true \}/);
  assert.match(viewerSource, /\{ value: 'team', label: "Masoud Pakbaz's team library" \}/);
  assert.match(viewerSource, /\{ value: 'material', label: 'Material 3 Design Kit' \}/);
  assert.match(viewerSource, /\{ value: 'simple', label: 'Simple Design System' \}/);
  assert.match(viewerSource, /role="combobox" aria-label="Color swatch set selector" aria-haspopup="listbox"/);
  assert.match(viewerSource, /role="listbox" aria-label="Color swatch set"/);
  assert.match(viewerSource, /role="option" aria-selected=/);
  assert.match(viewerSource, /state\.colorPickerSwatchSet = swatchSet\.dataset\.colorPickerSwatchSet \|\| 'page'/);
  assert.match(viewerSource, /ASSET_LIBRARY_SWATCHES\[activeSwatchSet\]/);
  assert.match(assetDataSource, /team:\s*\['EF5DA8', 'F178B6', 'FCDDEC', '5D5FEF', '7879F1', 'A5A6F6'\]/);
  assert.match(viewerCss, /\.design-color-picker-swatches-head > \.design-fill-picker-select\s*\{\s*padding:\s*0 0 0 8px/);
  assert.match(viewerCss, /\.design-color-picker-swatch-menu\s*\{[\s\S]*?left:\s*8px;[\s\S]*?top:\s*-8px;[\s\S]*?width:\s*224px;[\s\S]*?height:\s*124px;[\s\S]*?padding:\s*8px 0;[\s\S]*?border-radius:\s*13px;[\s\S]*?background:\s*#1e1e1e/);
  assert.match(viewerCss, /\.design-color-picker-swatch-menu-row\s*\{[\s\S]*?grid-template-columns:\s*16px minmax\(0, 1fr\);[\s\S]*?gap:\s*4px;[\s\S]*?width:\s*224px;[\s\S]*?height:\s*24px;[\s\S]*?padding:\s*0 32px 0 12px/);
  assert.match(viewerCss, /\.design-color-picker-swatch-menu-separator\s*\{[\s\S]*?height:\s*1px;[\s\S]*?margin:\s*7px 0 0;[\s\S]*?padding:\s*7px 0 0/);
});

test('New style or variable opens the Figma draft dialog instead of creating immediately', async () => {
  assert.match(stateSource, /styleVariableCreateDialog:\s*null/);
  assert.match(viewerSource, /function openStyleVariableCreateDialog\(collection = 'fills', trigger = null\)/);
  assert.match(viewerSource, /openStyleVariableCreateDialog\(\s*createStyleButton\.dataset\.designCreateStyle,/);
  assert.match(viewerSource, /role="dialog" aria-label="Variable and style creation"/);
  assert.match(viewerSource, /role="tab" aria-selected="\$\{isStyle \? 'true' : 'false'\}"/);
  assert.match(viewerSource, /role="combobox" aria-label="Collection" aria-haspopup="listbox"/);
  assert.match(viewerSource, /role="listbox" aria-label="Collection"/);
  assert.match(viewerSource, /data-style-variable-create-detach="true"/);
  assert.match(viewerSource, /data-style-variable-create-add-paint="true"/);
  assert.match(viewerSource, /data-style-variable-create-remove-paint=/);
  assert.match(viewerSource, /function commitStyleVariableCreateDialog\(\)/);
  const creator=fs.readFileSync(new URL('../viewer-app/native-variable-binding-creation.js',import.meta.url),'utf8');
  assert.match(creator,/ports.commit\(result,'create variable',current\)/);
  assert.match(viewerCss, /\.design-style-variable-create-dialog\s*\{[\s\S]*?width:\s*304px;[\s\S]*?height:\s*202px;[\s\S]*?border-radius:\s*13px;[\s\S]*?background:\s*#2c2c2c/);
  assert.match(viewerCss, /\.design-style-variable-create-dialog\.is-style\s*\{\s*height:\s*calc\(390px \+ var\(--style-create-extra-height, 0px\)\)/);
  assert.match(viewerCss, /\.design-style-variable-create-collection-menu\s*\{[\s\S]*?left:\s*117px;[\s\S]*?top:\s*8px;[\s\S]*?width:\s*282\.484375px;[\s\S]*?height:\s*208px/);
});

test('Variable value alias opens a nested wired Libraries picker', () => {
  assert.match(viewerSource, /function styleVariableCreateAliasPickerMarkup\(node\)/);
  assert.match(viewerSource, /data-style-variable-create-alias-picker="true"/);
  assert.match(viewerSource, /data-style-variable-create-alias-search="true"/);
  assert.match(viewerSource, /data-style-variable-create-alias-option=/);
  const draft = {
    aliasVariableId: 'old', detached: true, aliasPickerOpen: true,
    aliasLibraryMenuOpen: true, name: 'Keep draft name',
    draftPaint: { type: 'SOLID', color: '#123456' }, scope: { key: 'consumer' },
  };
  const before = structuredClone(draft);
  const versions = new WeakMap();
  const patch = new Function('paintAuxiliaryRecordVersions', `return (${viewerFunctionSource(viewerSource, 'patchPaintAuxiliaryRecord')});`)(versions);
  const start = viewerSource.indexOf("const styleVariableAliasOption = event.target.closest('[data-style-variable-create-alias-option]');");
  const end = viewerSource.indexOf('const styleVariableAliasLibraryToggle', start);
  assert.ok(start >= 0 && end > start);
  let renders = 0;
  new Function('event', 'state', 'patchPaintAuxiliaryRecord', 'renderDesignFlyouts', viewerSource.slice(start, end))(
    { target: { closest: () => ({ dataset: { styleVariableCreateAliasOption: 'new-alias' } }) } },
    { styleVariableCreateDialog: draft }, patch, () => { renders += 1; },
  );
  assert.deepEqual(draft, { ...before, aliasVariableId: 'new-alias', detached: false, aliasPickerOpen: false, aliasLibraryMenuOpen: false });
  assert.equal(versions.get(draft), 1, 'alias replacement retires previously captured draft requests');
  assert.equal(renders, 1);
  assert.match(viewerSource, /styleVariableCreateAliasPickerMarkup\(selected\)/);
  assert.match(viewerCss, /\.design-color-picker-popover\.design-style-variable-alias-picker\s*\{[\s\S]*?z-index:\s*122;[\s\S]*?grid-template-rows:\s*40px minmax\(0, 1fr\)/);
});

test('Variable draft Custom tab reuses the full color engine without mutating the document', () => {
  assert.match(viewerSource, /paintCollection === 'styleVariableDraft'/);
  const document = { nodes: [{ id: 'consumer', fills: [{ type: 'SOLID', color: '#123456' }] }] };
  const beforeDocument = structuredClone(document);
  const draft = {
    tab: 'variable', name: 'Keep name', collectionId: 'collection',
    scope: { key: 'consumer' }, aliasVariableId: 'linked', detached: false,
    draftPaint: { type: 'SOLID', color: 'rgba(10, 20, 30, 0.5)', opacity: 0.6 },
    sourceColor: 'rgba(10, 20, 30, 0.3)',
  };
  const before = structuredClone(draft);
  let current = true;
  let renders = 0;
  const env = {
    utils, data: document, nodes: document.nodes,
    state: { styleVariableCreateDialog: draft }, paintAuxiliaryRecordVersions: new WeakMap(),
    selectionColorScopeIsCurrent: scope => current && scope === draft.scope,
    renderDesignFlyouts: () => { renders += 1; },
  };
  for (const name of ['colorPickerCollectionIsSupported', 'clonePaint', 'rgbaParts', 'rgbaFromParts', 'paintDisplayColor', 'patchPaintAuxiliaryRecord', 'updatePaintCollection']) {
    env[name] = Function('env', `with(env){return (${viewerFunctionSource(viewerSource, name)});}`)(env);
  }
  const result = env.updatePaintCollection('styleVariableDraft', 0, paint => ({ ...paint, color: 'rgba(40, 50, 60, 0.5)', opacity: 0.4 }));
  assert.deepEqual(draft, { ...before, draftPaint: result, sourceColor: 'rgba(40, 50, 60, 0.2)', aliasVariableId: '', detached: true });
  assert.notEqual(draft.draftPaint, result, 'the draft retains its own complete paint record');
  assert.deepEqual(document, beforeDocument);
  assert.equal(env.paintAuxiliaryRecordVersions.get(draft), 1);
  assert.equal(renders, 1);
  current = false;
  const after = structuredClone(draft);
  assert.equal(env.updatePaintCollection('styleVariableDraft', 0, () => { throw Error('stale draft reached mutator'); }), null);
  assert.deepEqual(draft, after);
  assert.equal(env.paintAuxiliaryRecordVersions.get(draft), 1);
  assert.equal(renders, 1);
  assert.match(viewerSource, /draft\.aliasPickerTab === 'custom'/);
  assert.match(viewerSource, /collection: 'styleVariableDraft', index: 0/);
  assert.match(viewerSource, /activePickerTabOverride: 'custom'/);
  assert.match(viewerSource, /top: Math\.max\(12, window\.innerHeight - 496 - 16\)/);
  assert.match(viewerSource, /showPaintTypeControls: false/);
  assert.match(viewerSource, /customHeight: 496/);
  assert.match(viewerSource, /popoverClassName: 'design-style-variable-alias-picker'/);
  assert.match(viewerSource, /state\.styleVariableCreateDialog\.aliasPickerTab = 'custom'/);
  assert.match(viewerSource, /collection === 'styleVariableDraft'[\s\S]*?draft\.aliasPickerOpen = false/);
});

test('gradient Fill uses the Figma gradient carrier instead of a solid Hex editor', () => {
  const markup = renderer({
    paintPreviewBackground: () => 'linear-gradient(90deg, #00FF88, #992F42)',
  }).designFillRowMarkup(
    { type: 'GRADIENT_LINEAR', opacity: 0.6 },
    0,
    'fills',
    { node: { id: 'gradient' } },
  );

  assert.match(markup, /class="design-fill-value-button is-gradient-fill"/);
  assert.match(markup, /aria-label="Linear gradient"/);
  assert.match(markup, /design-fill-value-type">Linear</);
  assert.match(markup, /linear-gradient\(90deg, #00FF88, #992F42\)/);
  assert.doesNotMatch(markup, /data-design-fill-hex-input|Solid color hex:/);
  assert.match(markup, /aria-label="Opacity"/);
  assert.match(markup, /data-design-fill-opacity-input="true"/);
  assert.match(markup, /value="60"/);
});

test('paint type changes pin the existing picker origin to prevent a render blink', () => {
  assert.match(viewerSource, /function rememberColorPickerPopoverOrigin\(trigger\)/);
  assert.match(viewerSource, /trigger\?\.closest\?\.\('\[data-color-picker-popover\]'\)/);
  assert.match(viewerSource, /\[menuId\]: \{ left: rect\.left, top: rect\.top \}/);
  assert.match(viewerSource, /rememberColorPickerPopoverOrigin\(paintTypeButton\);[\s\S]*?setPaintCollectionType/);
});

test('Pattern keeps the Figma paint controls without an inapplicable contrast action', () => {
  assert.match(viewerSource, /const showContrastControls = variant\.showContrastControls !== false && !isGradientPaint && !isPatternPaint && !isMediaPaint/);
  assert.match(viewerSource, /class="design-color-picker-pattern-segmented" role="radiogroup" aria-label="Tile type"/);
  assert.match(viewerSource, /class="design-color-picker-pattern-anchor" role="radiogroup" aria-label="Anchor point"/);
  assert.match(viewerCss, /\.design-color-picker-popover:has\(\.design-color-picker-pattern-panel\)[\s\S]*?height:\s*522px/);
});

test('Image and Video modes use exact viewport-safe heights and writable media content', () => {
  assert.match(viewerSource, /typeName === 'VIDEO' \? 453 : 577/);
  assert.match(viewerSource, /window\.innerHeight - height - 16/);
  assert.doesNotMatch(viewerSource, /You have to be in a Professional team to edit or add videos\./);
  assert.doesNotMatch(viewerSource, /data-color-picker-video-upgrade/);
  assert.match(viewerSource, /class="design-color-picker-media-preview-video"[\s\S]*controls playsinline preload="metadata"/);
  assert.match(viewerSource, /data-color-picker-upload="video"/);
  assert.match(viewerCss, /\.design-color-picker-popover:has\(\.design-color-picker-media-panel\.is-video\)[\s\S]*?grid-template-rows:\s*40px 41px 372px;[\s\S]*?height:\s*453px/);
  assert.match(viewerCss, /\.design-color-picker-video-actions\s*\{[\s\S]*?width:\s*208px;[\s\S]*?margin:\s*8px 16px 0/);
});

test('empty Image and Video paints keep media carriers instead of degrading into solid Hex rows', () => {
  const imageMarkup = renderer().designFillRowMarkup(
    { type: 'IMAGE', imageRef: '', opacity: 1 },
    0,
    'fills',
    { node: { id: 'image' } },
  );
  const videoMarkup = renderer().designFillRowMarkup(
    { type: 'VIDEO', videoRef: '', opacity: 1 },
    0,
    'fills',
    { node: { id: 'video' } },
  );
  assert.match(imageMarkup, /is-image-fill[\s\S]*paintImage[\s\S]*design-fill-value-type">Image/);
  assert.match(videoMarkup, /is-image-fill[\s\S]*paintVideo[\s\S]*design-fill-value-type">Video/);
  assert.doesNotMatch(imageMarkup, /data-design-fill-hex-input|Solid color hex:/);
  assert.doesNotMatch(videoMarkup, /data-design-fill-hex-input|Solid color hex:/);
});

test('Shader button opens a searchable adjacent preset dialog with wired selection', () => {
  assert.match(stateSource, /colorPickerShaderPanelOpen:\s*false/);
  assert.match(viewerSource, /import \{ DESIGN_SHADER_FILL_PRESETS \} from '\.\/viewer-app\/shader-presets\.js'/);
  assert.match(viewerSource, /function designShaderFillPickerMarkup\(mainRect, activeEditor\)/);
  assert.match(viewerSource, /role="dialog" aria-label="Shader fills"/);
  assert.match(viewerSource, /data-color-picker-shader-search="true"/);
  assert.match(viewerSource, /data-color-picker-shader-preset=/);
  assert.match(viewerSource, /shaderPreset: preset\.id[\s\S]*?shaderPreview: preset\.preview/);
  assert.match(viewerSource, /paintTypeButton\.dataset\.colorPickerPaintType === 'CUSTOM'[\s\S]*?state\.colorPickerShaderPanelOpen = true/);
  assert.match(viewerCss, /\.design-shader-fill-picker\s*\{[\s\S]*?z-index:\s*123;[\s\S]*?width:\s*240px;[\s\S]*?height:\s*510px;[\s\S]*?border-radius:\s*13px/);
  assert.match(viewerCss, /\.design-shader-fill-tile\s*\{[\s\S]*?width:\s*104px;[\s\S]*?height:\s*124px/);
});

test('Shader Create new explains the supported Figmig presets', () => {
  assert.match(stateSource, /colorPickerShaderUpgradeOpen:\s*false/);
  assert.match(viewerSource, /function designShaderUpgradeModalMarkup\(\)/);
  assert.match(viewerSource, /Shader presets in Figmig/);
  assert.match(viewerSource, /\/favicon\.svg/);
  assert.match(viewerSource, /state\.colorPickerShaderPanelOpen = false;[\s\S]*?state\.colorPickerShaderUpgradeOpen = true/);
  assert.match(viewerSource, /data-color-picker-shader-upgrade-close="true"/);
  assert.match(viewerCss, /\.design-shader-upgrade-card\s*\{[\s\S]*?width:\s*392px;[\s\S]*?height:\s*483px;[\s\S]*?padding:\s*32px 32px 24px;[\s\S]*?border-radius:\s*13px/);
  assert.match(viewerCss, /\.design-shader-upgrade-card > img\s*\{[\s\S]*?width:\s*328px;[\s\S]*?height:\s*165px/);
  assert.match(viewerCss, /\.design-shader-upgrade-actions\s*\{[\s\S]*?width:\s*328px;[\s\S]*?height:\s*108px/);
});
