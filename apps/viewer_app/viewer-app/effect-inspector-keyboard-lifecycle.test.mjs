import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createEffectsSectionRenderer } from '../inspector/effects-section.js';
import { blendPickerRovingIndex } from './blend-picker-keyboard-utils.js';
import { viewerFunctionSource } from './viewer-function-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const iosManifest = JSON.parse(readFileSync(
  new URL('../../converter_app/jobs/f5c80a10fdcd499e89d2ffc532415f60/manifest.json', import.meta.url),
  'utf8',
));
const nodeById = new Map(iosManifest.nodes.map((node) => [node.id, node]));

function sourceBetween(start, end) {
  const startIndex = viewerSource.indexOf(start);
  const endIndex = viewerSource.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `missing source marker: ${start}`);
  assert.notEqual(endIndex, -1, `missing source marker: ${end}`);
  return viewerSource.slice(startIndex, endIndex);
}

function renderer(overrides = {}) {
  return createEffectsSectionRenderer({
    state: {},
    utils: {
      formatMetric: String,
      parseColorString: (value) => value,
    },
    escapeHtml: (value) => String(value ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('"', '&quot;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;'),
    figmaIconMarkup: (name) => `<svg data-icon="${name}"></svg>`,
    designSectionMarkup: (id, title, _description, body, actions) => (
      `<section data-section="${id}"><h2>${title}</h2>${actions}${body}</section>`
    ),
    designFlyoutPosition: () => ({ left: 12, top: 24 }),
    designInspectorSidePopoverPosition: () => ({ left: 20, top: 30 }),
    designMenuIsOpen: () => false,
    localStyleNodes: () => [],
    styleRefMatchesNode: () => false,
    effectKindLabel: (effect) => ({
      DROP_SHADOW: 'Drop shadow',
      BACKGROUND_BLUR: 'Background blur',
    }[effect?.type] || 'Layer blur'),
    effectTypeValue: (effect) => (
      effect?.type === 'FOREGROUND_BLUR' ? 'LAYER_BLUR' : effect?.type || 'DROP_SHADOW'
    ),
    effectOpacityValue: () => 1,
    effectDefaultColorForType: () => 'rgba(0,0,0,0.25)',
    effectMenuId: (kind, index) => `effect-${kind}-${index}`,
    effectMenuIsOpen: () => false,
    normalizeEffectRecord: (effect) => effect,
    colorHexToken: () => '000000',
    EFFECT_TYPE_OPTIONS: [
      { value: 'DROP_SHADOW', label: 'Drop shadow' },
      { value: 'BACKGROUND_BLUR', label: 'Background blur' },
    ],
    EFFECT_BLEND_MODE_GROUPS: [[
      { value: 'NORMAL', label: 'Normal' },
      { value: 'MULTIPLY', label: 'Multiply' },
    ]],
    ...overrides,
  });
}

test('locks exact iOS shadow, blur, linked-style, and hidden-effect carriers', () => {
  const mixed = nodeById.get('23:1300');
  const linked = nodeById.get('36:6685');
  const hidden = nodeById.get('1340:19371');

  assert.deepEqual({
    id: mixed.id,
    name: mixed.name,
    pageId: mixed.pageId,
    effects: mixed.effects.map((effect) => ({
      type: effect.type,
      visible: effect.visible !== false,
      blendMode: effect.blendMode,
      radius: effect.radius,
    })),
  }, {
    id: '23:1300',
    name: 'Dark Mode=False',
    pageId: '5:54',
    effects: [
      { type: 'DROP_SHADOW', visible: true, blendMode: 'NORMAL', radius: 64 },
      { type: 'BACKGROUND_BLUR', visible: true, blendMode: 'NORMAL', radius: 80 },
    ],
  });
  assert.deepEqual(linked.effectStyleRef, { nodeId: '1103:6162' });
  assert.equal(linked.effects.length, 3);
  assert.equal(hidden.effects.length, 3);
  assert.ok(hidden.effects.every((effect) => effect.visible === false));
});

test('effect Type and Blend menus expose exactly one selected roving tab stop', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerHeight: 808 };
  try {
    const node = nodeById.get('23:1300');
    const typeMarkup = renderer().designEffectSettingsPopoverMarkup(
      node,
      { left: 1286, top: 517 },
      { kind: 'settings-type', index: 0 },
    );
    assert.match(
      typeMarkup,
      /role="menuitemradio"[^>]*aria-checked="true"[^>]*tabindex="0"[^>]*data-design-value="DROP_SHADOW"/,
    );
    assert.match(
      typeMarkup,
      /role="menuitemradio"[^>]*aria-checked="false"[^>]*tabindex="-1"[^>]*data-design-value="BACKGROUND_BLUR"/,
    );
    assert.match(typeMarkup, /data-effect-settings-menu="effect-settings-type-0"/);

    const blendMarkup = renderer().designEffectSettingsPopoverMarkup(
      node,
      { left: 1286, top: 517 },
      { kind: 'settings-blend', index: 0 },
    );
    assert.match(
      blendMarkup,
      /role="menuitemcheckbox"[^>]*aria-checked="true"[^>]*aria-disabled="false"[^>]*tabindex="0"[\s\S]*data-design-value="NORMAL"/,
    );
    assert.match(
      blendMarkup,
      /role="menuitemcheckbox"[^>]*aria-checked="false"[^>]*aria-disabled="false"[^>]*tabindex="-1"[\s\S]*data-design-value="MULTIPLY"/,
    );
    assert.match(blendMarkup, /data-effect-settings-menu="effect-settings-blend-0"/);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('effect settings keyboard entry, navigation, activation, and focus return are wired', () => {
  const focusSource = sourceBetween(
    'function effectSettingsMenuOptions(menu)',
    'function remapReorderedIndex(',
  );
  const submenuSource = viewerFunctionSource(viewerSource, 'toggleEffectSettingsSubmenu');
  const keydownSource = sourceBetween(
    'const effectSettingsSubmenuTrigger = event.target.closest(',
    'const colorPickerBlendTrigger =',
  );
  const closeSource = sourceBetween(
    "const effectSettingsSubmenu = event.target.closest('[data-design-effect-settings-submenu]');",
    "const effectColorOpen = event.target.closest('[data-design-effect-color-open]');",
  );

  assert.match(focusSource, /aria-checked[\s\S]*aria-selected[\s\S]*classList\.contains\('is-active'\)/);
  assert.match(focusSource, /option\.tabIndex = index === nextIndex \? 0 : -1/);
  assert.match(focusSource, /focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(submenuSource, /const willOpen = currentMenuId !== targetMenuId/);
  assert.match(submenuSource, /focusEffectSettingsSubmenu\(targetMenuId/);
  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp'\]\.includes\(event\.key\)/);
  assert.match(keydownSource, /\['ArrowDown', 'ArrowUp', 'Home', 'End'\]\.includes\(event\.key\)/);
  assert.match(keydownSource, /blendPickerRovingIndex\(\{/);
  assert.match(keydownSource, /event\.key === 'Enter' \|\| event\.key === ' '/);
  assert.match(keydownSource, /options\[activeIndex\]\?\.click\?\.\(\)/);
  assert.match(closeSource, /effectSettingsEscapeTransition\(closingMenuId\)\?\.parentMenuId/);
  assert.match(closeSource, /focusDesignMenuTrigger\(closingParentMenuId\)/);
  assert.match(
    viewerSource,
    /if \(willOpen && \/\^effect-settings-\\d\+\$\/\.test\(String\(menuId \|\| ''\)\)\) \{\s*focusEffectSettingsPrimaryControl\(\)/,
  );
  assert.equal(blendPickerRovingIndex({ count: 3, currentIndex: 0, key: 'ArrowUp' }), 2);
  assert.equal(blendPickerRovingIndex({ count: 3, currentIndex: 2, key: 'ArrowDown' }), 0);
  assert.equal(blendPickerRovingIndex({ count: 3, currentIndex: 1, key: 'Home' }), 0);
  assert.equal(blendPickerRovingIndex({ count: 3, currentIndex: 1, key: 'End' }), 2);
});

test('native row actions and reorder retain the existing effects command boundary', () => {
  const node = nodeById.get('23:1300');
  const markup = renderer().designEffectsSectionMarkup(node);
  const reorderSource = sourceBetween(
    'function reorderDesignLayer(collection, fromIndex, toIndex)',
    'function designLayerDragCardFromEvent(',
  );
  const mutationSource = sourceBetween(
    'function updateEffectLayer(index, mutator, options = {})',
    'function syncActiveEffectMenuIndex(',
  );
  const removeSource = sourceBetween(
    'function removeEffectLayer(index)',
    'function togglePaintVisibility(',
  );
  const addSource = sourceBetween(
    'function addEffectLayer(',
    'function formatList(',
  );

  assert.match(markup, /aria-label="Add effect"[^>]*data-design-add="effects"/);
  assert.equal((markup.match(/role="checkbox"/g) || []).length, 2);
  assert.equal((markup.match(/data-design-effect-remove=/g) || []).length, 2);
  assert.equal((markup.match(/draggable="true"/g) || []).length, 2);
  assert.match(reorderSource, /kind: collection === 'effects' \? 'effects' : 'appearance'/);
  assert.match(reorderSource, /syncActiveEffectMenuIndex/);
  assert.match(mutationSource, /commitSelectedNodeMutation/);
  assert.match(mutationSource, /kind: 'effects'/);
  assert.match(mutationSource, /preserveSceneDocumentRaster: true/);
  assert.match(removeSource, /effects\.splice\(index, 1\)/);
  assert.match(removeSource, /kind: 'effects'/);
  assert.match(addSource, /inspectorEffectsCommands\.defaultEffect\(type\)/);
  assert.match(addSource, /effects\.push\(effect\)/);
  assert.match(addSource, /kind: 'effects'/);
});

test('effect commits retain history, persistence, reload, and realtime ingress ownership', () => {
  const commitSource = sourceBetween(
    'function commitSelectedNodeMutation(mutator, target = null, options = {})',
    'function layoutGuideEntriesForNodeWithWorldRect(',
  );
  const hydrateSource = sourceBetween(
    'function applyNodeStyleRefs(node)',
    'for (const node of nodes) {',
  );
  const realtimeSource = sourceBetween(
    'function applyRealtimeNodeEntry(nodeId, value)',
    'function handleRealtimeMutationsAcknowledged(event)',
  );

  assert.match(commitSource, /options\.kind === 'effects'/);
  assert.match(commitSource, /updateSelectedNodeInteractive/);
  assert.match(commitSource, /persistLocalScene\(\)/);
  assert.match(hydrateSource, /resolveEffectStyleRef\(node\.effectStyleRef\)/);
  assert.match(hydrateSource, /node\.effects = effectStyle/);
  assert.match(realtimeSource, /applyNodeStyleRefs\(clone/);
});
