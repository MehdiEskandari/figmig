import { viewerFunctionSource } from '../viewer-app/viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  createEffectsSectionRenderer,
  effectSettingsEscapeTransition,
} from './effects-section.js';

const viewerCss = fs.readFileSync(new URL('../viewer.css', import.meta.url), 'utf8');

function renderer(overrides = {}) {
  return createEffectsSectionRenderer({
    state: {},
    utils: { formatMetric: String, parseColorString: (value) => value },
    escapeHtml: (value) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
    figmaIconMarkup: (name) => `<svg data-icon="${name}"><path></path></svg>`,
    designSectionMarkup: (id, title, _description, body, actions) => `<section data-section="${id}"><h2>${title}</h2>${actions}${body}</section>`,
    designFlyoutPosition: () => ({ left: 12, top: 24 }),
    designFlyoutPositionBelow: () => ({ left: 12, top: 24 }),
    designInspectorSidePopoverPosition: () => ({ left: 20, top: 30 }),
    designMenuIsOpen: () => false,
    localStyleNodes: () => [],
    styleRefMatchesNode: () => false,
    effectKindLabel: () => 'Drop shadow',
    effectTypeValue: (effect) => effect?.type || 'DROP_SHADOW',
    effectOpacityValue: () => 1,
    effectDefaultColorForType: () => 'rgba(0,0,0,0.25)',
    effectSupportsOffset: () => true,
    effectSupportsSpread: () => true,
    effectSupportsColor: () => true,
    effectPrimaryMetricLabel: () => 'Blur',
    effectMenuId: (kind, index) => `effect-${kind}-${index}`,
    effectMenuIsOpen: () => false,
    normalizeEffectRecord: (effect) => effect,
    colorHexToken: () => '000000',
    inspectorSectionMarkup: () => '',
    colorRowMarkup: () => '',
    formatColorToken: String,
    EFFECT_TYPE_OPTIONS: [{ value: 'DROP_SHADOW', label: 'Drop shadow' }],
    EFFECT_BLEND_MODE_GROUPS: [],
    ...overrides,
  });
}

test('Effects header exposes exact Apply styles and Add effect actions', () => {
  const markup = renderer().designEffectsSectionMarkup({ id: 'text', type: 'TEXT', effects: [] });
  const stylesIndex = markup.indexOf('aria-label="Effects, Apply styles"');
  const addIndex = markup.indexOf('aria-label="Add effect"');

  assert.ok(stylesIndex >= 0 && addIndex > stylesIndex);
  assert.match(markup, /aria-label="Effects, Apply styles"[^>]*data-design-menu-trigger="effects-apply-styles"/);
  assert.match(markup, /aria-label="Effects, Apply styles"[\s\S]*?data-icon="fillStylesVariables"/);
  assert.match(markup, /aria-label="Add effect"[^>]*data-design-add="effects"/);
  assert.match(markup, /aria-label="Add effect"[\s\S]*?data-icon="plus"/);
});

test('Effects Apply styles trigger reflects its open dialog state', () => {
  const markup = renderer({ designMenuIsOpen: (menuId) => menuId === 'effects-apply-styles' })
    .designEffectsHeaderActionsMarkup();

  assert.match(markup, /class="design-fill-header-action is-open"/);
  assert.match(markup, /aria-expanded="true"/);
});

test('effect style picker lists imported effect styles and marks the active one', () => {
  const styles = [
    { id: 'effect:1', name: 'Drop Shadow/Light', styleType: 'EFFECT' },
    { id: 'effect:2', name: 'Blur', styleType: 'EFFECT' },
  ];
  const markup = renderer({
    localStyleNodes: (kind) => kind === 'EFFECT' ? styles : [],
    styleRefMatchesNode: (ref, style) => ref?.nodeId === style.id,
  }).designEffectStylePickerPopoverMarkup({ effectStyleRef: { nodeId: 'effect:1' } }, {});

  assert.match(markup, /role="dialog" aria-label="Effect styles"/);
  assert.match(markup, /style="left:20px;top:30px;width:216px;height:192px;"/);
  assert.match(markup, /class="design-effect-style-row is-active"[^>]*aria-selected="true"[\s\S]*?data-design-action="apply-document-style"[^>]*data-design-value="effect:1"/);
  assert.match(markup, /class="design-effect-style-row"[^>]*aria-selected="false"[\s\S]*?data-design-value="effect:2"/);
  assert.match(markup, /class="design-effect-style-folder"[^>]*>Drop Shadow<\/div>/);
  assert.match(markup, /class="design-style-picker-name">Light<\/span>/);
});

