import assert from 'node:assert/strict';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';

export const ASSETS_FIXTURE_NAME = 'Assets migration fixture';
export const ASSETS_FIXTURE_MARKER = 'editor-assets-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';

// Deliberately uses decoded SYMBOL masters. COMPONENT would draw a purple
// layer icon but would never enter the actual native component registry.
export function createAssetsFixture() {
  const nodes = [];
  const add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId);
    const worldX = (parent?.x || 0) + x, worldY = (parent?.y || 0) + y;
    const node = {
      id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type,
      visible: true, opacity: 1, x: worldX, y: worldY, width, height,
      localWidth: width, localHeight: height,
      localTransform: { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y },
      absoluteTransform: { m00: 1, m01: 0, m02: worldX, m10: 0, m11: 1, m12: worldY },
      fills: [{ type: 'SOLID', opacity: 1, color: 'rgba(90, 110, 180, 1)' }],
      sort_index: nodes.filter(node => node.parentId === parentId).length, ...extra,
    };
    nodes.push(node); return node;
  };
  add('frame-a', 'page-1', 'frame-a', 'FRAME', 0, 0, 300, 200);
  add('frame-b', 'page-1', 'frame-b', 'FRAME', 500, 400, 300, 200,
    { fills: [{ type: 'SOLID', opacity: 1, color: 'rgba(190, 110, 75, 1)' }] });
  add('assets-existing-instance', 'page-1', 'Existing badge instance', 'INSTANCE', 350, 80, 120, 60,
    { symbolId: 'assets-badge' });
  add('assets-button-set', 'assets-sources', 'Button', 'FRAME', 20, 30, 320, 180, {
    kind: 'COMPONENT_SET', fills: [], description: 'Button <safe> & فارسی. Two local variants.',
    componentPropDefs: [
      { id: 'assets:state', name: 'State', type: 'VARIANT', defaultValue: { type: 'TEXT', text: 'Default' } },
      { id: 'assets:size', name: 'Size', type: 'VARIANT', defaultValue: { type: 'TEXT', text: 'Small' } },
    ],
  });
  add('assets-button-default', 'assets-button-set', 'State=Default, Size=Small', 'SYMBOL', 20, 30, 100, 48, {
    kind: 'VARIANT', cornerRadius: 8,
    variantProps: [{ defId: 'assets:state', value: 'Default' }, { defId: 'assets:size', value: 'Small' }],
  });
  add('assets-button-default-mark', 'assets-button-default', 'Default mark', 'RECTANGLE', 12, 14, 20, 20,
    { fills: [{ type: 'SOLID', opacity: 1, color: '#FFFFFF' }] });
  add('assets-button-pressed', 'assets-button-set', 'State=Pressed, Size=Large', 'SYMBOL', 150, 30, 120, 60, {
    kind: 'VARIANT', cornerRadius: 10,
    variantProps: [{ defId: 'assets:state', value: 'Pressed' }, { defId: 'assets:size', value: 'Large' }],
    fills: [{ type: 'SOLID', opacity: 1, color: 'rgba(140, 80, 205, 1)' }],
  });
  add('assets-button-pressed-mark', 'assets-button-pressed', 'Pressed mark', 'RECTANGLE', 12, 20, 20, 20);
  add('assets-button-icon', 'assets-sources', 'Button Icon', 'SYMBOL', 390, 30, 64, 64, {
    description: 'Standalone button icon', cornerRadius: 12,
    fills: [{ type: 'SOLID', opacity: 1, color: 'rgba(65, 160, 120, 1)' }],
  });
  add('assets-button-icon-mark', 'assets-button-icon', 'Icon mark', 'ELLIPSE', 20, 20, 24, 24,
    { fills: [{ type: 'SOLID', opacity: 1, color: '#FFFFFF' }] });
  add('assets-badge', 'assets-sources', 'Badge <safe> & فارسی', 'SYMBOL', 390, 190, 120, 60, {
    fills: [{ type: 'SOLID', opacity: 1, color: 'rgba(210, 160, 65, 1)' }], cornerRadius: 30,
  });
  add('assets-badge-mark', 'assets-badge', 'Badge mark', 'RECTANGLE', 20, 20, 60, 20);
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const pages = [['page-1', 'Canvas'], ['assets-sources', 'Asset Sources']].map(([id, name], sort_index) => ({
    id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
    topLevelIds: nodes.filter(node => node.pageId === id && node.parentId === id).map(node => node.id),
    bounds: { x: 0, y: 0, w: 850, h: 650 },
  }));
  return {
    schemaVersion: 1, sourceFile: ASSETS_FIXTURE_NAME,
    meta: { file_name: ASSETS_FIXTURE_NAME, migration_fixture: ASSETS_FIXTURE_MARKER },
    pages, nodes, tree: null, imageMap: {}, fontFaceCss: '',
    installedFontFamilies: ['Arial'], embeddedFontFamilies: [],
  };
}

