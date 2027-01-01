import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rolldown/parseAst';
import { createInspectorAppearanceCapture } from './inspector-appearance-capture.js';
import { createInspectorAppearanceLocalRecord } from './inspector-appearance-local-record.js';
import { createInspectorAppearancePresentation } from './inspector-appearance-presentation.js';
import { createLocalObjectUtils } from './local-object-utils.js';
import { createLocalObjectRecordUtils } from './local-object-record-utils.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { captureInspectorLayoutTargets } from './inspector-layout-capture.js';
import { resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { variableModeOverrideRequiresAutoLayoutReflow } from './variable-mode-override.js';
import { cloneNodeRecord } from '../core/document-records.js';
import { decodedCornerRadiiValues } from './corner-smoothing-geometry.js';

const source = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8'), functions = new Map();
function visit(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && node.id) functions.set(node.id.name, source.slice(node.start, node.end));
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') visit(value);
  }
}
visit(parseAst(source));
const native = (name, env) => {
  assert.ok(functions.has(name), `actual native ${name}`);
  return Function('env', `with(env){return (${functions.get(name)});}`)(env);
};

function fixture() {
  const page = { id: 'page', type: 'PAGE', topLevelIds: ['outer'] };
  const doc = (id, parentId, type = 'RECTANGLE', extra = {}) => ({ id, parentId, pageId: page.id, type,
    x: 10, y: 20, width: 60, height: 50, opacity: 0.75, visible: true, cornerRadius: 4,
    fills: [{ type: 'SOLID', color: '#123456', opacity: 0.5 }], custom: { preserved: ['value'] }, ...extra });
  const documents = new Map([
    doc('outer', page.id, 'FRAME'),
    doc('parent', 'outer', 'FRAME', { layoutMode: 'HORIZONTAL', itemSpacing: 10 }),
    doc('selected', 'parent', 'RECTANGLE', { cornerRadius: undefined,
      cornerRadii: { topLeft: 2.125, topRight: 7.25, bottomRight: 4.5, bottomLeft: 9.75 } }),
    doc('sibling', 'parent', 'FRAME'), doc('sibling-child', 'sibling'),
    doc('outside', 'outer'),
  ].map(record => [record.id, record]));
  const state = { localObjects: [], selectedLayerTreeId: '', draftObject: null };
  const localUtils = createLocalObjectUtils({ state, nodeById: documents, currentPage: () => page });
  const records = createLocalObjectRecordUtils({ state, pageById: new Map([[page.id, page]]), currentPage: () => page,
    sanitizeLocalObjectParentId: localUtils.sanitizeLocalObjectParentId,
    worldRectForItem: record => ({ x: record.x, y: record.y, width: record.width, height: record.height }),
    currentPageBackgroundColor: () => '#FFFFFF', rgbaParts: () => ({ r: 255, g: 255, b: 255, a: 1 }),
  });
  state.localObjects = [
    { id: 'local-frame', kind: 'frame', type: 'FRAME', parentId: 'parent', parentOwner: 'document' },
    { id: 'local-star', kind: 'star', type: 'STAR', parentId: 'local-frame', parentOwner: 'local', pointCount: 7, innerRatio: 0.4,
      cornerRadii: { topLeft: 1.25, topRight: 2.5, bottomRight: 3.75, bottomLeft: 5 } },
  ].map(record => records.normalizeLocalObjectRecord({ pageId: page.id, x: 40.125, y: 30.875, width: 50, height: 40,
    fills: [{ type: 'SOLID', color: '#654321' }], custom: { preserved: ['local'] },
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }], ...record }));
  const localRecord = createInspectorAppearanceLocalRecord({ projectLocal: records.inspectorNodeForLocalObject, normalizeLocal: records.normalizeLocalObjectRecord });
  const versions = new Map(), env = { state, nodeById: documents, inspectorPositionRecordVersions: versions,
    localObjectForId: localUtils.localObjectForId, contextMenuIdentities: new WeakMap(), contextMenuIdentitySequence: 0 };
  env.contextMenuIdentity = native('contextMenuIdentity', env);
  const read = native('readInspectorPositionTarget', env), cloneLocal = native('cloneLocalObject', env);
  const project = (owner, record) => owner === 'local' ? localRecord.read(record) : record;
  let hierarchy;
  function rebuild() {
    const children = new Map();
    for (const record of documents.values()) {
      if (!children.has(record.parentId)) children.set(record.parentId, []);
      children.get(record.parentId).push(record.id);
    }
    const model = createSceneHierarchyModel({ pageId: page.id, documentById: documents,
      documentChildrenByParent: children, localObjects: state.localObjects, rootDocumentIds: page.topLevelIds });
    hierarchy = createLiveSceneHierarchyView(model, (owner, id) => read(owner, id).record);
    return hierarchy;
  }
  rebuild();
  function select(keys) {
    state.selectedLayerTreeId = keys.at(-1);
    // Actual selectedInspectorSelectionModel; only the existing Layers selection
    // query and unrelated geometry/capability ports are bounded fixture inputs.
    return native('selectedInspectorSelectionModel', {
      state, nodeById: documents, currentPage: () => page, concreteSingleDocumentSelectionId: () => '', sceneNodeKey,
      buildLayerTreeForPage: () => ({ sceneHierarchy: hierarchy, byId: new Map(keys.map(key => [key, { layerVirtual: false }])) }),
      selectedMixedSceneEntries: () => keys.map(key => { const entry = hierarchy.entry(key);return { kind: entry.owner === 'local' ? 'local' : 'document', targetId: entry.id, treeId: key, pageId: page.id }; }),
      localObjectForId: localUtils.localObjectForId, inspectorNodeForLocalObject: records.inspectorNodeForLocalObject,
      inspectorNodeForDocumentNode: record => record, clipRectFromNode: record => record, displayRectForNode: record => record,
      sceneDocumentProjectedWorldRect: (_record, rect) => rect, normalizedRenderRect: rect => rect,
      isFigmaNativeLineNode: () => false, nodeEffectivelyLocked: record => record.locked === true,
      documentNodeSelectableForMove: () => true, worldRectForItem: record => record,
      localObjectEffectivelyLocked: () => false, localObjectSelectableForMove: () => true,
      localObjectLookupForPage: localUtils.localObjectLookupForPage,
    })();
  }
  const calls = { reads: [], projects: [], hierarchy: 0, layout: 0 };
  const ports = {
    readTarget(owner, id) { calls.reads.push(`${owner}:${id}`);return read(owner, id); },
    projectTarget(owner, record) { calls.projects.push(`${owner}:${record.id}`);return project(owner, record); },
    readRadii: decodedCornerRadiiValues,
    cloneRecord: (owner, record) => owner === 'local' ? cloneLocal(record) : cloneNodeRecord(record),
    getHierarchy() { calls.hierarchy++;return hierarchy; },
    layout(entry) { calls.layout++;return resolveAutoLayoutSpec(project(entry.owner, entry.record)); },
  };
  return { page, documents, state, versions, read, project, records, localRecord, rebuild, select, calls, ports,
    capture: options => createInspectorAppearanceCapture({ ...ports, ...options }), hierarchy: () => hierarchy };
}

