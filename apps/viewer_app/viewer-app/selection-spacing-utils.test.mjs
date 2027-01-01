import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSelectionSpacingPlan, selectionSpacingTranslations, selectionSpacingValues, selectionTidyTranslations } from './selection-spacing-utils.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clone = value => structuredClone(value);
const rectangles = () => [
  { key: 'document:top', movable: true, worldRect: { x: -225, y: -355, width: 300, height: 52 } },
  { key: 'local:bottom', movable: true, worldRect: { x: -369, y: -216, width: 300, height: 220 } },
];
function apply(entries, translations) {
  for (const entry of entries) {
    const { dx, dy } = translations.get(entry.key);
    entry.worldRect.x += dx;
    entry.worldRect.y += dy;
  }
}
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}

test('mixed document/local spacing retains the first edge and orthogonal authored positions', () => {
  const entries = rectangles();
  const plan = createSelectionSpacingPlan([...entries].reverse(), 'y');
  const original = clone(entries);
  const translations = selectionSpacingTranslations(plan, entries, 100.25);
  assert.deepEqual(entries, original, 'planning never mutates records');
  assert.deepEqual([...translations], [
    ['document:top', { dx: 0, dy: 0 }],
    ['local:bottom', { dx: 0, dy: 13.25 }],
  ]);
  apply(entries, translations);
  assert.equal(entries[1].worldRect.y, -202.75);
  assert.equal(entries[1].worldRect.x, -369);
});

test('crossing the anchor and reversing a negative gap uses one stable gesture order', () => {
  const entries = rectangles(), original = clone(entries);
  const plan = createSelectionSpacingPlan(entries, 'y');
  apply(entries, selectionSpacingTranslations(plan, entries, -100));
  assert.equal(entries[1].worldRect.y, -403);
  apply(entries, selectionSpacingTranslations(plan, [...entries].reverse(), -120));
  assert.equal(entries[0].worldRect.y, -355);
  assert.equal(entries[1].worldRect.y, -423);
  apply(entries, selectionSpacingTranslations(plan, entries, 87));
  assert.deepEqual(entries, original, 'returning to the start must not accumulate drift or swap the anchor');
});

test('three horizontal items preserve unequal widths and fractional gaps', () => {
  const entries = [10, 30, 90].map((x, index) => ({ key: String(index), movable: true,
    worldRect: { x, y: index * 2, width: [5.25, 20.5, 8][index], height: 10 } }));
  const plan = createSelectionSpacingPlan(entries, 'x');
  apply(entries, selectionSpacingTranslations(plan, entries, 7.125));
  assert.deepEqual(entries.map(e => e.worldRect.x), [10, 22.375, 50]);
  assert.deepEqual(entries.map(e => e.worldRect.y), [0, 2, 4]);
});

const overlapRows = () => [
  { key: 'top-left', movable: true, worldRect: { x: -297, y: -355, width: 300, height: 52 } },
  { key: 'top-right', movable: true, worldRect: { x: -247, y: -355, width: 300, height: 52 } },
  { key: 'bottom-left', movable: true, worldRect: { x: -297, y: -216, width: 300, height: 220 } },
];

test('aligned overlapping rows retain two independent signed spacing values', () => {
  const entries = overlapRows();
  assert.deepEqual(selectionSpacingValues(entries), [
    { axis: 'x', value: -250, mixed: false }, { axis: 'y', value: 87, mixed: false },
  ]);
  apply(entries, selectionSpacingTranslations(createSelectionSpacingPlan(entries, 'y'), entries, -20));
  assert.deepEqual(entries.map(entry => [entry.worldRect.x, entry.worldRect.y]), [
    [-297, -355], [-247, -355], [-297, -323],
  ]);
  assert.deepEqual(selectionSpacingValues(entries), [
    { axis: 'x', value: -250, mixed: false }, { axis: 'y', value: -20, mixed: false },
  ]);
  apply(entries, selectionSpacingTranslations(createSelectionSpacingPlan(entries, 'x'), entries, 40.25));
  assert.deepEqual(entries.map(entry => [entry.worldRect.x, entry.worldRect.y]), [
    [-297, -355], [43.25, -355], [-297, -323],
  ], 'horizontal spacing must not serialize all three nodes into one row');
});