export async function assertAssetsFixture(page) {
  assert.ok(process.env.FIGMIG_EDITOR_ASSETS_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'assets',
    'Set FIGMIG_EDITOR_ASSETS_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=assets explicitly');
  const url = new URL(page.url());
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Assets checks require the private loopback runner');
  assert.equal(url.protocol, 'http:'); assert.equal(url.pathname, '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  const manifestPath = url.searchParams.get('manifest');
  assert.ok(['/fixture.json', '/assets-fixture.json'].includes(manifestPath));
  for (const key of ['doc', 'branch-id', 'version-id']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key} context`);
  const response = await page.request.get(new URL(manifestPath, url).href); assert.ok(response.ok());
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, ASSETS_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, ASSETS_FIXTURE_MARKER);
  return { url, fixture };
}

// Read-only observation of the real persistence owner. A UI click or keyboard
// command must create these records; the helper never injects a node or store.
async function readScene(page) {
  return page.evaluate(fileName => {
    const records = [localStorage, sessionStorage].flatMap(store => Object.keys(store)
      .filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
      .filter(record => record?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt);
    return records[0] || null;
  }, ASSETS_FIXTURE_NAME);
}

export function materializeAssetsNodes(fixture, scene) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const node of scene?.documentState?.updatedNodes || []) {
    assert.ok(nodes.has(node.id), `Persisted update ${node.id} must refer to the original document`);
    nodes.set(node.id, expandPersistedNodeRecord(node, nodes.get(node.id)));
  }
  for (const node of scene?.documentState?.addedNodes || []) {
    assert.ok(!nodes.has(node.id), `Inserted ID ${node.id} must be new`); nodes.set(node.id, structuredClone(node));
  }
  for (const id of scene?.documentState?.removedNodeIds || []) nodes.delete(id);
  return nodes;
}

export function assertAssetsInsertion(fixture, scene, { sourceId, previousIds, worldPoint, pageId = 'page-1' }) {
  assert.equal(scene?.version, 4, 'Insertion must reach the actual version-4 persistence owner');
  const nodes = materializeAssetsNodes(fixture, scene), previous = new Set(previousIds);
  const added = [...nodes.values()].filter(node => !previous.has(node.id));
  const roots = added.filter(node => node.type === 'INSTANCE' && node.symbolId === sourceId);
  assert.equal(roots.length, 1, 'One insert command must create exactly one root instance');
  const root = roots[0], source = fixture.nodes.find(node => node.id === sourceId);
  assert.ok(source && source.type === 'SYMBOL');
  assert.equal(root.pageId, pageId); assert.equal(root.parentId, pageId);
  assert.equal(root.width, source.width); assert.equal(root.height, source.height);
  const descendants = id => [...nodes.values()].filter(node => node.parentId === id);
  const sourceDescendants = id => fixture.nodes.filter(node => node.parentId === id);
  const visited = new Set();
  const checkBranch = (sourceNode, clone) => {
    visited.add(clone.id);
    const children = descendants(clone.id), originals = sourceDescendants(sourceNode.id);
    assert.equal(children.length, originals.length, 'Insertion must clone the complete source branch');
    for (let index = 0; index < originals.length; index++) {
      const original = originals[index], child = children.find(node => node.name === original.name);
      assert.ok(child, `Cloned child ${original.name} must exist`); assert.notEqual(child.id, original.id);
      assert.equal(child.pageId, pageId); assert.equal(child.type, original.type);
      assert.ok(added.some(node => node.id === child.id)); checkBranch(original, child);
    }
  };
  checkBranch(source, root);
  assert.equal(visited.size, added.length, 'An insert command must not create unrelated nodes outside its cloned branch');
  for (const node of added) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y));
    assert.ok(Number.isFinite(node.localTransform?.m02) && Number.isFinite(node.localTransform?.m12));
  }
  if (worldPoint) {
    const center = { x: root.x + root.width / 2, y: root.y + root.height / 2 };
    assert.ok(Math.abs(center.x - worldPoint.worldX) <= 0.025,
      `Instance must be centered at the requested canvas X: actual=${center.x}, expected=${worldPoint.worldX}`);
    assert.ok(Math.abs(center.y - worldPoint.worldY) <= 0.025,
      `Instance must be centered at the requested canvas Y: actual=${center.y}, expected=${worldPoint.worldY}`);
  }
  return { root, addedIds: added.map(node => node.id), nodes };
}

export async function captureAssets({ page, checks, shot, expectReact = false }) {
  const { url, fixture } = await assertAssetsFixture(page), originalUrl = url.href;
  const originalStorage = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const panel = page.locator('#sidebar-panel'), stage = page.locator('#scene-stage');
  const result = id => page.locator(`.assets-component-result[data-assets-component-result-id="${id}"]`);
  const row = id => page.locator(`.components-browser .layer-row[data-node-id="${id}"]`);
  const dialog = page.locator('[data-assets-component-details-dialog]'), search = page.locator('[data-assets-search]');
  const context = page.locator('#context-menu');
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const focused = locator => locator.evaluate(node => node === document.activeElement);
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({ state: 'hidden', timeout: 45000 });
    await page.waitForFunction(() => {
      const viewport = document.getElementById('viewport');
      return viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => { await settle(); await shot(name); };
  const assets = async () => { await page.locator('[data-sidebar-mode="assets"]:visible').first().click(); await search.waitFor(); await settle(); };
  const query = async text => { await search.fill(text); await settle(); assert.equal(await search.inputValue(), text); };
  const resultIds = () => page.locator('.assets-component-result').evaluateAll(nodes => nodes.map(node => node.dataset.assetsComponentResultId));
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const pressResult = async (id, key) => {
    await result(id).focus();
    assert.equal(await focused(result(id)), true, `${key} must start on the real Assets result button`);
    if (key !== 'Space') { await page.keyboard.press(key); return; }
    try {
      await page.keyboard.down('Space');
      assert.equal(await page.locator('#viewport').evaluate(node => node.classList.contains('is-space-pan')), false,
        'Assets result Space must retain button activation ownership, not start canvas panning');
    } finally { await page.keyboard.up('Space'); }
  };
  const history = async redo => { await canvasFocus(); await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle(); };
  const switchPage = async id => {
    await page.locator('[data-sidebar-mode="file"]:visible').first().click();
    if (await page.locator('#pages-section-toggle').getAttribute('aria-expanded') !== 'true') await page.locator('#pages-section-toggle').click();
    await page.locator(`#page-tabs [data-page-id="${id}"]`).click(); await settle(); assert.equal((await state()).pageId, id);
  };
  const components = async () => {
    await assets(); await page.locator('[data-assets-settings-toggle]').click();
    await page.locator('[data-assets-setting-action="local-components"]').click();
    await page.locator('.components-browser').waitFor(); await settle();
  };
  const componentAction = async (id, action) => {
    // Native Components actions receive pointer events only on a hovered or
    // selected row. Enter that real affordance before clicking its button.
    await row(id).hover();
    await page.waitForFunction(id => {
      const actions = document.querySelector(`.components-browser .layer-row[data-node-id="${id}"] .component-row-actions`);
      return actions && getComputedStyle(actions).pointerEvents === 'auto' && Number(getComputedStyle(actions).opacity) === 1;
    }, id);
    await row(id).locator(`[data-component-${action}-id]`).click();
  };
  const currentNodes = async () => materializeAssetsNodes(fixture, await readScene(page));
  const topLevel = () => page.evaluate(() => window.FigmaViewerRuntime.getPageSummary('page-1').topLevel.map(node => node.id));
  const waitForNativeRoot = (id, present) => page.waitForFunction(({ id, present }) => {
    const roots = window.FigmaViewerRuntime.getPageSummary('page-1')?.topLevel;
    return Array.isArray(roots) && roots.some(node => node.id === id) === present;
  }, { id, present });
  const waitForNode = async (id, present, symbolId) => {
    await page.waitForFunction(({ fileName, id, present, symbolId, initialSymbolId }) => {
      const records = [localStorage, sessionStorage].flatMap(store => Object.keys(store)
        .filter(key => key.startsWith('figma-viewer:local-scene:'))
        .map(key => { try { return JSON.parse(store.getItem(key)); } catch { return null; } }))
        .filter(record => record?.fileName === fileName).sort((a, b) => b.updatedAt - a.updatedAt);
      const scene = records[0]; if (!scene) return false;
      const removed = scene.documentState?.removedNodeIds?.includes(id) === true;
      const nodes = [...(scene.documentState?.addedNodes || []), ...(scene.documentState?.updatedNodes || [])];
      const node = nodes.find(node => node.id === id);
      return symbolId ? !removed && (node?.symbolId || initialSymbolId) === symbolId : present === (!removed && !!node);
    }, { fileName: ASSETS_FIXTURE_NAME, id, present, symbolId,
      initialSymbolId: fixture.nodes.find(node => node.id === id)?.symbolId || '' });
  };
  let commandPhase = 'fixture preparation';
  const inserted = async (sourceId, action, name, worldPoint) => {
    commandPhase = `insert ${sourceId}: command`;
    const previousIds = [...(await currentNodes()).keys()], priorRoots = await topLevel();
    await action(); await settle();
    const selected = await state(); assert.equal(selected.selectedType, 'INSTANCE');
    assert.ok(!previousIds.includes(selected.selectedId), 'The native selection must identify the new root');
    await waitForNode(selected.selectedId, true);
    const expectedWorldPoint = typeof worldPoint === 'function' ? await worldPoint() : worldPoint;
    const evidence = assertAssetsInsertion(fixture, await readScene(page), { sourceId, previousIds, worldPoint: expectedWorldPoint });
    assert.equal(selected.selectedId, evidence.root.id); assert.ok((await topLevel()).includes(evidence.root.id));
    if (name) await capture(name);
    commandPhase = `insert ${sourceId}: Undo ${evidence.root.id}`;
    await history(false); await waitForNativeRoot(evidence.root.id, false); await waitForNode(evidence.root.id, false);
    assert.deepEqual((await topLevel()).sort(), [...priorRoots].sort());
    for (const id of evidence.addedIds) assert.equal((await currentNodes()).has(id), false, 'One Undo must remove the entire inserted branch');
    commandPhase = `insert ${sourceId}: Redo ${evidence.root.id}`;
    await history(true); await waitForNativeRoot(evidence.root.id, true); await waitForNode(evidence.root.id, true);
    const afterRedo = await currentNodes();
    for (const id of evidence.addedIds) assert.deepEqual(afterRedo.get(id), evidence.nodes.get(id), 'Redo must preserve IDs and records');
    commandPhase = `insert ${sourceId}: cleanup Undo ${evidence.root.id}`;
    await history(false); await waitForNativeRoot(evidence.root.id, false); await waitForNode(evidence.root.id, false);
    commandPhase = `insert ${sourceId}: restored`;
    return evidence;
  };
  let failure, clipboardBefore;
  try {
    await page.evaluate(() => { for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.startsWith('figma-viewer:local-scene:')) store.removeItem(key); });
    url.searchParams.delete('restore-local-scene'); url.hash = 'page=page-1';
    await page.goto(url.href); await settle(); await page.keyboard.press('Escape'); await assets();
    if (expectReact) assert.equal(await page.locator('[data-editor-assets="react"]').count(), 1);
    assert.equal(await page.locator('.assets-library-card').count(), 3);
    assert.deepEqual(await page.locator('.assets-library-card').evaluateAll(cards => cards.map(card => card.dataset.nodeId)),
      ['assets-button-set', 'assets-button-icon', 'assets-badge']);
    await capture('assets-library-landing');
    await page.locator('[data-assets-settings-toggle]').click(); await capture('assets-library-settings');
    await page.locator('[data-assets-setting-action="team-library"]').click();
    await page.waitForFunction(() => document.getElementById('quick-tool-hint')?.textContent.includes('remote libraries are not connected locally'));
    assert.equal(await page.locator('.assets-browser-popover').count(), 0);
    checks.push('Assets captures all three preset library cards and settings; the team-library action truthfully reports that remote libraries are not connected');

    // A library preset is a native shortcut to an indexed local source, not a
    // remotely loaded catalog. Observe that exact limitation on the canvas.
    await page.locator('.assets-library-card').first().click(); await settle();
    assert.equal((await state()).selectedId, 'assets-button-set');
    assert.equal((await state()).pageId, 'assets-sources');
    assert.equal(await page.locator('.assets-library-card').count(), 3, 'Cross-page source navigation must restore the active library catalog');
    await capture('assets-library-local-target');
    await switchPage('page-1'); await assets(); await query('Buttons');
    assert.deepEqual(await resultIds(), ['assets-button-set', 'assets-button-icon']);
    assert.equal(await result('assets-button-set').getAttribute('data-assets-component-insert-id'), 'assets-button-default');
    await capture('assets-ranked-plural-search');
    await query('Pressed Large'); assert.deepEqual(await resultIds(), ['assets-button-set']); await capture('assets-property-search');
    await query('no-assets-fixture-match'); assert.deepEqual(await resultIds(), []);
    assert.equal(await page.locator('.assets-browser-empty').innerText(), 'No components match your search.'); await capture('assets-search-empty');
    await page.locator('[data-assets-search-clear]').click(); await settle();
    assert.equal(await search.inputValue(), ''); assert.equal(await focused(search), true);
    assert.equal(await page.locator('.assets-library-card').count(), 3);
    checks.push('Assets real input preserves ranked plural and property search, empty results, clear-to-landing and input focus; set insertion targets its first native variant');

    await query('Buttons');
    await page.locator('[data-sidebar-mode="file"]:visible').first().click();
    await canvasFocus(); await page.keyboard.press('Shift+KeyI'); await search.waitFor(); await settle();
    assert.equal(await search.inputValue(), 'Buttons');
    assert.equal(await focused(search), true, 'Component search shortcut restores focus without clearing its draft');
    await canvasFocus(); await page.keyboard.press('Alt+Digit3');
    const teamLibrary = page.locator('[data-assets-setting-action="team-library"]');
    await teamLibrary.waitFor(); await settle(); assert.equal(await focused(teamLibrary), true);
    await page.locator('[data-assets-setting-action="variables"]').click();
    const variables = page.getByRole('dialog', { name: 'Local variables', exact: true });
    await variables.waitFor(); await variables.locator('[data-design-variables-close]').click();
    await variables.waitFor({ state: 'hidden' });
    checks.push('Component search and team-library shortcuts preserve the draft and focus their real controls; Variables hands off to its retained native dialog');

    await query('Buttons'); await result('assets-button-set').focus(); await page.keyboard.press(`${modifier}+Enter`); await dialog.waitFor(); await settle();
    assert.equal(await focused(dialog), true); assert.equal(await dialog.getAttribute('role'), 'dialog');
    assert.equal(await dialog.locator('h2').innerText(), 'Button');
    assert.equal(await dialog.locator('.assets-component-details-body > p').innerText(), 'Button <safe> & فارسی. Two local variants.');
    assert.deepEqual(await dialog.locator('.assets-component-details-properties span').allTextContents(), ['State', 'Size']);
    assert.equal(await dialog.locator('.assets-component-details-preview strong').innerText(), '2 variants');
    await capture('assets-component-details');
    if (expectReact) {
      const close = dialog.locator('[data-assets-component-details-close="button"]');
      const insert = dialog.locator('[data-assets-component-details-insert-id]');
      await page.keyboard.press('Tab'); assert.equal(await focused(close), true);
      await page.keyboard.press('Shift+Tab'); assert.equal(await focused(insert), true);
      await page.keyboard.press('Tab'); assert.equal(await focused(close), true);
      const beforeKey = await state(); await page.keyboard.press('r');
      assert.equal((await state()).activeTool, beforeKey.activeTool);
      assert.equal((await state()).selectedId, beforeKey.selectedId);
      checks.push('React details traps forward/reverse Tab and isolates tool keys from the canvas');
    }
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); await settle(); assert.equal(await focused(result('assets-button-set')), true);
    await query('Badge'); await result('assets-badge').focus(); await page.keyboard.press(`${modifier}+Enter`); await dialog.waitFor();
    assert.equal(await dialog.locator('h2').innerText(), 'Badge <safe> & فارسی');
    assert.equal(await dialog.locator('.assets-component-details-body > p').innerText(), 'No component description is included in this file.');
    await capture('assets-component-details-fallback'); await dialog.locator('[data-assets-component-details-close="button"]').click(); await settle();
    assert.equal(await focused(result('assets-badge')), true);
    await page.keyboard.press(`${modifier}+Enter`); await dialog.waitFor();
    await page.locator('.assets-component-details-backdrop').click({ position: { x: 5, y: 5 } });
    await dialog.waitFor({ state: 'hidden' }); await settle();
    assert.equal(await focused(result('assets-badge')), true);
    checks.push('Assets Command/Control+Enter opens escaped, property-aware details with initial dialog focus; Escape and Close return focus to the source result');

    await query('Buttons');
    const center = await page.evaluate(() => { const rect = window.FigmaViewerRuntime.getCanvasClientRect(); return window.FigmaViewerRuntime.scenePointFromClient(rect.left + rect.width / 2, rect.top + rect.height / 2); });
    await inserted('assets-button-default', () => result('assets-button-set').click(), 'assets-click-inserted', center);
    await inserted('assets-button-icon', () => pressResult('assets-button-icon', 'Enter'), 'assets-keyboard-inserted');
    await inserted('assets-button-icon', () => pressResult('assets-button-icon', 'Space'));
    await result('assets-button-set').focus(); await page.keyboard.press(`${modifier}+Enter`); await dialog.waitFor();
    await inserted('assets-button-default', () => dialog.locator('[data-assets-component-details-insert-id]').click(), 'assets-details-inserted');
    assert.equal(await dialog.count(), 0);
    checks.push('Assets click, Enter, Space and details Insert each create one real INSTANCE with cloned children; native Undo removes the branch and Redo restores identical IDs/records; click insertion uses the canvas center');

    await switchPage('page-1');
    // The File route can retain the Components tab after earlier navigation.
    // Use its real visible switcher when needed, then select the existing instance.
    if (!await page.locator('.layer-row[data-node-id="assets-existing-instance"]').count()) {
      const layers = page.locator('[data-sidebar-tab="layers"]');
      if (!await layers.isVisible()) await page.locator('#sidebar-utilities-toggle').click();
      await layers.click(); await settle();
    }
    await page.locator('.layer-row[data-node-id="assets-existing-instance"] .layer-name').click(); await assets(); await query('Button Icon');
    const priorIds = [...(await currentNodes()).keys()].sort(), original = (await currentNodes()).get('assets-existing-instance');
    await result('assets-button-icon').click({ modifiers: ['Alt'] }); await settle(); await waitForNode('assets-existing-instance', true, 'assets-button-icon');
    assert.equal((await state()).selectedId, 'assets-existing-instance'); assert.deepEqual([...(await currentNodes()).keys()].sort(), priorIds);
    const swapped = (await currentNodes()).get('assets-existing-instance');
    for (const field of ['id', 'parentId', 'pageId', 'x', 'y', 'width', 'height']) assert.deepEqual(swapped[field], original[field]);
    await capture('assets-alt-swapped-instance');
    await history(false); await waitForNode('assets-existing-instance', true, 'assets-badge');
    assert.equal((await currentNodes()).get('assets-existing-instance').symbolId, 'assets-badge');
    await history(true); await waitForNode('assets-existing-instance', true, 'assets-button-icon');
    await history(false); await waitForNode('assets-existing-instance', true, 'assets-badge');
    assert.equal((await currentNodes()).get('assets-existing-instance').symbolId, 'assets-badge');
    checks.push('Alt insertion swaps the selected existing instance through native mutation, preserves its ID/geometry and node count, and round-trips through Undo/Redo');

    await query('Buttons');
    const bounds = await stage.boundingBox(); assert.ok(bounds);
    const target = { x: Math.min(bounds.width - 30, bounds.width * 0.63), y: Math.min(bounds.height - 30, bounds.height * 0.58) };
    // Pointer transport can quantize a requested fractional client position.
    // Observe the real trusted drop before the native handler mutates anything;
    // do not infer its world point from Playwright's earlier targetPosition.
    await page.evaluate(() => {
      const stage = document.getElementById('scene-stage');
      const observation = { events: [], handler: null };
      observation.handler = event => observation.events.push({
        trusted: event.isTrusted, clientX: event.clientX, clientY: event.clientY,
        targetInsideStage: stage.contains(event.target),
        sourceId: event.dataTransfer?.getData('application/x-figmig-component') || '',
        worldPoint: window.FigmaViewerRuntime.scenePointFromClient(event.clientX, event.clientY),
      });
      window.__assetsFixtureDropObservation = observation;
      stage.addEventListener('drop', observation.handler, { capture: true, passive: true });
    });
    try {
      await inserted('assets-button-icon', () => result('assets-button-icon').dragTo(stage, { targetPosition: target }), 'assets-canvas-drop', async () => {
        const events = await page.evaluate(() => window.__assetsFixtureDropObservation.events);
        assert.equal(events.length, 1, 'One real drag gesture must deliver exactly one native drop');
        const event = events[0];
        assert.equal(event.trusted, true); assert.equal(event.targetInsideStage, true); assert.equal(event.sourceId, 'assets-button-icon');
        console.log('Assets real drop coordinates', JSON.stringify({ requested: { x: bounds.x + target.x, y: bounds.y + target.y }, actual: { x: event.clientX, y: event.clientY }, worldPoint: event.worldPoint }));
        return event.worldPoint;
      });
      await result('assets-button-icon').focus(); await page.keyboard.press(`${modifier}+Enter`);
      await dialog.waitFor(); await settle();
      const detailsPreview = dialog.locator('[data-assets-component-drag-source-id]');
      const previewBounds = await detailsPreview.boundingBox(); assert.ok(previewBounds);
      const boundedInput = async (operation, label) => {
        let timer;
        try {
          return await Promise.race([operation, new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error(`Details drag input stalled: ${label}`)), 10000);
          })]);
        } finally { clearTimeout(timer); }
      };
      const detailsDrop = async () => {
        console.log('Assets details drag: pointer start');
        await page.mouse.move(previewBounds.x + previewBounds.width / 2, previewBounds.y + previewBounds.height / 2);
        await page.mouse.down();
        try {
          await boundedInput(page.mouse.move(previewBounds.x + previewBounds.width / 2 + 12, previewBounds.y + previewBounds.height / 2 + 6, { steps: 3 }), 'initialize preview drag');
          if (expectReact) await page.locator('.assets-component-details-backdrop.is-dragging').waitFor();
          console.log('Assets details drag: move onto canvas');
          await boundedInput(page.mouse.move(bounds.x + 45, bounds.y + 100, { steps: 15 }), 'move to canvas');
          console.log('Assets details drag: settle drop point');
          await boundedInput(page.mouse.move(bounds.x + 47, bounds.y + 102), 'settle drop point');
        } finally { console.log('Assets details drag: release'); await boundedInput(page.mouse.up(), 'release'); }
        console.log('Assets details drag: released');
      };
      if (expectReact) {
        await inserted('assets-button-icon', detailsDrop, 'assets-details-canvas-drop', async () => {
          const events = await page.evaluate(() => window.__assetsFixtureDropObservation.events);
          assert.equal(events.length, 2); assert.equal(events[1].trusted, true);
          assert.equal(events[1].targetInsideStage, true); assert.equal(events[1].sourceId, 'assets-button-icon');
          return events[1].worldPoint;
        });
        assert.equal(await dialog.count(), 0);
        checks.push('Dragging the actual details preview reaches the canvas at the observed native point, closes details, and inserts exactly one undoable instance');
        await result('assets-button-icon').focus(); await page.keyboard.press(`${modifier}+Enter`);
        await dialog.waitFor(); await settle();
        const cancelPreview = await dialog.locator('[data-assets-component-drag-source-id]').boundingBox(); assert.ok(cancelPreview);
        const beforeDetailsCancel = [...(await currentNodes()).keys()].sort();
        await page.mouse.move(cancelPreview.x + cancelPreview.width / 2, cancelPreview.y + cancelPreview.height / 2);
        await page.mouse.down();
        try {
          await boundedInput(page.mouse.move(cancelPreview.x + cancelPreview.width / 2 + 12, cancelPreview.y + cancelPreview.height / 2 + 6, { steps: 3 }), 'initialize cancelled preview drag');
          await page.locator('.assets-component-details-backdrop.is-dragging').waitFor();
          await boundedInput(page.mouse.move(bounds.x + 45, bounds.y + 100, { steps: 10 }), 'cancel preview over canvas');
          await page.locator('.is-assets-component-drop-target').waitFor();
          await page.keyboard.press('Escape');
        } finally { await boundedInput(page.mouse.up(), 'release cancelled preview'); }
        await settle();
        assert.deepEqual([...(await currentNodes()).keys()].sort(), beforeDetailsCancel);
        assert.equal(await dialog.count(), 1);
        assert.equal(await page.locator('.assets-component-details-backdrop.is-dragging,.is-assets-component-drop-target').count(), 0);
        assert.notEqual(await page.locator('.assets-component-details-backdrop').evaluate(node => getComputedStyle(node).pointerEvents), 'none');
        await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
        checks.push('Escape cancels details-preview drag without insertion, retains the dialog, and restores backdrop hit testing and canvas styling');
      } else {
        const beforePreviewDrag = [...(await currentNodes()).keys()].sort();
        await detailsDrop(); await settle();
        assert.deepEqual([...(await currentNodes()).keys()].sort(), beforePreviewDrag);
        assert.equal(await page.evaluate(() => window.__assetsFixtureDropObservation.events.length), 1);
        assert.equal(await dialog.count(), 1);
        checks.push('NATIVE-UNAVAILABLE: the details backdrop intercepts a real preview drag before it can drop on canvas; React must allow the advertised insertion');
        await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
      }
    } finally {
      await page.evaluate(() => {
        document.getElementById('scene-stage')?.removeEventListener('drop', window.__assetsFixtureDropObservation?.handler, true);
        delete window.__assetsFixtureDropObservation;
      });
    }
    assert.equal(await page.locator('.is-assets-component-drop-target,.assets-component-result.is-drag-source').count(), 0);
    const beforeCancelIds = [...(await currentNodes()).keys()].sort(), sourceBox = await result('assets-button-icon').boundingBox(); assert.ok(sourceBox);
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2); await page.mouse.down();
    try {
      await page.mouse.move(bounds.x + target.x, bounds.y + target.y, { steps: 12 });
      await page.mouse.move(bounds.x + target.x + 2, bounds.y + target.y + 2);
      await page.locator('.is-assets-component-drop-target').waitFor(); await capture('assets-drag-preview');
      await page.keyboard.press('Escape');
    } finally { await page.mouse.up(); }
    await settle(); assert.deepEqual([...(await currentNodes()).keys()].sort(), beforeCancelIds);
    assert.equal(await page.locator('.is-assets-component-drop-target,.assets-component-result.is-drag-source').count(), 0);
    checks.push('Real HTML drag/drop inserts at native world coordinates; Escape cancels a real active drag without adding nodes and retires source/drop styling');

    await components(); await row('assets-button-set').waitFor();
    if (await row('assets-button-set').getAttribute('aria-expanded') === 'true') await row('assets-button-set').locator('[data-component-toggle-id]').click();
    assert.equal(await row('assets-button-default').count(), 0); await capture('components-collapsed');
    await row('assets-button-set').locator('[data-component-toggle-id]').click(); await row('assets-button-default').waitFor();
    assert.deepEqual(await page.locator('.components-browser-summary > span').allTextContents(), ['3 families', '2 variants']);
    await capture('components-expanded');
    await row('assets-button-pressed').locator('.layer-name').click(); await settle();
    assert.equal((await state()).selectedId, 'assets-button-pressed'); assert.equal((await state()).pageId, 'assets-sources');
    if (expectReact) {
      assert.equal(await page.locator('#page-tabs [data-page-id="assets-sources"]').getAttribute('aria-current'), 'page');
      assert.equal(await row('assets-button-pressed').getAttribute('aria-selected'), 'true');
    }
    assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'true'); await capture('components-selected-variant');
    await row('assets-badge').hover(); await settle();
    assert.equal((await state()).hoveredId, 'assets-badge');
    await page.locator('[data-zoom-menu-trigger]').hover(); await settle();
    assert.equal((await state()).hoveredId, null);
    await componentAction('assets-button-icon', 'menu'); await context.waitFor();
    assert.equal((await state()).selectedId, 'assets-button-pressed', 'More opens actions without selecting its source');
    await page.keyboard.press('Escape');
    await row('assets-button-icon').click({ button: 'right' }); await context.waitFor();
    assert.equal((await state()).selectedId, 'assets-button-icon', 'Right-click selects the source before opening its menu');
    await page.keyboard.press('Escape');
    await row('assets-button-pressed').locator('.layer-name').click(); await settle();
    checks.push('Components hover clears when the pointer leaves; More preserves selection while row right-click selects its source before opening actions');
    await componentAction('assets-button-pressed', 'menu'); await context.waitFor();
    assert.deepEqual(await context.locator('[data-context-action]').evaluateAll(items => items.map(item => item.dataset.contextAction)),
      ['insert-component-instance', 'reveal-layer', 'expand-component-set', 'copy-node-id']);
    await capture('components-variant-context-menu');
    await context.locator('[data-context-action="expand-component-set"]').click(); await settle();
    assert.equal((await state()).selectedId, 'assets-button-set'); assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'true');
    await componentAction('assets-button-pressed', 'menu'); await context.locator('[data-context-action="reveal-layer"]').click(); await settle();
    assert.equal((await state()).selectedId, 'assets-button-pressed'); assert.equal((await state()).pageId, 'assets-sources');
    await components();
    // Selecting a set before collapse avoids selected-variant auto-expansion.
    await row('assets-button-set').locator('.layer-name').click(); await settle();
    if (await row('assets-button-set').getAttribute('aria-expanded') === 'true') await row('assets-button-set').locator('[data-component-toggle-id]').click();
    const componentKey = async (id, key) => {
      await row(id).focus();
      assert.equal(await focused(row(id)), true, `${key} must start on the real Components row`);
      await page.keyboard.press(key); await settle();
    };
    if (expectReact) {
      await componentKey('assets-button-set', 'Enter');
      assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'true');
      assert.equal((await state()).selectedId, 'assets-button-set');
      await componentKey('assets-button-set', 'Enter');
      assert.equal((await state()).selectedId, 'assets-button-default');
      await componentKey('assets-button-default', 'ArrowLeft');
      assert.equal((await state()).selectedId, 'assets-button-set');
      assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'true');
      await componentKey('assets-button-set', 'ArrowLeft');
      assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'false');
      assert.equal((await state()).selectedId, 'assets-button-set');
      checks.push('Focused Components rows own Enter expansion/variant entry and ArrowLeft parent/collapse without dispatching canvas child selection');
    } else {
      // Frozen native source only recognizes aria-label="Layers" while the
      // Components tree uses aria-label="Components". Even a genuinely focused
      // Components row falls through to canvas select-children. Keep this
      // defect observable; React must satisfy the strict branch above.
      await componentKey('assets-button-set', 'Enter');
      assert.equal(await row('assets-button-set').getAttribute('aria-expanded'), 'false',
        'Qualified native baseline must reproduce the unreachable Components expand keyboard path');
      assert.deepEqual([...(await state()).selectedLayerTreeIds].sort(), ['assets-button-default', 'assets-button-pressed']);
      await capture('components-native-keyboard-unavailable');
      checks.push('NATIVE-UNAVAILABLE: focused Components Enter falls through to canvas child selection without expanding the set; React requires focused expansion/entry/parent/collapse');
    }
    // Canvas Enter is a separate command and intentionally selects all direct
    // children. Do not use it as evidence of Components keyboard ownership.
    await row('assets-button-set').locator('.layer-name').click(); await settle();
    await canvasFocus(); await page.keyboard.press('Enter'); await settle();
    assert.deepEqual([...(await state()).selectedLayerTreeIds].sort(), ['assets-button-default', 'assets-button-pressed']);
    checks.push('Components renders families/variants, real source-page selection, selected-variant disclosure and all-variants/reveal context actions; canvas Enter separately selects both set children');

    const filter = page.locator('#search-input');
    if (!await filter.isVisible()) await page.locator('#sidebar-utilities-toggle').click();
    await filter.fill('Pressed'); await settle();
    assert.equal(await row('assets-button-set').count(), 1); assert.equal(await row('assets-button-pressed').count(), 1); assert.equal(await row('assets-badge').count(), 0);
    await capture('components-filtered'); await filter.fill('no-assets-fixture-match'); await settle();
    assert.equal(await page.locator('.components-browser').count(), 0); assert.match(await panel.innerText(), /No components match this search/);
    await capture('components-filter-empty'); await filter.fill(''); await settle();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.origin });
    clipboardBefore = await page.evaluate(() => navigator.clipboard.readText());
    await componentAction('assets-button-icon', 'menu'); await context.locator('[data-context-action="copy-node-id"]').click();
    await page.waitForFunction(async () => await navigator.clipboard.readText() === 'assets-button-icon');
    await switchPage('page-1'); await components();
    await inserted('assets-button-icon', () => componentAction('assets-button-icon', 'insert'), 'components-row-inserted');
    await componentAction('assets-button-icon', 'menu');
    await inserted('assets-button-icon', () => context.locator('[data-context-action="insert-component-instance"]').click());
    checks.push('Components real filter preserves matching families/variants and empty results; Copy ID writes the actual source ID; row and context Insert use native history-backed document commands');

    await assets(); await query('Button Icon');
    const previousIds = [...(await currentNodes()).keys()]; await result('assets-button-icon').click(); await settle();
    const insertedId = (await state()).selectedId; await waitForNode(insertedId, true);
    const persisted = assertAssetsInsertion(fixture, await readScene(page), { sourceId: 'assets-button-icon', previousIds });
    await page.reload(); await settle();
    assert.ok((await topLevel()).includes(insertedId), 'Reload must hydrate the persisted root into native page hierarchy');
    const restoredNodes = await currentNodes();
    for (const id of persisted.addedIds) assert.deepEqual(restoredNodes.get(id), persisted.nodes.get(id));
    await capture('assets-persisted-reload');
    checks.push('An actual asset insertion survives full reload with the same native root, child IDs, source link and persisted node records');
  } catch (error) {
    failure = error;
    try {
      const scene = await readScene(page), runtime = await state();
      console.error('Assets fixture command evidence', JSON.stringify({
        phase: commandPhase,
        runtime: { pageId: runtime.pageId, selectedId: runtime.selectedId, selectedType: runtime.selectedType, activeTool: runtime.activeTool },
        nativeRoots: await topLevel(),
        persistence: scene ? {
          version: scene.version, updatedAt: scene.updatedAt,
          added: (scene.documentState?.addedNodes || []).map(node => ({ id: node.id, parentId: node.parentId, type: node.type, symbolId: node.symbolId })),
          updated: (scene.documentState?.updatedNodes || []).map(node => ({ id: node.id, type: node.type, symbolId: node.symbolId })),
          removed: scene.documentState?.removedNodeIds || [],
          history: scene.historyState ? {
            version: scene.historyState.version,
            undo: scene.historyState.undo?.map(record => ({ kind: record.storageKind, label: (record.metadata || record.snapshot || record).label })),
            redo: scene.historyState.redo?.map(record => ({ kind: record.storageKind, label: (record.metadata || record.snapshot || record).label })),
            current: scene.historyState.current,
          } : null,
        } : null,
      }));
    } catch { /* Preserve the original failure even if the page closed. */ }
    try { await shot('assets-failure'); } catch { /* Preserve the original failure. */ }
  } finally {
    try {
      await page.keyboard.press('Escape');
      // Let all native pagehide persistence finish on a same-origin inert
      // fixture response before restoring storage. Reloading directly after
      // restoration would let the editor overwrite camera/sidebar preferences.
      await page.goto(new URL(url.searchParams.get('manifest'), url).href);
      if (clipboardBefore !== undefined) await page.evaluate(value => navigator.clipboard.writeText(value), clipboardBefore);
      await page.evaluate(({ local, session }) => {
        localStorage.clear(); sessionStorage.clear();
        for (const [key, value] of local) localStorage.setItem(key, value);
        for (const [key, value] of session) sessionStorage.setItem(key, value);
      }, originalStorage);
      await page.goto(originalUrl); await settle();
    } catch (error) { failure ||= error; }
  }
  if (failure) throw failure;
  checks.push('Assets fixture restores the private runner URL, both storage areas and clipboard after its document/UI command checks');
}
