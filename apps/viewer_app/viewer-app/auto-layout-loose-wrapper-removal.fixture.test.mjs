import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

import {
  autoLayoutCommandCapability,
  autoLayoutLooseSelectionPlan,
} from './auto-layout-command-capability.js';
import { createLayoutTestPresentation, renderLayoutSnapshot } from '../inspector/inspector-layout-react-test-support.mjs';
import { createInspectorLayoutCommandExecutor } from './inspector-layout-command-executor.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';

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

function exactLooseWrapperFixture() {
  const plan = autoLayoutLooseSelectionPlan({
    nodeById,
    childrenById,
    selectedIds: ['8:1981', '8:1982'],
  });
  assert.equal(plan.valid, true);
  const wrapper = {
    id: 'fixture-auto-layout-wrapper',
    name: 'Frame fixture',
    type: 'FRAME',
    pageId: plan.pageId,
    parentId: plan.parentId,
    visible: true,
    locked: false,
    opacity: 1,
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
    childCount: plan.memberIds.length,
  };
  const children = plan.memberIds.map((id) => ({
    ...nodeById.get(id),
    parentId: wrapper.id,
    layoutPositioning: 'AUTO',
    positioning: 'AUTO',
    layoutSizingHorizontal: 'FIXED',
    layoutSizingVertical: 'FIXED',
  }));
  return { plan, wrapper, children };
}

test('Remove Auto Layout keeps the exact loose wrapper as a regular frame', () => {
  const { plan, wrapper, children } = exactLooseWrapperFixture();
  const removed = {
    ...wrapper,
    layoutMode: null,
    stackMode: null,
    layoutWrap: null,
    layoutWrapMode: null,
    primaryAxisAlignItems: null,
    counterAxisAlignItems: null,
    primaryAxisSizingMode: null,
    counterAxisSizingMode: null,
    layoutSizingHorizontal: null,
    layoutSizingVertical: null,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    paddingLeft: 0,
  };
  const records = new Map([
    [removed.id, removed],
    ...children.map((child) => [child.id, child]),
  ]);
  const result = computeAutoLayoutReflow({
    rootKey: removed.id,
    rootDraft: removed,
    getRecord: (id) => records.get(id) || null,
    getChildKeys: (id) => id === removed.id ? plan.memberIds : [],
    resolveLayout: (record) => record,
    isVisible: (record) => record?.visible !== false,
    includeAncestors: false,
  });

  assert.deepEqual(
    {
      id: removed.id,
      type: removed.type,
      pageId: removed.pageId,
      parentId: removed.parentId,
      x: removed.x,
      y: removed.y,
      width: removed.width,
      height: removed.height,
    },
    {
      id: wrapper.id,
      type: 'FRAME',
      pageId: wrapper.pageId,
      parentId: plan.parentId,
      ...plan.bounds,
    },
  );
  assert.deepEqual(plan.memberIds, children.map((child) => child.id));
  for (const child of children) {
    const next = result.drafts.get(child.id) || child;
    assert.deepEqual(
      {
        parentId: next.parentId,
        x: next.x,
        y: next.y,
        width: next.width,
        height: next.height,
      },
      {
        parentId: wrapper.id,
        x: child.x,
        y: child.y,
        width: child.width,
        height: child.height,
      },
    );
  }
});

