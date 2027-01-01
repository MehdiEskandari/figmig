import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';
import { computeAutoLayoutReflow } from './auto-layout-reflow-utils.js';
import { nativeTextResizeMetrics } from './native-text-tool-utils.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `missing source boundary ${endMarker}`);
  return viewerSource.slice(start, end);
}

function decodedNode(nodeId) {
  const node = iosManifest.nodes.find((entry) => entry?.id === nodeId);
  assert.ok(node, `missing decoded iOS node ${nodeId}`);
  return node;
}

function localAutoHeightFixture() {
  const decodedParent = decodedNode('9:1606');
  const decodedTitle = decodedNode('9:1607');
  const decodedText = decodedNode('9:1608');
  assert.deepEqual({
    parent: [
      decodedParent.name,
      decodedParent.type,
      decodedParent.layoutMode,
      decodedParent.width,
      decodedParent.height,
      decodedParent.itemSpacing,
    ],
    text: [
      decodedText.name,
      decodedText.type,
      decodedText.parentId,
      decodedText.width,
      decodedText.height,
      decodedText.textAutoResize,
      decodedText.fontFamily,
      decodedText.fontSize,
      decodedText.lineHeight,
    ],
  }, {
    parent: ['Content', 'FRAME', 'VERTICAL', 273, 92, 2],
    text: ['✏️ Desc.', 'TEXT', '9:1606', 241, 36, 'HEIGHT', 'SF Pro Text', 13, 18],
  });

  const parentId = `local-text-bounds-parent:${decodedParent.id}`;
  const titleId = `local-text-bounds:${decodedTitle.id}`;
  const textId = `local-text-bounds:${decodedText.id}`;
  return {
    parent: Object.freeze({
      ...structuredClone(decodedParent),
      id: parentId,
      parentId: null,
      kind: 'frame',
      label: decodedParent.name,
      layoutSizingHorizontal: 'FIXED',
      layoutSizingVertical: 'HUG',
      locked: false,
      visible: true,
    }),
    title: Object.freeze({
      ...structuredClone(decodedTitle),
      id: titleId,
      parentId,
      kind: 'text',
      label: decodedTitle.name,
      locked: false,
      visible: true,
    }),
    text: Object.freeze({
      ...structuredClone(decodedText),
      id: textId,
      parentId,
      kind: 'text',
      label: decodedText.name,
      lineHeightPx: decodedText.lineHeight,
      locked: false,
      visible: true,
    }),
  };
}

function assertVisibleRecord(record) {
  assert.ok(record?.id);
  assert.notEqual(record.visible, false);
  assert.ok(Number(record.width) > 0);
  assert.ok(Number(record.height) > 0);
  if (String(record.kind || '').toLowerCase() === 'text') {
    assert.ok(String(record.text || '').length > 0);
  }
}

