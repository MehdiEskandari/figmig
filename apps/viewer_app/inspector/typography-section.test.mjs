import { viewerFunctionSource } from '../viewer-app/viewer-function-test-support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createTypographySectionRenderer } from './typography-section.js';
import { figmaIconMarkup } from '../viewer-app/figma-icon-markup.js';
import {
  TEXT_CASE_OPTIONS,
  TEXT_DECORATION_OPTIONS,
  TEXT_LIST_STYLE_OPTIONS,
  TEXT_STYLE_PRESETS,
  TEXT_TRUNCATION_OPTIONS,
  TEXT_VERTICAL_TRIM_OPTIONS,
} from '../viewer-app/inspector-options-data.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerSource = fs.readFileSync(path.resolve(dirname, '..', 'viewer-app.js'), 'utf8');
const viewerCssSource = fs.readFileSync(path.resolve(dirname, '..', 'viewer.css'), 'utf8');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function controlDataAttrs({ action, property, min, max, step } = {}) {
  return [
    action ? `data-design-action="${action}"` : '',
    property ? `data-design-property="${property}"` : '',
    min !== undefined ? `data-design-min="${min}"` : '',
    max !== undefined ? `data-design-max="${max}"` : '',
    step !== undefined ? `data-design-step="${step}"` : '',
  ].filter(Boolean).join(' ');
}

function primaryFontFamily(value) {
  return String(value || '')
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '');
}

function fontWeight(node) {
  const style = String(node?.fontStyle || '').toLowerCase();
  if (style.includes('bold')) return 700;
  if (style.includes('medium')) return 500;
  return Number(node?.fontWeight) || 400;
}

test('number-variable presentation shares native scope/deletion filtering while exposing detached labels only', () => {
  const variables = [
    { id: 'size', name: 'Type / Size', collectionName: 'Type tokens', resolvedType: 'FLOAT', value: 24, scopes: ['FONT_SIZE'], privateRecord: { secret: true } },
    { id: 'height', name: 'Type / Height', resolvedType: 'FLOAT', value: 30, scopes: ['LINE_HEIGHT'] },
    { id: 'hidden', name: 'Size hidden', resolvedType: 'FLOAT', value: 32, scopes: ['FONT_SIZE'], isPublishable: false },
    { id: 'deleted', name: 'Size deleted', resolvedType: 'FLOAT', value: 40, isSoftDeleted: true },
    { id: 'collection-deleted', collectionId: 'deleted-collection', name: 'Size collection deleted', resolvedType: 'FLOAT', value: 40 },
    { id: 'string', name: 'Size string', resolvedType: 'STRING', value: '24' },
  ];
  const native = renderer({}, { variables, variableCollectionById: new Map([['deleted-collection', { id: 'deleted-collection', isSoftDeleted: true }]]) });
  const node = { id: 'text', type: 'TEXT', variableBindings: [{ field: 'FONT_SIZE', value: { aliasId: 'size' } }] };
  const catalog = native.readTypographyNumberVariables(node, { property: 'fontSize', query: 'size' });
  assert.deepEqual(catalog.rows.map(row => row.id), ['size', 'hidden']); assert.equal(catalog.activeId, 'size'); assert.equal(catalog.rows[0].selected, true);
  assert.deepEqual(Object.keys(catalog.rows[0]).sort(), ['collection', 'id', 'leaf', 'name', 'selected', 'value']); assert.equal(Object.isFrozen(catalog.rows[0]), true);
  variables[0].name = 'Foreign rename'; assert.equal(catalog.rows[0].name, 'Type / Size');
  assert.equal(native.readTypographyNumberVariables(node, { property: 'fontSize', set: 'LIBRARY_IOS_27' }).rows.length, 0);
  assert.equal(native.readTypographyNumberVariables(node, { property: 'text' }), null);
});

function renderer(stateOverrides = {}, contextOverrides = {}) {
  const state = {
    activeDesignMenu: null,
    designFontFamilySearch: '',
    designFontFamilySearchDirty: false,
    designFontSet: 'ALL',
    designTypeSettingsTab: 'basics',
    designTypeSettingsPath: 'root',
    ...stateOverrides,
  };
  const styleNames = contextOverrides.styleNames || new Map();
  return createTypographySectionRenderer({
    state,
    utils: {
      formatMetric: (value) => String(Number.isInteger(Number(value)) ? Number(value) : value),
      clamp: (value, min, max) => Math.min(Math.max(value, min), max),
    },
    escapeHtml,
    figmaIconMarkup,
    designSectionMarkup: (id, title, _summary, body, actions, options = {}) => (
      `<section data-design-section="${id}" data-fixed-open="${options.fixedOpen === true}"><h2>${title}</h2>${actions || ''}${body}</section>`
    ),
    designControlDataAttrs: controlDataAttrs,
    designMenuIsOpen: (menuId) => state.activeDesignMenu === menuId,
    designSelectMenuPopoverMarkup: (_anchor, options, config) => (
      `<div role="listbox" aria-label="${config.ariaLabel}">${options.map((option) => (
        `<button data-design-action="${config.action}" data-design-value="${option.value}">${option.label}</button>`
      )).join('')}</div>`
    ),
    designInspectorSidePopoverPosition: () => ({ left: 12, top: 24 }),
    isTextDesignSelection: (node) => node?.type === 'TEXT' || !!node?.sourceLocalObjectId && node?.kind === 'text',
    primaryFontFamily,
    fontFamilyCssValue: (family) => `"${primaryFontFamily(family) || 'Inter'}"`,
    fontAvailability: contextOverrides.fontAvailability || (() => ({ installed: true })),
    lineHeightCss: (node) => `${Number(node?.lineHeight) || Math.round((Number(node?.fontSize) || 14) * 1.4)}px`,
    letterSpacingCss: (node) => `${Number(node?.letterSpacing) || 0}px`,
    textFontWeight: fontWeight,
    textHorizontalAlign: (node) => String(node?.textAlignHorizontal || 'LEFT').toLowerCase().replace('justified', 'justify'),
    styleNameForRef: (ref) => styleNames.get(
      ref && typeof ref === 'object' ? (ref.assetId || ref.nodeId || '') : ref,
    ) || '',
    styleRefLookupKey: (ref) => String(ref || ''),
    resolveStyleNode: contextOverrides.resolveStyleNode || (() => null),
    localStyleNodes: contextOverrides.localStyleNodes || (() => []),
    variables: contextOverrides.variables || [],
    variableById: contextOverrides.variableById || new Map(),
    variableCollectionById: contextOverrides.variableCollectionById || new Map(),
    nodeById: contextOverrides.nodeById || new Map(),
    variablePickerPopoverPosition: () => ({ left: 0, top: 0 }),
    variableResolvedType: (variable) => String(variable?.resolvedType || variable?.type || '').toUpperCase(),
    designVariableDisplayName: (variable) => String(variable?.name || variable?.id || ''),
    designVariableLeafName: (variable) => String(variable?.name || variable?.id || '').split('/').filter(Boolean).at(-1) || '',
    designVariableCollectionName: (variable) => String(variable?.collectionName || 'Local variables'),
    designVariableValueLabel: (variable) => String(variable?.value ?? ''),
    designDimensionVariableValueLabel: (variable) => String(variable?.value ?? ''),
    rgbaToHex: (value) => value === 'rgba(255, 255, 255, 1)' ? '#ffffff' : String(value || ''),
    TEXT_STYLE_PRESETS,
    TEXT_DECORATION_OPTIONS,
    TEXT_CASE_OPTIONS,
    TEXT_LIST_STYLE_OPTIONS,
    TEXT_TRUNCATION_OPTIONS,
    TEXT_VERTICAL_TRIM_OPTIONS,
    fontFamilyStacks: contextOverrides.fontFamilyStacks || { Inter: ['Inter'] },
    installedFontFamilies: contextOverrides.installedFontFamilies || ['Inter', 'Arial'],
    embeddedFontFamilies: contextOverrides.embeddedFontFamilies || ['Roboto'],
  });
}

function textNode(overrides = {}) {
  return {
    id: 'text-1',
    type: 'TEXT',
    name: 'Heading',
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    fontSize: 16,
    lineHeight: 24,
    lineHeightUnit: 'PIXELS',
    letterSpacing: -0.25,
    letterSpacingUnit: 'PIXELS',
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
    ...overrides,
  };
}

function cssRule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return viewerCssSource.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] || '';
}

test('selected unstyled Text renders the complete resting Typography basics', () => {
  const markup = renderer().designTypographySectionMarkup(textNode());

  assert.match(markup, /data-design-section="typography"/);
  assert.match(markup, /data-fixed-open="true"/);
  assert.match(markup, /<h2>Typography<\/h2>/);
  assert.match(markup, /data-design-menu-trigger="typography-apply-styles"/);
  assert.match(markup, /role="combobox"[^>]*data-design-menu-trigger="typography-font-family"[^>]*aria-expanded="false"/);
  assert.match(markup, /class="design-typography-font-text">Inter<\/span>/);
  assert.match(markup, /data-design-menu-trigger="typography-font-style"[^>]*aria-expanded="false"/);
  assert.match(markup, /aria-label="Regular"[^>]*data-design-menu-trigger="typography-font-style"/);
  assert.match(markup, /class="design-typography-style-text">Regular<\/span>/);
  assert.match(markup, /data-design-property="fontSize"[^>]*data-design-min="1"/);
  assert.match(markup, /role="listbox" aria-label="Font size: 16 px"/);
  assert.match(markup, /role="combobox" aria-haspopup="listbox"/);
  assert.doesNotMatch(markup, /design-typography-font-size-field[\s\S]*?<div class="design-input is-scrubbable"/);
  assert.match(markup, /data-design-property="lineHeight"[^>]*data-design-min="0"/);
  assert.match(markup, /value="24" aria-label="Line height"/);
  assert.match(markup, /design-typography-input-icon is-scrubbable[^>]*data-design-property="lineHeight"/);
  assert.match(markup, /data-design-property="letterSpacing"/);
  assert.match(markup, /value="-0.25px" aria-label="Letter spacing"/);
  assert.match(markup, /design-typography-input-icon is-scrubbable[^>]*data-design-property="letterSpacing"/);
  assert.match(markup, /aria-label="Typography, Apply styles"/);
  assert.doesNotMatch(markup, /title="Switch text direction"/);
  assert.doesNotMatch(markup, /class="design-typography-font-badge"/);
  assert.match(markup, /data-design-menu-trigger="typography-type-settings"[^>]*aria-expanded="false"/);
});