// These expectations come from native Figma Inspector fields and individually
// selected layers, not from the planner. Evidence filenames are retained in
// the fixture; the complete captures live in inspector-tidy-spacing-2026-09-20.
const nativeCases = JSON.parse(readFileSync(new URL('./selection-spacing-native.fixture.json', import.meta.url), 'utf8'));
const nativeEntries = name => nativeCases.find(item => item.case === name).input.map((rect, index) => ({
  key: rect.key, record: { index }, movable: true, worldRect: { ...rect },
}));
const presentedFields = entries => Object.fromEntries(selectionSpacingValues(entries).map(field => [
  field.axis === 'x' ? 'Horizontal spacing' : 'Vertical spacing', field.mixed ? 'Mixed' : String(field.value),
]));
for (const observation of nativeCases) {
  test(`native Tidy geometry: ${observation.case}`, () => {
    const entries = nativeEntries(observation.case), original = clone(entries);
    if (observation.beforeFields) assert.deepEqual(presentedFields(entries), observation.beforeFields);
    const translations = selectionTidyTranslations(entries);
    assert.deepEqual(entries, original, 'planning is pure');
    if (translations) apply(entries, translations);
    assert.deepEqual(presentedFields(entries), observation.settledFields);
    for (const [key, position] of Object.entries(observation.positions)) {
      const rect = entries.find(entry => entry.key === key).worldRect;
      assert.equal(rect.x, position.x, `${key} x from ${position.nativeResult}`);
      assert.equal(rect.y, position.y, `${key} y from ${position.nativeResult}`);
    }
    assert.deepEqual(entries.map(entry => [entry.key, entry.worldRect.width, entry.worldRect.height, entry.record]),
      original.map(entry => [entry.key, entry.worldRect.width, entry.worldRect.height, entry.record]));
    const settled = clone(entries), repeated = selectionTidyTranslations(entries);
    if (repeated) apply(entries, repeated);
    assert.deepEqual(entries, settled, 'a second Tidy has no further movement');
  });
}

test('editing a raw two-axis Mixed selection normalizes centers before applying the authored gap', () => {
  const entries = nativeEntries('figma-irregular-four');
  apply(entries, selectionSpacingTranslations(createSelectionSpacingPlan(entries, 'y'), entries, -20));
  assert.deepEqual(entries.map(e => [e.worldRect.x, e.worldRect.y]), [[35, 0], [180, 0], [15, 30], [200, 50]],
    'individually measured in figma-irregular-negative-a/b/c/d');
  assert.deepEqual(presentedFields(entries), { 'Horizontal spacing': '45', 'Vertical spacing': '-20' });
  apply(entries, selectionSpacingTranslations(createSelectionSpacingPlan(entries, 'x'), entries, 40.25));
  assert.deepEqual(entries.map(e => [e.worldRect.x, e.worldRect.y]), [[35, 0], [175.25, 0], [15, 30], [195.25, 50]]);
  assert.deepEqual(presentedFields(entries), { 'Horizontal spacing': '40.25', 'Vertical spacing': '-20' });
});

test('large regular selections retain both axes without spread-argument or pairwise limits', () => {
  const entries = Array.from({ length: 10000 }, (_, index) => ({ key: String(index), movable: true,
    worldRect: { x: (index % 100) * 30, y: Math.floor(index / 100) * 30, width: 20, height: 20 } }));
  assert.deepEqual(presentedFields(entries), { 'Horizontal spacing': '10', 'Vertical spacing': '10' });
  const translations = selectionTidyTranslations(entries);
  assert.equal(translations.size, entries.length);
  assert.ok([...translations.values()].every(delta => delta.dx === 0 && delta.dy === 0));
});

