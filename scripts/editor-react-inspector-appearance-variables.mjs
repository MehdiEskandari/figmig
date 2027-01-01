import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createInspectorAppearanceFixture, materializeInspectorAppearanceRecords } from './editor-react-inspector-appearance-capture.mjs';
import { appearanceVariableBindingForProperty } from '../apps/viewer_app/inspector/appearance-variable-binding-utils.js';
import { decodedCornerRadiiValues } from '../apps/viewer_app/viewer-app/corner-smoothing-geometry.js';

export const APPEARANCE_VARIABLES_NAME = 'Inspector Appearance variable migration fixture';
export const APPEARANCE_VARIABLES_MARKER = 'editor-inspector-appearance-variables-v1';
export const APPEARANCE_VARIABLES_PAGE = 'appearance-variable-page';
export const APPEARANCE_VARIABLES_COLLECTION = 'appearance-variable-collection';
export const APPEARANCE_VARIABLES_COMPACT = 'appearance-variable-compact';
export const APPEARANCE_VARIABLES_WIDE = 'appearance-variable-wide';
export const APPEARANCE_VARIABLES_UNCAPTURED = Object.freeze([
  'External libraries, publishing, account services and variable creation/source-editor workflows',
  'Definition deletion, alias cycles and record/actor/permission replacement during an open picker',
  'Mixed selection binding and every collection/scope/property permutation',
  'Native picker previews retain first stored labels; binding commands alone resolve active-mode aliases',
]);
const SESSION = 'figmig:editor-inspector-appearance-variables:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const color = value => [{ type: 'SOLID', color: value, opacity: 1, visible: true }];
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const binding = (field, aliasId, resolvedType = 'FLOAT') => ({ field, value: { type: 'ALIAS', resolvedType, aliasId } });
const modes = [APPEARANCE_VARIABLES_COMPACT, APPEARANCE_VARIABLES_WIDE];

/** A separate private manifest preserves every base record and adds a page of
 * real native variable definitions. No API-backed library or live document is
 * fabricated. Authored scalars already match their page/explicit active mode. */
