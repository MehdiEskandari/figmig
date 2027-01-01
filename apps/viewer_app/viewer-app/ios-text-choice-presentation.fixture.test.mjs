import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const manifest = JSON.parse(await readFile(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));
const autoHeightText = nodeById.get('9:1608');
const truncatedText = nodeById.get('1310:26380');

function sourceBetween(startText, endText) {
  const name=/^function\s+([\w$]+)\s*\(/.exec(startText)?.[1];
  if(name)return viewerFunctionSource(viewerSource,name);

  const start = viewerSource.indexOf(startText);
  const end = viewerSource.indexOf(endText, start + startText.length);
  assert.notEqual(start, -1, `${startText} must exist`);
  assert.notEqual(end, -1, `${endText} must exist`);
  return viewerSource.slice(start, end);
}

test('real iOS fixtures lock auto-height, alignment, wrapping, and truncation evidence', () => {
  assert.deepEqual({
    id: autoHeightText?.id,
    name: autoHeightText?.name,
    type: autoHeightText?.type,
    textAutoResize: autoHeightText?.textAutoResize,
    width: autoHeightText?.width,
    height: autoHeightText?.height,
    fontSize: autoHeightText?.fontSize,
    lineHeight: autoHeightText?.lineHeight,
    letterSpacing: autoHeightText?.letterSpacing,
    textAlignHorizontal: autoHeightText?.textAlignHorizontal,
  }, {
    id: '9:1608',
    name: '✏️ Desc.',
    type: 'TEXT',
    textAutoResize: 'HEIGHT',
    width: 241,
    height: 36,
    fontSize: 13,
    lineHeight: 18,
    letterSpacing: -0.08,
    textAlignHorizontal: 'CENTER',
  });
  assert.deepEqual({
    id: truncatedText?.id,
    name: truncatedText?.name,
    type: truncatedText?.type,
    width: truncatedText?.width,
    height: truncatedText?.height,
    textTruncation: truncatedText?.textTruncation,
    textTruncationStartIndex: truncatedText?.textTruncationStartIndex,
    textTruncatedHeight: truncatedText?.textTruncatedHeight,
  }, {
    id: '1310:26380',
    name: '✏️ Preview',
    type: 'TEXT',
    width: 362,
    height: 40,
    textTruncation: 'ENDING',
    textTruncationStartIndex: 102,
    textTruncatedHeight: 40,
  });
});

test('alignment, resize mode, and truncation publish one stable five-surface lifecycle', () => {
  const initial = Object.freeze({ ...autoHeightText });
  const aligned = Object.freeze({ ...initial, textAlignHorizontal: 'RIGHT' });
  const fixed = Object.freeze({ ...aligned, textAutoResize: 'NONE' });
  const truncated = Object.freeze({
    ...fixed,
    textTruncation: 'ENDING',
    textTruncateEnabled: true,
    textTruncatedHeight: fixed.height,
  });
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  const identities = new Map();
  const presentation = createImmediateLocalPresentation();
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES.forEach((surface) => {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push([
        snapshot.revision,
        snapshot.interactionId,
        snapshot.phase,
        snapshot.record.textAlignHorizontal,
        snapshot.record.textAutoResize,
        snapshot.record.textTruncation || 'NONE',
      ]);
      if (!identities.has(snapshot.revision)) {
        identities.set(snapshot.revision, snapshot);
      }
      assert.equal(identities.get(snapshot.revision), snapshot);
      assert.ok(snapshot.record.width > 0 && snapshot.record.height > 0);
      return true;
    });
  });

  const edits = [
    ['align', initial, initial, 'start'],
    ['align', initial, aligned, 'commit'],
    ['align-no-op', aligned, aligned, 'start'],
    ['align-no-op', aligned, aligned, 'cancel'],
    ['resize', aligned, aligned, 'start'],
    ['resize', aligned, fixed, 'commit'],
    ['truncate', fixed, fixed, 'start'],
    ['truncate', fixed, truncated, 'commit'],
    ['truncate', truncated, fixed, 'undo'],
    ['truncate', fixed, truncated, 'redo'],
  ];
  for (const [interaction, previousRecord, record, phase] of edits) {
    const publication = presentation.publish({
      owner: 'document',
      targetId: initial.id,
      previousRecord,
      record,
      source: ['undo', 'redo'].includes(phase)
        ? 'history-inspector-text-choice'
        : 'inspector-text-choice',
      kind: 'text',
      interactionId: `inspector-text-choice:${initial.id}:${interaction}`,
      phase,
    });
    assert.equal(publication.atomic, true);
  }

  const expected = [
    [1, `inspector-text-choice:${initial.id}:align`, 'start', 'CENTER', 'HEIGHT', 'NONE'],
    [2, `inspector-text-choice:${initial.id}:align`, 'commit', 'RIGHT', 'HEIGHT', 'NONE'],
    [3, `inspector-text-choice:${initial.id}:align-no-op`, 'start', 'RIGHT', 'HEIGHT', 'NONE'],
    [4, `inspector-text-choice:${initial.id}:align-no-op`, 'cancel', 'RIGHT', 'HEIGHT', 'NONE'],
    [5, `inspector-text-choice:${initial.id}:resize`, 'start', 'RIGHT', 'HEIGHT', 'NONE'],
    [6, `inspector-text-choice:${initial.id}:resize`, 'commit', 'RIGHT', 'NONE', 'NONE'],
    [7, `inspector-text-choice:${initial.id}:truncate`, 'start', 'RIGHT', 'NONE', 'NONE'],
    [8, `inspector-text-choice:${initial.id}:truncate`, 'commit', 'RIGHT', 'NONE', 'ENDING'],
    [9, `inspector-text-choice:${initial.id}:truncate`, 'undo', 'RIGHT', 'NONE', 'NONE'],
    [10, `inspector-text-choice:${initial.id}:truncate`, 'redo', 'RIGHT', 'NONE', 'ENDING'],
  ];
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    assert.deepEqual(deliveries.get(surface), expected);
  }
  assert.equal(identities.size, expected.length);

  const reloaded = JSON.parse(JSON.stringify(truncated));
  assert.equal(reloaded.textAlignHorizontal, 'RIGHT');
  assert.equal(reloaded.textAutoResize, 'NONE');
  assert.equal(reloaded.textTruncation, 'ENDING');
  assert.equal(reloaded.width, 241);
  assert.equal(reloaded.height, 36);
});

