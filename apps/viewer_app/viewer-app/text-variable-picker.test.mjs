import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  compatibleTextVariables,
  textVariableBoundContentPatch,
  textVariableBindingFallbackValue,
  textVariablePickerGroups,
  textVariablePickerMarkup,
  textVariableValue,
} from './text-variable-picker.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

const variables = [
  { id: 'modal', name: 'Modal Size/Modal Size', collectionId: 'size', resolvedType: 'FLOAT', isPublishable: true, values: [{ value: { numberValue: 584 } }] },
  { id: 'home', name: 'Tab Bar - Menu/Home', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, values: [{ value: { stringValue: 'Home' } }] },
  { id: 'paint', name: 'Color', collectionId: 'colors', resolvedType: 'COLOR', isPublishable: true },
  { id: 'spacing', name: 'Spacing', collectionId: 'tokens', resolvedType: 'FLOAT', isPublishable: true, scopes: ['GAP'], values: [{ value: { numberValue: 16 } }] },
];
const collections = [
  { id: 'language', name: 'Theme [ Language ]' },
  { id: 'size', name: 'Theme [ Component Size ]' },
  { id: 'colors', name: 'Colors' },
  { id: 'tokens', name: 'Tokens' },
];

test('text variable compatibility mirrors the unscoped non-color picker', () => {
  assert.deepEqual(compatibleTextVariables(variables).map((variable) => variable.id), ['modal', 'home']);
  assert.equal(textVariableValue(variables[0]), 584);
  assert.equal(textVariableValue(variables[1]), 'Home');
});
test('Font family catalogs admit their own scoped String resources without broadening Font style or text-content scopes', () => {
  const family = { id: 'family', name: 'Type/Family', resolvedType: 'STRING', collectionId: 'language', scopes: ['FONT_FAMILY'], values: [{ value: { stringValue: 'Arial' } }] };
  const source = [...variables, family];
  const ids = target => textVariablePickerGroups(source, collections, { bindingTarget: target }).flatMap(group => group.folders.flatMap(folder => folder.rows.map(row => row.variable.id)));
  assert.equal(ids('font-family').includes('family'), true);
  assert.equal(ids('font-style').includes('family'), false); assert.equal(ids('text-content').includes('family'), false);
  assert.equal(ids('font-family').includes('spacing'), false);
});

test('legacy string mode records without scalars retain their visible leaf value', () => {
  const legacyHome = {
    id: 'legacy-home',
    name: 'Tab Bar - Menu/Home',
    resolvedType: 'STRING',
    values: [
      { modeId: 'english', value: { type: 'STRING', resolvedType: 'STRING' } },
      { modeId: 'portuguese', value: { type: 'STRING', resolvedType: 'STRING' } },
    ],
  };

  assert.equal(textVariableValue(legacyHome), 'Home');
  assert.equal(textVariableBindingFallbackValue(legacyHome, 'Choose Your Bowl'), 'Choose Your Bowl');
  assert.equal(textVariableValue({ ...legacyHome, values: [] }), null);
});

test('binding fallback prefers decoded values but never invents a leaf over current text', () => {
  assert.equal(textVariableBindingFallbackValue(variables[1], 'Current'), 'Home');
  assert.equal(textVariableBindingFallbackValue({
    id: 'missing',
    name: 'Home Page/Top Section/Page Header',
    resolvedType: 'STRING',
    values: [{ value: { type: 'STRING', resolvedType: 'STRING' } }],
  }, 'Choose Your Bowl'), 'Choose Your Bowl');
});

test('bound text renames only layers whose name already follows their content', () => {
  const textNamed = { name: 'All colors, numbers, etc.', text: 'All colors, numbers, etc.' };
  assert.deepEqual(textVariableBoundContentPatch(textNamed, 'Home'), {
    name: 'Home',
    text: 'Home',
    characters: 'Home',
  });

  const customNamed = { name: 'Subtitle', text: 'All colors, numbers, etc.' };
  assert.deepEqual({
    ...customNamed,
    ...textVariableBoundContentPatch(customNamed, 'Home'),
  }, {
    name: 'Subtitle',
    text: 'Home',
    characters: 'Home',
  });
});