test('scalar mixed capture executes native readers/model and records only selected identities, versions and detached radii', () => {
  const h = fixture(), selection = h.select(['document:selected', 'local:local-star']), captured = h.capture()(selection);
  assert.ok(captured); assert.equal(captured.primaryKey, 'local:local-star');
  assert.deepEqual(captured.targets.map(target => target.key), ['document:selected', 'local:local-star']);
  assert.deepEqual(new Set(h.calls.reads), new Set(['document:selected', 'local:local-star']));
  assert.equal(h.calls.hierarchy, 0); assert.equal(h.calls.layout, 0);
  assert.deepEqual(captured.selected.map(entry => entry.cornerRadii), [[2.125, 7.25, 4.5, 9.75], [1.25, 2.5, 3.75, 5]]);
  for (const [index, target] of captured.targets.entries()) {
    assert.equal(target.record, h.read(target.owner, target.id).record);
    assert.equal(target.version, h.read(target.owner, target.id).version);
    assert.notEqual(captured.originals[index].record, target.record);
    assert.deepEqual(captured.originals[index].record, h.ports.cloneRecord(target.owner, target.record),
      'native JSON clone semantics intentionally omit undefined properties');
    captured.originals[index].record.custom.preserved.push('snapshot-only');
    assert.ok(!target.record.custom.preserved.includes('snapshot-only'));
    assert.ok(Object.isFrozen(captured.selected[index].cornerRadii));
  }
  assert.ok(Object.isFrozen(captured)); assert.ok(Object.isFrozen(captured.targets));
});

test('scalar selected container does not acquire descendants, even with no hierarchy ports and active Auto Layout', () => {
  const h = fixture(), selected = h.select(['document:parent']);
  const captured = h.capture({ getHierarchy: () => { throw Error('scalar hierarchy traversal'); }, layout: null })(selected);
  assert.deepEqual(captured.targets.map(target => target.key), ['document:parent']);
  assert.deepEqual(h.calls.reads, ['document:parent', 'document:parent']);
  assert.deepEqual(h.calls.projects, ['document:parent']);
});

