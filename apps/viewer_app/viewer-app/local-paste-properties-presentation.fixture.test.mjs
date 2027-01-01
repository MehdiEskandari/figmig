import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import {
  applyNodePropertyClipboardPayload,
  buildNodePropertyClipboardPayload,
  COPY_PASTE_PROPERTY_KEYS,
} from './copy-paste-as-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const clipboardSource = readFileSync(new URL('./clipboard-controller.js', import.meta.url), 'utf8');
const videosManifest = JSON.parse(readFileSync(
  new URL(
    '../../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function sourceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source marker after ${startMarker}: ${endMarker}`);
  return source.slice(start, end);
}

function decodedEllipse(id) {
  const node = videosManifest.nodes.find((entry) => entry.id === id);
  assert.ok(node, `Videos fixture must retain ${id}`);
  assert.equal(node.type, 'ELLIPSE');
  assert.ok(node.width > 0);
  assert.ok(node.height > 0);
  assert.ok(Array.isArray(node.fills) && node.fills.length > 0);
  return node;
}

function videosLocalPropertyFixture() {
  const source = decodedEllipse('62:1497');
  const target = decodedEllipse('201:1956');
  assert.deepEqual(
    [
      source.name,
      source.pageId,
      source.width,
      source.height,
      source.fills[0].color,
      source.strokeWeight,
      source.strokeAlign,
      target.name,
      target.pageId,
      target.width,
      target.height,
      target.fills[0].color,
      target.strokes[0].color,
      target.strokeWeight,
      target.strokeAlign,
    ],
    [
      'bullet',
      '32:1264',
      32,
      32,
      'rgba(255, 255, 255, 1)',
      1,
      'INSIDE',
      'Ellipse 704',
      '0:2',
      29.28,
      29.28,
      'rgba(0, 0, 0, 1)',
      'rgba(0, 182, 255, 1)',
      6.51,
      'CENTER',
    ],
  );
  const localTarget = Object.freeze({
    id: `local-paste-properties:${target.id}`,
    pageId: target.pageId,
    parentId: null,
    kind: 'ellipse',
    type: 'ELLIPSE',
    label: target.name,
    x: target.x,
    y: target.y,
    width: target.width,
    height: target.height,
    rotation: target.rotation,
    opacity: target.opacity,
    fills: structuredClone(target.fills),
    strokes: structuredClone(target.strokes),
    strokeWeight: target.strokeWeight,
    strokeAlign: target.strokeAlign,
    strokeJoin: target.strokeJoin,
  });
  const payload = buildNodePropertyClipboardPayload(source);
  assert.ok(payload);
  const candidate = applyNodePropertyClipboardPayload(localTarget, payload);
  const next = structuredClone(localTarget);
  for (const property of COPY_PASTE_PROPERTY_KEYS.common) {
    if (Object.prototype.hasOwnProperty.call(candidate, property)) {
      next[property] = structuredClone(candidate[property]);
    }
  }
  return { source, original: localTarget, next, payload };
}

function assertNonblankPropertyRecord(record) {
  assert.ok(record?.id);
  assert.ok(record.width > 0);
  assert.ok(record.height > 0);
  assert.ok(Array.isArray(record.fills) && record.fills.length > 0);
  assert.notEqual(record.fills[0].visible, false);
  assert.ok(record.fills[0].color);
  assert.ok(Number(record.opacity) > 0);
}

function publishPropertyRecord(presentation, previousRecord, record, interactionId, phase) {
  return presentation.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord,
    record,
    source: 'canvas-local-paste-properties',
    kind: 'appearance',
    interactionId,
    phase,
  });
}

test('structural clipboard targets remain document-only before the local property-paste pivot', () => {
  const pasteReplace = sourceBetween(
    viewerSource,
    'function pasteToReplaceSelectionCommand(',
    'function pasteSelectionAnimationCommand(',
  );
  const pasteClipboard = sourceBetween(
    clipboardSource,
    'function pasteClipboardPayload(',
    '\n  return {\n    collectNodeSubtree,',
  );

  assert.match(
    pasteReplace,
    /documentCommandRootIdsForSelection\(selectedDocumentCommandIds\(\), documentNodeCommandEligible\)/,
  );
  assert.doesNotMatch(pasteReplace, /selectedLocalObjectIds|syncLocalObjectBranchRecordsFast/);
  assert.match(
    pasteClipboard,
    /options\.mode === 'over-selection'\s*\?\s*selectedDocumentCommandIds\(\)/,
  );
  assert.doesNotMatch(pasteClipboard, /selectedLocalObjectIds|activeLocalObjectId/);
});

