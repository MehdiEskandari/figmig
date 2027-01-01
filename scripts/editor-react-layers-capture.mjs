import assert from 'node:assert/strict';

export const LAYERS_FIXTURE_NAME = 'Layers migration fixture';
export const LAYERS_FIXTURE_MARKER = 'editor-layers-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = color => [{ type: 'SOLID', color, opacity: 1, visible: true }];

// This is an isolated portable manifest, including supported v4 legacy-local
// objects. No application internals or renderer/UI markup are injected.
export function createLayersFixture() {
  const nodes = [];
  const add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const pageId = parent?.pageId || (parentId === 'layers-library' ? 'layers-library' : 'page-1');
    const ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    const node = { id, parentId, pageId, name, type, kind: type, x: ax, y: ay, width, height,
      localWidth: width, localHeight: height, localTransform: transform(x, y), absoluteTransform: transform(ax, ay),
      visible: true, opacity: 1, fills: solid('rgba(84, 127, 210, 1)'), ...extra };
    nodes.push(node); return node;
  };
  add('frame-a', 'page-1', 'Mixed hierarchy', 'FRAME', 40, 40, 310, 330, { fills: solid('rgba(48, 53, 66, 1)') });
  add('layers-text', 'frame-a', 'Label <safe> & فارسی', 'TEXT', 18, 20, 255, 28, {
    text: 'Layers fixture', fontFamily: 'Arial', fontStyle: 'Regular', fontSize: 18, fontWeight: 400,
    lineHeight: 28, textAutoResize: 'HEIGHT', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP',
    fills: solid('rgba(240, 240, 245, 1)'),
  });
  add('layers-image', 'frame-a', 'Image filled shape', 'RECTANGLE', 18, 70, 90, 65, {
    fills: [{ type: 'IMAGE', imageRef: 'layers-pixel', scaleMode: 'FILL', opacity: 1 }],
  });
  add('layers-vector', 'frame-a', 'Fitted triangle', 'VECTOR', 130, 70, 90, 65, {
    vectorPaths: [{ svgPath: 'M8 5 L82 30 L16 58 Z', windingRule: 'NONZERO' }],
  });
  add('layers-mask', 'frame-a', 'Mask source', 'ELLIPSE', 18, 155, 75, 75, { isMask: true });
  add('layers-hidden', 'frame-a', 'Hidden parent', 'GROUP', 120, 155, 130, 75, { visible: false, fills: [] });
  add('layers-hidden-child', 'layers-hidden', 'Inherited hidden', 'RECTANGLE', 5, 5, 50, 40);
  add('layers-locked', 'frame-a', 'Locked parent', 'FRAME', 18, 245, 110, 65, { locked: true });
  add('layers-locked-child', 'layers-locked', 'Inherited locked', 'RECTANGLE', 5, 5, 45, 35);
  add('frame-b', 'page-1', 'Auto Layout siblings', 'FRAME', 400, 40, 230, 165, {
    layoutMode: 'VERTICAL', primaryAxisSizingMode: 'FIXED', counterAxisSizingMode: 'FIXED',
    paddingLeft: 12, paddingRight: 12, paddingTop: 12, paddingBottom: 12, itemSpacing: 8,
    fills: solid('rgba(55, 65, 75, 1)'),
  });
  add('layers-flow-a', 'frame-b', 'Flow first', 'RECTANGLE', 12, 12, 180, 38);
  add('layers-flow-b', 'frame-b', 'Flow second', 'RECTANGLE', 12, 58, 180, 38);
  add('layers-flow-c', 'frame-b', 'Flow third', 'RECTANGLE', 12, 104, 180, 38);
  add('layers-set', 'page-1', 'Button variants', 'FRAME', 400, 255, 260, 145, { kind: 'COMPONENT_SET', fills: [] });
  add('layers-variant-a', 'layers-set', 'State=Default', 'SYMBOL', 16, 16, 95, 48, { kind: 'VARIANT' });
  add('layers-variant-label', 'layers-variant-a', 'Variant label', 'TEXT', 10, 10, 70, 25, {
    text: 'Default', fontFamily: 'Arial', fontStyle: 'Regular', fontSize: 14, lineHeight: 20,
    textAutoResize: 'WIDTH_AND_HEIGHT', fills: solid('rgba(255, 255, 255, 1)'),
  });
  add('layers-variant-b', 'layers-set', 'State=Pressed', 'SYMBOL', 135, 16, 95, 48, { kind: 'VARIANT', fills: solid('rgba(130, 85, 210, 1)') });
  add('layers-master', 'layers-library', 'Nested source', 'SYMBOL', 30, 30, 180, 110);
  add('layers-master-child', 'layers-master', 'Source child', 'RECTANGLE', 12, 12, 140, 38);
  add('layers-nested-master', 'layers-library', 'Small source', 'SYMBOL', 260, 30, 70, 38);
  add('layers-nested-child', 'layers-nested-master', 'Nested leaf', 'RECTANGLE', 5, 5, 35, 20);
  add('layers-nested-instance', 'layers-master', 'Nested instance', 'INSTANCE', 12, 62, 70, 38, { symbolId: 'layers-nested-master' });
  add('layers-instance', 'page-1', 'Overridden instance', 'INSTANCE', 40, 430, 180, 110, {
    symbolId: 'layers-master', instanceOverrides: [{ path: ['layers-master-child'], pathKey: 'layers-master-child', name: 'Overridden child' }],
  });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const pages = [['page-1', 'Layers'], ['layers-library', 'Sources']].map(([id, name], sort_index) => ({
    id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
    topLevelIds: nodes.filter(node => node.pageId === id && node.parentId === id).map(node => node.id),
    bounds: { x: 0, y: 0, w: 850, h: 650 },
  }));
  return {
    schemaVersion: 1, sourceFile: LAYERS_FIXTURE_NAME,
    meta: { file_name: LAYERS_FIXTURE_NAME, migration_fixture: LAYERS_FIXTURE_MARKER }, pages, nodes, tree: null,
    imageMap: { 'layers-pixel': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=' },
    fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
    figmigEditorState: { version: 4, updatedAt: 1, fileName: LAYERS_FIXTURE_NAME, comments: [], rulerGuides: [],
      localObjects: [
        { id: 'layers-local-child', pageId: 'page-1', parentId: 'frame-a', parentOwner: 'document', kind: 'rectangle',
          label: 'Local child', x: 205, y: 290, width: 90, height: 45, visible: true, opacity: 1, fill: '#E5A544', fills: solid('#E5A544') },
        { id: 'layers-local-frame', pageId: 'page-1', kind: 'frame', label: 'Local frame',
          x: 400, y: 450, width: 190, height: 95, visible: true, opacity: 1, fill: '#375B48', fills: solid('#375B48') },
      ], documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
    },
  };
}

