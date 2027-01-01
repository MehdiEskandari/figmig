import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {
  mergePersistedLocalVariableDefinitionState,
  normalizeVariableDefinitionState,
} from '../apps/viewer_app/data/variable-lifecycle.js';

export const INSPECTOR_LAYOUT_EXTENDED_MARKER = 'editor-inspector-layout-extended-v1';
export const INSPECTOR_LAYOUT_EXTENDED_PAGE = 'layout-extended-page';
export const INSPECTOR_LAYOUT_EXTENDED_COLLECTION = 'layout-extended-collection';
export const INSPECTOR_LAYOUT_EXTENDED_UNCAPTURED = Object.freeze([
  'Existing constraints on inactive plain frames: native Layout omits those rows; this helper exercises the reachable active Auto Layout inputs',
  'Changing an explicit variable mode through the separate Appearance/Variables UI',
  'External variable libraries, publishing, remote definitions and live account services',
  'Variable alias cycles, deletion and permission changes during an open picker',
  'Cross-scope cancellation is covered separately by the mounted Layout lifecycle helper',
]);
const BASE_NAME = 'Inspector Layout migration fixture';
const BASE_MARKER = 'editor-inspector-layout-v1';
const COMPACT = 'layout-extended-compact', WIDE = 'layout-extended-wide';
const color = value => [{ type: 'SOLID', color: value, opacity: 1, visible: true }];
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const binding = (field, aliasId) => ({ field, value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId } });

/** Append an isolated page. Never normalize or rewrite an existing fixture record. */
export function extendInspectorLayoutFixture(base) {
  assert.equal(base?.sourceFile, BASE_NAME);
  assert.equal(base.meta?.migration_fixture, BASE_MARKER);
  assert.equal(base.pages.length, 2, 'Apply the extension once to the original two-page fixture');
  assert.ok(!base.pages.some(page => page.id === INSPECTOR_LAYOUT_EXTENDED_PAGE));
  const fixture = structuredClone(base), nodes = [];
  const add = (id, parentId, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({ id, name: id, parentId, pageId: INSPECTOR_LAYOUT_EXTENDED_PAGE,
      type: 'FRAME', kind: 'FRAME', visible: true, opacity: 1, rotation: 0,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: color('#353B48'), clipsContent: false, ...extra });
  };
  const auto = { layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    itemSpacing: 16, paddingLeft: 20, paddingRight: 20, paddingTop: 20, paddingBottom: 20 };
  const child = { type: 'RECTANGLE', kind: 'RECTANGLE', fills: color('#68A0C8'),
    layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' };
  add('layout-extended-auto', INSPECTOR_LAYOUT_EXTENDED_PAGE, 30, 30, 350, 180, auto);
  add('layout-extended-auto-a', 'layout-extended-auto', 20, 20, 80, 60, child);
  add('layout-extended-auto-b', 'layout-extended-auto', 116, 20, 100, 70, child);
  add('layout-extended-inherited-wide', INSPECTOR_LAYOUT_EXTENDED_PAGE, 420, 30, 360, 180, {
    ...auto, paddingLeft: 32, paddingRight: 32, itemSpacing: 28,
    variableBindings: [binding('WIDTH', 'layout-extended-width-alias'),
      binding('STACK_PADDING_LEFT', 'layout-extended-padding'), binding('STACK_PADDING_RIGHT', 'layout-extended-padding'),
      binding('STACK_SPACING', 'layout-extended-gap')] });
  add('layout-extended-wide-a', 'layout-extended-inherited-wide', 32, 20, 80, 60, child);
  add('layout-extended-wide-b', 'layout-extended-inherited-wide', 140, 20, 100, 70, child);
  add('layout-extended-bind', INSPECTOR_LAYOUT_EXTENDED_PAGE, 30, 250, 260, 120);
  add('layout-extended-mode-parent', INSPECTOR_LAYOUT_EXTENDED_PAGE, 420, 250, 360, 210, {
    variableModeBySet: [{ setId: INSPECTOR_LAYOUT_EXTENDED_COLLECTION, modeId: COMPACT }] });
  add('layout-extended-inherited-compact', 'layout-extended-mode-parent', 20, 20, 240, 130, {
    fills: color('#52687D'), variableBindings: [binding('WIDTH', 'layout-extended-width-alias')] });
  add('layout-extended-constraints', INSPECTOR_LAYOUT_EXTENDED_PAGE, 30, 460, 350, 170, {
    // Native plain-frame Layout omits existing constraint rows. Keep this
    // acceptance on the actual active Auto Layout route that exposes them.
    ...auto, minWidth: 240, maxWidth: 480, minHeight: 100, maxHeight: 320 });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  fixture.nodes.push(...nodes);
  fixture.pages.push({ id: INSPECTOR_LAYOUT_EXTENDED_PAGE, name: 'Layout extended', sort_index: 2,
    nodeCount: nodes.length, topLevelIds: nodes.filter(node => node.parentId === INSPECTOR_LAYOUT_EXTENDED_PAGE).map(node => node.id),
    bounds: { x: 0, y: 0, w: 820, h: 700 },
    variableModeBySet: [{ setId: INSPECTOR_LAYOUT_EXTENDED_COLLECTION, modeId: WIDE }] });
  fixture.variableCollections = [...fixture.variableCollections || [], {
    id: INSPECTOR_LAYOUT_EXTENDED_COLLECTION, name: 'Layout acceptance', defaultModeId: COMPACT,
    modes: [{ id: COMPACT, name: 'Compact' }, { id: WIDE, name: 'Wide' }], isPublishable: true,
  }];
  const number = (id, name, compact, wide, scopes) => ({ id, name, collectionId: INSPECTOR_LAYOUT_EXTENDED_COLLECTION,
    resolvedType: 'FLOAT', isPublishable: true, scopes,
    values: [{ modeId: COMPACT, value: { numberValue: compact } }, { modeId: WIDE, value: { numberValue: wide } }] });
  fixture.variables = [...fixture.variables || [],
    number('layout-extended-size', 'Size', 240, 360, ['WIDTH_HEIGHT']),
    { id: 'layout-extended-width-alias', name: 'Width alias', collectionId: INSPECTOR_LAYOUT_EXTENDED_COLLECTION,
      resolvedType: 'FLOAT', isPublishable: true, scopes: ['WIDTH_HEIGHT'],
      values: [COMPACT, WIDE].map(modeId => ({ modeId, value: { type: 'ALIAS', aliasId: 'layout-extended-size', resolvedType: 'FLOAT' } })) },
    number('layout-extended-padding', 'Padding', 24, 32, ['GAP']),
    number('layout-extended-gap', 'Gap', 16, 28, ['GAP']),
    { ...number('layout-extended-deleted', 'Unavailable size', 42, 84, ['WIDTH_HEIGHT']), isSoftDeleted: true },
    { id: 'layout-extended-string', name: 'Text only', collectionId: INSPECTOR_LAYOUT_EXTENDED_COLLECTION,
      resolvedType: 'STRING', values: [COMPACT, WIDE].map(modeId => ({ modeId, value: { stringValue: 'Not a number' } })) },
  ];
  fixture.meta.inspector_layout_extended = INSPECTOR_LAYOUT_EXTENDED_MARKER;
  return fixture;
}

export function inspectorLayoutExtendedUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Extended Layout must use private loopback');
  assert.equal(url.pathname, '/design/');assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/inspector-layout-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode']) {
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  }
  return url;
}