test('spacing tracks retain their original order across a negative crossing and reversal', () => {
  for (const axis of ['x', 'y']) {
    const entries = overlapRows(), before = clone(entries), plan = createSelectionSpacingPlan(entries, axis);
    const originalGap = axis === 'x' ? -250 : 87;
    apply(entries, selectionSpacingTranslations(plan, entries, -400));
    apply(entries, selectionSpacingTranslations(plan, [...entries].reverse(), -500));
    apply(entries, selectionSpacingTranslations(plan, entries, originalGap));
    assert.deepEqual(entries, before, `${axis} crossing must not reassign peers or accumulate drift`);
    entries[1].movable = false;
    assert.equal(selectionSpacingTranslations(plan, entries, 12), null, 'an invalid peer rejects the whole plan');
  }
});

test('column tracks and overlapping single lists use the same signed geometry contract', () => {
  const transpose = entries => entries.map(entry => ({ ...entry, worldRect: {
    x: entry.worldRect.y, y: entry.worldRect.x, width: entry.worldRect.height, height: entry.worldRect.width,
  } }));
  const columns = transpose(overlapRows());
  assert.deepEqual(selectionSpacingValues(columns), [
    { axis: 'x', value: 87, mixed: false }, { axis: 'y', value: -250, mixed: false },
  ]);
  apply(columns, selectionSpacingTranslations(createSelectionSpacingPlan(columns, 'x'), columns, -20));
  assert.deepEqual(columns.map(e => [e.worldRect.x, e.worldRect.y]), [[-355, -297], [-355, -247], [-323, -297]]);
  const row = overlapRows().slice(0, 2);
  assert.deepEqual(selectionSpacingValues(row), [{ axis: 'x', value: -250, mixed: false }]);
  assert.deepEqual(selectionSpacingValues(transpose(row)), [{ axis: 'y', value: -250, mixed: false }]);
  assert.deepEqual(selectionSpacingValues([{ worldRect: row[0].worldRect }, { worldRect: { x: NaN } }]), []);
});

test('partially coincident members expose Mixed, while a completely coincident selection remains unarrangeable', () => {
  const entries = overlapRows();
  entries[1].worldRect.x = entries[0].worldRect.x;
  entries[2].worldRect.x = -369;
  assert.deepEqual(presentedFields(entries), { 'Horizontal spacing': 'Mixed', 'Vertical spacing': 'Mixed' });
  const coincident = nativeEntries('figma-all-coincident');
  assert.deepEqual(selectionSpacingValues(coincident), []);
  assert.equal(createSelectionSpacingPlan(coincident, 'x'), null);
  assert.equal(selectionTidyTranslations(coincident), null);
});

test('invalid geometry, locked peers and selection replacement cannot partially arrange a selection', () => {
  assert.equal(createSelectionSpacingPlan(rectangles(), 'z'), null);
  for (const invalid of [
    entries => { entries[1].movable = false; },
    entries => { entries[1].worldRect.y = NaN; },
    entries => { entries[1].worldRect.height = -1; },
    entries => { entries[1].key = entries[0].key; },
  ]) {
    const entries = rectangles(); invalid(entries);
    assert.equal(createSelectionSpacingPlan(entries, 'y'), null);
    assert.equal(selectionTidyTranslations(entries), null);
  }
  const entries = rectangles(), plan = createSelectionSpacingPlan(entries, 'y');
  assert.equal(selectionSpacingTranslations(plan, entries, Infinity), null);
  assert.equal(selectionSpacingTranslations(plan, entries.slice(1), 100), null);
  entries[1].key = 'replacement';
  assert.equal(selectionSpacingTranslations(plan, entries, 100), null);
});

