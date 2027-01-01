import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { checkInspectorLayoutLifecycle } from './editor-react-inspector-layout-lifecycle.mjs';
import { assertInspectorLayoutFramePaint } from './editor-react-inspector-layout-paint.mjs';
import { checkInspectorLayoutExtended } from './editor-react-inspector-layout-extended.mjs';
import { checkInspectorLayoutCapabilities } from './editor-react-inspector-layout-capabilities.mjs';

export const INSPECTOR_LAYOUT_FIXTURE_NAME = 'Inspector Layout migration fixture';
export const INSPECTOR_LAYOUT_FIXTURE_MARKER = 'editor-inspector-layout-v1';
const SESSION = 'figmig:editor-inspector-layout-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

// This first-stage baseline is deliberately narrower than final Layout acceptance.
// Presence of a fixture record is not evidence that all of its commands were run.
export const INSPECTOR_LAYOUT_UNCAPTURED = Object.freeze([
  'Variable catalog/bind/detach/create and inherited variable modes',
  'Editing an existing min/max constraint, container Hug sizing, component-set list spacing',
  'Grid picker keyboard and large dimensions',
  'Space-between and double-click alignment',
  'Local/mixed structural wrapping, local text, Group and component/instance capability permutations',
  'Scrub/IME/cancel, actor/permission/selection ABA and concurrent record replacement',
  'Canvas gap/padding gestures, idle guides and final source/release visual parity',
]);

export const INSPECTOR_LAYOUT_KNOWN_NATIVE_ISSUES = Object.freeze([
  'Consecutive Grid row removals: Undo after the final removal restores two rows instead of the immediately preceding one-row state',
]);

