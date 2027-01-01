import { renderPlayer } from './react-chrome-test-support.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  activatePrototypePlaybackSemanticEntry,
  focusPrototypePlaybackMenuItem,
  prototypeInlinePreviewFocusables,
  prototypePlaybackDialogFocusables,
  prototypePlaybackMenuItems,
  trapPrototypeInlinePreviewTab,
  trapPrototypePlaybackDialogTab,
} from './prototype-playback-a11y.js';

function element(overrides = {}) {
  return {
    attrs: {},
    disabled: false,
    focusCalls: 0,
    tabIndex: -1,
    focus() {
      this.focusCalls += 1;
    },
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
    ...overrides,
  };
}

test('prototype playback menus wrap Arrow keys and honor Home and End', () => {
  const first = element();
  const disabled = element({ disabled: true });
  const last = element();
  const menu = {
    querySelectorAll() {
      return [first, disabled, last];
    },
  };

  assert.deepEqual(prototypePlaybackMenuItems(menu), [first, last]);
  assert.equal(focusPrototypePlaybackMenuItem(menu, first, 'ArrowDown'), last);
  assert.equal(last.focusCalls, 1);
  assert.equal(first.tabIndex, -1);
  assert.equal(last.tabIndex, 0);
  assert.equal(focusPrototypePlaybackMenuItem(menu, last, 'ArrowDown'), first);
  assert.equal(first.focusCalls, 1);
  assert.equal(first.tabIndex, 0);
  assert.equal(last.tabIndex, -1);
  assert.equal(focusPrototypePlaybackMenuItem(menu, first, 'ArrowUp'), last);
  assert.equal(last.focusCalls, 2);
  assert.equal(focusPrototypePlaybackMenuItem(menu, last, 'Home'), first);
  assert.equal(first.focusCalls, 2);
  assert.equal(focusPrototypePlaybackMenuItem(menu, first, 'End'), last);
  assert.equal(last.focusCalls, 3);
});

test('prototype playback menu opens on the checked item with one roving tab stop', () => {
  const first = element();
  const selected = element({
    attrs: { 'aria-checked': 'true' },
  });
  const last = element();
  const menu = {
    querySelectorAll() {
      return [first, selected, last];
    },
  };

  assert.equal(
    focusPrototypePlaybackMenuItem(menu, null, 'Selected'),
    selected,
  );
  assert.equal(selected.focusCalls, 1);
  assert.equal(first.tabIndex, -1);
  assert.equal(selected.tabIndex, 0);
  assert.equal(last.tabIndex, -1);
});

// Browser baseline-2 proved that wrapping from Hide UI selected the hidden Fill
// compatibility row. These injected DOM boundaries pin the actual native helper
// selection; the real menu/keyboard effect still has its separate browser gate.
for (const hiddenKind of ['self', 'hidden-ancestor', 'inert-ancestor', 'aria-hidden-ancestor']) {
  test(`native menu wrapping ignores ${hiddenKind} compatibility items`, () => {
    const blocked = element({
      hidden: hiddenKind === 'self',
      attrs: { 'aria-checked': 'true' },
      closest(selector) {
        if (hiddenKind === 'self') return null;
        const ancestorSelector = hiddenKind === 'hidden-ancestor' ? '[hidden]'
          : hiddenKind === 'inert-ancestor' ? '[inert]' : '[aria-hidden="true"]';
        assert.ok(selector.includes(ancestorSelector));return {};
      },
    });
    const fixed = element({ attrs: { 'aria-checked': 'true' } });
    const responsive = element();
    const hideUi = element();
    const menu = { querySelectorAll: () => [blocked, fixed, responsive, hideUi] };
    assert.deepEqual(prototypePlaybackMenuItems(menu), [fixed, responsive, hideUi]);
    assert.equal(focusPrototypePlaybackMenuItem(menu, null, 'Selected'), fixed);
    assert.equal(focusPrototypePlaybackMenuItem(menu, hideUi, 'ArrowDown'), fixed);
    assert.equal(focusPrototypePlaybackMenuItem(menu, fixed, 'ArrowUp'), hideUi);
    assert.equal(focusPrototypePlaybackMenuItem(menu, hideUi, 'Home'), fixed);
    assert.equal(focusPrototypePlaybackMenuItem(menu, fixed, 'End'), hideUi);
    assert.equal(blocked.focusCalls, 0);
  });
}