test('Tidy uses its measured plan through one discrete history owner and rejects any ineligible root', () => {
  let entries = nativeEntries('figma-irregular-four');
  let published = 0, flyouts = 0;
  const state = { activeDesignMenu: 'arrange' };
  const deps = {
    state, selectionTidyTranslations,
    selectedInspectorSelectionModel: () => ({ rootEntries: entries }),
    inspectorSelectionEntryOwnsIndependentPosition: entry => entry.movable && !entry.layoutOwned,
    flashToolHint: () => {},
    renderDesignFlyouts: () => { flyouts++; },
    commitDiscreteInspectorSelectionTranslations: (selection, translations, options) => {
      assert.equal(selection.rootEntries, entries);
      assert.equal(options.historyLabel, 'tidy selection');
      if (![...translations.values()].some(delta => delta.dx || delta.dy)) return false;
      published++;
      apply(entries, translations);
      return true;
    },
  };
  const tidy = Function(...Object.keys(deps), `
    ${between('function tidySelectionCommand()', 'function openConvertToSlotCommand()')}
    return tidySelectionCommand;
  `)(...Object.values(deps));
  assert.equal(tidy(), true);
  assert.deepEqual(entries.map(e => [e.worldRect.x, e.worldRect.y]), [[35, 0], [180, 0], [15, 155], [200, 175]]);
  assert.equal(published, 1);
  assert.equal(flyouts, 1);
  assert.equal(state.activeDesignMenu, null);
  assert.equal(tidy(), false, 'settled Tidy does not enter history again');
  for (const restriction of [{ movable: false }, { layoutOwned: true }]) {
    entries = nativeEntries('figma-irregular-four');
    Object.assign(entries[1], restriction);
    const before = clone(entries);
    assert.equal(tidy(), false);
    assert.deepEqual(entries, before);
    assert.equal(published, 1);
  }
});

test('the live spacing command retains its plan, publishes one interaction, and never remounts per sample', () => {
  const entries = rectangles();
  const state = { numericScrub: { active: true } };
  const field = { dataset: { designAction: 'multi-list-spacing', designProperty: 'y' } };
  const publications = [], displays = [];
  const deps = {
    state, createSelectionSpacingPlan, selectionSpacingTranslations,
    selectedInspectorSelectionModel: () => ({ entries, rootEntries: [...entries].sort((a, b) => a.worldRect.y - b.worldRect.y) }),
    restoreInlineFieldEditorDisplay: () => { throw Error('valid samples must retain their editor'); },
    commitInspectorSelectionTranslations: (_selection, translations, options) => {
      assert.equal(options.interactive, true);
      publications.push(options);
      apply(entries, translations);
    },
    utils: { formatMetric: String },
    updateInlineDesignFieldDisplay: (_field, label, value) => displays.push({ label, value }),
  };
  const commit = Function(...Object.keys(deps), `return (target, clamped, options) => {
    const action = target.dataset.designAction, property = target.dataset.designProperty;
    ${between("if (action === 'multi-list-spacing'", "if (action === 'component-set-list-spacing'")}
  };`)(...Object.values(deps));
  for (const [phase, value] of [['start', 100], ['update', -100], ['update', 110]]) {
    commit(field, value, { interactionId: 'spacing-1', phase });
  }
  assert.deepEqual(publications.map(p => [p.interactionId, p.phase]), [
    ['spacing-1', 'start'], ['spacing-1', 'update'], ['spacing-1', 'update'],
  ]);
  assert.ok(publications.every(p => p.source === 'inspector-selection-spacing'));
  assert.deepEqual(displays, [{ label: '100', value: 100 }, { label: '-100', value: -100 }, { label: '110', value: 110 }]);
  assert.equal(entries[0].worldRect.y, -355);
  assert.equal(entries[1].worldRect.y, -193);
});

test('generic Y-coordinate presentation leaves a spacing-axis field unchanged', () => {
  const gap = { dataset: { designAction: 'multi-list-spacing' }, querySelector: () => { throw Error('coordinate cannot overwrite gap'); } };
  const strong = { textContent: '0' };
  const position = { dataset: {}, querySelector: selector => selector.includes('strong') ? strong : null };
  const update = Function('el', 'utils', `
    ${between('function updateDesignPropertyFieldPreview(', 'function designInspectorDisplayRectForPosition(')}
    return updateDesignPropertyFieldPreview;
  `)({ inspectorBody: { querySelectorAll: () => [gap, position] } }, { formatMetric: String });
  update('y', -193, '-193');
  assert.equal(strong.textContent, '-193');
  assert.equal(gap.dataset.designCurrentValue, undefined);
});

