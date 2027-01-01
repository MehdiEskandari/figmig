import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import { autoLayoutLooseSelectionPlan } from './auto-layout-command-capability.js';
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutCommandExecutor } from './inspector-layout-command-executor.js';
import { computeAutoLayoutReflow, resolveAutoLayoutSpec } from './auto-layout-reflow-utils.js';
import { constrainedChildRecordForParentResize, constrainedDescendantEntriesForParentResize } from './constraint-resize-utils.js';
import { createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey } from './scene-hierarchy-model.js';
import { resizeAffineRecordDimensions } from './multi-selection-transform-utils.js';
import { planInspectorLayoutWrap } from './inspector-layout-wrap-plan.js';
import { planInspectorRecords } from './inspector-record-plan.js';
import { layerTreeSceneIndexForStoredSibling } from './layer-tree-order-utils.js';

const manifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const childrenById = new Map();
for (const node of manifest.nodes) {
  if (!node?.parentId) continue;
  const siblings = childrenById.get(node.parentId) || [];
  siblings.push(node.id);
  childrenById.set(node.parentId, siblings);
}
const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return source.slice(start, end);
}

test('real iOS Tabs selection plans one exact horizontal Auto Layout wrapper', () => {
  const plan = autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1981', '8:1982'],
  });

  assert.equal(plan.valid, true);
  assert.equal(plan.parentId, '8:1980');
  assert.equal(plan.pageId, nodeById.get('8:1980').pageId);
  assert.equal(plan.layoutMode, 'HORIZONTAL');
  assert.equal(plan.itemSpacing, 123);
  assert.deepEqual(plan.memberIds, ['8:1981', '8:1982']);
  assert.deepEqual(plan.bounds, {
    x: 13022,
    y: 1885,
    width: 273,
    height: 50,
  });
});

test('zero-padding wrapper reflow preserves the real selected instances exactly', () => {
  const plan = autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1981', '8:1982'],
  });
  const wrapper = {
    id: 'fixture-auto-layout-wrapper',
    type: 'FRAME',
    ...plan.bounds,
    layoutMode: plan.layoutMode,
    stackMode: plan.layoutMode,
    itemSpacing: plan.itemSpacing,
    primaryAxisSpacing: plan.itemSpacing,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
    primaryAxisAlignItems: 'MIN',
    counterAxisAlignItems: 'MIN',
    primaryAxisSizingMode: 'FIXED',
    counterAxisSizingMode: 'FIXED',
    layoutSizingHorizontal: 'FIXED',
    layoutSizingVertical: 'FIXED',
  };
  const records = new Map([
    [wrapper.id, wrapper],
    ...plan.memberIds.map((id) => [id, {
      ...nodeById.get(id),
      parentId: wrapper.id,
      layoutPositioning: 'AUTO',
      positioning: 'AUTO',
      layoutSizingHorizontal: 'FIXED',
      layoutSizingVertical: 'FIXED',
    }]),
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: wrapper.id,
    rootDraft: wrapper,
    getRecord: (id) => records.get(id) || null,
    getChildKeys: (id) => id === wrapper.id ? plan.memberIds : [],
    resolveLayout: (record) => record,
    isVisible: (record) => record?.visible !== false,
    includeAncestors: false,
  });

  for (const id of plan.memberIds) {
    const source = nodeById.get(id);
    const next = result.drafts.get(id);
    assert.deepEqual(
      { x: next.x, y: next.y, width: next.width, height: next.height },
      { x: source.x, y: source.y, width: source.width, height: source.height },
    );
  }
});

function ordinaryLooseSelection(extraNodes = []) {
  const fixture = JSON.parse(readFileSync(new URL('../fixtures/canvas-multi-layout-20260920.json', import.meta.url), 'utf8'));
  const records = new Map([...fixture.nodes, ...extraNodes].map((node) => [node.id, structuredClone(node)]));
  const children = new Map([[fixture.pages[0].id, [...records.keys()]]]);
  return { records, children, selectedIds: [...records.keys()] };
}

