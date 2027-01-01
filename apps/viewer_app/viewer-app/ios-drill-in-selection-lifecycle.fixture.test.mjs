import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const viewerSource = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const manifest = JSON.parse(fs.readFileSync(
  new URL(
    '../../converter_app/jobs/c31caf952c934ce0b30ef79a06014da0/manifest.json',
    import.meta.url,
  ),
  'utf8',
));

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  assert.notEqual(start, -1, `${name} must exist`);
  const end = viewerSource.indexOf(`function ${nextName}`, start);
  assert.notEqual(end, -1, `${nextName} must exist after ${name}`);
  return viewerSource.slice(start, end);
}

test('iOS hierarchy locks the decoded Content frame and Title child used by the drill audit', () => {
  const content = manifest.nodes.find((node) => node.id === '9:1606');
  const title = manifest.nodes.find((node) => node.id === '9:1607');

  assert.deepEqual(
    {
      content: [content?.name, content?.type, content?.pageId, content?.layoutMode],
      title: [title?.name, title?.type, title?.parentId],
    },
    {
      content: ['Content', 'FRAME', '5:54', 'VERTICAL'],
      title: ['✏️ Title', 'TEXT', '9:1606'],
    },
  );
});

test('Canvas Enter drill resolves direct children from one mixed document/local hierarchy', () => {
  const context = functionSource('canvasSelectionDrillContext', 'canvasSelectionHasDrillChildren');
  const select = functionSource('selectChildrenCommand', 'selectSiblingCommand');

  assert.match(context, /buildLayerTreeForPage\(currentPage\(\)\)/);
  assert.match(context, /currentLayerSelectionId\(layerTree\)/);
  assert.match(context, /displayLayerOrder\([\s\S]*layerTree\.childrenById\.get\(currentId\)/);
  assert.match(select, /setMixedSceneCommandSelection\(childIds,/);
  assert.match(select, /primaryTreeId: childIds\[0\]/);
  assert.match(select, /forceInspector: true/);
});

test('Enter and Shift+Enter admit local ownership without weakening editor/modal gating', () => {
  const shortcutMap = functionSource(
    'shortcutCommandForKeydown',
    'runLayerNavigationShortcutCommand',
  );

  assert.match(
    shortcutMap,
    /event\.key === 'Enter'[\s\S]*event\.shiftKey[\s\S]*selectedLocalCommandIds\(\)\.length[\s\S]*selection\.select-parent/,
  );
  assert.match(
    shortcutMap,
    /event\.key === 'Enter'[\s\S]*!event\.shiftKey[\s\S]*canvasSelectionHasDrillChildren\(\)[\s\S]*selection\.select-children/,
  );
  const shortcutHandler = viewerSource.slice(
    viewerSource.indexOf('function handleEditorShortcutKeydown'),
    viewerSource.indexOf('let viewportZoomModifierActive'),
  );
  assert.match(shortcutHandler, /viewerShortcutEditableTarget\(event\.target\)/);
  assert.match(shortcutHandler, /return;/);
});

test('document double-click drills exactly one ancestor step through precise painted hit ownership', () => {
  const drill = functionSource('selectionDrillTargetTowardNode', 'preferredDocumentSelectionIdAtClientPoint');
  const handlers = viewerSource.slice(
    viewerSource.indexOf("el.sceneStage.addEventListener('dblclick'"),
    viewerSource.indexOf("el.sidebarNativePanel.addEventListener('pointerover'"),
  );

  assert.match(drill, /cursor\.parentId === selectedId[\s\S]*return cursor\.id/);
  assert.match(handlers, /exactDocumentSelectionIdAtClientPoint\(event\.clientX, event\.clientY\)/);
  assert.match(handlers, /selectionDrillTargetTowardNode\(selected\.id, exactTargetId\)/);
  assert.match(handlers, /applyMoveToolDocumentClickSelection\(drillTargetId, event,/);
});

test('drill selection publishes one same-frame selection snapshot without history or persistence', () => {
  const select = functionSource('selectChildrenCommand', 'selectSiblingCommand');
  const parent = functionSource('selectParentLayerCommand', 'selectedLayerTreeActionId');
  const selectionStateSource = fs.readFileSync(
    new URL('./selection-state-utils.js', import.meta.url),
    'utf8',
  );
  const setStart = selectionStateSource.indexOf('function setMixedSceneCommandSelection');
  const setEnd = selectionStateSource.indexOf('function toggleMixedSceneCommandSelection', setStart);
  const setMixed = selectionStateSource.slice(setStart, setEnd);
  const syncStart = selectionStateSource.indexOf('function syncSelectionSurfaces');
  const syncEnd = selectionStateSource.indexOf('function focusLocalObjectSelection', syncStart);
  const syncSurfaces = selectionStateSource.slice(syncStart, syncEnd);

  assert.match(parent, /navigateLayerTreeSelection\(parentId, layerTree,/);
  assert.match(setMixed, /selectionController\.commit\(selection\)/);
  assert.match(setMixed, /syncSelectionSurfaces\(/);
  assert.match(syncSurfaces, /syncCanvasApplicationAccessibility/);
  assert.doesNotMatch(select, /pushLocalHistorySnapshot|persistLocalScene/);
  assert.doesNotMatch(parent, /pushLocalHistorySnapshot|persistLocalScene/);
});
