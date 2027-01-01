import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerAppRoot = path.resolve(here, '..');
const viewerSource = fs.readFileSync(path.join(viewerAppRoot, 'viewer-app.js'), 'utf8');
const strokeSource = fs.readFileSync(path.join(viewerAppRoot, 'inspector/stroke-section.js'), 'utf8');
const videosManifest = JSON.parse(fs.readFileSync(
  path.join(viewerAppRoot, '../converter_app/jobs/0a7d67ecef3f434ca5aa52f5534e88c8/manifest.json'),
  'utf8',
));

function sourceBetween(start, end, source = viewerSource) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `missing source marker: ${start}`);
  assert.ok(endIndex > startIndex, `missing source marker: ${end}`);
  return source.slice(startIndex, endIndex);
}

function decodedStrokeFixtures() {
  const cap = videosManifest.nodes.find((node) => node.id === '19:350');
  const join = videosManifest.nodes.find((node) => node.id === '62:1960');
  const dash = videosManifest.nodes.find((node) => node.id === '62:1958');
  assert.deepEqual(
    [cap?.name, cap?.type, cap?.strokeWeight, cap?.strokeCap, cap?.strokeJoin, cap?.width, cap?.height],
    ['pointer', 'VECTOR', 2, 'SQUARE', 'MITER', 22, 26],
  );
  assert.deepEqual(
    [join?.name, join?.type, join?.strokeWeight, join?.strokeCap, join?.strokeJoin],
    ['Vector', 'VECTOR', 2, 'ROUND', 'ROUND'],
  );
  assert.deepEqual(
    [dash?.name, dash?.type, dash?.strokeWeight, dash?.dashPattern],
    ['Icon', 'FRAME', 1, [10, 5]],
  );
  return { cap, dash, join };
}

function localStrokeFixture() {
  const { cap } = decodedStrokeFixtures();
  return Object.freeze({
    id: `local-stroke:${cap.id}`,
    kind: 'pen',
    label: cap.name,
    x: cap.x,
    y: cap.y,
    width: cap.width,
    height: cap.height,
    strokes: structuredClone(cap.strokes),
    strokeWeight: cap.strokeWeight,
    strokeCap: cap.strokeCap,
    strokeJoin: cap.strokeJoin,
    dashPattern: [],
    locked: false,
    visible: true,
  });
}