test('remove capability remains guarded for locked, inactive, and instance selections', () => {
  const { wrapper } = exactLooseWrapperFixture();
  assert.deepEqual(
    autoLayoutCommandCapability(wrapper, 'remove', { active: true, locked: false }),
    { allowed: true, reason: '' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(wrapper, 'remove', { active: true, locked: true }),
    { allowed: false, reason: 'locked' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability(wrapper, 'remove', { active: false, locked: false }),
    { allowed: false, reason: 'not-enabled' },
  );
  assert.deepEqual(
    autoLayoutCommandCapability({ ...wrapper, type: 'INSTANCE' }, 'remove', {
      active: true,
      locked: false,
    }),
    { allowed: false, reason: 'instance-remove' },
  );
});

test('single wrapper removal mutates only the selected frame and persists after success', () => {
  const disableOwner = sourceBetween(
    viewerSource,
    'function disableAutoLayoutNode(node)',
    'function setNodeLayoutSizing(',
  );
  const toggleOwner = sourceBetween(
    viewerSource,
    'function toggleNodeAutoLayout(',
    'function autoLayoutSelectionCommandPlan(',
  );

  assert.match(disableOwner, /\.\.\.node/);
  assert.match(disableOwner, /layoutMode: null/);
  assert.match(disableOwner, /stackMode: null/);
  assert.doesNotMatch(disableOwner, /parentId|childrenById|deleteNodeBranch|normalizeSiblingOrder/);
  assert.match(toggleOwner, /autoLayoutCommandCapability\(node, intent/);
  assert.match(toggleOwner, /intent === 'remove'\s*\?\s*disableAutoLayoutNode\(current\)/);
  assert.match(toggleOwner, /historyLabel: intent === 'remove' \? 'remove auto layout'/);
  assert.match(toggleOwner, /reflowAutoLayout: true/);
  assert.match(toggleOwner, /if \(changed\) \{\s*persistLocalScene\(\)/);
  assert.equal((toggleOwner.match(/persistLocalScene\(\)/g) || []).length, 1);
  assert.doesNotMatch(
    toggleOwner,
    /setDocumentCommandSelection|focusDocumentSelection|fitCamera|centerCamera|state\.viewport\s*=/,
  );
});

test('Inspector, context, and shortcut share guarded removal and one publication owner', () => {
  const selectionOwner = sourceBetween(
    viewerSource,
    'function autoLayoutSelectionCommandPlan(',
    'function suggestedAutoLayoutNode(',
  );
  const contextOwner = sourceBetween(
    viewerSource,
    "contextAction === 'remove-auto-layout' || contextAction === 'add-auto-layout'",
    "} else if (contextAction === 'mask-selection')",
  );
  const shortcutOwner = sourceBetween(
    viewerSource,
    "case 'layout.add-auto':",
    "case 'layout.distribute-horizontal':",
  );
  const updateOwner = viewerFunctionSource(viewerSource, 'updateNodeById');
  const batchOwner = viewerFunctionSource(viewerSource, 'applyMixedAutoLayoutEntries');

  assert.match(selectionOwner, /intent === 'remove' && activeStates\.some/);
  assert.match(selectionOwner, /plan\.intent === 'remove'[\s\S]*disableAutoLayoutNode\(node\)/);
  assert.match(selectionOwner, /historyLabel: plan\.intent === 'remove'[\s\S]*'remove auto layout'/);
  assert.match(selectionOwner, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(contextOwner, /runAutoLayoutSelectionCommand\(intent/);
  assert.match(contextOwner, /toggleNodeAutoLayout\(id, intent\)/);
  assert.match(shortcutOwner, /runAutoLayoutSelectionCommand\('remove'/);
  assert.match(updateOwner, /pushLocalHistorySnapshot\(options\.historyLabel/);
  assert.match(updateOwner, /applyMixedAutoLayoutEntries\(nextEntries, metadata \? \{/);
  assert.match(updateOwner, /inspectorMutationMetadata: metadata, commitHistory: \(\) => commitInspectorCapturedHistory\(capturedHistory\)/);
  assert.match(updateOwner, /refreshAfterNodeMutation/);
  assert.match(batchOwner, /mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/);
  const { wrapper } = exactLooseWrapperFixture();
  const scope = { scopeKey: 'fixture', pageId: wrapper.pageId, selectionKey: wrapper.id, available: true, editable: true };
  for (const [overrides, allowed] of [[{}, true], [{ locked: true }, false], [{ type: 'INSTANCE' }, false]]) {
    const node = { ...wrapper, ...overrides };
    const view = createLayoutTestPresentation({ nodeById: new Map([[node.id, node]]) }).read({ node });
    assert.equal(view.toggle.enabled, allowed);
    assert.equal(view.toggle.checked, true);
    const toggle = renderLayoutSnapshot(view).match(/<button\b[^>]*aria-label="Toggle auto layout"[^>]*>/)?.[0];
    assert.ok(toggle);
    assert.match(toggle, /role="checkbox"/);
    assert.match(toggle, /aria-checked="true"/);
    assert.equal(/disabled=""/.test(toggle), !allowed, 'the actual accessible React toggle exposes capability');
    let dispatched = 0;
    const execute = createInspectorLayoutCommandExecutor({ getContext: () => scope, read: () => view,
      flow(command) { assert.deepEqual(command, { kind: 'toggle-auto-layout' });dispatched += 1;return true; } });
    assert.equal(execute({ kind: 'toggle-auto-layout' }, { ...scope, isCurrent: () => true }), allowed);
    assert.equal(dispatched, allowed ? 1 : 0);
  }
});
