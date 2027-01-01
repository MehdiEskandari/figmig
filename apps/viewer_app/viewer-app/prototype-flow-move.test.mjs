import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { parseAst } from 'rolldown/parseAst';
import * as Y from 'yjs';

import {
  prototypeFlowStartingPointDropDestinationId,
  prototypeFlowStartingPointMoveRecords,
} from './prototype-flow-move.js';
import { prototypeFlowDeepLink } from './prototype-flow-list.js';
import { choosePrototypeStartingFrame } from './prototype-playback-utils.js';
import { createVisibilityLockUtils } from '../core/visibility-lock-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import { projectPrototypeFixture, prototypeTestUi, renderPrototypeComponent } from './prototype-react-render-test-support.mjs';
import {
  sharedRecordToPlain,
  writeSharedRecord,
} from './realtime-record-map.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(
  path.resolve(dirname, '../viewer-app.js'),
  'utf8',
);
const { code: prototypeHostSource } = await transform(fs.readFileSync(
  new URL('../src/features/inspector-prototype/host.tsx', import.meta.url), 'utf8',
), { loader: 'tsx', jsx: 'automatic', format: 'esm', target: 'esnext' });
const manifest = JSON.parse(fs.readFileSync(
  path.resolve(
    dirname,
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
  ),
  'utf8',
));

function fixtureNode(nodeId) {
  const node = manifest.nodes.find((candidate) => candidate.id === nodeId);
  assert.ok(node, `missing Videos fixture node ${nodeId}`);
  return node;
}

function syncPeerUpdate(source, destination, origin = 'remote-peer') {
  const update = Y.encodeStateAsUpdateV2(
    source,
    Y.encodeStateVector(destination),
  );
  Y.applyUpdateV2(destination, update, origin);
}

function writeNode(records, nodeId, record) {
  writeSharedRecord(records, nodeId, record, {
    createMap: () => new Y.Map(),
    createText: () => new Y.Text(),
  });
}

function elements(root) {
  const pending = [root], result = [];
  while (pending.length) {
    const element = pending.pop();
    if (Array.isArray(element)) { pending.push(...element);continue; }
    if (!element || typeof element !== 'object' || !element.props) continue;
    result.push(element);pending.push(element.props.children);
  }
  return result;
}