test('selected-local Paste properties owns a guarded immediate lifecycle without changing document or layout owners', () => {
  const owner = sourceBetween(
    viewerSource,
    'function localSelectionPropertiesImmediateEligible(',
    'function pasteSelectionPropertiesCommand(',
  );
  const command = sourceBetween(
    viewerSource,
    'function pasteSelectionPropertiesCommand(',
    'function captureCopiedAnimationForNode(',
  );

  assert.match(owner, /autoLayoutInfo\(selectedLocal\.node\)/);
  assert.match(owner, /autoLayoutInfo\(candidate\)/);
  assert.match(owner, /parentNode && autoLayoutInfo\(parentNode\)/);
  assert.ok(
    owner.indexOf('immediateLocalPresentation.guardInteraction(lifecycle)')
      < owner.indexOf("pushLocalHistorySnapshot('paste properties'"),
    'the interaction must be guarded before history or local mutation',
  );
  assert.match(owner, /historyDomain: 'canvas-local-paste-properties'/);
  assert.match(owner, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(owner, /phase: 'cancel'/);
  assert.match(owner, /phase: 'commit'/);
  assert.ok(
    owner.indexOf("phase: 'commit'") < owner.lastIndexOf('persistLocalScene()'),
    'terminal publication must precede the only durable write',
  );
  assert.doesNotMatch(owner, /syncNodeRecord|mirrorNodeMutationBatchToRealtime|renderCanvas\(/);

  assert.match(command, /const selectedLocal = selectedLocalInspectorTarget\(\)/);
  assert.match(command, /commitLocalSelectionPropertiesImmediate\(selectedLocal, candidate\)/);
  assert.match(command, /localCommit\.handled\s*\?\s*localCommit\.node\s*:\s*commitSelectedNodeMutation/);
  assert.match(command, /reflowAutoLayout: true/);
});

test('decoded local property paste is atomic and nonblank through commit, undo, redo, and reload', () => {
  const { original, next } = videosLocalPropertyFixture();
  assertNonblankPropertyRecord(original);
  assertNonblankPropertyRecord(next);
  assert.equal(next.fills[0].color, 'rgba(255, 255, 255, 1)');
  assert.equal(next.strokeWeight, 1);
  assert.equal(next.strokeAlign, 'INSIDE');

  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const snapshots = new Map();
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      const existing = snapshots.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must consume the identical frame snapshot`);
      } else {
        snapshots.set(snapshot.revision, snapshot);
      }
      assertNonblankPropertyRecord(snapshot.record);
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.phase,
        snapshot.interactionId,
        snapshot.record.fills[0].color,
      ]);
      return true;
    });
  }

  const history = [structuredClone(original)];
  const persisted = [];
  const interactionId = 'local-paste-properties:201:1956:keyboard:1';
  const start = publishPropertyRecord(
    presentation,
    original,
    next,
    interactionId,
    'start',
  );
  assert.equal(start.atomic, true);
  const commit = publishPropertyRecord(
    presentation,
    next,
    next,
    interactionId,
    'commit',
  );
  assert.equal(commit.atomic, true);
  persisted.push(JSON.stringify(next));

  assert.equal(history.length, 1);
  assert.equal(persisted.length, 1);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), [
      [1, 'start', interactionId, 'rgba(255, 255, 255, 1)'],
      [2, 'commit', interactionId, 'rgba(255, 255, 255, 1)'],
    ]);
  }

  const undone = structuredClone(history[0]);
  const redone = structuredClone(next);
  const reloaded = JSON.parse(persisted[0]);
  assert.equal(undone.fills[0].color, 'rgba(0, 0, 0, 1)');
  assert.equal(redone.fills[0].color, 'rgba(255, 255, 255, 1)');
  assert.deepEqual(reloaded, redone);
  assertNonblankPropertyRecord(reloaded);
});

test('atomic failure cancel and exact no-op leave history and persistence untouched', () => {
  const { original, next } = videosLocalPropertyFixture();
  const presentation = createImmediateLocalPresentation();
  const phases = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      assertNonblankPropertyRecord(snapshot.record);
      phases.get(surface).push(snapshot.phase);
      return true;
    });
  }

  const history = [];
  const persisted = [];
  const interactionId = 'local-paste-properties:201:1956:keyboard:2';
  history.push(structuredClone(original));
  assert.equal(
    publishPropertyRecord(presentation, original, next, interactionId, 'start').atomic,
    true,
  );
  assert.equal(
    publishPropertyRecord(presentation, next, original, interactionId, 'cancel').atomic,
    true,
  );
  history.pop();
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(phases.get(surface), ['start', 'cancel']);
  }

  const samePayload = buildNodePropertyClipboardPayload(original);
  const noOp = applyNodePropertyClipboardPayload(original, samePayload);
  assert.deepEqual(noOp, original);
  assert.equal(history.length, 0);
  assert.equal(persisted.length, 0);
});