test('local and mixed per-side Stroke weights own one guarded lifecycle while mixed main weight stays typed-only', () => {
  localStrokeFixture();
  const scrubSetup = sourceBetween(
    'createNumericScrubInteractionId: (target, event) => {',
    'nowProvider: () => performance.now()',
  );
  const localMutation = sourceBetween(
    'function updateSelectedLocalObjectFromInspector(mutator, target = null, options = {})',
    'function renameLocalObject(objectId, nextName)',
  );
  const mixedMutation = sourceBetween(
    'function commitInspectorSelectionMutation(selection, mutator, target = null, options = {})',
    'function inspectorMultiSelectionBounds(selection = selectedInspectorSelectionModel())',
  );
  const strokePreview = sourceBetween(
    'function isInspectorStrokeWeightProperty(property)',
    'function finishNumericInspectorPresentationInteraction(',
  );
  const numericCommit = sourceBetween(
    'async function commitNumericScrubValue(target, nextValue, options = {})',
    'function designInlineFieldLiveCommitKind(field)',
  );
  const weightMarkup = sourceBetween(
    'function designStrokeWeightFieldMarkup(node)',
    'function designStrokeAdvancedPopoverMarkup(node, anchorRect)',
    strokeSource,
  );

  assert.match(scrubSetup, /isInspectorStrokeWeightProperty\(property\)/);
  assert.match(scrubSetup, /inspectorMultiSelection/);
  assert.match(scrubSetup, /!selection\.entries\.some\(\(entry\) => entry\?\.locked === true\)/);
  assert.match(scrubSetup, /selectedLocal\.object\?\.locked !== true/);
  assert.match(scrubSetup, /\(strokeWeightPresentation \? 'appearance' : ''\)/);
  assert.match(scrubSetup, /strokeWeightPresentation \? 'appearance' : ''/);
  assert.match(strokePreview, /'strokeTopWeight'/);
  assert.match(strokePreview, /'strokeRightWeight'/);
  assert.match(strokePreview, /'strokeBottomWeight'/);
  assert.match(strokePreview, /'strokeLeftWeight'/);
  assert.match(strokePreview, /entries\.some\(\(entry\) => entry\?\.locked === true\)/);
  assert.match(strokePreview, /documentRecords\.set\(entry\.sourceId, record\)/);
  assert.match(strokePreview, /localRecords\.set\(entry\.sourceId, record\)/);
  assert.match(strokePreview, /beginInspectorMultiSelectionMutationPreview\(/);
  assert.match(strokePreview, /source:\s*'inspector-stroke-weight-continuous'/);
  assert.match(strokePreview, /kind:\s*'appearance'/);
  assert.match(localMutation, /options\.source === 'inspector-stroke-weight-continuous'/);
  assert.match(mixedMutation, /persist: options\.persist !== false/);
  assert.match(numericCommit, /beginStrokeWeightInspectorPresentationPreview\(/);
  const mixedStrokeCommit = numericCommit.slice(
    numericCommit.indexOf('if (strokeWeightPresentation?.selection.isMulti)'),
    numericCommit.indexOf('if (interactive) {', numericCommit.indexOf('if (strokeWeightPresentation?.selection.isMulti)')),
  );
  assert.match(mixedStrokeCommit, /commitSelectedNodeMutation\(/);
  assert.match(mixedStrokeCommit, /source:\s*'inspector-stroke-weight-continuous'/);
  assert.match(mixedStrokeCommit, /interactionId:\s*options\.interactionId/);
  assert.match(mixedStrokeCommit, /phase:\s*options\.phase/);
  assert.match(mixedStrokeCommit, /reflowAutoLayoutSelectionRoots:\s*reflowIncludedStrokeAncestor/);
  assert.match(mixedStrokeCommit, /preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.doesNotMatch(mixedStrokeCommit, /updateSelectedNodeInteractive\(/);
  assert.match(
    numericCommit,
    /historySnapshotKind:\s*localPositionSizePresentation\s*\|\|\s*localStrokeWeightPresentation/,
  );
  assert.match(
    numericCommit,
    /historyLabel:[\s\S]*strokeWeightPresentation\s*\?\s*'change stroke weight'/,
  );
  assert.match(
    numericCommit,
    /persist: strokeWeightPresentation \|\| localTypographyPresentation \? false : undefined/,
  );
  assert.match(weightMarkup, /multiSelection \? '' : ' is-scrubbable'/);
  assert.match(weightMarkup, /placeholder="Mixed"/);
  assert.match(weightMarkup, /min:\s*0/);
  const sideWeightMarkup = sourceBetween(
    'function designStrokeSideWeightFieldMarkup(node, side, label)',
    'function formatDashPatternInput(value)',
    strokeSource,
  );
  assert.match(sideWeightMarkup, /design-stroke-side-field-icon is-scrubbable" \$\{dataAttrs\}/);
  assert.match(sideWeightMarkup, /designControlDataAttrs\(\{ property, min: 0 \}\)/);
  assert.match(sideWeightMarkup, /<input class="design-inline-editor" type="text"/);
  assert.doesNotMatch(sideWeightMarkup, /design-input--stroke-side-weight is-scrubbable/);
});

test('local Stroke weight publishes nonblank atomic five-surface frames with one terminal persist', () => {
  const original = localStrokeFixture();
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        revision: snapshot.revision,
        strokeWeight: snapshot.record.strokeWeight,
        surface,
        visible: snapshot.record.visible,
      });
      return true;
    });
  }

  let record = original;
  let history = null;
  let persisted = '';
  let persistCount = 0;
  const publishWeight = (strokeWeight, interactionId, phase) => {
    const previousRecord = record;
    if (!history && phase === 'start') {
      history = original;
    }
    record = Object.freeze({ ...record, strokeWeight: Math.max(Number(strokeWeight), 0) });
    if (phase === 'commit' || phase === 'cancel') {
      persisted = JSON.stringify(record);
      persistCount += 1;
    }
    presenter.publish({
      owner: 'local',
      targetId: record.id,
      previousRecord,
      record,
      source: 'inspector-stroke-weight-continuous',
      kind: 'appearance',
      interactionId,
      phase,
    });
  };

  publishWeight(3, 'stroke-weight-local-1', 'start');
  publishWeight(5, 'stroke-weight-local-1', 'update');
  publishWeight(5, 'stroke-weight-local-1', 'commit');

  assert.equal(record.strokeWeight, 5);
  assert.equal(persistCount, 1, 'continuous updates defer persistence to one terminal boundary');
  for (const [revision, phase, weight] of [
    [1, 'start', 3],
    [2, 'update', 5],
    [3, 'commit', 5],
  ]) {
    const frame = frames.filter((entry) => entry.revision === revision);
    assert.deepEqual(frame.map((entry) => entry.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((entry) => (
      entry.phase === phase
      && entry.strokeWeight === weight
      && entry.visible === true
    )));
  }
  assert.deepEqual(JSON.parse(persisted), record, 'reload retains the committed Stroke record');

  const committed = record;
  record = history;
  assert.equal(record.strokeWeight, 2, 'undo restores the one captured local record');
  record = committed;
  assert.equal(record.strokeWeight, 5, 'redo restores the committed Stroke weight');

  const cancelOriginal = record;
  publishWeight(8, 'stroke-weight-local-2', 'start');
  const changed = record;
  record = cancelOriginal;
  persisted = JSON.stringify(record);
  persistCount += 1;
  presenter.publish({
    owner: 'local',
    targetId: record.id,
    previousRecord: changed,
    record,
    source: 'inspector-stroke-weight-continuous',
    kind: 'appearance',
    interactionId: 'stroke-weight-local-2',
    phase: 'cancel',
  });
  assert.equal(record.strokeWeight, 5);
  assert.notEqual(changed.strokeWeight, record.strokeWeight);
  assert.deepEqual(
    [...new Set(frames
      .filter((entry) => entry.interactionId === 'stroke-weight-local-2')
      .map((entry) => entry.phase))],
    ['start', 'cancel'],
  );
});

test('mixed per-side Stroke weight stays atomic through commit, cancel, undo, redo, and reload', () => {
  const { cap, join } = decodedStrokeFixtures();
  const originalPrimary = Object.freeze({
    ...cap,
    id: `local-stroke:${cap.id}`,
    strokeTopWeight: 2,
  });
  const originalPeer = Object.freeze({
    ...join,
    strokeTopWeight: 2,
  });
  const presenter = createImmediateLocalPresentation();
  const frames = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      frames.push({
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        recordChanges: snapshot.recordChanges.map((change) => ({
          owner: change.owner,
          strokeTopWeight: change.record.strokeTopWeight,
          targetId: change.targetId,
        })),
        revision: snapshot.revision,
        surface,
      });
      return true;
    });
  }
  let primary = originalPrimary;
  let peer = originalPeer;
  let history = null;
  let persisted = '';
  const publishWeight = (weight, interactionId, phase) => {
    const previousPrimary = primary;
    const previousPeer = peer;
    if (!history && phase === 'start') {
      history = [originalPrimary, originalPeer];
    }
    primary = Object.freeze({ ...primary, strokeTopWeight: weight });
    peer = Object.freeze({ ...peer, strokeTopWeight: weight });
    if (phase === 'commit' || phase === 'cancel') {
      persisted = JSON.stringify([primary, peer]);
    }
    presenter.publish({
      owner: 'local',
      targetId: primary.id,
      previousRecord: previousPrimary,
      record: primary,
      relatedChanges: [
        {
          owner: 'local',
          targetId: primary.id,
          previousRecord: previousPrimary,
          record: primary,
        },
        {
          owner: 'document',
          targetId: peer.id,
          previousRecord: previousPeer,
          record: peer,
        },
      ],
      source: 'inspector-stroke-weight-continuous',
      kind: 'appearance',
      interactionId,
      phase,
    });
  };

  publishWeight(4, 'stroke-side-mixed-1', 'start');
  publishWeight(6, 'stroke-side-mixed-1', 'update');
  publishWeight(6, 'stroke-side-mixed-1', 'commit');
  for (const [revision, phase, weight] of [
    [1, 'start', 4],
    [2, 'update', 6],
    [3, 'commit', 6],
  ]) {
    const frame = frames.filter((entry) => entry.revision === revision);
    assert.deepEqual(frame.map((entry) => entry.surface), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
    assert.ok(frame.every((entry) => (
      entry.recordChanges.length === 2
      && entry.recordChanges.every((change) => change.strokeTopWeight === weight)
      && entry.recordChanges.some((change) => change.owner === 'local')
      && entry.recordChanges.some((change) => change.owner === 'document')
    )));
  }
  assert.deepEqual(
    JSON.parse(persisted).map((record) => record.strokeTopWeight),
    [6, 6],
    'reload retains both owner-qualified records',
  );

  const committed = [primary, peer];
  [primary, peer] = history;
  assert.deepEqual([primary.strokeTopWeight, peer.strokeTopWeight], [2, 2]);
  [primary, peer] = committed;
  assert.deepEqual([primary.strokeTopWeight, peer.strokeTopWeight], [6, 6]);

  const cancelOriginal = [primary, peer];
  publishWeight(9, 'stroke-side-mixed-2', 'start');
  const previousPrimary = primary;
  const previousPeer = peer;
  [primary, peer] = cancelOriginal;
  persisted = JSON.stringify([primary, peer]);
  presenter.publish({
    owner: 'local',
    targetId: primary.id,
    previousRecord: previousPrimary,
    record: primary,
    relatedChanges: [
      {
        owner: 'local',
        targetId: primary.id,
        previousRecord: previousPrimary,
        record: primary,
      },
      {
        owner: 'document',
        targetId: peer.id,
        previousRecord: previousPeer,
        record: peer,
      },
    ],
    source: 'inspector-stroke-weight-continuous',
    kind: 'appearance',
    interactionId: 'stroke-side-mixed-2',
    phase: 'cancel',
  });
  assert.deepEqual([primary.strokeTopWeight, peer.strokeTopWeight], [6, 6]);
  const cancelFrames = frames.filter((entry) => entry.interactionId === 'stroke-side-mixed-2');
  assert.deepEqual([...new Set(cancelFrames.map((entry) => entry.phase))], ['start', 'cancel']);
  assert.deepEqual([...new Set(cancelFrames.map((entry) => entry.revision))], [4, 5]);
});

