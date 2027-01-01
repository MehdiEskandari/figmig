import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(here, '..', 'viewer-app.js'), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`function ${name}`);
  const end = viewerSource.indexOf(`function ${nextName}`, start + name.length);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} boundary must exist`);
  return viewerSource.slice(start, end);
}

test('previous and next page commands share the camera and selection preserving page transaction', () => {
  const offsetSwitch = functionSource(
    'switchVisiblePageByOffset',
    'setSidebarModeTab',
  );

  assert.match(offsetSwitch, /return switchToPage\(nextPage\.id\);/);
  assert.doesNotMatch(offsetSwitch, /state\.pageId\s*=/);
  assert.doesNotMatch(offsetSwitch, /state\.selectedId\s*=/);
  assert.doesNotMatch(offsetSwitch, /beginPageSwitchSettle\(/);
  assert.doesNotMatch(offsetSwitch, /render\(true\)/);

  assert.match(
    viewerSource,
    /case 'page\.previous':\s*return switchVisiblePageByOffset\(-1\);/,
  );
  assert.match(
    viewerSource,
    /case 'page\.next':\s*return switchVisiblePageByOffset\(1\);/,
  );
});

test('the shared page transaction retains viewport, selection, persistence, and settled publication owners', () => {
  const switchPage = functionSource('switchToPage', 'createPageCommand');

  assert.match(switchPage, /rememberCurrentPageCameraForSwitch\(\)/);
  assert.match(switchPage, /rememberCurrentPageSelectionForSwitch\(\)/);
  assert.match(
    switchPage,
    /const restoredSelection = restorablePageSelectionSnapshot\(page\.id\)/,
  );
  assert.match(
    switchPage,
    /const restoredViewportCamera = restorePageViewportCamera\(\s*pageViewportCameraByPageId,\s*page\.id,\s*state\.viewport/,
  );
  assert.match(switchPage, /persistLocalScene\(\)/);
  assert.match(
    switchPage,
    /render\(!restoredViewportCamera, \{\s*preserveViewportCamera: restoredViewportCamera/,
  );
  assert.match(
    switchPage,
    /settlePageSwitchAfterRender\(page\.id, \{ token: settleToken \}\)/,
  );
});

test('page shortcut keys resolve to the same previous and next command owners', () => {
  const commandResolver = functionSource(
    'shortcutCommandForKeydown',
    'runLayerNavigationShortcutCommand',
  );

  assert.match(
    commandResolver,
    /primary && !event\.altKey && !event\.shiftKey && event\.key === 'ArrowUp'[\s\S]*return 'page\.previous'/,
  );
  assert.match(
    commandResolver,
    /primary && !event\.altKey && !event\.shiftKey && event\.key === 'ArrowDown'[\s\S]*return 'page\.next'/,
  );
  assert.match(
    commandResolver,
    /noPrimary && !event\.altKey && !event\.shiftKey && event\.key === 'PageUp'[\s\S]*return 'page\.previous'/,
  );
  assert.match(
    commandResolver,
    /noPrimary && !event\.altKey && !event\.shiftKey && event\.key === 'PageDown'[\s\S]*return 'page\.next'/,
  );
});
