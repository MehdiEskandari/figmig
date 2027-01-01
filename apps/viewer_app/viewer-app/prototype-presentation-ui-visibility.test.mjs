import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  prototypePresentationFlowSidebarOpenFromUrl,
  prototypePresentationFigmaShortcutsFromUrl,
  prototypePresentationFigmaShortcutsUrl,
  prototypePresentationHintsOnClickFromUrl,
  prototypePresentationHintsOnClickUrl,
  prototypePresentationUiHiddenFromUrl,
  prototypePresentationUiVisibilityUrl,
} from './prototype-presentation-ui-visibility.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const viewerRoot = path.resolve(currentDir, '..');
const viewerSource = fs.readFileSync(path.join(viewerRoot, 'viewer-app.js'), 'utf8');
const viewerMarkup = renderPlayer();
const viewerCss = fs.readFileSync(path.join(viewerRoot, 'viewer.css'), 'utf8');
const stateSource = fs.readFileSync(
  path.join(viewerRoot, 'state', 'create-state.js'),
  'utf8',
);

function sourceBetween(startToken, endToken) {
  const start = viewerSource.indexOf(startToken);
  assert.notEqual(start, -1, `Missing source token: ${startToken}`);
  const end = viewerSource.indexOf(endToken, start + startToken.length);
  assert.notEqual(end, -1, `Missing source token: ${endToken}`);
  return viewerSource.slice(start, end);
}

test('presentation Options exposes the Figma Hide UI action and shortcut', () => {
  assert.match(
    viewerMarkup,
    /data-prototype-playback-options-action="hide-ui"[\s\S]*?<span class="prototype-playback-options-label">Hide UI<\/span>[\s\S]*?<span class="prototype-playback-options-trail">⌘\\<\/span>/,
  );
  assert.match(
    viewerCss,
    /\.prototype-playback-chrome\.is-ui-hidden \.prototype-playback-header,[\s\S]*?\.prototype-playback-chrome\.is-ui-hidden \.prototype-playback-title-menu,[\s\S]*?display: none !important;/,
  );
  assert.match(
    viewerMarkup,
    /class="prototype-playback-hide-ui-status"[\s\S]*?role="alert">Press ⌘\\ to show the Figmig UI again<\/span>[\s\S]*?data-prototype-playback-hide-ui-copy="true"[^>]*>Copy sharing link<\/button>/,
  );
});

test('hide-ui URL state is explicit, reversible, and preserves the flow deep link', () => {
  const source = (
    'http://127.0.0.1:8123/design/?doc=fixture'
    + '&prototype-flow-session=1045%3A2265'
    + '&prototype-flow-session-mode=present'
    + '#page=32-1261&selection=1045-2265&mode=prototype'
  );
  assert.equal(prototypePresentationUiHiddenFromUrl(source), false);

  const hidden = prototypePresentationUiVisibilityUrl(source, true);
  const hiddenUrl = new URL(hidden);
  assert.equal(hiddenUrl.searchParams.get('hide-ui'), '1');
  assert.equal(hiddenUrl.searchParams.get('doc'), 'fixture');
  assert.equal(hiddenUrl.searchParams.get('prototype-flow-session'), '1045:2265');
  assert.equal(hiddenUrl.searchParams.get('prototype-flow-session-mode'), 'present');
  assert.equal(
    hiddenUrl.hash,
    '#page=32-1261&selection=1045-2265&mode=prototype',
  );
  assert.equal(prototypePresentationUiHiddenFromUrl(hidden), true);

  const shown = prototypePresentationUiVisibilityUrl(hidden, false);
  assert.equal(new URL(shown).searchParams.has('hide-ui'), false);
  assert.equal(prototypePresentationUiHiddenFromUrl(shown), false);
  assert.equal(prototypePresentationUiVisibilityUrl('not a URL', true), 'not a URL');
});