test('captured local overlay agrees with actual Appearance projector, preserving omitted shape/mode metadata without UI records', () => {
  const h = fixture(), captured = h.capture()(h.select(['local:local-star'])), target = captured.targets[0];
  const presentation = createInspectorAppearancePresentation({ nodeById: h.documents, childrenById: new Map(),
    variableById: new Map(), variableCollectionById: new Map(), variableBindingRevision: () => 1,
    formatMetric: String, formatPercent: value => Math.round(value * 100), variableDisplayName: variable => variable.name,
    activeVariableModesForNode: () => new Map(), inheritedVariableModesForNode: () => new Map(), selectionHasVariantOwner: () => false });
  const projected = h.project(target.owner, target.record), snapshot = presentation.read({ active: true, route: 'node', node: projected });
  assert.equal(snapshot.fields.find(field => field.target === 'count').value, 7);
  assert.equal(snapshot.fields.find(field => field.target === 'starRatio').value, 40);
  assert.deepEqual(captured.selected[0].cornerRadii, Object.values(decodedCornerRadiiValues(projected)));
  assert.deepEqual(projected.variableModeBySet, target.record.variableModeBySet);
  assert.equal(Object.hasOwn(captured.selected[0], 'record'), false, 'baseline metadata is distinct from native target records');
  assert.equal(Object.hasOwn(snapshot, 'targets'), false);
});

test('explicit mode reflow delegates actual mixed hierarchy closure, retaining affected siblings/descendants and plain ancestor identity', () => {
  const h = fixture(), selection = h.select(['document:selected', 'local:local-star']);
  const expected = captureInspectorLayoutTargets(selection, h.hierarchy(), { read: h.read,
    layout: entry => resolveAutoLayoutSpec(h.project(entry.owner, entry.record)) });
  const captured = h.capture()(selection, { modeReflow: true });
  assert.ok(captured); assert.equal(h.calls.hierarchy, 1);
  assert.deepEqual(captured.targets.map(target => target.key).sort(), expected.map(target => `${target.owner}:${target.id}`).sort());
  assert.deepEqual(captured.targets.map(target => target.key).sort(), [
    'document:outer', 'document:parent', 'document:selected', 'document:sibling', 'document:sibling-child', 'local:local-frame', 'local:local-star',
  ]);
  assert.ok(!h.calls.reads.includes('document:outside'));
  assert.deepEqual(h.calls.projects, ['document:selected', 'local:local-star']);
  assert.equal(captured.selected.length, 2, 'unselected dependency targets gain no scalar baseline');
});

test('GROUP mode closure and overlapping parent/child selection use the existing closure without duplicate targets', () => {
  const h = fixture();
  h.documents.set('parent', { ...h.documents.get('parent'), type: 'GROUP', layoutMode: 'NONE' });h.rebuild();
  const captured = h.capture()(h.select(['document:parent', 'local:local-star']), { modeReflow: true });
  assert.ok(captured); assert.equal(new Set(captured.targets.map(target => target.key)).size, captured.targets.length);
  assert.ok(captured.targets.some(target => target.id === 'sibling-child'));
  assert.ok(!captured.targets.some(target => target.id === 'outside'));
});

test('actual native mode policy chooses expanded capture only for a layout-consuming mode change', () => {
  for (const field of ['OPACITY', 'WIDTH']) {
    const h = fixture();
    h.documents.set('selected', { ...h.documents.get('selected'),
      variableBindings: [{ field, value: { type: 'VARIABLE_ALIAS', aliasId: 'value' } }] });h.rebuild();
    const selection = h.select(['document:selected']), modeReflow = variableModeOverrideRequiresAutoLayoutReflow(selection.primary.record);
    assert.equal(modeReflow, field === 'WIDTH');
    const captured = h.capture()(selection, { modeReflow });
    assert.ok(captured);assert.equal(h.calls.hierarchy, modeReflow ? 1 : 0);
    assert.equal(captured.targets.some(target => target.id === 'sibling-child'), modeReflow);
  }
});

test('selected identities reject missing, duplicate, replaced, foreign-page, virtual and inconsistent primary sources', () => {
  for (const damage of [
    selection => selection.entries.push(selection.entries[0]),
    selection => { selection.entries[0].owner = 'unknown'; },
    selection => { selection.entries[0].key = 'document:wrong'; },
    selection => { selection.entries[0].sourceId = 'absent'; },
    selection => { selection.entries[0].pageId = 'other'; },
    selection => { selection.entries[0].record = { ...selection.entries[0].record }; },
    selection => { selection.entries[0].layerVirtual = true; },
    selection => { selection.primary = { ...selection.primary, record: { ...selection.primary.record } }; },
    selection => { selection.primary = { ...selection.primary, sourceId: 'unselected' }; },
  ]) {
    const h = fixture(), selection = h.select(['document:selected', 'local:local-star']);damage(selection);
    assert.equal(h.capture()(selection), null); assert.equal(h.calls.hierarchy, 0);
  }
  const h = fixture(), selection = h.select(['document:selected']);
  assert.equal(h.capture({ readTarget: () => ({ record: selection.primary.record }) })(selection), null);
  assert.equal(h.capture({ readTarget: () => ({ record: { ...selection.primary.record, pageId: 'other' }, version: 1 }) })(selection), null);
  assert.equal(h.capture({ readTarget: () => ({ record: selection.primary.record, version: 1, owner: 'local' }) })(selection), null);
});