export function createInspectorLayoutFixture() {
  const nodes = [];
  const add = (id, parentId, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({
      id, parentId, pageId: parent?.pageId || parentId, name: id, type, kind: type,
      visible: true, opacity: 1, rotation: 0, x: ax, y: ay, width, height,
      localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: solid('#68A0C8'), ...extra,
    });
  };
  add('layout-frame', 'page-1', 'FRAME', 30, 30, 320, 270, { fills: solid('#353B48'), clipsContent: false });
  add('layout-a', 'layout-frame', 'RECTANGLE', 24, 30, 90, 60);
  add('layout-b', 'layout-frame', 'RECTANGLE', 170, 30, 110, 60);
  add('layout-auto', 'page-1', 'FRAME', 400, 30, 350, 270, {
    fills: solid('#353B48'), layoutMode: 'HORIZONTAL',
    primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN',
    layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    itemSpacing: 16, paddingLeft: 20, paddingRight: 20, paddingTop: 20, paddingBottom: 20,
  });
  add('layout-flow-a', 'layout-auto', 'RECTANGLE', 20, 20, 80, 60, { layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
  add('layout-flow-b', 'layout-auto', 'RECTANGLE', 116, 20, 100, 70, { layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
  add('layout-absolute', 'layout-auto', 'RECTANGLE', 170, 155, 90, 65, { layoutPositioning: 'ABSOLUTE', constraints: { horizontal: 'MIN', vertical: 'MIN' } });
  add('layout-grid', 'page-1', 'FRAME', 30, 350, 320, 200, {
    fills: solid('#353B48'), layoutMode: 'GRID',
    primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED',
    gridColumnCount: 2, gridRowCount: 2, gridAutoPosition: true,
    itemSpacing: 12, counterAxisSpacing: 10, gridColumnGap: 12, gridRowGap: 10,
    paddingLeft: 12, paddingRight: 12, paddingTop: 12, paddingBottom: 12,
    gridColumnTracks: [
      { id: 'layout-column-a', mode: 'FIXED', value: 100, resolvedSize: 100 },
      { id: 'layout-column-b', mode: 'FILL', value: 1, resolvedSize: 184 },
    ],
    gridRowTracks: [
      { id: 'layout-row-a', mode: 'FIXED', value: 78, resolvedSize: 78 },
      { id: 'layout-row-b', mode: 'FIXED', value: 88, resolvedSize: 88 },
    ],
  });
  add('layout-grid-a', 'layout-grid', 'RECTANGLE', 12, 12, 60, 40, { layoutPositioning: 'AUTO', gridColumn: 1, gridRow: 1, gridColumnSpan: 1, gridRowSpan: 1 });
  add('layout-grid-b', 'layout-grid', 'RECTANGLE', 124, 12, 80, 40, { layoutPositioning: 'AUTO', gridColumn: 2, gridRow: 1, gridColumnSpan: 1, gridRowSpan: 1 });
  add('layout-grid-c', 'layout-grid', 'RECTANGLE', 12, 100, 70, 45, { layoutPositioning: 'AUTO', gridColumn: 1, gridRow: 2, gridColumnSpan: 1, gridRowSpan: 1 });
  const text = {
    text: 'Layout text', fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400,
    fontSize: 18, lineHeight: 26, textAutoResize: 'NONE',
    textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', fills: solid('#EEEEEE'),
  };
  add('layout-text', 'page-1', 'TEXT', 410, 360, 180.5, 52.25, text);
  add('layout-text-peer', 'page-1', 'TEXT', 410, 435, 220.75, 52.25, { ...text, text: 'Another text' });
  add('layout-text-path', 'page-1', 'TEXT', 410, 530, 200, 60, {
    ...text, text: 'Text on a path', textOnPath: true, shapeType: 'TEXT_ON_PATH',
    textPathSourceType: 'VECTOR', textPathData: 'M 0 42 C 50 0 150 0 200 42', textPathStartOffset: 0,
  });
  add('layout-line', 'page-1', 'LINE', 30, 630, 140, 0, { fills: [], strokes: solid('#E4A349'), strokeWeight: 3 });
  add('layout-vector', 'page-1', 'VECTOR', 220, 630, 100, 50, {
    fills: [], strokes: solid('#E4A349'), strokeWeight: 3,
    vectorPaths: [{ svgPath: 'M 0 45 C 25 0 75 0 100 45', windingRule: 'NONZERO' }], vectorViewWidth: 100, vectorViewHeight: 50,
  });
  add('layout-section', 'layout-other-page', 'SECTION', 30, 30, 300, 220, { fills: solid('#353B48') });
  add('layout-section-child', 'layout-section', 'RECTANGLE', 20, 30, 90, 60);
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return {
    schemaVersion: 1, sourceFile: INSPECTOR_LAYOUT_FIXTURE_NAME,
    meta: { file_name: INSPECTOR_LAYOUT_FIXTURE_NAME, migration_fixture: INSPECTOR_LAYOUT_FIXTURE_MARKER },
    pages: [['page-1', 'Layout'], ['layout-other-page', 'Section']].map(([id, name], sort_index) => ({
      id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
      topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id),
      bounds: { x: 0, y: 0, w: 800, h: 740 },
    })),
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: {
      version: 4, updatedAt: 1, fileName: INSPECTOR_LAYOUT_FIXTURE_NAME,
      comments: [], rulerGuides: [], documentState: null, pageState: null,
      pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
      localObjects: [{
        id: 'layout-local', pageId: 'page-1', parentId: 'layout-frame', kind: 'rectangle', type: 'RECTANGLE', label: 'Local Layout rectangle',
        x: 54, y: 160, width: 90, height: 65, rotation: 0, visible: true, opacity: 1,
        fill: '#85C899', fills: solid('#85C899'), stroke: 'none', strokes: [], strokeWeight: 0, strokeAlign: 'INSIDE', cornerRadius: 0,
      }],
    },
  };
}

export function inspectorLayoutFixtureUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Layout fixture must be private loopback');
  assert.equal(url.pathname, '/design/');
  assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/inspector-layout-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode']) {
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  }
  return url;
}

export async function assertInspectorLayoutFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPTURE === '1'
    || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-layout', 'Enable private Inspector Layout capture explicitly');
  const url = inspectorLayoutFixtureUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok(), 'Layout fixture manifest must load');
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, INSPECTOR_LAYOUT_FIXTURE_NAME);
  assert.equal(fixture.meta?.migration_fixture, INSPECTOR_LAYOUT_FIXTURE_MARKER);
  assert.ok(fixture.nodes?.some(node => node.id === 'layout-auto'));
  return { url, fixture };
}