test('picker groups component size before language and keeps folder paths', () => {
  const groups = textVariablePickerGroups(variables, collections);
  assert.deepEqual(groups.map((group) => group.collection.name), ['Theme [ Component Size ]', 'Theme [ Language ]']);
  assert.equal(groups[0].folders[0].name, 'Modal Size');
  assert.equal(groups[0].folders[0].rows[0].leaf, 'Modal Size');
  assert.equal(groups[1].folders[0].name, 'Tab Bar - Menu');
});

test('opaque Figma sort positions use bytewise order instead of locale collation', () => {
  const languageVariables = [
    { id: 'late', name: 'Home Page/Top Rated Section/Churros Card/Title', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~~~~~S' },
    { id: 'home', name: 'Tab Bar - Menu/Home', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~k' },
    { id: 'cart', name: 'Tab Bar - Menu/Cart', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~kO' },
    { id: 'profile', name: 'Tab Bar - Menu/Profile', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~kf' },
    { id: 'orders', name: 'Tab Bar - Menu/Orders', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~kr' },
    { id: 'header', name: 'Home Page/Top Section/Page Header', collectionId: 'language', resolvedType: 'STRING', isPublishable: true, sortPosition: '~~~~~~~~~~~~~~~~~~l' },
  ];
  const groups = textVariablePickerGroups(languageVariables, collections);
  const folders = groups.find((group) => group.collection.name === 'Theme [ Language ]').folders;

  assert.deepEqual(folders.slice(0, 3).map((folder) => folder.name), [
    'Tab Bar - Menu',
    'Home Page/Top Section',
    'Home Page/Top Rated Section/Churros Card',
  ]);
  assert.deepEqual(folders[0].rows.map((entry) => entry.leaf), ['Home', 'Cart', 'Profile', 'Orders']);
});

test('picker markup matches the measured 216 by 387 anchored shell', () => {
  const fullVariables = [...variables, ...Array.from({ length: 4 }, (_, index) => ({
    id: `extra-${index}`,
    name: `Tab Bar - Menu/Extra ${index}`,
    collectionId: 'language',
    resolvedType: 'STRING',
    isPublishable: true,
    values: [{ value: { stringValue: `Extra ${index}` } }],
  }))];
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1468, bottom: 117 },
    variables: fullVariables,
    collections,
    viewportWidth: 1528,
    viewportHeight: 710,
    searchIconMarkup: '<svg data-icon="search"></svg>',
    caretMarkup: '<svg data-icon="caret"></svg>',
    plusMarkup: '<svg data-icon="plus"></svg>',
    closeMarkup: '<svg data-icon="close"></svg>',
    checkMarkup: '<svg data-icon="check"></svg>',
    libraryMarkup: '<svg data-icon="library"></svg>',
    typeIconMarkup: {
      STRING: '<svg data-icon="string"></svg>',
      FLOAT: '<svg data-icon="number"></svg>',
    },
  });
  assert.match(markup, /left:1276px;top:117px;width:216px;height:387px/);
  assert.match(markup, /data-design-variable-search="text-content"/);
  assert.match(markup, /role="combobox"[^>]*aria-label="Variable set"/);
  assert.match(markup, /Theme \[ Component Size \]/);
  assert.match(markup, /data-design-text-variable-id="modal"/);
  assert.match(markup, /class="design-text-variable-set-label">Variable set/);
  assert.match(markup, /role="dialog" tabindex="-1"/);
  assert.doesNotMatch(markup, /role="dialog" aria-label=/);
  assert.match(markup, /placeholder="Search" data-design-variable-search="text-content"/);
  assert.doesNotMatch(markup, /placeholder="Search" aria-label=/);
  assert.match(markup, /aria-label="New variable" title="New variable"/);
  assert.match(markup, /class="design-text-variable-row-icon"[^>]*><svg data-icon="number"><\/svg>/);
  assert.match(markup, /class="design-text-variable-row-icon"[^>]*><svg data-icon="string"><\/svg>/);
});

test('text content picker keeps Figma\'s eight pixel viewport edge inset', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1463, bottom: 157 },
    variables,
    collections,
    positionOverride: { edgeInset: 8 },
    viewportWidth: 1495,
    viewportHeight: 710,
  });

  assert.match(markup, /left:1271px;top:157px;width:216px/);
});