export async function assertInspectorLayoutExtendedFixture(page) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED, '1', 'Enable the extended fixture explicitly');
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE === '1'
    || ['inspector-layout', 'inspector-layout-extended'].includes(process.env.FIGMIG_EDITOR_FOCUS_CHECK),
  'Enable private Layout capture/focus');
  const url = inspectorLayoutExtendedUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok());const fixture = await response.json();
  assert.equal(fixture.sourceFile, BASE_NAME);assert.equal(fixture.meta?.migration_fixture, BASE_MARKER);
  assert.equal(fixture.meta.inspector_layout_extended, INSPECTOR_LAYOUT_EXTENDED_MARKER);
  assert.ok(fixture.pages.some(page => page.id === INSPECTOR_LAYOUT_EXTENDED_PAGE));
  assert.ok(fixture.nodes.some(node => node.id === 'layout-extended-bind' && node.pageId === INSPECTOR_LAYOUT_EXTENDED_PAGE));
  return fixture;
}

export function inspectorLayoutExtendedVariableState(fixture, scene) {
  const initial = normalizeVariableDefinitionState({ collections: fixture.variableCollections, variables: fixture.variables });
  return scene?.variableState ? mergePersistedLocalVariableDefinitionState(initial, scene.variableState) : initial;
}

const alias = (node, field) => node?.variableBindings?.find(binding => binding.field === field)?.value?.aliasId || null;
const documentValue = (records, id, field) => records.documents.get(id)?.[field];

/** UI-only acceptance, invoked inside the parent fixture's inert-page storage
 * transaction. Fixture validation/tests do not mean these browser cases ran.
 * Definition creation and binding intentionally have two native history steps. */