export function materializeInspectorLayoutRecords(fixture, scene) {
  const pages = new Set(fixture.pages.map(page => page.id));
  const documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const delta of scene?.documentState?.updatedNodes || []) {
    assert.ok(documents.has(delta.id), `Unknown updated fixture node ${delta.id}`);
    documents.set(delta.id, expandPersistedNodeRecord(delta, documents.get(delta.id)));
  }
  for (const record of scene?.documentState?.addedNodes || []) {
    assert.ok(!documents.has(record.id), `Duplicate added fixture node ${record.id}`);
    assert.ok(pages.has(record.pageId), 'Structural additions must remain within the private fixture');
    documents.set(record.id, structuredClone(record));
  }
  for (const id of scene?.documentState?.removedNodeIds || []) {
    assert.ok(documents.has(id), `Unknown removed fixture node ${id}`);
    documents.delete(id);
  }
  for (const record of documents.values()) assert.ok(pages.has(record.pageId), 'Updated node left private fixture');
  const locals = structuredClone(scene?.localObjects ?? fixture.figmigEditorState.localObjects);
  assert.ok(locals.every(record => pages.has(record.pageId)), 'Local record left private fixture');
  return { documents, locals };
}

export async function captureInspectorLayout({ page, checks, shot,
  expectReact = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_REACT === '1',
  extendedOnly = process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED_ONLY === '1' }) {
  if (extendedOnly) {
    assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-layout',
      'Extended-only diagnostics cannot bypass the base Layout gate in a full Editor run');
    assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED, '1');
  }
  const { url, fixture } = await assertInspectorLayoutFixture(page);
  const originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  let phase = 'setup', failure;
  const root = page.locator('[data-design-section="autoLayout"]');
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) {
        throw new Error(document.getElementById('viewer-loading-error')?.textContent || 'Layout fixture bootstrap failed');
      }
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime && viewport
        && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => {
    phase = name; await settle();
    if (expectReact) {
      assert.equal(await root.count(), 1, `${name}: exactly one Layout owner`);
      assert.equal(await root.getAttribute('data-inspector-layout'), 'react', `${name}: active Layout owner is React`);
    }
    const png = await shot(name);
    if (/^layout-frame-width(?:-(?:undo|redo|cleanup))?$/.test(name)) {
      const current = await records();
      await assertInspectorLayoutFramePaint({ page, png, shot,
        frame: current.documents.get('layout-frame'), child: current.documents.get('layout-a'),
        local: current.locals.find(item => item.id === 'layout-local') });
    } else if (['layout-extended-width-binding', 'layout-extended-created-binding', 'layout-extended-width-detach'].includes(name)) {
      const current = await records();
      await assertInspectorLayoutFramePaint({ page, png, shot, allowFrameOnly: true,
        frame: current.documents.get(name === 'layout-extended-width-detach' ? 'layout-extended-inherited-wide' : 'layout-extended-bind') });
    }
  };
  const select = async (id, modifiers = []) => {
    await row(id).locator('.layer-name').click({ modifiers }); await settle();
    assert.equal(await row(id).getAttribute('aria-selected'), 'true');
  };
  const expand = async id => {
    if (await row(id).getAttribute('aria-expanded') !== 'true') await row(id).locator('[data-toggle-id]').click();
    await settle();
  };
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    })).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_LAYOUT_FIXTURE_NAME);
  const records = async () => materializeInspectorLayoutRecords(fixture, await scene());
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do { value = await read(); if (accept(value)) return value; await page.waitForTimeout(50); } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value, (_key, item) => item instanceof Map ? [...item] : item).slice(0, 6500)}`);
  };
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();
  };
  const restoreRecords = async (expected, label) => {
    try { await eventually(records, value => isDeepStrictEqual(value, expected), label); }
    catch (error) {
      const actual = await records(), differences = [];
      for (const domain of ['documents', 'locals']) {
        const toMap = value => value instanceof Map ? value : new Map(value.map(record => [record.id, record]));
        const before = toMap(expected[domain]), after = toMap(actual[domain]);
        for (const id of new Set([...before.keys(), ...after.keys()])) {
          const a = before.get(id), b = after.get(id);
          if (isDeepStrictEqual(a, b)) continue;
          const fields = Object.fromEntries([...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])]
            .filter(key => !isDeepStrictEqual(a?.[key], b?.[key]))
            .map(key => [key, { before: a?.[key], after: b?.[key] }]));
          differences.push({ domain, id, fields });
        }
      }
      console.error('Layout history record differences:', JSON.stringify(differences).slice(0, 8000));
      throw error;
    }
  };
  const roundTrip = async (name, invoke, accept) => {
    phase = name;
    const before = await records();
    await invoke(); await settle();
    const after = await eventually(records, value => accept(value, before), `${name}: persisted native result`);
    assert.notDeepEqual(after, before, `${name}: actual records must change`);
    await capture(name);
    await history(false); await restoreRecords(before, `${name}: one Undo restores complete document and local records`);
    if (name === 'layout-frame-width') await capture(`${name}-undo`);
    await history(true); await restoreRecords(after, `${name}: one Redo restores complete document and local records`);
    if (name === 'layout-frame-width') await capture(`${name}-redo`);
    await history(false); await restoreRecords(before, `${name}: cleanup Undo`);
    if (name === 'layout-frame-width') await capture(`${name}-cleanup`);
    return after;
  };
  const edit = async (property, value) => {
    const carrier = root.locator(expectReact
      ? `[data-inspector-layout-field="${property}"]`
      : `.design-field[data-design-property="${property}"]`);
    const input = carrier.locator('input.design-inline-editor');
    if (!await input.isVisible()) await carrier.locator('.design-input strong').click();
    else await input.click();
    await input.fill(String(value)); await input.press('Enter'); await settle();
  };
  const input = label => root.locator(`input[aria-label="${label}"]`);
  const editInput = async (label, value) => {
    await input(label).click();
    await input(label).fill(String(value)); await input(label).press('Enter'); await settle();
  };
  const documentValue = (value, id, property) => value.documents.get(id)?.[property];
  const openGrid = async () => {
    await root.getByRole('button', { name: /^Open grid dimensions picker/ }).click();
    await page.getByRole('dialog', { name: 'Grid dimensions picker', exact: true }).waitFor();
  };
  const settings = page.getByRole('dialog', { name: 'Auto layout settings', exact: true });
  const tracks = page.locator(expectReact ? '[data-inspector-layout-grid-panel="true"]' : '[data-grid-settings-panel="true"]');
  const openTracks = async () => {
    if (await tracks.isVisible()) return;
    await select('layout-grid'); await openGrid();
    await page.getByRole('dialog', { name: 'Grid dimensions picker', exact: true })
      .getByRole('button', { name: 'Open grid settings', exact: true }).click();
    await tracks.waitFor(); await settle();
  };
  const trackRows = axis => tracks.locator(expectReact
    ? `[data-inspector-layout-track][data-inspector-layout-axis="${axis}"]`
    : `[data-grid-track-row][data-grid-track-axis="${axis}"]`);
  const track = (axis, index) => trackRows(axis).nth(index);
  const closeTracks = async () => {
    if (await tracks.isVisible()) await tracks.getByRole('button', { name: 'Close', exact: true }).click();
    await settle();
  };
  const sizing = async (axis, option) => {
    const label = axis === 'width' ? /^(Horizontal resizing|Width(?: \+ (?:min|max) width)+)$/
      : /^(Vertical resizing|Height(?: \+ (?:min|max) height)+)$/;
    await root.getByRole('combobox', { name: label }).click();
    if (expectReact && process.env.FIGMIG_EDITOR_LAYOUT_HIT_DIAGNOSTICS === '1') {
      const hitTarget = await page.getByRole('option', { name: option, exact: true }).evaluate(element => {
        const box = element.getBoundingClientRect();
        const describe = node => {
          const style = getComputedStyle(node);
          return { tag: node.tagName, id: node.id, className: node.className,
            position: style.position, zIndex: style.zIndex, pointerEvents: style.pointerEvents };
        };
        const ancestry = [];
        for (let node = element; node; node = node.parentElement) ancestry.push(describe(node));
        return { box: box.toJSON(), ancestry,
          hitStack: document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2).map(describe) };
      });
      console.log('LAYOUT_SIZING_HIT_TARGET', JSON.stringify({ phase, ...hitTarget }));
    }
    await page.getByRole('option', { name: option, exact: true }).click(); await settle();
  };
  try {
    // Flush the old page on an inert same-origin JSON response before changing
    // storage; its pagehide must not persist over the private fixture or restore.
    await page.goto(manifestUrl);
    await page.evaluate(({ key, marker }) => {
      localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(key, marker);
    }, { key: SESSION, marker: INSPECTOR_LAYOUT_FIXTURE_MARKER });
    const next = new URL(url); next.hash = 'page=page-1'; next.searchParams.delete('restore-local-scene');
    await page.goto(next.href); await settle();
    if (extendedOnly) {
      phase = 'layout-extended-only';
      await checkInspectorLayoutExtended({ page, checks, root, select, edit, editInput, sizing,
        roundTrip, capture, records, restoreRecords, history, settle });
      if (process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES === '1') {
        phase = 'layout-capabilities-only';
        await checkInspectorLayoutCapabilities({ page, checks, root, select, edit, editInput,
          roundTrip, capture, records, restoreRecords, history, settle });
      }
      checks.push('Extended-only diagnostic: no base Layout or final-track acceptance is claimed by this run');
    } else {
    await expand('layout-frame'); await expand('layout-auto'); await expand('layout-grid');
    await select('layout-frame');
    if (expectReact) assert.equal(await root.getAttribute('data-inspector-layout'), 'react');
    assert.equal(await input('Width').inputValue(), '320');
    await capture('layout-frame');
    await roundTrip('layout-frame-width', () => edit('width', 360), after => documentValue(after, 'layout-frame', 'width') === 360);
    checks.push('Layout frame Width commits canonical sizing with one complete-record Undo/Redo');

    await select('layout-auto');
    await roundTrip('layout-min-width', async () => {
      await sizing('width', 'Add min width…');
      const constraint = root.getByRole('combobox', { name: 'Min width', exact: true });
      await constraint.fill('120'); await constraint.press('Enter'); await settle();
    }, after => documentValue(after, 'layout-auto', 'minWidth') === 120);
    await roundTrip('layout-max-height', async () => {
      await sizing('height', 'Add max height…');
      const constraint = root.getByRole('combobox', { name: 'Max height', exact: true });
      await constraint.fill('400'); await constraint.press('Enter'); await settle();
    }, after => documentValue(after, 'layout-auto', 'maxHeight') === 400);
    checks.push('Min width and max height commit from pending sizing rows and preserve complete-record Undo/Redo');

    const beforeConstraint = await records();
    await sizing('width', 'Add min width…');
    const minWidth = root.getByRole('combobox', { name: 'Min width', exact: true });
    await minWidth.fill('120'); await minWidth.press('Enter'); await settle();
    await eventually(records, value => documentValue(value, 'layout-auto', 'minWidth') === 120, 'Min width setup');
    await roundTrip('layout-remove-min-width', () => sizing('width', 'Remove min'), after =>
      !Object.hasOwn(after.documents.get('layout-auto'), 'minWidth'));
    await history(false); await restoreRecords(beforeConstraint, 'Undo constraint setup');
    checks.push('Removing a real min-width constraint has one complete-record Undo/Redo and restores its absence exactly');

    await select('layout-a'); await capture('layout-primitive');
    await roundTrip('layout-primitive-width', () => edit('width', 120), after => documentValue(after, 'layout-a', 'width') === 120);
    checks.push('Primitive sizing uses the actual Layout field and preserves every unrelated record across history');

    await select('layout-auto'); await capture('layout-auto-horizontal');
    assert.equal(await input('Horizontal gap between objects').inputValue(), '16');
    await roundTrip('layout-gap', () => editInput('Horizontal gap between objects', 28), (after, before) =>
      documentValue(after, 'layout-auto', 'itemSpacing') === 28
      && documentValue(after, 'layout-flow-b', 'x') !== documentValue(before, 'layout-flow-b', 'x'));
    await select('layout-auto');
    await roundTrip('layout-padding-pair', () => editInput('Horizontal padding', 32), after =>
      documentValue(after, 'layout-auto', 'paddingLeft') === 32 && documentValue(after, 'layout-auto', 'paddingRight') === 32);
    await select('layout-auto');
    await root.getByRole(expectReact ? 'checkbox' : 'button', { name: 'Individual padding', exact: true }).click(); await settle();
    assert.equal(await input('Left padding').isVisible(), true); await capture('layout-padding-independent');
    await roundTrip('layout-padding-left', () => editInput('Left padding', 27), after => documentValue(after, 'layout-auto', 'paddingLeft') === 27);
    checks.push('Gap and paired/individual padding reflow real child records and each retain one complete-record history action');

    await select('layout-auto');
    await root.getByRole('button', { name: 'Auto layout settings', exact: true }).click();
    await settings.waitFor();
    assert.equal(await settings.getByRole('combobox', { name: 'Strokes', exact: true }).isVisible(), true);
    assert.equal(await settings.getByRole('combobox', { name: 'Canvas stacking', exact: true }).isVisible(), true);
    await capture('layout-settings'); await settings.getByRole('button', { name: 'Close', exact: true }).click();
    for (const [label, option, property, value] of [
      ['Strokes', 'Included', 'layoutStrokesIncluded', true],
      ['Canvas stacking', 'First on top', 'itemReverseZIndex', true],
      ['Align text baseline', 'Enabled', 'layoutAlignTextBaseline', true],
    ]) {
      await select('layout-auto');
      const name = `layout-settings-${property}`;
      await roundTrip(name, async () => {
        await root.getByRole('button', { name: 'Auto layout settings', exact: true }).click();
        await settings.waitFor();
        if (label === 'Align text baseline') await settings.getByRole('radio', { name: option, exact: true }).click();
        else {
          await settings.getByRole('combobox', { name: label, exact: true }).click();
          await page.getByRole('option', { name: option, exact: true }).click();
        }
        await capture(`${name}-open`);
        await settings.getByRole('button', { name: 'Close', exact: true }).click();
      }, after => documentValue(after, 'layout-auto', property) === value);
    }
    checks.push('Settings strokes, stacking and baseline choices change canonical records with one Undo/Redo each');
    await select('layout-auto');
    await roundTrip('layout-wrap', () => root.getByRole('checkbox', { name: 'Wrap', exact: true }).click(), after =>
      documentValue(after, 'layout-auto', 'layoutWrap') === 'WRAP');
    checks.push('Wrap changes the native flow definition and restores complete geometry and metadata through history');
    await select('layout-auto');
    await roundTrip('layout-flow-vertical', () => root.getByRole('radio', { name: 'Vertical', exact: true }).click(), after =>
      documentValue(after, 'layout-auto', 'layoutMode') === 'VERTICAL');
    checks.push('Auto Layout settings are reachable and flow changes use the native structural/reflow owner with Undo/Redo');

    await select('layout-flow-a'); await capture('layout-flow-child');
    await root.getByRole('combobox', { name: 'Horizontal resizing', exact: true }).click();
    await page.getByRole('listbox', { name: 'Width sizing', exact: true }).waitFor();
    await capture('layout-child-sizing-menu'); await page.keyboard.press('Escape'); await settle();
    await roundTrip('layout-child-fill', () => sizing('width', 'Fill container'), (after, before) =>
      documentValue(after, 'layout-flow-a', 'layoutGrow') === 1
      && documentValue(after, 'layout-flow-a', 'width') !== documentValue(before, 'layout-flow-a', 'width'));
    checks.push('Child Fill sizing persists the native sizing mode and changed geometry with one Undo/Redo');
    await select('layout-absolute'); await capture('layout-absolute-child');
    checks.push('Flow and absolute children publish their actual Layout sizing controls and the native child sizing flyout');

    await select('layout-grid'); await capture('layout-grid'); await openGrid();
    const picker = page.getByRole('dialog', { name: 'Grid dimensions picker', exact: true });
    assert.equal(await picker.locator('.design-grid-picker-cell').count(), 96);
    await capture('layout-grid-picker'); await page.keyboard.press('Escape'); await settle();
    await roundTrip('layout-grid-columns', async () => {
      await openGrid(); const columns = picker.getByRole('spinbutton', { name: 'Number of columns', exact: true });
      await columns.fill('3'); await columns.press('Enter'); await settle();
      if (await picker.isVisible()) { await page.keyboard.press('Escape'); await settle(); }
    }, after => documentValue(after, 'layout-grid', 'gridColumnCount') === 3);
    await select('layout-grid'); await openGrid(); await picker.getByRole('button', { name: 'Open grid settings', exact: true }).click();
    await tracks.waitFor();
    assert.equal(await trackRows('column').count(), 2);
    assert.equal(await trackRows('row').count(), 2);
    await capture('layout-grid-tracks'); await tracks.getByRole('button', { name: 'Close', exact: true }).click(); await settle();
    checks.push('Grid picker exposes 96 actual cells, column-count reflow has one Undo/Redo, and native track settings retain explicit track rows');

    await roundTrip('layout-grid-fixed-value', async () => {
      await openTracks();
      const metric = track('column', 0).locator('input');
      await metric.fill('130'); await metric.press('Enter'); await settle();
      await capture('layout-grid-fixed-value-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridColumnTracks')?.[0]?.value === 130);
    await roundTrip('layout-grid-fill-value', async () => {
      await openTracks();
      const metric = track('column', 1).locator('input');
      await metric.fill('2fr'); await metric.press('Enter'); await settle();
      await capture('layout-grid-fill-value-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridColumnTracks')?.[1]?.value === 2);
    await roundTrip('layout-grid-hug', async () => {
      await openTracks(); await track('column', 0).getByRole('combobox', { name: 'Track sizing', exact: true }).click();
      await page.getByRole('option', { name: 'Hug contents', exact: true }).click(); await settle();
      assert.equal(await track('column', 0).locator('input[readonly]').count(), 1);
      await capture('layout-grid-hug-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridColumnTracks')?.[0]?.mode === 'HUG'
      && documentValue(after, 'layout-grid', 'gridColumnTracks')?.[0]?.value === 0);
    checks.push('Grid Fixed, fractional Fill and Hug edits use real track controls and complete-record history');

    await roundTrip('layout-grid-add-column', async () => {
      await openTracks(); await tracks.getByRole('button', { name: 'Add column', exact: true }).click(); await settle();
      assert.equal(await track('column', 2).count(), 1); await capture('layout-grid-add-column-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridColumnTracks')?.length === 3);
    await roundTrip('layout-grid-remove-row', async () => {
      await openTracks(); await track('row', 1).getByRole('button', { name: 'Remove row 2 of 2', exact: true }).click(); await settle();
      await capture('layout-grid-remove-row-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridRowTracks')?.length === 1);
    checks.push('Grid add/remove change real stable track collections and each preserve a single complete-record history action');

    await roundTrip('layout-grid-reorder', async () => {
      await openTracks();
      const start = await track('column', 0).getByRole('button', { name: /^Grid column 1 of/ }).boundingBox();
      const end = await track('column', 1).boundingBox();
      assert.ok(start && end);
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down(); await page.mouse.move(start.x + start.width / 2, end.y + end.height + 3, { steps: 12 });
      await page.mouse.up(); await settle(); await capture('layout-grid-reorder-open'); await closeTracks();
    }, after => documentValue(after, 'layout-grid', 'gridColumnTracks')?.map(item => item.id).join(',') === 'layout-column-b,layout-column-a');
    checks.push('Pointer reorder preserves stable track identity, real geometry and one complete-record Undo/Redo');

    phase = 'layout-grid-keyboard'; await openTracks();
    const cells = track('column', 0).getByRole('gridcell');
    await cells.nth(0).focus(); await page.keyboard.press('ArrowRight');
    assert.equal(await track('column', 0).getByRole('combobox', { name: 'Track sizing', exact: true })
      .evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('ArrowDown');
    assert.equal(await track('column', 1).getByRole('combobox', { name: 'Track sizing', exact: true })
      .evaluate(element => element === document.activeElement), true);
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
    assert.equal(await track('column', 1).locator('input').evaluate(element => element === document.activeElement), true);
    await capture('layout-grid-keyboard'); await page.keyboard.press('Escape'); await closeTracks();
    checks.push('Grid arrow keys navigate actual cells and Enter transfers focus to the selected track metric');

    await select('layout-a'); await select('layout-b', [modifier]); await capture('layout-multi');
    await roundTrip('layout-loose-auto-wrapper', () => root.getByRole('checkbox', { name: 'Toggle auto layout', exact: true }).click(), (after, before) => {
      const a = after.documents.get('layout-a'), b = after.documents.get('layout-b');
      return a.parentId === b.parentId && a.parentId !== 'layout-frame'
        && !before.documents.has(a.parentId) && after.documents.get(a.parentId)?.layoutMode === 'HORIZONTAL';
    });
    checks.push('Loose peer selection wraps into one real Auto Layout frame and one Undo/Redo restores complete hierarchy and records');

    await select('layout-text'); assert.equal(await root.getByRole('radio', { name: 'Fixed size', exact: true }).isVisible(), true); await capture('layout-text');
    await select('layout-text-peer', [modifier]); await capture('layout-multi-text');
    await select('layout-text-path'); assert.equal(await root.getByRole('radio', { name: 'Fixed size', exact: true }).count(), 0); await capture('layout-text-path');
    await select('layout-line'); await capture('layout-line');
    await select('layout-vector'); await capture('layout-vector');
    await select('layer-local:layout-local'); await capture('layout-local');
    await select('layout-a', [modifier]); await capture('layout-mixed-local-document');
    await roundTrip('layout-mixed-width', () => edit('width', 125), after =>
      documentValue(after, 'layout-a', 'width') === 125 && after.locals.find(item => item.id === 'layout-local')?.width === 125);
    checks.push('Mixed local/document Width edits both authoritative records in one native Undo/Redo');
    checks.push('Actual Layers selection reaches text, multi-text, text-on-path, line, completed-vector, restored-local and mixed Layout routes');

    await page.locator('[data-page-id="layout-other-page"]').click(); await settle();
    await select('layout-section'); await capture('layout-section');
    await page.locator('[data-page-id="page-1"]').click(); await settle(); await expand('layout-frame'); await select('layout-frame');
    checks.push('Section and page-return Layout routes publish from current native selection');
    phase = 'layout-reload';
    await select('layer-local:layout-local'); await select('layout-a', [modifier]); await edit('width', 115);
    const persisted = await eventually(records, value => value.documents.get('layout-a')?.width === 115
      && value.locals.find(item => item.id === 'layout-local')?.width === 115, 'Mixed width before actual reload');
    await page.reload(); await settle(); await expand('layout-frame');
    await restoreRecords(persisted, 'Actual reload retains complete changed document and local records');
    await select('layer-local:layout-local'); await select('layout-a', [modifier]);
    assert.equal(await input('Width').inputValue(), '115'); await capture('layout-reload');
    checks.push('Actual page reload restores complete mixed-owner records and the shared Layout width presentation');
    // Keep the strict final-track regression last: the frozen native owner
    // coalesces these adjacent removals. Earlier paths can still be captured,
    // but the run must remain failed until the replacement fixes that defect.
    const beforeFinalTrack = await records();
    await openTracks(); await track('row', 1).getByRole('button', { name: 'Remove row 2 of 2', exact: true }).click(); await settle();
    await eventually(records, value => documentValue(value, 'layout-grid', 'gridRowTracks')?.length === 1, 'Single-row setup');
    await roundTrip('layout-grid-remove-final-row', async () => {
      await openTracks(); await track('row', 0).getByRole('button', { name: 'Remove row 1 of 1', exact: true }).click(); await settle();
      assert.equal(await tracks.isVisible(), false, 'Removing final row closes Grid settings');
    }, after => documentValue(after, 'layout-grid', 'layoutMode') !== 'GRID');
    await history(false); await restoreRecords(beforeFinalTrack, 'Undo single-row setup');
    checks.push('Final Grid track removal disables Auto Layout, closes settings and restores the complete original records through history');
    if (expectReact) await checkInspectorLayoutLifecycle({ page, checks, root, select, expand,
      settle, records, scene, restoreRecords, roundTrip, capture });
    if (process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_EXTENDED === '1') {
      phase = 'layout-extended';
      await checkInspectorLayoutExtended({ page, checks, root, select, edit, editInput, sizing,
        roundTrip, capture, records, restoreRecords, history, settle });
    }
    if (process.env.FIGMIG_EDITOR_INSPECTOR_LAYOUT_CAPABILITIES === '1') {
      phase = 'layout-capabilities';
      await checkInspectorLayoutCapabilities({ page, checks, root, select, edit, editInput,
        roundTrip, capture, records, restoreRecords, history, settle });
    }
    console.info('Layout baseline remaining cases:', JSON.stringify(INSPECTOR_LAYOUT_UNCAPTURED));
    }
  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 5500)}`, { cause: error });
    console.error(failure.message);
    try {
      console.error('Layout bounded fixture evidence', JSON.stringify({
        phase, url: page.url(), state: await state(), scene: await scene(),
        fields: await root.locator('input').evaluateAll(inputs => inputs.map(item => ({ value: item.value, label: item.getAttribute('aria-label'), field: item.closest('.design-field')?.dataset.designProperty }))),
      }).slice(0, 10000));
      await shot('layout-failure');
    } catch {}
  } finally {
    const errors = [];
    const clean = async (label, action) => {
      try { await action(); } catch (error) { errors.push(new Error(`[${label}] ${String(error?.stack || error).slice(0, 2500)}`, { cause: error })); }
    };
    await clean('pointer release', () => page.mouse.up());
    await clean('inert manifest navigation', () => page.goto(manifestUrl));
    await clean('original storage', () => page.evaluate(({ local, session }) => {
      localStorage.clear(); sessionStorage.clear();
      for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, saved));
    await clean('original URL', async () => { await page.goto(originalUrl); await settle(); });
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), 'Layout fixture cleanup failed');
  }
  if (failure) throw failure;
  checks.push('Private Layout fixture restored both storage areas and original URL after inert pagehide; no native command or DOM-state injection');
}
