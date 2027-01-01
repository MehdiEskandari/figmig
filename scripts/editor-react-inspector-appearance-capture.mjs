import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { decodedCornerRadiiValues } from '../apps/viewer_app/viewer-app/corner-smoothing-geometry.js';

export const INSPECTOR_APPEARANCE_FIXTURE_NAME = 'Inspector Appearance migration fixture';
export const INSPECTOR_APPEARANCE_FIXTURE_MARKER = 'editor-inspector-appearance-v1';
const SESSION = 'figmig:editor-inspector-appearance-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

// These are evidence limits, not silent passes. Root runs this helper against
// retained native and replacement builds; a failed workflow remains a failure.
export const INSPECTOR_APPEARANCE_UNCAPTURED = Object.freeze([
  'Variable binding/detach/create, visibility Boolean variables and inherited/explicit variable modes; no invented variable catalog is supplied',
  'Mask controls, shared paint/style menus and their separate native owners',
  'Numeric scrub/IME, smoothing pointer-drag cancellation, actor/permission/selection ABA and concurrent record replacement',
  'Scale, Slice, active Pen draft, local point editing, mixed text and component/instance-specific routes',
  'Every blend mode and renderer plane, mock/WASM comparison and final source/release visual parity',
  'Applied Blend row keyboard opening/navigation; pointer capture uses its painted delegated trigger, not its pointer-transparent focus control',
]);
export const INSPECTOR_APPEARANCE_KNOWN_NATIVE_ISSUES = Object.freeze([
  'Frozen native smoothing Close inherits pointer-events:none from its flyout carrier; computed styles and elementsFromPoint prove the scene-board receives its pointer target instead',
  'Frozen native Appearance: entering 60% Corner smoothing produced a removeChild runtime error; its source call path and replacement behavior remain unverified',
]);

export function createInspectorAppearanceFixture() {
  const nodes = [];
  const add = (id, parentId, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({
      id, parentId, pageId: parent?.pageId || parentId, name: id, type, kind: type,
      x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      visible: true, opacity: 1, rotation: 0,
      sort_index: nodes.filter(node => node.parentId === parentId).length,
      fills: solid('#68A0C8'), ...extra,
    });
  };
  add('appearance-frame', 'page-1', 'FRAME', 30, 30, 620, 470, { fills: solid('#353B48'), clipsContent: false });
  add('appearance-a', 'appearance-frame', 'RECTANGLE', 24, 30, 110, 75, { cornerRadius: 4 });
  add('appearance-fractional', 'appearance-frame', 'RECTANGLE', 164, 30, 125, 80, {
    opacity: 0.7, cornerRadius: 0,
    cornerRadii: { topLeft: 3.25, topRight: 7.5, bottomRight: 12.75, bottomLeft: 1.125 },
    blendMode: 'MULTIPLY', blendModeApplied: true,
  });
  add('appearance-polygon', 'appearance-frame', 'REGULAR_POLYGON', 330, 30, 100, 95, {
    nativeToolKind: 'polygon', pointCount: 5, polygonSides: 5, sides: 5, cornerRadius: 0,
  });
  add('appearance-star', 'appearance-frame', 'STAR', 465, 30, 100, 95, {
    nativeToolKind: 'star', pointCount: 5, starPointCount: 5, innerRatio: 0.382, cornerRadius: 0,
  });
  add('appearance-text', 'appearance-frame', 'TEXT', 24, 150, 180, 52, {
    text: 'Appearance text', fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400,
    fontSize: 18, lineHeight: 26, textAutoResize: 'NONE',
    textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP', fills: solid('#EEEEEE'),
  });
  add('appearance-ellipse', 'appearance-frame', 'ELLIPSE', 245, 150, 90, 75);
  add('appearance-line', 'appearance-frame', 'LINE', 390, 180, 150, 0, {
    fills: [], strokes: solid('#E4A349'), strokeWeight: 3, strokeAlign: 'CENTER',
  });
  add('appearance-vector', 'appearance-frame', 'VECTOR', 245, 300, 190, 45, {
    fills: [], strokes: solid('#E4A349'), strokeWeight: 3, strokeAlign: 'CENTER',
    vectorPaths: [{ svgPath: 'M 0 40 C 40 0 100 0 140 40 L 190 45', windingRule: 'NONZERO' }],
    vectorViewWidth: 190, vectorViewHeight: 45,
  });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return {
    schemaVersion: 1, sourceFile: INSPECTOR_APPEARANCE_FIXTURE_NAME,
    meta: { file_name: INSPECTOR_APPEARANCE_FIXTURE_NAME, migration_fixture: INSPECTOR_APPEARANCE_FIXTURE_MARKER },
    pages: [{ id: 'page-1', name: 'Appearance', sort_index: 0, nodeCount: nodes.length,
      topLevelIds: ['appearance-frame'], bounds: { x: 0, y: 0, w: 700, h: 560 } }],
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: {
      version: 4, updatedAt: 1, fileName: INSPECTOR_APPEARANCE_FIXTURE_NAME,
      comments: [], rulerGuides: [], documentState: null, pageState: null,
      pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
      localObjects: [{
        id: 'appearance-local', pageId: 'page-1', parentId: 'appearance-frame',
        kind: 'rectangle', type: 'RECTANGLE', label: 'Local Appearance rectangle',
        x: 54, y: 300, width: 110, height: 75, rotation: 0, visible: true, opacity: 0.8,
        fill: '#85C899', fills: solid('#85C899'), stroke: 'none', strokes: [],
        strokeWeight: 0, strokeAlign: 'INSIDE', cornerRadius: 6,
      }],
    },
  };
}

export function inspectorAppearanceFixtureUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Appearance fixture must be private loopback');
  assert.equal(url.username, ''); assert.equal(url.password, '');
  assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  assert.equal(url.searchParams.getAll('manifest').length, 1);
  assert.ok(['/fixture.json', '/inspector-appearance-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode']) {
    assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  }
  return url;
}

export async function assertInspectorAppearanceFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_APPEARANCE_CAPTURE === '1'
    || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-appearance', 'Enable private Inspector Appearance capture explicitly');
  const url = inspectorAppearanceFixtureUrl(page.url());
  const response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok(), 'Appearance fixture manifest must load');
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, INSPECTOR_APPEARANCE_FIXTURE_NAME);
  assert.equal(fixture.meta?.migration_fixture, INSPECTOR_APPEARANCE_FIXTURE_MARKER);
  assert.deepEqual(fixture, createInspectorAppearanceFixture(), 'Only this deterministic private manifest can authorize storage replacement');
  return { url, fixture };
}

export function materializeInspectorAppearanceRecords(fixture, scene) {
  const pages = new Set(fixture.pages.map(page => page.id));
  const documents = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const delta of scene?.documentState?.updatedNodes || []) {
    assert.ok(documents.has(delta.id), `Unknown updated fixture node ${delta.id}`);
    documents.set(delta.id, expandPersistedNodeRecord(delta, documents.get(delta.id)));
  }
  for (const record of scene?.documentState?.addedNodes || []) {
    assert.ok(!documents.has(record.id), `Duplicate added fixture node ${record.id}`);
    assert.ok(pages.has(record.pageId), 'Added node left private fixture');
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

export async function captureInspectorAppearance({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertInspectorAppearanceFixture(page);
  const originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  let phase = 'setup', failure;
  const onPageError = error => console.error('Appearance runtime error:', String(error?.stack || error).slice(0, 7000));
  page.on('pageerror', onPageError);
  const root = page.locator('[data-design-section="appearance"]');
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const field = label => root.locator(`input[aria-label="${label}"]`);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const settle = async () => {
    await page.waitForFunction(() => {
      if (document.body.classList.contains('viewer-loading-error')) {
        throw new Error(document.getElementById('viewer-loading-error')?.textContent || 'Appearance fixture bootstrap failed');
      }
      const viewport = document.getElementById('viewport');
      return document.body.classList.contains('viewer-ready') && !!window.FigmaViewerRuntime && viewport
        && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { phase = name; await settle(); await shot(name); };
  const select = async (id, modifiers = []) => {
    await row(id).locator('.layer-name').click({ modifiers }); await settle();
    assert.equal(await row(id).getAttribute('aria-selected'), 'true');
  };
  const expandFrame = async () => {
    if (await row('appearance-frame').getAttribute('aria-expanded') !== 'true') {
      await row('appearance-frame').locator('[data-toggle-id]').click();
    }
    await settle();
  };
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {
      try { return JSON.parse(storage.getItem(key)); } catch { return null; }
    })).filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_APPEARANCE_FIXTURE_NAME);
  const records = async () => materializeInspectorAppearanceRecords(fixture, await scene());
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
          differences.push({ domain, id, fields: Object.fromEntries([...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])]
            .filter(key => !isDeepStrictEqual(a?.[key], b?.[key])).map(key => [key, { before: a?.[key], after: b?.[key] }])) });
        }
      }
      console.error('Appearance history record differences:', JSON.stringify(differences).slice(0, 8000));
      throw error;
    }
  };
  const roundTrip = async (name, invoke, accept) => {
    phase = name; const before = await records();
    await invoke(); await settle();
    const after = await eventually(records, value => accept(value, before), `${name}: persisted native result`);
    assert.notDeepEqual(after, before, `${name}: actual records must change`);
    await capture(name);
    if (name === 'appearance-star-count') {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await shot('appearance-star-count-two-frames');
      await page.waitForTimeout(500);
      await shot('appearance-star-count-delayed');
    }
    await history(false); await restoreRecords(before, `${name}: one Undo restores complete document and local records`);
    await history(true); await restoreRecords(after, `${name}: one Redo restores complete document and local records`);
    await history(false); await restoreRecords(before, `${name}: cleanup Undo`);
    return after;
  };
  const edit = async (label, value) => {
    await field(label).click(); await field(label).fill(String(value)); await field(label).press('Enter'); await settle();
  };
  const corners = async open => {
    const button = root.getByRole('button', { name: 'Individual corners', exact: true });
    if (await button.getAttribute('aria-expanded') !== String(open)) await button.click();
    await settle(); assert.equal(await button.getAttribute('aria-expanded'), String(open));
  };
  const local = value => value.locals.find(record => record.id === 'appearance-local');
  const uniformRadius = (record, expected) => !!record && Object.values(decodedCornerRadiiValues(record)).every(value => value === expected);
  const blend = page.locator('.design-appearance-blend-menu, .design-appearance-blend-select-menu');
  const blendOption = name => blend.getByText(name === 'SCREEN' ? 'Screen' : name === 'MULTIPLY' ? 'Multiply' : 'Normal', { exact: true });
  const openBlend = async (applied = false) => {
    // The common field carrier owns the pointer route in both renderers; its
    // child focus control is transparent in native and interactive in React.
    await (applied ? root.locator('.design-appearance-blend-field-container')
      : root.getByRole('button', { name: 'Apply blend mode', exact: true })).click();
    await blend.waitFor({ state: 'visible' }); await settle();
  };
  const cancelBlend = async name => {
    phase = name;
    const before = await records();
    await openBlend(name.includes('applied'));
    // Native mixed preview reserves an interaction on opening. Hover does not
    // commit a mode; record both the actual open and canceled states unchanged.
    await blendOption('SCREEN').hover();
    await restoreRecords(before, `${name}: opening/hover does not persist a blend choice`);
    await capture(name);
    await page.keyboard.press('Escape'); await blend.waitFor({ state: 'hidden' }); await settle();
    await restoreRecords(before, `${name}: Escape cancels native preview without changing complete records`);
    assert.equal(await root.isVisible(), true, 'Menu Escape preserves Appearance selection');
  };
  const chooseBlend = async (name, applied = false) => {
    await openBlend(applied); await blendOption(name).click();
    await blend.waitFor({ state: 'hidden' }); await settle();
  };
  const smoothing = page.getByRole('dialog', { name: 'Corner smoothing', exact: true });
  const openSmoothing = async () => {
    await corners(true); await root.getByRole('button', { name: 'Corner smoothing', exact: true }).click();
    await smoothing.waitFor(); await settle();
  };
  const closeSmoothing = async () => {
    if (await smoothing.isVisible()) {
      const close = smoothing.getByRole('button', { name: 'Close', exact: true });
      // Read the actual pointer owner before clicking. This leaves a bounded
      // diagnostic if a painted native dialog inherits a transparent carrier.
      console.info('Appearance smoothing pointer evidence', JSON.stringify(await close.evaluate(button => {
        const rect = button.getBoundingClientRect(), ancestors = [];
        for (let node = button; node && ancestors.length < 8; node = node.parentElement) {
          const style = getComputedStyle(node);
          ancestors.push({ tag: node.tagName, id: node.id, class: node.className,
            pointerEvents: style.pointerEvents, zIndex: style.zIndex, visibility: style.visibility });
        }
        return { ancestors, center: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
          hits: document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).slice(0, 5)
            .map(node => ({ tag: node.tagName, id: node.id, class: node.className })) };
      })));
      await close.click();
    }
    await settle();
  };

  try {
    // Inert navigation flushes the outgoing page before clearing storage; its
    // pagehide must not overwrite either the private fixture or restored data.
    await page.goto(manifestUrl);
    await page.evaluate(({ key, marker }) => {
      localStorage.clear(); sessionStorage.clear(); sessionStorage.setItem(key, marker);
    }, { key: SESSION, marker: INSPECTOR_APPEARANCE_FIXTURE_MARKER });
    const next = new URL(url); next.hash = 'page=page-1'; next.searchParams.delete('restore-local-scene');
    await page.goto(next.href); await settle(); await expandFrame(); await select('appearance-a');
    if (expectReact) assert.equal(await root.getAttribute('data-inspector-appearance'), 'react');
    assert.equal(await field('Opacity').inputValue(), '100%');
    assert.equal(await field('Corner radius').inputValue(), '4');
    await capture('appearance-ordinary');
    await roundTrip('appearance-document-opacity', () => edit('Opacity', '60%'), after => after.documents.get('appearance-a')?.opacity === 0.6);
    await roundTrip('appearance-document-radius', () => edit('Corner radius', '12.5'), after => uniformRadius(after.documents.get('appearance-a'), 12.5));
    checks.push('Ordinary Opacity and fractional uniform corners persist with one complete-record Undo/Redo each');

    await select('appearance-fractional');
    assert.equal(await field('Corner radius').inputValue(), 'Mixed'); await corners(true);
    for (const [label, value] of [['Top left', '3.25'], ['Top right', '7.5'], ['Bottom right', '12.75'], ['Bottom left', '1.125']]) {
      assert.equal(await field(`${label} corner radius`).inputValue(), value);
    }
    await capture('appearance-fractional-corners');
    await roundTrip('appearance-single-corner', () => edit('Top left corner radius', '9.75'), after =>
      decodedCornerRadiiValues(after.documents.get('appearance-fractional')).topLeft === 9.75);
    checks.push('Unequal authored corner fractions remain exact and one corner edit restores all complete records through history');

    await select('layer-local:appearance-local'); await corners(false); await capture('appearance-local');
    await roundTrip('appearance-local-opacity', () => edit('Opacity', '35%'), after => local(after)?.opacity === 0.35);
    await roundTrip('appearance-local-radius', () => edit('Corner radius', '8.25'), after => uniformRadius(local(after), 8.25));
    await select('appearance-a', [modifier]); await capture('appearance-mixed');
    assert.equal(await field('Opacity').getAttribute('placeholder'), 'Mixed');
    await roundTrip('appearance-mixed-opacity', () => edit('Opacity', '55%'), after =>
      after.documents.get('appearance-a')?.opacity === 0.55 && local(after)?.opacity === 0.55);
    await roundTrip('appearance-mixed-radius', () => edit('Corner radius', '11.5'), after =>
      uniformRadius(after.documents.get('appearance-a'), 11.5) && uniformRadius(local(after), 11.5));
    checks.push('Local and mixed document/local Opacity and corners update actual owners atomically with complete-record history');

    await cancelBlend('appearance-mixed-blend-preview-cancel');
    await roundTrip('appearance-mixed-blend-commit', () => chooseBlend('SCREEN'), after =>
      // The native local-record mapper transports blendMode, not the document
      // presentation flag. Non-Normal local modes derive their applied row.
      after.documents.get('appearance-a')?.blendMode === 'SCREEN'
      && after.documents.get('appearance-a')?.blendModeApplied === true
      && local(after)?.blendMode === 'SCREEN');
    await select('appearance-a'); await cancelBlend('appearance-header-blend-preview-cancel');
    await roundTrip('appearance-header-blend-commit', () => chooseBlend('MULTIPLY'), after =>
      after.documents.get('appearance-a')?.blendMode === 'MULTIPLY' && after.documents.get('appearance-a')?.blendModeApplied === true);
    await select('appearance-fractional'); await cancelBlend('appearance-applied-blend-preview-cancel');
    await roundTrip('appearance-applied-blend-commit', () => chooseBlend('NORMAL', true), after =>
      after.documents.get('appearance-fractional')?.blendMode === 'NORMAL' && after.documents.get('appearance-fractional')?.blendModeApplied === true);
    checks.push('Header, applied-row and mixed Blend menus preserve records on preview cancel and commit one undoable choice, including explicit Normal');

    await select('appearance-polygon'); await corners(false);
    assert.equal(await field('Count').inputValue(), '5'); assert.equal(await field('Ratio').count(), 0);
    await roundTrip('appearance-polygon-count', () => edit('Count', '7'), after => {
      const node = after.documents.get('appearance-polygon');
      return ['appearanceCount', 'count', 'pointCount', 'polygonSides', 'sides'].every(key => node?.[key] === 7);
    });
    await select('appearance-star'); assert.equal(await field('Count').inputValue(), '5');
    await roundTrip('appearance-star-count', () => edit('Count', '6'), after => {
      const node = after.documents.get('appearance-star');
      return ['appearanceCount', 'count', 'pointCount', 'starPointCount'].every(key => node?.[key] === 6);
    });
    await roundTrip('appearance-star-ratio', () => edit('Ratio', '45%'), after => {
      const node = after.documents.get('appearance-star');
      return ['innerRatio', 'starInnerRatio', 'ratio'].every(key => node?.[key] === 0.45);
    });
    checks.push('Real Polygon and Star metadata expose Count/Ratio; edits retain every native scalar/path field through one Undo/Redo');

    for (const kind of ['text', 'ellipse', 'line']) {
      await select(`appearance-${kind}`);
      assert.equal(await field('Corner radius').isDisabled(), true);
      assert.equal(await root.getByRole('button', { name: 'Individual corners', exact: true }).count(), 0);
      assert.equal(await field('Count').count(), 0); assert.equal(await field('Ratio').count(), 0);
      assert.equal(await field('Opacity').isEnabled(), true); await capture(`appearance-disabled-corners-${kind}`);
    }
    checks.push('Text, Ellipse and Line retain enabled Opacity, disabled radius and no unsupported individual/count/ratio controls');

    await select('appearance-vector'); await capture('appearance-vector-ordinary');
    const beforePointMode = await records();
    await page.locator('[data-design-action="toggle-vector-edit-mode"]:visible').first().click(); await settle();
    await page.locator('#quick-toolbar-vector-edit-row').waitFor({ state: 'visible' });
    assert.equal(await root.count(), 0, 'Point editing excludes ordinary Appearance');
    const pointRadius = page.locator('[data-design-section="vectorPath"] .design-position-field--cornerRadius input');
    assert.equal(await pointRadius.count(), 1, 'Already migrated Position has the only point-radius control');
    assert.equal(await pointRadius.getAttribute('readonly'), ''); await capture('appearance-excluded-point-edit');
    await page.locator('#quick-toolbar [data-vector-edit-tool="close"]').click(); await settle();
    assert.equal(await root.isVisible(), true); await restoreRecords(beforePointMode, 'Point-mode entry and Done do not edit document appearance');
    checks.push('Actual vector edit entry excludes Appearance and retains the sole readonly document point-radius owner in Position');

    phase = 'appearance-reload';
    await select('layer-local:appearance-local'); await select('appearance-a', [modifier]); await edit('Opacity', '65%');
    const persisted = await eventually(records, value => value.documents.get('appearance-a')?.opacity === 0.65
      && local(value)?.opacity === 0.65, 'Mixed opacity before actual reload');
    await page.reload(); await settle(); await expandFrame();
    await restoreRecords(persisted, 'Actual reload retains complete document and local Appearance records');
    await select('layer-local:appearance-local'); await select('appearance-a', [modifier]);
    assert.equal(await field('Opacity').inputValue(), '65%'); await capture('appearance-reload');
    checks.push('Actual reload restores mixed-owner Appearance records and their shared Opacity presentation');

    // Keep the reproduced native text/blur failure strict and last, so it does
    // not prevent independent route/reload evidence. Neither flow is skipped.
    await select('appearance-a');
    await roundTrip('appearance-smoothing-range-keyboard', async () => {
      await openSmoothing();
      const range = smoothing.getByRole('slider', { name: 'Corner smoothing', exact: true });
      await range.focus(); await range.press('ArrowRight'); await settle(); await closeSmoothing();
    }, after => after.documents.get('appearance-a')?.cornerSmoothing === 0.01);
    checks.push('Smoothing range keyboard gesture persists generated geometry and passes complete-record history');
    await roundTrip('appearance-smoothing-text', async () => {
      await openSmoothing();
      const input = smoothing.getByRole('textbox', { name: 'Corner smoothing percentage', exact: true });
      await input.fill('60%'); await input.press('Enter'); await settle();
      await capture('appearance-smoothing-dialog'); await closeSmoothing();
    }, after => after.documents.get('appearance-a')?.cornerSmoothing === 0.6);
    checks.push('Smoothing text commit and Close retain one complete-record Undo/Redo without a detached dialog');
    console.info('Appearance baseline remaining cases:', JSON.stringify(INSPECTOR_APPEARANCE_UNCAPTURED));
  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 5500)}`, { cause: error });
    console.error(failure.message);
    try {
      console.error('Appearance bounded fixture evidence', JSON.stringify({ phase, url: page.url(), state: await state(), scene: await scene(),
        fields: await root.locator('input').evaluateAll(inputs => inputs.map(input => ({ value: input.value, label: input.getAttribute('aria-label'), disabled: input.disabled }))),
      }).slice(0, 10000));
      await shot('appearance-failure');
    } catch {}
  } finally {
    const errors = [];
    const clean = async (label, action) => {
      try { await action(); } catch (error) {
        const bounded = new Error(`[${label}] ${String(error?.stack || error).slice(0, 2500)}`, { cause: error });
        errors.push(bounded); console.error(bounded.message);
      }
    };
    await clean('pointer release', () => page.mouse.up());
    await clean('inert manifest navigation', () => page.goto(manifestUrl));
    await clean('original storage', () => page.evaluate(({ local, session }) => {
      localStorage.clear(); sessionStorage.clear();
      for (const [key, value] of local) localStorage.setItem(key, value);
      for (const [key, value] of session) sessionStorage.setItem(key, value);
    }, saved));
    await clean('original URL', async () => { await page.goto(originalUrl); await settle(); });
    page.off('pageerror', onPageError);
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), 'Appearance fixture cleanup failed');
  }
  if (failure) throw failure;
  checks.push('Private Appearance fixture restored both storage areas and original URL after inert pagehide; no native command or DOM-state injection');
}
