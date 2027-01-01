import { createInspectorLayoutScalarWriter } from './inspector-layout-native-commands.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { createInspectorPositionTransaction } from './inspector-position-transaction.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerAppRoot, 'viewer-app.js'), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function fixtureNode(nodeId) {
  const node = videosManifest.nodes.find((candidate) => candidate.id === nodeId);
  assert.ok(node, `Videos fixture must retain ${nodeId}`);
  return Object.freeze({ ...node });
}

function translationFixture() {
  const single = fixtureNode('557:1758');
  const peers = ['897:4059', '897:4063', '897:4067'].map(fixtureNode);
  assert.equal(single.name, 'Copy');
  assert.deepEqual(
    peers.map((node) => [node.name, node.parentId, node.x, node.y, node.width, node.height]),
    [
      ['left', '897:4058', 1908, 1310, 152, 320],
      ['middle', '897:4058', 2084, 1310, 152, 320],
      ['right', '897:4058', 2260, 1310, 152, 320],
    ],
  );
  return { peers, single };
}

function createPresentationHarness(records) {
  const presenter = createImmediateLocalPresentation();
  const events = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      events.push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        revision: snapshot.revision,
        surface,
        targetIds: snapshot.recordChanges.map((change) => change.targetId),
        xValues: snapshot.recordChanges.map((change) => change.record.x),
        canonicalX: [...state.values()].map(record => record.x),
      });
      return true;
    });
  }
  const state = new Map(records.map((record) => [record.id, record]));
  const versions = new Map(records.map(record => [record.id, 0]));
  const persisted = new Map();
  const history = [];
  const scope = Object.freeze({ scopeKey: 'fixture', pageId: records[0].pageId,
    selectionKey: records.map(record => record.id).join(','), available: true, editable: true });
  const operation = Object.freeze({ ...scope, isCurrent: () => true });
  let sourceWrites = 0;

  function publish(changes, metadata) {
    presenter.publish({
      owner: 'document', targetId: changes[0].id,
      previousRecord: changes[0].previousRecord, record: changes[0].record,
      relatedChanges: changes.map(change => ({ ...change, targetId: change.id })),
      source: 'inspector-position-continuous', kind: 'position',
      interactionId: metadata.interactionId,
      phase: metadata.phase === 'begin' ? 'start' : metadata.phase,
    });
  }
  function write(changes, metadata) {
    assert.equal(metadata.willWrite(changes), true, 'native batch is authorized before record writes');
    for (const change of changes) {
      state.set(change.id, change.record);
      versions.set(change.id, versions.get(change.id) + 1);
      sourceWrites += 1;
    }
    assert.equal(metadata.acknowledge(changes), true, 'whole native batch is acknowledged before publication');
    publish(changes, metadata);
    return true;
  }
  const transaction = createInspectorPositionTransaction({
    getContext: () => scope,
    capture: () => ({ value: state.get(records[0].id).x,
      targets: [...state].map(([id, record]) => ({ owner: 'document', id, record, version: versions.get(id) })),
      originals: new Map(state), historyLength: history.length }),
    readTarget: (_owner, id) => ({ record: state.get(id), version: versions.get(id) }),
    canEdit: () => true,
    prepare(captured) { history.push(new Map(captured.originals)); return true; },
    apply(captured, value, metadata) {
      const delta = value - captured.value;
      const changes = [...captured.originals].map(([id, original]) => ({ owner: 'document', id,
        previousRecord: state.get(id), record: Object.freeze({ ...original, x: original.x + delta }) }));
      return write(changes, metadata);
    },
    terminal(captured, metadata) {
      const changes = [...captured.originals].map(([id, original]) => ({ owner: 'document', id,
        previousRecord: state.get(id), record: metadata.phase === 'cancel' ? original : state.get(id) }));
      if (metadata.phase === 'cancel') {
        assert.equal(metadata.rollback, true);
        write(changes, metadata);
        history.splice(captured.historyLength);
      } else publish(changes, metadata);
      for (const [id, record] of state) persisted.set(id, JSON.stringify(record));
      return true;
    },
  });
  return { events, history, persisted, transaction, operation, state,
    reload: id => JSON.parse(persisted.get(id)), sourceWrites: () => sourceWrites,
    undo() { const snapshot = history.pop(); if (!snapshot) return false;
      state.clear(); snapshot.forEach((record, id) => state.set(id, record)); return true; },
  };
}