export async function assertLayersFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_LAYERS_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'layers',
    'Set FIGMIG_EDITOR_LAYERS_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=layers explicitly');
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Layers checks require a private loopback runner');
  assert.equal(url.protocol, 'http:'); assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  const manifestPath = url.searchParams.get('manifest');
  assert.ok(['/fixture.json', '/layers-fixture.json'].includes(manifestPath));
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const response = await page.request.get(new URL(manifestPath, url).href); assert.ok(response.ok());
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, LAYERS_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, LAYERS_FIXTURE_MARKER);
  return { url, fixture };
}

async function readPersistedLayersScene(page) {
  const scene = await page.evaluate(fileName => {
    const candidates = [localStorage, sessionStorage].flatMap(store => Object.keys(store)
      .filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
      .filter(record => record?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt);
    return candidates[0] || null;
  }, LAYERS_FIXTURE_NAME);
  assert.equal(scene?.version, 4, 'A real command must persist the private Layers scene');
  return scene;
}

async function persistedLocalParent(page, localId) {
  return (await readPersistedLayersScene(page)).localObjects?.find(item => item.id === localId)?.parentId || null;
}

export function assertPersistedHiddenTargets(scene, { documents = [], locals = [] }) {
  // Production intentionally omits debug selection attributes. Check actual
  // owner-specific records written by a single native selected-batch command.
  const changedDocuments = [...(scene.documentState?.updatedNodes || []), ...(scene.documentState?.addedNodes || [])];
  for (const id of documents) assert.equal(changedDocuments.find(node => node.id === id)?.visible, false, `Imported ${id} must receive the selected-batch mutation`);
  for (const id of locals) assert.equal(scene.localObjects?.find(item => item.id === id)?.visible, false, `Local ${id} must receive the selected-batch mutation`);
}

export async function captureLayers({ page, checks, shot, expectReact = false }) {
  const { url } = await assertLayersFixture(page);
  const originalUrl = url.href;
  const storage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const panel = page.locator('#sidebar-panel');
  const row = id => panel.locator(`.layer-row[data-node-id="${id}"]`);
  const name = id => row(id).locator('.layer-name');
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    // The Pages active row updates before native Layers/Inspector hydration.
    // Wait for the engine's page-switch owner, not just its chrome and two RAFs.
    await page.waitForFunction(() => {
      const viewport = document.getElementById('viewport');
      return !!viewport && !viewport.classList.contains('is-page-switch-settling');
    });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async id => { await settle(); await shot(id); };
  const order = () => panel.locator('.layer-row[data-node-id]').evaluateAll(rows => rows.map(row => row.dataset.nodeId));
  const select = async (id, modifiers = []) => { await name(id).click({ modifiers }); await settle(); };
  const selected = () => panel.locator('.layer-row.is-selected:not(.is-selected-descendant)').evaluateAll(rows => rows.map(row => row.dataset.nodeId).sort());
  const expand = async (id, expanded = true) => {
    if ((await row(id).getAttribute('aria-expanded') === 'true') !== expanded) await row(id).locator('[data-toggle-id]').click();
    assert.equal(await row(id).getAttribute('aria-expanded'), String(expanded));
  };
  const collapse = () => page.locator('#sidebar-panel-header [data-action="collapse-all"]').click();
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const undo = async () => { await canvasFocus(); await page.keyboard.press(`${modifier}+z`); await settle(); };
  const switchPage = async id => {
    await page.locator(`#page-tabs [data-page-id="${id}"]`).click();
    await page.waitForFunction(id => document.querySelector(`#page-tabs [data-page-id="${id}"]`)?.getAttribute('aria-current') === 'page', id); await settle();
  };
  const renameReady = async id => page.waitForFunction(id => {
    const input = document.querySelector(`[data-layer-rename-input="${CSS.escape(id)}"]`);
    return input && document.activeElement === input && input.selectionStart === 0 && input.selectionEnd === input.value.length;
  }, id);
  const rename = async (id, value, key = 'Enter') => {
    await name(id).dblclick(); const input = row(id).locator('[data-layer-rename-input]'); await input.waitFor();
    await renameReady(id);
    await input.fill(value); await input.press(key); await input.waitFor({ state: 'hidden' }); await settle();
  };
  const toggle = async (id, kind) => {
    const control = row(id).locator(`.layer-row-control--${kind}`); const before = await control.getAttribute('aria-checked');
    await row(id).hover(); await control.click(); await settle(); assert.equal(await control.getAttribute('aria-checked'), before === 'true' ? 'false' : 'true');
  };
  const drag = async (sourceId, targetId, position) => {
    await select(sourceId); await row(sourceId).dragTo(row(targetId), { targetPosition: position }); await settle();
    assert.equal(await panel.locator('.is-drag-source,.is-drop-target').count(), 0);
  };
  let failure;
  try {
    // Native local state restores only when this flag is absent. Preserve the
    // runner's auth, and clear only stale scene records in this private context.
    await page.evaluate(() => { for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith('figma-viewer:local-scene:')) store.removeItem(key); });
    url.searchParams.delete('restore-local-scene'); url.hash = 'page=page-1';
    await page.goto(url.href); await settle(); await page.keyboard.press('Escape');
    // Current native bootstrap can cache the Layers hierarchy before portable
    // locals restore, while the canvas already paints them. Preserve that
    // evidence, then invalidate through actual rename/Undo commands so the
    // remaining migration baseline can cover local rows. This is preparation,
    // not a claim that initial portable-local disclosure already works.
    const reactOwned = expectReact || await page.locator('[data-editor-layers="react"]').count() > 0;
    if (expectReact) assert.equal(await page.locator('[data-editor-layers="react"]').count(), 1);
    const coldLocalRootPresent = await row('layer-local:layers-local-frame').count() === 1;
    if (reactOwned) {
      assert.equal(coldLocalRootPresent, true, 'React Layers must include restored locals before any cache-warming mutation');
      await expand('frame-a');
      await row('layer-local:layers-local-child').waitFor();
      checks.push('React Layers publishes both restored local root and nested local child on cold boot before any mutation');
    } else if (!coldLocalRootPresent) {
      await capture('layers-restored-local-cache-gap');
      checks.push('Native baseline qualification: portable locals paint on canvas before the cached Layers tree includes them; captured before command warm-up');
      await rename('frame-a', 'Temporary fixture preparation'); await undo();
      assert.equal(await name('frame-a').innerText(), 'Mixed hierarchy');
      await row('layer-local:layers-local-frame').waitFor();
    }
    if (reactOwned) {
      // Help is spatially separate from the sidebar, so this is an actual
      // exposed row hit rather than a forced click through a covering menu.
      await page.locator('#help-widget-button').click();
      await page.locator('#help-widget-menu').waitFor({ state: 'visible' });
      await select('frame-a');
      await page.locator('#help-widget-menu').waitFor({ state: 'hidden' });
      assert.deepEqual(await selected(), ['frame-a']);
      checks.push('React Layers ordinary row clicks retain shared Help outside dismissal and native selection');
    }
    await canvasFocus(); await page.keyboard.press('Escape');
    await collapse(); await capture('layers-collapsed');
    await expand('frame-a'); await expand('layers-hidden'); await expand('layers-locked');
    await row('layer-local:layers-local-child').waitFor();
    assert.equal(await row('layers-image').locator('.layer-icon--image').count(), 1);
    assert.equal(await row('layers-image').locator('img,canvas,.layer-thumbnail-slot').count(), 0);
    assert.equal(await row('layers-mask').locator('.layer-row-trail').innerText(), 'Mask');
    assert.equal(await name('layers-text').innerText(), 'Label <safe> & فارسی');
    await capture('layers-mixed-icons-and-inheritance');
    checks.push('Layers fixture restores real document/local hierarchy and captures names, fitted vector/image glyphs, mask and inherited visibility/locking');

    await select('layers-image'); await select('layers-vector', [modifier]);
    assert.deepEqual(await selected(), ['layers-image', 'layers-vector']); await capture('layers-ordinary-multiselect');
    await select('layers-vector', [modifier]); assert.deepEqual(await selected(), ['layers-image']);
    await select('layer-local:layers-local-child', [modifier]); assert.deepEqual(await selected(), ['layer-local:layers-local-child', 'layers-image']);
    await capture('layers-mixed-owner-selection');
    await toggle('layers-image', 'visibility');
    assert.equal(await row('layer-local:layers-local-child').locator('.layer-row-control--visibility').getAttribute('aria-checked'), 'true');
    assertPersistedHiddenTargets(await readPersistedLayersScene(page), { documents: ['layers-image'], locals: ['layers-local-child'] });
    await undo();
    for (const id of ['layers-image', 'layer-local:layers-local-child']) assert.equal(await row(id).locator('.layer-row-control--visibility').getAttribute('aria-checked'), 'false');
    await select('layers-image'); await select('layers-text', ['Shift']);
    const rangeOrder = await order(), range = rangeOrder.slice(Math.min(rangeOrder.indexOf('layers-image'), rangeOrder.indexOf('layers-text')), Math.max(rangeOrder.indexOf('layers-image'), rangeOrder.indexOf('layers-text')) + 1).sort();
    assert.deepEqual(await selected(), range); await capture('layers-range-selection');
    await select('layers-image'); await select('layers-vector', [modifier]);
    await name('layers-image').click({ button: 'right' }); await page.locator('#context-menu').waitFor();
    assert.deepEqual(await selected(), ['layers-image', 'layers-vector']); await capture('layers-selected-context-menu'); await page.keyboard.press('Escape');
    checks.push('Layers native single/additive/toggle/range and mixed-owner selections; one selected-batch visibility command persists both imported/local records and one Undo restores both; right-click preserves the selected batch');

    await select('layers-text'); await name('layers-text').dblclick(); const input = row('layers-text').locator('[data-layer-rename-input]');
    await renameReady('layers-text');
    await input.fill('Uncommitted <name>'); await capture('layers-rename-draft'); await input.press('Escape');
    assert.equal(await name('layers-text').innerText(), 'Label <safe> & فارسی');
    await rename('layers-text', 'Committed label'); assert.equal(await name('layers-text').innerText(), 'Committed label');
    await capture('layers-renamed'); await undo(); assert.equal(await name('layers-text').innerText(), 'Label <safe> & فارسی');
    if (reactOwned) {
      await name('layers-text').dblclick();
      const blurInput = row('layers-text').locator('[data-layer-rename-input]');
      await renameReady('layers-text');
      await blurInput.fill('Committed by blur');
      await page.locator('#help-widget-button').click();
      await settle();
      assert.equal(await name('layers-text').innerText(), 'Committed by blur');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'help-widget-button', 'Rename blur must not steal the newly clicked control focus');
      await page.locator('#help-widget-menu').waitFor({ state: 'visible' });
      await page.locator('#help-widget-button').click(); await undo();
      assert.equal(await name('layers-text').innerText(), 'Label <safe> & فارسی');
      checks.push('React Layers rename blur commits once and preserves clicked Help focus through the next frames');
    }
    await rename('layer-local:layers-local-child', 'Renamed local'); assert.equal(await name('layer-local:layers-local-child').innerText(), 'Renamed local'); await undo();
    await select('layers-image'); await toggle('layers-image', 'visibility'); await capture('layers-hidden-direct'); await toggle('layers-image', 'visibility');
    await toggle('layers-image', 'lock'); await capture('layers-locked-direct'); await toggle('layers-image', 'lock');
    await select('layer-local:layers-local-child'); await toggle('layer-local:layers-local-child', 'visibility'); await toggle('layer-local:layers-local-child', 'visibility');
    checks.push('Layers rename draft/Escape/Enter and document/local undo, plus real document/local visibility and document lock commands');

    await collapse(); await select('layers-set'); await row('layers-set').focus(); await page.keyboard.press('Enter'); await settle();
    assert.deepEqual(await selected(), ['layers-variant-a', 'layers-variant-b']);
    await page.locator('#inspector-zoom-trigger').hover();
    await capture('layers-component-peer-selection');
    await toggle('layers-variant-a', 'visibility');
    assert.equal(await row('layers-variant-b').locator('.layer-row-control--visibility').getAttribute('aria-checked'), 'true');
    assertPersistedHiddenTargets(await readPersistedLayersScene(page), { documents: ['layers-variant-a', 'layers-variant-b'] });
    await undo();
    for (const id of ['layers-variant-a', 'layers-variant-b']) assert.equal(await row(id).locator('.layer-row-control--visibility').getAttribute('aria-checked'), 'false');
    await collapse(); await expand('layers-instance');
    const virtual = panel.locator('.layer-row[data-node-id^="layer-virtual:layers-instance:"]').filter({ hasText: 'Overridden child' });
    assert.equal(await virtual.count(), 1); assert.equal(await virtual.locator('.layer-row-control--lock').isDisabled(), true);
    assert.notEqual(await virtual.getAttribute('draggable'), 'true'); await capture('layers-instance-overrides');
    const virtualId = await virtual.getAttribute('data-node-id'); assert.ok(virtualId);
    const persistedOverride = async (field, value) => {
      await page.waitForFunction(({ fileName, field, value }) => {
        const scenes = [localStorage, sessionStorage].flatMap(store => Object.keys(store)
          .filter(key => key.startsWith('figma-viewer:local-scene:'))
          .map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
          .filter(scene => scene?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt);
        const records = [...(scenes[0]?.documentState?.updatedNodes || []), ...(scenes[0]?.documentState?.addedNodes || [])];
        return records.find(node => node.id === 'layers-instance')?.instanceOverrides?.some(entry =>
          (entry.pathKey === 'layers-master-child' || entry.path?.join('/') === 'layers-master-child') && entry[field] === value);
      }, { fileName: LAYERS_FIXTURE_NAME, field, value }, { timeout: 10000 });
      const scene = await readPersistedLayersScene(page);
      const records = [...(scene.documentState?.updatedNodes || []), ...(scene.documentState?.addedNodes || [])];
      assert.equal(records.some(node => node.id === 'layers-master-child'), false, 'Instance override must not modify its source master child');
      const instance = records.find(node => node.id === 'layers-instance');
      const override = instance?.instanceOverrides?.find(entry => entry.pathKey === 'layers-master-child' || entry.path?.join('/') === 'layers-master-child');
      return override;
    };
    await rename(virtualId, 'Instance-only child');
    assert.equal(await name(virtualId).innerText(), 'Instance-only child');
    if (reactOwned) {
      assert.equal((await persistedOverride('name', 'Instance-only child'))?.name, 'Instance-only child');
    } else {
      // The frozen native command updates memory/history but never requests
      // local persistence for this document-only rename. A separate failed
      // capture waited 10 seconds and confirmed the missing instance delta.
      const scene = await readPersistedLayersScene(page);
      assert.equal((scene.documentState?.updatedNodes || []).some(node => node.id === 'layers-instance'), false);
      checks.push('NATIVE-UNAVAILABLE: virtual child rename updates the row but does not persist its instance delta; React requires actual persisted override before any later command');
    }
    await undo(); assert.equal(await name(virtualId).innerText(), 'Overridden child');
    await select(virtualId); await toggle(virtualId, 'visibility');
    assert.equal((await persistedOverride('visible', false))?.visible, false);
    await undo(); assert.equal(await row(virtualId).locator('.layer-row-control--visibility').getAttribute('aria-checked'), 'false');
    checks.push('Virtual child rename and visibility update the instance; visibility persists without changing its source master child, and each operation is reversed with one Undo');
    const nested = panel.locator('.layer-row[data-node-id^="layer-virtual:layers-instance:"]').filter({ hasText: 'Nested instance' });
    await nested.locator('[data-toggle-id]').click(); await capture('layers-nested-instance');
    await expand('layers-instance', false); await switchPage('layers-library'); await capture('layers-second-page');
    await switchPage('page-1'); assert.equal(await row('layers-instance').getAttribute('aria-expanded'), 'false');
    checks.push('Layers Enter selects component siblings through the engine; virtual override/nested rows retain restricted controls; disclosure survives page round-trip');

    // Exercise real keyboard focus separately from pointer selection: the
    // same arrow is tree navigation on a row and a geometry edit on canvas.
    await collapse(); await select('frame-a'); await row('frame-a').focus();
    const roots = await order();
    await page.keyboard.press('Home'); await settle();
    assert.deepEqual(await selected(), [roots[0]]);
    await page.keyboard.press('ArrowUp'); await settle();
    assert.deepEqual(await selected(), [roots[0]], 'Up at the first row must not wrap');
    await page.keyboard.press('End'); await settle();
    assert.deepEqual(await selected(), [roots.at(-1)]);
    await page.keyboard.press('ArrowDown'); await settle();
    assert.deepEqual(await selected(), [roots.at(-1)], 'Down at the last row must not wrap');
    await select('frame-a'); await row('frame-a').focus();
    await page.keyboard.press('ArrowRight'); await settle();
    assert.equal(await row('frame-a').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await selected(), ['frame-a']);
    const childrenOrder = await order(), firstChild = childrenOrder[childrenOrder.indexOf('frame-a') + 1];
    await page.keyboard.press('ArrowRight'); await settle();
    assert.deepEqual(await selected(), [firstChild]);
    await page.keyboard.press('ArrowLeft'); await settle();
    assert.deepEqual(await selected(), ['frame-a']);
    await page.keyboard.press('ArrowLeft'); await settle();
    assert.equal(await row('frame-a').getAttribute('aria-expanded'), 'false');
    await expand('frame-b'); await select('layers-flow-a'); await row('layers-flow-a').focus();
    await page.keyboard.press('Shift+ArrowDown'); await settle();
    assert.deepEqual(await selected(), ['layers-flow-a', 'layers-flow-b']);
    await page.keyboard.press('Shift+ArrowDown'); await settle();
    assert.deepEqual(await selected(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    checks.push('Layers focused Home/End and boundary arrows do not wrap; Right expands/enters, Left returns/collapses, and Shift arrows extend the native range');

    await expand('frame-a'); await select('layers-image'); await row('layers-image').focus();
    const imageRect = () => page.evaluate(() => window.FigmaViewerRuntime.getCollaborationNodeRect('layers-image'));
    const beforeNudge = await imageRect(); assert.ok(beforeNudge);
    await page.keyboard.press('ArrowDown'); await settle();
    assert.deepEqual(await imageRect(), beforeNudge, 'A Layers arrow must not nudge document geometry');
    await select('layers-image'); await canvasFocus();
    await page.keyboard.press('ArrowDown'); await settle();
    assert.deepEqual(await selected(), ['layers-image']);
    assert.deepEqual(await imageRect(), { ...beforeNudge, y: beforeNudge.y + 1 }, 'Canvas arrow must keep native nudge ownership');
    await undo(); assert.deepEqual(await imageRect(), beforeNudge);
    await row('layers-image').focus(); await page.keyboard.press(`${modifier}+r`);
    const shortcutRename = row('layers-image').locator('[data-layer-rename-input]');
    await shortcutRename.waitFor(); await shortcutRename.fill('Cancelled shortcut rename'); await shortcutRename.press('Escape'); await settle();
    assert.equal(await name('layers-image').innerText(), 'Image filled shape');
    checks.push('Layers navigation leaves document geometry unchanged; canvas arrow nudges once with Undo, and the native rename accelerator enters the owned inline editor with Escape cancellation');

    // Normal Layers deliberately hides this existing input. Dispatch its real
    // input event, supporting both native and React ownership, without claiming
    // the filter has a pointer-reachable entry or changing its hidden markup.
    const filter = async value => {
      await page.locator('#search-input').evaluate((input, value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, value); await settle();
    };
    await filter('Label <safe>'); assert.deepEqual(await order(), ['frame-a', 'layers-text']); await capture('layers-hidden-filter-command');
    await filter('no-layers-fixture-match'); assert.equal((await order()).length, 0); await capture('layers-filter-empty'); await filter('');
    checks.push('Layers hidden filter input command retains matching ancestry and empty results; pointer entry is not covered because native Layers hides it');

    await collapse(); await expand('frame-b');
    const flowOrder = async () => (await order()).filter(id => id.startsWith('layers-flow-'));
    assert.deepEqual(await flowOrder(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    await drag('layers-flow-c', 'layers-flow-a', { x: 70, y: 3 });
    assert.deepEqual(await flowOrder(), ['layers-flow-c', 'layers-flow-a', 'layers-flow-b']); await capture('layers-reordered');
    await undo(); assert.deepEqual(await flowOrder(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    await select('layers-flow-a'); await select('layers-flow-b', [modifier]);
    await row('layers-flow-a').dragTo(row('layers-flow-c'), { targetPosition: { x: 70, y: 23 } }); await settle();
    assert.deepEqual(await flowOrder(), ['layers-flow-c', 'layers-flow-a', 'layers-flow-b']);
    await undo(); assert.deepEqual(await flowOrder(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    await select('layers-flow-c');
    const sourceBox = await row('layers-flow-c').boundingBox(), targetBox = await row('layers-flow-a').boundingBox();
    assert.ok(sourceBox && targetBox);
    await panel.evaluate(panel => {
      const observation = { events: [], handler: null };
      observation.handler = event => observation.events.push({ trusted: event.isTrusted, effect: event.dataTransfer?.dropEffect });
      window.__layersFixtureDragEnd = observation; panel.addEventListener('dragend', observation.handler, true);
    });
    await page.mouse.move(sourceBox.x + 80, sourceBox.y + sourceBox.height / 2); await page.mouse.down();
    try {
      await page.mouse.move(targetBox.x + 70, targetBox.y + 3, { steps: 12 });
      await page.mouse.move(targetBox.x + 72, targetBox.y + 3);
      await panel.locator('.is-drag-source').waitFor(); await panel.locator('.is-drop-target').waitFor();
      await page.keyboard.press('Escape');
    } finally { await page.mouse.up(); }
    await settle();
    const dragEndEvents = await panel.evaluate(panel => {
      const observation = window.__layersFixtureDragEnd;
      panel.removeEventListener('dragend', observation.handler, true); delete window.__layersFixtureDragEnd;
      return observation.events;
    });
    assert.deepEqual(dragEndEvents, [{ trusted: true, effect: 'none' }], 'Escape must end the actual native drag with a canceled drop effect');
    if (reactOwned) assert.deepEqual(await flowOrder(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    else {
      assert.deepEqual(await flowOrder(), ['layers-flow-c', 'layers-flow-a', 'layers-flow-b']);
      checks.push('NATIVE-UNAVAILABLE: Escape ends the drag with dropEffect none but old dragend fallback commits its stale target; React must cancel without hierarchy mutation');
      await undo(); assert.deepEqual(await flowOrder(), ['layers-flow-a', 'layers-flow-b', 'layers-flow-c']);
    }
    assert.equal(await panel.locator('.is-drag-source,.is-drop-target').count(), 0);
    const beforeInvalid = await order();
    await row('frame-b').dragTo(row('layers-flow-a'), { targetPosition: { x: 85, y: 12 } }); await settle();
    assert.deepEqual(await order(), beforeInvalid, 'Dragging a parent into its descendant must leave hierarchy unchanged');
    assert.equal(await panel.locator('.is-drag-source,.is-drop-target').count(), 0);
    checks.push(`Layers multi-selection drag moves the selected siblings together with one Undo; descendant drops leave hierarchy unchanged${reactOwned ? '; Escape cancels a real active drag without mutation' : '; native Escape cancellation defect is qualified separately'}`);
    await collapse(); await expand('frame-a');
    await drag('layer-local:layers-local-child', 'layer-local:layers-local-frame', { x: 85, y: 12 });
    await expand('layer-local:layers-local-frame');
    assert.equal(await row('layer-local:layers-local-child').getAttribute('data-depth'), '1');
    assert.equal(await persistedLocalParent(page, 'layers-local-child'), 'layers-local-frame');
    await capture('layers-local-reparented'); await undo(); await expand('frame-a'); await row('layer-local:layers-local-child').waitFor();
    assert.equal(await persistedLocalParent(page, 'layers-local-child'), 'frame-a');
    checks.push('Layers real HTML drag reorders Auto Layout siblings and reparents a local child; each operation is reversed with native undo');
    await capture('layers-restored-after-commands');
  } catch (error) {
    failure = error;
    await shot('layers-failure').catch(() => {});
  } finally {
    // Restore all pre-run storage exactly before leaving the private fixture;
    // the parent runner may reuse its context for other independent surfaces.
    try {
      // A same-tab inert JSON document stops engine writes and retains this
      // tab's sessionStorage; a new tab would restore the wrong session store.
      await page.goto(new URL(url.searchParams.get('manifest'), url).href);
      await page.evaluate(storage => {
        for (const [store, entries] of [[localStorage, storage.local], [sessionStorage, storage.session]]) {
          store.clear(); for (const [key, value] of entries) store.setItem(key, value);
        }
      }, storage);
      await page.goto(originalUrl); await settle();
    } catch (error) { failure = failure ? new AggregateError([failure, error], 'Layers check and cleanup failed') : error; }
  }
  if (failure) throw failure;
  checks.push('Layers capture restored its private storage and original fixture URL');
}