test('Digital Health effect style description is exposed on hover and focus without changing row actions', () => {
  const description = 'Shadows allow you to add depth and realism to designs by positioning elements on a z-axis.';
  const markup = renderer({
    localStyleNodes: () => [{
      id: '1:120',
      name: 'Shadows/shadow-xs',
      styleType: 'EFFECT',
      styleDescription: description,
    }, {
      id: 'empty',
      name: 'Shadows/Empty',
      styleType: 'EFFECT',
      styleDescription: '',
    }],
  }).designEffectStylePickerPopoverMarkup({}, {});

  assert.match(
    markup,
    /data-design-effect-style-id="1:120"[^>]*data-effect-style-description-row="true"/,
  );
  assert.match(
    markup,
    /data-design-value="1:120"[^>]*aria-describedby="design-effect-style-description-1-120"/,
  );
  assert.match(
    markup,
    /data-design-style-id="1:120"[^>]*aria-describedby="design-effect-style-description-1-120"/,
  );
  assert.match(
    markup,
    new RegExp(`id="design-effect-style-description-1-120" role="tooltip"[^>]*>${description.replaceAll('.', '\\.')}</div>`),
  );
  const emptyRow = markup.slice(
    markup.indexOf('data-design-effect-style-id="empty"'),
    markup.indexOf('data-design-effect-style-id="empty"') + 800,
  );
  assert.doesNotMatch(emptyRow, /data-effect-style-description-row|aria-describedby|role="tooltip"/);
});

test('effect style picker removes soft-deleted duplicates and mirrors Figma folder order', () => {
  const styles = [
    { id: 'drawer', name: 'Drawer', sortPosition: 'O', styleType: 'EFFECT', isPublishable: true },
    { id: 'card', name: 'Card Shadow', sortPosition: 'W', styleType: 'EFFECT', isPublishable: true },
    { id: 'light-old', name: 'Drop Shadow/Light', styleType: 'EFFECT', isPublishable: false },
    { id: 'light', name: 'Drop Shadow/Light', sortPosition: 'P', styleType: 'EFFECT', isPublishable: true },
    { id: 'medium', name: 'Drop Shadow/Medium', sortPosition: 'R', styleType: 'EFFECT', isPublishable: true },
    { id: 'deleted', name: 'Drop', sortPosition: 'T', styleType: 'EFFECT', isSoftDeleted: true },
    { id: 'tab-light', name: 'Tab Bar/Light Mode', sortPosition: 'U', styleType: 'EFFECT', isPublishable: true },
  ];
  const markup = renderer({ localStyleNodes: () => styles })
    .designEffectStylePickerPopoverMarkup({}, {});

  assert.ok(markup.indexOf('data-design-value="drawer"') < markup.indexOf('data-design-value="card"'));
  assert.ok(markup.indexOf('>Drop Shadow</div>') < markup.indexOf('>Tab Bar</div>'));
  assert.match(markup, /data-design-value="light"/);
  assert.doesNotMatch(markup, /data-design-value="light-old"|data-design-value="deleted"|>document</);
  assert.match(markup, /data-design-effect-style-id="drawer"[^>]*aria-selected="false"|aria-selected="false"[^>]*data-design-effect-style-id="drawer"/);
  assert.doesNotMatch(markup, /is-picker-focus/);
});

test('effect style picker reports an empty imported style collection truthfully', () => {
  const markup = renderer().designEffectStylePickerPopoverMarkup({}, {});

  assert.match(markup, /height:80px/);
  assert.match(markup, /aria-label="Create style"[^>]*disabled/);
  assert.doesNotMatch(markup, /Material 3 Design Kit|Simple Design System/);
  assert.doesNotMatch(markup, /data-design-action="apply-document-style"/);
});

