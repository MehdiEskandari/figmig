import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  nativeTextCreationSpecFromGesture,
  nativeTextEditorTerminalAction,
} from './native-text-tool-utils.js';

const manifest = JSON.parse(await readFile(
  new URL(
    '../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json',
    import.meta.url,
  ),
  'utf8',
));
const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const nodeById = new Map(manifest.nodes.map((node) => [node.id, node]));

function sourceBetween(startMarker, endMarker) {
  const start = viewerSource.indexOf(startMarker);
  const end = viewerSource.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(start, -1, `missing source marker ${startMarker}`);
  assert.notEqual(end, -1, `missing source boundary ${endMarker}`);
  return viewerSource.slice(start, end);
}

test('iOS alert description locks a real editable Text child in Auto Layout', () => {
  const text = nodeById.get('9:1608');
  const parent = nodeById.get(text?.parentId);

  assert.deepEqual({
    id: text?.id,
    pageId: text?.pageId,
    name: text?.name,
    type: text?.type,
    parentId: text?.parentId,
    textAutoResize: text?.textAutoResize,
    width: text?.width,
    height: text?.height,
    fontFamily: text?.fontFamily,
    fontSize: text?.fontSize,
    parent: {
      id: parent?.id,
      name: parent?.name,
      type: parent?.type,
      layoutMode: parent?.layoutMode,
      itemSpacing: parent?.itemSpacing,
      padding: [
        parent?.paddingTop,
        parent?.paddingRight,
        parent?.paddingBottom,
        parent?.paddingLeft,
      ],
    },
  }, {
    id: '9:1608',
    pageId: '5:54',
    name: '✏️ Desc.',
    type: 'TEXT',
    parentId: '9:1606',
    textAutoResize: 'HEIGHT',
    width: 241,
    height: 36,
    fontFamily: 'SF Pro Text',
    fontSize: 13,
    parent: {
      id: '9:1606',
      name: 'Content',
      type: 'FRAME',
      layoutMode: 'VERTICAL',
      itemSpacing: 2,
      padding: [16, 16, 16, 16],
    },
  });
});

test('Text click and drag gestures retain distinct Figma sizing ownership', () => {
  const click = nativeTextCreationSpecFromGesture({
    startX: 120,
    startY: 80,
    endX: 120.5,
    endY: 80.5,
    startClientX: 200,
    startClientY: 160,
    endClientX: 201,
    endClientY: 161,
    dragThreshold: 3,
  });
  const drag = nativeTextCreationSpecFromGesture({
    startX: 120,
    startY: 80,
    endX: 360,
    endY: 140,
    startClientX: 200,
    startClientY: 160,
    endClientX: 440,
    endClientY: 220,
    dragThreshold: 3,
  });

  assert.deepEqual(click, {
    dragCreated: false,
    worldX: 120,
    worldY: 80,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    initialText: '',
    selectAllOnOpen: false,
  });
  assert.deepEqual(drag, {
    dragCreated: true,
    worldX: 120,
    worldY: 80,
    width: 240,
    height: 60,
    textAutoResize: 'NONE',
    initialText: '',
    selectAllOnOpen: false,
  });
});

test('IME owns terminal keys until composition ends', () => {
  assert.equal(nativeTextEditorTerminalAction({ key: 'Escape', isComposing: true }), '');
  assert.equal(nativeTextEditorTerminalAction({
    key: 'Enter',
    metaKey: true,
    isComposing: true,
  }), '');
  assert.equal(nativeTextEditorTerminalAction({
    key: 'Escape',
    keyCode: 229,
  }), '');
  assert.equal(nativeTextEditorTerminalAction({ key: 'Escape' }), 'escape');
  assert.equal(nativeTextEditorTerminalAction({ key: 'Enter', metaKey: true }), 'commit');
  assert.equal(nativeTextEditorTerminalAction({ key: 'Enter', ctrlKey: true }), 'commit');
  assert.equal(nativeTextEditorTerminalAction({ key: 'Enter' }), '');
});

test('inline input, terminal behavior, and outside blur stay with their narrow owners', () => {
  const input = sourceBetween(
    'function syncDocumentTextEditorInput(textarea)',
    'function syncLocalTextEditorInput(textarea)',
  );
  const keydown = sourceBetween(
    "el.sceneStageContent?.addEventListener('keydown', (event) => {",
    "el.sceneStageContent?.addEventListener('click', (event) => {",
  );
  const outsidePointer = sourceBetween(
    "document.addEventListener('pointerdown', (event) => {",
    "el.sidebarSwitcher.addEventListener('click', (event) => {",
  );
  const creation = sourceBetween(
    'function createDocumentTextNodeAt(event)',
    'function addTextAnnotationAt(event)',
  );
  const insertion = sourceBetween(
    'function insertNativeDocumentNode(nextNode, options = {})',
    'function nativeVectorPathRecord(',
  );

  assert.match(input, /syncNodeBranchRecordsFast\(\[\{/);
  assert.match(input, /source:\s*'canvas-text-editor'/);
  assert.match(input, /kind:\s*'text'/);
  assert.match(input, /textEditorPresentationInteractionOptions\(\s*provisionalNextEditor,?\s*\)/);
  assert.match(input, /const nextEditor = \{\s*\.\.\.provisionalNextEditor,\s*documentTextHistoryInteractionId,/);
  assert.match(input, /state\.localTextEditor = nextEditor;\s*const didSync = syncNodeBranchRecordsFast\([\s\S]*\.\.\.presentationOptions/);
  assert.doesNotMatch(input, /\brenderCanvas\(|\brenderInspector\(/);
  assert.match(keydown, /const terminalAction = nativeTextEditorTerminalAction\(event\)/);
  assert.match(keydown, /terminalAction === 'escape'/);
  assert.match(keydown, /terminalAction === 'commit'/);
  assert.match(outsidePointer, /!discardEmptyCreatedDocumentText\(\)[\s\S]*commitLocalTextEditor\(\)/);
  assert.match(viewerSource, /\['keyup', 'compositionend', 'pointerup'\][\s\S]*syncLocalTextEditorSelection\(textEditor\)/);
  assert.match(creation, /parentId = bestDocumentTextParentAtPoint\(/);
  assert.match(insertion, /autoLayoutInfo\(parentDraft\)[\s\S]*autoLayoutReflowEntriesForDraft/);
});