test('spacing publications use the ordered document patch before the single-node preview owner', () => {
  const canvas = between("immediateLocalPresentation.subscribe('canvas'", "immediateLocalPresentation.subscribe('selection'");
  const spacing = canvas.indexOf("snapshot.source === 'inspector-selection-spacing'");
  const patch = canvas.indexOf('renderRealtimeIngressPreviewLayer(snapshot)', spacing);
  const generic = canvas.indexOf('renderInteractiveInspectorPreviewLayer(', spacing);
  assert.ok(spacing >= 0 && patch > spacing && generic > patch);
  const activePreview = between('function activeInspectorPreviewNode()', 'function inspectorAppearanceOpacityPreviewOwnsNode(');
  assert.match(activePreview, /source === 'inspector-selection-spacing'/);
  const translations = between('function commitInspectorSelectionTranslations(', 'function commitInspectorSelectionMutation(');
  assert.match(translations, /beginInspectorMutationPreview\('position', options\)/);
});

test('discrete arrangement publishes a complete batch and refreshes the canonical draw without an editor blur', () => {
  let canvasSubscriber, patches = 0, boundsSyncs = 0, fallbackDraws = 0, patchAvailable = true;
  const canvasDeps = {
    immediateLocalPresentation: { subscribe: (_name, fn) => { canvasSubscriber = fn; } },
    syncInspectorDimensionPreviewSceneBounds: () => { boundsSyncs++; },
    renderRealtimeIngressPreviewLayer: snapshot => {
      patches++;
      assert.equal(snapshot.derived.presentationEntries.length, 4);
      return patchAvailable;
    },
    renderCanvas: (_fit, options) => {
      fallbackDraws++;
      assert.equal(options.preserveCurrentCanvasOnPendingRaster, true);
    },
  };
  Function(...Object.keys(canvasDeps), between("immediateLocalPresentation.subscribe('canvas'", "immediateLocalPresentation.subscribe('selection'"))(...Object.values(canvasDeps));
  const snapshot = { owner: 'document', source: 'inspector-selection-arrange', kind: 'position',
    derived: { presentationEntries: ['a', 'b', 'c', 'd'].map(targetId => ({ owner: 'document', targetId })) } };
  assert.equal(canvasSubscriber(snapshot), true);
  assert.equal(patches, 1);
  assert.equal(boundsSyncs, 1);
  assert.equal(fallbackDraws, 0);
  patchAvailable = false;
  assert.equal(canvasSubscriber(snapshot), true);
  assert.equal(fallbackDraws, 1, 'a bounded patch rejection still reaches the canonical renderer');

  let changed = true;
  const events = [], state = { inspectorMultiSelectionMutationPreview: {} };
  const deps = {
    state,
    nextImmediatePointerInteractionId: () => 'arrange-1',
    commitInspectorSelectionTranslations: (_selection, _translations, options) => {
      assert.equal(options.source, 'inspector-selection-arrange');
      assert.equal(options.phase, 'commit');
      events.push('publish'); return changed;
    },
    renderInspectorForDiscreteLiveMutation: () => events.push('inspector'),
    scheduleInspectorMutationRefresh: options => {
      assert.equal(options.derivedCachesAlreadyInvalidated, true);
      assert.equal(options.preserveCurrentCanvasOnPendingRaster, true);
      assert.equal(options.skipInspector, true);
      events.push('canonical');
    },
    scheduleInspectorMutationPreviewRelease: () => events.push('release-gate'),
    renderQuickToolbar: () => events.push('toolbar'),
  };
  const commit = Function(...Object.keys(deps), `
    ${between('function commitDiscreteInspectorSelectionTranslations(', 'function commitInspectorSelectionTranslations(')}
    return commitDiscreteInspectorSelectionTranslations;
  `)(...Object.values(deps));
  const selection = { primary: { sourceId: 'a' } }, translations = new Map([['a', { dx: 35, dy: 0 }]]);
  assert.equal(commit(selection, translations), true);
  assert.deepEqual(events, ['publish', 'inspector', 'canonical', 'release-gate', 'toolbar']);
  assert.equal(state.inspectorMultiSelectionMutationPreview, null);
  changed = false; events.length = 0;
  assert.equal(commit(selection, translations), false);
  assert.deepEqual(events, ['publish'], 'a no-op must not redraw the panel or scene');
});

