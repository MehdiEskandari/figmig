import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createInspectorExportFixture } from './editor-react-inspector-export.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

const NAME = 'Inspector Export specialized fixture', MARKER = 'editor-inspector-export-specialized-v1';
const SESSION = 'figmig:editor-inspector-export-specialized:v1';
const DOCUMENT = '00000000-0000-4000-8000-000000000f91';
export const EXPORT_SPECIALIZED_MANIFEST = '/inspector-export-specialized-fixture.json';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const textStyle = { fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 18,
  lineHeight: 26, textAutoResize: 'NONE', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP' };

export function createInspectorExportSpecializedFixture() {
  const fixture = createInspectorExportFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  const preset = { ...fixture.nodes.find(node => node.id === 'inspector-rectangle').exportSettings[0],
    useAbsoluteBounds: false, contentsOnly: true, useBicubicSampler: true,
    rawConstraint: { type: 'CONTENT_SCALE', value: 2, privateConstraint: 'retained' } };
  fixture.nodes.find(node => node.id === 'inspector-rectangle').exportSettings = [structuredClone(preset)];
  const add = (id, name, type, x, y, width, height, extra = {}) => fixture.nodes.push({
    id, name, type, kind: type, pageId: 'page-1', parentId: 'frame-a', visible: true, locked: false, opacity: 1,
    x: x + 40, y: y + 40, width, height, localWidth: width, localHeight: height,
    localTransform: matrix(x, y), absoluteTransform: matrix(x + 40, y + 40),
    sort_index: fixture.nodes.length, fills: [{ type: 'SOLID', color: '#426EB0', opacity: 1, visible: true }],
    strokes: [], exportSettings: [structuredClone(preset)], privateExportNode: { retained: id }, ...extra });
  add('export-text-a', 'Export text first', 'TEXT', 24, 145, 165, 52, { ...textStyle, text: 'First text' });
  add('export-text-b', 'Export text second', 'TEXT', 24, 205, 165, 52, { ...textStyle, text: 'Second text' });
  add('export-locked', 'Locked export', 'RECTANGLE', 205, 35, 60, 60, { locked: true });
  for (const node of fixture.nodes) node.childCount = fixture.nodes.filter(child => child.parentId === node.id).length;
  for (const page of fixture.pages) page.nodeCount = fixture.nodes.filter(node => node.pageId === page.id).length;
  const original = fixture.figmigEditorState.localObjects[0];
  const locals = [...fixture.figmigEditorState.localObjects, { ...original, id: 'export-local-text', kind: 'text', type: 'TEXT',
    label: 'Local export text', parentId: 'frame-b', x: 430, y: 145, width: 180, height: 52, text: 'Local text', ...textStyle,
    lineHeightUnit: 'PIXELS', lineHeightPx: 26, letterSpacing: 0, letterSpacingUnit: 'PIXELS', textCase: 'ORIGINAL',
    exportSettings: [structuredClone(preset)], privateExportLocal: { retained: true } }];
  const tools = createLocalObjectRecordUtils({ state: { localObjects: locals }, pageById: new Map(fixture.pages.map(page => [page.id, page])),
    currentPage: () => fixture.pages[0], sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#303745', rgbaParts: () => ({ r: 48, g: 55, b: 69, a: 1 }) });
  fixture.figmigEditorState = { ...fixture.figmigEditorState, fileName: NAME, localObjects: tools.normalizeLocalObjectsCollection(locals) };
  return JSON.parse(JSON.stringify(fixture));
}

// Only the ordinary loader consumes this exact private document transport.
// No access flag, canonical record, command or export provider is replaced.
function installReadonlyExportTransport() {
  const url = new URL(location.href), id = '00000000-0000-4000-8000-000000000f91', workspace = '00000000-0000-4000-8000-000000000f92';
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    || url.pathname !== '/design/' || url.searchParams.getAll('doc').join() !== id
    || url.searchParams.getAll('manifest').join() !== '/inspector-export-specialized-fixture.json'
    || url.searchParams.getAll('audit').join() !== '1'
    || [...url.searchParams.keys()].some(key => !['manifest', 'audit', 'doc'].includes(key))
    || sessionStorage.getItem('figmig:editor-inspector-export-specialized:v1') !== '1') return false;
  const nativeFetch = window.fetch.bind(window), base = `/v1/documents/${id}`;
  const evidence = window.__exportSpecializedReadonlyTransport = { calls: [], unexpected: [] };
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status,
    headers: { 'Content-Type': 'application/json' } });
  window.FIGMA_API_BASE = url.origin;
  window.fetch = (input, init = {}) => {
    const request = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (request.origin !== url.origin || !request.pathname.startsWith('/v1/')) return nativeFetch(input, init);
    const path = request.pathname, method = String(init.method || input?.method || 'GET').toUpperCase();
    evidence.calls.push({ path, method });
    if (method === 'GET' && path === `/v1/workspaces/${workspace}/members` && request.search === '?limit=200') return Promise.resolve(response(200, { members: [] }));
    if (!request.search) {
      if (method === 'GET' && path === '/v1/me') return Promise.resolve(response(200, { id: 'export-specialized-viewer', display_name: 'Private viewer', email: 'viewer@example.test' }));
      if (method === 'GET' && path === '/v1/me/feature-flags') return Promise.resolve(response(200, { flags: { public_share: false } }));
      if (method === 'GET' && path === '/v1/me/notification-prefs') return Promise.resolve(response(200, { preferences: {} }));
      if (method === 'POST' && path === '/v1/auth/job-assets/session') return Promise.resolve(response(204));
      if (method === 'GET' && path === base) return Promise.resolve(response(200, { id, workspace_id: workspace, name: 'Inspector Export specialized fixture',
        owner_user_id: 'different-owner', your_role: 'viewer', kind: 'design', schema_version: 1, document_revision: 1,
        manifest_url: new URL('/inspector-export-specialized-fixture.json', url).href }));
      if (method === 'POST' && path === `${base}/session`) return Promise.resolve(response(503, { message: 'Private viewer fixture has no realtime provider' }));
      if (method === 'POST' && path === `${base}/viewed`) return Promise.resolve(response(204));
      if (method === 'POST' && path === `${base}/jobs`) {
        let job;try { job = JSON.parse(init.body); } catch { /* Unknown job input fails closed below. */ }
        if (job?.kind === 'export' && job.payload?.page_id === 'page-1' && job.payload.format === 'png'
          && job.payload.scale === 2 && JSON.stringify(job.payload.node_ids) === '["inspector-rectangle"]') {
          evidence.calls.at(-1).exportPayload = job.payload;
          return Promise.resolve(response(503, { message: 'Private viewer fixture exercises the browser export fallback' }));
        }
      }
      if (method === 'GET' && path === `/v1/workspaces/${workspace}`) return Promise.resolve(response(200, { id: workspace, name: 'Private viewer workspace', your_role: 'viewer' }));
      const lists = new Map(['viewers', 'versions', 'branches', 'comments', 'share', 'edit-requests'].map(key =>
        [`${base}/${key}`, key === 'share' ? 'shares' : key === 'edit-requests' ? 'requests' : key]));
      for (const key of ['members', 'projects']) lists.set(`/v1/workspaces/${workspace}/${key}`, key);
      if (method === 'GET' && lists.has(path)) return Promise.resolve(response(200, { [lists.get(path)]: [] }));
      if (method === 'GET' && path === `${base}/edit-requests/mine`) return Promise.resolve(response(200, { request: null }));
    }
    evidence.unexpected.push({ path, method });return Promise.resolve(response(501, { message: 'Unexpected private Export viewer API' }));
  };
  return true;
}

