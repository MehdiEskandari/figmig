import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createAppearanceTestPresentation, createAppearanceTestHarness, renderAppearanceSnapshot, renderAppearanceMenuSnapshot, appearanceReactApi, appearanceTestAnchor } from './inspector-appearance-react-test-support.mjs';
import { buildMixedInspectorSelectionAggregate } from '../viewer-app/mixed-inspector-selection-utils.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const viewerCssSource = fs.readFileSync(path.resolve(dirname, '..', 'viewer.css'), 'utf8');
function renderer(stateOverrides = {}, contextOverrides = {}) {
  const deps = {
    ...contextOverrides,
    nodeById: contextOverrides.nodeById || new Map(),
    variableById: contextOverrides.variableById || new Map((contextOverrides.variables || []).map(value => [value.id, value])),
    variableCollectionById: contextOverrides.variableCollectionById || new Map((contextOverrides.variableCollections || []).map(value => [value.id, value])),
    selectionHasVariantOwner: contextOverrides.designSelectionHasVariantOwner || (() => false),
  };
  const projector = createAppearanceTestPresentation(deps), ui = { individualCornersOpen: !!stateOverrides.appearanceIndividualCornersOpen };
  const input = node => ({ active: true, route: 'node', node, editable: true });
  const snapshot = node => projector.read(input(node), ui);
  const menu = (node, descriptor, anchor = appearanceTestAnchor) => {
    const value = projector.menu(input(node), descriptor);
    if (!value) return '';
    return renderAppearanceMenuSnapshot({ descriptor, snapshot: value, anchor, index: 0 }, { snapshot: snapshot(node) }, {
      width: globalThis.window?.innerWidth || 1536, height: globalThis.window?.innerHeight || 1000, inspectorLeft: (contextOverrides.designInspectorSidePopoverPosition?.().left ?? 1030) + 240,
    });
  };
  return { projector, deps, snapshot,
    renderSection: node => renderAppearanceSnapshot(snapshot(node)),
    renderModeMain: (node, anchor) => menu(node, { kind: 'variable-mode-main' }, anchor),
    renderModeSelect: (node, collectionId, anchor, options = {}) => menu(node, { kind: 'variable-mode', collectionId, source: options.fromMainMenu ? 'main' : 'row' }, anchor),
    renderBlend: (node, anchor) => menu(node, { kind: 'blend', source: 'header' }, anchor),
    renderBlendSelect: (node, anchor) => menu(node, { kind: 'blend', source: 'row' }, anchor),
    renderSmoothing: (node, anchor) => menu(node, { kind: 'smoothing' }, anchor),
  };
}

test('Appearance renders only valid explicit variable modes in Figma dependency order', () => {
  const variableCollections = [
    { id: 'tokens', name: 'Tokens [ Level 3 ]', modes: [{ id: 'light-mode', name: 'Light Mode' }, { id: 'dark-mode', name: 'Dark Mode' }] },
    { id: 'mapped', name: 'Mapped [ Defined Components - Level 4]', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] },
    { id: 'semantic', name: 'Semantic [ Level 2 ]', modes: [{ id: 'semantic-light', name: 'Light' }, { id: 'semantic-dark', name: 'Dark' }] },
    { id: 'primitive', name: 'Primitive [ Level 1 ]', modes: [{ id: 'value', name: 'Value' }] },
  ];
  const markup = renderer({}, { variableCollections }).renderSection({
    id: 'dark-mode-frame',
    opacity: 1,
    cornerRadius: 30,
    variableModeBySet: [
      { setId: 'primitive', modeId: 'missing-mode' },
      { setId: 'tokens', modeId: 'dark-mode' },
      { setId: 'mapped', modeId: 'dark' },
      { setId: 'semantic', modeId: 'semantic-dark' },
    ],
  });

  const mappedIndex = markup.indexOf('Mapped [ Defined Components - Level 4]');
  const semanticIndex = markup.indexOf('Semantic [ Level 2 ]');
  const tokensIndex = markup.indexOf('Tokens [ Level 3 ]');
  assert.ok(mappedIndex >= 0 && semanticIndex > mappedIndex && tokensIndex > semanticIndex);
  assert.doesNotMatch(markup, /Primitive \[ Level 1 \]/);
  assert.equal((markup.match(/class="design-appearance-variable-mode-select"/g) || []).length, 3);
  assert.equal((markup.match(/class="design-appearance-variable-mode-remove"/g) || []).length, 3);
});

test('variable mode select menu mirrors Auto, Mode, and selected options', () => {
  const variableCollections = [{
    id: 'mapped',
    name: 'Mapped [ Defined Components - Level 4]',
    defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
  }];
  const appearance = renderer({}, { variableCollections });
  const node = { variableModeBySet: [{ setId: 'mapped', modeId: 'dark' }] };
  const markup = appearance.renderModeSelect(node, 'mapped', {
    left: 1400,
    right: 1488,
    top: 504,
    bottom: 528,
  });

  assert.match(markup, /role="listbox"/);
  assert.match(markup, />Auto \(Light\)</);
  assert.match(markup, /role="group" aria-label="Mode"/);
  assert.match(markup, />Light<\/span>/);
  assert.match(markup, />Dark<\/span>/);
  assert.match(markup, /aria-selected="true"[^>]*>[\s\S]*>Dark<\/span>/);
});

test('Apply variable mode uses the live 200px main-menu carrier', () => {
  assert.match(viewerCssSource, /\.design-appearance-variable-mode-menu\s*\{[^}]*width:\s*200px;[^}]*transform:\s*none;/s);
});

test('main Apply mode submenu exposes inherited Auto and every eligible collection mode', () => {
  const collection = { id: 'mapped', name: 'Mapped', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] };
  const appearance = renderer({}, { variableCollections: [collection], variables: [{ id: 'bound', collectionId: 'mapped' }] });
  const node = { id: 'frame', fills: [{ colorVariableId: 'bound' }] };
  const markup = appearance.renderModeSelect(node, 'mapped', { left: 1400, right: 1488, top: 504, bottom: 528 }, { fromMainMenu: true });
  assert.match(markup, /design-appearance-variable-mode-main-select-menu/);
  assert.match(markup, /left:1125px;top:558px;width:216px;height:129px/);
  assert.match(markup, /role="menu" aria-label="Mapped"/);
  assert.match(optionTag(markup, 'Auto (Light)'), /aria-checked="true"/);
  assert.match(markup, /role="menuitemcheckbox" aria-disabled="true" aria-checked="false" tabindex="-1">Mode/);
  assert.match(markup, /role="presentation"/);assert.match(markup, />Light<\/span>/);assert.match(markup, />Dark<\/span>/);
  assert.equal(appearance.renderModeSelect({}, 'mapped', appearanceTestAnchor, { fromMainMenu: true }), '', 'Unconsumed collections cannot be opened through an invented main-menu route');
});

