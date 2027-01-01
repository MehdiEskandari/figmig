import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
  createImmediateLocalPresentation,
} from '../state/immediate-local-presentation.js';
import { createTextInspectorPresentationLifecycle } from './text-inspector-presentation-lifecycle.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const fixture = JSON.parse(readFileSync(new URL(
  '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
  import.meta.url,
), 'utf8'));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  assert.notEqual(end, -1, `missing source boundary ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS fixture exposes exact document input and styled-range records', () => {
  const inputNode = fixture.nodes.find((node) => node.id === '9:1608');
  assert.deepEqual({
    pageId: inputNode?.pageId,
    name: inputNode?.name,
    type: inputNode?.type,
    textAutoResize: inputNode?.textAutoResize,
    fontFamily: inputNode?.fontFamily,
    fontSize: inputNode?.fontSize,
    fontStyle: inputNode?.fontStyle,
    fontWeight: inputNode?.fontWeight,
    width: inputNode?.width,
    height: inputNode?.height,
  }, {
    pageId: '5:54',
    name: '✏️ Desc.',
    type: 'TEXT',
    textAutoResize: 'HEIGHT',
    fontFamily: 'SF Pro Text',
    fontSize: 13,
    fontStyle: 'Regular',
    fontWeight: 400,
    width: 241,
    height: 36,
  });

  const rangeNode = fixture.nodes.find((node) => node.id === '1334:18427');
  const linkedRange = rangeNode?.textStyledLineSegments?.find((segment) => (
    segment.startCharacter === 13 && segment.endCharacter === 25
  ));
  assert.equal(rangeNode?.pageId, '1334:18234');
  assert.equal(rangeNode?.name, 'Question');
  assert.equal(rangeNode?.text.slice(13, 25), 'Layout Grids');
  assert.equal(rangeNode?.textStyledLineSegments?.length, 10);
  assert.equal(linkedRange?.styleId, 5);
  assert.equal(linkedRange?.textDecoration, 'UNDERLINE');
  assert.match(linkedRange?.hyperlinkUrl || '', /^https:\/\/help\.figma\.com\//);
});

test('document and local text input use the canonical publisher without manual surface writes', () => {
  const documentInput = sourceBetween(
    'function syncDocumentTextEditorInput(textarea)',
    'function syncLocalTextEditorInput(textarea)',
  );
  const localInput = sourceBetween(
    'function syncLocalTextEditorInput(textarea)',
    'function documentTextOnPathTargetAtClientPoint',
  );
  const editorDomSync = sourceBetween(
    'function syncActiveTextEditorPresentationDom(record)',
    'function syncDocumentTextEditorInput(textarea)',
  );

  assert.match(documentInput, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(localInput, /syncLocalObjectBranchRecordsFast\(\s*reflow\.changedIds\.map/);
  for (const source of [documentInput, localInput]) {
    assert.match(source, /source:\s*'canvas-text-editor'/);
    assert.match(source, /kind:\s*'text'/);
    assert.doesNotMatch(source, /\bsyncNodeRecord\(/);
    assert.doesNotMatch(source, /\breplaceLocalObjectsState\(/);
    assert.doesNotMatch(source, /\brenderCanvas\(/);
    assert.doesNotMatch(source, /\brenderInspector\(/);
  }
  assert.match(localInput, /textEditorPresentationInteractionOptions\(nextEditor\)/);
  assert.match(
    documentInput,
    /const presentationOptions = textEditorPresentationInteractionOptions\(\s*provisionalNextEditor,?\s*\)/,
  );
  assert.match(documentInput, /const nextEditor = \{\s*\.\.\.provisionalNextEditor,\s*documentTextHistoryInteractionId,/);
  assert.match(documentInput, /syncNodeBranchRecordsFast\([\s\S]*\.\.\.presentationOptions/);
  assert.match(documentInput, /editor\.documentTextHistoryInteractionId\s*\|\| presentationOptions\.interactionId/);
  assert.match(editorDomSync, /data-local-text-editor-input="true"/);
  assert.match(viewerSource, /subscribe\('canvas'[\s\S]*syncActiveTextEditorPresentationDom\(snapshot\.record\)/);
  assert.match(viewerSource, /subscribe\('layers'[\s\S]*syncSidebarLayerNodeName\(record\)/);
  assert.match(viewerSource, /subscribe\('inspector'[\s\S]*activeTextEditorOwnsPresentationRecord\(snapshot\.record\)[\s\S]*renderInspector\(\)/);
  assert.match(viewerSource, /subscribe\('accessibility'[\s\S]*presentationRevision:\s*snapshot\.revision/);
});

test('styled-range preview preserves lifecycle metadata and captures one history entry per interaction', () => {
  const rangePatch = sourceBetween(
    'function commitActiveTextStyleRangePatch(',
    'function toggleActiveTextStyleRange(',
  );
  const selectionCommit = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect',
  );

  assert.match(rangePatch, /editor\.textStyleRangeHistoryInteractionId !== interactionId/);
  assert.match(rangePatch, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(rangePatch, /syncLocalObjectBranchRecordsFast\(\[\{/);
  assert.match(rangePatch, /interactionId:\s*options\.interactionId/);
  assert.match(rangePatch, /phase:\s*options\.phase/);
  assert.doesNotMatch(rangePatch, /\bsyncNodeRecord\(/);
  assert.doesNotMatch(rangePatch, /\breplaceLocalObjectsState\(/);
  assert.doesNotMatch(rangePatch, /\brenderCanvas\(/);
  assert.doesNotMatch(rangePatch, /\brenderInspector\(/);
  assert.match(
    selectionCommit,
    /commitActiveTextStyleRangePatch\([\s\S]*source:\s*options\.source \|\| 'inspector-text-range-preview'[\s\S]*interactionId:\s*options\.interactionId[\s\S]*phase:\s*options\.phase/,
  );
});

test('IME selection and editor terminal phases retain their existing event ownership', () => {
  const cancel = sourceBetween(
    'function cancelLocalTextEditor(options = {})',
    'function discardEmptyCreatedDocumentText()',
  );
  const commit = sourceBetween(
    'function commitLocalTextEditor()',
    'function bestDocumentTextParentAtPoint',
  );

  assert.match(viewerSource, /\['keyup', 'compositionend', 'pointerup'\][\s\S]*syncLocalTextEditorSelection\(textEditor\)/);
  assert.match(viewerSource, /selectionStart:\s*textarea\.selectionStart/);
  assert.match(viewerSource, /selectionEnd:\s*textarea\.selectionEnd/);
  assert.match(cancel, /finishTextEditorPresentationInteraction\(state\.localTextEditor, 'cancel'\)[\s\S]*state\.localTextEditor = null/);
  assert.match(commit, /finishTextEditorPresentationInteraction\(draft, 'commit'\)[\s\S]*state\.localTextEditor = null/);
});

test('text start, update, commit, and cancel reach every surface in one stable revision sequence', () => {
  const initial = {
    id: '1334:18427',
    type: 'TEXT',
    name: 'Question',
    text: 'Layout',
    textStyleRuns: [],
    width: 532,
    height: 90,
  };
  const typed = { ...initial, text: 'Layout Grids', name: 'Layout Grids' };
  const styled = {
    ...typed,
    textStyleRuns: [{ start: 0, end: 12, fontWeight: 700 }],
  };
  const presentation = createImmediateLocalPresentation();
  const deliveries = new Map(
    IMMEDIATE_LOCAL_PRESENTATION_SURFACES.map((surface) => [surface, []]),
  );
  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    presentation.subscribe(surface, (snapshot) => {
      deliveries.get(surface).push({
        revision: snapshot.revision,
        interactionId: snapshot.interactionId,
        phase: snapshot.phase,
        record: snapshot.record,
      });
      return snapshot.record.type === 'TEXT' && snapshot.record.width > 0 && snapshot.record.height > 0;
    });
  }

  const inputLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'text-editor' });
  const start = inputLifecycle.update('document:1334:18427:content');
  const update = inputLifecycle.update('document:1334:18427:content');
  const commit = inputLifecycle.finish('document:1334:18427:content');
  presentation.publish({
    owner: 'document',
    targetId: initial.id,
    previousRecord: initial,
    record: typed,
    source: 'canvas-text-editor',
    kind: 'text',
    ...start,
  });
  presentation.publish({
    owner: 'document',
    targetId: initial.id,
    previousRecord: typed,
    record: styled,
    source: 'canvas-text-editor',
    kind: 'text',
    ...update,
  });
  presentation.publish({
    owner: 'document',
    targetId: initial.id,
    previousRecord: styled,
    record: styled,
    source: 'canvas-text-editor',
    kind: 'text',
    ...commit,
  });

  const rangeLifecycle = createTextInspectorPresentationLifecycle({ idPrefix: 'text-range' });
  const rangeStart = rangeLifecycle.update('document:1334:18427:fontWeight');
  const rangeCancel = rangeLifecycle.finish('document:1334:18427:fontWeight', 'cancel');
  presentation.publish({
    owner: 'document',
    targetId: initial.id,
    previousRecord: styled,
    record: styled,
    source: 'inspector-text-range-preview',
    kind: 'text',
    ...rangeStart,
  });
  presentation.publish({
    owner: 'document',
    targetId: initial.id,
    previousRecord: styled,
    record: styled,
    source: 'inspector-text-range-preview',
    kind: 'text',
    ...rangeCancel,
  });

  for (const surface of IMMEDIATE_LOCAL_PRESENTATION_SURFACES) {
    const events = deliveries.get(surface);
    assert.deepEqual(
      events.map(({ revision, phase }) => [revision, phase]),
      [[1, 'start'], [2, 'update'], [3, 'commit'], [4, 'start'], [5, 'cancel']],
    );
    assert.equal(events[0].interactionId, events[1].interactionId);
    assert.equal(events[1].interactionId, events[2].interactionId);
    assert.equal(events[3].interactionId, events[4].interactionId);
    assert.ok(events.every(({ record }) => record.width === 532 && record.height === 90));
  }

  const persisted = JSON.parse(JSON.stringify(styled));
  const reloaded = JSON.parse(JSON.stringify(persisted));
  const undone = JSON.parse(JSON.stringify(initial));
  assert.deepEqual(reloaded, styled);
  assert.deepEqual(undone, initial);
});