test('effect catalog sizing stays anchored and stable while filtering', () => {
  const positions = [];
  const state = {};
  const context = {
    state,
    localStyleNodes: () => [{ id: 'shadow', name: 'QA shadow', styleType: 'EFFECT' }],
    designInspectorSidePopoverPosition: (anchor, width, height, options) => {
      positions.push({ width, height, options });
      return { left: 20, top: 30 };
    },
  };
  assert.match(renderer(context).designEffectStylePickerPopoverMarkup({}, {}), /height:128px/);
  state.designEffectStyleSearch = 'missing';
  const filtered = renderer(context).designEffectStylePickerPopoverMarkup({}, {});
  assert.match(filtered, /height:128px/);
  assert.match(filtered, /No styles match this search\./);
  assert.deepEqual(positions, Array(2).fill({ width: 216, height: 128, options: { bottomInset: 16 } }));
  const dense = renderer({ localStyleNodes: () => Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: `Shadow ${i}` })) });
  assert.match(dense.designEffectStylePickerPopoverMarkup({}, {}), /height:381px/);
});

test('effect style picker exposes only its actual catalog rows', () => {
  const markup = renderer({
    localStyleNodes: () => [{ id: 'drawer', name: 'Drawer', styleType: 'EFFECT' }],
  }).designEffectStylePickerPopoverMarkup({}, {});

  assert.match(markup, /aria-label="Team library"[\s\S]*aria-label="Create style"[\s\S]*aria-label="Close"/);
  assert.match(markup, /role="searchbox"[^>]*placeholder="Search"[^>]*data-design-effect-style-search/);
  assert.match(markup, /aria-label="Edit style"[^>]*data-design-style-picker-action="edit-effect-style"/);
  assert.doesNotMatch(markup, />Material 3 Design Kit<|>Simple Design System</);
  assert.match(viewerCss, /\.design-effect-style-row\s*\{[^}]*grid-template-columns:\s*176px 40px;/s);
  assert.match(viewerCss, /\.design-effect-style-library-row\s*\{[^}]*width:\s*216px;[^}]*height:\s*32px;/s);
});

test('bound effect style uses Figma consumed-style panel instead of detached effect controls', () => {
  const markup = renderer().designEffectsSectionMarkup({
    effectStyleRef: { nodeId: 'drawer' },
    effectStyleName: 'Drawer',
    effects: [{ type: 'DROP_SHADOW' }],
  });

  assert.match(markup, /design-effect-consumed-style-row/);
  assert.match(markup, /aria-label="Drawer"[^>]*data-design-menu-trigger="effects-apply-styles"|data-design-menu-trigger="effects-apply-styles"[^>]*aria-label="Drawer"/);
  assert.match(markup, /data-icon="effectConsumedStyle"|effectConsumedStyle/);
  assert.match(markup, /aria-label="Detach style"[^>]*data-design-effect-style-detach="true"/);
  assert.match(markup, /aria-label="Remove"[^>]*data-design-effect-style-remove="true"/);
  assert.doesNotMatch(markup, /Effect type: Drop shadow|data-design-effect-remove=/);
  assert.match(viewerCss, /design-effects-section--consumed-style \.design-section-heading\s*\{[^}]*width:\s*184px;[^}]*height:\s*16px;/s);
  assert.match(viewerCss, /design-effects-section--consumed-style \.design-section-body\s*\{[^}]*padding:\s*0 0 4px;/s);
});

test('viewer routes the Effect styles dialog into the existing style application owner', () => {
  const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

  assert.match(source, /activeMenu\.menuId === 'effects-apply-styles'[\s\S]*sharedSelectionEffectStyle\(selection\)[\s\S]*designEffectStylePickerPopoverMarkup\(pickerNode, anchorRect\)/);
  assert.match(source, /function effectStylePatch\(styleNode\)[\s\S]*effects: cloneEffectList\(styleNode\?\.effects \|\| \[\]\)[\s\S]*effectStyleRef: styleRefForNode\(styleNode\)/);
  assert.match(source, /styleKind === 'EFFECT'[\s\S]*effectStylePatch\(styleNode\)/);
  assert.match(source, /menuOption\.dataset\.designAction === 'apply-document-style'[\s\S]*applyDocumentStyleToSelection\(menuOption\.dataset\.designValue \|\| '', \{ collection \}\)/);
  assert.match(source, /function detachSelectedEffectStyle\(\)[\s\S]*effectStyleRef: null[\s\S]*effectStyleName: ''/);
  assert.match(source, /function removeSelectedEffectStyle\(\)[\s\S]*effects: \[\][\s\S]*effectStyleRef: null/);
  assert.match(source, /function preserveInspectorScrollAcrossDiscreteMutation\(mutate\)[\s\S]*remainingFrames = 3[\s\S]*requestAnimationFrame\(restore\)/);
});