test('pointer-opened mode submenus retain the expanded parent launcher', () => {
  const h = createAppearanceTestHarness({ id: 'frame', fills: [{ colorVariableId: 'brand' }] }, { deps: {
    variableById: new Map([['brand', { id: 'brand', collectionId: 'tokens' }]]),
    variableCollectionById: new Map([['tokens', { id: 'tokens', name: 'Tokens', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }]]),
  } });
  try {
    assert.equal(h.get().openMenu({ kind: 'variable-mode-main' }, appearanceTestAnchor, true), true);
    const focus = h.get().focus;assert.equal(h.get().openCollection(0), true);
    assert.equal(h.get().focus, focus);assert.match(h.renderMenu(), /aria-haspopup="menu" aria-expanded="true"/);
    assert.equal(h.get().menuKey('Escape', 0), true);assert.equal(h.get().menus.length, 2);
    assert.equal(h.get().menuKey('ArrowRight', 0), true);assert.equal(h.get().focus, focus);
    assert.equal(h.get().menuKey('ArrowLeft', 1), true);assert.equal(h.get().menus.length, 1);
    assert.equal(h.get().menuKey('ArrowRight', 0), true);assert.match(h.get().focus.key, /^option:1:/);
  } finally { h.dispose(); }
});

test('main mode submenu uses Figma padded rows and separated Mode group', () => {
  assert.match(viewerCssSource, /\.design-appearance-variable-mode-main-select-menu\s*\{[^}]*padding:\s*8px;[^}]*font-weight:\s*400;[^}]*line-height:\s*24px;/s);
  assert.match(viewerCssSource, /\.design-appearance-variable-mode-main-select-menu \.design-appearance-variable-mode-option\s*\{[^}]*display:\s*flex;[^}]*padding:\s*0 4px;[^}]*gap:\s*0;/s);
  assert.match(viewerCssSource, /\.design-appearance-variable-mode-main-select-menu \.design-appearance-variable-mode-option-title\s*\{[^}]*padding:\s*0 8px;[^}]*rgba\(var\(--ui-neutral-channel, 255, 255, 255\), 0\.4\);[^}]*line-height:\s*24px;/s);
});

test('consumed collections render inherited Auto rows and the nearest inherited mode label', () => {
  const variableCollections = [{
    id: 'language',
    name: 'Theme [ Language ]',
    defaultModeId: 'english',
    modes: [{ id: 'english', name: 'English' }, { id: 'portuguese', name: 'Portuguese' }],
  }];
  const variables = [{ id: 'page-header', collectionId: 'language' }];
  const context = {
    variableCollections,
    variables,
    activeVariableModesForNode: () => new Map([['language', 'portuguese']]),
    inheritedVariableModesForNode: () => new Map([['language', 'portuguese']]),
  };
  const appearance = renderer({}, context);
  const node = {
    id: 'header',
    type: 'TEXT',
    opacity: 1,
    cornerRadius: 0,
    variableBindings: [{ field: 'TEXT_DATA', value: { aliasId: 'page-header' } }],
  };
  const markup = appearance.renderSection(node);
  const menu = appearance.renderModeSelect(
    node,
    'language',
    { left: 1400, right: 1488, top: 504, bottom: 528 },
  );

  assert.match(markup, /Theme \[ Language \][\s\S]*Auto \(Portuguese\)/);
  assert.doesNotMatch(markup, /class="design-appearance-variable-mode-remove"[^>]*type="button"|type="button"[^>]*class="design-appearance-variable-mode-remove"/);
  assert.match(menu, />Auto \(Portuguese\)</);
  assert.match(menu, /aria-selected="true"[^>]*>[\s\S]*>Auto \(Portuguese\)<\/span>/);
});