test('device scale radios participate in presentation menu focus', () => {
  const selected = element({
    attrs: { 'aria-checked': 'true' },
  });
  const menu = {
    querySelectorAll(selector) {
      assert.match(selector, /menuitemradio/);
      return [selected];
    },
  };

  assert.equal(
    focusPrototypePlaybackMenuItem(menu, null, 'Selected'),
    selected,
  );
  assert.equal(selected.tabIndex, 0);
});

test('accessibility dialog focus order wraps first checkbox and Close', () => {
  const first = element();
  const second = element();
  const close = element();
  const dialog = {
    querySelectorAll() {
      return [first, second];
    },
    querySelector() {
      return close;
    },
  };

  assert.deepEqual(
    prototypePlaybackDialogFocusables(dialog),
    [first, second, close],
  );
  assert.equal(trapPrototypePlaybackDialogTab(dialog, first, true), close);
  assert.equal(close.focusCalls, 1);
  assert.equal(trapPrototypePlaybackDialogTab(dialog, close, false), first);
  assert.equal(first.focusCalls, 1);
  assert.equal(trapPrototypePlaybackDialogTab(dialog, first, false), second);
  assert.equal(second.focusCalls, 1);
});

test('inline Preview focus order keeps aria-disabled navigation controls and wraps the iframe', () => {
  const previous = element({
    attrs: { 'aria-disabled': 'true' },
  });
  const next = element({
    attrs: { 'aria-disabled': 'true' },
  });
  const close = element();
  const frame = element();
  const dialog = {
    querySelectorAll() {
      return [previous, next, close, frame];
    },
  };

  assert.deepEqual(
    prototypeInlinePreviewFocusables(dialog),
    [previous, next, close, frame],
  );
  assert.equal(trapPrototypeInlinePreviewTab(dialog, frame, false), previous);
  assert.equal(previous.focusCalls, 1);
  assert.equal(trapPrototypeInlinePreviewTab(dialog, previous, true), frame);
  assert.equal(frame.focusCalls, 1);
});

test('semantic prototype controls dispatch hyperlinks or the owning click interaction exactly once', () => {
  const hyperlinkCalls = [];
  const eventCalls = [];
  const handlers = {
    runHyperlink(value) {
      hyperlinkCalls.push(value);
      return true;
    },
    runEvent(node, eventType) {
      eventCalls.push([node, eventType]);
      return true;
    },
  };
  const hyperlink = { kind: 'hyperlink', hyperlink: { url: 'https://example.com' } };
  const button = { kind: 'control', node: { id: '1499:2751' } };

  assert.equal(activatePrototypePlaybackSemanticEntry(hyperlink, handlers), true);
  assert.deepEqual(hyperlinkCalls, [hyperlink.hyperlink]);
  assert.deepEqual(eventCalls, []);

  assert.equal(activatePrototypePlaybackSemanticEntry(button, handlers), true);
  assert.deepEqual(eventCalls, [[button.node, 'ON_CLICK']]);
  assert.equal(activatePrototypePlaybackSemanticEntry(null, handlers), false);
});