test('offset rectangles with a translation-only affine owner plan the observed Figma wrapper', () => {
  const { records, children, selectedIds } = ordinaryLooseSelection();
  const before = JSON.stringify([...records]);
  const plan = autoLayoutLooseSelectionPlan({ nodeById: records, childrenById: children, selectedIds });
  assert.equal(plan.valid, true);
  assert.equal(plan.layoutMode, 'VERTICAL');
  assert.deepEqual(plan.bounds, { x: -369, y: -355, width: 300, height: 359 });
  assert.equal(plan.itemSpacing, 87);
  assert.deepEqual(plan.crossAxisFillIds, selectedIds);
  assert.equal(JSON.stringify([...records]), before, 'planning does not mutate the document');
});

test('unequal non-overlapping gaps use the observed mean and preserve smaller cross-axis sizes', () => {
  const third = { id: 'third', type: 'RECTANGLE', parentId: 'qa-crossed-orientation-20260920', pageId: 'qa-crossed-orientation-20260920', x: -21, y: 73, width: 201, height: 46 };
  const { records, children, selectedIds } = ordinaryLooseSelection([third]);
  records.get('qa-context-rect').width = 200;
  const plan = autoLayoutLooseSelectionPlan({ nodeById: records, childrenById: children, selectedIds });
  assert.equal(plan.valid, true);
  assert.equal(plan.itemSpacing, 78);
  assert.deepEqual(plan.bounds, { x: -369, y: -355, width: 300, height: 474 });
  assert.deepEqual(plan.crossAxisFillIds, ['local-node-qa-legacy-crossing-rect']);
  assert.deepEqual(plan.memberIds, ['local-node-qa-legacy-crossing-rect', 'qa-context-rect', 'third']);
});

test('translation ownership is not permission to discard a reflected or sheared affine basis', () => {
  for (const basis of [{ m00: -1, m01: 0, m10: 0, m11: 1 }, { m00: 1, m01: 0.2, m10: 0, m11: 1 }]) {
    const { records, children, selectedIds } = ordinaryLooseSelection();
    const node = records.get('qa-context-rect');
    node.absoluteTransform = { ...node.absoluteTransform, ...basis };
    assert.equal(autoLayoutLooseSelectionPlan({ nodeById: records, childrenById: children, selectedIds }).reason, 'rotated-selection');
  }
});

test('loose wrapper plan rejects unsafe structure and normalizes uneven packed gaps', () => {
  assert.equal(autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1981', '9:1607'],
  }).reason, 'mixed-parents');
  assert.equal(autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1980', '8:1981'],
  }).reason, 'nested-selection');
  assert.equal(autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1981'],
    isLocked: () => true,
  }).reason, 'locked');

  const rotatedNodes = new Map(nodeById);
  rotatedNodes.set('8:1981', { ...nodeById.get('8:1981'), rotation: 12 });
  assert.equal(autoLayoutLooseSelectionPlan({
    nodeById: rotatedNodes,
    childrenById,
    selectedIds: ['8:1981', '8:1982'],
  }).reason, 'rotated-selection');

  const unevenNodes = new Map(nodeById);
  unevenNodes.set('fixture-third', {
    ...nodeById.get('8:1982'),
    id: 'fixture-third',
    x: 13330,
    parentId: '8:1980',
  });
  const unevenChildren = new Map(childrenById);
  unevenChildren.set('8:1980', [...childrenById.get('8:1980'), 'fixture-third']);
  const unevenPlan = autoLayoutLooseSelectionPlan({
    nodeById: unevenNodes,
    childrenById: unevenChildren,
    selectedIds: ['8:1981', '8:1982', 'fixture-third'],
  });
  assert.equal(unevenPlan.valid, true);
  assert.equal(unevenPlan.itemSpacing, 79);
});