test('Font style reuses the picker with its own binding target and measured side-panel position', () => {
  const fullVariables = [...variables, ...Array.from({ length: 4 }, (_, index) => ({
    id: `font-extra-${index}`,
    name: `Font variables/Extra ${index}`,
    collectionId: 'language',
    resolvedType: 'STRING',
    isPublishable: true,
    values: [{ value: { stringValue: `Extra ${index}` } }],
  }))];
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1271, bottom: 447 },
    variables: fullVariables,
    collections,
    bindingTarget: 'font-style',
    menuId: 'typography-font-style-variable',
    ariaLabel: 'Font style variable picker',
    positionOverride: { left: 1143, bottom: 16 },
    viewportWidth: 1495,
    viewportHeight: 710,
  });

  assert.match(markup, /left:1143px;top:323px;width:216px;height:371px/);
  assert.match(markup, /data-design-menu-popover="typography-font-style-variable"/);
  assert.match(markup, /data-design-variable-binding-target="font-style"/);
  assert.match(markup, /aria-label="Font style variable picker"/);
  assert.match(markup, /data-design-variable-search="font-style"/);
  assert.match(markup, /data-design-font-style-variable-id="home"/);
  assert.doesNotMatch(markup, /data-design-font-style-variable-id="modal"/);
  assert.doesNotMatch(markup, /data-design-text-variable-id=/);
});

test('Font family reuses the picker with dedicated binding row identities', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1271, bottom: 447 },
    variables,
    collections,
    bindingTarget: 'font-family',
    menuId: 'typography-font-family-variable',
    ariaLabel: 'Font family variable picker',
    viewportWidth: 1495,
    viewportHeight: 710,
  });

  assert.match(markup, /data-design-menu-popover="typography-font-family-variable"/);
  assert.match(markup, /data-design-variable-binding-target="font-family"/);
  assert.match(markup, /data-design-variable-search="font-family"/);
  assert.match(markup, /data-design-font-family-variable-id="home"/);
  assert.doesNotMatch(markup, /data-design-font-family-variable-id="modal"/);
  assert.doesNotMatch(markup, /data-design-text-variable-id=/);
});

test('visibility picker admits only boolean variables and owns bind plus detach actions', () => {
  const visibilityVariables = [...variables, {
    id: 'visible',
    name: 'Controls/Visible',
    collectionId: 'tokens',
    resolvedType: 'BOOLEAN',
    isPublishable: true,
    values: [{ value: { boolValue: true } }],
  }];
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1463, bottom: 157 },
    variables: visibilityVariables,
    collections,
    bindingTarget: 'visibility',
    menuId: 'appearance-visibility-variable',
    ariaLabel: 'Visibility variable picker',
    activeVariableId: 'visible',
    viewportWidth: 1495,
    viewportHeight: 710,
    detachMarkup: '<svg data-icon="detach"></svg>',
    showCreateAction: false,
    showDetachAction: true,
  });

  assert.match(markup, /data-design-menu-popover="appearance-visibility-variable"/);
  assert.match(markup, /data-design-variable-binding-target="visibility"/);
  assert.match(markup, /data-design-variable-search="visibility"/);
  assert.match(markup, /data-design-visibility-variable-id="visible"/);
  assert.match(markup, /aria-label="Detach variable"[^>]*data-design-visibility-variable-detach="true"/);
  assert.doesNotMatch(markup, /data-design-text-variable-id="home"/);
  assert.doesNotMatch(markup, /data-design-text-variable-id="modal"/);
  assert.doesNotMatch(markup, /aria-label="New variable"/);
});

