import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { react, toolbarHarness } from './quick-toolbar-test-support.mjs';

const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
const viewerCss = await readFile(new URL('../viewer.css', import.meta.url), 'utf8');

test('toolbar tool-state paint has no transition and follows the canonical engine publication', () => {
  assert.match(
    viewerCss,
    /\.toolbelt_button--topLevelButtonNew--KhQeE\s*\{[^}]*transition:\s*none;/s,
  );

  const renderStart = viewerSource.indexOf('function renderQuickToolbar()');
  const renderEnd = viewerSource.indexOf('function paintedSceneRootCoordinateMetrics()', renderStart);
  const renderSource = viewerSource.slice(renderStart, renderEnd);
  assert.ok(renderStart >= 0 && renderEnd > renderStart);
  assert.match(renderSource, /toolbarUi\.publish\(\)/);
  assert.doesNotMatch(renderSource, /querySelectorAll\('\[data-quick-tool\]'\)|quickToolbar\.innerHTML\s*=/);
  const h = toolbarHarness();
  const selected = tool => new RegExp(`class="[^"]*toolbelt_button--selectedButton--ebyl7[^"]*"[^>]*data-quick-tool="${tool}"`);
  assert.match(h.markup(), selected('move'));
  h.update({ activeTool: 'shape', groups: { shape: 'ellipse' } });
  assert.match(h.markup(), selected('shape'));
  assert.doesNotMatch(h.markup(), selected('move'));
  assert.match(h.markup(), /data-quick-tool="shape"[^>]*aria-label="Ellipse" aria-pressed="true"/);
});

test('Hand tool uses the exact live Figma 24px vector geometry', () => {
  const hand = react.renderToStaticMarkup(react.createElement(react.QuickToolbarIcon, { name: 'hand' }));
  assert.match(hand, /viewBox="0 0 24 24"/);
  assert.match(hand, /fill-rule="evenodd"/);
  assert.match(hand, /M12\.997 8\.62H13V10a\.5\.5 0 0 0 1 0V5\.923A1 1 0 0 1 15\.997 6v2\.62H16V10a\.5\.5 0 0 0 1 0V8a1 1 0 1 1 2 0v\.62h\.01v4\.743q0 \.074-\.01\.143l-\.007\.07a6\.773 6\.773 0 0 1-6\.756 6\.287q-\.243 0-\.47-\.01c-1\.535-\.07-2\.885-\.786-4\.107-1\.92-1\.23-1\.141-2\.28-2\.66-3\.188-4\.219-\.289-\.495-\.486-\.88-\.555-1\.193a\.6\.6 0 0 1-\.016-\.263c\.007-\.029\.022-\.071\.087-\.135a\.57\.57 0 0 1 \.517-\.173c\.224\.03\.518\.165\.807\.434l\.001\.002 1 \.945A1 1 0 0 0 8 12\.604V6a1 1 0 0 1 2 0v4a\.5\.5 0 0 0 1 0V5a1 1 0 1 1 2 0v\.89l-\.003\.11zM7 8\.5V6a2 2 0 0 1 3\.112-1\.662 2 2 0 0 1 3\.775-\.002A2 2 0 0 1 16\.997 6v\.27A2 2 0 0 1 20 8v\.5h\.01v4\.863q0 \.144-\.02\.284a7\.773 7\.773 0 0 1-7\.753 7\.216q-\.266 0-\.516-\.012c-3\.682-\.167-6\.256-3\.449-8\.113-6\.633-\.565-\.969-1\.11-2\.043-\.316-2\.812\.793-\.77 1\.898-\.505 2\.705\.25l\.003\.003 1 \.945z/);
});

test('Escape cancels transient creation state before returning an armed tool to Move', () => {
  const start = viewerSource.indexOf("case 'selection.clear':");
  const end = viewerSource.indexOf("case 'selection.delete':", start);
  const source = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.ok(source.indexOf('cancelPrimaryPointerAction()') < source.indexOf("state.activeTool !== 'move'"));
  assert.ok(source.indexOf('state.localTextEditor') < source.indexOf("state.activeTool !== 'move'"));
  assert.match(source, /if \(state\.activeTool !== 'move'\) \{\s*setActiveTool\('move'\);\s*return true;/);
  assert.ok(source.indexOf("state.activeTool !== 'move'") < source.indexOf('clearEditorSelectionCommand()'));
});

test('arming a creation tool preserves selection until a draft starts', () => {
  const start = viewerSource.indexOf('function setActiveTool(');
  const end = viewerSource.indexOf('function setActiveToolbarGroupItem(', start);
  const source = viewerSource.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(source, /selectCurrentPageForInspector\(\{ render: false \}\)/);

  const draftStart = viewerSource.slice(
    viewerSource.indexOf('function startDraft('),
    viewerSource.indexOf('function updateDraft(', viewerSource.indexOf('function startDraft(')),
  );
  assert.match(draftStart, /selectCurrentPageForInspector\(\{ render: false \}\)/);
});