test('fast selection chrome cannot promote a top-level rectangle into a frame title', () => {
  const eligible = Function('CONST', 'currentPage', 'restingSelectionMetadataVisible', 'componentFrameLabelSuppressedBySelection', 'firstLevelLayerLabelEligible', 'isPersistentComponentLabelNode', `
    ${between('function canvasFrameLabelEligible(', 'function hoverStructureChromeForNode(')}
    return canvasFrameLabelEligible;
  `)({ FRAME_LABEL_TYPES: new Set(['FRAME', 'COMPONENT', 'INSTANCE']) }, () => ({ id: 'page' }),
    node => node.type !== 'INSTANCE', () => false, () => true, () => false);
  assert.equal(eligible({ id: 'rectangle', pageId: 'page', type: 'RECTANGLE' }), false);
  assert.equal(eligible({ id: 'frame', pageId: 'page', type: 'FRAME' }), true);
  assert.equal(eligible({ id: 'instance', pageId: 'page', type: 'INSTANCE' }), false);
});

test('Cancel saves the restored records and history cursor together for reload', () => {
  const original = { id: 'a', x: 4, y: 8, name: 'Authored', fills: [{ color: '#D9D9D9' }] };
  let record = { ...clone(original), y: 108 };
  const state = { inspectorMultiSelectionMutationPreview: {
    interactionId: 'spacing-cancel', source: 'inspector-selection-spacing', kind: 'position',
    records: [{ owner: 'document', targetId: 'a', record: original }], historyCursor: { undo: 2, redo: 1 },
  } };
  let history = { undo: 3, redo: 0 }, stored = null, writes = 0;
  const deps = {
    state, selectedNode: () => record, designInlineFieldLiveCommitKind: () => 'position',
    cloneNodeRecord: clone, cloneLocalObject: clone,
    restoreLocalHistoryCursor: cursor => { history = clone(cursor); },
    syncInspectorSelectionRecordsFast: (records, _locals, options) => {
      assert.equal(options.phase, 'cancel');
      assert.equal(options.persist, false, 'the old cursor must never reach storage');
      record = records.get('a');
    },
    persistLocalScene: () => { stored = clone({ record, history }); writes++; },
  };
  const finish = Function(...Object.keys(deps), `
    ${between('function finishNumericInspectorPresentationInteraction(', 'function commitInspectorSelectionDimensionValue(')}
    return finishNumericInspectorPresentationInteraction;
  `)(...Object.values(deps));
  assert.equal(finish({ dataset: { designAction: 'multi-list-spacing', designProperty: 'y' } }, 'spacing-cancel', 'cancel'), true);
  assert.equal(writes, 1);
  assert.deepEqual(stored, { record: original, history: { undo: 2, redo: 1 } });
  assert.equal(state.inspectorMultiSelectionMutationPreview, null);
});