test('component-property pickers filter the evidenced scalar type and own their row identities', () => {
  const componentVariables = [...variables, ...Array.from({ length: 7 }, (_, index) => ({
    id: `component-string-${index}`,
    name: `Component labels/Label ${index}`,
    collectionId: 'language',
    resolvedType: 'STRING',
    isPublishable: true,
    values: [{ value: { stringValue: `Label ${index}` } }],
  })), {
    id: 'badge-visible',
    name: 'Components/Badge visible',
    collectionId: 'tokens',
    resolvedType: 'BOOLEAN',
    isPublishable: true,
    values: [{ value: { boolValue: false } }],
  }];
  const stringMarkup = textVariablePickerMarkup({
    anchorRect: { left: 1248, bottom: 381 },
    variables: componentVariables,
    collections,
    bindingTarget: 'component-property-string',
    menuId: 'component-property-variable::label',
    viewportWidth: 1280,
    viewportHeight: 720,
    positionOverride: { left: 1064, edgeInset: 0, verticalEdgeInset: 16 },
  });
  const booleanMarkup = textVariablePickerMarkup({
    anchorRect: { left: 1248, bottom: 221 },
    variables: componentVariables,
    collections,
    bindingTarget: 'component-property-boolean',
    menuId: 'component-property-variable::badge',
    activeVariableId: 'badge-visible',
    viewportWidth: 1280,
    viewportHeight: 720,
    detachMarkup: '<svg data-icon="detach"></svg>',
    showDetachAction: true,
  });

  assert.match(stringMarkup, /left:1064px;top:317px;width:216px;height:387px/);
  assert.match(stringMarkup, /data-design-variable-search="component-property-string"/);
  assert.match(stringMarkup, /data-design-component-property-variable-id="home"/);
  assert.doesNotMatch(stringMarkup, /data-design-component-property-variable-id="modal"/);
  assert.doesNotMatch(stringMarkup, /data-design-component-property-variable-id="badge-visible"/);
  assert.match(booleanMarkup, /data-design-variable-search="component-property-boolean"/);
  assert.match(booleanMarkup, /data-design-component-property-variable-id="badge-visible"/);
  assert.match(booleanMarkup, /data-design-component-property-variable-detach="true"/);
  assert.doesNotMatch(booleanMarkup, /data-design-text-variable-id=/);
});

test('empty component-property pickers state that no compatible variables are available', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1248, bottom: 221 },
    variables,
    collections,
    bindingTarget: 'component-property-boolean',
    viewportWidth: 1280,
    viewportHeight: 720,
  });

  assert.match(markup, /No variables available/);
  assert.match(markup, /aria-label="New variable"/);
});

test('variant-property pickers fail closed for listed variables whose scalar values were not observed', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1248, bottom: 221 },
    variables: [
      {
        id: 'unobserved-mode',
        name: 'Mode',
        collectionId: 'remote',
        resolvedType: 'STRING',
        isPublishable: true,
        values: [],
      },
      {
        id: 'known-mode',
        name: 'Known mode',
        collectionId: 'local',
        resolvedType: 'STRING',
        isPublishable: true,
        values: [{ value: { stringValue: 'True' } }],
      },
    ],
    collections: [
      { id: 'remote', name: 'Remote' },
      { id: 'local', name: 'Local' },
    ],
    bindingTarget: 'component-property-variant',
    viewportWidth: 1280,
    viewportHeight: 720,
  });

  assert.doesNotMatch(markup, /data-design-component-property-variable-id="unobserved-mode"/);
  assert.match(markup, /data-design-component-property-variable-id="known-mode"/);
  assert.match(markup, /data-design-variable-search="component-property-variant"/);
});

test('remote collection headers preserve the live library and collection path', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1248, bottom: 381 },
    variables: [{
      id: 'catalog:ios27:colors:mode',
      name: 'Mode',
      collectionId: 'catalog:ios27:colors',
      resolvedType: 'STRING',
      isPublishable: true,
      values: [],
    }],
    collections: [{
      id: 'catalog:ios27:colors',
      name: 'Colors',
      sourceLibraryName: 'iOS and iPadOS 27',
    }],
    bindingTarget: 'component-property-string',
    viewportWidth: 1280,
    viewportHeight: 720,
  });

  assert.match(markup, /iOS and iPadOS 27 \/ Colors/);
});

test('soft-deleted collections disappear for new bindings while an existing visibility reference remains inspectable', () => {
  const deletedCollection = { id: 'deleted-set', name: 'Deleted set', isSoftDeleted: true };
  const activeCollection = { id: 'active-set', name: 'Active set' };
  const unavailable = {
    id: 'hidden-by-collection',
    name: 'Controls/Hidden by collection',
    collectionId: deletedCollection.id,
    resolvedType: 'BOOLEAN',
    isPublishable: true,
    values: [{ value: { boolValue: true } }],
  };
  const available = {
    id: 'available',
    name: 'Controls/Available',
    collectionId: activeCollection.id,
    resolvedType: 'BOOLEAN',
    isPublishable: true,
    values: [{ value: { boolValue: false } }],
  };

  const unbound = textVariablePickerGroups(
    [unavailable, available],
    [deletedCollection, activeCollection],
    { bindingTarget: 'visibility' },
  );
  assert.deepEqual(
    unbound.flatMap((group) => group.folders.flatMap((folder) => folder.rows.map((row) => row.variable.id))),
    ['available'],
  );

  const bound = textVariablePickerMarkup({
    anchorRect: { left: 1463, bottom: 157 },
    variables: [unavailable, available],
    collections: [deletedCollection, activeCollection],
    bindingTarget: 'visibility',
    activeVariableId: unavailable.id,
    viewportWidth: 1495,
    viewportHeight: 710,
  });
  assert.match(
    bound,
    /is-active is-unavailable"[^>]*aria-disabled="true" disabled[^>]*data-design-visibility-variable-id="hidden-by-collection"/,
  );
});