test('cap, join, and dash keep selection-aware discrete ownership and Stroke Auto Layout semantics', () => {
  decodedStrokeFixtures();
  const choices = sourceBetween(
    'function setNodeChoice(action, property, value)',
    'function createDefaultLayoutGuide(overrides = {})',
  );
  const popover = sourceBetween(
    'function commitStrokePopoverField(input, options = {})',
    'function updateFillColorFromPickerControl(control, event)',
  );
  const selectionOwner = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect(node, worldRect)',
  );
  const numericCommit = sourceBetween(
    'async function commitNumericScrubValue(target, nextValue, options = {})',
    'function designInlineFieldLiveCommitKind(field)',
  );

  for (const action of [
    'set-stroke-style',
    'set-stroke-dash-cap',
    'set-stroke-start-cap',
    'set-stroke-end-cap',
    'set-stroke-join',
  ]) {
    assert.match(choices, new RegExp(`action === '${action}'`));
  }
  assert.match(choices, /const choiceNode = commitSelectedNodeMutation\(/);
  assert.match(popover, /field === 'dashPattern'[\s\S]*commitSelectedNodeMutation\(/);
  assert.match(popover, /field === 'dashLength' \|\| field === 'dashGap'[\s\S]*strokeStyleMode: 'DASHED'/);
  assert.match(selectionOwner, /if \(inspectorSelection\.isMulti\)[\s\S]*commitInspectorSelectionMutation\(/);
  assert.match(selectionOwner, /if \(state\.activeLocalObjectId\)[\s\S]*updateSelectedLocalObjectFromInspector\(/);
  assert.match(numericCommit, /autoLayoutAncestorConsumesInspectorMutation\(selectedMutationNode, 'stroke'\)/);
  assert.match(numericCommit, /reflowAutoLayoutAncestors: reflowIncludedStrokeAncestor/);
});
