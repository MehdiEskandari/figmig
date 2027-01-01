import assert from 'node:assert/strict';
import test from 'node:test';

import { mixedSelectionFrameHeaderMarkup } from './mixed-selection-frame-header.js';

const iconMarkup = (name) => `<svg data-test-icon="${name}"></svg>`;

function buttonForTitle(markup, title) {
  const match = markup.match(new RegExp(`<button[^>]*title="${title}"[^>]*>`));
  assert.ok(match, `${title} button must exist`);
  return match[0];
}

test('renders the evidenced Frame action set with existing inspector hooks', () => {
  const markup = mixedSelectionFrameHeaderMarkup({
    __mixedSelectionValues: {
      devModeReady: { kind: 'shared', value: false },
      mask: { kind: 'shared', value: true },
      booleanOperation: { kind: 'shared', value: 'UNION' },
    },
  }, {
    figmaIconMarkup: iconMarkup,
    booleanOperationsMenuOpen: true,
  });

  assert.match(markup, /data-design-mixed-selection-header="true"/);
  assert.match(markup, /<span class="design-section-title">Frame<\/span>/);
  assert.match(buttonForTitle(markup, 'Ready for dev'), /data-design-action="toggle-ready-for-dev"/);
  assert.match(buttonForTitle(markup, 'Ready for dev'), /aria-pressed="false"/);
  assert.match(buttonForTitle(markup, 'Use as mask'), /data-design-action="toggle-mask-selection"/);
  assert.match(buttonForTitle(markup, 'Use as mask'), /aria-pressed="true"/);
  assert.match(buttonForTitle(markup, 'Boolean operations'), /data-design-menu-trigger="boolean-operations"/);
  assert.match(buttonForTitle(markup, 'Boolean operations'), /aria-expanded="true"/);
  assert.match(buttonForTitle(markup, 'Boolean operations'), /data-design-value="UNION"/);
  assert.match(buttonForTitle(markup, 'Wrap in new section'), /data-design-action="convert-to-section"/);
  assert.doesNotMatch(markup, /title="More(?: actions)?"/);

  for (const icon of ['devMode', 'maskSelection', 'booleanUnion', 'frame']) {
    assert.match(markup, new RegExp(`data-test-icon="${icon}"`));
  }
});

test('mixed and unsupported values never borrow pressed state from the aggregate primary', () => {
  const markup = mixedSelectionFrameHeaderMarkup({
    devModeReady: true,
    mask: true,
    booleanOperation: 'SUBTRACT',
    __mixedSelectionValues: {
      devModeReady: { kind: 'mixed' },
      mask: { kind: 'unsupported', reason: 'missing-value' },
      booleanOperation: { kind: 'mixed' },
    },
  }, { figmaIconMarkup: iconMarkup });

  const ready = buttonForTitle(markup, 'Ready for dev');
  const mask = buttonForTitle(markup, 'Use as mask');
  const boolean = buttonForTitle(markup, 'Boolean operations');
  assert.doesNotMatch(ready, /aria-pressed/);
  assert.doesNotMatch(mask, /aria-pressed/);
  assert.doesNotMatch(boolean, /data-design-value="SUBTRACT"/);
  assert.match(ready, /data-design-mixed-state="true"/);
  assert.match(mask, /data-design-mixed-state="true"/);
  assert.match(boolean, /data-design-mixed-state="true"/);
});

test('raw scalar values are not accepted as shared selection state', () => {
  const markup = mixedSelectionFrameHeaderMarkup({
    __mixedSelectionValues: {
      devModeReady: true,
      mask: false,
      booleanOperation: 'INTERSECT',
    },
  }, { figmaIconMarkup: iconMarkup });

  assert.doesNotMatch(buttonForTitle(markup, 'Ready for dev'), /aria-pressed/);
  assert.doesNotMatch(buttonForTitle(markup, 'Use as mask'), /aria-pressed/);
  assert.doesNotMatch(buttonForTitle(markup, 'Boolean operations'), /data-design-value="INTERSECT"/);
});

test('unsupported mixed selections do not expose a Boolean menu trigger', () => {
  const markup = mixedSelectionFrameHeaderMarkup({}, {
    figmaIconMarkup: iconMarkup,
    booleanOperationsAvailable: false,
  });

  assert.doesNotMatch(markup, /title="Boolean operations"/);
});

test('vector Cut results use the Figma selection-count header without frame actions', () => {
  const markup = mixedSelectionFrameHeaderMarkup({}, {
    figmaIconMarkup: iconMarkup,
    selectionCount: 2,
    hideActions: true,
  });

  assert.match(markup, /<span class="design-section-title">2 selected<\/span>/);
  assert.doesNotMatch(markup, /design-frame-header-actions/);
  assert.doesNotMatch(markup, /title="Ready for dev"/);
});

test('variant multi-edit keeps the stop, mask, and Boolean controls even for vector peers', () => {
  const markup = mixedSelectionFrameHeaderMarkup({}, {
    figmaIconMarkup: iconMarkup,
    selectionCount: 6,
    hideActions: true,
    variantMultiEdit: true,
  });
  assert.match(markup, /<span class="design-section-title">6 selected<\/span>/);
  assert.match(buttonForTitle(markup, 'Stop multi-editing'), /role="checkbox"[^>]+aria-checked="true"[^>]+data-design-action="toggle-component-variant-multi-edit"/);
  assert.match(buttonForTitle(markup, 'Use as mask'), /data-design-action="toggle-mask-selection"/);
  assert.match(buttonForTitle(markup, 'Boolean operations'), /data-design-menu-trigger="boolean-operations"/);
  assert.doesNotMatch(markup, /title="Ready for dev"|title="Wrap in new section"/);
});

test('requires the shared Figma icon renderer', () => {
  assert.throws(
    () => mixedSelectionFrameHeaderMarkup({}, {}),
    /requires figmaIconMarkup/,
  );
});