test('presentation markup and handlers expose the audited menu and modal contracts', async () => {
  const indexSource = renderPlayer({header: { identityName: 'You' }}, {accessibilityOpen: true});
  const [viewerSource, stateSource] = await Promise.all([
    readFile(new URL('../viewer-app.js', import.meta.url), 'utf8'),
    readFile(new URL('../state/create-state.js', import.meta.url), 'utf8'),
  ]);

  assert.match(
    indexSource,
    /role="menuitem"[^>]*data-prototype-playback-options-action="advanced" aria-haspopup="menu" aria-expanded="false" aria-controls="prototype-playback-advanced-menu"/,
  );
  assert.match(
    indexSource,
    /role="dialog" aria-modal="true" aria-labelledby="prototype-playback-accessibility-title" tabindex="-1"/,
  );
  assert.match(
    viewerSource,
    /function handlePrototypePlaybackChromeKeydown\(event\)[\s\S]*?event\.key === 'Tab'[\s\S]*?trapPrototypePlaybackDialogTab/,
  );
  assert.match(
    viewerSource,
    /event\.key === 'ArrowLeft' \|\| event\.key === 'ArrowRight'[\s\S]*?prototypePlaybackAdvancedOptionsOpen/,
  );
  assert.match(
    viewerSource,
    /el\.viewport\?\.addEventListener\('click',[\s\S]*?activatePrototypePlaybackSemanticControl\(event\)/,
  );
  assert.match(
    viewerSource,
    /function activatePrototypePlaybackSemanticControl\(event\)[\s\S]*?activatePrototypePlaybackSemanticEntry\(entry/,
  );
  assert.match(
    indexSource,
    /id="prototype-playback-multiplayer"[^>]*aria-label="Multiplayer tools"[^>]*aria-haspopup="true"[^>]*aria-expanded="false"[\s\S]*?d="M9\.768 6\.768a\.5\.5 0 0 1 \.707\.707l-2\.12 2\.121/,
  );
  assert.match(
    indexSource,
    /id="prototype-playback-multiplayer-popover"[\s\S]*?data-prototype-playback-self-name="">You<\/span> <span>\(You\)<\/span>[\s\S]*?id="prototype-playback-multiplayer-spotlight"[^>]*>Spotlight me/,
  );
  assert.match(
    viewerSource,
    /identityName: String\([\s\S]*?viewerContext\.me\?\.display_name[\s\S]*?data\.meta\?\.user_name[\s\S]*?\|\| 'You'/,
  );
  assert.match(
    indexSource,
    /id="prototype-playback-spotlight-status"[\s\S]*?role="status" aria-live="polite">Waiting for followers…[\s\S]*?id="prototype-playback-spotlight-cancel"[^>]*>Cancel/,
  );
  assert.match(
    indexSource,
    /id="prototype-playback-skip-content"[^>]*>Skip to content<\/button>[\s\S]*?<a [^>]*id="prototype-playback-exit"[^>]*aria-label="File browser"[^>]*href="\/files\/"/,
  );
  assert.match(
    indexSource,
    /class="prototype-playback-stepper" role="toolbar" aria-label="Stepper"[\s\S]*?id="prototype-playback-device-toolbar"[\s\S]*?id="prototype-playback-device-trigger"[\s\S]*?aria-label="Android Large"/,
  );
  assert.match(stateSource, /prototypePlaybackMultiplayerOpen: false/);
  assert.match(stateSource, /prototypePlaybackSpotlightActive: false/);
  assert.match(
    viewerSource,
    /function togglePrototypePlaybackMultiplayer\(\)[\s\S]*?prototypePlaybackMultiplayerOpen = state\.prototypePlaybackMultiplayerOpen !== true/,
  );
  assert.match(
    viewerSource,
    /function setPrototypePlaybackSpotlightActive\(active\)[\s\S]*?prototypePlaybackSpotlightActive = active === true/,
  );
});

test('fullscreen label follows browser-owned Escape exits and refits the player', async () => {
  const viewerSource = await readFile(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(
    viewerSource,
    /function syncPrototypePlaybackFullscreenButton\(\)[\s\S]*?document\.fullscreenElement[\s\S]*?Exit full screen \(F\)[\s\S]*?Enter full screen \(F\)/,
  );
  assert.match(
    viewerSource,
    /document\.addEventListener\('fullscreenchange',[\s\S]*?syncPrototypePlaybackFullscreenButton\(\)[\s\S]*?renderCanvas\(true, \{ skipInspector: true \}\)[\s\S]*?renderPrototypePlaybackChrome\(\)/,
  );
  assert.match(
    viewerSource,
    /window\.setTimeout\(syncPrototypePlaybackFullscreenButton, 250\)/,
  );
});