export async function checkInspectorLayoutExtended({ page, checks, root, select, edit, editInput, sizing,
  roundTrip, capture, records, restoreRecords, history, settle }) {
  const fixture = await assertInspectorLayoutExtendedFixture(page), beforeRun = await records();
  const returnPage = await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().pageId);
  await page.locator(`[data-page-id="${INSPECTOR_LAYOUT_EXTENDED_PAGE}"]`).click();await settle();
  await select('layout-extended-inherited-wide');
  const react = await root.getAttribute('data-inspector-layout') === 'react';
  const carrier = property => root.locator(react ? `[data-inspector-layout-field="${property}"]` : `.design-field[data-design-property="${property}"]`);
  const variables = page.locator('.design-layout-dimension-variable-menu[role="dialog"]');
  const option = id => variables.locator(react ? `[data-layout-variable-option="${id}"]`
    : `[data-design-action="set-layout-dimension-variable"][data-design-value="${id}"]`);
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    })).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, BASE_NAME);
  const definitions = async () => inspectorLayoutExtendedVariableState(fixture, await scene());
  const until = async (read, accept, message) => {
    const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${message}: ${JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 6000)}`);
  };
  const openVariables = async property => {
    await carrier(property).hover();
    const direct = carrier(property).locator('button[aria-haspopup="dialog"]');
    if (await direct.count()) {
      await direct.click();
    } else if (property === 'itemSpacing') {
      // Both owners expose the unbound gap picker through its spacing menu.
      await carrier(property).locator('.design-layout-persistent-menu-trigger').click();
      await page.locator('.design-layout-spacing-menu').getByRole('option', { name: 'Apply variable…', exact: true }).click();
    } else {
      // Native unbound paired padding has no picker entrance. The replacement
      // implements its explicit select-all '=' keyboard interaction.
      assert.ok(react && property === 'horizontal', `No audited variable entrance for ${property}`);
      const input = carrier(property).locator('input.design-inline-editor');
      await input.click();await input.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+a`);await input.press('=');
    }
    await variables.waitFor();await settle();
    assert.equal(await variables.count(), 1);
    await variables.getByRole('textbox', { name: 'Search', exact: true }).fill('');await settle();
  };
  const bind = async (property, id) => { await openVariables(property);await option(id).click();await settle(); };
  const detach = async property => {
    // Shared retained CSS uses display:none until the actual input carrier
    // is hovered or focused; role lookup must follow the real reveal gesture.
    await carrier(property).locator('.design-input').hover();
    await carrier(property).getByRole('button', { name: 'Detach variable', exact: true }).click();
    await settle();
  };
  const pairedPadding = async () => {
    if (!await carrier('horizontal').isVisible()) {
      await root.getByRole(react ? 'checkbox' : 'button', { name: 'Individual padding', exact: true }).click();await settle();
    }
  };
  const closeVariables = async () => { await variables.getByRole('button', { name: 'Close', exact: true }).click();await settle(); };
  const initialDefinitions = await definitions();

  await select('layout-extended-inherited-wide');await pairedPadding();
  assert.equal((await carrier('width').innerText()).includes('360'), true);
  assert.equal((await carrier('horizontal').innerText()).includes('32'), true);
  assert.equal((await carrier('itemSpacing').innerText()).includes('28'), true);
  await capture('layout-extended-inherited-wide');
  const parentRow = page.locator('#sidebar-panel .layer-row[data-node-id="layout-extended-mode-parent"]');
  if (await parentRow.getAttribute('aria-expanded') !== 'true') await parentRow.locator('[data-toggle-id]').click();
  await settle();await select('layout-extended-inherited-compact');
  assert.equal((await carrier('width').innerText()).includes('240'), true);
  await capture('layout-extended-inherited-compact');
  await restoreRecords(beforeRun, 'Reading inherited modes cannot author explicit mode overrides or mutate records');
  checks.push('Page Wide mode and nearer Compact ancestor resolve the same width alias differently; inherited padding/gap labels match native values without writing child overrides');

  await select('layout-extended-bind');await openVariables('width');
  assert.equal(await option('layout-extended-width-alias').isVisible(), true);
  assert.equal(await option('layout-extended-gap').count(), 0);
  assert.equal(await option('layout-extended-deleted').count(), 0);
  assert.equal(await option('layout-extended-string').count(), 0);
  await variables.getByRole('textbox', { name: 'Search', exact: true }).fill('Width alias');await settle();
  assert.equal(await variables.getByRole('option').count(), 1);
  assert.equal((await option('layout-extended-width-alias').innerText()).includes('360'), true);
  const search = variables.getByRole('textbox', { name: 'Search', exact: true });
  for (const key of ['ArrowDown', 'ArrowUp', 'End', 'Home']) {
    await search.press(key);await settle();
    assert.equal(await search.evaluate(element => document.activeElement === element), true,
      `${key} keeps typing focus in variable search`);
    assert.equal(await option('layout-extended-width-alias').evaluate(element => element.classList.contains('is-keyboard-highlighted')), true,
      `${key} retains the only filtered result highlight`);
  }
  await restoreRecords(beforeRun, 'Variable search and keyboard highlighting cannot change document/local records');
  await capture('layout-extended-variable-search');await closeVariables();
  await roundTrip('layout-extended-width-binding', async () => {
    await openVariables('width');await search.fill('Width alias');await settle();
    assert.equal(await option('layout-extended-width-alias').evaluate(element => element.classList.contains('is-keyboard-highlighted')), true,
      'Typing highlights the first filtered variable before Enter');
    await search.press('Enter');await settle();
    assert.equal(await variables.count(), 0, 'Enter binds and closes its variable picker');
  }, after => alias(after.documents.get('layout-extended-bind'), 'WIDTH') === 'layout-extended-width-alias'
      && documentValue(after, 'layout-extended-bind', 'width') === 360);
  checks.push('The real Width variable picker filters scope/type/deleted definitions, keeps search focus during Arrow/Home/End highlighting and binds the inherited alias with Enter and one complete-record Undo/Redo');

  await select('layout-extended-auto');await pairedPadding();
  await roundTrip('layout-extended-gap-binding', () => bind('itemSpacing', 'layout-extended-gap'), after =>
    alias(after.documents.get('layout-extended-auto'), 'STACK_SPACING') === 'layout-extended-gap'
      && documentValue(after, 'layout-extended-auto', 'itemSpacing') === 28
      && documentValue(after, 'layout-extended-auto-b', 'x') === 158);
  if (react) {
    await roundTrip('layout-extended-padding-binding', () => bind('horizontal', 'layout-extended-padding'), after =>
      ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT'].every(field => alias(after.documents.get('layout-extended-auto'), field) === 'layout-extended-padding')
        && documentValue(after, 'layout-extended-auto', 'paddingLeft') === 32
        && documentValue(after, 'layout-extended-auto', 'paddingRight') === 32
        && documentValue(after, 'layout-extended-auto-a', 'x') === 62);
  }
  await select('layout-extended-inherited-wide');await pairedPadding();
  await roundTrip('layout-extended-padding-rebinding', () => bind('horizontal', 'layout-extended-gap'), after =>
    ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT'].every(field => alias(after.documents.get('layout-extended-inherited-wide'), field) === 'layout-extended-gap')
      && documentValue(after, 'layout-extended-inherited-wide', 'paddingLeft') === 28
      && documentValue(after, 'layout-extended-inherited-wide', 'paddingRight') === 28
      && documentValue(after, 'layout-extended-wide-a', 'x') === 448);
  checks.push(react
    ? 'Gap binding, select-all = on unbound paired padding, and bound-pair rebinding resolve inherited values, reflow children and each own one complete-record history step'
    : 'Gap binding and bound-pair rebinding resolve inherited values, reflow children and each own one complete-record history step; NATIVE-UNAVAILABLE: unbound paired-padding picker has no native entrance');

  await select('layout-extended-inherited-wide');await pairedPadding();
  await roundTrip('layout-extended-width-detach', () => detach('width'), after =>
    !alias(after.documents.get('layout-extended-inherited-wide'), 'WIDTH')
      && documentValue(after, 'layout-extended-inherited-wide', 'width') === 360
      && alias(after.documents.get('layout-extended-inherited-wide'), 'STACK_SPACING') === 'layout-extended-gap');
  await roundTrip('layout-extended-padding-detach', () => detach('horizontal'), after =>
    ['STACK_PADDING_LEFT', 'STACK_PADDING_RIGHT'].every(field => !alias(after.documents.get('layout-extended-inherited-wide'), field))
      && documentValue(after, 'layout-extended-inherited-wide', 'paddingLeft') === 32
      && documentValue(after, 'layout-extended-inherited-wide', 'paddingRight') === 32
      && alias(after.documents.get('layout-extended-inherited-wide'), 'WIDTH') === 'layout-extended-width-alias');
  checks.push('Width and paired-padding detach preserve resolved geometry and unrelated aliases, with exact full-record Undo/Redo');

  await select('layout-extended-constraints');
  for (const [property, label, value] of [['minWidth', 'Min width', 260], ['maxWidth', 'Max width', 460],
    ['minHeight', 'Min height', 120], ['maxHeight', 'Max height', 300]]) {
    await roundTrip(`layout-extended-${property}`, () => editInput(label, value), after =>
      documentValue(after, 'layout-extended-constraints', property) === value
        && documentValue(after, 'layout-extended-constraints', 'width') === 350
        && documentValue(after, 'layout-extended-constraints', 'height') === 170);
  }
  checks.push('All four existing min/max inputs on active Auto Layout commit current values without resizing an already-valid fixed frame, one complete-record Undo/Redo each');

  await select('layout-extended-auto');
  await roundTrip('layout-extended-hug-width', () => sizing('width', 'Hug contents'), after =>
    documentValue(after, 'layout-extended-auto', 'layoutSizingHorizontal') === 'HUG'
      && documentValue(after, 'layout-extended-auto', 'width') === 236);
  await roundTrip('layout-extended-hug-height', () => sizing('height', 'Hug contents'), after =>
    documentValue(after, 'layout-extended-auto', 'layoutSizingVertical') === 'HUG'
      && documentValue(after, 'layout-extended-auto', 'height') === 110);
  await roundTrip('layout-extended-space-between', () => editInput('Horizontal gap between objects', 'Auto'), after =>
    documentValue(after, 'layout-extended-auto', 'primaryAxisAlignItems') === 'SPACE_BETWEEN'
      && documentValue(after, 'layout-extended-auto', 'width') === 350
      && documentValue(after, 'layout-extended-auto-a', 'x') === 50
      && documentValue(after, 'layout-extended-auto-b', 'x') === 260);
  checks.push('Container Hug width/height fit the authored children and Auto spacing moves the second child to the fixed trailing edge; each command has complete Undo/Redo');

  await select('layout-extended-bind');const beforeCreate = await records();
  await openVariables('width');await variables.getByRole('button', { name: 'New variable', exact: true }).click();
  const create = page.locator('[data-design-menu-popover="variable-binding-create"][role="dialog"]');
  await create.waitFor();await settle();
  assert.equal(await create.getByRole('combobox', { name: 'Collection', exact: true }).innerText(), 'Layout acceptance');
  await create.locator('[data-variable-binding-create-name]').fill('Layout acceptance created width');
  await create.locator('[data-variable-binding-create-value]').fill('72');
  await capture('layout-extended-create-variable');
  await create.getByRole('button', { name: 'Create variable', exact: true }).click();await settle();
  const afterDefinitions = await until(definitions, value => value.variables.some(variable => variable.name === 'Layout acceptance created width'), 'New definition persists');
  const created = afterDefinitions.variables.find(variable => variable.name === 'Layout acceptance created width');
  assert.equal(created.collectionId, INSPECTOR_LAYOUT_EXTENDED_COLLECTION);assert.equal(created.resolvedType, 'FLOAT');
  assert.deepEqual(created.scopes, ['WIDTH_HEIGHT']);
  assert.equal(created.values.length, 2);assert.ok(created.values.every(entry => entry.value.numberValue === 72));
  const afterCreate = await until(records, value => alias(value.documents.get('layout-extended-bind'), 'WIDTH') === created.id
    && documentValue(value, 'layout-extended-bind', 'width') === 72, 'Created definition binds to the original selected frame');
  await capture('layout-extended-created-binding');
  await history(false);await restoreRecords(beforeCreate, 'First Undo removes only the created variable binding');
  await until(definitions, value => isDeepStrictEqual(value, afterDefinitions), 'First Undo retains the created definition');
  await history(false);await until(definitions, value => isDeepStrictEqual(value, initialDefinitions), 'Second Undo restores the exact variable definitions');
  await restoreRecords(beforeCreate, 'Second Undo keeps original document/local records');
  await history(true);await until(definitions, value => isDeepStrictEqual(value, afterDefinitions), 'First Redo restores the same variable ID/mode values');
  await restoreRecords(beforeCreate, 'Definition Redo does not bind prematurely');
  await history(true);await restoreRecords(afterCreate, 'Second Redo restores the complete created binding');
  await history(false);await history(false);
  await restoreRecords(beforeRun, 'Extended suite cleanup restores every original document/local record');
  await until(definitions, value => isDeepStrictEqual(value, initialDefinitions), 'Extended suite cleanup restores exact variable definitions');
  checks.push('Real New variable dialog creates both mode values and binds its captured frame; two native history steps restore definition and binding independently in both directions');
  await page.locator(`[data-page-id="${returnPage}"]`).click();await settle();
}