test('detached effects use Figma one-input two-icon rows', () => {
  const markup = renderer({
    effectKindLabel: () => 'Drop shadow',
    effectTypeValue: () => 'DROP_SHADOW',
  }).designEffectsSectionMarkup({ effects: [{ type: 'DROP_SHADOW', visible: true }] });

  assert.match(markup, /class="design-effect-button"[^>]*aria-label="Effect settings: Drop shadow"[^>]*data-design-menu-trigger="effect-settings-0"/);
  assert.match(markup, /design-effect-button-icon[\s\S]*design-effect-button-label">Drop shadow/);
  assert.doesNotMatch(markup, /design-effect-action--settings|data-design-menu-trigger="effect-row-type-0"/);
  assert.match(markup, /design-effect-action--visibility[^>]*role="checkbox"[^>]*aria-label="Toggle visibility"[^>]*aria-checked="true"/);
  assert.match(
    renderer({
      effectKindLabel: () => 'Drop shadow',
      effectTypeValue: () => 'DROP_SHADOW',
    }).designEffectsSectionMarkup({ effects: [{ type: 'DROP_SHADOW', visible: false }] }),
    /design-effect-action--visibility is-off[^>]*role="checkbox"[^>]*aria-label="Toggle visibility"[^>]*aria-checked="false"/,
  );
  assert.match(viewerCss, /section\.design-section\[data-design-section="effects"\] \.design-effect-row\s*\{[\s\S]*grid-template-columns:\s*156px 8px 24px 4px 24px;[\s\S]*padding:\s*0 8px 0 16px;/);
  assert.match(viewerCss, /section\.design-section\[data-design-section="effects"\] \.design-effect-button\s*\{[\s\S]*width:\s*156px;[\s\S]*height:\s*26px;/);
});

test('populated Effects is a fixed semantic section instead of a disclosure control', () => {
  let sectionOptions = null;
  const markup = renderer({
    designSectionMarkup: (id, title, _description, body, actions, options) => {
      sectionOptions = options;
      return `<section data-section="${id}"><h2>${title}</h2>${actions}${body}</section>`;
    },
  }).designEffectsSectionMarkup({
    effects: [{ type: 'DROP_SHADOW', visible: true }],
  });

  assert.equal(sectionOptions?.fixedOpen, true);
  assert.equal(sectionOptions?.semanticHeading, true);
  assert.match(markup, /<h2>Effects<\/h2>/);
  assert.match(markup, /Effect settings: Drop shadow/);

  renderer({
    designSectionMarkup: (_id, _title, _description, _body, _actions, options) => {
      sectionOptions = options;
      return '<section></section>';
    },
  }).designEffectsSectionMarkup({ effects: [] });
  assert.equal(sectionOptions?.fixedOpen, false);
});

test('Effects rows mirror Figma top-first visual stack while retaining source mutation indices', () => {
  const markup = renderer({
    effectKindLabel: (effect) => effect.type === 'BACKGROUND_BLUR' ? 'Background blur' : 'Drop shadow',
    effectTypeValue: (effect) => effect.type,
    effectMenuId: (kind, index) => `effect-${kind}-${index}`,
  }).designEffectsSectionMarkup({
    effects: [
      { type: 'DROP_SHADOW', visible: true },
      { type: 'BACKGROUND_BLUR', visible: true },
    ],
  });

  const backgroundBlurIndex = markup.indexOf('aria-label="Effect settings: Background blur"');
  const dropShadowIndex = markup.indexOf('aria-label="Effect settings: Drop shadow"');
  assert.ok(backgroundBlurIndex >= 0 && dropShadowIndex > backgroundBlurIndex);
  assert.match(
    markup.slice(backgroundBlurIndex, dropShadowIndex),
    /data-design-menu-trigger="effect-settings-1"[\s\S]*data-design-effect-visibility="1"[\s\S]*data-design-effect-remove="1"/,
  );
  assert.match(
    markup.slice(dropShadowIndex),
    /data-design-menu-trigger="effect-settings-0"[\s\S]*data-design-effect-visibility="0"[\s\S]*data-design-effect-remove="0"/,
  );
});

test('effect settings mirror Figma 240px dialog, nested type tree, and close control', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerHeight: 808 };
  try {
    const markup = renderer({
      designInspectorSidePopoverPosition: () => ({ left: 1030, top: 514 }),
      effectKindLabel: (effect) => effect.type === 'GLASS' ? 'Glass' : 'Drop shadow',
      effectTypeValue: (effect) => effect.type,
      effectMenuIsOpen: (kind) => kind === 'settings-type',
      EFFECT_TYPE_OPTIONS: [
        { value: 'DROP_SHADOW', label: 'Drop shadow' },
        { value: 'GLASS', label: 'Glass' },
        { value: 'SHADER', label: 'Shader', separatorBefore: true },
      ],
    }).designEffectSettingsPopoverMarkup({ effects: [{ type: 'DROP_SHADOW', offset: { x: 5, y: 0 }, radius: 64, spread: 0, color: 'rgba(0,0,0,.08)' }] }, { left: 1286, top: 517 }, { kind: 'settings-type', index: 0 });

    assert.match(markup, /width:240px;height:273px/);
    assert.match(markup, /aria-label="Effect settings"[\s\S]*role="menu" aria-label="Effect type"/);
    assert.match(markup, /role="separator"[\s\S]*data-design-action="open-effect-shader"/);
    assert.match(markup, /data-design-effect-settings-close="true"/);
    assert.match(markup, /data-design-effect-color-open="0"[^>]*data-design-collection="effects"/);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('nested effect menus return to settings and restore their trigger on Escape', () => {
  assert.deepEqual(effectSettingsEscapeTransition('effect-settings-type-0'), {
    parentMenuId: 'effect-settings-0',
    triggerKind: 'type',
  });
  assert.deepEqual(effectSettingsEscapeTransition('effect-settings-blend-12'), {
    parentMenuId: 'effect-settings-12',
    triggerKind: 'blend',
  });
  assert.equal(effectSettingsEscapeTransition('effect-settings-0'), null);

  const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /const effectSettingsEscape = effectSettingsEscapeTransition\(activeMenuId\);[\s\S]*menuId: effectSettingsEscape\.parentMenuId,[\s\S]*renderInspector\(\);[\s\S]*data-design-effect-settings-submenu="\$\{effectSettingsEscape\.triggerKind\}"[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/,
  );
  assert.match(
    source,
    /if \(\/\^effect-settings-\\d\+\$\/\.test\(activeMenuId\)\) \{\s*event\.stopImmediatePropagation\(\);\s*state\.activeDesignMenu = null;\s*renderInspector\(\);\s*focusDesignMenuTrigger\(activeMenuId\);/,
  );
  const focusOwner = viewerFunctionSource(source, 'focusDesignMenuTrigger');
  assert.match(focusOwner, /data-design-menu-trigger="\$\{CSS\.escape\(normalizedMenuId\)\}"/);
  assert.match(focusOwner, /querySelector\(selector\)\)\?\.focus\?\.\(\{ preventScroll: true \}\)/);
});

test('effect type changes pin the established flyout origin to prevent a render blink', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerHeight: 808 };
  try {
    const markup = renderer({
      state: { activeEffectSettingsOrigin: { nodeId: 'target', index: 0, left: 1029, top: 479 } },
      effectTypeValue: (effect) => effect.type,
    }).designEffectSettingsPopoverMarkup(
      { id: 'target', effects: [{ type: 'DROP_SHADOW', offset: { x: 5, y: 0 }, radius: 64, spread: 0, color: 'rgba(0,0,0,.08)' }] },
      { left: 1286, top: 1012 },
      { kind: 'settings', index: 0 },
    );

    assert.match(markup, /style="left:1029px;top:479px;width:240px;height:273px;"/);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('effect settings expose live Noise, Texture, Glass, and progressive-blur branches', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerHeight: 808 };
  const make = (effect) => renderer({
    designInspectorSidePopoverPosition: () => ({ left: 1030, top: 514 }),
    effectKindLabel: (candidate) => ({ NOISE: 'Noise', GRAIN: 'Texture', GLASS: 'Glass', BACKGROUND_BLUR: 'Background blur' }[candidate.type] || candidate.type),
    effectTypeValue: (candidate) => candidate.type,
  }).designEffectSettingsPopoverMarkup({ effects: [effect] }, { left: 1286, top: 517 }, { kind: 'settings', index: 0 });
  try {
    const noise = make({ type: 'NOISE', color: 'rgba(0,0,0,.08)' });
    assert.match(noise, /height:224px/);
    assert.match(noise, /data-design-effect-choice="noiseType"[\s\S]*Noise size X[\s\S]*Density[\s\S]*value="100%"/);

    const texture = make({ type: 'GRAIN' });
    assert.match(texture, /height:213px/);
    assert.match(texture, /Size X[\s\S]*Radius[\s\S]*data-design-effect-checkbox="clipToShape"/);

    const glass = make({ type: 'GLASS' });
    assert.match(glass, /height:313px/);
    assert.match(glass, /aria-label="Refraction"[\s\S]*aria-label="Depth"[\s\S]*aria-label="Splay"/);
    assert.doesNotMatch(glass, /aria-label="Blend mode"/);

    const progressive = make({ type: 'BACKGROUND_BLUR', blurType: 'PROGRESSIVE', radius: 64 });
    assert.match(progressive, /height:156px/);
    assert.match(progressive, /design-effect-settings-segment-row--three[\s\S]*data-design-effect-choice="blurType"[\s\S]*Start[\s\S]*End/);
  } finally {
    globalThis.window = previousWindow;
  }
});

test('viewer wires effect choices, nested color editing, and Shader effects', () => {
  const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  assert.match(source, /function setActiveEffectColorEditor\(index\)[\s\S]*collection:\s*'effects'[\s\S]*effectMenuId\('settings', index\)/);
  assert.match(source, /paintCollection === 'effects'[\s\S]*updateEffectLayer\(index/);
  assert.match(source, /designEffectChoice[\s\S]*setEffectChoice\(index/);
  assert.match(source, /designEffectCheckbox[\s\S]*setEffectCheckbox\(index/);
  assert.match(source, /open-effect-shader[\s\S]*openEffectShaderPicker\(index\)/);
  assert.match(source, /function openEffectShaderPicker\(index\)[\s\S]*effectMenuId\('settings-type', index\)/);
  assert.match(source, /const isEffectShader = activeEditor\.collection === 'effects'[\s\S]*Shader effects/);
  assert.match(source, /!event\.target\.closest\('\.design-shader-fill-picker'\)/);
});

test('effect edits publish one synchronous canvas/inspector snapshot and persist the committed record', () => {
  const source = fs.readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
  const updateEffectLayer = source.slice(
    source.indexOf('function updateEffectLayer('),
    source.indexOf('function syncActiveEffectMenuIndex(', source.indexOf('function updateEffectLayer(')),
  );
  const interactiveMutation = viewerFunctionSource(source, 'updateSelectedNodeInteractive');
  const commitMutation = source.slice(
    source.indexOf('function commitSelectedNodeMutation('),
    source.indexOf('function layoutGuideEntriesForNodeWithWorldRect(', source.indexOf('function commitSelectedNodeMutation(')),
  );

  assert.match(updateEffectLayer, /commitSelectedNodeMutation\([\s\S]*kind:\s*'effects'/);
  assert.match(updateEffectLayer, /preserveSceneDocumentRaster:\s*true[\s\S]*preservePendingSceneDocumentRaster:\s*true/);
  assert.match(commitMutation, /options\.kind === 'effects'[\s\S]*updateSelectedNodeInteractive\([\s\S]*persistLocalScene\(\)/);
  assert.match(interactiveMutation, /syncSelectedNodeFast\([\s\S]*renderInteractiveInspectorPreviewLayer\(\)[\s\S]*updateInspectorPreviewChrome\(\)/);
  assert.match(interactiveMutation, /scheduleInspectorMutationRefresh\(\{[\s\S]*skipSidebarPanel:\s*true[\s\S]*skipInspector:\s*options\.skipInspector === true/);
});