test('the bounded batch patch paints one complete union with four passive fixed-pixel corners', () => {
  const entries = [{ worldRect: {} }, { worldRect: {} }];
  let peers = false;
  const state = {};
  const deps = {
    state, selectedDocumentChromeEntries: () => entries,
    selectedDocumentUsesLayerPeerChrome: () => peers,
    selectedDocumentEffectiveChromeRect: () => ({ x: -369, y: -355, w: 444, h: 375 }),
    selectedNode: () => ({ id: 'bottom' }), nodeSupportsDocumentResizeHandles: () => true,
    sceneOffsetX: (x, bounds) => x - bounds.x, sceneOffsetY: (y, bounds) => y - bounds.y,
    localChromeCustomPropertyStyle: () => '--local-chrome-inverse-scale:50;',
    selectionChromeStrokeColorForNode: () => '#0d99ff',
  };
  const render = Function(...Object.keys(deps), `
    ${between('function renderInspectorBatchSelectionChrome(', 'function renderRealtimeIngressPreviewLayer(')}
    return renderInspectorBatchSelectionChrome;
  `)(...Object.values(deps));
  const markup = render({ x: -400, y: -400 }, { source: 'inspector-selection-spacing' });
  assert.match(markup, /left:31px;top:45px;width:444px;height:375px/);
  assert.equal((markup.match(/local-resize-handle--corner/g) || []).length, 4);
  assert.equal((markup.match(/pointer-events:none/g) || []).length, 4);
  assert.match(markup, /--local-chrome-inverse-scale:50/);
  assert.doesNotMatch(markup, /data-document-handle|document-radius-handle/);
  assert.equal(render({ x: -400, y: -400 }, { source: 'inspector-selection-arrange' }), markup);
  assert.equal(render({}, { source: 'realtime' }), '');
  peers = true;
  assert.equal(render({}, { source: 'inspector-selection-spacing' }), '', 'Layers peer selection has no union');
  peers = false;
  state.activeLocalObjectId = 'local';
  assert.equal(render({}, { source: 'inspector-selection-dimensions' }), '');
});

test('batch chrome suppresses only the GPU union paint, retaining document overlays and query geometry', () => {
  const preview = { pageId: 'page', selectionChrome: true };
  const deps = {
    realtimeIngressPreviewState: preview,
    sceneDocumentVectorCommandCacheKey: () => 'vectors', sceneDrawableSourceSignature: () => 'drawables',
    renderHostSnapshotSignature: kind => kind,
  };
  const build = Function(...Object.keys(deps), `
    ${between('function buildRenderHostSnapshots(', 'function renderHostSnapshotsFor(')}
    return buildRenderHostSnapshots;
  `)(...Object.values(deps));
  const snapshot = { pageId: 'page', selectedRect: { x: -369, y: -355, w: 444, h: 375 }, showSelectionHandles: true,
    paintedRects: [{ id: 'base' }, { id: 'overlay', canvasLayer: 'document-overlay' }, { id: 'badge', canvasLayer: 'chrome' }] };
  const before = clone(snapshot), active = build(snapshot);
  assert.equal(active.overlay.selectedRect, null);
  assert.equal(active.overlay.showSelectionHandles, false);
  assert.deepEqual(active.overlay.paintedRects.map(r => r.id), ['overlay', 'badge']);
  assert.deepEqual(active.base.paintedRects.map(r => r.id), ['base']);
  assert.deepEqual(snapshot, before, 'query geometry is never removed from the source snapshot');
  assert.deepEqual(build({ ...snapshot, pageId: 'other' }).overlay.selectedRect, before.selectedRect);
  preview.selectionChrome = false;
  assert.deepEqual(build(snapshot).overlay.selectedRect, before.selectedRect);
  assert.equal(build(snapshot).overlay.showSelectionHandles, true);
});

test('removing the batch DOM owner invalidates the paint cache before restoring GPU selection', () => {
  let updates = 0;
  const finish = Function('removeRealtimeIngressPreviewDom', 'document', 'updateRenderHostOverlayOnly', `
    let realtimeIngressPreviewState = { selectionChrome: true };
    let cachedRenderHostSourceSnapshot = {}, cachedRenderHostSnapshots = {}, cachedSceneStageHtml = 'old';
    ${between('function endRealtimeIngressPreview()', 'function preserveRealtimeIngressPreviewAcrossStageRender(')}
    return () => ({ removed: endRealtimeIngressPreview(), preview: realtimeIngressPreviewState,
      source: cachedRenderHostSourceSnapshot, cache: cachedRenderHostSnapshots, html: cachedSceneStageHtml });
  `)(() => true, { getElementById: () => ({ classList: { remove() {} } }) }, () => { updates++; });
  assert.deepEqual(finish(), { removed: true, preview: null, source: null, cache: null, html: '' });
  assert.equal(updates, 1);
});
