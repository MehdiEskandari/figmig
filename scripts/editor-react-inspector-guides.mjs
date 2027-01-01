import assert from 'node:assert/strict';
import { createInspectorExportFixture } from './editor-react-inspector-export.mjs';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { mergePersistedLocalVariableDefinitionState } from '../apps/viewer_app/data/variable-lifecycle.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

const NAME = 'Inspector Layout guides migration fixture';
const MARKER = 'editor-inspector-guides-migration-v9';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const guide = (type, extra = {}) => ({ pattern: type, type, alignment: 'STRETCH',
  sectionSize: 10, size: 10, count: 5, sectionCount: 5, gutterSize: 20, gutter: 20,
  margin: 16, offset: 16, visible: true, color: 'rgba(255, 0, 0, 0.12)',
  variableBindings: {}, privateGuideMetadata: { retained: type }, ...extra });

export function createInspectorGuidesFixture() {
  const fixture = createInspectorExportFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState.fileName = NAME;
  fixture.nodes.find(node => node.id === 'frame-a').layoutGrids = [guide('GRID'), guide('COLUMNS'), guide('ROWS', { visible: false })];
  fixture.nodes.find(node => node.id === 'frame-a').privateGuideOwner = { retained: ['record', 'history', 'reload'] };
  fixture.nodes.push({ id: 'locked-guides', type: 'FRAME', name: 'Locked guides', pageId: fixture.pages[0].id, parentId: fixture.pages[0].id,
    x: 800, y: 20, width: 240, height: 180, visible: true, locked: true, opacity: 1,
    absoluteTransform: { m00: 1, m01: 0, m02: 800, m10: 0, m11: 1, m12: 20 }, fills: [], strokes: [], effects: [],
    layoutGrids: [guide('GRID', { color: 'rgba(17, 34, 51, 0.24)' })], privateLockedGuide: { retained: true } });
  fixture.nodes.push({ id: 'local-style-grid-guides', key: 'local-style-grid-guides', version: 'local:1',
    type: 'ROUNDED_RECTANGLE', styleType: 'GRID', name: 'Guides / Columns', pageId: null, parentId: null,
    visible: true, locked: false, opacity: 1, fills: [], strokes: [], effects: [],
    layoutGrids: [guide('COLUMNS', { count: 8, sectionCount: 8, margin: 24, offset: 24 })],
    privateGuideStyle: { retained: true } });
  fixture.nodes.push({ id: 'local-style-guide-color', key: 'local-style-guide-color', version: 'local:1',
    type: 'ROUNDED_RECTANGLE', styleType: 'FILL', name: 'Guide Color / Sample', pageId: null, parentId: null,
    visible: true, locked: false, opacity: 1,
    fills: [{ type: 'SOLID', color: '#4682B4', opacity: .25, visible: true, blendMode: 'NORMAL' }], strokes: [], effects: [] });
  fixture.nodes.push({ id: 'array-guides', type: 'FRAME', name: 'Array Guide frame', pageId: fixture.pages[0].id, parentId: fixture.pages[0].id,
    x: 1120, y: 80, width: 260, height: 180, visible: true, locked: false, opacity: 1,
    absoluteTransform: { m00: 1, m01: 0, m02: 1120, m10: 0, m11: 1, m12: 80 }, fills: [], strokes: [], effects: [],
    layoutGrids: [guide('GRID', { variableBindings: [
      { field: 'SECTION_SIZE', aliasId: 'guides-size', value: { type: 'ALIAS', aliasId: 'guides-size' }, privateNumberBinding: { retained: true } },
      { field: 'COLOR', value: { type: 'ALIAS', aliasId: 'guide-color-variable' }, privateColorBinding: 9 },
      { field: 'FUTURE_GUIDE_FIELD', value: { numberValue: 123 }, privateFutureBinding: true }] })], privateArrayGuideOwner: { retained: true } });
  fixture.nodes.push({ ...structuredClone(fixture.nodes.find(node => node.id === 'array-guides')),
    id: 'mode-peer-guides', name: 'Guide mode peer', x: 1450,
    absoluteTransform: { m00: 1, m01: 0, m02: 1450, m10: 0, m11: 1, m12: 80 },
    variableModeBySet: [{ setId: 'guides-numbers', modeId: 'default' }] });
  fixture.variableCollections = [{ id: 'guides-numbers', name: 'Guide Numbers', defaultModeId: 'default',
    modes: [{ id: 'default', name: 'Default' }, { id: 'compact', name: 'Compact' }] }];
  fixture.variables = [{ id: 'guides-size', collectionId: 'guides-numbers', name: 'Grid / Size', resolvedType: 'FLOAT',
    values: [{ modeId: 'default', value: { numberValue: 12 } }, { modeId: 'compact', value: { numberValue: 8 } }] },
  { id: 'guides-margin', collectionId: 'guides-numbers', name: 'Spacing / Margin', resolvedType: 'FLOAT',
    values: [{ modeId: 'default', value: { numberValue: 24 } }, { modeId: 'compact', value: { numberValue: 16 } }] }];
  fixture.variableCollections.push({ id: 'guide-colors', name: 'Guide Colors', defaultModeId: 'light',
    modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] });
  fixture.variables.push({ id: 'guide-color-variable', collectionId: 'guide-colors', name: 'Guide Color / Bound', resolvedType: 'COLOR', scopes: ['ALL_SCOPES'],
    values: [{ modeId: 'light', value: { color: { r: 17 / 255, g: 34 / 255, b: 51 / 255, a: .7 } } },
      { modeId: 'dark', value: { color: { r: 119 / 255, g: 34 / 255, b: 68 / 255, a: .18 } } }] });
  fixture.pages[0].variableModeBySet = [{ setId: 'guides-numbers', modeId: 'compact' }];
  fixture.pages[0].variableModeBySet.push({ setId: 'guide-colors', modeId: 'dark' });
  const local = { ...fixture.figmigEditorState.localObjects[0], kind: 'frame', type: 'FRAME', parentId: 'frame-b',
    label: 'Local Guide frame', width: 180, height: 150,
    layoutGrids: structuredClone(fixture.nodes.find(node => node.id === 'frame-a').layoutGrids), privateLocalGuide: { retained: true } };
  const tools = createLocalObjectRecordUtils({ state: { localObjects: [local] }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#303745', rgbaParts: () => ({ r: 48, g: 55, b: 69, a: 1 }) });
  fixture.figmigEditorState.localObjects = tools.normalizeLocalObjectsCollection([local]);
  return fixture;
}

/** Authored loopback fixture only. The normal loader, mounted controls, record
 * deltas, native history and cold reload remain the actual product owners. */
export async function checkInspectorGuides({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-guides');
  const expectReact = process.env.FIGMIG_EDITOR_INSPECTOR_GUIDES_REACT === '1';
  const expectReactColor = expectReact;
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.equal(url.searchParams.get('audit'), '1');
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const response = await page.request.get(new URL('/fixture.json', url).href);assert.ok(response.ok());
  const fixture = await response.json();assert.deepEqual(fixture, createInspectorGuidesFixture());
  const evidence = [], variableTriggers = [];let phase = 'bootstrap', failure = null;
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const section = () => page.locator('#inspector-body [data-design-section="layoutGuide"]');
  const settings = () => page.getByRole('dialog', { name: 'Layout guide settings', exact: true });
  const variableMenu = () => page.locator('.design-layout-guide-variable-menu');
  const styles = () => page.getByRole('dialog', { name: 'Layout guide styles', exact: true });
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const authorizedStyleIds = new Set();
  const records = async () => {
    const saved = await scene(), documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const added of saved?.documentState?.addedNodes || []) {
      assert.ok(added.styleType === 'FILL' && added.name === 'Guide Color / Created' && /^local-style-fill-/.test(added.id),
        'Only the explicitly named Guide Color style may be created');
      assert.ok(!documents.has(added.id));authorizedStyleIds.add(added.id);documents.set(added.id, structuredClone(added));
    }
    for (const delta of saved?.documentState?.updatedNodes || []) {
      assert.ok(documents.has(delta.id), 'Updated node left the exact guide fixture');
      documents.set(delta.id, expandPersistedNodeRecord(delta, documents.get(delta.id)));
    }
    for (const id of saved?.documentState?.removedNodeIds || []) {
      assert.ok(documents.has(id) || authorizedStyleIds.has(id), 'Removed node left the exact guide fixture');documents.delete(id);
    }
    const definitions = mergePersistedLocalVariableDefinitionState({ collections: fixture.variableCollections, variables: fixture.variables }, saved?.variableState || {});
    const originalIds = new Set(fixture.variables.map(row => row.id));
    assert.ok(definitions.variables.every(row => originalIds.has(row.id)
      || ['Guide Color / Created variable', 'Guide Number / Created', 'Guide Number / Local', 'Guide Number / Mixed', 'Guide Number / Array', 'Guide Number / Modes'].includes(row.name) && /^local-variable-/.test(row.id)),
      'Only explicitly named Guide Color/Number variables may be created');
    return { documents: [...documents.values()], locals: structuredClone(saved?.localObjects ?? fixture.figmigEditorState.localObjects), definitions };
  };
  const owner = value => value.documents.find(node => node.id === 'frame-a');
  const capture = async name => { phase = name;await settle();evidence.push({ name, records: await records(),
    history: (await scene())?.historyState || null, state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()) });await shot(name); };
  const select = async (id, additive = false) => {
    if (id.startsWith('layer-local:') && !await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`).count()) {
      await page.locator('#sidebar-panel [data-toggle-id="frame-b"]').click();await settle();
    }
    await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers: additive ? [modifier] : [] });await settle();
  };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const roundTrip = async (name, action, verify) => {
    phase = name;const before = await records(), count = (await scene())?.historyState?.undo?.length || 0;
    await action();await settle();const after = await records();verify(after, before);
    assert.equal((await scene()).historyState.undo.length, count + 1, `${name}: one native history entry`);
    await capture(name);await history(false);assert.deepEqual(await records(), before, `${name}: complete Undo`);
    await history(true);assert.deepEqual(await records(), after, `${name}: complete Redo`);
  };
  const close = async () => {
    const form = page.locator('[data-guide-variable-create="react"]');
    if (await form.count()) { await form.getByRole('button', { name: 'Close', exact: true }).click();await settle(); }
    if (await variableMenu().count()) { await variableMenu().getByRole('button', { name: 'Close variable picker', exact: true }).click();await settle(); }
    if (await settings().count()) { await settings().getByRole('button', { name: 'Close', exact: true }).click();await settle(); }
  };
  const expand = async () => {
    if (await section().getAttribute('data-open') !== 'true') {
      await section().locator('[data-action="toggle-design-section"]').click();await settle();
    }
  };
  const open = async index => { await close();await expand();await section().locator(`[data-design-menu-trigger="layout-guide-settings-${index}"]`).click();await settings().waitFor();await settle(); };
  const input = field => settings().locator(`[data-design-layout-guide-field="${field}"]`);
  const openVariable = async (index, field) => {
    const button = settings().locator(`[data-design-menu-trigger="layout-guide-field-menu-${index}-${field}"]`);
    // Native CSS exposes this action only while its numeric carrier is hovered.
    // Exercise that real lifecycle before asking Playwright to click the action.
    await button.locator('..').hover();
    const hit = await button.evaluate(element => {
      const rect = element.getBoundingClientRect(), target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        ownsCenter: !!target && (target === element || element.contains(target)),
        hitTag: target?.tagName || '', hitClass: target?.className || '' };
    });
    variableTriggers.push({ index, field, ...hit });
    assert.equal(hit.ownsCenter, true, 'The hovered variable action must own its real pointer center');
    await button.click();await variableMenu().waitFor();await settle();
  };
  const edit = async (index, field, value) => { await open(index);await input(field).fill(value);await input(field).press('Enter');await settle(); };
  const choose = async (index, kind, value) => { await open(index);
    await settings().locator(`[data-design-menu-trigger="layout-guide-settings-${kind}-${index}"]`).click();
    await page.locator(`.design-layout-guide-type-menu [data-design-value="${value}"]`).click();await settle(); };
  const gridPixels = async (id, size, kind = 'document') => {
    await close();await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    if (!await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot().showLayoutGuides)) await page.keyboard.press('Shift+g');
    await page.keyboard.press('Shift+2');await settle();
    const pixels = await page.evaluate(({ id, size, kind }) => {
      const runtime = window.FigmaViewerRuntime, rect = runtime.getCollaborationNodeRect(id, kind);
      const canvas = document.getElementById('scene-gpu-chrome-canvas'), bounds = canvas.getBoundingClientRect(), context = canvas.getContext('2d');
      const sample = (x, y) => {
        const point = runtime.clientPointFromWorld(x, y), px = Math.round(((point.clientX ?? point.x) - bounds.left) * canvas.width / bounds.width),
          py = Math.round(((point.clientY ?? point.y) - bounds.top) * canvas.height / bounds.height);
        if (px < 2 || py < 2 || px + 2 >= canvas.width || py + 2 >= canvas.height) throw new Error('The selected Guide sample must be on the actual chrome canvas');
        return [...context.getImageData(px - 1, py - 1, 3, 3).data].filter((_, index) => index % 4 === 3);
      };
      return { rect, size, line: sample(rect.x + size, rect.y + size / 2), gap: sample(rect.x + size / 2, rect.y + size / 2),
        showLayoutGuides: runtime.getStateSnapshot().showLayoutGuides,
        engines: ['scene-gpu-layer', 'scene-gpu-overlay-layer'].map(id => document.getElementById(id)?.dataset.engineRuntime) };
    }, { id, size, kind });
    assert.equal(pixels.showLayoutGuides, true);assert.ok(pixels.line.some(alpha => alpha > 0), 'The effective Guide step paints a line');
    assert.ok(pixels.gap.every(alpha => alpha === 0), 'The gap between effective Guide lines stays empty');
    assert.deepEqual(pixels.engines, ['wasm', 'wasm'], 'Both native render hosts retain the supported WASM runtime during Guide updates');
    evidence.push({ name: `guides-grid-pixels-${kind}-${id}-${size}`, pixels });return pixels;
  };
  const selectNumberMode = async name => {
    await close();await page.getByRole('button', { name: 'Apply variable mode', exact: true }).click();await settle();
    await page.locator('.design-appearance-variable-mode-collection').filter({ hasText: 'Guide Numbers' }).hover();
    const menu = page.locator('.design-appearance-variable-mode-main-select-menu');await menu.waitFor();
    await menu.getByRole('menuitemcheckbox', { name, exact: true }).click();await settle();
  };
  const verifyNumberMode = (value, before, mode) => {
    const current = owner(value), expected = structuredClone(before), node = owner(expected);
    assert.ok(current.variableModeBySet.some(row => row.setId === 'guides-numbers' && row.modeId === mode));
    for (const field of ['variableModeBySet', 'variableModeInheritedFrom']) {
      if (Object.hasOwn(current, field)) node[field] = structuredClone(current[field]);else delete node[field];
    }
    assert.deepEqual(value, expected, 'Only the selected native mode metadata changes; all authored Guides, complete peer records and definitions remain intact');
  };
  try {
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();await select('frame-a');
    await section().waitFor();
    assert.equal(await section().getAttribute('data-inspector-guides'), expectReact ? 'react' : null);
    await expand();
    await settle();assert.deepEqual(await section().locator('[data-design-layout-guide-row]').evaluateAll(rows => rows.map(row => row.dataset.designLayoutGuideRow)), ['2', '1', '0']);
    await capture('guides-initial-reverse-stack');checks.push('Layout guide displays the actual authored reverse stack with forward command indices');
    if (expectReact) {
      phase = 'guides-settings-drag';await open(0);
      const before = await records(), cursor = (await scene())?.historyState || null;
      const header = settings().locator('[data-layout-guide-drag-handle]');
      const drag = async (dx, dy, release = true, handle = header) => {
        const box = await handle.boundingBox();assert.ok(box);
        const point = await handle.evaluate(element => {
          const rect = element.getBoundingClientRect(), y = rect.top + rect.height / 2;
          for (let x = rect.left + 8; x < rect.right - 8; x += 8) {
            const hit = document.elementFromPoint(x, y);
            if (hit && element.contains(hit) && !hit.closest('button,input,[role="combobox"]')) return { x, y };
          }
          return null;
        });assert.ok(point, 'The rendered header exposes a real draggable hit region');
        const { x, y } = point;
        assert.equal(await handle.evaluate((element, point) => {
          const hit = document.elementFromPoint(point.x, point.y);
          return !!hit && element.contains(hit) && !hit.closest('button,input,[role="combobox"]');
        }, { x, y }), true, 'The real empty header owns the drag start');
        await page.mouse.move(x, y);await page.mouse.down();
        await page.mouse.move(x + dx, y + dy, { steps: 4 });await settle();
        if (release) { await page.mouse.up();await settle(); }
      };
      await drag(-80, 55);
      const moved = await settings().boundingBox();assert.ok(moved);await capture('guides-settings-dragged');
      await close();await open(0);const reopened = await settings().boundingBox();
      assert.equal(reopened.x, moved.x);assert.equal(reopened.y, moved.y, 'Reopening retains the current UI position');
      await openVariable(0, 'size');
      await variableMenu().locator('input').press('ArrowDown');
      assert.equal(await variableMenu().getByRole('option').first().evaluate(element => document.activeElement === element && element.tabIndex === 0), true);
      await page.keyboard.press('End');assert.equal(await variableMenu().getByRole('option').last().evaluate(element => document.activeElement === element && element.tabIndex === 0), true);
      await page.keyboard.press('Home');assert.equal(await variableMenu().getByRole('option').first().evaluate(element => document.activeElement === element && element.tabIndex === 0), true);
      const parentBefore = await settings().boundingBox(), childBefore = await variableMenu().boundingBox();
      await drag(-60, 30);
      const parentAfter = await settings().boundingBox(), childAfter = await variableMenu().boundingBox();
      assert.equal(childAfter.x - childBefore.x, parentAfter.x - parentBefore.x, 'The variable child follows its parent horizontally');
      assert.equal(childAfter.y - childBefore.y, parentAfter.y - parentBefore.y, 'The variable child follows its parent vertically');
      await capture('guides-settings-child-dragged');
      await drag(-40, -20, true, variableMenu().locator('[data-layout-guide-variable-drag-handle]'));
      const detachedChild = await variableMenu().boundingBox();
      assert.equal(detachedChild.x, childAfter.x - 40);assert.equal(detachedChild.y, childAfter.y - 20);
      assert.deepEqual(await settings().boundingBox(), parentAfter, 'Dragging the variable picker preserves the settings position');
      await capture('guides-variable-picker-dragged');
      await variableMenu().getByRole('button', { name: 'Close variable picker', exact: true }).click();await openVariable(0, 'size');
      assert.deepEqual(await variableMenu().boundingBox(), detachedChild, 'The current captured picker keeps its own position on reopen');
      await close();await open(0);
      await drag(-2000, -2000);const clamped = await settings().boundingBox();
      assert.equal(clamped.x, 12);assert.equal(clamped.y, 12, 'The dialog stays inside the viewport');
      await drag(25, 20, false);
      await page.keyboard.press('Escape');await settle();await page.mouse.up();
      assert.equal(await settings().count(), 0, 'Escape retires a held header drag');
      await select('frame-b');await select('frame-a');await open(0);
      const fresh = await settings().boundingBox();assert.notEqual(fresh.x, 12, 'Selection replacement discards the old UI position');
      assert.deepEqual(await records(), before, 'Menu dragging and retirement preserve every complete record');
      assert.deepEqual((await scene())?.historyState || null, cursor, 'Menu dragging never enters document history');
      await close();checks.push('Actual Guide settings/variable header dragging, child following, independent reopen, viewport clamping and held Escape/selection retirement preserve native records and history');
    }
    if (expectReact) {
      const localId = fixture.figmigEditorState.localObjects[0].id;
      await select(`layer-local:${localId}`);await section().waitFor();
      assert.equal(await section().getAttribute('data-inspector-guides'), 'react');await expand();
      await capture('guides-local-frame-guide-react');await gridPixels(localId, 10, 'local');
      for (const mixed of [true, false]) {
        if (mixed) { await select('frame-a');await select(`layer-local:${localId}`, true); }
        else await select(`layer-local:${localId}`);
        await section().waitFor();await expand();
        const before = await records(), name = mixed ? 'Guide Number / Mixed' : 'Guide Number / Local';
        await roundTrip(mixed ? 'guides-number-mixed-create' : 'guides-number-local-create', async () => {
          await open(0);await openVariable(0, 'size');await variableMenu().getByRole('button', { name: 'New variable', exact: true }).click();
          const form = page.locator('[data-guide-variable-create="react"]');await form.waitFor();
          await form.locator('[data-variable-binding-create-name]').fill(name);await form.locator('[data-variable-binding-create-value]').fill(mixed ? '25 / 2' : '9.25');
          await capture(mixed ? 'guides-number-mixed-create-draft' : 'guides-number-local-create-draft');assert.deepEqual(await records(), before);
          await form.locator('[data-variable-binding-create-value]').press('Enter');await form.waitFor({ state: 'detached' });
        }, value => {
          const variable = value.definitions.variables.find(row => row.name === name);assert.ok(variable);
          const expected = structuredClone(before), targets = [expected.locals.find(row => row.id === localId), ...(mixed ? [owner(expected)] : [])];
          for (const target of targets) { target.layoutGrids[0].variableBindings.size = variable.id;target.gridStyleRef = null;target.gridStyleName = ''; }
          expected.definitions.variables.push(structuredClone(variable));assert.deepEqual(value, expected, 'The exact local/mixed consumer cohort and definition commit together');
          assert.deepEqual(variable.values.map(row => row.value), [{ numberValue: mixed ? 12.5 : 9.25 }, { numberValue: mixed ? 12.5 : 9.25 }]);
        });
        if (!mixed) await gridPixels(localId, 9.25, 'local');
        await open(0);await openVariable(0, 'size');
        await roundTrip(mixed ? 'guides-number-mixed-detach' : 'guides-number-local-detach', () => variableMenu().getByRole('button', { name: 'Detach variable', exact: true }).click(), value => {
          assert.equal(value.locals.find(row => row.id === localId).layoutGrids[0].variableBindings.size, undefined);
          if (mixed) assert.equal(owner(value).layoutGrids[0].variableBindings.size, undefined);
        });
      }
      await select('frame-a');await expand();
      checks.push('Mounted single-local Frame and mixed document/local Guide Number creation preserve complete owner records, aliases, catalogs and one-entry native Undo/Redo; local effective Guide spacing paints actual chrome canvas pixels');
    }
    await open(1);assert.equal(await input('size').isDisabled(), true);assert.equal(await input('size').getAttribute('placeholder'), 'Auto');
    assert.equal(await input('margin').inputValue(), '16');await capture('guides-columns-stretch-settings');
    await roundTrip('guides-columns-margin', () => edit(1, 'margin', '27.5'), value => {
      assert.equal(owner(value).layoutGrids[1].margin, 27.5);assert.equal(owner(value).layoutGrids[1].offset, 27.5);
      assert.deepEqual(owner(value).privateGuideOwner, fixture.nodes.find(node => node.id === 'frame-a').privateGuideOwner);
    });
    checks.push('Column settings retain disabled Auto width and author both margin aliases with complete native Undo/Redo');
    await roundTrip('guides-rows-type', () => choose(1, 'type', 'ROWS'), value => assert.equal(owner(value).layoutGrids[1].pattern, 'ROWS'));
    await open(1);await settings().locator('[data-design-menu-trigger="layout-guide-settings-stripe-type-1"]').click();await capture('guides-rows-alignment-menu');
    await page.keyboard.press('Escape');await settle();
    await roundTrip('guides-rows-center', () => choose(1, 'stripe-type', 'CENTER'), value => assert.equal(owner(value).layoutGrids[1].alignment, 'CENTER'));
    await roundTrip('guides-rows-height', () => edit(1, 'size', '18.25'), value => {
      assert.equal(owner(value).layoutGrids[1].sectionSize, 18.25);assert.equal(owner(value).layoutGrids[1].size, 18.25);
    });
    checks.push('The same forward row switches to Rows, exposes Top/Bottom alignment and commits explicit height through native history');
    await roundTrip('guides-grid-hex', () => edit(0, 'hex', '2456AA'), value => assert.equal(owner(value).layoutGrids[0].color, 'rgba(36, 86, 170, 0.12)'));
    await roundTrip('guides-grid-opacity', () => edit(0, 'opacity', '35'), value => assert.equal(owner(value).layoutGrids[0].color, 'rgba(36, 86, 170, 0.35)'));
    await open(0);await settings().locator('[data-design-layout-guide-color-open="0"]').click();
    await page.getByRole('dialog', { name: 'Color picker', exact: true }).waitFor();await capture('guides-native-color-picker');
    if (expectReactColor) {
      const picker = () => page.getByRole('dialog', { name: 'Color picker', exact: true });
      assert.equal(await picker().getAttribute('data-paint-editor-root'), 'true', 'Guide Color uses the mounted shared React editor');
      const bounds = await picker().boundingBox(), viewport = page.viewportSize();
      assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= viewport.width
        && bounds.y + bounds.height <= viewport.height, 'The actual Color picker fits inside the viewport');
      const hex = () => picker().locator('[data-paint-editor-field="hex"]');
      await roundTrip('guides-react-color-hex', async () => {
        await hex().focus();
        assert.equal(await picker().isVisible(), true, 'Focusing Guide Color retains the captured picker');
        await hex().fill('338855');
        evidence.push({ name: 'guides-react-color-hex-input', records: await records(),
          state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()),
          pickerVisible: await picker().isVisible(), settingsVisible: await settings().isVisible() });
        assert.equal(await picker().isVisible(), true, 'The live color preview retains its picker');
        await hex().press('Enter');await settle();
        assert.equal(await picker().isVisible(), true, 'Owned color ACK retains the picker');
        assert.equal(await settings().isVisible(), true, 'Owned color ACK retains the Guide settings');
      }, value => assert.equal(owner(value).layoutGrids[0].color, 'rgba(51, 136, 85, 0.35)'));
      await open(0);await settings().locator('[data-design-layout-guide-color-open="0"]').click();
      await picker().waitFor();
      await roundTrip('guides-react-color-opacity', async () => {
        const opacity = picker().locator('[data-paint-editor-field="opacity"]');await opacity.fill('42');await opacity.press('Enter');
      }, value => assert.equal(owner(value).layoutGrids[0].color, 'rgba(51, 136, 85, 0.42)'));
      await open(0);await settings().locator('[data-design-layout-guide-color-open="0"]').click();await picker().waitFor();
      await hex().click();
      assert.equal(await settings().isVisible(), true, 'A pointer inside the captured Color editor keeps Guide settings open');
      checks.push('The mounted shared React Guide Color edits actual complete records, retains its owned ACK and has one native Undo/Redo per field');
      const colorEntrance = async (libraries = false) => {
        if (await picker().count()) await picker().getByRole('button', { name: 'Close', exact: true }).click();
        await open(0);await settings().locator('[data-design-layout-guide-color-open="0"]').click();await picker().waitFor();
        if (libraries) { await picker().getByRole('tab', { name: 'Libraries', exact: true }).click();await settle(); }
      };
      const library = async query => {
        await colorEntrance(true);await picker().getByRole('textbox', { name: 'Search', exact: true }).fill(query);await settle();
      };
      const definition = () => page.getByRole('dialog', { name: 'Variable and style creation', exact: true });
      const createEntrance = async tab => {
        await colorEntrance();await picker().getByRole('button', { name: 'New style or variable', exact: true }).click();
        await definition().waitFor();await definition().getByRole('tab', { name: tab, exact: true }).click();await settle();
      };
      const expectColorOnly = (before, after, color, variableId = '') => {
        const expected = structuredClone(owner(before));expected.layoutGrids[0].color = color;
        delete expected.layoutGrids[0].colorVariableId;
        if (variableId) expected.layoutGrids[0].colorVariableId = variableId;
        expected.gridStyleRef = null;expected.gridStyleName = '';
        assert.deepEqual(owner(after), expected, 'Guide Color may not replace Fill, geometry, siblings or unrelated metadata');
        assert.deepEqual(after.locals, before.locals);
      };
      let colorBefore = await records();
      await roundTrip('guides-react-color-style', async () => {
        await library('Guide Color / Sample');await picker().getByRole('button', { name: /Sample/ }).click();
      }, after => expectColorOnly(colorBefore, after, 'rgba(70, 130, 180, 0.25)'));
      colorBefore = await records();
      await roundTrip('guides-react-color-variable', async () => {
        await library('Guide Color / Bound');await picker().getByRole('button', { name: 'Bound', exact: true }).click();
      }, after => expectColorOnly(colorBefore, after, 'rgba(119, 34, 68, 0.25)', 'guide-color-variable'));
      checks.push('Mounted Guide Style/Variable uses its own captured color and consumer mode, preserves numeric/geometry/Fill records and has complete native Undo/Redo');

      const beforeCancel = await records(), cancelHistory = (await scene()).historyState.undo.length;
      await createEntrance('Style');assert.equal(await definition().locator('[data-paint-nested-row]').count(), 1);
      await definition().getByRole('button', { name: 'Add fill', exact: true }).click();await settle();
      assert.equal(await definition().locator('[data-paint-nested-row]').count(), 2);
      await definition().locator('[data-paint-nested-row="0"]').getByRole('button', { name: 'Remove', exact: true }).click();await settle();
      assert.equal(await definition().locator('[data-paint-nested-row]').count(), 1);
      assert.deepEqual(await records(), beforeCancel);assert.equal((await scene()).historyState.undo.length, cancelHistory);
      await capture('guides-react-color-definition-draft-only');
      await definition().getByRole('button', { name: 'Close', exact: true }).click();await settle();assert.deepEqual(await records(), beforeCancel);
      checks.push('Guide Color definition Add/Remove and Cancel author no Guide rows or native history');

      colorBefore = await records();
      await roundTrip('guides-react-color-create-style', async () => {
        await createEntrance('Style');
        await definition().getByRole('textbox', { name: 'Name', exact: true }).fill('Guide Color / Created');
        await definition().getByRole('textbox', { name: 'Color', exact: true }).fill('102030');
        await definition().getByRole('textbox', { name: 'Opacity', exact: true }).fill('23');
        await capture('guides-react-color-create-style-draft');assert.deepEqual(await records(), colorBefore);
        await definition().getByRole('button', { name: 'Create style', exact: true }).click();await settle();assert.equal(await definition().count(), 0);
      }, after => {
        expectColorOnly(colorBefore, after, 'rgba(16, 32, 48, 0.23)');
        const created = after.documents.filter(row => row.styleType === 'FILL' && row.name === 'Guide Color / Created');assert.equal(created.length, 1);
        assert.deepEqual(created[0].fills, [{ type: 'SOLID', color: 'rgba(16, 32, 48, 1)', opacity: .23, visible: true, blendMode: 'NORMAL' }]);
      });
      colorBefore = await records();
      await roundTrip('guides-react-color-create-variable', async () => {
        await createEntrance('Variable');
        await definition().getByRole('textbox', { name: 'Name', exact: true }).fill('Guide Color / Created variable');
        await definition().getByRole('textbox', { name: 'Color', exact: true }).fill('406080');
        await definition().getByRole('textbox', { name: 'Opacity', exact: true }).fill('31');
        await capture('guides-react-color-create-variable-draft');assert.deepEqual(await records(), colorBefore);
        await definition().getByRole('button', { name: 'Create variable', exact: true }).click();await settle();assert.equal(await definition().count(), 0);
      }, after => {
        const created = after.definitions.variables.filter(row => row.name === 'Guide Color / Created variable');assert.equal(created.length, 1);
        expectColorOnly(colorBefore, after, 'rgba(64, 96, 128, 0.31)', created[0].id);
      });
      checks.push('Mounted Guide Color Style/Variable creation commits one complete definition/consumer history and Undo/Redo restores the full catalogs');
      // History deliberately closes captured palettes. Reopen before exercising
      // Escape: an Escape on the canvas would correctly clear its selection.
      await colorEntrance();
    }
    await page.keyboard.press('Escape');await settle();await close();
    checks.push('Hex preserves authored alpha, opacity preserves channels and the real shared Color picker remains reachable');
    await roundTrip('guides-hidden-row-visible', async () => { await close();await section().locator('[data-design-layout-guide-visibility="2"]').click(); },
      value => assert.equal(owner(value).layoutGrids[2].visible, true));
    await roundTrip('guides-remove-row', async () => { await close();await section().locator('[data-design-layout-guide-remove="2"]').click(); },
      value => assert.equal(owner(value).layoutGrids.length, 2));
    await roundTrip('guides-add-row', async () => { await close();await section().getByRole('button', { name: 'Add layout guide', exact: true }).click(); }, value => {
      assert.equal(owner(value).layoutGrids.length, 3);assert.equal(owner(value).layoutGrids[0].type, 'GRID');assert.equal(owner(value).layoutGrids[0].color, 'rgba(255, 0, 0, 0.10)');
    });
    checks.push('Visibility, Remove and prepended Add use the actual native one-entry history and preserve other full owner records');
    await open(0);await openVariable(0, 'size');
    await variableMenu().waitFor();await capture('guides-number-variable-catalog');
    await roundTrip('guides-bind-size-variable', () => variableMenu().locator('[data-design-value="guides-size"]').click(), value => {
      assert.equal(owner(value).layoutGrids[0].variableBindings.size, 'guides-size');
    });
    await open(0);assert.equal(await input('size').inputValue(), ' Size');
    assert.ok((await section().locator('[data-design-layout-guide-row="0"]').textContent()).includes('Grid 8px'));
    await gridPixels('frame-a', 8);
    await roundTrip('guides-number-mode-default', () => selectNumberMode('Default'), (value, before) => verifyNumberMode(value, before, 'default'));
    await gridPixels('frame-a', 12);
    await roundTrip('guides-number-mode-compact', () => selectNumberMode('Compact'), (value, before) => verifyNumberMode(value, before, 'compact'));
    await gridPixels('frame-a', 8);await open(0);
    await openVariable(0, 'size');
    await roundTrip('guides-detach-size-variable', () => variableMenu().getByRole('button', { name: 'Detach variable', exact: true }).click(),
      value => { assert.equal(owner(value).layoutGrids[0].variableBindings?.size, undefined);
        assert.equal(owner(value).layoutGrids[0].size, 8);assert.equal(owner(value).layoutGrids[0].sectionSize, 8); });
    await gridPixels('frame-a', 8);
    checks.push('Native page/explicit Number modes update mounted Guide labels and actual canvas steps; Detach retains effective spacing and every mode/alias transaction survives complete Undo/Redo');
    if (expectReact) {
      await select('array-guides');await select('mode-peer-guides', true);await expand();
      assert.ok((await section().locator('[data-design-layout-guide-row="0"]').textContent()).includes('Grid Mixed'));
      const mixedBefore = await records();await capture('guides-number-mixed-modes');
      await gridPixels('array-guides', 8);await gridPixels('mode-peer-guides', 12);
      assert.deepEqual(await records(), mixedBefore, 'Mixed effective-mode inspection and native selection fitting never author Guide values');
      await open(0);await openVariable(0, 'size');await variableMenu().getByRole('button', { name: 'New variable', exact: true }).click();
      let form = page.locator('[data-guide-variable-create="react"]');await form.waitFor();
      await form.locator('[data-variable-binding-create-name]').fill('Guide Number / Modes');
      await form.locator('[data-variable-binding-create-value]').fill('10.5');
      await roundTrip('guides-number-mixed-modes-create', () => form.locator('[data-variable-binding-create-value]').press('Enter'), value => {
        const variable = value.definitions.variables.find(row => row.name === 'Guide Number / Modes');assert.ok(variable);
        const expected = structuredClone(mixedBefore);
        for (const id of ['array-guides', 'mode-peer-guides']) {
          const frame = expected.documents.find(row => row.id === id);
          frame.layoutGrids[0].variableBindings[0].value = { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: variable.id };
          frame.layoutGrids[0].variableBindings[0].aliasId = variable.id;frame.gridStyleRef = null;frame.gridStyleName = '';
        }
        expected.definitions.variables.push(structuredClone(variable));assert.deepEqual(value, expected);
        assert.deepEqual(variable.values.map(row => row.value), [{ numberValue: 10.5 }, { numberValue: 10.5 }]);
      });
      assert.ok((await section().locator('[data-design-layout-guide-row="0"]').textContent()).includes('Grid 10.5px'));
      await gridPixels('array-guides', 10.5);await gridPixels('mode-peer-guides', 10.5);
      await history(false);assert.deepEqual(await records(), mixedBefore, 'The complete mixed-mode definition and both consumers retire in one Undo');
      checks.push('Mixed consumer modes show Grid Mixed and retain independent actual canvas spacing; a captured uniform Number definition updates both consumers atomically without changing their authored modes or other records');
      await select('array-guides');await expand();await gridPixels('array-guides', 8);
      await open(0);assert.equal(await input('size').inputValue(), ' Size');
      await openVariable(0, 'size');await variableMenu().getByRole('button', { name: 'New variable', exact: true }).click();
      form = page.locator('[data-guide-variable-create="react"]');await form.waitFor();
      assert.equal(await form.locator('[data-variable-binding-create-value]').inputValue(), '8', 'Creation starts from the effective bound mode');
      await form.locator('[data-variable-binding-create-name]').fill('Guide Number / Array');
      await form.locator('[data-variable-binding-create-value]').fill('9.75');
      const before = await records();await capture('guides-number-array-create-draft');
      await roundTrip('guides-number-array-create', () => form.locator('[data-variable-binding-create-value]').press('Enter'), value => {
        const variable = value.definitions.variables.find(row => row.name === 'Guide Number / Array');assert.ok(variable);
        const expected = structuredClone(before), frame = expected.documents.find(row => row.id === 'array-guides');
        frame.layoutGrids[0].variableBindings[0].value = { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: variable.id };
        frame.layoutGrids[0].variableBindings[0].aliasId = variable.id;
        frame.gridStyleRef = null;frame.gridStyleName = '';expected.definitions.variables.push(structuredClone(variable));
        assert.deepEqual(value, expected, 'The array definition transaction preserves complete records and foreign binding metadata');
      });
      await gridPixels('array-guides', 9.75);await open(0);await openVariable(0, 'size');
      await roundTrip('guides-number-array-detach', () => variableMenu().getByRole('button', { name: 'Detach variable', exact: true }).click(), value => {
        const row = value.documents.find(row => row.id === 'array-guides').layoutGrids[0];
        assert.equal(row.size, 9.75);assert.equal(row.sectionSize, 9.75);assert.deepEqual(row.variableBindings,
          fixture.nodes.find(row => row.id === 'array-guides').layoutGrids[0].variableBindings.slice(1));
      });
      await gridPixels('array-guides', 9.75);await capture('guides-number-array-effective-detach');
      checks.push('Array Guide Number creation starts from the effective inherited mode, preserves COLOR/future/entry metadata and complete definition+record native Undo/Redo, and retains actual canvas spacing through Detach');
      await select('frame-a');await expand();
    }
    if (expectReact) {
      const numberForm = () => page.locator('[data-guide-variable-create="react"]');
      const openNumber = async () => { await open(0);await openVariable(0, 'size');
        await variableMenu().getByRole('button', { name: 'New variable', exact: true }).click();await numberForm().waitFor();await settle(); };
      const before = await records(), undoCount = (await scene()).historyState.undo.length;
      await openNumber();
      assert.equal(await numberForm().locator('[data-variable-binding-create-value]').inputValue(), String(owner(before).layoutGrids[0].size));
      assert.equal(await numberForm().locator('[data-variable-binding-create-name]').evaluate(input => document.activeElement === input), true);
      await capture('guides-number-create-draft');assert.deepEqual(await records(), before);
      await numberForm().locator('[data-variable-binding-create-name]').fill('Guide Number / Created');
      await numberForm().locator('[data-variable-binding-create-value]').fill('2 + garbage');
      await numberForm().locator('[data-variable-binding-create-value]').press('Enter');await settle();
      assert.equal(await numberForm().locator('[data-variable-binding-create-value]').getAttribute('aria-invalid'), 'true');
      assert.deepEqual(await records(), before);assert.equal((await scene()).historyState.undo.length, undoCount);
      await capture('guides-number-create-invalid-value');
      await numberForm().locator('[data-variable-binding-create-name]').fill('Grid / Size');
      await numberForm().locator('[data-variable-binding-create-value]').fill('32.25');
      await numberForm().locator('[data-variable-binding-create-value]').press('Enter');await settle();
      assert.match(await numberForm().getByRole('alert').innerText(), /already exists/);
      assert.equal(await numberForm().locator('[data-variable-binding-create-name]').getAttribute('aria-invalid'), 'true');
      assert.deepEqual(await records(), before);assert.equal((await scene()).historyState.undo.length, undoCount);
      await capture('guides-number-create-duplicate-name');
      await numberForm().getByRole('combobox').press('ArrowDown');
      await numberForm().getByRole('option').first().press('End');await page.keyboard.press('Escape');
      assert.equal(await numberForm().getByRole('listbox').count(), 0);
      assert.equal(await numberForm().getByRole('combobox').evaluate(element => document.activeElement === element), true);
      await page.keyboard.press('Escape');await settle();assert.equal(await numberForm().count(), 0);
      assert.equal(await variableMenu().getByRole('button', { name: 'New variable', exact: true }).evaluate(element => document.activeElement === element), true);
      assert.deepEqual(await records(), before);assert.equal((await scene()).historyState.undo.length, undoCount);
      checks.push('Captured React Number creation rejects invalid expressions and duplicate names; nested Collection Escape and form Cancel keep complete records/catalog/history unchanged');
      await roundTrip('guides-number-create-and-bind', async () => {
        await openNumber();await numberForm().locator('[data-variable-binding-create-name]').fill('Guide Number / Created');
        await numberForm().locator('[data-variable-binding-create-value]').fill('16 * 2 + 0.25');
        await capture('guides-number-create-ready');assert.deepEqual(await records(), before);
        await numberForm().locator('[data-variable-binding-create-value]').press('Enter');
        await numberForm().waitFor({ state: 'detached' });
      }, value => {
        const variable = value.definitions.variables.find(row => row.name === 'Guide Number / Created');assert.ok(variable);
        assert.equal(variable.resolvedType, 'FLOAT');assert.equal(variable.collectionId, 'guides-numbers');
        assert.deepEqual(variable.values.map(row => row.value), [{ numberValue: 32.25 }, { numberValue: 32.25 }]);
        const expected = structuredClone(before), frame = owner(expected);frame.layoutGrids[0].variableBindings.size = variable.id;
        frame.gridStyleRef = null;frame.gridStyleName = '';expected.definitions.variables.push(structuredClone(variable));
        assert.deepEqual(value, expected, 'Number creation changes only the exact Guide binding and definition');
      });
      checks.push('Guide Number definition and exact consumer binding commit together through one complete native history entry and Undo/Redo');
      const saved = await records(), count = (await scene()).historyState.undo.length;
      await openNumber();await numberForm().locator('[data-variable-binding-create-name]').fill('Retired Number draft');
      await select('locked-guides');await settle();assert.equal(await numberForm().count(), 0);
      assert.deepEqual(await records(), saved);assert.equal((await scene()).historyState.undo.length, count);
      await select('frame-a');await expand();
      checks.push('Selection/permission replacement retires the captured Number creation form without a definition, consumer write or history entry');
    }
    await close();await section().getByRole('button', { name: 'Layout guide, Apply styles', exact: true }).click();await styles().waitFor();
    const styleOption = styles().getByRole('option');assert.equal(await styleOption.count(), 1);
    if (expectReact) {
      assert.equal(await styleOption.evaluate(element => document.activeElement === element), true, 'GRID catalog focuses its enabled option');
      for (const key of ['ArrowDown', 'ArrowUp', 'Home', 'End']) {
        await page.keyboard.press(key);assert.equal(await styleOption.evaluate(element => document.activeElement === element && element.tabIndex === 0), true);
      }
      const before = await records(), cursor = (await scene()).historyState;
      await page.keyboard.press('Escape');await settle();assert.equal(await styles().count(), 0);
      const trigger = section().getByRole('button', { name: 'Layout guide, Apply styles', exact: true });
      assert.equal(await trigger.evaluate(element => document.activeElement === element), true, 'Escape restores the retained style trigger');
      assert.deepEqual(await records(), before);assert.deepEqual((await scene()).historyState, cursor);
      await trigger.click();await styles().waitFor();checks.push('GRID catalog roving keyboard focus and Escape restore the retained trigger without a native write');
    }
    await capture('guides-grid-style-catalog');
    await roundTrip('guides-apply-grid-style', () => styles().locator('[data-design-grid-style-id="local-style-grid-guides"]').click(), value => {
      assert.equal(owner(value).gridStyleName, 'Guides / Columns');assert.equal(owner(value).layoutGrids.length, 1);assert.equal(owner(value).layoutGrids[0].count, 8);
    });
    await roundTrip('guides-detach-style-direct-edit', () => edit(0, 'margin', '31'), value => {
      assert.equal(owner(value).gridStyleRef, null);assert.equal(owner(value).gridStyleName, '');assert.equal(owner(value).layoutGrids[0].margin, 31);
    });
    checks.push('An actual GRID style applies complete authored guides; a direct edit detaches only guide style identity with complete native Undo/Redo');
    if (expectReactColor) {
      await close();const beforeLocked = await records(), lockedHistory = (await scene()).historyState.undo.length;
      await select('locked-guides');await open(0);await settings().locator('[data-design-layout-guide-color-open="0"]').click();
      const picker = page.getByRole('dialog', { name: 'Color picker', exact: true });await picker.waitFor();
      assert.equal(await picker.getAttribute('data-paint-editor-collection'), 'layoutGrids');
      assert.equal(await picker.locator('[data-paint-editor-field="hex"]').isEditable(), false);
      assert.equal(await picker.getByRole('button', { name: 'New style or variable', exact: true }).isDisabled(), true);
      await capture('guides-react-color-locked-custom');
      await picker.getByRole('tab', { name: 'Libraries', exact: true }).click();await settle();
      assert.equal(await picker.getByRole('tab', { name: 'Libraries', exact: true }).getAttribute('aria-selected'), 'true');
      await picker.getByRole('textbox', { name: 'Search', exact: true }).fill('Guide Color / Sample');await settle();
      assert.equal(await picker.getByRole('button', { name: /Sample/ }).isDisabled(), true);
      await capture('guides-react-color-locked-libraries');
      await picker.getByRole('button', { name: 'Close', exact: true }).click();await settle();
      assert.deepEqual(await records(), beforeLocked);assert.equal((await scene()).historyState.undo.length, lockedHistory);
      await close();await select('frame-a');
      checks.push('Locked Guide Color uses the shared read-only React picker; Custom/Libraries/Search work while editing, style application and Create stay disabled with unchanged full records/history');
    }
    await close();const beforeReload = await records();await capture('guides-before-cold-reload');
    await page.reload();await settle();await select('frame-a');await section().waitFor();assert.deepEqual(await records(), beforeReload);
    await open(0);assert.equal(await input('margin').inputValue(), '31');await capture('guides-after-cold-reload');
    await select('frame-b');await settle();assert.equal(await settings().count(), 0);assert.equal(await variableMenu().count(), 0);assert.equal(await styles().count(), 0);
    await capture('guides-selection-retired');checks.push('Cold reload restores actual guide records and replacing selection retires its settings and child pickers');
  } catch (error) { failure = { phase, message: error.message };try { await shot('guides-failure'); } catch {}throw error; }
  finally { await emitArtifact('inspector-guides-evidence.json', JSON.stringify({ fixtureMarker: MARKER, owner: expectReact ? 'react' : 'native', failure, evidence, variableTriggers,
    limits: ['Recorded states only; no complete Editor, live Figma parity, realtime or latency claim',
      'Recorded single-local/mixed/object/array creation and inherited/explicit numeric modes are covered; broader resource/lifecycle/transform permutations remain separate',
      'Variable action pointer ownership is inspected after the native hover lifecycle; keyboard acceptance remains separate'] }, null, 2) + '\n'); }
}