test('default inherited modes stay in Apply variable mode without adding resting rows', () => {
  const variableCollections = [{
    id: 'tokens',
    name: 'Tokens [ Level 3 ]',
    defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light Mode' }, { id: 'dark', name: 'Dark Mode' }],
  }];
  const variables = [{ id: 'surface', collectionId: 'tokens' }];
  const markup = renderer({}, {
    variableCollections,
    variables,
    activeVariableModesForNode: () => new Map([['tokens', 'light']]),
    inheritedVariableModesForNode: () => new Map([['tokens', 'light']]),
  }).renderSection({
    id: 'frame',
    type: 'FRAME',
    opacity: 1,
    cornerRadius: 12,
    fills: [{ type: 'SOLID', colorVariableId: 'surface' }],
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.doesNotMatch(markup, /design-appearance-variable-mode-rows/);
  assert.doesNotMatch(markup, /Auto \(Light Mode\)/);
});

test('soft-deleted collections leave explicit mode rows detachable but disappear from Apply mode', () => {
  const variableCollections = [{
    id: 'retired-theme',
    name: 'Retired theme',
    isSoftDeleted: true,
    defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
  }];
  const variables = [{
    id: 'retired-surface',
    collectionId: 'retired-theme',
    resolvedType: 'COLOR',
    isSoftDeleted: true,
  }];
  const appearance = renderer({}, { variableCollections, variables });
  const node = {
    id: 'linked-frame',
    type: 'FRAME',
    opacity: 1,
    cornerRadius: 0,
    fills: [{ type: 'SOLID', colorVariableId: 'retired-surface' }],
    variableModeBySet: [{ setId: 'retired-theme', modeId: 'dark' }],
  };

  const restingMarkup = appearance.renderSection(node);
  const applyMenuMarkup = appearance.renderModeMain(
    node,
    { right: 1469, bottom: 476 },
  );

  assert.match(restingMarkup, /Retired theme/);
  assert.match(restingMarkup, /class="design-appearance-variable-mode-remove"[^>]*type="button"|type="button"[^>]*class="design-appearance-variable-mode-remove"/);
  assert.doesNotMatch(applyMenuMarkup, /Retired theme/);
  assert.doesNotMatch(applyMenuMarkup, />Retired theme<\/span>/);
});

test('descendant consumption stays in Apply variable mode without adding inherited rows to the parent', () => {
  const variableCollections = [{
    id: 'theme',
    name: 'Theme',
    defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
  }];
  const variables = [{ id: 'brand', collectionId: 'theme' }];
  const child = { id: 'child', fills: [{ type: 'SOLID', colorVariableId: 'brand' }] };
  const markup = renderer({}, {
    variableCollections,
    variables,
    childrenById: new Map([['frame', ['child']]]),
    nodeById: new Map([['child', child]]),
  }).renderSection({
    id: 'frame',
    type: 'FRAME',
    opacity: 1,
    cornerRadius: 0,
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.doesNotMatch(markup, /design-appearance-variable-mode-rows/);
  assert.doesNotMatch(markup, />Theme</);
});

test('instance mode availability follows recursively consumed variables in its component tree', () => {
  const variableCollections = [{
    id: 'tokens',
    name: 'Tokens [ Level 3 ]',
    defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
  }];
  const variables = [{ id: 'icon-color', collectionId: 'tokens' }];
  const componentRoot = { id: 'component-root', type: 'SYMBOL' };
  const nestedInstance = {
    id: 'nested-instance',
    type: 'INSTANCE',
    symbolId: 'icon-root',
  };
  const iconRoot = { id: 'icon-root', type: 'SYMBOL' };
  const boundVector = {
    id: 'bound-vector',
    type: 'VECTOR',
    fills: [{ type: 'SOLID', colorVariableId: 'icon-color' }],
  };
  const appearance = renderer({}, {
    variableCollections,
    variables,
    childrenById: new Map([
      ['component-root', ['nested-instance']],
      ['icon-root', ['bound-vector']],
    ]),
    nodeById: new Map([
      ['component-root', componentRoot],
      ['nested-instance', nestedInstance],
      ['icon-root', iconRoot],
      ['bound-vector', boundVector],
    ]),
  });
  const selectedInstance = {
    id: 'placed-instance',
    type: 'INSTANCE',
    symbolId: 'component-root',
    opacity: 1,
    cornerRadius: 0,
  };
  const markup = appearance.renderSection(selectedInstance);
  const menu = appearance.renderModeMain(
    selectedInstance,
    { left: 1400, right: 1488, top: 504, bottom: 528 },
  );

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.match(menu, /Tokens \[ Level 3 \]/);
});

test('uniform imported corner bindings render the variable owner and an exact detach action', () => {
  const variable = { id: 'radius-large', name: 'Buttons/Corner Radius/Button-Radius-Large' };
  const node = {
    id: 'button',
    type: 'FRAME',
    opacity: 1,
    cornerRadius: 12,
    variableBindings: [
      'TOP_LEFT', 'TOP_RIGHT', 'BOTTOM_RIGHT', 'BOTTOM_LEFT',
    ].map((corner) => ({
      field: `RECTANGLE_${corner}_CORNER_RADIUS`,
      value: { aliasId: variable.id },
    })),
  };
  const markup = renderer({}, { variables: [variable] }).renderSection(node);

  assert.equal(projectedField(node, 'cornerRadius').value, 12);
  assert.match(markup, /design-appearance-field--bound-variable/);
  assert.match(markup, />Button-Radius-Large<\/button>/);
  assert.match(markup, /aria-label="Corner radius: Buttons\/Corner Radius\/Button-Radius-Large"/);
  assert.match(markup, /aria-label="Detach variable"/);
  const h = createAppearanceTestHarness(node, { deps: { variableById: new Map([[variable.id, variable]]) } });
  try { assert.equal(h.get().execute({ kind: 'detach-variable', property: 'cornerRadius' }), true);assert.deepEqual(h.calls.at(-1).slice(0, 2), ['command', { kind: 'detach-variable', property: 'cornerRadius' }]); } finally { h.dispose(); }
});

test('Apply variable mode lists only explicit binding and alias collections as nested launchers', () => {
  const variableCollections = [
    { id: 'mapped', name: 'Mapped [ Defined Components - Level 4]', modes: [{ id: 'mapped-light', name: 'Light' }, { id: 'mapped-dark', name: 'Dark' }] },
    { id: 'state', name: 'Theme [ State ]', modes: [{ id: 'state-default', name: 'Default' }, { id: 'state-hover', name: 'Hover' }] },
    { id: 'size', name: 'Theme [ Component Size ]', modes: [{ id: 'size-large', name: 'Large' }, { id: 'size-small', name: 'Small' }] },
    { id: 'tokens', name: 'Tokens [ Level 3 ]', modes: [{ id: 'tokens-light', name: 'Light' }, { id: 'tokens-dark', name: 'Dark' }] },
    { id: 'primitive', name: 'Primitive [ Level 1 ]', modes: [{ id: 'primitive-value', name: 'Value' }] },
    { id: 'language', name: 'Theme [ Language ]', modes: [{ id: 'english', name: 'English' }, { id: 'portuguese', name: 'Portuguese' }] },
  ];
  const variables = [
    { id: 'mapped-variable', collectionId: 'mapped', values: [{ modeId: 'mapped-light', value: { aliasId: 'primitive-variable' } }] },
    { id: 'state-variable', collectionId: 'state' },
    { id: 'size-variable', collectionId: 'size' },
    { id: 'tokens-variable', collectionId: 'tokens' },
    { id: 'primitive-variable', collectionId: 'primitive' },
    { id: 'unrelated-language-variable', collectionId: 'language' },
  ];
  const child = {
    id: 'child',
    variableBindings: [
      { field: 'HEIGHT', value: { aliasId: 'size-variable' } },
      { field: 'PADDING_LEFT', value: { aliasId: 'tokens-variable' } },
    ],
  };
  const appearance = renderer({}, {
    variableCollections,
    variables,
    childrenById: new Map([['root', ['child']]]),
    nodeById: new Map([['child', child]]),
  });
  const markup = appearance.renderModeMain({
    id: 'root',
    variableConsumptionMap: { foreground: 'mapped-variable' },
    fills: [{ colorVariableId: 'state-variable' }],
    arbitraryMetadata: { note: 'unrelated-language-variable' },
    variableModeBySet: [{ setId: 'state', modeId: 'state-hover' }],
  }, { right: 1445, bottom: 456.5 });

  assert.match(markup, /role="menu" aria-label="Apply variable mode"/);

  assert.match(markup, /role="menuitemcheckbox" aria-checked="false" aria-disabled="true"[^>]*>[\s\S]*Created in this file/);
  assert.equal((markup.match(/role="menuitemcheckbox"/g) || []).length, 5);
  const mappedIndex = markup.indexOf('Mapped [ Defined Components - Level 4]');
  const sizeIndex = markup.indexOf('Theme [ Component Size ]');
  const stateIndex = markup.indexOf('Theme [ State ]');
  const tokensIndex = markup.indexOf('Tokens [ Level 3 ]');
  assert.ok(mappedIndex >= 0 && sizeIndex > mappedIndex && stateIndex > sizeIndex && tokensIndex > stateIndex);
  assert.match(markup, /aria-haspopup="menu"/);
  assert.match(markup, />Theme \[ State \]<\/span>/);
  assert.match(markup, /design-appearance-variable-mode-chevron/);
  assert.doesNotMatch(markup, /Primitive \[ Level 1 \]|Theme \[ Language \]/);
  assert.doesNotMatch(markup, /data-design-action="set-appearance-variable-mode"/);
  assert.doesNotMatch(markup, /data-design-appearance-variable-source/);
  assert.match(markup, /top:463px;width:200px;height:136px/);
});

test('Apply variable mode hides a soft-deleted source collection but keeps its live alias target', () => {
  const variableCollections = [
    {
      id: 'deleted-semantic',
      name: 'Deleted semantic',
      isSoftDeleted: true,
      modes: [{ id: 'deleted-light', name: 'Light' }, { id: 'deleted-dark', name: 'Dark' }],
    },
    {
      id: 'tokens',
      name: 'Tokens',
      modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }],
    },
  ];
  const variables = [
    {
      id: 'deleted-surface',
      collectionId: 'deleted-semantic',
      values: [{ modeId: 'deleted-light', value: { aliasId: 'live-surface' } }],
    },
    {
      id: 'live-surface',
      collectionId: 'tokens',
    },
  ];
  const appearance = renderer({}, { variableCollections, variables });
  const node = {
    id: 'frame',
    fills: [{ type: 'SOLID', colorVariableId: 'deleted-surface' }],
  };
  const section = appearance.renderSection(node);
  const menu = appearance.renderModeMain(
    node,
    { right: 1469, bottom: 476 },
  );

  assert.match(section, /aria-label="Apply variable mode"/);
  assert.match(menu, />Tokens<\/span>/);
  assert.doesNotMatch(menu, /deleted-semantic|Deleted semantic/);
});

function fieldMarkup(markup, _attribute, value) {
  const target = { 'appearance-opacity': 'opacity', 'appearance-count': 'count', 'appearance-star-ratio': 'starRatio' }[value] || value;
  const match = [...markup.matchAll(/<label\b[^>]*>[\s\S]*?<\/label>/g)].find(row => row[0].includes(`data-inspector-appearance-focus="field:${target}"`));
  assert.ok(match, `expected React ${target} field`);return match[0];
}
const projectedField = (node, target) => renderer().snapshot(node).fields.find(field => field.target === target);
const optionTag = (markup, label) => [...markup.matchAll(/<(?:li|button|div)\b[^>]*(?:role="option"|role="menuitemcheckbox")[^>]*>[\s\S]*?<\/(?:li|button|div)>/g)].find(row => row[0].includes(`>${label}<`))?.[0] || '';

function assertPersistentField(markup, expectedValue) {
  assert.match(markup, /class="[^"]*design-field--persistent-editor[^"]*design-appearance-field--persistent-editor[^"]*"/);
  assert.match(markup, /<div class="design-input[^"]*"[^>]*>[\s\S]*<input\b/);
  assert.equal((markup.match(/<input\b/g) || []).length, 1, 'persistent field must mount exactly one textbox');
  assert.doesNotMatch(markup, /<strong\b/, 'persistent field must not retain the duplicate display-value path');
  assert.match(markup, new RegExp(`value="${expectedValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
}

test('Opacity and Corner radius are stable 88x24 single-input fields', () => {
  const markup = renderer().renderSection({ id: 'frame', opacity: 1, cornerRadius: 0 });
  const opacity = fieldMarkup(markup, 'data-design-action', 'appearance-opacity');
  const cornerRadius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(opacity, '100%');
  assert.match(opacity, /data-inspector-appearance-scrub="opacity"/);
  const meta = projectedField({ type: 'RECTANGLE', opacity: 1 }, 'opacity');
  assert.deepEqual([meta.min, meta.max, meta.scrubValue], [0, 100, 100]);
  assert.match(opacity, /<span class="design-appearance-field-icon[^"]*\bis-scrubbable\b[^"]*"[^>]*data-inspector-appearance-scrub="opacity"/);
  assert.match(opacity, /aria-label="Opacity"/);

  assertPersistentField(cornerRadius, '0');
  assert.match(cornerRadius, /data-inspector-appearance-scrub="cornerRadius"/);
  assert.deepEqual([projectedField({ type: 'RECTANGLE', cornerRadius: 0 }, 'cornerRadius').min, projectedField({ type: 'RECTANGLE', cornerRadius: 0 }, 'cornerRadius').scrubValue], [0, 0]);
  assert.match(cornerRadius, /<span class="design-appearance-field-icon is-scrubbable"[^>]*data-inspector-appearance-scrub="cornerRadius"/);
  assert.match(cornerRadius, /aria-label="Corner radius"/);
  assert.match(cornerRadius, /class="design-input"/);
  assert.doesNotMatch(cornerRadius, /class="design-input is-scrubbable"/);
  const appearanceScrubHandleCss = viewerCssSource.match(/\.design-appearance-field-icon\.is-scrubbable\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(appearanceScrubHandleCss, /pointer-events:\s*auto;/);
  assert.ok(markup.indexOf('design-appearance-row-label--opacity') < markup.indexOf('data-inspector-appearance-scrub="opacity"'));
  assert.ok(markup.indexOf('design-appearance-row-label--corner-radius') < markup.indexOf('data-inspector-appearance-scrub="cornerRadius"'));

  const gridCss = viewerCssSource.match(/\.design-appearance-grid\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(
    gridCss,
    /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)\s+24px;/,
    'Appearance must retain two equal responsive value fields and the 24px corner toggle',
  );
  assert.match(gridCss, /grid-template-rows:\s*auto\s+32px;/, 'Appearance must retain Figma\'s measured label and control rows');
  const labelCss = viewerCssSource.match(/\.design-appearance-row-label\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(labelCss, /\bheight:\s*14px;/);
  assert.match(labelCss, /\bmargin-top:\s*4px;/);
  assert.match(labelCss, /\bfont-size:\s*9px;/);
  assert.match(labelCss, /\bline-height:\s*14px;/);
  const controlCss = viewerCssSource.match(
    /\.design-appearance-field \.design-input,\s*\.design-appearance-field \.design-inline-editor\s*\{([^}]*)\}/,
  )?.[1] || '';
  assert.match(controlCss, /\bheight:\s*24px;/, 'Appearance fields must keep Figma\'s measured 24px height');
});

test('Count uses the shared persistent field and scrub carrier', () => {
  const markup = renderer().renderSection({ id: 'polygon', type: 'REGULAR_POLYGON', opacity: 1, cornerRadius: 0, polygonSides: 5 });
  const count = fieldMarkup(markup, 'data-design-action', 'appearance-count');

  assertPersistentField(count, '5');
  assert.match(count, /design-appearance-field--count/);
  assert.match(count, /<span class="design-appearance-field-icon is-scrubbable"[^>]*data-inspector-appearance-scrub="count"/);
  assert.match(count, /aria-label="Count"/);
});

test('Star uses the recovered Count glyph and exposes the Figma Ratio field', () => {
  const markup = renderer().renderSection({
    id: 'star',
    type: 'STAR',
    opacity: 1,
    cornerRadius: 0,
    pointCount: 5,
    innerRatio: 0.382,
  });
  const count = fieldMarkup(markup, 'data-design-action', 'appearance-count');
  const ratio = fieldMarkup(markup, 'data-design-action', 'appearance-star-ratio');

  assert.equal(projectedField({ type: 'STAR', pointCount: 5 }, 'count').icon, 'appearanceStarCount');
  assertPersistentField(ratio, '38.2%');
  const ratioMeta = projectedField({ type: 'STAR', pointCount: 5, innerRatio: 0.382 }, 'starRatio');
  assert.deepEqual([ratioMeta.min, ratioMeta.max, ratioMeta.step], [0, 100, 0.1]);
  assert.match(ratio, /aria-label="Ratio"/);
  assert.equal(ratioMeta.icon, 'appearanceStarRatio');
});

test('rectangle vector segment metadata does not expose the polygon Count control', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    type: 'RECTANGLE',
    opacity: 1,
    cornerRadius: 0,
    vectorPaths: [{ segmentCount: 6 }],
  });
  assert.doesNotMatch(markup, /data-inspector-appearance-scrub="count"/);
});

test('individual corners use one persistent input and the correct property per corner', () => {
  const markup = renderer({ appearanceIndividualCornersOpen: true }).renderSection({
    id: 'rectangle',
    opacity: 1,
    cornerRadii: { topLeft: 1, topRight: 2, bottomLeft: 3, bottomRight: 4 },
  });
  const expectedCorners = [
    ['topLeft', '1', 'Top left corner radius'],
    ['topRight', '2', 'Top right corner radius'],
    ['bottomLeft', '3', 'Bottom left corner radius'],
    ['bottomRight', '4', 'Bottom right corner radius'],
  ];

  for (const [property, value, ariaLabel] of expectedCorners) {
    const corner = fieldMarkup(markup, 'data-design-property', property);
    assertPersistentField(corner, value);
    assert.doesNotMatch(corner, /data-design-action=/);
    assert.match(corner, new RegExp(`<span class="design-appearance-field-icon is-scrubbable"[^>]*data-inspector-appearance-scrub="${property}"`));
    assert.match(corner, new RegExp(`aria-label="${ariaLabel}"`));
  }
  const expandedGridCss = viewerCssSource.match(/\.design-appearance-grid\.is-expanded\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(expandedGridCss, /grid-auto-rows:\s*32px;/, 'expanded corners must add Figma\'s two 32px field rows');
  assert.match(markup, /aria-label="Corner smoothing"[^>]*aria-haspopup="dialog"/);
  assert.match(markup, /data-inspector-appearance-focus="menu:smoothing"/);
});

test('Corner smoothing opens the measured functional dialog surface', () => {
  const h = createAppearanceTestHarness({ id: 'rectangle', type: 'RECTANGLE', cornerRadius: 4, cornerSmoothing: 0 }, { expanded: true });
  try {
    assert.equal(h.get().openMenu({ kind: 'smoothing' }, { left: 1478, right: 1502, top: 432, bottom: 456 }), true);
    const markup = h.renderMenu(0, { width: 1536, height: 1000, inspectorLeft: 1270 });
    assert.match(markup, /role="dialog" aria-label="Corner smoothing" tabindex="-1"/);
    assert.match(markup, /left:1030px;top:428px;width:240px;height:92px;pointer-events:auto/);
    assert.match(markup, /<h2>Corner smoothing<\/h2>/);assert.match(markup, /aria-label="Close"/);
    assert.match(markup, /type="range"[^>]*min="0" max="100" step="1"/);
    assert.match(markup, /aria-label="Corner smoothing percentage"[^>]*value="0%"/);assert.match(markup, />iOS<\/span>/);
    h.get().beginRange();h.get().setRange(60);h.get().finishRange();
    assert.deepEqual(h.calls.find(call => call[0] === 'preview')[2], { kind: 'value', value: 60 });
    assert.equal(h.calls.filter(call => call[0] === 'finish').length, 1);
  } finally { h.dispose(); }
});

test('a single rectangle with mixed corner radii keeps the uniform field scrubbable', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    type: 'RECTANGLE',
    opacity: 1,
    cornerRadii: { topLeft: 20, topRight: 12, bottomRight: 12, bottomLeft: 12 },
  });
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(radius, 'Mixed');
  assert.match(radius, /class="design-input"/);
  assert.doesNotMatch(radius, /class="design-input is-scrubbable"/);
  assert.doesNotMatch(radius, /data-design-current-value=/);
  const field = projectedField({ type: 'RECTANGLE', cornerRadii: { topLeft: 20, topRight: 12, bottomRight: 12, bottomLeft: 12 } }, 'cornerRadius');
  assert.equal(field.scrubbable, true);assert.equal(field.scrubKind, 'delta');assert.equal(field.scrubValue, 0);
});

test('uniform radius markup uses the same resolved value for its editor and scrub carriers', () => {
  for (const node of [
    { cornerRadius: 99, cornerRadii: { topLeft: 8, topRight: 8, bottomRight: 8, bottomLeft: 8 } },
    { cornerRadius: 99, __mixedSelection: true, __mixedSelectionValues: { cornerRadius: { kind: 'shared', value: 8 } } },
  ]) {
    const markup = renderer().renderSection({ id: 'rectangle', type: 'RECTANGLE', ...node });
    const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');
    assertPersistentField(radius, '8');
    assert.equal(projectedField({ type: 'RECTANGLE', ...node }, 'cornerRadius').value, 8);
    const field = projectedField({ type: 'RECTANGLE', ...node }, 'cornerRadius');
    assert.equal(field.scrubbable, node.__mixedSelection !== true);
    assert.equal(field.scrubValue, node.__mixedSelection ? null : 8, 'Mixed selection preserves manual editing without inventing a uniform scrub owner');
    assert.doesNotMatch(radius, /data-design-current-value="99"|data-design-mixed-corner-radii/);
  }
});

test('individual corner markup represents each selected corner as Mixed or shared', () => {
  const aggregate = buildMixedInspectorSelectionAggregate([
    { type: 'RECTANGLE', cornerRadii: { topLeft: 7, bottomRight: 12 } },
    { type: 'RECTANGLE', cornerRadii: { topLeft: 7, topRight: 20, bottomRight: 12, bottomLeft: 20 } },
  ]);
  const markup = renderer({ appearanceIndividualCornersOpen: true }).renderSection(aggregate);
  for (const property of ['cornerRadius', 'topRight', 'bottomLeft']) {
    const field = fieldMarkup(markup, 'data-design-property', property);
    assertPersistentField(field, 'Mixed');
    assert.doesNotMatch(field, /data-design-current-value="|aria-valuenow="/);
  }
  for (const [property, value] of [['topLeft', 7], ['bottomRight', 12]]) {
    const field = fieldMarkup(markup, 'data-design-property', property);
    assertPersistentField(field, String(value));
    assert.match(field, new RegExp(`value="${value}"`));
  }
});

test('default Appearance header exposes the Apply blend mode menu trigger', () => {
  const markup = renderer().renderSection({ id: 'rectangle', opacity: 1, cornerRadius: 0 });

  assert.match(markup, /aria-label="Apply blend mode"/);
  assert.match(markup, /data-inspector-appearance-focus="menu:blend:header"/);
  assert.match(markup, /aria-haspopup="menu"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.doesNotMatch(markup, /aria-label="Remove blend mode"/);
  assert.doesNotMatch(markup, /class="design-appearance-blend-row"/);
  assert.match(markup, /class="design-appearance-visibility-slot"><button[^>]*aria-label="Hide"/);
  assert.match(markup, /aria-label="Hide"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"/);
});

test('zero and nonzero-child frames default to Pass through in the blend menu', () => {
  const anchorRect = { left: 1000, right: 1024, top: 700, bottom: 724 };
  const emptyFrameMarkup = renderer().renderBlend(
    { id: 'empty-photo', type: 'FRAME', opacity: 0.8 },
    anchorRect,
  );
  const nestedFrameMarkup = renderer({}, {
    childrenById: new Map([['nested-photo', [{ id: 'photo-child' }]]]),
  }).renderBlend(
    { id: 'nested-photo', type: 'FRAME', opacity: 0.8 },
    anchorRect,
  );

  for (const markup of [emptyFrameMarkup, nestedFrameMarkup]) {
    const passThroughOption = optionTag(markup, 'Pass through');
    const normalOption = optionTag(markup, 'Normal');
    assert.match(passThroughOption, /aria-checked="true"/);
    assert.match(normalOption, /aria-checked="false"/);
  }
});

test('hidden Appearance uses the exact 24px Show visibility glyph', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    visible: false,
    opacity: 1,
    cornerRadius: 0,
  });

  assert.match(markup, /aria-label="Show"[^>]*aria-checked="true"/);
  assert.match(markup, /aria-label="Show"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"/);
});

test('Appearance visibility exposes Figma boolean-variable binding ownership on the eye control', () => {
  const markup = renderer({}, {
    variables: [{ id: 'controls-visible', name: 'Controls/Visible', resolvedType: 'BOOLEAN' }],
  }).renderSection({
    id: 'controls',
    visible: true,
    opacity: 1,
    cornerRadius: 0,
    variableBindings: [{
      field: 'VISIBLE',
      value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'controls-visible' },
    }],
  });

  assert.match(markup, /data-inspector-appearance-focus="menu:visibility-variables"/);
  assert.match(markup, /aria-haspopup="dialog"/);
  assert.match(markup, /aria-label="Hide · Bound to Controls\/Visible"/);
  assert.match(markup, /title="Controls\/Visible · Right-click to change variable"/);
  assert.match(markup, /class="design-appearance-header-icon design-appearance-header-button is-variable-bound"/);
});

test('Appearance orders the functional variable/property action between visibility and blend mode', () => {
  const markup = renderer().renderSection({
    id: 'text',
    type: 'TEXT',
    opacity: 1,
    cornerRadius: 0,
  });
  const hideIndex = markup.indexOf('aria-label="Hide"');
  const propertyIndex = markup.indexOf('aria-label="Apply variable/property"');
  const blendIndex = markup.indexOf('aria-label="Apply blend mode"');

  assert.ok(hideIndex >= 0 && propertyIndex > hideIndex && blendIndex > propertyIndex);
  assert.match(markup, /aria-label="Apply variable\/property"/);
  assert.match(markup, /aria-label="Apply variable\/property"[\s\S]*?<svg/);
});

test('variable mode replaces Apply variable/property for variant-owned frames', () => {
  const markup = renderer({}, {
    designSelectionHasVariantOwner: () => true,
  }).renderSection({
    id: 'icon-button-text',
    type: 'FRAME',
    opacity: 1,
    cornerRadius: 0,
    fills: [{ type: 'SOLID', colorVariableId: 'variable:surface' }],
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.doesNotMatch(markup, /aria-label="Apply variable\/property"/);
  assert.ok(markup.indexOf('aria-label="Apply variable mode"') < markup.indexOf('aria-label="Hide"'));
});

test('mixed and non-text Appearance headers do not inherit the Text property action', () => {
  const rectangleMarkup = renderer().renderSection({
    id: 'rectangle',
    type: 'RECTANGLE',
    opacity: 1,
    cornerRadius: 0,
  });
  const mixedMarkup = renderer().renderSection({
    id: '__mixed__',
    type: 'TEXT',
    __mixedSelection: true,
    opacity: 1,
    cornerRadius: 0,
  });

  assert.doesNotMatch(rectangleMarkup, /aria-label="Apply variable\/property"/);
  assert.doesNotMatch(mixedMarkup, /aria-label="Apply variable\/property"/);
});

test('mixed Text Appearance keeps the property action and disables unsupported radius controls', () => {
  const markup = renderer().renderSection({
    id: '__mixed__',
    type: 'TEXT',
    opacity: 1,
    cornerRadius: 0,
    __mixedSelection: true,
    __mixedTextSelection: true,
    __mixedSelectionValues: {
      opacity: { kind: 'shared', value: 1 },
      cornerRadius: { kind: 'shared', value: 0 },
    },
  });

  assert.match(markup, /aria-label="Apply variable\/property"/);
  assert.match(markup, /aria-label="Corner radius"[^>]*disabled/);
  assert.doesNotMatch(markup, /aria-label="Individual corners"/);
});

test('Appearance exposes variable mode when a selected frame descendant consumes a variable', () => {
  const childrenById = new Map([
    ['frame', [{ id: 'child', fills: [{ type: 'SOLID', colorVar: { aliasId: 'brand' } }] }]],
  ]);
  const markup = renderer({}, { childrenById }).renderSection({
    id: 'frame',
    opacity: 1,
    cornerRadius: 0,
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.match(markup, /data-inspector-appearance-focus="menu:variable-mode-main"/);
});

test('Appearance resolves decoded child IDs before checking descendant variables', () => {
  const child = { id: 'child', fills: [{ type: 'SOLID', colorVariableId: 'brand' }] };
  const markup = renderer({}, {
    childrenById: new Map([['frame', ['child']]]),
    nodeById: new Map([['child', child]]),
  }).renderSection({
    id: 'frame',
    opacity: 1,
    cornerRadius: 0,
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
});

test('Appearance visits a wide branch without an argument-stack overflow or dropping its last binding', () => {
  const children = Array.from({ length: 150_000 }, (_, index) => ({ id: `child-${index}` }));
  children.at(-1).fills = [{ type: 'SOLID', colorVariableId: 'tail-variable' }];
  const markup = renderer({}, {
    childrenById: new Map([['frame', children]]),
  }).renderSection({ id: 'frame', type: 'FRAME', opacity: 1 });
  assert.match(markup, /aria-label="Apply variable mode"/);
});

test('Appearance scans descendants once while resolving known collection aliases and cycles', () => {
  let descendantReads = 0;
  const child = { id: 'child', fills: [{ type: 'SOLID', colorVariableId: 'brand' }], symbolId: 'frame' };
  const childrenById = new Map([['frame', [child]]]);
  const getChildren = childrenById.get.bind(childrenById);
  childrenById.get = (id) => { descendantReads += 1; return getChildren(id); };
  const root = { id: 'frame', type: 'FRAME', opacity: 1 };
  const variables = [
    { id: 'brand', collectionId: 'brand-set', value: { aliasId: 'color' } },
    { id: 'color', collectionId: 'colors', value: { aliasId: 'brand' } },
  ];
  const markup = renderer({}, {
    childrenById,
    nodeById: new Map([['frame', root], ['child', child]]),
    variableById: new Map(variables.map((variable) => [variable.id, variable])),
    variableCollections: [
      { id: 'brand-set', name: 'Brand', modes: [{ id: 'default' }] },
      { id: 'colors', name: 'Colors', modes: [{ id: 'light' }, { id: 'dark' }] },
    ],
  }).renderSection(root);
  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.equal(descendantReads, 2);
});

test('Appearance reuses unchanged branches and invalidates descendant bindings and hierarchy by revision', () => {
  let revision = 1;
  let reads = 0;
  const root = { id: 'frame', type: 'FRAME', opacity: 1 };
  const child = { id: 'child' };
  const childrenById = new Map([['frame', [child]]]);
  const get = childrenById.get.bind(childrenById);
  childrenById.get = id => { reads += 1; return get(id); };
  const section = renderer({}, { childrenById, variableBindingRevision: () => revision });
  assert.doesNotMatch(section.renderSection(root), /aria-label="Apply variable mode"/);
  const firstReads = reads;
  section.renderSection(root);
  assert.equal(reads, firstReads);
  child.fills = [{ type: 'SOLID', colorVariableId: 'new-binding' }];
  revision += 1;
  assert.match(section.renderSection(root), /aria-label="Apply variable mode"/);
  childrenById.set('frame', []);
  revision += 1;
  assert.doesNotMatch(section.renderSection(root), /aria-label="Apply variable mode"/);
  // Preview records can differ while sharing a document revision.
  assert.match(section.renderSection({ ...root, textVariableId: 'preview' }), /aria-label="Apply variable mode"/);
});

test('Appearance exposes variable mode for a direct colorVariableId paint binding', () => {
  const markup = renderer().renderSection({
    id: 'text',
    type: 'TEXT',
    opacity: 1,
    cornerRadius: 0,
    fills: [{ type: 'SOLID', colorVariableId: 'variable:foreground' }],
  });

  assert.match(markup, /aria-label="Apply variable mode"/);
  assert.match(markup, /data-inspector-appearance-focus="menu:variable-mode-main"/);
  assert.doesNotMatch(markup, /aria-label="Apply variable\/property"/);
});

test('text Appearance retains the zero corner radius field but disables radius editing', () => {
  const markup = renderer().renderSection({
    id: 'text',
    type: 'TEXT',
    opacity: 1,
    cornerRadius: 0,
  });
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(radius, '0');
  assert.match(radius, /class="[^"]*design-appearance-field[^"]*is-disabled[^"]*"/);
  assert.match(radius, /aria-disabled="true"/);
  assert.match(radius, /aria-label="Corner radius"[^>]* disabled/);
  assert.doesNotMatch(radius, /design-appearance-field-icon[^>]*is-scrubbable/);
  assert.doesNotMatch(markup, /aria-label="Individual corners"|data-design-action="toggle-appearance-corners"/);
});

test('ellipse Appearance disables radius and omits the individual-corners action', () => {
  const markup = renderer({ appearanceIndividualCornersOpen: true }).renderSection({
    id: 'ellipse',
    type: 'ELLIPSE',
    opacity: 1,
  });
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(radius, '0');
  assert.match(radius, /class="[^"]*design-appearance-field[^"]*is-disabled[^"]*"/);
  assert.match(radius, /aria-disabled="true"/);
  assert.match(radius, /aria-label="Corner radius"[^>]* disabled/);
  assert.doesNotMatch(radius, /design-appearance-field-icon[^>]*is-scrubbable/);
  assert.doesNotMatch(markup, /aria-label="Individual corners"|data-design-action="toggle-appearance-corners"/);
  assert.doesNotMatch(markup, /Top left corner radius|Bottom right corner radius/);
});

test('line Appearance keeps zero radius disabled and omits individual corners', () => {
  const markup = renderer({ appearanceIndividualCornersOpen: true }).renderSection({
    id: 'line',
    type: 'LINE',
    opacity: 1,
    height: 0,
  });
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(radius, '0');
  assert.match(radius, /class="[^"]*design-appearance-field[^"]*is-disabled[^"]*"/);
  assert.match(radius, /aria-disabled="true"/);
  assert.match(radius, /aria-label="Corner radius"[^>]* disabled/);
  assert.doesNotMatch(radius, /design-appearance-field-icon[^>]*is-scrubbable/);
  assert.doesNotMatch(markup, /aria-label="Individual corners"|data-design-action="toggle-appearance-corners"/);
  assert.doesNotMatch(markup, /Top left corner radius|Bottom right corner radius/);
});

test('non-text Appearance keeps corner radius editing enabled', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    type: 'RECTANGLE',
    opacity: 1,
    cornerRadius: 0,
  });
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assert.doesNotMatch(radius, /aria-disabled="true"/);
  assert.doesNotMatch(radius, /aria-label="Corner radius"[^>]* disabled/);
  assert.match(radius, /design-appearance-field-icon[^>]*is-scrubbable/);
});

test('mixed selection Appearance shows shared opacity and mixed radius without scrub carriers', () => {
  const markup = renderer().renderSection({
    id: '__mixed__',
    __mixedSelection: true,
    __mixedSelectionValues: {
      opacity: { kind: 'shared', value: 1 },
      cornerRadius: { kind: 'mixed' },
      blendMode: { kind: 'shared', value: 'PASS_THROUGH' },
      visible: { kind: 'shared', value: true },
    },
  });
  const opacity = fieldMarkup(markup, 'data-design-action', 'appearance-opacity');
  const radius = fieldMarkup(markup, 'data-design-property', 'cornerRadius');

  assertPersistentField(opacity, '100%');
  assertPersistentField(radius, 'Mixed');
  assert.doesNotMatch(radius, /placeholder="Mixed"/);
  assert.doesNotMatch(opacity, /design-appearance-field-icon[^>]*is-scrubbable/);
  assert.doesNotMatch(radius, /design-appearance-field-icon[^>]*is-scrubbable/);
  assert.match(markup, /aria-label="Apply blend mode"/);
});

test('applied Multiply mode replaces the header action and mounts the 32px listbox row', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    opacity: 1,
    cornerRadius: 0,
    blendMode: 'MULTIPLY',
  });

  assert.match(markup, /aria-label="Remove blend mode"/);
  assert.doesNotMatch(markup, /aria-label="Apply blend mode"/);
  assert.match(markup, /class="design-appearance-blend-row"/);
  assert.match(markup, /class="design-appearance-blend-field-container"/);
  assert.match(markup, /class="design-appearance-blend-field-control" role="listbox" tabindex="0" aria-label="Blend mode"/);
  assert.match(markup, /class="design-appearance-blend-field" aria-hidden="true"/);
  assert.match(markup, /class="design-appearance-blend-field-value">Multiply<\/span>/);
  assert.match(markup, /aria-label="Remove"/);

  const rowCss = viewerCssSource.match(/\.design-appearance-blend-row\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(rowCss, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+24px;/);
  assert.match(rowCss, /\bheight:\s*32px;/, 'applied blend mode row must retain Figma\'s measured 32px height');
  const controlCss = viewerCssSource.match(/\.design-appearance-blend-field-control\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(controlCss, /position:\s*absolute;/);
  assert.match(controlCss, /inset:\s*0;/);
  assert.match(controlCss, /pointer-events:\s*none;/);
});

test('an explicitly applied Normal mode retains the applied row until Remove', () => {
  const markup = renderer().renderSection({
    id: 'rectangle',
    opacity: 1,
    cornerRadius: 0,
    blendMode: 'NORMAL',
    blendModeApplied: true,
  });

  assert.match(markup, /aria-label="Remove blend mode"/);
  assert.match(markup, /class="design-appearance-blend-field-value">Normal<\/span>/);
  assert.doesNotMatch(markup, /aria-label="Apply blend mode"/);
});

test('blend menu opens above and clamps the full surface to the live Figma edge inset', (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { innerHeight: 600, innerWidth: 1000 },
  });
  t.after(() => {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      delete globalThis.window;
    }
  });

  const markup = renderer().renderBlend(
    { id: 'rectangle', type: 'RECTANGLE' },
    { left: 80, right: 104, top: 400, bottom: 424 },
  );

  assert.match(markup, /style="left:8px;top:12px;width:118px;pointer-events:auto;overflow-y:auto;max-height:384px"/);
  assert.match(markup, /role="menu" aria-label="Apply blend mode"/);
  assert.match(markup, /overflow-y:auto/);
});

test('blend menu marks the active option checked and retains scroll-arrow styling', () => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { innerHeight: 900, innerWidth: 1200 },
  });
  try {
    const markup = renderer().renderBlend(
      { id: 'frame', type: 'FRAME' },
      { left: 1000, right: 1024, top: 100, bottom: 124 },
    );
    const selectedOption = optionTag(markup, 'Pass through');
    assert.match(selectedOption, /role="menuitemcheckbox"/);
    assert.match(selectedOption, /aria-checked="true"/);
    assert.match(selectedOption, />Pass through\s*<\/span>/);
    const applied = { id: 'rectangle', blendMode: 'MULTIPLY' };
    assert.equal(renderer().renderBlend(applied), '', 'Applied blend owns the row picker, not the header apply menu');
    assert.match(optionTag(renderer().renderBlendSelect(applied), 'Multiply'), /aria-selected="true"/);
  assert.match(markup, /data-fpl-select-direction="up"/);
  assert.match(markup, /data-fpl-select-direction="down"/);
  assert.match(markup, /data-fpl-select-direction="down" data-scroll-visible="false"/); // SSR has no layout measurement; mounted scroll owns visibility.
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      delete globalThis.window;
    }
  }

  const arrowBaseCss = viewerCssSource.match(/\.menu-primitive__scrollArrow__Om355\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(arrowBaseCss, /position:\s*sticky;/);
  assert.match(arrowBaseCss, /display:\s*none;/);
  const arrowVisibleCss = viewerCssSource.match(
    /\.design-appearance-blend-menu \.menu-primitive__scrollArrow__Om355\[data-scroll-visible="true"\]\s*\{([^}]*)\}/,
  )?.[1] || '';
  assert.match(arrowVisibleCss, /display:\s*flex;/);
  const blendMenuCss = viewerCssSource.match(/\.design-appearance-blend-menu\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(blendMenuCss, /padding:\s*8px 0;/);
});

test('applied blend picker uses Figma listbox roles and aligns the selected option to the painted field', (t) => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { innerHeight: 728, innerWidth: 1536 },
  });
  t.after(() => {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      delete globalThis.window;
    }
  });

  const fullGroups = [
    [{ value: 'PASS_THROUGH', label: 'Pass through' }, { value: 'NORMAL', label: 'Normal' }],
    [{ value: 'DARKEN', label: 'Darken' }, { value: 'MULTIPLY', label: 'Multiply' }, { value: 'PLUS_DARKER', label: 'Plus darker' }, { value: 'COLOR_BURN', label: 'Color burn' }],
    [{ value: 'LIGHTEN', label: 'Lighten' }, { value: 'SCREEN', label: 'Screen' }, { value: 'PLUS_LIGHTER', label: 'Plus lighter' }, { value: 'COLOR_DODGE', label: 'Color dodge' }],
    [{ value: 'OVERLAY', label: 'Overlay' }, { value: 'SOFT_LIGHT', label: 'Soft light' }, { value: 'HARD_LIGHT', label: 'Hard light' }],
    [{ value: 'DIFFERENCE', label: 'Difference' }, { value: 'EXCLUSION', label: 'Exclusion' }],
    [{ value: 'HUE', label: 'Hue' }, { value: 'SATURATION', label: 'Saturation' }, { value: 'COLOR', label: 'Color' }, { value: 'LUMINOSITY', label: 'Luminosity' }],
  ];
  const markup = renderer({}, { APPEARANCE_BLEND_MODE_GROUPS: fullGroups })
    .renderBlendSelect(
      { id: 'rectangle', blendMode: 'MULTIPLY' },
      { left: 1310, right: 1494, top: 457, bottom: 489 },
    );

  assert.match(markup, /style="left:1310px;top:364px;width:120px;height:356px;pointer-events:auto;overflow-y:auto;overflow:hidden"/);
  assert.match(markup, /role="listbox" aria-label="Blend mode"/);
  assert.match(markup, /role="menu" aria-label="Blend mode options"/);
  assert.equal((markup.match(/role="group"/g) || []).length, 1);
  assert.equal((markup.match(/design-appearance-blend-select-separator/g) || []).length, 5);
  const multiplyOption = markup.match(/<div\b(?=[^>]*design-appearance-blend-select-option)(?=[^>]*aria-label="Multiply")[\s\S]*?<\/div>/)?.[0] || '';
  assert.match(multiplyOption, /role="option"/);
  assert.match(multiplyOption, /aria-selected="true"/);
  assert.match(multiplyOption, /style="top:97px;height:24px"/);

  const menuCss = viewerCssSource.match(/\.design-appearance-blend-select-menu\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(menuCss, /padding:\s*0 8px;/);
  assert.match(menuCss, /box-sizing:\s*content-box;/);
  assert.match(menuCss, /border-radius:\s*13px;/);
  const optionCss = viewerCssSource.match(/\.design-appearance-blend-select-option\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(optionCss, /height:\s*24px;/);
  assert.match(optionCss, /font-size:\s*11px;/);
  assert.match(optionCss, /font-weight:\s*400;/);
  assert.match(optionCss, /line-height:\s*24px;/);
});

test('locked selection exposes only the retained visibility mutation exception; readonly permission denies all mutations', () => {
  const projector = createAppearanceTestPresentation({
    variableById: new Map([['alpha', { id: 'alpha', name: 'Tone/Alpha', collectionId: 'theme' }]]),
    variableCollectionById: new Map([['theme', { id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }]]),
  });
  const node = { id: 'locked', type: 'RECTANGLE', locked: true, opacity: 0.75, cornerRadius: 4,
    blendMode: 'MULTIPLY', variableBindings: [{ field: 'OPACITY', value: { type: 'ALIAS', aliasId: 'alpha' } }],
    variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] };
  for (const permission of [true, false]) {
    const snapshot = projector.read({ active: true, route: 'node', node, editable: false, visibilityEditable: permission }, { individualCornersOpen: true });
    const markup = renderAppearanceSnapshot(snapshot, { editable: permission });
    const buttons = markup.match(/<button\b[^>]*>/g) || [];
    const visibility = buttons.find(tag => tag.includes('role="checkbox"'));
    assert.ok(visibility);assert.equal(/\bdisabled=/.test(visibility), !permission);
    assert.equal(snapshot.visibility.enabled, permission);assert.equal(snapshot.visibility.variablePicker, false);
    assert.equal(snapshot.fields.every(field => !field.editable && !field.scrubbable), true);
    assert.equal(snapshot.blend.enabled, false);assert.equal(snapshot.variableActionsEnabled, false);
    assert.equal(snapshot.fields.find(field => field.target === 'opacity').binding.detachable, false);
    assert.equal(snapshot.modeRows.every(row => !row.enabled && !row.removable), true);
    assert.match(markup.match(/<input\b[^>]*aria-label="Corner radius"[^>]*>/)?.[0] || '', /disabled=""/);
    for (const tag of buttons.filter(tag => /aria-label="(?:Remove blend mode|Apply variable mode|Detach variable|Individual corners|Dark|Remove)"/.test(tag))) {
      assert.match(tag, /\bdisabled=""/, `locked/readonly mutation remains disabled: ${tag}`);
    }
    const sourceNavigation = buttons.find(tag => tag.includes('design-appearance-bound-variable-trigger'));
    assert.ok(sourceNavigation);
    assert.equal(/\bdisabled=/.test(sourceNavigation), !permission,
      'Inspecting the variable source is read-only navigation; permission denial still disables it');
  }
});