test('bound Font style picker can sit flush against the live viewport edge', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1271, top: 423, right: 1359, bottom: 447 },
    variables,
    collections,
    viewportWidth: 1495,
    viewportHeight: 710,
    bindingTarget: 'font-style',
    menuId: 'typography-font-style-variable',
    positionOverride: { left: 1279, bottom: 16, edgeInset: 0 },
  });

  assert.match(markup, /style="left:1279px;/);
  assert.doesNotMatch(markup, /style="left:1267px;/);
});

test('picker search filters names and values without changing the owning collection order', () => {
  const groups = textVariablePickerGroups(variables, collections, { query: 'home' });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].collection.name, 'Theme [ Language ]');
});

test('filtered picker shrinks to the measured 179px result shell', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1468, bottom: 117 },
    variables,
    collections,
    query: 'Modal Size',
    viewportWidth: 1528,
    viewportHeight: 710,
  });
  assert.match(markup, /height:179px/);
  assert.doesNotMatch(markup, /design-text-variable-collection/);
  assert.match(markup, /design-text-variable-row is-keyboard-highlighted[^>]*tabindex="-1"/);
  assert.match(markup, /data-design-text-variable-list="true"/);
});

test('empty search uses Figma\'s measured 163px shell and exact message', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1468, bottom: 117 },
    variables,
    collections,
    query: 'zzzzz',
    viewportWidth: 1528,
    viewportHeight: 710,
  });

  assert.match(markup, /height:163px/);
  assert.match(markup, /design-text-variable-list is-empty/);
  assert.match(markup, /No matches found for this search/);
  assert.doesNotMatch(markup, /No matching variables/);
});

test('parent picker owns the live focus cycle and nested Variable set boundaries', () => {
  assert.match(viewerSource, /function textVariablePickerFocusCycle[\s\S]*search,[\s\S]*setTrigger,[\s\S]*newVariable,[\s\S]*list[\s\S]*close/);
  assert.match(viewerSource, /const textVariableSetMenu[\s\S]*event\.key === 'Tab'[\s\S]*event\.shiftKey[\s\S]*data-design-text-variable-set-toggle[\s\S]*data-design-text-variable-new/);
  assert.match(viewerSource, /event\.key === 'Escape' && event\.target !== search[\s\S]*event\.stopImmediatePropagation\(\)/);
  assert.match(viewerSource, /state\.designTextVariableCollectionId[\s\S]*data-design-variable-search=[\s\S]*focus/);
  assert.match(viewerSource, /highlightTextVariablePickerRow[\s\S]*is-keyboard-highlighted/);
});

test('text variable application reflows centered Auto Layout and syncs the Layers label', () => {
  assert.match(viewerSource, /historyLabel: 'apply text variable'[\s\S]{0,500}reflowAutoLayout: true,[\s\S]{0,200}reflowAutoLayoutAncestors: true/);
  assert.match(viewerSource, /syncSidebarLayerNodeName\(nextNode\)/);
});

test('picker source menu mirrors the live library choices and separators', () => {
  const markup = textVariablePickerMarkup({
    anchorRect: { left: 1468, bottom: 117 },
    variables,
    collections,
    collectionMenuOpen: true,
    viewportWidth: 1528,
    viewportHeight: 710,
    libraryMarkup: '<svg data-icon="library"></svg>',
  });
  assert.match(markup, /Created in this file/);
  assert.match(markup, /iOS and iPadOS 27/);
  assert.match(markup, /Material 3 Design Kit/);
  assert.match(markup, /Simple Design System/);
  assert.equal((markup.match(/role="separator"/g) || []).length, 2);
  assert.match(markup, /aria-selected="true" tabindex="0" data-design-text-variable-set="ALL_LIBRARIES"/);
  assert.match(markup, /aria-selected="false" tabindex="-1" data-design-text-variable-set="LOCAL_FILE"/);
  assert.equal((markup.match(/data-icon="library"/g) || []).length, 3);
});
