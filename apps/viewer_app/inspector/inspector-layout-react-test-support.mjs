import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { materializeCanvasResizeFixedSizing } from '../viewer-app/auto-layout-child-utils.js';
import { createInspectorLayoutPresentation } from '../viewer-app/inspector-layout-presentation.js';

// Actual Atomic components and UI store, bundled in memory only for Node tests.
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './src/features/inspector-layout/store';export * from './src/features/inspector-layout/policy';export * from './src/features/inspector-layout/interactions';export * from './src/features/inspector-layout/menu-position';export * from './src/components/atoms/InspectorLayoutField';export * from './src/components/atoms/InspectorLayoutIcon';export * from './src/components/molecules/InspectorLayoutBody';export * from './src/components/molecules/InspectorLayoutTracks';export * from './src/components/molecules/InspectorLayoutMenus';export * from './src/components/molecules/InspectorLayoutSettingsPreview';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server';",
    resolveDir: fileURLToPath(new URL('..', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic',
  banner: { js: `import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(fileURLToPath(import.meta.url))});` },
});
export const layoutReactApi = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

export function createLayoutTestPresentation(overrides = {}) {
  const nodeById = overrides.nodeById || new Map();
  const variableById = overrides.variableById || new Map();
  return createInspectorLayoutPresentation({
    nodeById, childrenById: new Map(), variableById, variableCollectionById: new Map(),
    autoLayoutInfo: node => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node?.layoutMode)
      ? { ...node, padding: { left: node.paddingLeft ?? 0, right: node.paddingRight ?? 0, top: node.paddingTop ?? 0, bottom: node.paddingBottom ?? 0 },
        primaryAxisAlign: node.primaryAxisAlignItems || 'MIN', counterAxisAlign: node.counterAxisAlignItems || 'MIN',
        alignContent: node.counterAxisAlignContent || node.alignContent,
        itemSpacing: node.layoutMode === 'GRID' ? node.gridColumnGap : node.itemSpacing,
        counterSpacing: node.layoutMode === 'GRID' ? node.gridRowGap : node.counterAxisSpacing }
      : null,
    parentForInspector: node => nodeById.get(node?.parentId),
    sizingForAxis: (node, axis) => node[axis === 'width' ? 'layoutSizingHorizontal' : 'layoutSizingVertical'] || 'FIXED',
    isAspectRatioLocked: node => node?.aspectRatioLocked === true,
    formatMetric: value => Number.isFinite(Number(value)) ? String(Math.round(Number(value) * 100) / 100) : '',
    variableResolvedType: variable => variable.resolvedType,
    variableDisplayName: variable => variable.name,
    variableLeafName: variable => variable.name.split('/').at(-1),
    variableCollectionName: variable => variable.collectionName || 'Variables',
    variableValueLabel: variable => String(variable.value ?? ''),
    dimensionVariableValueLabel: variable => String(variable.value ?? ''),
    getVariables: () => [...variableById.values()], getVariableLibraries: () => [],
    ...overrides,
  });
}

export function renderLayoutComponent(Component, props, state = {}) {
  const store = layoutReactApi.inspectorLayoutStore;
  const previous = store.getState(), initial = store.getInitialState;
  // Render a supplied hydration snapshot through the real Zustand selectors.
  // No native HTML, event attributes or replacement components are synthesized.
  store.setState({ ...initial(), scope: { scopeKey: 'test', pageId: 'page', selectionKey: 'selected', available: true, editable: true }, ...state });
  store.getInitialState = store.getState;
  try { return layoutReactApi.renderToStaticMarkup(layoutReactApi.createElement(Component, props)); }
  finally { store.setState(previous, true);store.getInitialState = initial; }
}

export function renderLayoutSnapshot(snapshot, ui = {}) {
  if (!snapshot.visible) return '';
  const body = renderLayoutComponent(layoutReactApi.InspectorLayoutBody, { snapshot, enabled: true }, { snapshot, ui });
  return `<section class="design-layout-section" data-layout-state="${snapshot.variant}">${body}</section>`;
}