test('discrete text choices use delta history and refresh Inspector inside their canonical sink', () => {
  const choice = sourceBetween(
    'const DISCRETE_TEXT_PRESENTATION_ACTIONS',
    'function createDefaultLayoutGuide',
  );
  const choicePresentation = sourceBetween(
    'function discreteTextChoicePresentationOptions(action, property, value)',
    'function setNodeChoice(action, property, value)',
  );
  const interactive = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  const fastSync = sourceBetween(
    'function syncSelectedNodeFast(mutator, options = {})',
    'function clearDerivedNodeCaches',
  );
  const history = sourceBetween(
    'function restoreDocumentNodeChangesHistorySnapshot(snapshot, options = {})',
    'function restoreLocalHistorySnapshot(snapshot)',
  );
  const inspectorSink = sourceBetween(
    "immediateLocalPresentation.subscribe('inspector'",
    "immediateLocalPresentation.subscribe('accessibility'",
  );

  for (const action of ['set-text-align', 'set-text-resize', 'set-text-truncation']) {
    assert.match(choice, new RegExp(`'${action}'`));
  }
  assert.match(choice, /publishImmediateDocumentPresentation\([\s\S]*?phase: 'start'/);
  assert.match(choice, /source: 'inspector-text-choice'/);
  assert.match(choice, /documentRecordsEquivalent\([\s\S]*?\?\s*'cancel'\s*:\s*'commit'/);
  assert.match(choice, /phase:\s*terminalPhase/);
  assert.match(choice, /historySnapshotKind: 'document-node-changes'/);
  assert.match(
    interactive,
    /historyPresentation:\s*captureDocumentNodeHistory\s*\?\s*options\.historyPresentation\s*:\s*null/,
  );
  assert.match(fastSync, /presentation:\s*options\.historyPresentation/);
  assert.match(history, /snapshot\.presentation\?\.source === 'inspector-text-choice'/);
  assert.match(history, /'history-inspector-text-choice'/);
  assert.match(history, /applyKey === 'after' \? 'redo' : 'undo'/);
  assert.match(inspectorSink, /snapshot\.source === 'inspector-text-choice'/);
  assert.match(inspectorSink, /snapshot\.source === 'history-inspector-text-choice'/);
  assert.doesNotMatch(
    choicePresentation,
    /\bsyncNodeRecord\(|\brenderCanvas\(|\brenderInspector\(/,
  );
});