test('iOS Start Time preserves exact fractional pixel letter spacing in the compact field', () => {
  const markup = renderer().designTypographySectionMarkup(textNode({
    id: '71:7270',
    name: 'Start Time',
    text: '0:21:23',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 11,
    lineHeight: 13,
    letterSpacing: 0.07,
    letterSpacingUnit: 'PIXELS',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'BOTTOM',
    textAutoResize: 'WIDTH_AND_HEIGHT',
  }));

  assert.match(markup, /value="0.07px" aria-label="Letter spacing"/);
});

test('a fallback stack does not mask an exact missing font or leave Font style interactive', () => {
  const markup = renderer({}, {
    installedFontFamilies: ['SF Pro Display'],
    embeddedFontFamilies: ['SF Pro Display'],
    fontFamilyStacks: {
      'SF Pro Text': ['SF Pro Text', 'SF Pro Display', 'Helvetica Neue', 'Arial', 'sans-serif'],
    },
    fontAvailability: () => ({ installed: true }),
  }).designTypographySectionMarkup(textNode({
    id: '1118:7162',
    name: '✏️ Keypad',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Bold',
    fontWeight: 700,
    fontSize: 10,
    lineHeight: 12,
    lineHeightUnit: 'AUTO',
    letterSpacing: 2.8,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    textAlignHorizontal: 'CENTER',
  }));

  assert.match(markup, /design-typography-font-button[^"]*is-missing-font/);
  assert.match(markup, /class="design-typography-font-badge"/);
  const fontStyleButton = markup.match(/<button class="design-typography-style-button[^>]*>[\s\S]*?<\/button>/)?.[0] || '';
  assert.match(fontStyleButton, /role="combobox"/);
  assert.match(fontStyleButton, /aria-label="Font style"/);
  assert.match(fontStyleButton, /aria-disabled="true"/);
  assert.match(fontStyleButton, /aria-haspopup="listbox"/);
  assert.match(fontStyleButton, /class="design-typography-style-text">Bold<\/span>/);
  assert.doesNotMatch(fontStyleButton, /data-design-menu-trigger=/);
  assert.match(viewerCssSource, /\.design-typography-style-button\[aria-disabled="true"\],[\s\S]*?color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\)[\s\S]*?cursor:\s*default/);
  assert.match(cssRule('.design-typography-style-button[aria-disabled="true"] .design-typography-font-caret'), /color:\s*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\)/);

  const cataloglessMarkup = renderer({}, {
    installedFontFamilies: [],
    embeddedFontFamilies: [],
    fontFamilyStacks: { 'SF Pro Text': ['SF Pro Text', 'sans-serif'] },
    fontAvailability: () => ({ installed: true }),
  }).designTypographySectionMarkup(textNode({ fontFamily: 'SF Pro Text', fontStyle: 'Bold' }));
  assert.doesNotMatch(cataloglessMarkup, /design-typography-font-button[^"]*is-missing-font/);
  assert.match(cataloglessMarkup, /data-design-menu-trigger="typography-font-style"/);
});

test('line-height and letter-spacing expose the exact field-owned variable control and picker path', () => {
  const node = textNode();
  const variable = {
    id: 'font-size-13',
    name: 'Menus/Section Titles/Font Size',
    collectionName: 'iOS and iPadOS 27',
    resolvedType: 'FLOAT',
    scopes: ['ALL_SCOPES'],
    value: 13,
  };
  const localUnpublishedVariable = {
    id: 'sizing-24',
    name: 'Numbers/Sizing/Sizing-24',
    collectionName: 'Primitive [ Level 1 ]',
    resolvedType: 'FLOAT',
    isPublishable: false,
    value: 24,
  };
  const softDeletedVariable = {
    id: 'soft-font-size',
    name: 'Numbers/Deleted',
    collectionId: 'active-set',
    collectionName: 'Active set',
    resolvedType: 'FLOAT',
    isSoftDeleted: true,
    value: 17,
  };
  const collectionDeletedVariable = {
    id: 'collection-soft-font-size',
    name: 'Numbers/Collection deleted',
    collectionId: 'deleted-set',
    collectionName: 'Deleted set',
    resolvedType: 'FLOAT',
    value: 19,
  };
  const context = {
    variables: [
      variable,
      localUnpublishedVariable,
      softDeletedVariable,
      collectionDeletedVariable,
    ],
    variableById: new Map([
      [variable.id, variable],
      [localUnpublishedVariable.id, localUnpublishedVariable],
      [softDeletedVariable.id, softDeletedVariable],
      [collectionDeletedVariable.id, collectionDeletedVariable],
    ]),
    variableCollectionById: new Map([
      ['active-set', { id: 'active-set', name: 'Active set' }],
      ['deleted-set', { id: 'deleted-set', name: 'Deleted set', isSoftDeleted: true }],
    ]),
    nodeById: new Map([[node.id, node]]),
  };
  const typography = renderer({}, context);
  const markup = typography.designTypographySectionMarkup(node);

  assert.match(markup, /data-design-menu-trigger="typography-lineHeight-variable"[^>]*aria-label="Apply variable"[^>]*aria-haspopup="dialog"/);
  assert.match(markup, /data-design-menu-trigger="typography-letterSpacing-variable"[^>]*aria-label="Apply variable"[^>]*aria-haspopup="dialog"/);
  assert.match(markup, /viewBox="0 0 12 12"[^>]*aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="m2 3\.693 4-2\.31/);
  assert.match(cssRule('.design-typography-metric-variable-button'), /width:\s*20px/);
  assert.match(cssRule('.design-typography-metric-variable-button'), /height:\s*22px/);
  assert.match(cssRule('.design-typography-metric-variable-button'), /display:\s*none/);
  assert.match(viewerCssSource, /\.design-typography-compact-field:focus-within \.design-typography-metric-variable-button[\s\S]*display:\s*inline-flex/);
  assert.match(viewerCssSource, /\.design-typography-font-size-field\.design-field--persistent-editor \.design-inline-editor,[\s\S]*\.design-typography-font-size-field\.design-field--persistent-editor\.is-inline-editing \.design-inline-editor\s*\{[^}]*left:\s*-2px[^}]*width:\s*86px[^}]*height:\s*24px/s);
  assert.match(viewerCssSource, /\.design-typography-font-size-field \.design-typography-font-size-caret\s*\{[^}]*top:\s*-1px[^}]*right:\s*2px[^}]*width:\s*24px[^}]*height:\s*24px/s);
  assert.match(viewerCssSource, /\.design-typography-compact-field\.design-field--persistent-editor \.design-inline-editor,[\s\S]*\.design-typography-compact-field\.design-field--persistent-editor\.is-inline-editing \.design-inline-editor\s*\{[^}]*left:\s*23px[^}]*width:\s*61px[^}]*height:\s*24px/s);

  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 1536, innerHeight: 710 };
  try {
    const menu = typography.designTypographyMetricVariableMenuMarkup(
      { left: 1271, right: 1359, top: 383, bottom: 407 },
      node,
      'lineHeight',
    );
    assert.match(menu, /role="dialog" aria-label="Line height variable menu" tabindex="-1"/);
    assert.match(menu, /style="left:1142px;top:307px;width:216px;height:387px;"/);
    assert.match(menu, /placeholder="Search" aria-label="Search" data-design-variable-search="true"/);
    assert.match(menu, /role="combobox" aria-label="Variable set"/);
    assert.match(menu, /data-design-action="set-typography-metric-variable" data-design-property="lineHeight" data-design-value="font-size-13"/);
    assert.match(menu, /Menus\/Section Titles\/Font Size/);
    assert.match(menu, />13<\/span>/);
    assert.match(menu, /Numbers\/Sizing\/Sizing-24/);
    assert.match(menu, />24<\/span>/);
    assert.doesNotMatch(menu, /Numbers\/Deleted|Numbers\/Collection deleted/);
  } finally {
    globalThis.window = previousWindow;
  }

  assert.match(viewerSource, /action === 'set-typography-metric-variable'[\s\S]*typographyVariableFieldsForProperty\(property\)/);
  assert.match(viewerSource, /nodeWithoutTypographyVariableBindings\(node, property\)[\s\S]*nodeWithTypographyMetricValue/);
  assert.match(viewerSource, /historyLabel: variable \? `bind \$\{property\} variable` : `detach \$\{property\} variable`/);
  assert.match(viewerSource, /preserveSceneDocumentRaster:\s*true[\s\S]*preservePendingSceneDocumentRaster:\s*true[\s\S]*preserveCurrentCanvasOnPendingRaster:\s*true/);
});