test('dedicated wrapper publishes one structural history and realtime batch without camera mutation', () => {
  const owner = sourceBetween(
    viewerSource,
    'function wrapLooseSelectionInAutoLayoutFrame(',
    'function looseAutoLayoutPlanForEntries(',
  );

  assert.match(owner, /pushLocalHistorySnapshot\('add auto layout', \{ historyDomain: 'layers-structure' \}\)/);
  assert.equal((owner.match(/pushLocalHistorySnapshot\(/g) || []).length, 1);
  assert.match(owner, /withRealtimeNodeMirrorSuppressed/);
  assert.match(owner, /withLocalHistorySuppressed/);
  assert.equal((owner.match(/mirrorNodeMutationBatchToRealtime\(/g) || []).length, 1);
  assert.match(owner, /planInspectorLayoutWrap\(/);
  assert.match(owner, /childTransform: directChildLocalTransform/);
  assert.match(owner, /autoLayoutReflowEntriesForDraft\(root, \{ includeAncestors: false, hierarchyModel, plannedHierarchy: true \}\)/);
  assert.match(owner, /childrenById\.set\(plan\.parentId, Array\.from\(prepared\.siblings\)\)/);
  assert.match(owner, /childrenById\.set\(wrapperId, Array\.from\(prepared\.members\)\)/);
  assert.match(owner, /setDocumentCommandSelection\(\[wrapperId\]/);
  assert.match(owner, /forceInspector: true/);
  assert.match(owner, /persistLocalScene\(\)/);
  assert.doesNotMatch(owner, /fitCamera|centerCamera|state\.viewport\s*=/);
});

function exerciseWrapper(records, children, selectedIds) {
  const page = { id: records.get(selectedIds[0]).pageId };
  const history = [];
  const publications = [];
  const events = [];
  const localHistory = { undo: history, redo: [] };
  const context = {
    Map, Set, nodeById: records, childrenById: children,
    state: { pageId: page.id, selectedId: selectedIds[0], localObjects: [] }, sceneGraphView: null,
    localHistory, inspectorRecordBatchDepth: 0, pageNodeIds: new Map(),
    autoLayoutLooseSelectionPlan, planInspectorLayoutWrap, planInspectorRecords, layerTreeSceneIndexForStoredSibling,
    prepareInspectorSessionMutation: () => { events.push('cancel-before-plan'); return true; },
    viewerSessionAllowsMutation: () => true,
    nodeEffectivelyLocked: node => node.locked === true,
    getInspectorLayoutContext: () => ({ scopeKey: 'fixture' }),
    normalizeLocalObjectRecord: structuredClone,
    pageById: new Map([[page.id, page]]),
    createSceneHierarchyModel, createLiveSceneHierarchyView, sceneNodeKey,
    computeAutoLayoutReflow, resizeAffineRecordDimensions,
    autoLayoutInfo: resolveAutoLayoutSpec,
    nodeEffectivelyVisible: (node) => node.visible !== false,
    layerTreeSceneOrderFromPageRoots: (ids) => ids,
    currentPage: () => page,
    createLocalNodeId: () => 'wrapper',
    nextDocumentNodeName: () => 'Frame 1',
    roundMetric: (n) => Math.round(n * 100) / 100,
    enableAutoLayoutNode: (n, mode) => ({ ...n, layoutMode: mode }),
    cloneNodeRecord: structuredClone,
    syncNodeRecord: (id, node) => {
      assert.ok(context.inspectorRecordBatchDepth > 0, 'no observer sees a partial structural batch');
      events.push('write');
      if (node) records.set(id, node); else records.delete(id);
      return true;
    },
    addNodeToPageIndex() {},
    pushLocalHistorySnapshot: (label, options) => {
      events.push('history');
      history.push({ label, ...options, records: structuredClone([...records]) });
    },
    withRealtimeNodeMirrorSuppressed: (fn) => fn(),
    withLocalHistorySuppressed: (fn) => fn(),
    directChildLocalTransform: (child, parent) => ({ m00: 1, m01: 0, m02: child.x - parent.x, m10: 0, m11: 1, m12: child.y - parent.y }),
    normalizeSiblingOrder: (id) => (children.get(id) || []).forEach((childId, index) => {
      records.set(childId, { ...records.get(childId), index });
    }),
    applyMixedAutoLayoutEntries: (entries) => entries.forEach(({ nodeId, node }) => records.set(nodeId, node)),
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    mirrorNodeMutationBatchToRealtime: (entries, previous) => {
      events.push('realtime');
      assert.ok(entries.every(entry => records.get(entry.nodeId) === entry.node), 'all geometry is installed before publication');
      publications.push({ entries: structuredClone(entries), previous: structuredClone([...previous]) });
    },
    publishContextMenu() {},
    layersUi: { changeLayerDisclosure: ({ pageId, add }) => {
      assert.equal(pageId, page.id); assert.deepEqual([...add], ['wrapper']); events.push('disclosure');
    } },
    syncSceneMetadata() {}, clearDerivedNodeCaches() {}, buildComponentBrowserEntries() {},
    setDocumentCommandSelection: (ids) => { context.selection = ids; context.state.selectedId = ids[0]; events.push('selection'); },
    persistLocalScene: () => events.push('persist'), flashToolHint() {},
  };
  runInNewContext(sourceBetween(viewerSource, 'function createAutoLayoutReflowHierarchyModel(', 'function autoLayoutNumericPropertyRequiresReflow('), context);
  const owner = sourceBetween(viewerSource, 'function wrapLooseSelectionInAutoLayoutFrame(', 'function looseAutoLayoutPlanForEntries(');
  runInNewContext(owner, context);
  const plan = autoLayoutLooseSelectionPlan({ nodeById: records, childrenById: children, selectedIds });
  assert.equal(plan.valid, true);
  assert.equal(context.wrapLooseSelectionInAutoLayoutFrame(plan), 'wrapper');
  assert.equal(events[0], 'cancel-before-plan');
  assert.ok(events.indexOf('history') < events.indexOf('write'));
  assert.ok(events.lastIndexOf('write') < events.indexOf('realtime'));
  assert.equal(events.filter(event => event === 'persist').length, 1);
  assert.equal(history[0].historyDomain, 'layers-structure');
  assert.deepEqual([...children.get('wrapper')], [...plan.memberIds]);
  assert.equal(children.get(plan.parentId).includes('wrapper'), true);
  return { history, publications, selection: [...context.selection], plan, context };
}

test('actual wrapper command publishes aligned geometry, Hug/Fill sizing and descendant translations atomically', () => {
  const { records, children, selectedIds } = ordinaryLooseSelection();
  const group = records.get(selectedIds[0]);
  group.type = 'GROUP';
  records.set('nested', { id: 'nested', type: 'RECTANGLE', parentId: group.id, pageId: group.pageId, x: -215, y: -345, width: 10, height: 10, absoluteTransform: { m00: 1, m01: 0, m02: -215, m10: 0, m11: 1, m12: -345 } });
  children.set(group.id, ['nested']);
  const result = exerciseWrapper(records, children, selectedIds);
  const wrapper = records.get('wrapper');
  assert.equal(wrapper.width, 300);
  assert.equal(wrapper.height, 359);
  assert.equal(wrapper.layoutSizingHorizontal, 'FIXED');
  assert.equal(wrapper.layoutSizingVertical, 'HUG');
  for (const id of selectedIds) {
    const child = records.get(id);
    assert.equal(child.x, -369);
    assert.equal(child.absoluteTransform.m02, -369);
    assert.equal(child.localTransform.m02, 0);
    assert.equal(child.layoutSizingHorizontal, 'FILL');
    assert.equal(child.layoutSizingVertical, 'FIXED');
  }
  assert.equal(records.get('nested').x, -359);
  assert.equal(records.get('nested').absoluteTransform.m02, -359);
  assert.equal(result.history.length, 1);
  assert.equal(result.publications.length, 1);
  assert.equal(new Map(result.publications[0].previous).get('nested').x, -215);
  assert.equal(result.publications[0].entries.find(e => e.nodeId === 'nested').node.x, -359);
  assert.deepEqual(result.selection, ['wrapper']);
});

test('horizontal wrapping transposes sizing semantics and later resizing follows the authored layout', () => {
  const { records, children, selectedIds } = ordinaryLooseSelection();
  for (const node of records.values()) {
    [node.x, node.y] = [node.y, node.x];
    [node.width, node.height] = [node.height, node.width];
    [node.localWidth, node.localHeight] = [node.localHeight, node.localWidth];
    node.absoluteTransform = { m00: 1, m01: 0, m02: node.x, m10: 0, m11: 1, m12: node.y };
  }
  exerciseWrapper(records, children, selectedIds);
  const wrapper = records.get('wrapper');
  assert.equal(wrapper.layoutMode, 'HORIZONTAL');
  assert.equal(wrapper.layoutSizingHorizontal, 'HUG');
  assert.equal(wrapper.layoutSizingVertical, 'FIXED');
  const result = computeAutoLayoutReflow({
    rootKey: wrapper.id, rootDraft: { ...wrapper, height: 400, itemSpacing: 100, primaryAxisSpacing: 100 },
    getRecord: (id) => records.get(id), getChildKeys: (id) => children.get(id) || [],
    resolveLayout: (node) => node, includeAncestors: false,
  });
  assert.equal(result.drafts.get('wrapper').width, 372);
  for (const id of selectedIds) {
    assert.equal(result.drafts.get(id).height, 400);
    assert.equal(result.drafts.get(id).layoutSizingVertical, 'FILL');
  }
});

test('actual reflow publishes the resized affine paint box together with Fill dimensions', () => {
  const { records, children, selectedIds } = ordinaryLooseSelection();
  const { context } = exerciseWrapper(records, children, selectedIds);
  const sourceRecord = records.get('qa-context-rect');
  const before = structuredClone(sourceRecord);
  const wrapper = records.get('wrapper');
  const entries = context.autoLayoutReflowEntriesForDraft({ ...wrapper, width: 400, itemSpacing: 100 }, { includeAncestors: false });
  const next = entries.find(entry => entry.nodeId === before.id).node;
  assert.equal(next.width, 400);
  assert.equal(next.localWidth, 400, 'the affine renderer must consume the same width as the Inspector');
  assert.equal(next.affineWorldWidth, 400);
  assert.equal(next.height, 220);
  assert.equal(next.localHeight, 220);
  assert.equal(next.x, -369);
  assert.equal(next.y, -203);
  assert.equal(next.absoluteTransform.m12, -203);
  assert.equal(next.localTransform.m12, 152, 'retain the reflowed parent-relative origin');
  assert.deepEqual(next.vectorPaths, before.vectorPaths, 'decoded path coordinates remain in their own view box');
  assert.equal(next.vectorViewWidth, before.vectorViewWidth);
  assert.equal(records.get(before.id), sourceRecord, 'draft preparation must not replace the source');
  // The actual extracted owner creates VM-realm drafts; normalize prototypes
  // while comparing every persisted field, including nested affine/path data.
  assert.deepEqual(structuredClone(records.get(before.id)), before, 'draft preparation must not mutate the source');
  entries.forEach(entry => records.set(entry.nodeId, entry.node));
  const settled = context.autoLayoutReflowEntriesForDraft(records.get('wrapper'), { includeAncestors: false });
  assert.equal(settled.some(entry => entry.nodeId === before.id), false, 'an unchanged affine record is not republished');
});

test('actual constraint owner preserves Auto Layout Fill results while resizing absolute branches', () => {
  const { records, children, selectedIds } = ordinaryLooseSelection();
  exerciseWrapper(records, children, selectedIds);
  records.set('absolute', { id: 'absolute', type: 'FRAME', parentId: 'wrapper', x: -89, y: -350, width: 10, height: 10, layoutPositioning: 'ABSOLUTE', constraints: { horizontal: 'MAX', vertical: 'MIN' } });
  records.set('absolute-child', { id: 'absolute-child', type: 'RECTANGLE', parentId: 'absolute', x: -87, y: -348, width: 2, height: 2 });
  children.get('wrapper').push('absolute');
  children.set('absolute', ['absolute-child']);
  const wrapper = records.get('wrapper');
  const after = { ...wrapper, width: 400 };
  const context = {
    Map, nodeById: records, childrenById: children, CONST: { DOCUMENT_RESIZE_MIN_SIZE: 0.01 },
    autoLayoutInfo: (node) => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node?.layoutMode) ? node : null,
    roundMetric: (n) => Math.round(n * 100) / 100,
    documentRecordsEquivalent: (a, b) => JSON.stringify(a) === JSON.stringify(b),
    constrainedDescendantEntriesForParentResize,
    constrainedChildNodeForParentResize: constrainedChildRecordForParentResize,
  };
  runInNewContext(sourceBetween(viewerSource, 'function childConstraintResizeEntries(', 'function groupResizeBranchEntries('), context);
  const constrained = context.childConstraintResizeEntries(wrapper, after);
  assert.deepEqual(constrained.map(e => e.nodeId), ['absolute', 'absolute-child']);
  assert.equal(constrained[0].node.x, 11);
  assert.equal(constrained[1].node.x, 13);
  const reflow = computeAutoLayoutReflow({
    rootKey: 'wrapper', rootDraft: after,
    getRecord: (id) => records.get(id), getChildKeys: (id) => children.get(id) || [],
    resolveLayout: (node) => node, reflowDescendants: false, includeAncestors: false,
  });
  const published = new Map([...reflow.drafts, ...constrained.map(e => [e.nodeId, e.node])]);
  for (const id of selectedIds) assert.equal(published.get(id).width, 400);
  assert.equal(published.get('absolute').x, 11);
});

test('Inspector, context menu, and Shift+A expose only the guarded wrapper route', () => {
  const selectionOwner = sourceBetween(
    viewerSource,
    'function autoLayoutSelectionCommandPlan(',
    'function suggestedAutoLayoutNode(',
  );
  const contextOwner = sourceBetween(
    viewerSource,
    'function layerContextMenuItems(node, options = {})',
    'function localLayerContextMenuItems(',
  );

  assert.match(selectionOwner, /looseAutoLayoutPlanForEntries\(entries\)/);
  assert.match(selectionOwner, /plan\.intent === 'wrap'/);
  assert.match(selectionOwner, /wrapLooseSelectionInAutoLayoutFrame/);
  assert.match(contextOwner, /autoLayoutLooseSelectionPlan/);
  assert.match(contextOwner, /autoLayoutCommandAllowed/);
  const scope = { scopeKey: 'fixture', pageId: 'page', selectionKey: 'selected', available: true, editable: true };
  for (const ids of [['8:1981', '8:1982'], ['8:1981', '9:1607']]) {
    const selection = { isMulti: true, entries: ids.map(id => ({ owner: 'document', sourceId: id, inspectorNode: nodeById.get(id) })) };
    const view = createLayoutTestPresentation({ nodeById, childrenById }).read({ selection });
    const allowed = ids[1] === '8:1982';
    assert.equal(view.toggle.enabled, allowed, 'React uses the real loose-selection planner');
    const toggle = renderLayoutSnapshot(view).match(/<button\b[^>]*aria-label="Toggle auto layout"[^>]*>/)?.[0];
    assert.ok(toggle);
    assert.equal(/disabled=""/.test(toggle), !allowed);
    let dispatched = 0;
    const execute = createInspectorLayoutCommandExecutor({ getContext: () => scope, read: () => view,
      flow(command) { assert.deepEqual(command, { kind: 'toggle-auto-layout' }); dispatched += 1;return true; } });
    assert.equal(execute({ kind: 'toggle-auto-layout' }, { ...scope, isCurrent: () => true }), allowed);
    assert.equal(dispatched, allowed ? 1 : 0, 'a disabled route cannot reach the native structural owner');
  }
});
