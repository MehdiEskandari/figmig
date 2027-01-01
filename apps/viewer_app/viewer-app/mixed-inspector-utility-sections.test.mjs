import assert from 'node:assert/strict';
import test from 'node:test';

import { createMixedInspectorUtilitySectionsRenderer } from './mixed-inspector-utility-sections.js';

function createHarness() {
  const sectionCalls = [];
  const renderer = createMixedInspectorUtilitySectionsRenderer({
    figmaIconMarkup: (name) => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (id, title, kicker, content, actions, options) => {
      sectionCalls.push({ id, title, kicker, content, actions, options });
      return `<section data-test-section="${id}">${actions}${content}</section>`;
    },
  });
  return { renderer, sectionCalls };
}

test('ordinary mixed effects exposes the batch style and add owners', () => {
  const { renderer, sectionCalls } = createHarness();
  renderer.designMixedEffectsSectionMarkup();
  const [{ actions, options }] = sectionCalls;

  assert.deepEqual(options, { defaultOpen: false, semanticHeading: true });
  assert.match(actions, /aria-label="Effects, Apply styles"[^>]*data-design-menu-trigger="effects-apply-styles"/);
  assert.match(actions, /data-icon="fillStylesVariables"/);
  assert.match(actions, /aria-label="Add effect"[^>]*data-design-add="effects"/);
  assert.match(actions, /data-icon="plus"/);
  assert.doesNotMatch(actions, /data-design-create-style=/);
});

test('mixed text effects enables the existing batch style picker owner', () => {
  const { renderer, sectionCalls } = createHarness();
  renderer.designMixedEffectsSectionMarkup({ stylesEnabled: true });
  const [{ actions }] = sectionCalls;

  assert.match(actions, /aria-label="Effects, Apply styles"[^>]*data-design-menu-trigger="effects-apply-styles"/);
  assert.doesNotMatch(actions, /aria-label="Effects, Apply styles"[^>]*disabled/);
});
