import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  createImmediateLocalPresentation,
  IMMEDIATE_LOCAL_PRESENTATION_SURFACES,
} from '../state/immediate-local-presentation.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function functionSource(name) {
  const start = viewerSource.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `missing ${name}`);
  const next = viewerSource.indexOf('\n    function ', start + 1);
  return viewerSource.slice(start, next === -1 ? viewerSource.length : next);
}

test('text-on-path creation transfers the source fill stack before falling back to text ink', () => {
  const create = functionSource('createDocumentTextOnPathAt');
  assert.match(create, /const sourceFills = Array\.isArray\(source\.fills\) && source\.fills\.length/);
  assert.match(create, /fills: clonePaintEntries\(sourceFills \|\| \(typography\.fills\?\.length \? typography\.fills : fallbackFills\)\)/);
  assert.match(create, /const nextNode = \{[\s\S]*\.\.\.source,[\s\S]*\.\.\.typography,[\s\S]*\.\.\.pathSnapshot,/);
});

test('selected text-on-path exposes a blue path guide and draggable start handle', () => {
  const markup = functionSource('documentTextPathControlsMarkup');
  const render = functionSource('renderDocumentSelectionFrameMarkup');
  assert.match(markup, /data-document-text-path-guide=/);
  assert.match(markup, /data-document-text-path-start-handle=/);
  assert.match(render, /showTextPathControls/);
  assert.match(render, /documentTextPathControlsMarkup\(chromeNode, width, height\)/);
  assert.match(viewerCss, /\.document-text-path-guide\s*\{[^}]*stroke:\s*var\(--document-selection-color, #0d99ff\)/s);
  assert.match(viewerCss, /\.document-text-path-start-handle\s*\{[^}]*pointer-events:\s*all;[^}]*cursor:\s*ew-resize;/s);
});

test('text path start dragging owns history, live offset mutation, cancel, finish, and persistence', () => {
  const start = functionSource('startDocumentTextPathStartDrag');
  const update = functionSource('updateDocumentTextPathStartDrag');
  const cancel = functionSource('cancelDocumentTextPathStartDrag');
  const finish = functionSource('finishDocumentTextPathStartDrag');
  assert.match(start, /captureLocalHistoryCursor\(\)/);
  assert.match(start, /nextImmediatePointerInteractionId\(\s*'document-text-path-start'/);
  assert.match(start, /beginInspectorMutationPreview\('text'\)/);
  assert.match(start, /source: 'canvas-text-path-start'[\s\S]*?interactionId,[\s\S]*?phase: 'start'/);
  assert.doesNotMatch(update, /push(?:Local|DocumentNodeChanges)HistorySnapshot\(/);
  assert.match(update, /textPathStartOffset: nextOffset/);
  assert.match(update, /syncNodeBranchRecordsFast\([\s\S]*?source: 'canvas-text-path-start'[\s\S]*?interactionId: drag\.interactionId[\s\S]*?phase: 'update'/);
  assert.doesNotMatch(update, /syncNodeRecord\(|renderCanvas\(|requestAnimationFrame\(/);
  assert.match(cancel, /cloneNodeRecord\(drag\.snapshot\)/);
  assert.match(cancel, /syncNodeBranchRecordsFast\([\s\S]*?phase: 'cancel'/);
  assert.match(cancel, /publishImmediateDocumentPresentation\([\s\S]*?phase: 'cancel'/);
  assert.match(cancel, /restoreLocalHistoryCursor\(drag\.historyCursor\)/);
  assert.match(cancel, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.match(cancel, /endInspectorMutationPreview\(\)/);
  assert.doesNotMatch(cancel, /renderCanvas\(|renderInspector\(|requestAnimationFrame\(/);
  assert.match(finish, /pushDocumentNodeChangesHistorySnapshot\('adjust text path start',[\s\S]*?before: drag\.snapshot,[\s\S]*?after: currentNode,[\s\S]*?source: 'canvas-text-path-start'[\s\S]*?interactionId: drag\.interactionId/);
  assert.match(finish, /finalizeInteractiveDerivedCaches\(\)[\s\S]*?publishImmediateDocumentPresentation\(/);
  assert.match(finish, /publishImmediateDocumentPresentation\([\s\S]*?phase: 'commit'/);
  assert.match(finish, /persistLocalScene\(\)/);
  assert.match(finish, /scheduleInspectorMutationPreviewRelease\(\)/);
  assert.doesNotMatch(finish, /renderCanvas\(|renderInspector\(|renderSidebarPanel\(|requestAnimationFrame\(/);
  assert.match(functionSource('handleDocumentChromePointerDown'), /startDocumentTextPathStartDrag\(event\)/);
  assert.match(functionSource('primaryPointerInteractionId'), /state\.documentTextPathStartDrag\.pointerId/);
  assert.match(functionSource('updatePrimaryPointerInteraction'), /updateDocumentTextPathStartDrag\(event\)/);
});

test('text path cancel restores the baseline and suppresses stale post-terminal updates', () => {
  const baseline = { id: 'text-path-fixture', type: 'TEXT', textPathStartOffset: 12 };
  const preview = { ...baseline, textPathStartOffset: 84 };
  const interactionId = 'document-text-path-start:text-path-fixture:pointer-8';
  const presenter = createImmediateLocalPresentation();
  const phases = [];
  presenter.subscribe('canvas', (snapshot) => {
    phases.push([snapshot.phase, snapshot.record.textPathStartOffset]);
    return true;
  });
  [
    { phase: 'start', record: baseline, previousRecord: baseline },
    { phase: 'update', record: preview, previousRecord: baseline },
    { phase: 'cancel', record: baseline, previousRecord: preview },
    { phase: 'update', record: preview, previousRecord: baseline },
  ].forEach((entry) => presenter.publish({
    owner: 'document',
    interactionId,
    ...entry,
  }));
  assert.deepEqual(phases, [
    ['start', 12],
    ['update', 84],
    ['cancel', 12],
  ]);
  assert.equal(presenter.getInstrumentation().suppressedCount, 1);
});

test('text path history preserves its owner metadata for atomic undo and redo', () => {
  const push = functionSource('pushDocumentNodeChangesHistorySnapshot');
  const inverse = functionSource('inverseDocumentNodeChangesHistorySnapshot');
  const restore = functionSource('restoreDocumentNodeChangesHistorySnapshot');
  assert.match(push, /if \(options\.presentation\?\.source\)[\s\S]*?snapshot\.presentation = \{[\s\S]*?interactionId:/);
  assert.match(inverse, /\.\.\.snapshot/);
  assert.match(restore, /snapshot\.presentation\?\.source === 'canvas-text-path-start'/);
  assert.match(restore, /beginInspectorMutationPreview\(presentation\.previewKind \|\| 'text'\)[\s\S]*?syncNodeBranchRecordsFast\(/);
  assert.match(restore, /historyPresentationSource[\s\S]*?'history-text-path-start'/);
  assert.match(restore, /source: presentation \? historyPresentationSource/);
  assert.match(restore, /interactionId: presentation\?\.interactionId/);
  assert.match(restore, /applyKey === 'after' \? 'redo' : 'undo'/);
  assert.match(restore, /scheduleInspectorMutationPreviewRelease\(\)/);
});
