import { viewerFunctionSource } from './viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  prototypeInteractionsAfterConnectionDelete,
} from './prototype-connection-authoring.js';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker: ${startMarker}`);
  assert.notEqual(end, -1, `missing source marker: ${endMarker}`);
  return viewerSource.slice(start, end);
}

const videosInteraction = {
  id: '628:1578',
  event: { interactionType: 'ON_CLICK' },
  actions: [{
    navigationType: 'NAVIGATE',
    destinationId: '1045:2265',
    transitionType: 'SMART_ANIMATE',
  }],
};

test('delete removes a one-action Videos connection and preserves unrelated interaction order', () => {
  const retained = { id: 'retained', actions: [{ navigationType: 'BACK' }] };
  const source = [retained, videosInteraction];
  const next = prototypeInteractionsAfterConnectionDelete(source, '628:1578', 0);
  assert.deepEqual(next, [retained]);
  assert.deepEqual(source, [retained, videosInteraction]);
});

test('delete removes only the selected action from a multi-action interaction', () => {
  const selected = {
    ...videosInteraction,
    actions: [
      videosInteraction.actions[0],
      { navigationType: 'BACK', connectionType: 'BACK' },
    ],
  };
  assert.deepEqual(
    prototypeInteractionsAfterConnectionDelete([selected], selected.id, 0),
    [{
      ...selected,
      actions: [{ navigationType: 'BACK', connectionType: 'BACK' }],
    }],
  );
  assert.equal(
    prototypeInteractionsAfterConnectionDelete([selected], selected.id, 4),
    null,
  );
});

test('pointer and keyboard selection restore focus to the retained wire owner', () => {
  const selectSource = sourceBetween(
    'function selectPrototypeCanvasConnection(',
    'function movePrototypeInteractionSource(',
  );
  assert.match(selectSource, /focusPrototypeCanvasConnection\(/);

  const pointerSource = sourceBetween(
    'function handleDocumentChromePointerDown(event)',
    "el.sceneStageContent?.addEventListener('pointerdown', (event) => {",
  );
  assert.match(pointerSource, /data-prototype-connection-select/);
  assert.match(pointerSource, /selectPrototypeCanvasConnection\(/);

  const keyboardSource = sourceBetween(
    "el.sceneStageContent?.addEventListener('keydown', (event) => {",
    "document.addEventListener('pointermove', (event) => {",
  );
  assert.match(keyboardSource, /\['Enter', ' '\]\.includes\(event\.key\)/);
  assert.match(keyboardSource, /selectPrototypeCanvasConnection\(/);
});

test('Delete and Backspace use one canonical history/persistence mutation and restore canvas focus', () => {
  const deleteSource = viewerFunctionSource(viewerSource, 'deleteSelectedPrototypeCanvasConnection');
  assert.match(deleteSource, /prototypeInteractionsAfterConnectionDelete\(/);
  assert.equal((deleteSource.match(/mutatePrototypeInteractions\(/g) || []).length, 1);
  assert.match(deleteSource, /'delete prototype connection'/);
  assert.match(deleteSource, /state\.prototypeConnectionSelection = null/);
  assert.match(deleteSource, /state\.prototypeInteractionEditor = null/);
  assert.match(deleteSource, /focusCanvasApplicationTarget\(\)/);
  assert.doesNotMatch(deleteSource, /removePrototypeInteractionAction|removePrototypeInteraction\(/);

  const keyboardSource = sourceBetween(
    "document.addEventListener('keydown', (event) => {",
    "el.sceneStageContent?.addEventListener('mousedown', (event) => {",
  );
  assert.match(keyboardSource, /event\.key === 'Delete' \|\| event\.key === 'Backspace'/);
  assert.match(keyboardSource, /!viewerShortcutEditableTarget\(event\.target\)/);
  assert.match(keyboardSource, /deleteSelectedPrototypeCanvasConnection\(\)/);
});

test('drag and selected-wire transient state clean up on cancel, blur, page, and selection changes', () => {
  const dragSource = sourceBetween(
    'function beginPrototypeCanvasConnectionDrag(handle, event)',
    'function deleteSelectedPrototypeCanvasConnection()',
  );
  assert.match(dragSource, /function cancelPrototypeCanvasConnectionDrag\(/);
  assert.match(dragSource, /finishPrototypeCanvasConnectionDrag[\s\S]*?cancelPrototypeCanvasConnectionDrag\(/);

  const renderSource = sourceBetween(
    'function renderCanvas(forceFit = false, options = {})',
    'function render(forceFit = false, canvasOptions = {})',
  );
  assert.match(renderSource, /state\.prototypeConnectionDrag[\s\S]*?sourceNodeId !== state\.selectedId/);
  assert.match(renderSource, /state\.prototypeConnectionSelection[\s\S]*?connectionSource\.pageId !== page\?\.id/);
  assert.match(renderSource, /closePrototypeInteractionEditorStateFromControl\(state\)/);

  const selectionSource = sourceBetween(
    'function focusDocumentSelection(nodeId, options = {})',
    'function selectCurrentPageForInspector(options = {})',
  );
  assert.match(selectionSource, /closePrototypeInteractionEditorStateFromControl\(state\)/);

  const blurSource = sourceBetween(
    "window.addEventListener('blur', () => {",
    "document.addEventListener('keydown', (event) => {",
  );
  assert.match(blurSource, /cancelPrototypeCanvasConnectionDrag\(/);
});

test('history, realtime ingress, and authoritative reload already reconcile deleted connection references', () => {
  assert.match(viewerSource, /reconcilePrototypeInteractionStateAfterHistoryRestore\(\)/);
  assert.match(
    viewerSource,
    /rt\.nodes\.observeDeep\([\s\S]*?reconcilePrototypeInteractionStateAfterHistoryRestore\(\);[\s\S]*?renderCanvas\(false,/,
  );
  assert.match(viewerSource, /persistLocalScene\(\)/);
});