test('Videos Start flow moves from 524:1790 to top-level Auto play without changing its identity', () => {
  const source = fixtureNode('524:1790');
  const destination = fixtureNode('1045:2261');
  assert.equal(source.parentId, '32:1261');
  assert.equal(destination.parentId, '32:1261');
  assert.equal(source.type, 'FRAME');
  assert.equal(destination.type, 'FRAME');
  assert.deepEqual(source.prototypeStartingPoint, {
    name: 'Start',
    position: '#',
  });
  assert.equal(destination.prototypeStartingPoint, undefined);

  const moved = prototypeFlowStartingPointMoveRecords(source, destination);
  assert.ok(moved);
  assert.equal(moved.sourceAfter.prototypeStartingPoint, undefined);
  assert.deepEqual(
    moved.destinationAfter.prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  assert.notEqual(
    moved.destinationAfter.prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  assert.equal(moved.destinationAfter.id, '1045:2261');
  assert.equal(source.prototypeStartingPoint.name, 'Start');
  assert.equal(destination.prototypeStartingPoint, undefined);
});

test('move preserves name, description, decoded metadata, and nested identity fields', () => {
  const source = {
    id: 'source',
    pageId: 'page',
    parentId: 'page',
    type: 'FRAME',
    prototypeStartingPoint: {
      name: 'Checkout',
      description: 'Complete the order.',
      descriptionHtml: '<p>Complete the <strong>order</strong>.</p>',
      position: '!',
      identity: {
        stableId: 'flow-checkout',
      },
    },
  };
  const destination = {
    id: 'destination',
    pageId: 'page',
    parentId: 'page',
    type: 'FRAME',
    name: 'Confirmation',
  };
  const moved = prototypeFlowStartingPointMoveRecords(source, destination);
  assert.ok(moved);
  assert.deepEqual(
    moved.destinationAfter.prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  assert.notEqual(
    moved.destinationAfter.prototypeStartingPoint.identity,
    source.prototypeStartingPoint.identity,
  );
  assert.equal(moved.sourceAfter.prototypeStartingPoint, undefined);
  assert.equal(
    prototypeFlowStartingPointMoveRecords(source, source),
    null,
  );
  assert.equal(
    prototypeFlowStartingPointMoveRecords(
      { ...source, prototypeStartingPoint: undefined },
      destination,
    ),
    null,
  );
});

test('badge drop resolves nested hits to another current-page top-level frame', () => {
  const nodes = new Map([
    ['page', { id: 'page', type: 'CANVAS' }],
    ['source', {
      id: 'source',
      pageId: 'page',
      parentId: 'page',
      type: 'FRAME',
    }],
    ['destination', {
      id: 'destination',
      pageId: 'page',
      parentId: 'page',
      type: 'FRAME',
    }],
    ['nested', {
      id: 'nested',
      pageId: 'page',
      parentId: 'destination',
      type: 'TEXT',
    }],
    ['other-page-frame', {
      id: 'other-page-frame',
      pageId: 'other-page',
      parentId: 'other-page',
      type: 'FRAME',
    }],
  ]);
  const destinationFor = (hitNodeId) => prototypeFlowStartingPointDropDestinationId({
    sourceNodeId: 'source',
    hitNodeId,
    pageId: 'page',
    getNodeById: (nodeId) => nodes.get(nodeId) || null,
  });

  assert.equal(destinationFor('destination'), 'destination');
  assert.equal(destinationFor('nested'), 'destination');
  assert.equal(destinationFor('source'), '');
  assert.equal(destinationFor('page'), '');
  assert.equal(destinationFor('other-page-frame'), '');
  assert.equal(destinationFor('missing'), '');
});

test('move converges through undo, redo, receiver ingress, reload, preview start, and deep link', () => {
  const source = fixtureNode('524:1790');
  const destination = fixtureNode('1045:2261');
  const author = new Y.Doc();
  const authorNodes = author.getMap('nodes');
  author.transact(() => {
    writeNode(authorNodes, source.id, source);
    writeNode(authorNodes, destination.id, destination);
  }, 'fixture-bootstrap');

  const receiver = new Y.Doc();
  syncPeerUpdate(author, receiver, 'remote-bootstrap');
  const receiverNodes = receiver.getMap('nodes');
  const authorUndo = new Y.UndoManager([authorNodes], {
    trackedOrigins: new Set(['viewer-node']),
    captureTimeout: 0,
  });
  const receiverUndo = new Y.UndoManager([receiverNodes], {
    trackedOrigins: new Set(['viewer-node']),
  });
  let receiverOutboxWrites = 0;
  receiver.on('updateV2', (_update, origin) => {
    if (origin === 'viewer-node') receiverOutboxWrites += 1;
  });

  const moved = prototypeFlowStartingPointMoveRecords(source, destination);
  author.transact(() => {
    writeNode(authorNodes, source.id, moved.sourceAfter);
    writeNode(authorNodes, destination.id, moved.destinationAfter);
  }, 'viewer-node');
  authorUndo.stopCapturing();
  syncPeerUpdate(author, receiver);

  const receivedSource = sharedRecordToPlain(receiverNodes.get(source.id));
  const receivedDestination = sharedRecordToPlain(receiverNodes.get(destination.id));
  assert.equal(receivedSource.prototypeStartingPoint, undefined);
  assert.deepEqual(
    receivedDestination.prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  const receivedById = new Map([
    [receivedSource.id, receivedSource],
    [receivedDestination.id, receivedDestination],
  ]);
  assert.equal(
    choosePrototypeStartingFrame({
      nodes: [receivedSource, receivedDestination],
      pages: [{
        id: '32:1261',
        topLevelIds: [source.id, destination.id],
      }],
      pageId: '32:1261',
      getNodeById: (nodeId) => receivedById.get(nodeId) || null,
    })?.id,
    destination.id,
  );
  const movedLink = prototypeFlowDeepLink(
    'http://127.0.0.1:8123/design/?doc=videos',
    receivedDestination,
  );
  assert.match(movedLink, /selection=1045-2261/);
  assert.match(movedLink, /flow=1045-2261/);

  authorUndo.undo();
  syncPeerUpdate(author, receiver);
  assert.deepEqual(
    sharedRecordToPlain(receiverNodes.get(source.id)).prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  assert.equal(
    sharedRecordToPlain(receiverNodes.get(destination.id)).prototypeStartingPoint,
    undefined,
  );

  authorUndo.redo();
  syncPeerUpdate(author, receiver);
  assert.equal(
    sharedRecordToPlain(receiverNodes.get(source.id)).prototypeStartingPoint,
    undefined,
  );
  assert.deepEqual(
    sharedRecordToPlain(receiverNodes.get(destination.id)).prototypeStartingPoint,
    source.prototypeStartingPoint,
  );

  const reload = new Y.Doc();
  Y.applyUpdateV2(reload, Y.encodeStateAsUpdateV2(receiver), 'reload');
  assert.equal(
    sharedRecordToPlain(reload.getMap('nodes').get(source.id)).prototypeStartingPoint,
    undefined,
  );
  assert.deepEqual(
    sharedRecordToPlain(reload.getMap('nodes').get(destination.id)).prototypeStartingPoint,
    source.prototypeStartingPoint,
  );
  assert.equal(receiverUndo.undoStack.length, 0);
  assert.equal(receiverOutboxWrites, 0);
});

test('Inspector move uses one two-record history step and retains preview and link owners', () => {
  const moveSource = viewerFunctionSource(viewerSource, 'movePrototypeFlowStartingPoint');
  assert.match(moveSource, /mutationMetadata && \(!mutationMetadata\.isCurrent\(\) \|\| !viewerSessionAllowsMutation\(\)/);
  assert.match(moveSource, /prepareInspectorSessionMutation\(mutationMetadata\)/);
  assert.match(moveSource, /!prototypeNodeCanOwnFlowStartingPoint\(source\)[\s\S]*?!prototypeNodeCanOwnFlowStartingPoint\(destination\)/);
  assert.match(moveSource, /nodeEffectivelyLocked\(source\)[\s\S]*?nodeEffectivelyLocked\(destination\)/);
  assert.match(moveSource, /prototypeFlowStartingPointMoveRecords\(source, destination/);
  assert.match(
    moveSource,
    /documentNodeChangesHistorySnapshot\('move prototype flow starting point', changes, 'before'\)/,
  );
  assert.match(
    moveSource,
    /if \(!mutationMetadata\) pushDocumentNodeChangesHistorySnapshot\('move prototype flow starting point', changes\)/,
  );
  assert.match(moveSource, /\{ nodeId: source\.id, before: source, after: afterSource \}/);
  assert.match(
    moveSource,
    /\{ nodeId: destination\.id, before: destination, after: afterDestination \}/,
  );
  assert.match(
    moveSource,
    /applyMixedAutoLayoutEntries\(\[\s*\{ nodeId: source\.id, node: afterSource \},\s*\{ nodeId: destination\.id, node: afterDestination \},\s*\], mutationMetadata \? \{ inspectorMutationMetadata: mutationMetadata,\s*commitHistory: \(\) => commitInspectorCapturedHistory\(capturedHistory\) \} : \{\}\)/,
  );
  assert.match(moveSource, /if \(applied\?\.installed === false\) return false/);
  assert.match(moveSource, /refreshAfterNodeMutation\(\{/);
  assert.match(moveSource, /persistLocalScene\(\);/);
  assert.match(moveSource, /mutationMetadata\.isCurrent\(\)\) mutationMetadata\.deferNavigation\?\.\(destination\.id\)/);
  assert.match(moveSource, /navigateSelection\(destination\.id, \{ scroll: false \}\);/);
  const finish = viewerFunctionSource(viewerSource, 'finishPrototypeCanvasFlowStartingPointDrag');
  assert.match(
    finish,
    /const destinationNodeId = prototypeFlowStartingPointDropDestinationId\(\{[\s\S]*?sourceNodeId: drag\.nodeId,[\s\S]*?hitNodeId,[\s\S]*?pageId: currentPage\(\)\?\.id \|\| ''/,
  );
  assert.match(
    finish,
    /const changed = destinationNodeId\s*\? movePrototypeFlowStartingPoint\(drag\.nodeId, destinationNodeId\)/,
  );

  const source = fixtureNode('524:1790'), destination = fixtureNode('1045:2261');
  const page = manifest.pages.find(entry => entry.id === source.pageId);
  const snapshot = projectPrototypeFixture({ page, node: source, nodes: [source, destination] });
  assert.equal(snapshot.startingPoint.nodeId, source.id);
  assert.equal(snapshot.startingPoint.destinations.find(option => option.value === destination.id)?.label, destination.name);
  const token = 'captured-flow-move', calls = [], focus = [], anchor = {};
  let current = true;
  const state = { menu: 'flow-destination', snapshot, command(receipt, value) { calls.push({ receipt, value });return true; } };
  const store = { getState: () => state };
  const command = Function('token', 'store', `${viewerFunctionSource(prototypeHostSource, 'command')};return command;`)(token, store);
  const choose = Function('token', 'store', 'current', 'menuAnchor', 'command', 'refocus',
    `${viewerFunctionSource(prototypeHostSource, 'choose')};return choose;`)(token, store, () => current,
    { current: { token, element: anchor } }, command, (...args) => focus.push(args));
  const menuProps = { menu: 'flow-destination', options: snapshot.startingPoint.destinations,
    value: source.id, menuRef: null, choose, keydown() {} };
  const markup = renderPrototypeComponent('InspectorPrototypeOptionMenu', menuProps);
  assert.match(markup, /role="listbox" aria-label="Flow starting point options"/);
  assert.ok(markup.includes(`data-prototype-flow-destination="${destination.id}"`));
  const target = elements(prototypeTestUi.InspectorPrototypeOptionMenu(menuProps))
    .find(element => element.props['data-prototype-flow-destination'] === destination.id);
  assert.ok(target, 'the actual Atomic menu publishes the native projected destination');
  target.props.onClick();
  assert.deepEqual(calls, [{ receipt: token, value: { kind: 'flow-move', destinationId: destination.id } }]);
  assert.deepEqual(focus, [[token, anchor]]);
  current = false;target.props.onClick();
  assert.equal(calls.length, 1, 'the actual host rejects an option callback after its scope retires');
  current = true;choose('flow-destination', 'missing-destination');
  assert.equal(calls.length, 1, 'the actual host rejects an option outside the fresh native projection');

  const native = viewerFunctionSource(viewerSource, 'createNativeInspectorPrototype');
  assert.match(
    native,
    /case 'flow-move': return canonical && movePrototypeFlowStartingPoint\(node\.id, command\.destinationId, \{ \.\.\.metadata,/,
  );
  assert.match(
    native,
    /deferNavigation\(destinationId\)[\s\S]*?deferInspectorPrototypeCommand\(operation, destination, \(\) => navigateSelection\(destinationId, \{ scroll: false \}\)\)/,
  );
  assert.match(viewerFunctionSource(viewerSource, 'deferInspectorPrototypeCommand'), /!operation\.isCurrent\(\)[\s\S]*?nodeById\.get\(node\.id\) !== node/);
  assert.match(
    viewerFunctionSource(viewerSource, 'previewPrototypeCanvasFlowStartingPoint'),
    /prototypeFlowPreviewSession\(window\.location\.href, node\)[\s\S]*?openPrototypeInlinePreview\(session\)/,
  );
  assert.match(
    viewerFunctionSource(viewerSource, 'prototypeFlowLink'),
    /prototypeFlowDeepLink\(window\.location\.href, node\)/,
  );
});

test('native Flow move denies all post-install effects after a failed installer and orders accepted effects', () => {
  const source = fixtureNode('524:1790'), destination = fixtureNode('1045:2261');
  const records = new Map([[source.id, source], [destination.id, destination]]);
  const before = structuredClone([...records]), calls = [];
  const page = manifest.pages.find(entry => entry.id === source.pageId);
  const canOwn = Function('currentPage', `${viewerFunctionSource(viewerSource, 'prototypeNodeCanOwnFlowStartingPoint')};return prototypeNodeCanOwnFlowStartingPoint;`)(() => page);
  const { nodeEffectivelyLocked } = createVisibilityLockUtils({ getNodeById: id => records.get(id) });
  const moveSource = viewerFunctionSource(viewerSource, 'movePrototypeFlowStartingPoint');
  const ports = {
    nodeById: records, prototypeNodeCanOwnFlowStartingPoint: canOwn, nodeEffectivelyLocked,
    prototypeFlowStartingPointMoveRecords, cloneLocalObject: structuredClone,
    // Observe the ordinary canvas history handoff; do not replace or claim an
    // accepted native installer, metadata ACK, or committed history entry.
    pushDocumentNodeChangesHistorySnapshot(label, changes) {
      calls.push('history-handoff');
      assert.equal(label, 'move prototype flow starting point');
      assert.equal(changes.length, 2);
      assert.deepEqual(changes.map(change => change.before), [source, destination]);
    },
    applyMixedAutoLayoutEntries(entries, options) {
      calls.push('install-denied');
      assert.deepEqual(entries.map(entry => entry.nodeId), [source.id, destination.id]);
      assert.equal(entries[0].node.prototypeStartingPoint, undefined);
      assert.deepEqual(entries[1].node.prototypeStartingPoint, source.prototypeStartingPoint);
      assert.deepEqual(options, {});
      return { installed: false };
    },
    refreshAfterNodeMutation: () => assert.fail('failed installation cannot refresh'),
    persistLocalScene: () => assert.fail('failed installation cannot persist'),
    navigateSelection: () => assert.fail('failed installation cannot navigate'),
  };
  const move = Function(...Object.keys(ports), `${moveSource};return movePrototypeFlowStartingPoint;`)(...Object.values(ports));
  assert.equal(move(source.id, destination.id), false);
  assert.deepEqual(calls, ['history-handoff', 'install-denied']);
  assert.deepEqual([...records], before, 'the denied batch leaves both complete canonical records intact');

  // The installed declaration, not a success stub, proves the ordering for
  // both the ordinary navigation and captured deferred-navigation branches.
  const declaration = parseAst(moveSource).body[0], statements = declaration.body.body;
  const at = index => moveSource.slice(statements[index].start, statements[index].end);
  const callStatement = name => statements.findIndex(statement => statement.type === 'ExpressionStatement'
    && statement.expression.type === 'CallExpression' && statement.expression.callee.name === name);
  const installation = statements.findIndex(statement => statement.type === 'VariableDeclaration'
    && statement.declarations.some(entry => entry.id.name === 'applied' && entry.init?.callee?.name === 'applyMixedAutoLayoutEntries'));
  assert.ok(installation >= 0);
  const denial = installation + 1;
  assert.equal(statements[denial].type, 'IfStatement');
  assert.match(at(denial), /^if \(applied\?\.installed === false\) return false;/);
  const refresh = callStatement('refreshAfterNodeMutation'), persistence = callStatement('persistLocalScene');
  const navigation = statements.findIndex(statement => statement.type === 'IfStatement'
    && statement.test.type === 'Identifier' && statement.test.name === 'mutationMetadata');
  assert.ok(denial < refresh && refresh < persistence && persistence < navigation,
    'installation denial precedes refresh, and accepted refresh precedes persistence and navigation');
  assert.match(at(navigation), /mutationMetadata\.isCurrent\(\)\) mutationMetadata\.deferNavigation\?\.\(destination\.id\)/);
  assert.match(at(navigation), /else navigateSelection\(destination\.id, \{ scroll: false \}\)/);
});
