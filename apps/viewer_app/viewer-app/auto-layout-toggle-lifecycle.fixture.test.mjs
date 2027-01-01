import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

import {
  autoLayoutCommandCapability,
  autoLayoutInPlaceContainer,
  autoLayoutLooseSelectionPlan,
} from './auto-layout-command-capability.js';
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutCommandExecutor } from './inspector-layout-command-executor.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const videosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json', import.meta.url),
  'utf8',
));
const iosNodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));
const videosNodeById = new Map(videosManifest.nodes.map((node) => [node.id, node]));

function sourceBetween(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return source.slice(start, end);
}

test('real iOS and Videos records lock in-place, instance, leaf, and lock eligibility', () => {
  const freeformFrame = iosNodeById.get('8:1980');
  const autoLayoutFrame = iosNodeById.get('9:1606');
  const autoLayoutInstance = iosNodeById.get('5:46');
  const looseText = iosNodeById.get('9:1607');
  const lockedVideosFrame = videosNodeById.get('32:1315');

  assert.equal(autoLayoutInPlaceContainer(freeformFrame), true);
  assert.deepEqual(
    autoLayoutCommandCapability(freeformFrame, 'add', { active: false, locked: false }),
    { allowed: true, reason: '' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(autoLayoutFrame, 'remove', { active: true, locked: false }),
    { allowed: true, reason: '' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(autoLayoutInstance, 'remove', { active: true, locked: false }),
    { allowed: false, reason: 'instance-remove' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(looseText, 'add', { active: false, locked: false }),
    { allowed: false, reason: 'structural-wrap-required' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(lockedVideosFrame, 'remove', { active: true, locked: true }),
    { allowed: false, reason: 'locked' },
  );
});

test('inferred horizontal Add Auto Layout preserves the exact two-tab fixture geometry', () => {
  const parent = iosNodeById.get('8:1980');
  const childIds = ['8:1981', '8:1982'];
  const records = new Map([
    [parent.id, {
      ...parent,
      layoutMode: 'HORIZONTAL',
      stackMode: 'HORIZONTAL',
      itemSpacing: 123,
      primaryAxisSpacing: 123,
      paddingLeft: 60,
      paddingRight: 60,
      paddingTop: 0,
      paddingBottom: 0,
      primaryAxisAlignItems: 'MIN',
      counterAxisAlignItems: 'MIN',
      layoutSizingHorizontal: 'FIXED',
      layoutSizingVertical: 'FIXED',
    }],
    ...childIds.map((id) => [id, iosNodeById.get(id)]),
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: parent.id,
    rootDraft: records.get(parent.id),
    getRecord: (id) => records.get(id) || null,
    getChildKeys: (id) => id === parent.id ? childIds : [],
    resolveLayout: (record) => record,
    isVisible: (record) => record?.visible !== false,
    includeAncestors: false,
  });

  for (const childId of childIds) {
    assert.deepEqual(
      {
        x: result.drafts.get(childId)?.x,
        y: result.drafts.get(childId)?.y,
        width: result.drafts.get(childId)?.width,
        height: result.drafts.get(childId)?.height,
      },
      {
        x: records.get(childId).x,
        y: records.get(childId).y,
        width: records.get(childId).width,
        height: records.get(childId).height,
      },
    );
  }
});

test('Inspector, context, and shortcuts share guarded in-place mutation and one reflow owner', () => {
  const toggleOwner = sourceBetween(
    viewerSource,
    'function autoLayoutCommandFailureHint(',
    'function suggestedAutoLayoutNode(',
  );
  const multiOwner = sourceBetween(
    viewerSource,
    'function commitInspectorSelectionMutation(',
    'function inspectorMultiSelectionBounds(',
  );
  const contextOwner = sourceBetween(
    viewerSource,
    'function layerContextMenuItems(node, options = {})',
    'function localLayerContextMenuItems(',
  );
  const shortcutOwner = sourceBetween(
    viewerSource,
    "case 'layout.suggest-auto':",
    "case 'layout.distribute-horizontal':",
  );

  assert.match(toggleOwner, /autoLayoutCommandCapability\(node, intent/);
  assert.match(toggleOwner, /autoLayoutNodeForInPlaceAdd/);
  assert.match(toggleOwner, /suggestedAutoLayoutNode\(node\)/);
  assert.match(toggleOwner, /reflowAutoLayout: true/);
  assert.match(toggleOwner, /reflowAutoLayoutAncestors: true/);
  assert.match(toggleOwner, /historyLabel: intent === 'remove' \? 'remove auto layout' : 'add auto layout'/);
  assert.match(toggleOwner, /reflowAutoLayoutSelectionRoots: true/);
  assert.match(multiOwner, /options\.reflowAutoLayoutSelectionRoots === true/);
  assert.match(multiOwner, /autoLayoutReflowEntriesForDraft\(stableDraft/);
  assert.match(multiOwner, /pushLocalHistorySnapshot\(options\.historyLabel/);
  assert.match(multiOwner, /mirrorNodeMutationBatchToRealtime/);
  assert.match(multiOwner, /persistLocalScene\(\)/);
  assert.match(multiOwner, /renderSidebarPanel\(\)/);
  assert.match(multiOwner, /renderInspector\(\)/);
  assert.match(multiOwner, /renderCanvas\(false/);
  // The old delegated setNodeChoice owner is retired. Exercise the actual
  // typed executor through the native selection planner and transaction seam.
  const scope = { scopeKey: 'fixture', pageId: 'page', selectionKey: 'frame', available: true, editable: true };
  for (const [record, command, expectedIntent] of [
    [iosNodeById.get('8:1980'), { kind: 'flow', value: 'HORIZONTAL' }, 'set'],
    [iosNodeById.get('9:1606'), { kind: 'flow', value: 'NONE' }, 'remove'],
    [iosNodeById.get('9:1606'), { kind: 'toggle-auto-layout' }, 'remove'],
  ]) {
    const node = structuredClone(record), entries = [{ owner: 'document', sourceId: node.id, inspectorNode: node }];
    const presentation = createLayoutTestPresentation({ nodeById: iosNodeById });
    const calls = [];
    const env = {
      autoLayoutCommandCapability,
      autoLayoutInfo: node => ['HORIZONTAL', 'VERTICAL', 'GRID'].includes(node?.layoutMode) ? node : null,
      selectedInspectorSelectionModel: () => ({ isMulti: false, entries, rootEntries: entries }),
      prepareInspectorSessionMutation: () => { calls.push('cancel');return true; },
      inspectorLayoutTransactions: { execute(actual, operation) {
        assert.deepEqual(actual, command);assert.equal(operation.isCurrent(), true);calls.push('transaction');return true;
      } },
    };
    runInNewContext(sourceBetween(viewerSource, 'function autoLayoutSelectionCommandPlan(', 'function runAutoLayoutSelectionCommand('), env);
    runInNewContext(sourceBetween(viewerSource, 'function executeInspectorLayoutFlow(', 'function createInspectorLayoutVariable('), env);
    const originalPlan = env.autoLayoutSelectionCommandPlan;
    env.autoLayoutSelectionCommandPlan = (...args) => {
      const plan = originalPlan(...args);assert.equal(plan.intent, expectedIntent);calls.push('plan');return plan;
    };
    const execute = createInspectorLayoutCommandExecutor({ getContext: () => scope,
      read: () => presentation.read({ node }), flow: env.executeInspectorLayoutFlow });
    assert.equal(execute(command, { ...scope, isCurrent: () => true }), true);
    assert.deepEqual(calls, ['cancel', 'plan', 'transaction']);
    calls.length = 0;
    assert.equal(execute(command, { ...scope, isCurrent: () => false }), false);
    assert.deepEqual(calls, [], 'retired Inspector operations never reach cancellation or the transaction');
  }
  assert.match(contextOwner, /autoLayoutCommandCapability/);
  assert.match(shortcutOwner, /runAutoLayoutSelectionCommand\('add'/);
  assert.match(shortcutOwner, /runAutoLayoutSelectionCommand\('remove'/);
});

test('unsupported and instance paths are exposed as disabled accessible React controls', () => {
  const parent = { id: 'parent', pageId: 'page', type: 'FRAME', parentId: 'page', x: 0, y: 0, width: 500, height: 500 };
  const records = new Map([[parent.id, parent]]);
  const childLists = new Map([[parent.id, ['one', 'two']]]);
  const node = (id, extra = {}) => ({ id, pageId: 'page', parentId: parent.id, type: 'FRAME', x: id === 'one' ? 0 : 150, y: 0, width: 100, height: 60, ...extra });
  const projector = createLayoutTestPresentation({ nodeById: records, childrenById: childLists });
  function toggle(view, expected) {
    assert.equal(view.toggle.enabled, expected);
    const html = renderLayoutSnapshot(view);
    const tag = html.match(/<button\b[^>]*aria-label="Toggle auto layout"[^>]*>/)?.[0];
    assert.ok(tag);assert.match(tag, /role="checkbox"/);
    assert.equal(/disabled=""/.test(tag), !expected);
    return html;
  }
  const locked = node('one', { locked: true });records.set(locked.id, locked);
  const html = toggle(projector.read({ node: locked }), false);
  for (const label of ['Vertical', 'Horizontal', 'Grid']) {
    const tag = html.match(new RegExp(`<button\\b[^>]*aria-label="${label}"[^>]*>`))?.[0];
    assert.ok(tag);assert.match(tag, /role="radio"/);assert.match(tag, /disabled=""/);assert.match(tag, /tabindex="-1"/);
  }
  const instance = node('one', { type: 'INSTANCE', layoutMode: 'GRID' });records.set(instance.id, instance);
  const instanceHtml = toggle(projector.read({ node: instance }), false);
  const removeFlow = instanceHtml.match(/<button\b[^>]*aria-label="Freeform"[^>]*>/)?.[0];
  assert.ok(removeFlow);assert.match(removeFlow, /disabled=""/);assert.match(removeFlow, /tabindex="-1"/);

  for (const [route, first, second, expected] of [
    ['auto', node('one'), node('two'), true],
    ['auto', node('one', { layoutMode: 'HORIZONTAL' }), node('two'), false],
    ['auto', node('one', { layoutMode: 'HORIZONTAL' }), node('two', { layoutMode: 'VERTICAL' }), true],
    ['auto', node('one'), node('two', { locked: true }), false],
    ['text-multi', node('one', { type: 'TEXT' }), node('two', { type: 'TEXT' }), true],
    ['text-multi', node('one', { type: 'TEXT' }), node('two', { type: 'TEXT', locked: true }), false],
  ]) {
    records.set(first.id, first);records.set(second.id, second);
    const entries = [first, second].map(inspectorNode => ({ owner: 'document', sourceId: inspectorNode.id, inspectorNode, locked: inspectorNode.locked === true }));
    const view = projector.read({ route, selection: { isMulti: true, entries } });
    toggle(view, expected);
    const scope = { scopeKey: 'fixture', pageId: 'page', selectionKey: 'multi', available: true, editable: true };
    let calls = 0;
    const execute = createInspectorLayoutCommandExecutor({ getContext: () => scope, read: () => view,
      flow: () => { calls += 1;return true; } });
    assert.equal(execute({ kind: 'toggle-auto-layout' }, { ...scope, isCurrent: () => true }), expected);
    assert.equal(calls, expected ? 1 : 0);
    if (route === 'text-multi') assert.equal(autoLayoutLooseSelectionPlan({ nodeById: records, childrenById: childLists,
      selectedIds: [first.id, second.id], isLocked: value => value.locked === true }).valid, expected);
  }
});
