import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

export const TYPOGRAPHY_FIXTURE_NAME = 'Inspector Typography migration fixture';
export const TYPOGRAPHY_FIXTURE_MARKER = 'editor-inspector-typography-core-v2';
export function createInspectorTypographyFixture() {
  const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const text = (id, y, extra = {}) => ({ id, parentId: 'page-1', pageId: 'page-1', type: 'TEXT', kind: 'TEXT', name: id,
    visible: true, opacity: 1, x: 50, y, width: 280, height: 60, localWidth: 280, localHeight: 60,
    localTransform: transform(50, y), absoluteTransform: transform(50, y), childCount: 0,
    text: 'Typography control sample', fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 16,
    lineHeight: 24, lineHeightPx: 24, lineHeightUnit: 'PIXELS', letterSpacing: 0, letterSpacingUnit: 'PIXELS',
    textAutoResize: 'NONE', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP',
    fills: [{ type: 'SOLID', opacity: 1, visible: true, color: '#EEEEEE' }], ...extra });
  const nodes = [text('typography-a', 50), text('typography-b', 160, { lineHeight: 30 }),
    text('typography-path', 270, { textOnPath: true, shapeType: 'TEXT_ON_PATH',
      textPathSourceType: 'VECTOR', textPathData: 'M 0 42 C 50 0 230 0 280 42', textPathStartOffset: 0 }),
    text('typography-locked', 400, { locked: true }),
    text('typography-unavailable', 500, { fontStyleVariableId: 'type-style-unpublished', boundFontStyleVariableId: 'type-style-unpublished',
      variableBindings: [{ field: 'FONT_STYLE', value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'type-style-unpublished' } }] })];
  const fixture = { schemaVersion: 1, sourceFile: TYPOGRAPHY_FIXTURE_NAME,
    meta: { file_name: TYPOGRAPHY_FIXTURE_NAME, migration_fixture: TYPOGRAPHY_FIXTURE_MARKER },
    pages: [{ id: 'page-1', name: 'Typography', nodeCount: nodes.length, topLevelIds: nodes.map(node => node.id), bounds: { x: 0, y: 0, w: 600, h: 800 } }],
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial', 'Times New Roman'], embeddedFontFamilies: [],
    variableCollections: [
      { id: 'typography-numbers', name: 'Typography tokens', defaultModeId: 'default', modes: [{ id: 'default', name: 'Default' }, { id: 'compact', name: 'Compact' }] },
      { id: 'typography-styles', name: 'Font styles', defaultModeId: 'default', modes: [{ id: 'default', name: 'Default' }, { id: 'compact', name: 'Compact' }] },
    ],
    variables: [
      { id: 'type-size', name: 'Type / Size', resolvedType: 'FLOAT', collectionId: 'typography-numbers', scopes: ['FONT_SIZE'],
        values: [{ modeId: 'default', value: { numberValue: 24 } }, { modeId: 'compact', value: { numberValue: 20 } }] },
      { id: 'type-size-large', name: 'Type / Size large', resolvedType: 'FLOAT', collectionId: 'typography-numbers', scopes: ['FONT_SIZE'], isPublishable: false,
        values: [{ modeId: 'default', value: { numberValue: 32 } }, { modeId: 'compact', value: { numberValue: 28 } }] },
      { id: 'type-height', name: 'Type / Height', resolvedType: 'FLOAT', collectionId: 'typography-numbers', scopes: ['LINE_HEIGHT'], values: [{ modeId: 'default', value: { numberValue: 36 } }] },
      { id: 'type-tracking', name: 'Type / Tracking', resolvedType: 'FLOAT', collectionId: 'typography-numbers', scopes: ['LETTER_SPACING'], values: [{ modeId: 'default', value: { numberValue: 1.5 } }] },
      { id: 'type-deleted', name: 'Type / Size deleted', resolvedType: 'FLOAT', collectionId: 'typography-numbers', scopes: ['FONT_SIZE'], isSoftDeleted: true, values: [{ modeId: 'default', value: { numberValue: 50 } }] },
      { id: 'type-style-bold', name: 'Style/Bold', resolvedType: 'STRING', collectionId: 'typography-styles', scopes: [],
        values: [{ modeId: 'default', value: { stringValue: 'Bold' } }, { modeId: 'compact', value: { stringValue: 'Italic' } }] },
      { id: 'type-style-italic', name: 'Style/Italic', resolvedType: 'STRING', collectionId: 'typography-styles', scopes: [], values: [{ modeId: 'default', value: { stringValue: 'Italic' } }] },
      { id: 'type-style-scoped', name: 'Style/Scoped', resolvedType: 'STRING', collectionId: 'typography-styles', scopes: ['FONT_FAMILY'], values: [{ modeId: 'default', value: { stringValue: 'Arial' } }] },
      { id: 'type-style-deleted', name: 'Style/Deleted', resolvedType: 'STRING', collectionId: 'typography-styles', scopes: [], isSoftDeleted: true, values: [{ modeId: 'default', value: { stringValue: 'Bold' } }] },
      { id: 'type-style-unpublished', name: 'Style/Unpublished', resolvedType: 'STRING', collectionId: 'typography-styles', scopes: [], isPublishable: false, values: [{ modeId: 'default', value: { stringValue: 'Regular' } }] },
    ] };
  const local = { id: 'typography-local', pageId: 'page-1', parentId: null, kind: 'text', type: 'TEXT', label: 'Local Typography',
    x: 50, y: 620, width: 280, height: 60, rotation: 0, visible: true, locked: false, opacity: 1,
    text: 'Local Typography sample', fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 16,
    lineHeight: 24, lineHeightPx: 24, lineHeightUnit: 'PIXELS', letterSpacing: 0, letterSpacingUnit: 'PIXELS',
    textAutoResize: 'NONE', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP',
    fills: [{ type: 'SOLID', opacity: 1, visible: true, color: '#EEEEEE' }],
    variableBindings: [{ field: 'FUTURE_TEXT_FIELD', value: { stringValue: 'kept' }, privateBinding: { retained: true } }],
    privateLocalTypography: { retained: ['geometry', 'bindings', 'history', 'reload'] } };
  const native = createLocalObjectRecordUtils({ state: { localObjects: [local] }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: () => null, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#303745', rgbaParts: () => ({ r: 48, g: 55, b: 69, a: 1 }) });
  fixture.figmigEditorState = { version: 4, updatedAt: 1, fileName: TYPOGRAPHY_FIXTURE_NAME, comments: [], rulerGuides: [],
    documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [], localObjects: native.normalizeLocalObjectsCollection([local]) };
  return fixture;
}

export async function checkInspectorTypography({ page, checks, shot: capture, emitArtifact = async () => {} }) {
  const original = new URL(page.url());
  assert.equal(original.protocol, 'http:'); assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(original.hostname));
  assert.equal(original.pathname, '/design/'); assert.equal(original.searchParams.get('audit'), '1');
  assert.equal(original.searchParams.get('manifest'), '/fixture.json');
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-player']) assert.equal(original.searchParams.has(key), false);
  const manifestUrl = new URL('/fixture.json', original).href, fixture = await (await page.request.get(manifestUrl)).json();
  assert.equal(fixture.meta?.migration_fixture, TYPOGRAPHY_FIXTURE_MARKER);
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => window.FigmaViewerRuntime && document.getElementById('viewport')?.getAttribute('aria-busy') !== 'true');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const visualReadiness = [], recordEvidence = [], generatedStyleIdentities = [], generatedVariableIdentities = [];
  const shot = async name => {
    // Persistence and two animation frames do not prove that the replacement
    // document raster has painted. Use the same native reveal barrier in both
    // source and production, without modifying render or font ownership.
    const beforeReady = await page.evaluate(() => window.FigmaViewerApp.isDocumentRevealReady());
    const ready = await page.evaluate(async () => {
      await document.fonts.ready;
      const revealed = await window.FigmaViewerApp.waitForDocumentRevealReady(15000, { requireIdle: true });
      const result = await window.FigmaViewerApp.waitForInitialRenderSettled({ timeoutMs: 15000, progressiveAssets: false });
      return { revealed, ready: result.ready, rasterReady: result.rasterReady, fontReady: result.fontReady,
        pendingRaster: result.pendingRaster, pendingAssets: result.pendingAssetCount,
        pendingBitmaps: result.pendingBitmaps, pendingNodeImages: result.pendingNodeImages, failedResources: result.failedResources,
        timedOut: result.timedOut === true,
        engines: ['scene-gpu-layer', 'scene-gpu-overlay-layer'].map(id => document.getElementById(id)?.getAttribute('data-engine-runtime')) };
    });
    visualReadiness.push({ name, beforeReady, ...ready });
    assert.equal(ready.timedOut, false, `${name}: native document reveal timed out`);
    assert.equal(ready.revealed && ready.ready && ready.rasterReady && ready.fontReady, true, `${name}: document visual must be ready`);
    assert.equal(ready.pendingRaster, false, `${name}: replacement document raster must be idle`);
    assert.equal(ready.pendingAssets + ready.pendingBitmaps + ready.pendingNodeImages + ready.failedResources, 0, `${name}: document resources must be ready`);
    assert.deepEqual(ready.engines, ['wasm', 'wasm'], `${name}: both actual render hosts retain WASM`);
    const persisted = await persistedScene();
    recordEvidence.push({ name, records: [...await records()], variables: persisted?.variableState || null, history: persisted?.historyState || null });
    return capture(name);
  };
  const select = async (id, modifiers = []) => { await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers }); await settle(); };
  const root = page.locator('[data-inspector-typography-root]'), field = property => root.locator(`[data-inspector-typography-field="${property}"]`);
  const persistedScene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(store => Object.keys(store)
      .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
      .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, TYPOGRAPHY_FIXTURE_NAME);
  const records = async () => {
    const scene = await persistedScene();
    const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
    for (const node of scene?.documentState?.updatedNodes || []) nodes.set(node.id, expandPersistedNodeRecord(node, nodes.get(node.id)));
    for (const node of scene?.documentState?.addedNodes || []) nodes.set(node.id, structuredClone(node));
    for (const id of scene?.documentState?.removedNodeIds || []) nodes.delete(id);
    for (const local of scene?.localObjects ?? fixture.figmigEditorState.localObjects) nodes.set(`layer-local:${local.id}`, structuredClone(local));
    return nodes;
  };
  const historyCount = async () => (await persistedScene())?.historyState?.undo?.length || 0;
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value instanceof Map ? [...value] : value).slice(0, 2000)}`);
  };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle(); };
  const roundTrip = async (name, invoke, accept) => {
    const before = await records(); await invoke(); await settle();
    const after = await eventually(records, accept, `${name} native persistence`); await shot(name);
    await history(false); await eventually(records, value => isDeepStrictEqual(value, before), `${name} one Undo restores complete records`);
    await history(true); await eventually(records, value => isDeepStrictEqual(value, after), `${name} one Redo restores complete records`);
    await history(false); await eventually(records, value => isDeepStrictEqual(value, before), `${name} cleanup Undo`);
  };
  let failure;
  try {
    await page.goto(manifestUrl); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const next = new URL(original); next.searchParams.delete('restore-local-scene'); next.hash = 'page=page-1';
    await page.goto(next.href); await settle(); await select('typography-a');
    assert.equal(await root.count(), 1); assert.equal(await field('fontSize').inputValue(), '16');
    assert.equal(await root.locator('[data-design-property]').count(), 0);
    await shot('typography-core'); checks.push('One mounted retained Typography section uses typed fields without native scalar delegates');
    const stylesBefore = await records(), stylesHistoryBefore = await historyCount();
    await root.getByRole('button', { name: 'Typography, Apply styles', exact: true }).click();
    const textStyles = page.getByRole('dialog', { name: 'Text styles', exact: true }); await textStyles.waitFor();
    assert.equal(await textStyles.getAttribute('data-inspector-typography-styles') !== null, true);
    assert.equal(await textStyles.locator('[data-design-action], [data-design-text-style-search], [data-design-style-picker-action]').count(), 0);
    assert.ok(await textStyles.getByRole('rowheader').count() > 0);
    const retainedStyleSearch = await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).elementHandle();
    await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).fill('subtitle');
    const searchedStyleNames = await eventually(() => textStyles.locator('.design-text-style-row-name').allTextContents(),
      names => names.length > 0 && names.every(name => /subtitle/i.test(name)), 'Native Text style search publication');
    await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).press('Home');
    assert.equal(await retainedStyleSearch.evaluate(input => input.isConnected && input === document.activeElement && input.selectionStart === 0), true);
    await retainedStyleSearch.dispose(); await shot('typography-text-style-react-catalog');
    await textStyles.getByRole('button', { name: 'Close', exact: true }).click();
    assert.ok(isDeepStrictEqual(await records(), stylesBefore)); assert.equal(await historyCount(), stylesHistoryBefore);
    checks.push('The retained Atomic Text styles picker reads one detached shared native catalog, preserves search/caret and grouping, and has no scalar/native delegates or record/history writes');
    await roundTrip('typography-preset-native-command', async () => {
      await root.getByRole('button', { name: 'Typography, Apply styles', exact: true }).click();
      await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).fill('subtitle1-b');
      await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).press('Enter');
    }, value => value.get('typography-a').fontSize === 24 && value.get('typography-a').lineHeight === 46 && value.get('typography-a').fontWeight === 700);
    checks.push('The React preset choice uses the shared native mutation and produces one complete-record Undo/Redo');
    await roundTrip('typography-font-size-live', async () => {
      const retained = await field('fontSize').elementHandle();
      await field('fontSize').fill('18'); await field('fontSize').fill('20 + 4');
      assert.equal(await retained.evaluate(input => input.isConnected && input === document.activeElement), true);
      await retained.dispose();
      await field('fontSize').press('Enter');
    }, value => value.get('typography-a').fontSize === 24);
    checks.push('Consecutive live size edits retain focus and produce one native full-record Undo/Redo');
    await roundTrip('typography-percent-line-height', async () => { await field('lineHeight').fill('125%'); await field('lineHeight').press('Enter'); },
      value => value.get('typography-a').lineHeightUnit === 'PERCENT' && value.get('typography-a').lineHeightPercent === 125);
    await roundTrip('typography-auto-line-height', async () => { await field('lineHeight').fill('Auto'); await field('lineHeight').press('Enter'); },
      value => value.get('typography-a').lineHeightUnit === 'AUTO');
    const beforeEscape = await records(), historyBeforeEscape = await historyCount();
    await field('letterSpacing').fill('-2px');
    await field('letterSpacing').press('Escape');
    await settle();
    assert.equal(await field('letterSpacing').evaluate(input => input === document.activeElement), false);
    await eventually(records, value => isDeepStrictEqual(value, beforeEscape), 'Escape restores tracking before blur');
    assert.equal(await historyCount(), historyBeforeEscape);
    await roundTrip('typography-negative-tracking', async () => { await field('letterSpacing').fill('-2px'); await field('letterSpacing').press('Enter'); },
      value => value.get('typography-a').letterSpacing === -2 && value.get('typography-a').letterSpacingUnit === 'PIXELS');
    checks.push('Percent, Auto and negative pixel metrics preserve authored units; Escape cancels without adding history');
    const beforeInvalid = await records(); await field('fontSize').fill('20garbage');
    assert.equal(await field('fontSize').getAttribute('aria-invalid'), 'true'); await field('fontSize').press('Enter'); await settle();
    assert.ok(isDeepStrictEqual(await records(), beforeInvalid)); checks.push('An invalid expression cannot write a document record');
    await roundTrip('typography-horizontal-align', () => root.getByRole('radio', { name: 'Align center', exact: true }).click(),
      value => value.get('typography-a').textAlignHorizontal === 'CENTER');
    checks.push('React alignment executes the real native command and one complete-record Undo/Redo');
    const familyTrigger = root.getByRole('combobox', { name: 'Font family', exact: true }), styleTrigger = root.getByRole('combobox', { name: 'Font style', exact: true });
    const familyMenu = page.locator('[data-inspector-typography-font-menu="family"]'), styleMenu = page.locator('[data-inspector-typography-font-menu="style"]');
    const fontSearch = familyMenu.getByRole('searchbox', { name: 'Search fonts', exact: true });
    const openFamily = async () => { await familyTrigger.click(); await familyMenu.waitFor(); };
    await openFamily(); await shot('typography-family-react');
    assert.equal(await fontSearch.inputValue(), 'Arial'); assert.equal(await familyMenu.getByRole('option').count(), 6);
    assert.equal(await familyMenu.locator('[data-design-action], [data-design-menu-option], [data-design-font-family-search]').count(), 0);
    const searchHandle = await fontSearch.elementHandle(), beforeSearch = await records();
    await fontSearch.fill('times'); await fontSearch.fill('times new'); await page.keyboard.press('Home');
    assert.equal(await fontSearch.evaluate(input => input.selectionStart), 0);
    assert.equal(await searchHandle.evaluate(input => input.isConnected && input === document.activeElement), true);
    await searchHandle.dispose(); assert.equal(await familyMenu.getByRole('option').count(), 1);
    await shot('typography-family-search'); assert.ok(isDeepStrictEqual(await records(), beforeSearch));
    await familyMenu.getByRole('button', { name: 'Clear search', exact: true }).click();
    assert.equal(await fontSearch.inputValue(), ''); assert.equal(await fontSearch.evaluate(input => input === document.activeElement), true);
    assert.equal(await familyMenu.getByRole('combobox', { name: 'Font set', exact: true }).count(), 0);
    await page.keyboard.press('Escape'); assert.equal(await familyTrigger.evaluate(button => button === document.activeElement), true);
    checks.push('React font search retains the actual input and caret, never writes on search/hover, and restores trigger focus');
    await openFamily(); const setTrigger = familyMenu.getByRole('combobox', { name: 'Font set', exact: true });
    const setMenu = page.locator('[data-inspector-typography-font-set]');
    for (const [label, count] of [['In this file', 0], ['Popular fonts', 3], ['Google fonts', 4], ['Variable fonts', 0], ['Installed by you', 2], ['All fonts', 6]]) {
      await setTrigger.click(); await setMenu.waitFor(); await shot(`typography-font-set-${label.toLowerCase().replaceAll(' ', '-')}`);
      await setMenu.getByRole('option', { name: label, exact: true }).click();
      assert.equal(await familyMenu.getByRole('option').count(), count); assert.equal(await setTrigger.evaluate(button => button === document.activeElement), true);
    }
    await setTrigger.click(); await page.keyboard.press('End');
    assert.equal(await setMenu.getByRole('option', { name: 'Installed by you', exact: true }).evaluate(button => button === document.activeElement), true);
    await page.keyboard.press('Escape'); assert.equal(await familyMenu.count(), 1); assert.equal(await setMenu.count(), 0);
    await page.keyboard.press('Escape'); assert.equal(await familyMenu.count(), 0);
    assert.ok(isDeepStrictEqual(await records(), beforeSearch));
    checks.push('All six font filters and nested keyboard/Escape focus work without a document or history write');
    await roundTrip('typography-family-native-command', async () => {
      await openFamily(); await fontSearch.fill('times'); await fontSearch.press('ArrowDown'); await fontSearch.press('Enter');
      assert.equal(await familyMenu.count(), 0);
    }, value => value.get('typography-a').fontFamily === 'Times New Roman');
    await roundTrip('typography-style-native-command', async () => {
      await styleTrigger.click(); await styleMenu.waitFor(); await shot('typography-style-react');
      await styleMenu.getByRole('option', { name: 'Bold', exact: true }).click();
    }, value => value.get('typography-a').fontStyle === 'Bold' && value.get('typography-a').fontWeight === 700);
    checks.push('React family/style choices use captured native records, numeric weight and one complete-record Undo/Redo');
    await styleTrigger.click(); await styleMenu.waitFor();
    await page.waitForFunction(() => !!document.activeElement?.closest('[data-inspector-typography-font-menu="style"]'));
    await page.keyboard.press('End'); await page.keyboard.press('ArrowUp');
    assert.equal(await styleMenu.getByRole('option', { name: 'Variable font axes…', exact: true }).evaluate(button => button === document.activeElement), true);
    await styleMenu.getByRole('option', { name: 'Extra Bold', exact: true }).hover();
    assert.equal(await styleMenu.getByRole('option', { name: 'Variable font axes…', exact: true }).evaluate(button => button === document.activeElement), true);
    const fontAxesBefore = await page.evaluate(() => window.FigmigEditorUI.readInspectorTypographyUi());
    await page.keyboard.press('Enter');
    try { await page.locator('[data-inspector-typography-settings-root]').waitFor(); }
    catch (error) {
      const after = await page.evaluate(() => ({ ui: window.FigmigEditorUI.readInspectorTypographyUi(),
        focus: document.activeElement?.outerHTML?.slice(0, 500) }));
      const detail = `\nFont axes UI transition: ${JSON.stringify({ before: fontAxesBefore, after })}`;
      error.message += detail; error.stack += detail; await shot('typography-font-axes-transition-failed'); throw error;
    }
    assert.equal(await styleMenu.count(), 0); await shot('typography-variable-axes-react'); await page.keyboard.press('Escape');
    assert.ok(isDeepStrictEqual(await records(), beforeSearch));
    checks.push('Font style keyboard opens the focused Variable axes even after a different pointer highlight, without writing a font record');
    await openFamily(); await select('typography-b'); assert.equal(await familyMenu.count(), 0);
    await select('typography-a'); await openFamily(); await familyTrigger.click(); assert.equal(await familyMenu.count(), 0);
    assert.ok(isDeepStrictEqual(await records(), beforeSearch));
    checks.push('Real selection replacement and repeated trigger activation retire the captured font menu without writes');
    const fontVariableMenu = page.locator('[data-inspector-typography-variable-menu="fontStyle"]');
    const fontVariableSearch = fontVariableMenu.getByRole('textbox', { name: 'Search', exact: true });
    const openFontVariable = async () => {
      if (await styleTrigger.getAttribute('data-design-menu-trigger') === 'typography-font-style-variable') await styleTrigger.click();
      else {
        await styleTrigger.click(); await styleMenu.waitFor();
        await page.waitForFunction(() => !!document.activeElement?.closest('[data-inspector-typography-font-menu="style"]'));
        await page.keyboard.press('End');
        assert.equal(await styleMenu.getByRole('option', { name: 'Apply variable…', exact: true }).evaluate(button => button === document.activeElement), true);
        await page.keyboard.press('Enter');
      }
      await fontVariableMenu.waitFor();
      assert.equal(await styleMenu.count(), 0);
    };
    const beforeFontVariableBrowse = await records(), beforeFontVariableHistory = await historyCount();
    await openFontVariable(); await shot('typography-font-variable-react');
    assert.equal(await fontVariableMenu.locator('[data-design-action], [data-design-menu-option], [data-design-variable-search], [data-variable-picker-popover]').count(), 0);
    const fontVariableRows = fontVariableMenu.getByRole('listbox', { name: 'Font style variables', exact: true });
    await emitArtifact('typography-font-variable-offered.json', JSON.stringify(await fontVariableRows.getByRole('option').evaluateAll(rows => rows.map(row => ({
      name: row.querySelector('.design-text-variable-row-name')?.textContent || '',
      value: row.querySelector('.design-text-variable-row-value')?.textContent || '', disabled: row.getAttribute('aria-disabled') === 'true',
    }))), null, 2) + '\n');
    // The normal bootstrap also supplies native library String definitions.
    // Retain those; assert the authored compatibility controls explicitly.
    const fontVariableNames = await fontVariableRows.locator('.design-text-variable-row-name').allTextContents();
    for (const name of ['Bold', 'Italic']) assert.equal(fontVariableNames.filter(value => value === name).length, 1);
    for (const name of ['Scoped', 'Deleted', 'Unpublished', 'Size', 'Height', 'Tracking']) assert.equal(fontVariableNames.includes(name), false);
    const retainedFontSearch = await fontVariableSearch.elementHandle();
    await fontVariableSearch.fill('bold'); await fontVariableSearch.press('ArrowLeft');
    assert.equal(await retainedFontSearch.evaluate(input => input.isConnected && input === document.activeElement && input.selectionStart === 3), true);
    await retainedFontSearch.dispose();
    const fontMenuRect = await fontVariableMenu.boundingBox();
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    assert.ok(Math.abs(fontMenuRect.y + fontMenuRect.height - (viewportHeight - 16)) <= 1, 'String search preserves the native bottom anchor as its result height changes');
    assert.equal(await fontVariableMenu.locator('.design-layout-guide-variable-head').count(), 0, 'The String picker does not acquire the numeric picker drag affordance');
    assert.equal(await fontVariableMenu.locator('.design-text-variable-collection').count(), 0);
    assert.equal(await fontVariableMenu.getByRole('option').count(), 1);
    const fontVariableSet = fontVariableMenu.getByRole('combobox', { name: 'Variable set', exact: true });
    const fontVariableSets = fontVariableMenu.getByRole('listbox', { name: 'Variable set options', exact: true });
    for (const [label, count] of [['Created in this file', 1], ['iOS and iPadOS 27', 0], ['Material 3 Design Kit', 0], ['Simple Design System', 0], ['All libraries', 1]]) {
      await fontVariableSet.click(); await fontVariableSets.getByRole('option', { name: label, exact: true }).click();
      assert.equal(await fontVariableSearch.inputValue(), 'bold');
      assert.equal(await fontVariableMenu.getByRole('listbox', { name: 'Font style variables', exact: true }).getByRole('option').count(), count);
      assert.equal(await fontVariableSet.evaluate(button => button === document.activeElement), true);
    }
    await fontVariableSet.click(); await page.keyboard.press('End'); await shot('typography-font-variable-sets');
    await page.keyboard.press('Escape'); assert.equal(await fontVariableMenu.count(), 1);
    await page.keyboard.press('Escape'); assert.equal(await fontVariableMenu.count(), 0);
    assert.ok(isDeepStrictEqual(await records(), beforeFontVariableBrowse)); assert.equal(await historyCount(), beforeFontVariableHistory);
    checks.push('Style-menu keyboard opens the shared React String catalog with native type/scope/publication filtering, retained search/caret and all five sets without records or history');
    await roundTrip('typography-font-variable-native-command', async () => {
      await openFontVariable(); await fontVariableSearch.fill('bold'); await fontVariableSearch.press('Enter');
      assert.equal(await fontVariableMenu.count(), 0);
      assert.equal(await styleTrigger.getAttribute('data-design-menu-trigger'), 'typography-font-style-variable');
    }, value => value.get('typography-a').fontStyle === 'Bold' && value.get('typography-a').fontWeight === 700
      && value.get('typography-a').fontStyleVariableId === 'type-style-bold'
      && value.get('typography-a').boundFontStyleVariableId === 'type-style-bold'
      && value.get('typography-a').variableBindings?.some(binding => binding.field === 'FONT_STYLE' && binding.value?.aliasId === 'type-style-bold' && binding.value?.resolvedType === 'STRING'));
    checks.push('The shared String choice binds the actual Text style, numeric weight and complete alias record in one native Undo/Redo');
    await openFontVariable(); await select('typography-b'); assert.equal(await fontVariableMenu.count(), 0);
    await select('typography-a'); assert.ok(isDeepStrictEqual(await records(), beforeFontVariableBrowse));
    await select('typography-unavailable'); const unavailableBefore = await records(), unavailableHistory = await historyCount();
    await openFontVariable();
    const unavailable = fontVariableMenu.getByRole('option', { name: 'Unpublished · Unavailable', exact: true });
    assert.equal(await unavailable.isDisabled(), true); assert.equal(await unavailable.getAttribute('aria-selected'), 'true');
    await fontVariableSearch.fill('unpublished'); await fontVariableSearch.press('Enter');
    assert.equal(await fontVariableMenu.count(), 1); await shot('typography-font-variable-unavailable'); await page.keyboard.press('Escape');
    assert.ok(isDeepStrictEqual(await records(), unavailableBefore)); assert.equal(await historyCount(), unavailableHistory);
    checks.push('A currently bound unpublished String remains visible and unavailable; selection replacement and rejected Enter make no record or history writes');
    await select('typography-a');
    const numberMenu = page.locator('[data-inspector-typography-variable-menu]');
    const numberTrigger = property => root.locator(`[data-design-menu-trigger="typography-${property}-variable"]`);
    const openNumberMenu = async property => { await numberTrigger(property).locator('..').hover(); await numberTrigger(property).click(); await numberMenu.waitFor(); };
    await openNumberMenu('fontSize'); await shot('typography-number-variable-react');
    assert.equal(await numberMenu.locator('[data-design-action], [data-design-menu-option], [data-design-variable-search], [data-variable-picker-popover]').count(), 0);
    assert.equal(await numberMenu.getByRole('listbox', { name: 'Font size variables', exact: true }).getByRole('option').count(), 2);
    const numberSearch = numberMenu.getByRole('textbox', { name: 'Search', exact: true }), numberSearchHandle = await numberSearch.elementHandle(), beforeNumberSearch = await records();
    await numberSearch.fill('size'); await numberSearch.fill('size large'); await numberSearch.press('Home');
    assert.equal(await numberSearch.evaluate(input => input.selectionStart), 0);
    assert.equal(await numberSearchHandle.evaluate(input => input.isConnected && input === document.activeElement), true); await numberSearchHandle.dispose();
    assert.equal(await numberMenu.getByRole('listbox', { name: 'Font size variables', exact: true }).getByRole('option').count(), 1);
    const variableSet = numberMenu.getByRole('combobox', { name: 'Variable set', exact: true }), variableSets = numberMenu.getByRole('listbox', { name: 'Variable set options', exact: true });
    for (const [label, count] of [['Created in this file', 1], ['iOS and iPadOS 27', 0], ['Material 3 Design Kit', 0], ['Simple Design System', 0], ['All libraries', 1]]) {
      await variableSet.click(); await variableSets.waitFor(); await variableSets.getByRole('option', { name: label, exact: true }).click();
      assert.equal(await numberSearch.inputValue(), 'size large'); assert.equal(await numberMenu.getByRole('listbox', { name: 'Font size variables', exact: true }).getByRole('option').count(), count);
      assert.equal(await variableSet.evaluate(button => button === document.activeElement), true);
    }
    await variableSet.click(); await page.keyboard.press('End');
    assert.equal(await variableSets.getByRole('option', { name: 'Simple Design System', exact: true }).evaluate(button => button === document.activeElement), true);
    await shot('typography-number-variable-sets'); await page.keyboard.press('Escape'); assert.equal(await numberMenu.count(), 1); await page.keyboard.press('Escape');
    assert.equal(await numberMenu.count(), 0); assert.equal(await numberTrigger('fontSize').evaluate(button => button === document.activeElement), true);
    assert.ok(isDeepStrictEqual(await records(), beforeNumberSearch));
    checks.push('React number-variable catalogs respect scope/deletion, retain search/caret and all five filters with nested Escape focus and no record writes');
    await roundTrip('typography-number-variable-size', async () => { await openNumberMenu('fontSize'); await numberSearch.fill('size large'); await numberSearch.press('Enter'); },
      value => value.get('typography-a').fontSize === 32 && value.get('typography-a').variableBindings?.some(binding => binding.field === 'FONT_SIZE' && binding.value?.aliasId === 'type-size-large'));
    await roundTrip('typography-number-variable-height', async () => { await openNumberMenu('lineHeight'); await numberMenu.getByRole('option', { name: /Height/ }).click(); },
      value => value.get('typography-a').lineHeight === 36 && value.get('typography-a').lineHeightUnit === 'PIXELS' && value.get('typography-a').variableBindings?.some(binding => binding.field === 'LINE_HEIGHT' && binding.value?.aliasId === 'type-height'));
    await roundTrip('typography-number-variable-tracking', async () => { await openNumberMenu('letterSpacing'); await numberMenu.getByRole('option', { name: /Tracking/ }).click(); },
      value => value.get('typography-a').letterSpacing === 1.5 && value.get('typography-a').variableBindings?.some(binding => binding.field === 'LETTER_SPACING' && binding.value?.aliasId === 'type-tracking'));
    checks.push('Actual size/line-height/tracking aliases resolve into native records and each produces one complete-record Undo/Redo');
    await openNumberMenu('fontSize'); await select('typography-b'); assert.equal(await numberMenu.count(), 0);
    await select('typography-a'); await openNumberMenu('fontSize'); await numberTrigger('fontSize').focus(); await numberTrigger('fontSize').press('Enter'); assert.equal(await numberMenu.count(), 0);
    assert.equal(await page.locator('[data-local-text-editor-shell="true"]').count(), 0, 'Keyboard activation of a variable trigger must not also start the Canvas text editor');
    assert.ok(isDeepStrictEqual(await records(), beforeNumberSearch));
    checks.push('Actual Layers selection and repeated keyboard trigger closure retire numeric variable leases without a native write');
    await openNumberMenu('fontSize'); const variablePositionBefore = await numberMenu.boundingBox();
    const numberHead = numberMenu.locator('.design-layout-guide-variable-head'), numberHeadBox = await numberHead.boundingBox();
    const dragX = numberHeadBox.x + numberHeadBox.width / 2, dragY = numberHeadBox.y + 4;
    const dragTarget = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.outerHTML?.slice(0, 550), { x: dragX, y: dragY });
    await page.mouse.move(dragX, dragY); await page.mouse.down();
    const dragDown = await page.evaluate(() => ({ ui: window.FigmigEditorUI.readInspectorTypographyUi(), captures: [...document.querySelectorAll('.design-layout-guide-variable-head')].map(element => element.hasPointerCapture(1)) }));
    await page.mouse.move(dragX - 70, dragY - 50, { steps: 4 });
    let variablePositionMoved;
    try { variablePositionMoved = await numberMenu.boundingBox(); }
    catch (error) { error.stack += `\nNumeric picker drag: ${JSON.stringify({ head: numberHeadBox, target: dragTarget, down: dragDown, after: await page.evaluate(() => window.FigmigEditorUI.readInspectorTypographyUi()) })}`; throw error; }
    assert.ok(variablePositionMoved.x < variablePositionBefore.x - 50 && variablePositionMoved.y < variablePositionBefore.y - 30);
    await page.mouse.up(); await page.keyboard.press('Escape'); await openNumberMenu('fontSize');
    const variablePositionReopened = await numberMenu.boundingBox(); assert.equal(variablePositionReopened.x, variablePositionMoved.x); assert.equal(variablePositionReopened.y, variablePositionMoved.y);
    await shot('typography-number-variable-moved'); await page.keyboard.press('Escape'); assert.ok(isDeepStrictEqual(await records(), beforeNumberSearch));
    checks.push('Numeric picker header drag/reopen retains clamped UI position independently of document and history');
    const settingsMenu = page.locator('[data-inspector-typography-settings-root]');
    const openSettings = async (tab = 'Basics') => {
      await root.getByRole('button', { name: 'Type settings', exact: true }).click(); await settingsMenu.waitFor();
      if (tab !== 'Basics') await settingsMenu.getByRole('tab', { name: tab, exact: true }).click();
    };
    const closeSettings = () => settingsMenu.getByRole('button', { name: 'Close', exact: true }).click();
    const settingField = property => settingsMenu.locator(`[data-inspector-typography-setting-field="${property}"]`);
    await openSettings(); await shot('typography-settings-react');
    assert.equal(await settingsMenu.locator('[data-design-action], [data-design-typography-field], [data-design-menu-option], [data-design-typography-tab]').count(), 0);
    await page.keyboard.press('Escape');
    await roundTrip('typography-settings-decoration', async () => {
      await openSettings(); await settingsMenu.getByRole('radiogroup', { name: 'Decoration', exact: true }).getByRole('radio', { name: 'Underline', exact: true }).click(); await closeSettings();
    }, value => value.get('typography-a').textDecoration === 'UNDERLINE');
    await roundTrip('typography-settings-case', async () => {
      await openSettings(); await settingsMenu.getByRole('radio', { name: 'Uppercase', exact: true }).click(); await closeSettings();
    }, value => value.get('typography-a').textCase === 'UPPER' && value.get('typography-a').text === fixture.nodes[0].text);
    await roundTrip('typography-settings-paragraph-spacing', async () => {
      await openSettings(); const handle = await settingField('paragraphSpacing').elementHandle();
      await settingField('paragraphSpacing').fill('20'); await settingField('paragraphSpacing').fill('25+5px');
      assert.equal(await handle.evaluate(input => input.isConnected && input === document.activeElement), true); await handle.dispose();
      await settingField('paragraphSpacing').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').paragraphSpacing === 30);
    checks.push('React Type settings Basics writes captured decoration/case/paragraph records with retained input and one native Undo/Redo');
    await roundTrip('typography-settings-feature', async () => {
      await openSettings('Details'); await shot('typography-settings-details');
      await settingsMenu.getByRole('radiogroup', { name: 'Kerning pairs', exact: true }).getByRole('radio', { name: 'Disabled', exact: true }).click(); await closeSettings();
    }, value => value.get('typography-a').textFeatures?.kern === false);
    await roundTrip('typography-settings-paragraph-indent', async () => {
      await openSettings('Details'); await settingField('paragraphIndent').fill('-4px'); await settingField('paragraphIndent').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').paragraphIndent === -4);
    await roundTrip('typography-settings-weight', async () => {
      await openSettings('Variable'); await shot('typography-settings-variable');
      await settingField('fontWeight').fill('600+88'); await settingField('fontWeight').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').fontWeight === 688);
    await roundTrip('typography-settings-slant', async () => {
      await openSettings('Variable'); await settingField('fontSlant').fill('-4.5'); await settingField('fontSlant').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').fontSlant === -4.5);
    checks.push('Details feature/indent and Variable weight/slant use real native records and one complete-record Undo/Redo');
    await openSettings('Variable'); const invalidAdvanced = await records();
    await settingField('fontWeight').fill('600garbage'); assert.equal(await settingField('fontWeight').getAttribute('aria-invalid'), 'true');
    await settingField('fontWeight').press('Enter'); await closeSettings(); assert.ok(isDeepStrictEqual(await records(), invalidAdvanced));
    await openSettings(); await settingsMenu.getByRole('tab', { name: 'Basics', exact: true }).focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await settingsMenu.getByRole('tab', { name: 'Details', exact: true }).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End'); assert.equal(await settingsMenu.getByRole('tab', { name: 'Variable', exact: true }).getAttribute('aria-selected'), 'true');
    await closeSettings();
    checks.push('Retained React tabs own keyboard focus and advanced fields reject incomplete expressions without writes');
    const underlineOriginal = await records();
    await openSettings(); await settingsMenu.getByRole('radiogroup', { name: 'Decoration', exact: true }).getByRole('radio', { name: 'Underline', exact: true }).click(); await closeSettings(); await settle();
    const openUnderline = async () => { await openSettings(); await settingsMenu.getByRole('button', { name: 'Underline details', exact: true }).click(); };
    await roundTrip('typography-settings-underline-style', async () => {
      await openUnderline(); await shot('typography-settings-underline'); await settingsMenu.getByRole('radio', { name: 'Dotted', exact: true }).click(); await closeSettings();
    }, value => value.get('typography-a').textDecorationStyle === 'DOTTED');
    await roundTrip('typography-settings-underline-thickness', async () => {
      await openUnderline(); await settingField('textDecorationThickness').fill('3+1px'); await settingField('textDecorationThickness').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').textDecorationThickness === 4);
    await roundTrip('typography-settings-underline-offset', async () => {
      await openUnderline(); await settingField('textDecorationOffset').fill('5.5px'); await settingField('textDecorationOffset').press('Enter'); await closeSettings();
    }, value => value.get('typography-a').textDecorationOffset === 5.5);
    await openUnderline(); await settingsMenu.getByRole('button', { name: 'Back', exact: true }).click();
    assert.equal(await settingsMenu.getAttribute('data-design-type-settings-path'), 'root'); await closeSettings();
    await history(false); await eventually(records, value => isDeepStrictEqual(value, underlineOriginal), 'underline seed cleanup');
    checks.push('Underline drill-in/back, style, thickness and offset preserve authored values and native full-record history');
    const beforeHeldSettings = await records(); await openSettings('Variable'); await settingField('fontWeight').fill('720');
    await select('typography-b'); assert.equal(await settingsMenu.count(), 0);
    await eventually(records, value => isDeepStrictEqual(value, beforeHeldSettings), 'selection cancels held advanced preview');
    await select('typography-a');
    checks.push('A real selection transition cancels a held Type settings preview and restores the complete original records');
    await openSettings('Variable'); const beforeAdvancedEscape = await records(); await settingField('fontWeight').fill('720');
    await settingField('fontWeight').press('Escape'); assert.equal(await settingsMenu.count(), 1);
    await eventually(records, value => isDeepStrictEqual(value, beforeAdvancedEscape), 'advanced Escape cancels preview'); await closeSettings();
    await openSettings('Variable'); const heldRangeBefore = await records();
    await settingsMenu.locator('[data-inspector-typography-setting-range="fontWeight"]').focus(); await page.keyboard.down('ArrowRight');
    await page.keyboard.press('Escape'); await page.keyboard.up('ArrowRight');
    await eventually(records, value => isDeepStrictEqual(value, heldRangeBefore), 'held range Escape restores complete records');
    assert.equal(await settingsMenu.count(), 1); await closeSettings();
    await roundTrip('typography-settings-range-keyboard', async () => {
      await openSettings('Variable'); await settingsMenu.locator('[data-inspector-typography-setting-range="fontWeight"]').press('ArrowRight'); await closeSettings();
    }, value => value.get('typography-a').fontWeight === 401);
    await roundTrip('typography-settings-outside-commit', async () => {
      await openSettings('Variable'); await settingField('fontWeight').fill('720');
      await page.locator('[data-design-section="appearance"] .design-section-heading').click(); assert.equal(await settingsMenu.count(), 0);
    }, value => value.get('typography-a').fontWeight === 720);
    checks.push('Advanced Escape cancels its preview, range keys stay isolated from canvas shortcuts, and a plain outside click commits after its target runs');
    await select('typography-b', [modifier]); assert.equal(await field('fontSize').count(), 0);
    await roundTrip('typography-mixed-line-height', async () => { await field('lineHeight').fill('32px'); await field('lineHeight').press('Enter'); },
      value => ['typography-a', 'typography-b'].every(id => value.get(id).lineHeightPx === 32));
    checks.push('Actual Layers multi-selection edits both Text records in one native history action');
    await select('typography-path'); assert.equal(await root.getByRole('radio', { name: 'Align justified', exact: true }).count(), 1);
    await roundTrip('typography-path-flip', () => root.getByRole('button', { name: 'Flip text orientation', exact: true }).click(),
      value => value.get('typography-path').textPathFlipped === true);
    checks.push('Actual path Text retains four horizontal choices and native orientation Undo/Redo');
    await select('typography-locked'); const lockedBefore = await records();
    assert.equal(await field('fontSize').isDisabled(), true);
    await openFamily(); await fontSearch.fill('times'); await fontSearch.press('Enter');
    assert.equal(await familyMenu.count(), 1); await shot('typography-locked-font-inspection'); await page.keyboard.press('Escape');
    await root.getByRole('button', { name: 'Type settings', exact: true }).click();
    await settingsMenu.waitFor();
    assert.equal(await settingsMenu.getByRole('radio', { name: 'Underline', exact: true }).isDisabled(), true);
    await shot('typography-locked-inspection'); await page.keyboard.press('Escape');
    assert.ok(isDeepStrictEqual(await records(), lockedBefore));
    checks.push('Locked Text retains descriptive Type settings inspection while mutation fields stay disabled and records stay unchanged');
    await openNumberMenu('fontSize'); await numberSearch.fill('size'); await shot('typography-number-variable-locked');
    await numberSearch.press('Enter'); assert.equal(await numberMenu.count(), 1); assert.equal(await numberMenu.getByRole('button', { name: 'New variable', exact: true }).getAttribute('aria-disabled'), 'true');
    await page.keyboard.press('Escape'); assert.ok(isDeepStrictEqual(await records(), lockedBefore));
    checks.push('Locked Text can inspect numeric variable catalogs while Enter/apply/create remain fenced without record writes');
    await openFontVariable(); await fontVariableSearch.fill('bold'); await fontVariableSearch.press('Enter');
    assert.equal(await fontVariableMenu.count(), 1);
    assert.equal(await fontVariableMenu.getByRole('button', { name: 'New variable', exact: true }).getAttribute('aria-disabled'), 'true');
    await shot('typography-font-variable-locked'); await page.keyboard.press('Escape');
    assert.ok(isDeepStrictEqual(await records(), lockedBefore));
    checks.push('Locked Text can inspect the shared String catalog through the real Style menu while Apply/Create stay fenced');
    await select('typography-a'); await openFamily(); await fontSearch.fill('times'); await fontSearch.press('Enter');
    await styleTrigger.click(); await styleMenu.getByRole('option', { name: 'Italic', exact: true }).click();
    await field('fontSize').fill('28'); await field('fontSize').press('Enter'); await settle();
    await eventually(records, value => value.get('typography-a').fontSize === 28, 'reload baseline persistence');
    await page.reload(); await settle(); await select('typography-a'); assert.equal(await field('fontSize').inputValue(), '28');
    assert.match(await familyTrigger.textContent(), /Times New Roman/); assert.match(await styleTrigger.textContent(), /Italic/);
    checks.push('Committed React metrics, family and style survive a cold native scene reload');
    await openNumberMenu('fontSize'); await numberSearch.fill('size large'); await numberSearch.press('Enter');
    await openNumberMenu('lineHeight'); await numberMenu.getByRole('option', { name: /Height/ }).click(); await settle();
    const beforeAliasReload = await eventually(records, value => value.get('typography-a').fontSize === 32 && value.get('typography-a').lineHeight === 36, 'numeric alias reload baseline');
    await page.reload(); await settle(); await select('typography-a');
    assert.equal(await field('fontSize').inputValue(), '32'); assert.equal(await field('lineHeight').inputValue(), '36');
    assert.equal(await numberTrigger('fontSize').evaluate(button => button.classList.contains('is-bound')), true);
    assert.equal(await numberTrigger('lineHeight').evaluate(button => button.classList.contains('is-bound')), true);
    assert.ok(isDeepStrictEqual(await records(), beforeAliasReload)); await shot('typography-number-variable-reloaded');
    checks.push('Committed size and line-height aliases retain their complete records, values and binding affordances after cold reload');
    await openFontVariable(); await fontVariableSearch.fill('bold'); await fontVariableSearch.press('Enter'); await settle();
    const beforeFontAliasReload = await eventually(records, value => value.get('typography-a').fontStyleVariableId === 'type-style-bold' && value.get('typography-a').fontWeight === 700, 'String alias reload baseline');
    const sameBindingHistory = await historyCount();
    await openFontVariable(); assert.equal(await fontVariableMenu.getByRole('option', { name: /Bold/ }).getAttribute('aria-selected'), 'true');
    await fontVariableMenu.getByRole('option', { name: /Bold/ }).click(); await settle();
    assert.ok(isDeepStrictEqual(await records(), beforeFontAliasReload)); assert.equal(await historyCount(), sameBindingHistory);
    await page.reload(); await settle(); await select('typography-a');
    assert.equal(await styleTrigger.getAttribute('data-design-menu-trigger'), 'typography-font-style-variable');
    assert.match(await styleTrigger.textContent(), /Bold/); assert.ok(isDeepStrictEqual(await records(), beforeFontAliasReload));
    await openFontVariable(); await shot('typography-font-variable-reloaded'); await page.keyboard.press('Escape');
    checks.push('The bound String trigger, value and complete record survive cold reload; reselecting the current alias creates no native history');
    await select('layer-local:typography-local');
    const localKey = 'layer-local:typography-local';
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus(); await page.keyboard.press('Shift+2'); await settle();
    const assertLocalVisible = async () => {
      const visible = await page.evaluate(() => {
        const runtime = window.FigmaViewerRuntime, rect = runtime.getCollaborationNodeRect('typography-local', 'local');
        const canvas = runtime.getCanvasClientRect(), point = runtime.clientPointFromWorld(rect.x + rect.width / 2, rect.y + rect.height / 2);
        const x = point.clientX ?? point.x, y = point.clientY ?? point.y;
        return !!rect && [x, y].every(Number.isFinite) && x > canvas.left && x < canvas.right && y > canvas.top && y < canvas.bottom;
      });
      assert.equal(visible, true, 'The local Text sample must be on the actual visible Canvas before its Typography capture');
    };
    await assertLocalVisible(); await shot('typography-local-font-variable-baseline');
    await roundTrip('typography-local-font-variable-native-command', async () => { await openFontVariable(); await fontVariableSearch.fill('italic'); await fontVariableSearch.press('Enter'); },
      value => value.get(localKey).fontStyle === 'Italic' && value.get(localKey).fontStyleVariableId === 'type-style-italic'
        && value.get(localKey).variableBindings?.some(binding => binding.field === 'FONT_STYLE' && binding.value?.aliasId === 'type-style-italic'));
    const localBeforeReload = await records();
    await openFontVariable(); await fontVariableSearch.fill('italic'); await fontVariableSearch.press('Enter'); await settle();
    const localAfter = await eventually(records, value => value.get(localKey).fontStyleVariableId === 'type-style-italic', 'Local String binding persistence');
    const beforeLocal = localBeforeReload.get(localKey), afterLocal = localAfter.get(localKey);
    assert.deepEqual(afterLocal.privateLocalTypography, beforeLocal.privateLocalTypography);
    assert.deepEqual(afterLocal.variableBindings.filter(binding => binding.field !== 'FONT_STYLE'), beforeLocal.variableBindings);
    for (const property of ['x', 'y', 'width', 'height']) assert.equal(afterLocal[property], beforeLocal[property], `Local font binding preserves ${property}`);
    await page.reload(); await settle(); await select(localKey);
    assert.equal(await styleTrigger.getAttribute('data-design-menu-trigger'), 'typography-font-style-variable');
    assert.match(await styleTrigger.textContent(), /Italic/); assert.ok(isDeepStrictEqual(await records(), localAfter));
    await assertLocalVisible();
    await openFontVariable(); await shot('typography-local-font-variable-reloaded'); await page.keyboard.press('Escape');
    checks.push('Local Text binding passes complete native Undo/Redo and cold reload, retains unrelated aliases/private fields/geometry and reprojects the bound control');
    const openStyles = async () => { await root.locator('[data-design-menu-trigger="typography-apply-styles"], [data-design-menu-trigger="typography-style-pill"]').click(); await textStyles.waitFor(); };
    const creation = page.getByRole('dialog', { name: 'Create text style', exact: true });
    const createStyle = async (name, description, keyboard = false) => {
      await openStyles(); await textStyles.getByRole('button', { name: 'Create style', exact: true }).click(); await creation.waitFor();
      assert.equal(await creation.getByRole('textbox', { name: 'Name', exact: true }).evaluate(input => input === document.activeElement), true);
      await creation.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
      await creation.getByRole('textbox', { name: 'Description', exact: true }).fill(description);
      const bounds = await creation.boundingBox(), viewportSize = page.viewportSize();
      assert.ok(bounds && viewportSize && bounds.y >= 0 && bounds.y + bounds.height <= viewportSize.height, 'The whole Create Style form must fit in the actual viewport');
      if (keyboard) await creation.getByRole('textbox', { name: 'Name', exact: true }).press('Enter');
      else await creation.getByRole('button', { name: 'Create style', exact: true }).click();
      await settle();
    };
    const definition = (value, name) => [...value.values()].find(node => node.styleType === 'TEXT' && node.name === name);
    const linked = (node, id) => node?.textStyleRef?.nodeId === id && node?.textStyleRef?.assetId === id;
    const applyShared = async () => { await openStyles(); await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).fill('shared'); await textStyles.getByRole('rowheader', { name: /Shared/ }).click(); };
    await select('typography-b'); const beforeCreation = await records(), beforeCreationHistory = await historyCount();
    await openStyles(); await textStyles.getByRole('button', { name: 'Create style', exact: true }).click();
    await creation.getByRole('textbox', { name: 'Name', exact: true }).fill('Cancelled name'); await shot('typography-style-create-draft');
    await page.keyboard.press('Escape'); assert.equal(await creation.count(), 0); assert.equal(await textStyles.count(), 1);
    assert.equal(await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).evaluate(input => input === document.activeElement), true);
    await page.keyboard.press('Escape'); assert.ok(isDeepStrictEqual(await records(), beforeCreation)); assert.equal(await historyCount(), beforeCreationHistory);
    await createStyle('Typography / Shared', 'Created through the Atomic Text styles form');
    const created = await eventually(records, value => !!definition(value, 'Typography / Shared'), 'React Text style creation persistence');
    const createdDefinition = definition(created, 'Typography / Shared'), styleId = createdDefinition.id;
    generatedStyleIdentities.push({ id: styleId, name: createdDefinition.name });
    assert.equal(createdDefinition.description, 'Created through the Atomic Text styles form'); assert.equal(linked(created.get('typography-b'), styleId), true);
    await shot('typography-style-created');
    await history(false); await eventually(records, value => isDeepStrictEqual(value, beforeCreation), 'Style creation one Undo restores complete original records');
    await history(true); await eventually(records, value => isDeepStrictEqual(value, created), 'Style creation one Redo restores complete definition and layer records');
    checks.push('Atomic Style creation cancels without writes and commits name/description, definition and layer link through one native complete-record Undo/Redo');
    await select('typography-a');
    await roundTrip('typography-document-style-native-command', applyShared, value => linked(value.get('typography-a'), styleId)
      && value.get('typography-a').fontFamily === 'Arial' && value.get('typography-a').fontSize === 16 && value.get('typography-a').lineHeight === 30
      && !value.get('typography-a').fontStyleVariableId && !(value.get('typography-a').variableBindings || []).some(binding => ['FONT_SIZE', 'LINE_HEIGHT', 'FONT_STYLE'].includes(binding.field)));
    await select(localKey); const localStyleBefore = (await records()).get(localKey);
    await roundTrip('typography-local-style-native-command', applyShared, value => linked(value.get(localKey), styleId)
      && value.get(localKey).fontStyle === 'Regular' && value.get(localKey).lineHeight === 30 && !value.get(localKey).fontStyleVariableId);
    await applyShared(); await settle(); const localStyleLinked = await eventually(records, value => linked(value.get(localKey), styleId), 'Local style link baseline');
    const linkedLocal = localStyleLinked.get(localKey);
    assert.deepEqual(linkedLocal.privateLocalTypography, localStyleBefore.privateLocalTypography);
    assert.deepEqual(linkedLocal.variableBindings, localStyleBefore.variableBindings.filter(binding => binding.field !== 'FONT_STYLE'));
    for (const property of ['x', 'y', 'width', 'height', 'fills', 'textAlignHorizontal']) assert.deepEqual(linkedLocal[property], localStyleBefore[property], `Local style preserves ${property}`);
    await roundTrip('typography-local-style-detach', async () => {
      await root.locator('.design-typography-row--style-ref').hover(); await root.getByRole('button', { name: 'Detach style', exact: true }).click();
    },
      value => !value.get(localKey).textStyleRef && value.get(localKey).fontStyle === 'Regular' && value.get(localKey).lineHeight === 30);
    await history(false); await eventually(records, value => isDeepStrictEqual(value.get(localKey), localStyleBefore), 'Local style cleanup Undo');
    checks.push('Real document and local Style application/detach preserve color, alignment, geometry and private fields, clear owned aliases, and each use complete native history');
    await select('typography-a'); await select(localKey, [modifier]);
    await roundTrip('typography-mixed-document-local-style', applyShared, value => linked(value.get('typography-a'), styleId)
      && linked(value.get(localKey), styleId) && value.get('typography-a').lineHeight === 30 && value.get(localKey).lineHeight === 30);
    checks.push('Actual document/local Layers multi-selection applies one definition to both owners in one complete-record Undo/Redo');
    await select('typography-b'); const beforeDefinitionInspection = await records(), definitionHistory = await historyCount();
    await openStyles(); await textStyles.getByRole('button', { name: 'Edit style', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Edit text style', exact: true }); await editor.waitFor();
    assert.equal(await textStyles.count(), 0); assert.equal(await editor.locator('[data-text-style-editor-field], [data-text-style-editor-action], [data-design-property]').count(), 0); assert.equal(await page.locator('[data-inspector-text-style-editor-root]').count(), 1); await shot('typography-style-definition-atomic');
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await root.locator('[data-design-menu-trigger="typography-style-pill"]').evaluate(button => button === document.activeElement), true);
    await openStyles(); await textStyles.getByRole('button', { name: 'Edit style', exact: true }).click(); await editor.waitFor();
    await select('typography-a'); assert.equal(await editor.count(), 0);
    assert.ok(isDeepStrictEqual(await records(), beforeDefinitionInspection)); assert.equal(await historyCount(), definitionHistory);
    checks.push('Style Edit uses the retained Atomic definition controls, preserves exact authored names/records/history on inspection, returns trigger focus and retires on selection replacement');
    // A real shared cohort, including the native local Text owner. Every
    // definition edit below must round-trip the complete records of all three
    // consumers, the definition and all unrelated nodes through one history.
    const beforeDefinitionCohort = await records();
    await select('typography-a'); await select(localKey, [modifier]); await applyShared(); await settle();
    const cohortIds = ['typography-a', 'typography-b', localKey], cohort = await eventually(records,
      value => cohortIds.every(id => linked(value.get(id), styleId)), 'Definition linked native cohort');
    const openDefinition = async () => {
      await select('typography-b'); await openStyles(); await textStyles.getByRole('button', { name: 'Edit style', exact: true }).click(); await editor.waitFor();
    };
    const definitionField = property => editor.locator(`[data-inspector-typography-field="${property}"]`);
    const everyDefinitionRecord = (value, accept) => [styleId, ...cohortIds].every(id => accept(value.get(id)));
    await openDefinition(); const stagedRecords = await records(), stagedHistory = await historyCount(), sizeHandle = await definitionField('fontSize').elementHandle();
    await definitionField('fontSize').fill('20 + 4'); await settle();
    assert.ok(isDeepStrictEqual(await records(), stagedRecords)); assert.equal(await historyCount(), stagedHistory);
    assert.equal(await sizeHandle.evaluate(input => input.isConnected && input === document.activeElement), true);
    await definitionField('fontSize').fill('20garbage'); assert.equal(await definitionField('fontSize').getAttribute('aria-invalid'), 'true');
    await definitionField('fontSize').press('Enter'); await settle(); assert.ok(isDeepStrictEqual(await records(), stagedRecords));
    await definitionField('fontSize').fill('28'); await definitionField('fontSize').press('Escape'); await settle();
    assert.ok(isDeepStrictEqual(await records(), stagedRecords)); assert.equal(await historyCount(), stagedHistory); await sizeHandle.dispose();
    assert.equal(await editor.count(), 0); await openDefinition();
    const cancelledName = editor.getByRole('textbox', { name: 'Name', exact: true });
    await cancelledName.fill('Cancelled definition name'); await cancelledName.press('Escape'); await settle();
    assert.equal(await editor.count(), 0); assert.ok(isDeepStrictEqual(await records(), stagedRecords)); assert.equal(await historyCount(), stagedHistory);
    await openDefinition();
    await shot('typography-definition-cancelled-draft'); await editor.getByRole('button', { name: 'Close', exact: true }).click();
    checks.push('Definition numeric input retains focus and stages privately; invalid terminal input and Escape cancel the entire draft without record/history writes');
    await roundTrip('typography-definition-name', async () => {
      await openDefinition(); const name = editor.getByRole('textbox', { name: 'Name', exact: true }), handle = await name.elementHandle(), count = await historyCount();
      await name.fill('Edited'); assert.ok(isDeepStrictEqual(await records(), cohort)); await name.press('Enter'); await settle();
      assert.equal(await handle.evaluate(input => input.isConnected && input === document.activeElement), true);
      await name.press('Enter'); await settle(); assert.equal(await historyCount(), count + 1); await handle.dispose();
    }, value => value.get(styleId).name === 'Typography/Edited' && cohortIds.every(id => value.get(id).textStyleName === 'Typography/Edited'));
    await roundTrip('typography-definition-description', async () => {
      await openDefinition(); const description = editor.getByRole('textbox', { name: 'Description', exact: true });
      await description.fill('Edited definition description'); await description.press(`${modifier}+Enter`);
    }, value => value.get(styleId).description === 'Edited definition description');
    for (const [property, raw, accept] of [
      ['fontSize', '20 + 4', node => node.fontSize === 24],
      ['lineHeight', '140%', node => node.lineHeightUnit === 'PERCENT' && node.lineHeightPercent === 140],
      ['lineHeight', 'Auto', node => node.lineHeightUnit === 'AUTO'],
      ['letterSpacing', '-2px', node => node.letterSpacing === -2 && node.letterSpacingUnit === 'PIXELS'],
    ]) await roundTrip(`typography-definition-${property}-${raw === 'Auto' ? 'auto' : 'value'}`, async () => {
      await openDefinition(); await definitionField(property).fill(raw); assert.ok(isDeepStrictEqual(await records(), cohort)); await definitionField(property).press('Enter');
    }, value => everyDefinitionRecord(value, accept));
    checks.push('Definition name/description and arithmetic, percent/Auto height and negative tracking commit complete shared document/local records through one Undo/Redo; repeated Enter adds no history');
    await roundTrip('typography-definition-font-family', async () => {
      await openDefinition(); await editor.getByRole('combobox', { name: 'Font family', exact: true }).click(); await familyMenu.waitFor(); await shot('typography-definition-fonts');
      await familyMenu.getByRole('searchbox', { name: 'Search fonts', exact: true }).fill('times'); await familyMenu.getByRole('option', { name: 'Times New Roman', exact: true }).click();
      assert.equal(await editor.count(), 1); assert.equal(await familyMenu.count(), 0);
    }, value => everyDefinitionRecord(value, node => node.fontFamily === 'Times New Roman'));
    await roundTrip('typography-definition-font-style', async () => {
      await openDefinition(); await editor.getByRole('combobox', { name: 'Font style', exact: true }).click(); await styleMenu.waitFor();
      await styleMenu.getByRole('option', { name: 'Bold', exact: true }).click();
    }, value => everyDefinitionRecord(value, node => node.fontStyle === 'Bold' && node.fontWeight === 700));
    checks.push('The same retained Atomic font controls edit native definitions and propagate the actual family/style/weight to every linked consumer without closing the definition owner');
    const definitionSettings = page.locator('[data-inspector-typography-settings-root][data-typography-owner="definition"]');
    const openDefinitionSettings = async tab => {
      await openDefinition(); await editor.getByRole('button', { name: 'Type details', exact: true }).click(); await definitionSettings.waitFor();
      if (tab) await definitionSettings.getByRole('tab', { name: tab, exact: true }).click();
    };
    await roundTrip('typography-definition-decoration', async () => {
      await openDefinitionSettings(); assert.equal(await definitionSettings.getByRole('radiogroup', { name: 'Alignment', exact: true }).count(), 0);
      await definitionSettings.getByRole('radio', { name: 'Underline', exact: true }).click();
    }, value => everyDefinitionRecord(value, node => node.textDecoration === 'UNDERLINE'));
    for (const [tab, property, label, raw, expected] of [
      ['Basics', 'listSpacing', 'List spacing', '6', 6], ['Basics', 'paragraphSpacing', 'Paragraph spacing', '12', 12],
      ['Details', 'paragraphIndent', 'Paragraph indent', '-4', -4], ['Variable', 'fontWeight', 'Weight', '650', 650], ['Variable', 'fontSlant', 'Slant', '-5', -5],
    ]) await roundTrip(`typography-definition-${property}`, async () => {
      await openDefinitionSettings(tab); const input = definitionSettings.getByRole('textbox', { name: label, exact: true });
      await input.fill(raw); assert.ok(isDeepStrictEqual(await records(), cohort)); await input.press('Enter');
    }, value => everyDefinitionRecord(value, node => node[property] === expected));
    await roundTrip('typography-definition-font-feature', async () => {
      await openDefinitionSettings('Details'); await definitionSettings.getByRole('radiogroup', { name: 'Fractions', exact: true }).getByRole('radio', { name: 'Enabled', exact: true }).click();
      await editor.getByRole('button', { name: 'Close', exact: true }).click(); await select(localKey);
      const boundFeatureRecords = await records();
      await root.locator('.design-typography-row--style-ref').hover(); await root.getByRole('button', { name: 'Detach style', exact: true }).click(); await settle();
      await openSettings('Details');
      assert.equal(await settingsMenu.getByRole('radiogroup', { name: 'Fractions', exact: true }).getByRole('radio', { name: 'Enabled', exact: true }).getAttribute('aria-checked'), 'true');
      await closeSettings(); await history(false); await eventually(records, value => isDeepStrictEqual(value, boundFeatureRecords), 'Local feature inspection Detach cleanup Undo');
    }, value => everyDefinitionRecord(value, node => node.textFeatures?.frac === true));
    checks.push('Definition Basics/Details/Variable share canonical controls, omit layer-owned alignment and propagate spacing/indent/weight/slant/features in one complete-record history');
    await roundTrip('typography-definition-size-variable', async () => {
      await openDefinition(); const trigger = editor.locator('[data-design-menu-trigger="typography-fontSize-variable"]');
      await trigger.locator('..').hover(); await trigger.click(); await numberMenu.waitFor(); await shot('typography-definition-number-variable');
      await numberMenu.getByRole('option', { name: /Size large/ }).click();
    }, value => everyDefinitionRecord(value, node => node.fontSize === 32 && node.variableBindings?.some(binding => binding.field === 'FONT_SIZE' && binding.value?.aliasId === 'type-size-large')));
    await roundTrip('typography-definition-font-style-variable', async () => {
      await openDefinition(); await editor.getByRole('combobox', { name: 'Font style', exact: true }).click(); await styleMenu.waitFor();
      await styleMenu.getByRole('option', { name: 'Apply variable…', exact: true }).click(); await fontVariableMenu.waitFor();
      const choice = fontVariableMenu.getByRole('option').filter({ has: page.locator('.design-text-variable-row-name', { hasText: /^Bold$/ }) });
      assert.equal(await choice.count(), 1); await shot('typography-definition-style-variable'); await choice.click();
    }, value => everyDefinitionRecord(value, node => node.fontStyleVariableId === 'type-style-bold' && node.fontStyle === 'Bold' && node.fontWeight === 700));
    await roundTrip('typography-definition-font-family-variable', async () => {
      await openDefinition(); await editor.getByRole('combobox', { name: 'Font family', exact: true }).click(); await familyMenu.waitFor();
      await familyMenu.getByRole('button', { name: 'Apply variable', exact: true }).click();
      const menu = page.locator('[data-inspector-typography-variable-menu="fontFamily"]'); await menu.waitFor(); await shot('typography-definition-family-variable');
      const choice = menu.getByRole('option').filter({ has: page.locator('.design-text-variable-row-name', { hasText: /^Scoped$/ }) });
      assert.equal(await choice.count(), 1); await choice.click();
    }, value => everyDefinitionRecord(value, node => node.variableBindings?.some(binding => binding.field === 'FONT_FAMILY' && binding.value?.aliasId === 'type-style-scoped')));
    checks.push('Actual numeric and both String alias identities propagate through the native definition/cohort owner and Undo/Redo while unrelated bindings stay intact');
    const variablesBeforeDefinitionCreate = (await persistedScene())?.variableState || null;
    const recordsBeforeDefinitionCreate = await records();
    await openDefinition(); const createdAliasTrigger = editor.locator('[data-design-menu-trigger="typography-fontSize-variable"]');
    await createdAliasTrigger.locator('..').hover(); await createdAliasTrigger.click(); await numberMenu.waitFor();
    await numberMenu.getByRole('button', { name: 'New variable', exact: true }).click();
    const variableCreation = page.getByRole('dialog', { name: 'Variable', exact: true }); await variableCreation.waitFor();
    await variableCreation.locator('[data-variable-binding-create-name]').fill('Definition Size Created');
    await variableCreation.locator('[data-variable-binding-create-value]').fill('40');
    assert.equal(await editor.count(), 1); assert.ok(isDeepStrictEqual(await records(), recordsBeforeDefinitionCreate));
    await shot('typography-definition-variable-create-draft');
    await variableCreation.getByRole('button', { name: 'Create variable', exact: true }).click(); await settle();
    const createdDefinitionAlias = await eventually(persistedScene, value => value?.variableState?.localState?.variables?.some(variable => variable.name === 'Definition Size Created'), 'Definition Variable native creation');
    const createdAlias = createdDefinitionAlias.variableState.localState.variables.find(variable => variable.name === 'Definition Size Created');
    generatedVariableIdentities.push({ id: createdAlias.id, name: createdAlias.name });
    const definitionAliasRecords = await eventually(records, value => everyDefinitionRecord(value, node => node.fontSize === 40
      && node.variableBindings?.some(binding => binding.field === 'FONT_SIZE' && binding.value?.aliasId === createdAlias.id)), 'Created Variable definition/cohort binding');
    await shot('typography-definition-variable-created');
    await history(false); await eventually(records, value => isDeepStrictEqual(value, recordsBeforeDefinitionCreate), 'Created Variable binding one Undo restores every definition/consumer record');
    assert.ok((await persistedScene()).variableState.localState.variables.some(variable => variable.id === createdAlias.id));
    await history(true); await eventually(records, value => isDeepStrictEqual(value, definitionAliasRecords), 'Created Variable binding one Redo restores full alias records');
    await history(false); await eventually(records, value => isDeepStrictEqual(value, recordsBeforeDefinitionCreate), 'Created Variable binding cleanup Undo');
    await history(false); await eventually(persistedScene, value => isDeepStrictEqual(value?.variableState || null, variablesBeforeDefinitionCreate), 'Independent Variable definition creation cleanup Undo');
    checks.push('Definition numeric Variable Create retains its captured parent through the native form, seeds the actual definition, binds every consumer through one separate full-record history and keeps creation/binding Undo ownership distinct');
    await roundTrip('typography-definition-deleted', async () => {
      await openDefinition(); await editor.getByRole('button', { name: 'Delete style', exact: true }).click(); assert.equal(await editor.count(), 0);
    }, value => !value.has(styleId) && cohortIds.every(id => !value.get(id).textStyleRef));
    const afterDefinitionChecks = await records(); assert.ok(isDeepStrictEqual(afterDefinitionChecks, cohort));
    assert.deepEqual(afterDefinitionChecks.get(localKey).privateLocalTypography, cohort.get(localKey).privateLocalTypography);
    await history(false); await eventually(records, value => isDeepStrictEqual(value, beforeDefinitionCohort), 'Definition cohort final cleanup Undo');
    checks.push('Definition deletion detaches every linked document/local Text record, preserves unrelated data and restores the definition and full cohort through one native Undo/Redo');
    await select('typography-b'); const styleReload = await records(); await page.reload(); await settle(); await select('typography-b');
    assert.ok(isDeepStrictEqual(await records(), styleReload)); assert.equal(await root.locator('[data-design-menu-trigger="typography-style-pill"]').count(), 1);
    await openStyles(); await shot('typography-style-definition-reloaded'); await page.keyboard.press('Escape');
    await history(false); await eventually(records, value => isDeepStrictEqual(value, beforeCreation), 'Created Text style final cleanup Undo');
    await select(localKey); const beforeLocalCreation = await records();
    await roundTrip('typography-local-style-created', async () => {
      await createStyle('Typography / Local', 'Created from the actual local Text record', true);
      const value = await eventually(records, value => !!definition(value, 'Typography / Local'), 'Local Style creation persistence');
      const localDefinition = definition(value, 'Typography / Local'); generatedStyleIdentities.push({ id: localDefinition.id, name: localDefinition.name });
      assert.equal(linked(value.get(localKey), localDefinition.id), true); assert.deepEqual(value.get(localKey).privateLocalTypography, beforeLocalCreation.get(localKey).privateLocalTypography);
    }, value => !!definition(value, 'Typography / Local') && linked(value.get(localKey), definition(value, 'Typography / Local').id));
    checks.push('Created definitions and links survive cold reload; local Text creation uses its native source and one full-record history without a browser prompt');
    await select('typography-locked'); const lockedStyleRecords = await records(), lockedStyleHistory = await historyCount();
    await openStyles(); assert.equal(await textStyles.getByRole('button', { name: 'Create style', exact: true }).isDisabled(), true);
    await textStyles.getByRole('searchbox', { name: 'Search', exact: true }).fill('subtitle'); await page.keyboard.press('Enter');
    assert.ok(isDeepStrictEqual(await records(), lockedStyleRecords)); assert.equal(await historyCount(), lockedStyleHistory); await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    checks.push('Locked Text can inspect Style catalogs while keyboard application and creation stay fenced without record/history writes');
  } catch (error) { failure = error; }
  finally {
    const terminal = await persistedScene();
    await emitArtifact('typography-terminal-records.json', JSON.stringify({ records: [...await records()], variables: terminal?.variableState || null, history: terminal?.historyState || null }, null, 2) + '\n');
    await emitArtifact('typography-visual-readiness.json', JSON.stringify({ captures: visualReadiness }, null, 2) + '\n');
    await emitArtifact('typography-records.json', JSON.stringify({ captures: recordEvidence }, null, 2) + '\n');
    await emitArtifact('typography-generated-style-identities.json', JSON.stringify({ styles: generatedStyleIdentities }, null, 2) + '\n');
    await emitArtifact('typography-generated-variable-identities.json', JSON.stringify({ variables: generatedVariableIdentities }, null, 2) + '\n');
    try {
      await page.mouse.up(); await page.goto(manifestUrl);
      await page.evaluate(({ local, session }) => { localStorage.clear(); sessionStorage.clear(); for (const [k, v] of local) localStorage.setItem(k, v); for (const [k, v] of session) sessionStorage.setItem(k, v); }, storage);
      await page.goto(original.href); await settle();
    } catch (error) { failure = new AggregateError([failure, error].filter(Boolean), 'Typography fixture failed or could not restore its isolated storage'); }
  }
  if (failure) throw failure;
}