test('the Figma show-proto-sidebar deep link opens only for the explicit value', () => {
  assert.equal(
    prototypePresentationFlowSidebarOpenFromUrl(
      'https://www.figma.com/proto/file/name?show-proto-sidebar=1',
    ),
    true,
  );
  assert.equal(
    prototypePresentationFlowSidebarOpenFromUrl(
      'https://www.figma.com/proto/file/name?show-proto-sidebar=0',
    ),
    false,
  );
});

test('Advanced settings use the exact reversible Figma URL parameters', () => {
  const source = (
    'http://127.0.0.1:8123/design/?doc=fixture&scaling=scale-down'
    + '&content-scaling=fixed#page=1313-2614&selection=1335-2563'
  );
  assert.equal(prototypePresentationFigmaShortcutsFromUrl(source), true);
  assert.equal(prototypePresentationHintsOnClickFromUrl(source), true);

  const shortcutsDisabled = prototypePresentationFigmaShortcutsUrl(source, false);
  assert.equal(
    new URL(shortcutsDisabled).searchParams.get('disable-default-keyboard-nav'),
    '1',
  );
  assert.equal(prototypePresentationFigmaShortcutsFromUrl(shortcutsDisabled), false);
  assert.equal(
    new URL(prototypePresentationFigmaShortcutsUrl(shortcutsDisabled, true))
      .searchParams.has('disable-default-keyboard-nav'),
    false,
  );

  const hintsDisabled = prototypePresentationHintsOnClickUrl(source, false);
  assert.equal(new URL(hintsDisabled).searchParams.get('hotspot-hints'), '0');
  assert.equal(prototypePresentationHintsOnClickFromUrl(hintsDisabled), false);
  assert.equal(
    new URL(prototypePresentationHintsOnClickUrl(hintsDisabled, true))
      .searchParams.has('hotspot-hints'),
    false,
  );
  assert.equal(
    prototypePresentationFigmaShortcutsUrl('not a URL', false),
    'not a URL',
  );
  assert.equal(
    prototypePresentationHintsOnClickUrl('not a URL', false),
    'not a URL',
  );
});