test('document/local ID collision stays owner-qualified and rejects a borrowed projection', () => {
  const h = fixture(), record = h.state.localObjects[1];
  h.documents.set(record.id, { id: record.id, parentId: 'parent', pageId: h.page.id, type: 'RECTANGLE', x: 0, y: 0, width: 10, height: 10 });h.rebuild();
  const selection = h.select(['document:local-star', 'local:local-star']), captured = h.capture()(selection);
  assert.ok(captured); assert.equal(captured.targets.length, 2); assert.notEqual(captured.targets[0].record, captured.targets[1].record);
  assert.equal(h.capture({ projectTarget: () => h.project('local', record) })(selection), null);
  assert.equal(h.capture({ projectTarget: () => h.documents.get(record.id) })(selection), null);
});

test('reflow rejects missing/replaced/foreign dependency records and duplicate/missing child edges instead of shrinking capture', () => {
  for (const fault of ['missing', 'foreign', 'wrong-id', 'duplicate-child', 'missing-child', 'borrowed-child', 'stale-model']) {
    const h = fixture(), selection = h.select(['document:selected']), hierarchy = h.hierarchy();
    let ports;
    if (['duplicate-child', 'missing-child', 'borrowed-child'].includes(fault)) ports = { getHierarchy: () => ({ ...hierarchy,
      childKeys: key => key === 'document:parent' ? [...hierarchy.childKeys(key), fault === 'duplicate-child' ? 'document:sibling'
        : fault === 'borrowed-child' ? 'document:outside' : 'document:missing'] : hierarchy.childKeys(key) }) };
    else if (fault === 'stale-model') ports = { getHierarchy: () => ({ ...hierarchy,
      entry: key => key === 'document:sibling' ? { ...hierarchy.entry(key), record: { ...h.documents.get('sibling') } } : hierarchy.entry(key) }) };
    else ports = { readTarget: (owner, id) => id !== 'sibling' ? h.read(owner, id) : fault === 'missing' ? null
      : { ...h.read(owner, id), record: { ...h.documents.get(id), ...(fault === 'foreign' ? { pageId: 'other' } : { id: 'borrowed' }) } } };
    assert.equal(h.capture(ports)(selection, { modeReflow: true }), null, fault);
  }
});

test('projection/clone reentry replacing source or mutation version rejects the entire result after final native reread', () => {
  for (const stage of ['projection', 'clone']) for (const change of ['record', 'version']) {
    const h = fixture(), selection = h.select(['document:selected', 'local:local-star']);
    const retire = () => {
      if (change === 'record') h.documents.set('selected', { ...h.documents.get('selected'), opacity: 0.1 });
      else h.versions.set('document:selected', 2);
    };
    const capture = h.capture(stage === 'projection'
      ? { projectTarget: (owner, record) => { const result = h.project(owner, record);if (owner === 'local') retire();return result; } }
      : { cloneRecord: (owner, record) => { const result = h.ports.cloneRecord(owner, record);if (owner === 'local') retire();return result; } });
    assert.equal(capture(selection), null, `${stage}:${change}`);
  }
});

test('invalid clone/baseline/reflow configuration rejects without creating any source state', () => {
  const h = fixture(), selection = h.select(['document:selected']), before = structuredClone(h.documents.get('selected'));
  for (const overrides of [
    { cloneRecord: (_owner, record) => record }, { cloneRecord: () => null },
    { cloneRecord: (_owner, record) => ({ ...record, id: 'other' }) },
    { readRadii: () => ({ topLeft: 1, topRight: 2, bottomRight: 3, bottomLeft: NaN }) },
    { projectTarget: () => null },
  ]) assert.equal(h.capture(overrides)(selection), null);
  assert.equal(h.capture({ getHierarchy: null })(selection, { modeReflow: true }), null);
  assert.equal(h.capture({ getHierarchy: () => ({ ...h.hierarchy(), pageId: 'other' }) })(selection, { modeReflow: true }), null);
  assert.equal(h.capture()(selection, { modeReflow: 'yes' }), null);
  assert.equal(h.capture()({ entries: [], primary: null }), null);
  assert.deepEqual(h.documents.get('selected'), before);
});