test('local inline content and Inspector width owners include auto-height ancestor reflow', () => {
  localAutoHeightFixture();
  const inputOwner = sourceBetween(
    'function syncLocalTextEditorInput(textarea)',
    'function documentTextOnPathTargetAtClientPoint',
  );
  const numericOwner = sourceBetween(
    'async function commitNumericScrubValue(target, nextValue, options = {})',
    'function designInlineFieldLiveCommitKind(field)',
  );
  const localEditorOpen = sourceBetween(
    'function openLocalTextEditor(options)',
    'function openLocalObjectTextEditor(item, options = {})',
  );
  const localTextStyle = sourceBetween(
    'function localTextStyle(item)',
    'function localTextEditorMarkup(sceneBounds)',
  );

  assert.match(inputOwner, /reflowLocalAutoLayoutObjects\(object, nextObject, \{\s*includeAncestors: true/);
  assert.match(inputOwner, /reflow\.changedIds\.map\(\(objectId\) => \(\{/);
  assert.match(inputOwner, /syncLocalObjectBranchRecordsFast\(/);
  assert.match(inputOwner, /primaryTargetId: object\.id/);
  assert.match(inputOwner, /persist: false/);
  assert.doesNotMatch(inputOwner, /renderCanvas\(|renderInspector\(|requestAnimationFrame\(/);

  assert.match(numericOwner, /const localAutoHeightTextWidthMutation = !!\(/);
  assert.match(numericOwner, /property === 'width'/);
  assert.match(numericOwner, /normalizeTextAutoResizeMode\(selectedMutationNode\?\.textAutoResize\) === 'HEIGHT'/);
  assert.match(numericOwner, /textNodeWithInspectorMutationAutoSize\(node, resizedNode\)/);
  assert.match(numericOwner, /localAutoHeightTextWidthMutation[\s\S]*?\?\s*true[\s\S]*?reflowIncludedStrokeAncestor/);
  assert.match(localEditorOpen, /localObjectEffectivelyLocked\(localTextObject\)/);
  assert.match(localTextStyle, /metrics\.mode === 'NONE' \? 'hidden' : 'visible'/);
});

test('decoded auto-height content and Inspector width edits recompute bounds before Hug-parent publication', () => {
  const fixture = localAutoHeightFixture();
  const editedText = `${fixture.text.text} Additional content wraps onto more lines without changing the fixed width.`;
  const contentMetrics = nativeTextResizeMetrics({
    text: editedText,
    mode: fixture.text.textAutoResize,
    width: fixture.text.width,
    height: fixture.text.height,
    fontSize: fixture.text.fontSize,
    lineHeightPx: fixture.text.lineHeightPx,
    measureLine: (line) => Array.from(line).length * 7,
  });
  assert.equal(contentMetrics.mode, 'HEIGHT');
  assert.equal(contentMetrics.width, fixture.text.width);
  assert.ok(contentMetrics.height > fixture.text.height);

  const inspectorWidthMetrics = nativeTextResizeMetrics({
    text: fixture.text.text,
    mode: fixture.text.textAutoResize,
    width: 150,
    height: fixture.text.height,
    fontSize: fixture.text.fontSize,
    lineHeightPx: fixture.text.lineHeightPx,
    measureLine: (line) => Array.from(line).length * 7,
  });
  assert.equal(inspectorWidthMetrics.width, 150);
  assert.ok(inspectorWidthMetrics.height > fixture.text.height);

  const records = new Map([
    [fixture.parent.id, fixture.parent],
    [fixture.title.id, fixture.title],
    [fixture.text.id, fixture.text],
  ]);
  const reflow = computeAutoLayoutReflow({
    rootKey: fixture.text.id,
    rootDraft: {
      ...fixture.text,
      text: editedText,
      width: contentMetrics.width,
      height: contentMetrics.height,
    },
    getRecord: (key) => records.get(key),
    getChildKeys: (key) => key === fixture.parent.id
      ? [fixture.title.id, fixture.text.id]
      : [],
    resolveLayout: (record) => record,
    includeAncestors: true,
  });
  const nextText = reflow.drafts.get(fixture.text.id);
  const nextParent = reflow.drafts.get(fixture.parent.id);
  assert.equal(nextText.height, contentMetrics.height);
  assert.ok(nextParent.height > fixture.parent.height);
});

test('one text-plus-parent snapshot reaches all five surfaces through commit, cancel, undo, redo, and reload', () => {
  const fixture = localAutoHeightFixture();
  const nextText = Object.freeze({
    ...fixture.text,
    text: `${fixture.text.text} More text.`,
    height: 54,
  });
  const nextParent = Object.freeze({
    ...fixture.parent,
    height: 110,
  });
  const presenter = createImmediateLocalPresentation();
  const snapshotByRevision = new Map();
  const deliveries = [];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presenter.subscribe(surface, (snapshot) => {
      const existing = snapshotByRevision.get(snapshot.revision);
      if (existing) {
        assert.equal(snapshot, existing, `${surface} must receive the identical snapshot`);
      } else {
        snapshotByRevision.set(snapshot.revision, snapshot);
      }
      assertVisibleRecord(snapshot.record);
      snapshot.recordChanges.forEach((change) => assertVisibleRecord(change.record));
      deliveries.push([surface, snapshot.revision, snapshot.phase, snapshot.interactionId]);
      return true;
    });
  }

  const interactionId = 'local-text-bounds:9:1608:1';
  const publish = (textRecord, parentRecord, phase) => presenter.publish({
    owner: 'local',
    targetId: textRecord.id,
    previousRecord: phase === 'start' ? fixture.text : textRecord,
    record: textRecord,
    relatedTargetIds: [textRecord.id, parentRecord.id],
    relatedChanges: [
      {
        owner: 'local',
        targetId: textRecord.id,
        previousRecord: fixture.text,
        record: textRecord,
      },
      {
        owner: 'local',
        targetId: parentRecord.id,
        previousRecord: fixture.parent,
        record: parentRecord,
      },
    ],
    source: 'canvas-text-editor',
    kind: 'text',
    interactionId,
    phase,
  });

  assert.equal(publish(nextText, nextParent, 'start').atomic, true);
  assert.equal(publish(nextText, nextParent, 'update').atomic, true);
  assert.equal(publish(nextText, nextParent, 'commit').atomic, true);
  for (const revision of [1, 2, 3]) {
    const frame = deliveries.filter((entry) => entry[1] === revision);
    assert.deepEqual(frame.map((entry) => entry[0]), IMMEDIATE_LOCAL_PRESENTATION_SURFACES);
  }
  assert.deepEqual(
    [...snapshotByRevision.values()].map((snapshot) => snapshot.recordChanges.map((change) => change.targetId)),
    [
      [fixture.text.id, fixture.parent.id],
      [fixture.text.id, fixture.parent.id],
      [fixture.text.id, fixture.parent.id],
    ],
  );

  const persisted = JSON.stringify([nextParent, fixture.title, nextText]);
  assert.deepEqual(JSON.parse(persisted).map((record) => record.height), [110, fixture.title.height, 54]);
  const undo = [fixture.parent, fixture.title, fixture.text];
  const redo = JSON.parse(persisted);
  assert.deepEqual(undo.map((record) => record.height), [92, fixture.title.height, 36]);
  assert.deepEqual(redo.map((record) => record.height), [110, fixture.title.height, 54]);

  const cancelId = 'local-text-bounds:9:1608:cancel';
  const cancel = presenter.publish({
    owner: 'local',
    targetId: fixture.text.id,
    previousRecord: fixture.text,
    record: fixture.text,
    relatedChanges: [{
      owner: 'local',
      targetId: fixture.parent.id,
      previousRecord: fixture.parent,
      record: fixture.parent,
    }],
    source: 'canvas-text-editor',
    kind: 'text',
    interactionId: cancelId,
    phase: 'cancel',
  });
  assert.equal(cancel.atomic, true);
  assert.equal(cancel.snapshot.phase, 'cancel');
});

test('fixed text keeps authored bounds and clips overflow while no-op metrics stay unchanged', () => {
  const fixed = decodedNode('5:17');
  const metrics = nativeTextResizeMetrics({
    text: 'A much longer fixed-size label that must overflow its authored box',
    mode: 'NONE',
    width: fixed.width,
    height: fixed.height,
    fontSize: fixed.fontSize,
    lineHeightPx: fixed.lineHeight || 20,
    measureLine: (line) => Array.from(line).length * 8,
  });
  assert.deepEqual(
    [metrics.mode, metrics.width, metrics.height],
    ['NONE', fixed.width, fixed.height],
  );
  const noOp = nativeTextResizeMetrics({
    text: fixed.text,
    mode: 'NONE',
    width: fixed.width,
    height: fixed.height,
    fontSize: fixed.fontSize,
    lineHeightPx: fixed.lineHeight || 20,
  });
  assert.deepEqual(
    [noOp.width, noOp.height],
    [fixed.width, fixed.height],
  );
});