test('Hide UI closes open menus and only the explicit toggle restores chrome', () => {
  const toggle = sourceBetween(
    'function togglePrototypePlaybackUiHidden()',
    'function refreshPrototypePlaybackVariableRendering()',
  );
  assert.match(toggle, /if \(!state\.prototypePlaybackActive\)[\s\S]*?return false/);
  assert.match(
    toggle,
    /state\.prototypePlaybackUiHidden = state\.prototypePlaybackUiHidden !== true/,
  );
  assert.match(
    toggle,
    /state\.prototypeViewMode === 'present'[\s\S]*?prototypePresentationUiVisibilityUrl\([\s\S]*?window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/,
  );
  for (const menuState of [
    'prototypePlaybackOptionsOpen',
    'prototypePlaybackAdvancedOptionsOpen',
    'prototypePlaybackTitleMenuOpen',
  ]) {
    assert.match(toggle, new RegExp(`state\\.${menuState} = false`));
  }
  assert.match(toggle, /renderPrototypePlaybackOptionsMenu\(\)/);
  assert.match(
    toggle,
    /if \(state\.prototypePlaybackUiHidden\)[\s\S]*?showPrototypePlaybackHideUiStatus\(\)/,
  );
  assert.match(viewerSource, /prototypePlaybackHideUiStatusTimer = window\.setTimeout\([\s\S]*?3000\)/);
  assert.match(
    toggle,
    /if \(state\.prototypePlaybackUiHidden\)[\s\S]*?showPrototypePlaybackHideUiStatus\(\)[\s\S]*?else \{[\s\S]*?setPrototypePlaybackChromeVisible\(true, \{ autoHide: true \}\)/,
  );
});

test('Hide UI feedback copies the exact presentation URL', () => {
  const click = sourceBetween(
    "el.viewport?.addEventListener('click'",
    "window.addEventListener('keydown'",
  );
  assert.match(
    click,
    /\[data-prototype-playback-hide-ui-copy\][\s\S]*?void copyTextToClipboard\(window\.location\.href\)/,
  );
});

test('Advanced URL state hydrates Present and updates with each toggle', () => {
  const start = sourceBetween(
    'function startPrototypePlayback(',
    'function exitPrototypePlayback()',
  );
  const restore = sourceBetween(
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(nodes)',
  );
  for (const lifecycle of [start, restore]) {
    assert.match(
      lifecycle,
      /prototypePresentationFigmaShortcutsFromUrl\(window\.location\.href\)/,
    );
    assert.match(
      lifecycle,
      /prototypePresentationHintsOnClickFromUrl\(window\.location\.href\)/,
    );
    assert.match(
      lifecycle,
      /prototypePresentationFlowSidebarOpenFromUrl\(window\.location\.href\)/,
    );
  }
  const toggle = sourceBetween(
    'function togglePrototypePlaybackAdvancedOption(option)',
    'function renderPrototypePlaybackChrome()',
  );
  assert.match(toggle, /prototypePresentationFigmaShortcutsUrl\(/);
  assert.match(toggle, /prototypePresentationHintsOnClickUrl\(/);
  assert.match(
    toggle,
    /window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/,
  );
});

test('the Figma shortcut is gated and pointer reveal cannot override hidden UI', () => {
  assert.match(
    viewerSource,
    /state\.prototypePlaybackFigmaShortcuts !== false[\s\S]*?event\.key === '\\\\'[\s\S]*?\(event\.metaKey \|\| event\.ctrlKey\)[\s\S]*?togglePrototypePlaybackUiHidden\(\)/,
  );
  const pointerMove = sourceBetween(
    "el.viewport?.addEventListener('pointermove'",
    '\n    },',
  );
  assert.doesNotMatch(pointerMove, /prototypePlaybackUiHidden\s*=\s*false/);
  assert.match(pointerMove, /setPrototypePlaybackChromeVisible\(true/);
  assert.match(
    viewerCss,
    /\.prototype-playback-chrome\.is-ui-hidden[\s\S]*?display: none !important;/,
  );
});

test('presentation lifecycle starts clean while Restart preserves the chosen UI state', () => {
  assert.match(stateSource, /prototypePlaybackUiHidden:\s*false/);
  const start = sourceBetween(
    'function startPrototypePlayback(',
    'function exitPrototypePlayback()',
  );
  const exit = sourceBetween(
    'function exitPrototypePlayback()',
    'function restartPrototypePlayback()',
  );
  const restart = sourceBetween(
    'function restartPrototypePlayback()',
    'function backPrototypePlayback()',
  );
  assert.match(
    start,
    /state\.prototypePlaybackUiHidden = \(\s*state\.prototypeViewMode === 'present'\s*&& prototypePresentationUiHiddenFromUrl\(window\.location\.href\)\s*\)/,
  );
  assert.match(exit, /state\.prototypePlaybackUiHidden = false/);
  assert.match(
    exit,
    /prototypePresentationUiVisibilityUrl\(window\.location\.href, false\)[\s\S]*?window\.history\.replaceState\(window\.history\.state, '', nextUrl\)/,
  );
  assert.doesNotMatch(restart, /prototypePlaybackUiHidden/);
});

test('hard reload restores URL-owned Present visibility without leaking it into Preview', () => {
  const restore = sourceBetween(
    'function restorePrototypePlaybackReloadSessionBeforeInitialRender()',
    'function setPrototypePlaybackMaskHierarchyNodes(nodes)',
  );
  assert.match(
    restore,
    /applyPrototypePlaybackReloadSnapshot\([\s\S]*?state\.prototypeViewMode === 'present'[\s\S]*?prototypePresentationUiHiddenFromUrl\(window\.location\.href\)/,
  );
  assert.match(
    viewerSource,
    /import \{[\s\S]*?prototypePresentationUiHiddenFromUrl,[\s\S]*?prototypePresentationUiVisibilityUrl,[\s\S]*?\} from '\.\/viewer-app\/prototype-presentation-ui-visibility\.js'/,
  );
});