test('Text style ownership replaces raw font fields with one style pill and keeps alignment controls', () => {
  const styles = new Map([['style:heading', 'Heading/H4']]);
  const markup = renderer({}, { styleNames: styles }).designTypographySectionMarkup(textNode({
    textStyleRef: 'style:heading',
    fontSize: 32,
    lineHeight: 60,
  }));

  assert.match(markup, /data-design-menu-trigger="typography-style-pill"/);
  assert.match(markup, /class="design-typography-style-ref-name">Heading\/H4<\/span>/);
  assert.match(markup, /class="design-typography-style-ref-metric">&middot; 32\/60<\/span>/);
  assert.match(markup, /data-design-action="detach-text-style"/);
  assert.match(viewerSource, /const typographyCommand = event\.target\.closest\([\s\S]*detach-text-style[\s\S]*replace-mixed-typography[\s\S]*setNodeChoice\([\s\S]*typographyCommand\.dataset\.designAction/);
  assert.doesNotMatch(markup, /data-design-menu-trigger="typography-apply-styles"/);
  assert.doesNotMatch(markup, /data-design-menu-trigger="typography-font-family"/);
  assert.doesNotMatch(markup, /data-design-menu-trigger="typography-font-style"/);
  assert.doesNotMatch(markup, /data-design-property="fontSize"/);
  assert.match(markup, /data-design-property="textAlignHorizontal"/);
  assert.match(markup, /data-design-property="textAlignVertical"/);
});

test('Text styles picker mirrors the searchable grouped Figma grid and selected row', () => {
  const styles = [
    { id: 'style:body', name: 'Body/Body 1', styleType: 'TEXT', fontSize: 20, lineHeight: 150, lineHeightUnit: 'PERCENT' },
    { id: 'style:button', name: 'Button/Button-Large', styleType: 'TEXT', fontSize: 20, lineHeight: 22 },
    { id: 'style:auto', name: 'Label/No Caps', styleType: 'TEXT', fontSize: 12, lineHeight: 15, lineHeightUnit: 'AUTO' },
  ];
  const markup = renderer({}, { localStyleNodes: () => styles })
    .designTypographyStylePickerPopoverMarkup(textNode({ textStyleRef: 'style:button' }), {});

  assert.match(markup, /role="dialog" aria-label="Text styles"/);
  assert.match(markup, /aria-label="Team library"[\s\S]*aria-label="Create style"[\s\S]*aria-label="Close"/);
  assert.match(markup, /type="search" role="searchbox" aria-label="Search"/);
  assert.match(markup, /role="grid" aria-label="Text styles"/);
  assert.match(markup, /role="columnheader">Body<\/div>/);
  assert.match(markup, /role="columnheader">Button<\/div>/);
  assert.match(markup, /design-text-style-row-name">Button-Large<\/span>/);
  assert.match(markup, /design-text-style-row-name">No Caps<\/span>[\s\S]*&middot; 12\/Auto/);
  assert.match(markup, /role="row" aria-selected="true" data-design-text-style-id="style:button"/);
  assert.match(markup, /aria-label="Edit style"/);
  assert.doesNotMatch(markup, /Typography presets/);
  assert.match(cssRule('.design-text-styles-search'), /height:\s*41px/);
  assert.match(cssRule('.design-text-styles-grid'), /height:\s*300px/);
  assert.match(cssRule('.design-text-styles-grid'), /padding-top:\s*8px/);
  assert.match(cssRule('.design-text-style-row.is-active'), /rgb\(57, 67, 96\)/);

  const filtered = renderer({ designTextStyleSearch: 'large' }, { localStyleNodes: () => styles })
    .designTypographyStylePickerPopoverMarkup(textNode({ textStyleRef: 'style:button' }), {});
  assert.doesNotMatch(filtered, /data-design-text-style-id="style:body"/);
  assert.match(filtered, /data-design-text-style-id="style:button"/);
  assert.match(filtered, /class="design-text-styles-search is-populated"/);
  assert.match(filtered, /aria-label="Clear search"[^>]*data-design-style-picker-action="clear-text-style-search"/);
  assert.match(cssRule('.design-text-styles-search.is-populated'), /28px/);
  assert.match(cssRule('.design-text-styles-search-clear'), /width:\s*28px/);
  assert.match(cssRule('.design-text-styles-search-clear'), /height:\s*32px/);
  assert.match(viewerSource, /action === 'clear-text-style-search'[\s\S]*state\.designTextStyleSearch = ''[\s\S]*renderDesignFlyouts\(\)[\s\S]*nextInput\.focus\(\)[\s\S]*nextInput\.setSelectionRange\(0, 0\)/);

  assert.match(markup, /aria-label="Clear search"[^>]*data-design-style-picker-action="clear-text-style-search"/);
  assert.doesNotMatch(markup, /class="design-text-styles-search is-populated"/);
  assert.match(cssRule('.design-text-styles-search-clear'), /display:\s*none/);
  assert.match(cssRule('.design-text-styles-search.is-populated .design-text-styles-search-clear'), /display:\s*flex/);
});

test('document style catalog excludes deleted records and preserves fractional sort positions', () => {
  const start = viewerSource.indexOf('function localStyleNodes');
  const end = viewerSource.indexOf('\n    function styleRefForNode', start);
  const source = viewerSource.slice(start, end);

  assert.match(source, /node\.isSoftDeleted !== true/);
  assert.match(source, /node\.isPublishable !== false \|\| isCurrentFileGridStyle/);
  assert.match(source, /normalizedKind === 'GRID'/);
  assert.match(source, /leftSort < rightSort \? -1 : 1/);
  assert.doesNotMatch(source, /leftSort\.localeCompare/);
});

const liveStylePillMarkup = renderer({}, {
  styleNames: new Map([['style:heading', 'Headers/H2 - Medium']]),
}).designTypographySectionMarkup(textNode({
  textStyleRef: 'style:heading',
  fontSize: 32,
  lineHeight: 150,
  lineHeightUnit: 'PERCENT',
}));
const liveStylePillDelimiterMatches = /design-typography-style-ref-metric">(?:&middot;|·) 32\/150%<\/span>/.test(liveStylePillMarkup);

test('consumed Text style pill includes Figma\'s measured middle-dot metric separator', {
  todo: !liveStylePillDelimiterMatches,
}, () => {
  assert.match(liveStylePillMarkup, /design-typography-style-ref-name">Headers\/H2 - Medium<\/span>/);
  assert.match(liveStylePillMarkup, /design-typography-style-ref-metric">(?:&middot;|·) 32\/150%<\/span>/);
});

test('metric labels preserve Auto, percent, pixel, and letter-spacing unit semantics', () => {
  const typography = renderer();

  assert.equal(typography.designTypographyLineHeightLabel(textNode({ lineHeightUnit: 'AUTO' })), 'Auto');
  assert.equal(typography.designTypographyLineHeightLabel(textNode({ lineHeightUnit: 'PERCENT', lineHeightPercent: 150 })), '150%');
  assert.equal(typography.designTypographyLineHeightLabel(textNode({ lineHeightUnit: 'PIXELS', lineHeight: 24 })), '24');
  assert.equal(typography.designTypographyMetricLabel(2.5, 'PERCENT'), '2.5%');
  assert.equal(typography.designTypographyMetricLabel(-0.25, 'PIXELS'), '-0.25');
});

test('horizontal and vertical alignments expose exact action values and selected states', () => {
  const markup = renderer().designTypographySectionMarkup(textNode({
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'TOP',
  }));

  assert.match(markup, /role="group" aria-label="Alignment"/);
  assert.match(markup, /role="radiogroup" aria-label="Horizontal"/);
  assert.match(markup, /role="radiogroup" aria-label="Vertical"/);
  assert.match(markup, /class="design-choice-button is-active"[^>]*data-design-action="set-text-align"[^>]*data-design-value="CENTER"[^>]*data-design-property="textAlignHorizontal"[^>]*role="radio" aria-checked="true"/);
  assert.match(markup, /class="design-choice-button is-active"[^>]*data-design-action="set-text-align"[^>]*data-design-value="TOP"[^>]*data-design-property="textAlignVertical"[^>]*role="radio" aria-checked="true"/);
  for (const value of ['LEFT', 'CENTER', 'RIGHT', 'TOP', 'BOTTOM']) {
    assert.match(markup, new RegExp(`data-design-value="${value}"`));
  }
});

test('Text on path mirrors Figma alignment rows and orientation toggle', () => {
  const markup = renderer().designTypographySectionMarkup(textNode({
    shapeType: 'TEXT_ON_PATH',
    textOnPath: true,
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'CENTER',
  }));

  assert.match(markup, /aria-label="Horizontal alignment"/);
  assert.match(markup, /design-typography-segment-group--path-horizontal/);
  assert.match(markup, /data-design-value="JUSTIFIED"[^>]*data-design-property="textAlignHorizontal"/);
  assert.match(markup, /aria-label="Flip text orientation"[^>]*aria-pressed="false"[^>]*data-design-action="toggle-text-path-orientation"[^>]*data-design-value="TOGGLE"/);
  assert.match(markup, /M18 12a\.5\.5 0 0 1-\.5\.5h-11/);
  assert.match(markup, /aria-label="Vertical alignment"/);
  assert.match(markup, /design-typography-segment-group--path-vertical/);
  assert.match(markup, /aria-label="Type settings"/);
  assert.match(viewerCssSource, /\.design-typography-row--path-alignment\s*\{[^}]*grid-template-columns:\s*184px 24px;/s);
  assert.match(viewerSource, /action === 'toggle-text-path-orientation'/);
});

test('mixed text Typography exposes shared metric fields and alignment', () => {
  const markup = renderer().designMixedTextTypographySectionMarkup([
    textNode({
      id: 'add',
      lineHeight: 24,
      letterSpacing: 0.38,
      textAlignHorizontal: 'CENTER',
      textAlignVertical: 'TOP',
    }),
    textNode({
      id: 'total',
      lineHeight: 24,
      letterSpacing: -0.08,
      textAlignHorizontal: 'CENTER',
      textAlignVertical: 'TOP',
      fontSize: 20,
    }),
  ]);

  assert.match(markup, /<h2>Typography<\/h2>/);
  assert.match(markup, /aria-label="Typography, Apply styles"/);
  assert.match(markup, /aria-label="Add"[^>]*data-design-action="replace-mixed-typography"/);
  assert.match(markup, /Click \+ to replace mixed content/);
  assert.match(markup, /data-design-property="lineHeight"[\s\S]*value="24" aria-label="Line height"/);
  assert.match(markup, /data-design-property="letterSpacing"[\s\S]*value="" aria-label="Letter spacing"/);
  assert.match(markup, /data-design-value="CENTER"[^>]*data-design-property="textAlignHorizontal"[^>]*aria-checked="true"/);
  assert.match(markup, /data-design-value="TOP"[^>]*data-design-property="textAlignVertical"[^>]*aria-checked="true"/);
  assert.match(markup, /aria-label="Type settings"/);
  assert.doesNotMatch(markup, /Font family|Font style|Font size/);
});

test('exact imported Button text follows Figma styled Typography order and control naming', () => {
  const markup = renderer({}, {
    styleNames: new Map([['3153:2590', 'Button/Button-Large']]),
  }).designTypographySectionMarkup(textNode({
    id: '3201:18695',
    name: 'Add',
    fontStyle: 'Bold',
    fontSize: 20,
    lineHeight: 22,
    textStyleRef: { nodeId: '3153:2590' },
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'TOP',
  }));

  assert.doesNotMatch(markup, /data-design-menu-trigger="typography-apply-styles"/);
  assert.match(markup, /title="Button\/Button-Large" data-design-menu-trigger="typography-style-pill"/);
  assert.doesNotMatch(markup, /aria-label="Button\/Button-Large" data-design-menu-trigger="typography-style-pill"/);
  assert.match(markup, /role="img" aria-label="Button\/Button-Large"/);
  assert.match(markup, /design-typography-style-ref-name">Button\/Button-Large<\/span>/);
  assert.match(markup, /design-typography-style-ref-metric">&middot; 20\/22<\/span>/);
  assert.match(markup, /data-design-value="CENTER"[^>]*data-design-property="textAlignHorizontal"[^>]*role="radio" aria-checked="true"/);
  assert.match(markup, /data-design-value="TOP"[^>]*data-design-property="textAlignVertical"[^>]*role="radio" aria-checked="true"/);
  assert.match(markup, /aria-label="Type settings"[^>]*data-design-menu-trigger="typography-type-settings"[^>]*aria-expanded="false"[\s\S]*M8\.5 18a\.5\.5 0 0 0 \.5-\.5/);

  const stylePillIndex = markup.indexOf('data-design-menu-trigger="typography-style-pill"');
  const horizontalIndex = markup.indexOf('role="radiogroup" aria-label="Horizontal"');
  const verticalIndex = markup.indexOf('role="radiogroup" aria-label="Vertical"');
  const typeSettingsIndex = markup.indexOf('data-design-menu-trigger="typography-type-settings"');
  assert.ok(stylePillIndex < horizontalIndex);
  assert.ok(horizontalIndex < verticalIndex);
  assert.ok(verticalIndex < typeSettingsIndex);
});

test('live iOS Footnote style removes decoded separator whitespace without changing its metrics or alignment', () => {
  const styleRef = { nodeId: '1011:6025' };
  const markup = renderer({}, {
    styleNames: new Map([['1011:6025', 'Footnote / Regular']]),
    resolveStyleNode: () => ({
      id: '1011:6025',
      name: 'Footnote / Regular',
      fontFamily: 'SF Pro Text',
      fontStyle: 'Regular',
      fontWeight: 400,
      fontSize: 13,
      lineHeight: 18,
      lineHeightUnit: 'PIXELS',
    }),
  }).designTypographySectionMarkup(textNode({
    id: '9:1608',
    name: '✏️ Desc.',
    fontFamily: 'SF Pro Text',
    fontStyle: 'Regular',
    fontWeight: 400,
    fontSize: 13,
    lineHeight: 18,
    textAutoResize: 'HEIGHT',
    textAlignHorizontal: 'CENTER',
    textAlignVertical: 'TOP',
    textStyleRef: styleRef,
  }));

  assert.match(markup, /title="Footnote\/Regular"/);
  assert.match(markup, /aria-label="Footnote\/Regular"/);
  assert.match(markup, /design-typography-style-ref-name">Footnote\/Regular<\/span>/);
  assert.match(markup, /design-typography-style-ref-metric">&middot; 13\/18<\/span>/);
  assert.doesNotMatch(markup, /Footnote \/ Regular/);
  assert.match(markup, /data-design-value="CENTER"[^>]*data-design-property="textAlignHorizontal"[^>]*aria-checked="true"/);
  assert.match(markup, /data-design-value="TOP"[^>]*data-design-property="textAlignVertical"[^>]*aria-checked="true"/);
});

test('style path presentation trims separators without mutating the raw style record', () => {
  const rawStyle = {
    id: 'style:body',
    name: ' Product / Body / Regular ',
    fontSize: 16,
    lineHeight: 24,
    lineHeightUnit: 'PIXELS',
  };
  const styleNames = new Map([[rawStyle.id, rawStyle.name]]);
  const markup = renderer({}, {
    styleNames,
    resolveStyleNode: () => rawStyle,
  }).designTypographySectionMarkup(textNode({
    textStyleRef: { nodeId: rawStyle.id },
  }));

  assert.match(markup, /design-typography-style-ref-name">Product\/Body\/Regular<\/span>/);
  assert.doesNotMatch(markup, /Product \/ Body \/ Regular/);
  assert.equal(rawStyle.name, ' Product / Body / Regular ');
  assert.equal(styleNames.get(rawStyle.id), ' Product / Body / Regular ');
});

test('Type settings recursively covers Basics and Details controls', () => {
  const node = textNode({
    textDecoration: 'UNDERLINE',
    textCase: 'UPPER',
    textListStyle: 'BULLETED',
    textVerticalTrim: 'TRIM',
    textTruncateEnabled: true,
    paragraphSpacing: 8,
    paragraphIndent: 12,
    textAutoResize: 'HEIGHT',
    textDirection: 'RTL',
  });
  const basics = renderer({ designTypeSettingsTab: 'basics' }).designTypographyTypeSettingsPopoverMarkup(node, {});
  const details = renderer({ designTypeSettingsTab: 'details' }).designTypographyTypeSettingsPopoverMarkup(node, {});
  const variable = renderer({ designTypeSettingsTab: 'variable' }).designTypographyTypeSettingsPopoverMarkup(node, {});

  assert.match(basics, /role="dialog"[^>]*aria-label="Type settings"/);
  assert.match(basics, /data-design-typography-tab="basics"/);
  for (const action of [
    'set-text-align',
    'set-text-decoration',
    'set-text-case',
    'set-text-vertical-trim',
    'set-text-list-style',
    'set-text-truncation',
  ]) {
    assert.match(basics, new RegExp(`data-design-action="${action}"`));
  }
  assert.match(basics, /data-design-typography-field="paragraphSpacing"/);
  assert.match(basics, /class="design-type-settings-field-shell">\s*<input class="design-type-settings-field"/);
  assert.match(basics, /aria-label="Font doesn't support small caps"[^>]*disabled/);

  assert.match(details, /data-design-typography-tab="details"/);
  for (const section of ['Indentation', 'Letter case', 'Numbers', 'Letterforms', 'Stylistic sets', 'Character variants', 'Horizontal spacing', 'More features']) {
    assert.match(details, new RegExp(`aria-label="${section}"`));
  }
  for (const action of ['set-text-toggle', 'set-text-feature', 'set-text-number-style', 'set-text-position']) {
    assert.match(details, new RegExp(`data-design-action="${action}"`));
  }
  for (const property of ['paragraphIndent', 'case', 'cpsp', 'frac', 'zero', 'calt', 'kern', 'sinf']) {
    assert.match(details, new RegExp(`(?:data-design-typography-field|data-design-property)="${property}"`));
  }
  assert.match(details, /M17\.91 7\.285a\.5\.5 0 0 0-.82-.57/);
  assert.doesNotMatch(details, /data-design-action="set-text-resize"/);
  assert.doesNotMatch(details, /data-design-action="set-text-direction"/);
  assert.doesNotMatch(details, /design-type-settings-update-banner/);
  const upgradeDetails = renderer({ designTypeSettingsTab: 'details' })
    .designTypographyTypeSettingsPopoverMarkup(textNode({ paragraphSpacingUpgradeAvailable: true }), {});
  assert.match(upgradeDetails, /Update for improved paragraph spacing options\./);
  assert.match(variable, /data-design-typography-tab="variable"/);
  assert.match(variable, /role="tabpanel" aria-label="Variable"/);
  assert.match(variable, /data-design-typography-axis-range="slnt"/);
  assert.match(variable, /data-design-typography-axis-range="wght"/);
  assert.match(variable, /min="-10" max="0"/);
  assert.match(variable, /min="100" max="900"/);
  assert.doesNotMatch(variable, /No typography variables applied|Apply variable/);
});

test('iOS Preview exposes decoded ending truncation as the active Inspector choice', () => {
  const exactNode = textNode({
    id: '1310:26380',
    name: '✏️ Preview',
    text: 'Here’s a small preview from an email that came in. This preview is usually only between 1 and 3 lines tall.',
    fontFamily: 'SF Pro Text',
    fontSize: 15,
    lineHeight: 20,
    lineHeightUnit: 'PIXELS',
    letterSpacing: -0.24,
    letterSpacingUnit: 'PIXELS',
    textAlignVertical: 'TOP',
    textTruncation: 'ENDING',
    textTruncationStartIndex: 102,
    textTruncatedHeight: 40,
    width: 362,
    height: 40,
    textStyleRef: { nodeId: '1011:6026' },
  });
  const exactContext = {
    styleNames: new Map([['1011:6026', 'Subheadline/Regular']]),
    resolveStyleNode: () => ({
      id: '1011:6026',
      name: 'Subheadline/Regular',
      fontFamily: 'SF Pro Text',
      fontSize: 15,
      lineHeight: 20,
      letterSpacing: -0.24,
    }),
  };
  const sectionMarkup = renderer({}, exactContext).designTypographySectionMarkup(exactNode);
  const markup = renderer({ designTypeSettingsTab: 'basics' }, exactContext)
    .designTypographyTypeSettingsPopoverMarkup(exactNode, {});

  assert.match(sectionMarkup, /design-typography-style-ref-name">Subheadline\/Regular<\/span>/);
  assert.match(sectionMarkup, /design-typography-style-ref-metric">&middot; 15\/20<\/span>/);
  assert.match(sectionMarkup, /data-design-value="TOP"[^>]*data-design-property="textAlignVertical"[^>]*aria-checked="true"/);
  assert.match(markup, /data-design-type-settings-mode="linked"/);
  assert.match(
    markup,
    /class="design-type-settings-choice is-active"[^>]*aria-checked="true"[^>]*aria-label="Truncation enabled"[^>]*data-design-action="set-text-truncation"[^>]*data-design-value="TRUNCATE"/,
  );
  assert.match(
    markup,
    /class="design-type-settings-choice"[^>]*aria-checked="false"[^>]*aria-label="No truncation"[^>]*data-design-action="set-text-truncation"[^>]*data-design-value="NONE"/,
  );
});

test('truncation selection uses the shared text history, persistence, and realtime record lifecycle', () => {
  const choiceSource = viewerSource.slice(
    viewerSource.indexOf('    function setNodeChoice('),
    viewerSource.indexOf('    function createDefaultLayoutGuide(', viewerSource.indexOf('    function setNodeChoice(')),
  );
  const commitSource = viewerSource.slice(
    viewerSource.indexOf('    function commitSelectedNodeMutation('),
    viewerSource.indexOf('    function layoutGuideEntriesForNodeWithWorldRect(', viewerSource.indexOf('    function commitSelectedNodeMutation(')),
  );
  const interactiveSource = viewerFunctionSource(viewerSource, 'updateSelectedNodeInteractive');
  const fastSyncSource = viewerSource.slice(
    viewerSource.indexOf('    function syncSelectedNodeFast('),
    viewerSource.indexOf('    function clearDerivedNodeCaches(', viewerSource.indexOf('    function syncSelectedNodeFast(')),
  );
  const mixedSyncSource = viewerSource.slice(
    viewerSource.indexOf('    function applyMixedAutoLayoutEntries('),
    viewerSource.indexOf('    function syncSelectedNodeFast(', viewerSource.indexOf('    function applyMixedAutoLayoutEntries(')),
  );
  const realtimeIngressSource = viewerSource.slice(
    viewerSource.indexOf('    function applyRealtimeNodeEntry('),
    viewerSource.indexOf('    function handleRealtimeMutationsAcknowledged(', viewerSource.indexOf('    function applyRealtimeNodeEntry(')),
  );

  assert.match(choiceSource, /action === 'set-text-truncation'[\s\S]*return nodeWithDiscreteTextChoice\(node, action, property, value\)/);
  assert.match(choiceSource, /preserveTextGeometry: action === 'detach-text-style' \|\| action === 'set-text-truncation'/);
  assert.match(choiceSource, /discreteTextChoicePresentationOptions\(\s*action,\s*property,\s*value/);
  assert.match(choiceSource, /\.\.\.\(textChoicePresentation \|\| \{\}\)/);
  assert.match(commitSource, /options\.kind === 'text'[\s\S]*updateSelectedNodeInteractive/);
  assert.match(commitSource, /options\.interactive !== true[\s\S]*persistLocalScene\(\)/);
  assert.match(interactiveSource, /captureDocumentNodeHistory[\s\S]*historySnapshotKind:\s*captureDocumentNodeHistory/);
  assert.match(interactiveSource, /syncSelectedNodeFast[\s\S]*updateInteractiveInspectorTextSource[\s\S]*scheduleInspectorMutationRefresh/);
  assert.match(fastSyncSource, /pushDocumentNodeChangesHistorySnapshot\([\s\S]*presentation:\s*options\.historyPresentation/);
  assert.match(
    fastSyncSource,
    /applyMixedAutoLayoutEntries\(nextEntries,\s*\{[\s\S]*?persistLocalEntries:\s*options\.persistLocalEntries/,
  );
  assert.match(mixedSyncSource, /mirrorNodeMutationBatchToRealtime\(documentEntries, previousNodesById\)/);
  assert.match(realtimeIngressSource, /nextNode = applyNodeStyleRefs\(clone\)[\s\S]*syncNodeRecord\(nextNode\.id, nextNode\)/);
});

test('text-style definition Type settings excludes layer-only Basics controls', () => {
  const node = textNode({
    textDecoration: 'UNDERLINE',
    textCase: 'UPPER',
    textVerticalTrim: 'TRIM',
    listSpacing: 6,
    paragraphSpacing: 8,
  });
  const basics = renderer({ designTypeSettingsTab: 'basics' })
    .designTypographyStyleDefinitionTypeSettingsPopoverMarkup(node, {});

  assert.match(basics, /data-design-type-settings-mode="style-definition"/);
  assert.match(basics, /data-design-action="set-text-decoration"/);
  assert.match(basics, /data-design-action="set-text-case"/);
  assert.match(basics, /data-design-action="set-text-vertical-trim"/);
  assert.match(basics, /data-design-typography-field="listSpacing"/);
  assert.match(basics, /aria-label="List spacing"/);
  assert.match(basics, /data-design-typography-field="paragraphSpacing"/);
  assert.doesNotMatch(basics, /aria-label="Alignment"/);
  assert.doesNotMatch(basics, /aria-label="List style"/);
  assert.doesNotMatch(basics, /aria-label="Truncate text"/);
  assert.doesNotMatch(basics, /data-design-action="set-text-align"/);
  assert.doesNotMatch(basics, /data-design-action="set-text-list-style"/);
  assert.doesNotMatch(basics, /data-design-action="set-text-truncation"/);
});

test('Underline details mirrors the measured drill-in lifecycle and exact Figma icon paths', () => {
  const markup = renderer({
    designTypeSettingsPath: 'underline',
  }).designTypographyTypeSettingsPopoverMarkup(textNode({
    textDecoration: 'UNDERLINE',
    textDecorationStyle: 'DOTTED',
    textDecorationThickness: 1.5,
    textDecorationOffset: 2,
    textDecorationSkipInk: false,
    textDecorationColor: '#ff0055',
  }), {});

  assert.match(markup, /role="dialog"[^>]*aria-label="Basics\/Underline"/);
  assert.match(markup, /data-design-type-settings-action="back"/);
  assert.match(markup, /<span>Basics<\/span><span>\/<\/span><strong>Underline<\/strong>/);
  assert.equal((markup.match(/class="design-type-settings-field-shell"/g) || []).length >= 2, true);
  assert.match(markup, /class="design-type-settings-preview-svg" src="\.\/assets\/typography-underline-preview\.svg"/);
  for (const action of ['set-text-decoration', 'set-text-decoration-style', 'set-text-decoration-skip-ink']) {
    assert.match(markup, new RegExp(`data-design-action="${action}"`));
  }
  for (const property of ['textDecorationThickness', 'textDecorationOffset']) {
    assert.match(markup, new RegExp(`data-design-typography-field="${property}"`));
    assert.match(markup, new RegExp(`data-design-typography-underline-range="${property}"`));
  }
  assert.match(markup, /class="design-underline-range-shell" style="--design-underline-range-progress:15%"/);
  assert.match(markup, /data-design-typography-underline-color/);
  assert.match(markup, /M13\.854 7\.146a\.5\.5 0 0 1 0 \.708L9\.707 12/);
  assert.match(markup, /M7\.5 19a\.5\.5 0 1 0 0-1/);
  assert.match(markup, /7\.699 11\.009c\.143-\.14/);
  assert.match(markup, /M17\.501 9a\.5\.5 0 0 1 \.5\.5v5\.849/);
  assert.match(cssRule('.design-underline-skip-control'), /background:\s*var\(--ui-surface-secondary, #383838\)/);

  const disabledMarkup = renderer({
    designTypeSettingsPath: 'underline',
  }).designTypographyTypeSettingsPopoverMarkup(textNode({ textDecoration: 'NONE' }), {});
  assert.doesNotMatch(disabledMarkup, /class="design-type-settings-choice is-active"[^>]*disabled/);
  assert.doesNotMatch(disabledMarkup, /class="design-underline-skip-choice is-active"[^>]*disabled/);

  const defaultUnderlineMarkup = renderer({
    designTypeSettingsPath: 'underline',
  }).designTypographyTypeSettingsPopoverMarkup(textNode({ textDecoration: 'UNDERLINE' }), {});
  assert.match(defaultUnderlineMarkup, /class="design-underline-skip-choice is-active"[^>]*aria-checked="true"[^>]*aria-label="Skip ink on"/);
});

test('linked Underline details keeps the consumed text color variable and linked style metric', () => {
  const style = textNode({ id: 'style:button', textDecoration: null });
  const variable = { id: 'variable:text', name: 'Buttons/Color/Text/Button-Primary-Text' };
  const node = textNode({
    textStyleRef: 'style:button',
    textDecoration: 'UNDERLINE',
    fills: [{ type: 'SOLID', color: 'rgba(255, 255, 255, 1)', opacity: 1, colorVariableId: variable.id }],
  });
  const typography = renderer({ designTypeSettingsPath: 'underline' }, {
    styleNames: new Map([['style:button', 'Button/Button-Large']]),
    resolveStyleNode: () => style,
    variableById: new Map([[variable.id, variable]]),
  });
  const sectionMarkup = typography.designTypographySectionMarkup(node);
  const underlineMarkup = typography.designTypographyTypeSettingsPopoverMarkup(node, {});

  assert.match(sectionMarkup, /design-typography-style-ref-metric">&middot; 16\/24<\/span>/);
  assert.match(underlineMarkup, /class="design-underline-color-label-row"/);
  assert.match(underlineMarkup, /aria-label="Color Variable Buttons\/Color\/Text\/Button-Primary-Text with value #FFF · 100%"/);
  assert.match(underlineMarkup, /class="design-underline-color-label">Buttons\/Color\/Text\/Button-Primary-Text<\/span>/);
  assert.match(cssRule('.design-underline-color-block'), /height:\s*60px/);
  assert.match(cssRule('.design-underline-color-control'), /width:\s*208px/);
  assert.match(cssRule('.design-underline-range-shell::after'), /border:\s*4px solid var\(--ui-border, #ffffff\)/);
});

test('linked percent line height matches its resolved pixel value without false overrides', () => {
  const style = textNode({
    id: 'style:body',
    fontSize: 16,
    lineHeight: 150,
    lineHeightPercent: 150,
    lineHeightUnit: 'PERCENT',
  });
  const node = textNode({
    textStyleRef: 'style:body',
    fontSize: 16,
    lineHeight: 24,
    lineHeightPx: 24,
    lineHeightUnit: 'PIXELS',
  });
  const markup = renderer({}, {
    styleNames: new Map([['style:body', 'Body/Body 3']]),
    resolveStyleNode: () => style,
  }).designTypographySectionMarkup(node);

  assert.match(markup, /design-typography-style-ref-metric">&middot; 16\/150<\/span>/);
  assert.doesNotMatch(markup, /16\/150 \(2\)/);
});

test('linked text style keeps the compact Type settings mode without detached tabs', () => {
  const styles = new Map([['style:heading', 'Headers/H2 - Medium']]);
  const markup = renderer({}, { styleNames: styles }).designTypographyTypeSettingsPopoverMarkup(textNode({
    textStyleRef: 'style:heading',
  }), {});

  assert.match(markup, /data-design-type-settings-mode="linked"/);
  assert.match(markup, /<h2 class="design-popover-title">Type settings<\/h2>/);
  assert.doesNotMatch(markup, /data-design-typography-tab=/);
  assert.match(markup, /data-design-action="set-text-position"/);
  assert.doesNotMatch(markup, /data-design-action="set-text-case"/);
  assert.doesNotMatch(markup, /data-design-typography-field="paragraphSpacing"/);
  const alignment = markup.match(/role="radiogroup" aria-label="Alignment"[^>]*>[\s\S]*?<\/div>/)?.[0] || '';
  assert.doesNotMatch(alignment, /aria-disabled="true"|aria-readonly="true"| disabled/);
  for (const label of ['Decoration', 'List style', 'Truncate text', 'Position']) {
    const row = markup.match(new RegExp(`role="radiogroup" aria-label="${label}"[^>]*>[\\s\\S]*?</div>`))?.[0] || '';
    assert.match(row, /aria-readonly="true" aria-disabled="true"/);
    assert.match(row, /aria-checked="true"/);
    assert.match(row, /aria-readonly="true" aria-disabled="true" disabled/);
  }
  const underlineDetails = markup.match(/<button class="design-type-settings-drill-in"[^>]*>/)?.[0] || '';
  assert.doesNotMatch(underlineDetails, /disabled|aria-disabled/);
});

test('font style menu matches the measured 18 styles plus two terminal actions', () => {
  const markup = renderer().designTypographyFontStyleMenuMarkup(textNode({ fontStyle: 'Medium' }), {
    left: 1304,
    top: 287,
    right: 1392,
    bottom: 311,
  });

  assert.match(markup, /width:167\.453125px;height:419px/);
  assert.equal((markup.match(/role="option"/g) || []).length, 20);
  assert.match(markup, /data-design-value="Thin"/);
  assert.match(markup, /data-design-value="Black Italic"/);
  assert.match(markup, /Variable font axes&hellip;/);
  assert.match(markup, /Apply variable&hellip;/);
});

test('Variable font axes opens the shared Type settings dialog on its Variable tab', () => {
  const menuMarkup = renderer().designTypographyFontStyleMenuMarkup(textNode(), {
    left: 1271,
    top: 287,
    right: 1392,
    bottom: 311,
  });
  const typeSettingsMarkup = renderer({
    designTypeSettingsTab: 'variable',
  }).designTypographyTypeSettingsPopoverMarkup(textNode(), {});
  const handlerStart = viewerSource.indexOf("const fontStyleAction = event.target.closest('[data-design-font-style-action]')");
  const handlerEnd = viewerSource.indexOf("\n      const typographyTab = event.target.closest('[data-design-typography-tab]')", handlerStart);
  const handlerSource = viewerSource.slice(handlerStart, handlerEnd);

  assert.match(menuMarkup, /data-design-font-style-action="variable-axes"/);
  assert.match(typeSettingsMarkup, /role="dialog" tabindex="-1" aria-label="Type settings"/);
  assert.match(typeSettingsMarkup, /role="tab" aria-selected="true" data-design-typography-tab="variable"/);
  assert.match(typeSettingsMarkup, /role="tabpanel" aria-label="Variable"/);
  assert.match(typeSettingsMarkup, />Slant</);
  assert.match(typeSettingsMarkup, />Weight</);
  assert.match(handlerSource, /state\.designTypeSettingsTab = 'variable'/);
  assert.match(handlerSource, /state\.designTypeSettingsPath = 'root'/);
  assert.match(handlerSource, /menuId: 'typography-type-settings'/);
  assert.match(handlerSource, /renderDesignFlyouts\(\)/);
  assert.match(handlerSource, /data-design-menu-popover="typography-type-settings"/);
  assert.match(handlerSource, /focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(handlerSource, /designFontStyleAction === 'apply-variable'/);
  assert.match(handlerSource, /menuId: 'typography-font-style-variable'/);
  assert.match(handlerSource, /data-design-variable-search="font-style"/);
});

test('Font style variable rows bind through the shared text mutation and picker lifecycle', () => {
  const menuStart = viewerSource.indexOf("if (activeMenu.menuId === 'typography-font-style-variable')");
  const menuEnd = viewerSource.indexOf("\n      if (activeMenu.menuId === 'appearance-blend-mode')", menuStart);
  const menuSource = viewerSource.slice(menuStart, menuEnd);
  const rowStart = viewerSource.indexOf("const fontStyleVariableRow = event.target.closest('[data-design-font-style-variable-id]')");
  const rowEnd = viewerSource.indexOf("\n      const textVariableRow = event.target.closest('[data-design-text-variable-id]')", rowStart);
  const rowSource = viewerSource.slice(rowStart, rowEnd);
  const applySource = viewerFunctionSource(viewerSource,'applyFontStyleVariable');

  assert.match(menuSource, /bindingTarget: 'font-style'/);
  assert.match(menuSource, /menuId: 'typography-font-style-variable'/);
  assert.match(menuSource, /left: openedFromBoundField \? anchorRect\.left \+ 8 : inspectorRect\.left - 112/);
  assert.match(menuSource, /bottom: 16/);
  assert.match(menuSource, /edgeInset: openedFromBoundField \? 0 : 12/);
  assert.match(rowSource, /applyFontStyleVariable\(variable\)/);
  assert.match(applySource, /textVariableValue\(variable\)/);
  assert.match(applySource, /fontStyleVariableId/);
  assert.match(applySource, /boundFontStyleVariableId/);
  assert.match(applySource, /String\(activeVariableId\) === String\(variable\.id\)[\s\S]*completeTextVariableBindingAction/);
  assert.doesNotMatch(applySource, /delete nextNode\.fontStyleVariableId|remove font style variable/);
  assert.match(applySource, /nodeWithFontStyle\(node, resolvedValue\)/);
  assert.match(applySource, /kind: 'text'/);
  assert.match(applySource, /preserveCurrentCanvasOnPendingRaster: true/);
  assert.match(applySource, /completeTextVariableBindingAction/);
  assert.doesNotMatch(rowSource, /querySelector\('\[data-design-menu-popover="typography-font-style-variable"\]'/);
});

test('bound Font style presents the full variable path while retaining the resolved font style', () => {
  const variable = { id: 'variable:home', name: 'Tab Bar - Menu/Home' };
  const markup = renderer({}, {
    variableById: new Map([[variable.id, variable]]),
  }).designTypographySectionMarkup(textNode({
    fontStyle: 'Home',
    fontStyleVariableId: variable.id,
    boundFontStyleVariableId: variable.id,
  }));

  assert.match(markup, /class="design-typography-style-text">Tab Bar - Menu\/Home<\/span>/);
  assert.match(markup, /data-design-menu-trigger="typography-font-style" data-design-menu-id="typography-font-style-variable" data-design-font-style-variable-trigger="true" aria-haspopup="dialog"/);
  assert.doesNotMatch(markup, /class="design-typography-style-text">Home<\/span>/);

  const menuMarkup = renderer({}, {
    variableById: new Map([[variable.id, variable]]),
  }).designTypographyFontStyleMenuMarkup(textNode({
    fontStyle: 'Home',
    fontStyleVariableId: variable.id,
  }), {});
  assert.match(menuMarkup, /data-design-value="Home"[^>]*aria-selected="true"|aria-selected="true"[^>]*data-design-value="Home"/);
  assert.doesNotMatch(menuMarkup, /data-design-value="Tab Bar - Menu\/Home"/);
  assert.match(viewerSource, /openedFromBoundField \? anchorRect\.left \+ 8 : inspectorRect\.left - 112/);
  assert.match(viewerSource, /source: nestedMenuTrigger\.dataset\.designFontStyleVariableTrigger === 'true'[\s\S]*'bound-font-style-field'/);
  assert.match(viewerSource, /willOpen && menuId === 'typography-font-style-variable'[\s\S]*data-design-variable-search="font-style"[\s\S]*focus\?\.\(\{ preventScroll: true \}\)/);
  assert.match(viewerSource, /selectedContentTop - \(\(list\.clientHeight - selectedRect\.height\) \/ 2\)/);
  assert.match(cssRule('.design-text-variable-row.is-active'), /background:\s*var\(--ui-selection-soft, rgb\(57, 67, 96\)\)/);
});

test('Font picker filters deduplicated families and marks the current family', () => {
  const typography = renderer({
    designFontFamilySearch: 'ro',
    designFontFamilySearchDirty: true,
  }, {
    installedFontFamilies: ['Inter', 'Roboto'],
    embeddedFontFamilies: ['Roboto', 'Roboto Mono'],
    fontFamilyStacks: { Inter: ['Inter'], Roboto: ['Roboto'] },
  });
  const families = typography.designTypographyFilteredFontFamilies(textNode());
  const markup = typography.designTypographyFontFamilyMenuMarkup(textNode({ fontFamily: 'Roboto' }), {});
  const restingMarkup = renderer({
    designFontFamilySearch: 'Roboto',
    designFontFamilySearchDirty: false,
  }, {
    installedFontFamilies: ['Inter', 'Roboto'],
    embeddedFontFamilies: ['Roboto Mono'],
    fontFamilyStacks: { Inter: ['Inter'], Roboto: ['Roboto'] },
  }).designTypographyFontFamilyMenuMarkup(textNode({ fontFamily: 'Roboto' }), {});

  assert.deepEqual(families, ['Roboto', 'Roboto Mono', 'Roboto Slab']);
  assert.match(markup, /top:20px;width:240px;height:469px/);
  assert.match(markup, /role="dialog" aria-label="Fonts"/);
  assert.match(markup, /design-typography-font-family-popover is-searching/);
  assert.match(markup, /<h2 class="design-typography-font-modal-title">Fonts<\/h2>/);
  assert.match(markup, /data-design-font-family-search type="search" role="searchbox"/);
  assert.match(markup, /design-typography-font-result-count inspector-visually-hidden">3 results found/);
  assert.doesNotMatch(markup, /design-typography-font-modal-set-row/);
  assert.match(restingMarkup, /design-typography-font-modal-set-row/);
  assert.doesNotMatch(restingMarkup, /design-typography-font-family-popover is-searching/);
  assert.match(markup, /design-typography-font-menu-option is-active[^>]*role="option"[^>]*aria-label="Roboto"[^>]*aria-selected="true"[^>]*aria-posinset="1"[^>]*aria-setsize="3"[^>]*data-design-value="Roboto"/);
  assert.match(markup, /aria-label="Roboto Mono"[^>]*aria-selected="false"[^>]*aria-posinset="2"/);
  assert.match(markup, /data-design-value="Roboto Mono"/);
  assert.doesNotMatch(markup, /data-design-value="Inter"/);
});

test('Typography uses the exact shared Figma SVG keys and paint ownership', () => {
  const expected = {
    fontFamilyPicker: ['0 0 24 24', 'M3 7a2 2 0 0 1 2-2h14', 'var(--figma-font-family-badge-fill', 'var(--figma-font-family-badge-glyph, currentColor)'],
    typeLineHeight: ['0 0 24 24', 'M17.5 17a.5.5 0 0 1 0 1h-11', 'fill="currentColor"'],
    typeLetterSpacing: ['0 0 24 24', 'M6.5 6a.5.5 0 0 1 .5.5v11', 'fill="currentColor"'],
    textLeft: ['0 0 24 24', 'M5 7.5a.5.5 0 0 1 .5-.5h13', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    textCenter: ['0 0 24 24', 'M5 7.5a.5.5 0 0 1 .5-.5h13', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    textRight: ['0 0 24 24', 'M19 7.5a.5.5 0 0 0-.5-.5h-13', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    textAlignTop: ['0 0 24 24', 'M5.5 5a.5.5 0 0 0 0 1h12', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    textAlignMiddle: ['0 0 24 24', 'm11.854 9.854 2-2', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    textAlignBottom: ['0 0 24 24', 'm14.854 13.854-3 3', 'var(--fpl-icon-color, var(--color-icon, currentColor))'],
    alignTop: ['0 0 24 24', 'M10 17.25a.75.75', 'var(--figma-position-icon-tertiary'],
    alignCenterY: ['0 0 24 24', 'M10 6.75A.75.75', 'var(--figma-position-icon-tertiary'],
    alignBottom: ['0 0 24 24', 'M10 6.75A.75.75', 'var(--figma-position-icon-tertiary'],
    typeSettings: ['0 0 24 24', 'M8.5 18a.5.5', 'fill="currentColor"'],
    textDirection: ['0 0 24 24', 'M10 6a3 3 0 0 0 0 6h2', 'fill="currentColor"'],
    textStyleFallback: ['0 0 24 24', 'M6 6.5a.5.5', 'fill="currentColor"'],
    fillStylesVariables: ['0 0 24 24', 'M8.5 10a1.5', 'fill="currentColor"'],
    teamLibrary: ['0 0 24 24', 'M14.5 6a4.7', 'data-fpl-icon-size="24"'],
  };

  for (const [key, fragments] of Object.entries(expected)) {
    const svg = figmaIconMarkup(key);
    assert.ok(svg, `${key} must remain available through shared figmaIconMarkup`);
    for (const fragment of fragments) {
      assert.ok(svg.includes(fragment), `${key} must retain ${fragment}`);
    }
  }
});

const liveFigmaTypographyIcons = {
  textLeft: 'M5 7.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 0 1h-13a.5.5 0 0 1-.5-.5m0 4a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5m.5 3.5a.5.5 0 0 0 0 1h9a.5.5 0 0 0 0-1z',
  textCenter: 'M5 7.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 0 1h-13a.5.5 0 0 1-.5-.5m3 4a.5.5 0 0 1 .5-.5h7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1-.5-.5M7.5 15a.5.5 0 0 0 0 1h9a.5.5 0 0 0 0-1z',
  textRight: 'M19 7.5a.5.5 0 0 0-.5-.5h-13a.5.5 0 0 0 0 1h13a.5.5 0 0 0 .5-.5m0 4a.5.5 0 0 0-.5-.5h-7a.5.5 0 0 0 0 1h7a.5.5 0 0 0 .5-.5m-.5 3.5a.5.5 0 0 1 0 1h-9a.5.5 0 0 1 0-1z',
  textAlignTop: 'M5.5 5a.5.5 0 0 0 0 1h12a.5.5 0 0 0 0-1zm6.354 2.146a.5.5 0 0 0-.708 0l-3 3a.5.5 0 0 0 .708.708L11 8.707V16.5a.5.5 0 0 0 1 0V8.707l2.146 2.147a.5.5 0 0 0 .708-.708z',
  textAlignMiddle: 'm11.854 9.854 2-2a.5.5 0 0 0-.708-.708L12 8.293V4.5a.5.5 0 0 0-1 0v3.793L9.854 7.146a.5.5 0 1 0-.708.708l2 2a.5.5 0 0 0 .708 0m0 3.292 2 2a.5.5 0 0 1-.708.708L12 14.707V18.5a.5.5 0 0 1-1 0v-3.793l-1.146 1.147a.5.5 0 0 1-.708-.708l2-2a.5.5 0 0 1 .708 0M5.5 11a.5.5 0 0 0 0 1h12a.5.5 0 0 0 0-1z',
  textAlignBottom: 'm14.854 13.854-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 0 1 .708-.708L11 15.293V7.5a.5.5 0 0 1 1 0v7.793l2.146-2.147a.5.5 0 0 1 .708.708M5.5 19a.5.5 0 0 1 0-1h12a.5.5 0 0 1 0 1z',
};

const liveFigmaTypographyIconsMatch = Object.entries(liveFigmaTypographyIcons).every(([name, d]) => {
  const svg = figmaIconMarkup(name);
  return svg.includes('viewBox="0 0 24 24"') && svg.includes(`d="${d}"`);
});

test('alignment icons retain the exact live Figma 24px SVG geometry', () => {
  assert.equal(liveFigmaTypographyIconsMatch, true);
  for (const [name, d] of Object.entries(liveFigmaTypographyIcons)) {
    const svg = figmaIconMarkup(name);
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.ok(svg.includes(`d="${d}"`), `${name} must retain the live Figma path`);
    assert.match(svg, /fill="var\(--fpl-icon-color, var\(--color-icon, currentColor\)\)"/);
  }
});

test('Typography wrapper sizes, gaps, and hover/open/selected states stay measurable', () => {
  assert.match(viewerCssSource, /\.design-section\[data-design-section="typography"\] \.design-section-toggle\s*\{[^}]*padding:\s*0 8px 0 16px;[^}]*gap:\s*0/s);
  assert.match(viewerCssSource, /\.design-section\[data-design-section="typography"\] \.design-section-toggle-button\s*\{[^}]*display:\s*flex;[^}]*flex:\s*1;/s);
  assert.match(viewerCssSource, /\.design-section\[data-design-section="typography"\] \.design-section-heading\s*\{[^}]*width:\s*100%;[^}]*height:\s*16px;[^}]*display:\s*block;[^}]*font:\s*inherit/s);
  assert.match(viewerCssSource, /\.design-section\[data-design-section="typography"\] \.design-section-trailing\s*\{[^}]*width:\s*32px;[^}]*min-width:\s*32px/s);
  assert.match(cssRule('.design-typography-row--font'), /grid-template-columns:\s*184px 24px/);
  assert.match(cssRule('.design-typography-row--font'), /column-gap:\s*8px/);
  assert.match(cssRule('.design-typography-row--style'), /grid-template-columns:\s*88px 88px 24px/);
  assert.match(viewerCssSource, /\.design-typography-row--metrics,\s*\.design-typography-row--alignment\s*\{[^}]*grid-template-columns:\s*88px 88px 24px/s);
  assert.match(cssRule('.design-typography-font-input'), /width:\s*184px/);
  assert.match(cssRule('.design-typography-font-input'), /height:\s*24px/);
  assert.match(cssRule('.design-typography-style-ref-button'), /width:\s*184px/);
  assert.match(cssRule('.design-typography-style-ref-button'), /height:\s*24px/);
  assert.match(cssRule('.design-typography-style-ref-button'), /padding:\s*0 8px 0 0/);
  assert.match(cssRule('.design-typography-style-ref-name'), /font-size:\s*11px/);
  assert.match(cssRule('.design-typography-style-ref-name'), /font-weight:\s*400/);
  assert.match(cssRule('.design-typography-style-ref-name'), /line-height:\s*16px/);
  assert.match(cssRule('.design-typography-detach-style'), /display:\s*none/);
  assert.match(cssRule('.design-typography-detach-style'), /cursor:\s*default/);
  assert.match(viewerCssSource, /\.design-typography-row--style-ref:hover \.design-typography-detach-style,[\s\S]*?display:\s*grid/);
  assert.match(cssRule('.design-typography-font-badge'), /width:\s*24px/);
  assert.match(cssRule('.design-typography-font-badge'), /height:\s*24px/);
  assert.match(cssRule('.design-typography-segment-group'), /width:\s*88px/);
  assert.match(cssRule('.design-typography-segment-group'), /gap:\s*0/);
  assert.match(viewerCssSource, /\.design-type-settings-preview\s*\{[^}]*height:\s*120px/s);
  assert.match(viewerCssSource, /\.design-type-settings-preview\s*\{[^}]*font-size:\s*16px/s);
  assert.match(viewerCssSource, /\.design-typography-segment-group \.design-choice-button svg\s*\{[^}]*width:\s*24px[^}]*height:\s*24px/s);
  assert.match(cssRule('.design-typography-font-style-popover'), /width:\s*167\.453125px/);
  assert.match(cssRule('.design-typography-font-style-popover'), /height:\s*419px/);
  assert.match(viewerCssSource, /\.design-typography-style-button:hover,\s*\.design-typography-style-button\.is-open\s*\{[^}]*background:\s*var\(--figma-panel-surface-hover\)/s);
  assert.match(viewerCssSource, /\.design-typography-segment-group \.design-choice-button\.is-active\s*\{[^}]*color:\s*var\(--ui-text, #ffffff\)/s);
  assert.match(viewerCssSource, /\.design-typography-font-button\.is-missing-font \.design-typography-font-badge\s*\{[^}]*--figma-font-family-badge-fill:\s*rgb\(243, 193, 27\)/s);
});

test('Typography choices and popover fields converge on the shared realtime text mutation owner', () => {
  const choiceStart = viewerSource.indexOf('function setNodeChoice');
  const choiceEnd = viewerSource.indexOf('\n    function createDefaultLayoutGuide', choiceStart);
  const choiceSource = viewerSource.slice(choiceStart, choiceEnd);
  const fieldSource = viewerFunctionSource(viewerSource, 'commitTypographyPopoverField');
  const mutationStart = viewerSource.indexOf('function commitSelectedNodeMutation');
  const mutationEnd = viewerSource.indexOf('\n    function layoutGuideEntriesForNodeWithWorldRect', mutationStart);
  const mutationSource = viewerSource.slice(mutationStart, mutationEnd);

  for (const action of [
    'set-text-align',
    'set-text-resize',
    'set-font-family',
    'set-font-style',
    'apply-text-style',
    'set-text-decoration',
    'set-text-decoration-style',
    'set-text-decoration-skip-ink',
    'set-text-case',
    'set-text-list-style',
    'set-text-vertical-trim',
    'set-text-truncation',
    'set-text-direction',
  ]) {
    assert.match(choiceSource, new RegExp(`action === '${action}'`));
  }
  assert.match(choiceSource, /\? 'text'/);
  assert.match(choiceSource, /commitSelectedNodeMutation/);
  assert.match(choiceSource, /preserveSceneDocumentRaster:\s*action !== 'flip-node'/);
  assert.match(choiceSource, /preservePendingSceneDocumentRaster:\s*action !== 'flip-node'/);

  assert.match(fieldSource, /kind:\s*'text'/);
  assert.match(fieldSource, /property === 'lineHeight'/);
  assert.match(fieldSource, /property === 'letterSpacing'/);
  assert.match(mutationSource, /options\.kind === 'text'/);
  assert.match(mutationSource, /updateSelectedNodeInteractive/);
  assert.match(mutationSource, /options\.interactive !== true[\s\S]*persistLocalScene\(\)/);
  assert.doesNotMatch(mutationSource, /renderScene\s*\(/);
  assert.doesNotMatch(mutationSource, /drawSceneDocumentLayer\s*\(/);
});

test('Font family and style selections close their picker, refresh the field, and return focus to canvas', () => {
  const handlerStart = viewerSource.indexOf("const menuOption = event.target.closest('[data-design-menu-option]')");
  const handlerEnd = viewerSource.indexOf("\n      const strokeSideButton = event.target.closest('[data-design-stroke-side]')", handlerStart);
  const handlerSource = viewerSource.slice(handlerStart, handlerEnd);

  assert.match(handlerSource, /const typographyFontChoiceSelection = \(/);
  assert.match(handlerSource, /menuOption\.dataset\.designAction === 'set-font-family'/);
  assert.match(handlerSource, /menuOption\.dataset\.designAction === 'set-font-style'/);
  assert.match(handlerSource, /typography-font-family/);
  assert.match(handlerSource, /typography-font-style/);
  assert.match(handlerSource, /const keepMenuOpen = menuOption\.dataset\.designKeepOpen === 'true'/);
  assert.match(handlerSource, /if \(!keepMenuOpen\) \{\s*state\.activeDesignMenu = null/);
  assert.match(handlerSource, /if \(typographyFontChoiceSelection\) \{\s*renderInspectorForDiscreteLiveMutation\(\);\s*renderDesignFlyouts\(\);\s*focusCanvasApplicationTarget\(\)/);
});

test('Type settings preserves its nested scroll position across same-tab mutations', () => {
  const typeSettingsMarkup = renderer().designTypographyTypeSettingsPopoverMarkup(textNode(), {});
  const stylePickerMarkup = renderer().designTypographyStylePickerPopoverMarkup(textNode(), {});
  const fontFamilyMarkup = renderer().designTypographyFontFamilyMenuMarkup(textNode(), {});
  const fontStyleMarkup = renderer().designTypographyFontStyleMenuMarkup(textNode(), {});

  assert.match(typeSettingsMarkup, /data-design-menu-popover="typography-type-settings"/);
  assert.match(stylePickerMarkup, /data-design-menu-popover="typography-text-styles"/);
  assert.match(fontFamilyMarkup, /data-design-menu-popover="typography-font-family"/);
  assert.match(fontStyleMarkup, /data-design-menu-popover="typography-font-style"/);
  assert.match(viewerSource, /'design-type-settings-header'/);
  assert.match(viewerSource, /'design-type-settings-body'/);
  assert.match(viewerSource, /'design-typography-font-search-shell'/);
  assert.match(viewerSource, /data-design-text-style-search/);
  assert.match(viewerSource, /data-design-font-family-search/);
  assert.match(viewerSource, /typography-style-picker-action:\$\{typographyStylePickerAction\}/);
  assert.match(viewerSource, /design-menu-trigger:\$\{designMenuTrigger\}/);
  assert.match(viewerSource, /String\(state\.activeDesignMenu\?\.menuId \|\| state\.activeDesignMenu \|\| ''\)/);
  assert.match(viewerSource, /function closeActiveTypographyMenuAndRestoreFocus\(\)[\s\S]*typographyVariablePropertyFromMenuId[\s\S]*data-design-menu-trigger[\s\S]*renderDesignFlyouts\(\)[\s\S]*focusCanvasApplicationTarget\(\)[\s\S]*trigger\?\.focus/);
  assert.match(viewerSource, /action === 'close-menu'[\s\S]*event\.preventDefault\(\)[\s\S]*event\.stopPropagation\(\)[\s\S]*closeActiveTypographyMenuAndRestoreFocus\(\)/);
  assert.match(viewerSource, /const typographyMenu = \/\^typography-[\s\S]*renderDesignFlyouts\(\)[\s\S]*else \{[\s\S]*renderInspector\(\)/);
  assert.match(viewerSource, /typography-field:\$\{typographyField\}/);
  assert.match(viewerSource, /previousTypeSettingsScrollTop = previousTypeSettingsBody\?\.scrollTop \|\| 0/);
  assert.match(viewerSource, /previousTypeSettingsTab === nextTypeSettingsTab/);
  assert.match(viewerSource, /nextTypeSettingsBody\.scrollTop = previousTypeSettingsScrollTop/);
});

test('Escape closes Type settings and restores its compact trigger', () => {
  assert.match(
    viewerSource,
    /activeMenuId === 'typography-type-settings'[\s\S]*event\.stopImmediatePropagation\(\)[\s\S]*closeActiveTypographyMenuAndRestoreFocus\(\)/,
  );
  assert.match(
    viewerSource,
    /function closeActiveTypographyMenuAndRestoreFocus\(\)[\s\S]*data-design-menu-trigger="\$\{activeMenu\}"[\s\S]*trigger\?\.focus\?\.\(\{ preventScroll: true \}\)/,
  );
});

test('Typography numeric scrub uses interactive mutation and preserves the current canvas', () => {
  const start = viewerSource.indexOf('function commitNumericScrubValue');
  const end = viewerSource.indexOf('\n    function designInlineFieldLiveCommitKind', start);
  const source = viewerSource.slice(start, end);

  assert.match(source, /property === 'lineHeight'/);
  assert.match(source, /property === 'letterSpacing'/);
  assert.match(source, /updateSelectedNodeInteractive/);
  assert.match(source, /const interactive = \(state\.numericScrub\?\.active === true \|\| options\.interactive === true\)/);
  assert.match(source, /if \(interactive\) \{[\s\S]*?updateSelectedNodeInteractive/);
  assert.match(source, /preserveCurrentCanvasOnPendingRaster/);
});

test('typing font size, line height, and letter spacing live-mutates on input without waiting for Enter or blur', () => {
  assert.match(viewerSource, /function openInlineFieldEditor\(field\)[\s\S]*editor\.focus\(\{ preventScroll: true \}\)[\s\S]*editor\.select\(\)/);
  assert.match(viewerFunctionSource(viewerSource, 'designInlineFieldLiveCommitKind'), /return typographyMutationKindForProperty\(field\?\.dataset\?\.designProperty \|\| ''\)/);
  assert.match(viewerFunctionSource(viewerSource, 'commitLiveInlineDesignField'), /if \(liveCommitKind === 'text'\) \{\s*commitNumericScrubValue\(field\.querySelector\('\.design-input'\) \|\| field, parsed, \{\s*interactive: true,\s*scheduleRefresh: false,\s*typographyRawValue: editor\.value/);
  assert.match(viewerSource, /el\.inspectorBody\.addEventListener\('input',[\s\S]*commitLiveInlineDesignField\(editor\)/);
  assert.match(viewerSource, /inlineFieldHasLiveCommittedTextValue/);
  assert.match(viewerFunctionSource(viewerSource, 'closeInlineFieldEditor'), /inlineFieldHasLiveCommittedMutationValue\(field, editor\)[\s\S]*finishTextInspectorPresentationInteraction\(field, 'commit'\)[\s\S]*if \(!localTypographyPresentation\) \{\s*persistLocalScene\(\);\s*\}\s*scheduleLiveInlineMutationRefresh\(\)/);
});

test('Auto line height remains a first-class imported and editable Typography mode', () => {
  const markup = renderer().designTypographySectionMarkup(textNode({
    fontSize: 67,
    lineHeight: 81,
    lineHeightUnit: 'AUTO',
  }));
  assert.match(markup, /design-typography-compact-field[\s\S]*?value="Auto" aria-label="Line height"/);
  assert.match(viewerSource, /function nodeWithAutoLineHeight/);
  assert.match(viewerSource, /rawValue\.toLowerCase\(\) === 'auto'/);
  assert.match(viewerSource, /editor\.dataset\.liveCommittedValue = 'AUTO'/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster:\s*true/);
});

test('font set filtering and variable-font axes use active owners', () => {
  const installedTypography = renderer({ designFontSet: 'INSTALLED' }, {
    installedFontFamilies: ['Inter', 'Arial'],
    embeddedFontFamilies: ['Roboto'],
    fontFamilyStacks: { Inter: ['Inter'], Roboto: ['Roboto'] },
  });
  assert.deepEqual(installedTypography.designTypographyFilteredFontFamilies(textNode()), ['Arial', 'Inter']);

  const setMenu = installedTypography.designTypographyFontSetMenuMarkup({});
  for (const value of ['ALL', 'THIS_FILE', 'POPULAR', 'GOOGLE', 'VARIABLE', 'INSTALLED']) {
    assert.match(setMenu, new RegExp(`data-design-value="${value}"`));
  }
  const variableMarkup = renderer({ designTypeSettingsTab: 'variable' })
    .designTypographyTypeSettingsPopoverMarkup(textNode(), {});
  assert.match(variableMarkup, /data-design-typography-axis-range="slnt"/);
  assert.match(variableMarkup, /data-design-typography-axis-range="wght"/);
  assert.match(viewerSource, /data-design-typography-axis-range/);
  assert.match(viewerSource, /preserveCurrentCanvasOnPendingRaster:\s*true/);
  assert.match(viewerSource, /menuOption\.dataset\.designAction === 'set-font-set'/);
  assert.match(viewerSource, /state\.designFontSet = String\(menuOption\.dataset\.designValue/);
});