test('X/Y scrub and mixed multi-selection translation use the guarded fast presenter owner', () => {
  translationFixture();
  const typedOwner = sourceBetween('const inspectorPositionScalarWriter =', 'const executeInspectorPositionCommand =');
  const singlePosition = sourceBetween(
    'function commitSelectedBranchPositionValue(',
    'function updateSelectedNodeInteractive(',
  );
  const multiPosition = sourceBetween(
    'function commitInspectorSelectionTranslations(',
    'function commitInspectorSelectionMutation(',
  );
  const mixedSink = sourceBetween(
    'function syncInspectorSelectionRecordsFast(',
    'function commitInspectorSelectionTranslations(',
  );
  const canvasPresenter = sourceBetween(
    "immediateLocalPresentation.subscribe('canvas'",
    "immediateLocalPresentation.subscribe('selection'",
  );

  assert.match(typedOwner, /commitTranslations: commitInspectorSelectionTranslations/);
  assert.match(typedOwner, /commitBranchPosition: commitSelectedBranchPositionValue/);
  assert.match(typedOwner, /createInspectorPositionTransaction/);
  assert.match(typedOwner, /apply: applyInspectorPositionValue, terminal: finishInspectorPosition/);
  assert.match(singlePosition, /syncNodeBranchRecordsFast\(nextNodes, \{/);
  assert.match(singlePosition, /interactionId: options\.interactionId/);
  assert.match(singlePosition, /phase: options\.phase/);
  assert.match(singlePosition, /persist: options\.persist !== false/);
  assert.match(canvasPresenter, /snapshot\.kind === 'position'/);
  assert.match(canvasPresenter, /\.document-node-preview-root--position-branch/);
  assert.match(canvasPresenter, /syncDocumentNodePreviewInteractionVisuals\(state\.documentNodePreview\)/);
  const retainedPositionOwner = canvasPresenter.slice(
    canvasPresenter.indexOf('const retainedPositionPreview'),
    canvasPresenter.indexOf("snapshot.owner === 'document'\n        && snapshot.source === 'realtime-preview-cancel'"),
  );
  assert.doesNotMatch(retainedPositionOwner, /renderInteractiveInspectorPreviewLayer/);

  const guardIndex = multiPosition.indexOf('immediateLocalPresentation.guardInteraction(options)');
  const historyIndex = multiPosition.indexOf('pushLocalHistorySnapshot(');
  const fastIndex = multiPosition.indexOf('syncInspectorSelectionRecordsFast(');
  assert.ok(guardIndex >= 0 && guardIndex < historyIndex);
  assert.ok(historyIndex < fastIndex);
  assert.match(multiPosition, /state\.numericScrub\.historyCaptured = true/);
  assert.match(multiPosition, /inspectorPreview\.historyCaptured = true/);
  assert.match(multiPosition, /source: options\.source \|\| 'inspector-position-continuous'/);
  assert.match(multiPosition, /interactionId: options\.interactionId/);
  assert.match(multiPosition, /phase: options\.phase/);
  assert.match(mixedSink, /syncSceneMetadata\(\);/);
  assert.match(mixedSink, /if \(options\.persist === true\) \{\s+persistLocalScene\(\);/);
  assert.doesNotMatch(
    multiPosition.slice(fastIndex, multiPosition.indexOf('const previousNodesById')),
    /renderCanvas\(|renderInspector\(|renderSidebarPanel\(/,
  );

  let forwarded;
  const selection = { entries: [{ owner: 'document', sourceId: 'a' }], rootEntries: [] };
  const lifecycle = { interactionId: 'layout-spacing', phase: 'update', isCurrent: () => true };
  const writer = createInspectorLayoutScalarWriter({
    readSelection: () => ({ node: { id: 'a' }, selection }), format: String,
    spacingTranslations: () => new Map([['a', { dx: 12, dy: 0 }]]),
    commitTranslations: (actualSelection, translations, options) => {
      assert.equal(actualSelection, selection); assert.deepEqual(translations.get('a'), { dx: 12, dy: 0 });
      forwarded = options; return true;
    },
  });
  assert.equal(writer({ target: { kind: 'list-spacing', owner: 'selection', axis: 'x' } }, 12, lifecycle), true);
  assert.equal(forwarded.interactionId, lifecycle.interactionId);
  assert.equal(forwarded.phase, lifecycle.phase);
  assert.equal(forwarded.isCurrent, lifecycle.isCurrent);
  assert.equal(forwarded.source, 'inspector-layout-continuous');
  assert.equal(forwarded.history, false);
  assert.equal(forwarded.persist, false);
});

test('typed X/Y updates and terminal commit/cancel retain one interaction id without a terminal source write', () => {
  const { single } = translationFixture();
  const harness = createPresentationHarness([single]);
  const token = harness.transaction.begin('x', 'input', harness.operation);
  assert.ok(token);
  assert.equal(harness.transaction.preview(token, 136, harness.operation), true);
  assert.equal(harness.transaction.preview(token, 141, harness.operation), true);
  assert.equal(harness.transaction.finish(token, 'commit', harness.operation), true);

  assert.equal(harness.sourceWrites(), 2);
  assert.equal(harness.state.get(single.id).x, 141);
  assert.deepEqual(
    [...new Set(harness.events.map((event) => event.interactionId))],
    [token],
  );
  for (const [revision, phase, x] of [[1, 'start', 136], [2, 'update', 141], [3, 'commit', 141]]) {
    const frame = harness.events.filter((event) => event.revision === revision);
    assert.deepEqual(frame.map((event) => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((event) => event.phase === phase));
    assert.ok(frame.every((event) => event.xValues[0] === x));
  }

  const cancellation = harness.transaction.begin('x', 'input', harness.operation);
  assert.equal(harness.transaction.preview(cancellation, 147, harness.operation), true);
  assert.equal(harness.transaction.finish(cancellation, 'cancel', harness.operation), true);
  assert.equal(harness.state.get(single.id).x, 141);
  assert.equal(harness.reload(single.id).x, 141);
  assert.equal(harness.sourceWrites(), 4, 'cancel performs exactly one owned restoring write');
  assert.equal(harness.history.length, 1, 'cancel removes only its own history entry');
  assert.ok(harness.events.filter(event => event.interactionId === cancellation).some(event => event.phase === 'cancel'));

});

test('multi-selection translation publishes peers atomically, snapshots once, reloads committed state, and undo restores selection geometry', () => {
  const { peers } = translationFixture();
  const ids = peers.map((node) => node.id);
  const harness = createPresentationHarness(peers);
  const token = harness.transaction.begin('x', 'scrub', harness.operation);
  assert.equal(harness.transaction.preview(token, peers[0].x + 8, harness.operation), true);
  assert.equal(harness.transaction.preview(token, peers[0].x + 20, harness.operation), true);
  assert.equal(harness.transaction.finish(token, 'commit', harness.operation), true);
  assert.ok(harness.events.every(event => event.canonicalX.join(',') === event.xValues.join(',')),
    'every surface observes the entire installed batch, never a partially moved selection');

  assert.equal(harness.history.length, 1, 'one continuous translation owns one undo step');
  assert.equal(harness.sourceWrites(), 6, 'two source updates apply once to each of three records');
  const terminalFrame = harness.events.filter((event) => event.revision === 3);
  assert.deepEqual(terminalFrame.map((event) => event.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
  assert.ok(terminalFrame.every((event) => (
    event.phase === 'commit'
    && event.targetIds.join(',') === ids.join(',')
    && event.xValues.join(',') === '1928,2104,2280'
  )));
  assert.deepEqual(ids.map((id) => harness.reload(id).x), [1928, 2104, 2280]);
  assert.equal(harness.undo(), true);
  assert.deepEqual(ids.map((id) => harness.state.get(id).x), [1908, 2084, 2260]);
  assert.deepEqual(ids.map((id) => harness.state.get(id).id), ids, 'selection identities survive undo');
});

test('viewer connects native write acknowledgement and typed terminal publication without old DOM lifecycle owners', () => {
  const apply = sourceBetween('function applyInspectorPositionValue(', 'function finishInspectorPosition(');
  const terminal = sourceBetween('function finishInspectorPosition(', 'function publishInspectorPosition(');
  const install = sourceBetween('function installInspectorRecordPlan(', 'function syncInspectorSelectionRecordsFast(');
  assert.match(apply, /lifecycle\.willWrite\(changes\)/);
  assert.match(apply, /inspectorPositionScalarWriter\(captured, value, metadata\)/);
  assert.match(install, /options\.acknowledge\?\.\(plan\.changes\)/);
  assert.ok(install.indexOf('options.acknowledge?.(plan.changes)') < install.indexOf('publishContextMenu()'));
  assert.match(terminal, /metadata\.phase === 'cancel' \? captured\.originals : captured\.targets/);
  assert.match(terminal, /publishWhenUnchanged: true/);
  assert.match(terminal, /metadata\.isCurrent\(\)/);
  assert.doesNotMatch(terminal, /pushLocalHistorySnapshot/);
  for (const name of ['positionInspectorPresentationLifecycle', 'finishPositionInspectorPresentationInteraction',
    'rotationInspectorPresentationInteractionOptions', 'revertLiveInlinePositionField']) {
    assert.equal(viewerSource.includes(name), false, `${name} must not retain a second UI owner`);
  }
});