export function createInspectorAppearanceVariablesFixture() {
  const fixture = createInspectorAppearanceFixture(), nodes = [];
  const add = (id, parentId, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({ id, name: id, parentId, pageId: APPEARANCE_VARIABLES_PAGE, type: 'RECTANGLE', kind: 'RECTANGLE',
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay), visible: true, opacity: 1, rotation: 0,
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      parentPosition: `idx:${String(nodes.filter(node => node.parentId === parentId).length).padStart(8, '0')}`,
      fills: color('#68A0C8'), cornerRadius: 4, ...extra });
  };
  add('appearance-variable-bind', APPEARANCE_VARIABLES_PAGE, 30, 30, 110, 75);
  add('appearance-variable-bound', APPEARANCE_VARIABLES_PAGE, 190, 30, 110, 75, {
    visible: false, variableBindings: [binding('VISIBLE', 'appearance-boolean-alias', 'BOOLEAN')] });
  add('appearance-variable-numeric', APPEARANCE_VARIABLES_PAGE, 350, 30, 110, 75, {
    opacity: 0.8, cornerRadius: 12.5,
    variableBindings: [binding('OPACITY', 'appearance-opacity'), binding('CORNER_RADIUS', 'appearance-radius')] });
  const auto = { type: 'FRAME', kind: 'FRAME', layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    itemSpacing: 16, paddingLeft: 20, paddingRight: 20, paddingTop: 20, paddingBottom: 20, fills: color('#353B48') };
  add('appearance-variable-layout', APPEARANCE_VARIABLES_PAGE, 30, 200, 240, 120, { ...auto,
    variableModeBySet: [{ setId: APPEARANCE_VARIABLES_COLLECTION, modeId: APPEARANCE_VARIABLES_COMPACT }],
    variableBindings: [binding('WIDTH', 'appearance-width-alias'), binding('STACK_SPACING', 'appearance-gap')] });
  add('appearance-variable-layout-a', 'appearance-variable-layout', 20, 20, 80, 60, {
    layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  fixture.nodes.push(...nodes);
  fixture.pages.push({ id: APPEARANCE_VARIABLES_PAGE, name: 'Appearance variables', sort_index: 1, nodeCount: nodes.length,
    topLevelIds: nodes.filter(node => node.parentId === APPEARANCE_VARIABLES_PAGE).map(node => node.id),
    bounds: { x: 0, y: 0, w: 600, h: 440 },
    variableModeBySet: [{ setId: APPEARANCE_VARIABLES_COLLECTION, modeId: APPEARANCE_VARIABLES_WIDE }] });
  fixture.figmigEditorState.localObjects.push({
    id: 'appearance-variable-layout-local', pageId: APPEARANCE_VARIABLES_PAGE, parentId: 'appearance-variable-layout', parentOwner: 'document',
    kind: 'rectangle', type: 'RECTANGLE', label: 'Variable layout local child', x: 146, y: 220, width: 100, height: 60,
    sort_index: 1, parentPosition: 'idx:00000001', rotation: 0, visible: true, opacity: 1,
    layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    fill: '#85C899', fills: color('#85C899'), stroke: 'none', strokes: [], strokeWeight: 0, strokeAlign: 'INSIDE', cornerRadius: 4,
  });
  fixture.variableCollections = [{ id: APPEARANCE_VARIABLES_COLLECTION, name: 'Appearance acceptance',
    defaultModeId: APPEARANCE_VARIABLES_COMPACT, isPublishable: true,
    modes: [{ id: APPEARANCE_VARIABLES_COMPACT, name: 'Compact' }, { id: APPEARANCE_VARIABLES_WIDE, name: 'Wide' }] }];
  const variable = (id, name, resolvedType, compact, wide, scopes = []) => ({ id, name, resolvedType, scopes,
    collectionId: APPEARANCE_VARIABLES_COLLECTION, isPublishable: true,
    values: modes.map((modeId, index) => ({ modeId, value: resolvedType === 'BOOLEAN'
      ? { boolValue: index ? wide : compact } : { numberValue: index ? wide : compact } })) });
  const alias = (id, name, target, resolvedType, scopes = []) => ({ id, name, resolvedType, scopes,
    collectionId: APPEARANCE_VARIABLES_COLLECTION, isPublishable: true,
    values: modes.map(modeId => ({ modeId, value: { type: 'ALIAS', resolvedType, aliasId: target } })) });
  fixture.variables = [
    variable('appearance-boolean', 'Visibility/Visible value', 'BOOLEAN', true, false),
    alias('appearance-boolean-alias', 'Visibility/Visible alias', 'appearance-boolean', 'BOOLEAN'),
    { ...variable('appearance-boolean-deleted', 'Visibility/Unavailable Boolean', 'BOOLEAN', false, false), isSoftDeleted: true },
    variable('appearance-opacity', 'Appearance/Opacity', 'FLOAT', 0.35, 0.8, ['OPACITY']),
    variable('appearance-radius', 'Appearance/Radius', 'FLOAT', 4.5, 12.5, ['CORNER_RADIUS']),
    variable('appearance-width', 'Layout/Width', 'FLOAT', 240, 360, ['WIDTH_HEIGHT']),
    alias('appearance-width-alias', 'Layout/Width alias', 'appearance-width', 'FLOAT', ['WIDTH_HEIGHT']),
    variable('appearance-gap', 'Layout/Gap', 'FLOAT', 16, 28, ['GAP']),
  ];
  fixture.sourceFile = APPEARANCE_VARIABLES_NAME;
  fixture.meta = { ...fixture.meta, file_name: APPEARANCE_VARIABLES_NAME, migration_fixture: APPEARANCE_VARIABLES_MARKER };
  fixture.figmigEditorState.fileName = APPEARANCE_VARIABLES_NAME;
  return fixture;
}

export function inspectorAppearanceVariablesUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.equal(url.username, '');assert.equal(url.password, '');assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);assert.equal(url.searchParams.getAll('manifest').length, 1);
  assert.ok(['/fixture.json', '/inspector-appearance-variables-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'])
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  return url;
}

export async function assertInspectorAppearanceVariablesFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_VARIABLES === '1'
    || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-appearance-variables', 'Enable private Appearance variable capture explicitly');
  const url = inspectorAppearanceVariablesUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);assert.ok(response.ok());
  const fixture = await response.json();
  assert.deepEqual(fixture, createInspectorAppearanceVariablesFixture(), 'Only this exact private variable manifest authorizes storage replacement');
  return { url, fixture };
}

export async function captureInspectorAppearanceVariables({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertInspectorAppearanceVariablesFixture(page), originalUrl = url.href;
  const manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  let phase = 'setup', failure;
  const root = page.locator('[data-design-section="appearance"]'), row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const picker = page.locator('.design-text-variable-picker[role="dialog"]');
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) throw Error('Appearance variable fixture bootstrap failed');
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime && viewport
        && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { phase = name;await settle();await shot(name); };
  const select = async id => { await row(id).locator('.layer-name').click();await settle();assert.equal(await row(id).getAttribute('aria-selected'), 'true'); };
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    })).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, APPEARANCE_VARIABLES_NAME);
  const records = async () => materializeInspectorAppearanceRecords(fixture, await scene());
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000;let value;
    do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 6500)}`);
  };
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle();
  };
  const equals = (expected, label) => eventually(records, actual => isDeepStrictEqual(actual, expected), label);
  const roundTrip = async (name, invoke, accept) => {
    phase = name;const before = await records();await invoke();await settle();
    const after = await eventually(records, value => accept(value, before), `${name}: persisted native record`);
    assert.notDeepEqual(after, before);await capture(name);
    await history(false);await equals(before, `${name}: one Undo restores complete records`);
    await history(true);await equals(after, `${name}: one Redo restores complete records`);
    await history(false);await equals(before, `${name}: cleanup Undo`);return after;
  };
  const openPicker = async () => { await root.getByRole('checkbox').click({ button: 'right' });await picker.waitFor();await settle(); };
  const closePicker = async () => { await picker.getByRole('button', { name: 'Close', exact: true }).click();await picker.waitFor({ state: 'hidden' });await settle(); };
  const variable = name => picker.getByRole('option', { name, exact: true });
  const selectMode = async (name, fromHeader = false) => {
    if (fromHeader) {
      await root.getByRole('button', { name: 'Apply variable mode', exact: true }).click();await settle();
      await page.locator('.design-appearance-variable-mode-collection').filter({ hasText: 'Appearance acceptance' }).hover();
      const menu = page.locator('.design-appearance-variable-mode-main-select-menu');await menu.waitFor();
      await menu.getByRole('menuitemcheckbox', { name, exact: true }).click();
    } else {
      await root.locator('.design-appearance-variable-mode-select').click();
      const menu = page.getByRole('listbox', { name: 'Appearance acceptance modes', exact: true });await menu.waitFor();
      await menu.getByRole('option', { name, exact: true }).click();
    }
    await page.locator('.design-appearance-variable-mode-select-menu').waitFor({ state: 'hidden' });await settle();
  };
  const bound = (node, property) => appearanceVariableBindingForProperty(node, property)?.aliasId || null;
  const explicit = node => (node?.variableModeBySet || []).find(entry => entry.setId === APPEARANCE_VARIABLES_COLLECTION)?.modeId || null;
  const local = value => value.locals.find(record => record.id === 'appearance-variable-layout-local');
  try {
    await page.goto(manifestUrl);
    await page.evaluate(({ key, marker }) => { localStorage.clear();sessionStorage.clear();sessionStorage.setItem(key, marker); },
      { key: SESSION, marker: APPEARANCE_VARIABLES_MARKER });
    const next = new URL(url);next.hash = `page=${APPEARANCE_VARIABLES_PAGE}`;next.searchParams.delete('restore-local-scene');
    await page.goto(next.href);await settle();await select('appearance-variable-bind');
    if (expectReact) assert.equal(await root.getAttribute('data-inspector-appearance'), 'react');
    const pristine = await records();await openPicker();
    assert.equal(await picker.locator('.design-text-variable-row').count(), 2, 'only the two live Boolean definitions are eligible');
    assert.equal(await variable('Visible value').locator('.design-text-variable-row-value').textContent(), 'True', 'stored native preview, distinct from active Wide=false');
    assert.equal(await variable('Visible alias').locator('.design-text-variable-row-value').textContent(), '');
    await capture('appearance-variables-boolean-catalog');
    const search = picker.getByPlaceholder('Search', { exact: true });await search.fill('no such variable');await settle();
    assert.equal(await picker.locator('.design-text-variable-row').count(), 0);await capture('appearance-variables-empty-search');
    await search.fill('Visible alias');await settle();assert.equal(await picker.locator('.design-text-variable-row').count(), 1);
    await capture('appearance-variables-alias-search');await search.fill('');await settle();
    await picker.getByRole('combobox', { name: 'Variable set', exact: true }).click();
    await picker.getByRole('listbox', { name: 'Variable set options', exact: true }).getByRole('option', { name: 'Created in this file', exact: true }).click();
    await settle();assert.equal(await picker.locator('.design-text-variable-row').count(), 2);
    await capture('appearance-variables-local-source');await closePicker();await equals(pristine, 'Picker search/source/cancel is record-free');
    checks.push('Appearance Boolean catalog filters deleted/numeric definitions and preserves native stored labels, alias search and empty/cancel without record mutation');

    await roundTrip('appearance-variables-bind-alias', async () => { await openPicker();await variable('Visible alias').click();await picker.waitFor({ state: 'hidden' }); },
      value => bound(value.documents.get('appearance-variable-bind'), 'visibility') === 'appearance-boolean-alias'
        && value.documents.get('appearance-variable-bind').visible === false);
    checks.push('Real Visibility binding stores the selected Boolean alias and resolves inherited Wide=false through one complete-record Undo/Redo');

    await select('appearance-variable-bound');
    await roundTrip('appearance-variables-detach-visibility', async () => {
      await openPicker();assert.equal(await variable('Visible alias').getAttribute('aria-selected'), 'true');
      await capture('appearance-variables-bound-alias');await picker.getByRole('button', { name: 'Detach variable', exact: true }).click();
      await picker.waitFor({ state: 'hidden' });
    }, value => !bound(value.documents.get('appearance-variable-bound'), 'visibility')
      && value.documents.get('appearance-variable-bound').visible === false);
    await roundTrip('appearance-variables-bound-toggle', () => root.getByRole('checkbox').click(),
      value => !bound(value.documents.get('appearance-variable-bound'), 'visibility')
        && value.documents.get('appearance-variable-bound').visible === true);
    checks.push('Detach retains the active Boolean value; bound Visibility click detaches and toggles, each with complete-record history');

    await select('appearance-variable-numeric');await capture('appearance-variables-numeric-bound');
    for (const [property, classSuffix, label, expected] of [['opacity', 'opacity', 'Opacity', '80%'], ['cornerRadius', 'corner-radius', 'Corner radius', '12.5']]) {
      await roundTrip(`appearance-variables-detach-${property}`, async () => {
        const boundField = root.locator(`.design-appearance-field--${classSuffix}`);
        await boundField.hover();
        await boundField.getByRole('button', { name: 'Detach variable', exact: true }).click();await settle();
        assert.equal(await root.getByRole('textbox', { name: label, exact: true }).inputValue(), expected);
      }, value => {
        const node = value.documents.get('appearance-variable-numeric');
        return !bound(node, property) && (property === 'opacity'
          ? node.opacity === 0.8 && bound(node, 'cornerRadius') === 'appearance-radius'
          : Object.values(decodedCornerRadiiValues(node)).every(value => value === 12.5) && bound(node, 'opacity') === 'appearance-opacity');
      });
    }
    checks.push('Opacity and corner detach resolve active-mode fractional values and preserve the other binding through one Undo/Redo');

    await select('appearance-variable-bound');
    await roundTrip('appearance-variables-header-mode', async () => {
      await selectMode('Compact', true);
      assert.equal(await root.getByRole('checkbox').getAttribute('aria-checked'), 'false', 'Compact resolves the Boolean alias to visible=true in the actual Inspector');
    },
      value => explicit(value.documents.get('appearance-variable-bound')) === APPEARANCE_VARIABLES_COMPACT
        && bound(value.documents.get('appearance-variable-bound'), 'visibility') === 'appearance-boolean-alias');
    checks.push('Apply variable mode opens the actual nested collection menu and persists an override without replacing the Boolean alias');

    await select('appearance-variable-layout');await capture('appearance-variables-explicit-compact');
    await roundTrip('appearance-variables-mode-reflow', () => selectMode('Wide'), (value, before) => {
      const node = value.documents.get('appearance-variable-layout');
      return explicit(node) === APPEARANCE_VARIABLES_WIDE && node.width === 360 && node.itemSpacing === 28
        && local(value)?.x === local(before)?.x + 12 && bound(node, 'opacity') === null;
    });
    await roundTrip('appearance-variables-inherit-reflow', () => root.getByRole('button', { name: 'Remove', exact: true }).click(), (value, before) => {
      const node = value.documents.get('appearance-variable-layout');
      return !explicit(node) && node.width === 360 && node.itemSpacing === 28 && local(value)?.x === local(before)?.x + 12;
    });
    checks.push('Explicit Wide and Remove→inherited Wide both reflow the real document frame/local child with one atomic complete-record Undo/Redo');

    phase = 'appearance-variables-reload';await selectMode('Wide');
    const persisted = await eventually(records, value => explicit(value.documents.get('appearance-variable-layout')) === APPEARANCE_VARIABLES_WIDE
      && value.documents.get('appearance-variable-layout').width === 360, 'Mode/reflow before reload');
    await page.reload();await settle();await select('appearance-variable-layout');
    await equals(persisted, 'Actual reload retains complete binding/mode and mixed geometry records');
    assert.equal((await root.locator('.design-appearance-variable-mode-select').textContent()).trim(), 'Wide');await capture('appearance-variables-reload');
    checks.push('Actual reload preserves explicit modes, bindings and mixed document/local reflow records');
    console.info('Appearance variables remaining:', JSON.stringify(APPEARANCE_VARIABLES_UNCAPTURED));
  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 6500)}`, { cause: error });console.error(failure.message);
    try { console.error('Appearance variable evidence', JSON.stringify({ phase, url: page.url(), scene: await scene() }).slice(0, 10000));await shot('appearance-variables-failure'); } catch {}
  } finally {
    const errors = [], clean = async (label, run) => { try { await run(); } catch (error) {
      const failure = new Error(`[${label}] ${String(error?.stack || error).slice(0, 2500)}`, { cause: error });errors.push(failure);console.error(failure.message);
    } };
    await clean('pointer release', () => page.mouse.up());
    await clean('inert manifest navigation', () => page.goto(manifestUrl));
    await clean('restore storage', () => page.evaluate(({ local, session }) => {
      localStorage.clear();sessionStorage.clear();for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, saved));
    await clean('restore URL', async () => { await page.goto(originalUrl);await settle(); });
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), 'Appearance variable fixture cleanup failed');
  }
  if (failure) throw failure;
  checks.push('Private Appearance variable capture restored storage and URL after inert navigation; only visible UI commands and read-only record evidence were used');
}