// Immutable native comparator, never imported by a product entry. Resolve its
// original relative dependencies from the original location without altering
// the captured reference bytes.
export async function loadNativeLayoutReference() {
  const source = readFileSync(new URL('./testfixtures/layout-section.native-before-react.txt', import.meta.url), 'utf8');
  const resolved = source.replace(/from\s+(['"])(\.[^'"]+)\1/g,
    (_match, quote, specifier) => `from ${quote}${new URL(specifier, import.meta.url).href}${quote}`);
  return import(`data:text/javascript;base64,${Buffer.from(resolved).toString('base64')}`);
}

/** Actual Layout UI, native transaction/history and scalar dispatch over a
 * bounded document-record port. The port deliberately does not model scene
 * rendering, affine branches or Auto Layout reflow; those have native/browser
 * integration suites. It preserves complete records and acknowledgement order. */
let numericNativeDeclarations;
export async function createLayoutNumericTestHarness(options = {}) {
  const [{ parseAst }, { createInspectorLayoutTransaction }, { createInspectorRecordHistory },
    { createInspectorLayoutScalarWriter, inspectorComponentSetSpacingEntries }, spacing, grid,
    { layoutVariableFieldsForProperty }, { parseInspectorNumericExpression }] = await Promise.all([
    import('rolldown/parseAst'), import('../viewer-app/inspector-layout-transaction.js'),
    import('../viewer-app/inspector-record-history.js'), import('../viewer-app/inspector-layout-native-commands.js'),
    import('../viewer-app/selection-spacing-utils.js'), import('../viewer-app/grid-track-utils.js'),
    import('./layout-variable-binding-utils.js'), import('../viewer-app/inspector-numeric-expression.js'),
  ]);
  const source = numericNativeDeclarations ? '' : readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8'), declarations = numericNativeDeclarations || new Map();
  const wanted = new Set(['inspectorAutoLayoutParentNode', 'resizedNodeWithAspectLock', 'nodeWithoutLayoutVariableBindings',
    'nodeWithDetachedLayoutNumericValue', 'isAutoLayoutPaddingProperty',
    'autoLayoutNumericPropertyRequiresReflow', 'autoLayoutNumericPropertyUsesDirectReflow']);
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'FunctionDeclaration' && wanted.has(value.id?.name)) declarations.set(value.id.name, source.slice(value.start, value.end));
    for (const child of Object.values(value)) {
      if (Array.isArray(child)) child.forEach(visit);
      else if (child && typeof child === 'object') visit(child);
    }
  }
  if (!numericNativeDeclarations) { visit(parseAst(source));numericNativeDeclarations = declarations; }
  const failUnsupported = () => { throw new Error('This fixture does not model affine, line, group or text geometry'); };
  const env = { layoutVariableFieldsForProperty, materializeCanvasResizeFixedSizing, isFigmaNativeLineNode: () => false,
    isAspectRatioLocked: node => node.aspectRatioLocked === true,
    normalizedNativeToolGeometryNode: failUnsupported, resizeAffineRecordDimensions: failUnsupported,
    roundMetric: value => Math.round(value * 1000) / 1000 };
  for (const name of wanted) {
    if (!declarations.has(name)) throw new Error(`Missing actual native ${name}`);
    env[name] = Function('env', `with(env){return (${declarations.get(name)});}`)(env);
  }
  const original = structuredClone(options.records || [{ id: 'rect', pageId: 'page', type: 'RECTANGLE',
    x: 10, y: 20, width: 300, height: 80, metadata: { untouched: ['a', 'b'] }, ...options.node }]);
  const records = new Map(original.map(record => [record.id, structuredClone(record)]));
  env.nodeById = records;
  const selectedIds = options.selectedIds || [original[0].id], versions = new Map(original.map(record => [record.id, 0]));
  const context = { scopeKey: 'actor:doc', pageId: 'page', selectionKey: selectedIds.join(','), available: true, editable: true };
  const childrenById = new Map();
  for (const record of original) if (record.parentId) childrenById.set(record.parentId, [...(childrenById.get(record.parentId) || []), record.id]);
  const projector = createLayoutTestPresentation({ nodeById: records, childrenById, ...options.presentation });
  const store = layoutReactApi.createInspectorLayoutStore(), calls = [], terminals = [], published = [];
  const history = { undo: [], redo: [{ kind: 'existing-redo' }] }, initialRedo = history.redo[0];
  let stored = null;
  const values = () => structuredClone([...records.values()]);
  function selection() {
    const entries = selectedIds.map(id => {
      const record = records.get(id);
      return { key: `document:${id}`, owner: 'document', sourceId: id, inspectorNode: record, record,
        movable: true, worldRect: { x: record.x, y: record.y, width: record.width, height: record.height } };
    });
    return { isMulti: entries.length > 1, entries, rootEntries: entries, primary: entries[0] };
  }
  const snapshot = ui => projector.read({ active: true, node: records.get(selectedIds[0]), selection: selection() }, ui);
  const historyOwner = createInspectorRecordHistory({
    history, clone: structuredClone,
    pushDocument(label, changes) {
      const entry = { label, changes: structuredClone(changes) };history.undo.push(entry);history.redo = [];return entry;
    },
    refreshDocument(captured, changes, hasLocal) {
      if (hasLocal) failUnsupported();
      for (const change of changes) {
        const previous = captured.documentHistorySnapshot.changes.find(value => value.nodeId === change.nodeId);
        if (previous) previous.after = structuredClone(change.node);
        else captured.documentHistorySnapshot.changes.push({ nodeId: change.nodeId, before: structuredClone(records.get(change.nodeId)), after: structuredClone(change.node) });
      }
      return true;
    },
    pushLocal: failUnsupported, pushFull: failUnsupported, createFull: failUnsupported,
  });
  let captured;
  function install(next, metadata) {
    const changes = next.filter(record => JSON.stringify(record) !== JSON.stringify(records.get(record.id)))
      .map(record => ({ owner: 'document', id: record.id, previousRecord: records.get(record.id), record }));
    if (!changes.length) return true;
    if (!metadata.willWrite(changes)) return false;
    if (metadata.phase !== 'cancel' && !historyOwner.willWrite(captured, changes, metadata)) return false;
    for (const change of changes) { records.set(change.id, change.record);versions.set(change.id, versions.get(change.id) + 1); }
    if (!metadata.acknowledge(changes)) throw new Error('Actual transaction rejected post-write acknowledgement');
    published.push({ phase: metadata.phase, records: values() });
    store.getState().publish();return true;
  }
  const move = (record, dx, dy) => ({ ...record, x: record.x + dx, y: record.y + dy });
  const writer = createInspectorLayoutScalarWriter({
    readSelection: () => ({ node: records.get(selectedIds[0]), selection: selection() }),
    numericValue: env.nodeWithDetachedLayoutNumericValue,
    autoSizeText: (before, next) => { if (before.type === 'TEXT') failUnsupported();return next; }, isLocalAutoHeightText: () => false, isNativeTool: () => false,
    requiresReflow: env.autoLayoutNumericPropertyRequiresReflow, directReflow: env.autoLayoutNumericPropertyUsesDirectReflow,
    isPadding: env.isAutoLayoutPaddingProperty, format: String,
    commitSingle: (mutate, _target, metadata) => install([mutate(records.get(selectedIds[0]))], metadata),
    commitSelection: (current, mutate, _target, metadata) => install(current.entries.map(entry => mutate(entry.record)), metadata),
    commitGroup: failUnsupported, generatedPath: failUnsupported,
    spacingTranslations: spacing.selectionSpacingTranslations,
    commitTranslations: (current, deltas, metadata) => install(current.entries.map(entry => {
      const delta = deltas.get(entry.key);return move(entry.record, delta.dx, delta.dy);
    }), metadata),
    componentSpacingEntries: (node, axis, value) => inspectorComponentSetSpacingEntries(node, axis, value, {
      children: id => (childrenById.get(id) || []).map(childId => records.get(childId)), clone: structuredClone, move, round: env.roundMetric,
    }),
    commitBranch: (entries, metadata) => install(entries.map(entry => entry.node), metadata),
    selectedTracks: grid.normalizeGridTracksForNode,
    setTrackValue: (axis, index, value, _target, metadata) => {
      const node = records.get(selectedIds[0]), property = axis === 'row' ? 'gridRowTracks' : 'gridColumnTracks';
      return install([{ ...node, [property]: grid.updateGridTrack(grid.normalizeGridTracksForNode(node, axis), index, { value }) }], metadata);
    },
  });
  const transaction = createInspectorLayoutTransaction({
    getContext: () => context, readTarget: (_owner, id) => ({ record: records.get(id), version: versions.get(id) }),
    canEdit: () => context.editable,
    capture(target) {
      const field = store.getState().edit.field;
      captured = { target, value: field.value, minimum: field.min, maximum: field.max,
        targets: [...records].map(([id, record]) => ({ owner: 'document', id, record, version: versions.get(id) })),
        originals: [...records].map(([id, record]) => ({ owner: 'document', id, record: structuredClone(record) })),
        spacingPlan: target.kind === 'list-spacing' ? spacing.createSelectionSpacingPlan(selection().entries, target.axis) : null,
        historyLabel: 'change layout' };
      historyOwner.capture(captured);return captured;
    },
    prepare: () => true,
    apply(owner, value, metadata) { calls.push({ target: owner.target, value, metadata });return writer(owner, value, metadata); },
    terminal(owner, metadata) {
      if (metadata.phase === 'cancel' && metadata.rollback) {
        if (!install(owner.originals.map(target => structuredClone(target.record)), metadata)) return false;
        historyOwner.rollback(owner);
      }
      terminals.push(metadata.phase);stored = { records: values(), history: structuredClone(history) };return true;
    },
  });
  store.getState().connect({ context: () => context, read: snapshot,
    menu: descriptor => projector.menu(descriptor, { active: true, node: records.get(selectedIds[0]), selection: selection() }),
    variables: () => ({ rows: [], libraries: [] }), format: (_target, value) => String(value), parse: parseInspectorNumericExpression,
    begin: transaction.begin, preview: transaction.preview, finish: transaction.finish,
    execute: () => false, uiChanged() {}, hover() {},
  });
  return { store, context, calls, terminals, published, original, history, initialRedo,
    records: values, record: (id = selectedIds[0]) => records.get(id), stored: () => stored,
    dispose() { store.getState().disconnect();transaction.dispose(); } };
}