export async function checkInspectorExportSpecialized({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_FOCUS_CHECK, 'inspector-export-specialized');
  const url = new URL(page.url());assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), [EXPORT_SPECIALIZED_MANIFEST]);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit'].includes(key));
  const fixture = await (await page.request.get(new URL(EXPORT_SPECIALIZED_MANIFEST, url).href)).json();
  assert.equal(fixture.meta.file_name, NAME);assert.equal(fixture.meta.migration_fixture, MARKER);
  const evidence = [], downloads = [];let phase = 'bootstrap', failure = null;
  const settle = async () => { await page.waitForFunction(() => document.body.classList.contains('viewer-ready')
    && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); };
  const section = () => page.locator('#inspector-body [data-inspector-export="react"]');
  const row = () => section().locator('.design-export-row').first();
  const advanced = () => page.locator('[data-inspector-export-menus="react"] .design-export-advanced-popover');
  const checkbox = () => advanced().locator('[data-design-export-setting-checkbox="includeBoundingBox"]');
  const open = async () => { await row().locator('[data-design-menu-trigger="export-advanced-0"]').click();await advanced().waitFor();await settle(); };
  const close = async () => { await advanced().getByRole('button', { name: 'Close', exact: true }).click();await settle(); };
  const select = async (...ids) => {
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index], local = id.startsWith('layer-local:');
      if (local && !await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`).count()) {
        await page.locator('#sidebar-panel [data-toggle-id="frame-b"]').click();await settle();
      }
      await page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"] .layer-name`).click({ modifiers: index ? [modifier] : [] });await settle();
    }
    await section().waitFor();
  };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => { const saved = await scene(), materialized = materializeInspectorFillRecords(fixture, saved);
    return { documents: [...materialized.documents.values()], locals: materialized.locals }; };
  const counts = async () => { const saved = await scene();return { undo: saved?.historyState?.undo?.length || 0, redo: saved?.historyState?.redo?.length || 0 }; };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle(); };
  const capture = async name => { phase = name;await settle();evidence.push({ name, records: await records(), history: await counts() });await shot(name); };
  const roundTrip = async (name, targets) => {
    phase = name;const before = await records(), oldCount = await counts();await open();assert.equal(await checkbox().isChecked(), false);
    await checkbox().locator('..').click();await settle();const after = await records();
    for (const [owner, id] of targets) {
      const target = after[owner].find(record => record.id === id);assert.equal(target.exportSettings[0].includeBoundingBox, true);
      assert.equal(target.exportSettings[0].useAbsoluteBounds, true);assert.equal(target.exportSettings[0].rawConstraint.privateConstraint, 'retained');
    }
    const expected = structuredClone(before);
    for (const [owner, id] of targets) {
      const target = expected[owner].find(record => record.id === id);
      target.exportSettings[0].includeBoundingBox = true;target.exportSettings[0].useAbsoluteBounds = true;
    }
    assert.deepEqual(after, expected, name + ': exact metadata-only footprint');
    assert.equal((await counts()).undo, oldCount.undo + 1);await capture(name);await close();
    await history(false);assert.deepEqual(await records(), before);await history(true);assert.deepEqual(await records(), after);
    await history(false);assert.deepEqual(await records(), before);
  };
  const downloaded = async name => { const pending = page.waitForEvent('download');await section().locator('[data-design-export-run]').click();
    const download = await pending;assert.equal(await download.failure(), null);const bytes = await readFile(await download.path());
    await emitArtifact(name, bytes);downloads.push({ artifact: name, filename: download.suggestedFilename(), bytes: bytes.length });
    return page.evaluate(async encoded => { const image = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d');context.drawImage(image, 0, 0);
      const result = { width: image.width, height: image.height, center: [...context.getImageData(Math.floor(image.width / 2), Math.floor(image.height / 2), 1, 1).data] };
      image.close();return result; }, bytes.toString('base64')); };
  try {
    url.hash = 'page=page-1';await page.goto(url.href);await settle();
    await page.evaluate(key => sessionStorage.setItem(key, '1'), SESSION);
    if (!await page.locator('#sidebar-panel .layer-row[data-node-id="export-text-a"]').count()) {
      await page.locator('#sidebar-panel [data-toggle-id="frame-a"]').click();await settle();
    }
    await select('export-text-a');await roundTrip('export-text-bounds', [['documents', 'export-text-a']]);
    checks.push('Actual Text bounding-box checkbox changes only its complete native preset and alias, with one exact Undo/Redo');
    await select('export-text-a', 'export-text-b');await roundTrip('export-multi-text-bounds', [['documents', 'export-text-a'], ['documents', 'export-text-b']]);
    checks.push('Uniform multi-Text shares the bounding-box control and one complete native transaction');
    await select('layer-local:export-local-text');await roundTrip('export-local-text-bounds', [['locals', 'export-local-text']]);
    await select('export-text-a', 'layer-local:export-local-text');await roundTrip('export-mixed-text-bounds', [['documents', 'export-text-a'], ['locals', 'export-local-text']]);
    checks.push('Local and document/local Text settings preserve complete geometry, private metadata and native history');
    await select('export-text-a', 'inspector-rectangle');await open();assert.equal(await checkbox().count(), 0);await capture('export-nontext-bounds-excluded');await close();
    checks.push('A mixed Text/non-Text selection excludes the unavailable bounding-box control');

    phase = 'held-scrub route retirement';await select('export-text-a');const beforeRoute = await records(), beforeRouteHistory = await counts();
    const field = row().locator('.design-input'), box = await field.boundingBox();assert.ok(box);
    await page.mouse.move(box.x + 15, box.y + 12);await page.mouse.down();
    try {
      await page.mouse.move(box.x + 35, box.y + 12, { steps: 4 });await settle();assert.equal(await field.locator('strong').innerText(), '4x');
      await capture('export-held-text-scrub');await page.locator('[data-inspector-tab="prototype"]').focus();await page.keyboard.press('Enter');await settle();
      assert.equal(await section().count(), 0);await capture('export-prototype-retired-scrub');
    } finally { await page.mouse.up(); }
    await page.locator('[data-inspector-tab="design"]').click();await settle();await section().waitFor();
    assert.equal(await row().locator('.design-input strong').innerText(), '2x');assert.deepEqual(await records(), beforeRoute);
    assert.deepEqual(await counts(), beforeRouteHistory);await capture('export-design-restored-scrub');
    checks.push('Actual Prototype keyboard activation cancels a held Export preview and returning to Design restores exact metadata/history');
    const beforeReload = await records();await page.reload();await settle();await select('export-text-a');assert.deepEqual(await records(), beforeReload);
    await open();assert.equal(await checkbox().isChecked(), false);await capture('export-text-reloaded');await close();
    checks.push('Cold reload retains the complete Text preset after real bounding-box and route lifecycle operations');

    phase = 'locked inspection';await select('export-locked');const beforeLocked = await records(), beforeLockedHistory = await counts();
    assert.equal(await section().getByRole('button', { name: 'Add export settings', exact: true }).isDisabled(), true);
    assert.equal(await row().getByRole('button', { name: 'Remove', exact: true }).isDisabled(), true);
    assert.equal(await row().locator('input[role="spinbutton"]').isDisabled(), true);
    await open();assert.equal(await advanced().getByRole('textbox', { name: 'Suffix', exact: true }).isDisabled(), true);
    assert.equal(await checkbox().count(), 0);await capture('export-locked-advanced');await close();
    await row().locator('[data-design-menu-trigger="export-format-0"]').click();
    const lockedMenu = page.locator('[data-inspector-export-menus="react"] .design-export-format-menu');await lockedMenu.waitFor();
    assert.equal(await lockedMenu.locator('button:not([disabled])').count(), 0);await page.keyboard.press('Enter');await page.keyboard.press('Escape');await settle();
    assert.deepEqual(await downloaded('export-locked-download.png'), { width: 120, height: 120, center: [66, 110, 176, 255] });
    assert.deepEqual(await records(), beforeLocked);assert.deepEqual(await counts(), beforeLockedHistory);
    checks.push('Locked presets remain inspectable/exportable while Add/Remove, numeric, suffix and menu mutations are disabled');

    phase = 'viewer document loader';await page.addInitScript(installReadonlyExportTransport);
    const view = new URL(url);view.searchParams.set('doc', DOCUMENT);await page.goto(view.href);await settle();
    assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.role), 'viewer');
    assert.equal(await page.evaluate(() => window.FigmaViewerSessionAccess?.canEdit), false);
    await select('export-text-a');const beforeViewer = await records(), beforeViewerHistory = await counts();
    assert.equal(await section().getByRole('button', { name: 'Add export settings', exact: true }).isDisabled(), true);
    assert.equal(await row().getByRole('button', { name: 'Remove', exact: true }).isDisabled(), true);
    assert.equal(await row().locator('input[role="spinbutton"]').isDisabled(), true);
    await open();assert.equal(await checkbox().isDisabled(), true);assert.equal(await checkbox().isChecked(), false);
    // The disabled checkbox and its associated label are non-actionable. Never
    // force an impossible viewer click to bypass the browser's disabled contract.
    assert.equal(await advanced().getByRole('textbox', { name: 'Suffix', exact: true }).isDisabled(), true);
    await capture('export-viewer-text-advanced');
    for (const [label, kind] of [['Color profile', 'color-profile'], ['Image resampling', 'resampling']]) {
      const trigger = advanced().getByRole('combobox', { name: label, exact: true });await trigger.click();
      const menu = page.locator(`[data-inspector-export-menus="react"] .design-export-${kind}-menu`);await menu.waitFor();
      assert.equal(await menu.locator('button:not([disabled])').count(), 0);
      await page.keyboard.press('Enter');await page.keyboard.press('Escape');await settle();
      assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
    }
    await capture('export-viewer-nested-inspection');await close();
    for (const kind of ['constraint', 'format']) {
      await row().locator(`[data-design-menu-trigger="export-${kind}-0"]`).click();
      const menu = page.locator(`[data-inspector-export-menus="react"] .design-export-${kind}-menu`);await menu.waitFor();
      assert.equal(await menu.locator('button:not([disabled])').count(), 0);
      await page.keyboard.press('Home');await page.keyboard.press('Enter');await page.keyboard.press('Escape');await settle();
    }
    await section().locator('[data-design-export-preview-toggle]').click();await section().locator('.design-export-preview-inline-svg > svg').waitFor();
    await capture('export-viewer-text-preview');await select('inspector-rectangle');
    assert.deepEqual(await downloaded('export-viewer-download.png'), { width: 270, height: 180, center: [66, 110, 176, 255] });await capture('export-viewer-exported');
    assert.deepEqual(await records(), beforeViewer);assert.deepEqual(await counts(), beforeViewerHistory);
    const transport = await page.evaluate(() => ({ access: window.FigmaViewerSessionAccess, transport: window.__exportSpecializedReadonlyTransport }));
    assert.deepEqual(transport.transport.unexpected, []);assert.ok(transport.transport.calls.some(call => call.path.endsWith('/' + DOCUMENT) && call.method === 'GET'));
    evidence.push({ name: 'viewer transport', ...transport });
    checks.push('The real loader consumes the private viewer role; actual Text/nested-menu inspection, preview and browser-fallback PNG download preserve all records/history without mutation APIs');
  } catch (error) { failure = { phase, message: error.message };await shot('export-specialized-failure').catch(() => {});throw error; }
  finally {
    await page.mouse.up().catch(() => {});
    await emitArtifact('export-specialized-evidence.json', JSON.stringify({ failure, evidence, downloads,
      limits: ['Private viewer transport does not qualify live server authorization or realtime delivery.',
        'Captured states and exact records do not qualify every lifecycle/latency or renderer/Figma-parity permutation.'] }, null, 2) + '\n');
  }
}
