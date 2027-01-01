import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { createInspectorFillFixture, materializeInspectorFillRecords, assertInspectorFillSelection,
  INSPECTOR_FILL_REACT_SELECTORS as S } from './editor-react-inspector-fill-capture.mjs';
import { createLocalObjectRecordUtils } from '../apps/viewer_app/viewer-app/local-object-record-utils.js';

export const FILL_SPECIALIZED_NAME = 'Inspector Fill specialized fixture';
export const FILL_SPECIALIZED_MANIFEST = '/inspector-fill-specialized-fixture.json';
export const FILL_SPECIALIZED_SESSION = 'figmig:editor-inspector-fill-specialized:v1';
export const FILL_SPECIALIZED_VIEW_DOCUMENT = '00000000-0000-4000-8000-000000000f81';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const solid = color => ({ type: 'SOLID', color, opacity: 1, visible: true, blendMode: 'NORMAL' });
const matrix = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const textStyle = { fontFamily: 'Arial', fontStyle: 'Regular', fontWeight: 400, fontSize: 18,
  lineHeight: 26, textAutoResize: 'NONE', textAlignHorizontal: 'LEFT', textAlignVertical: 'TOP' };

export function createInspectorFillSpecializedFixture() {
  const nodes = [];
  const add = (id, type, x, y, width, height, extra = {}) => {
    const root = id === 'special-frame', ax = root ? x : x + 30, ay = root ? y : y + 30;
    nodes.push({ id, parentId: root ? 'page-1' : 'special-frame', pageId: 'page-1', name: id,
      type, kind: type, x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: matrix(x, y), absoluteTransform: matrix(ax, ay), sort_index: nodes.length,
      visible: true, locked: false, opacity: 1, rotation: 0, cornerRadius: 0, fills: [solid('#68A0C8')], strokes: [], ...extra });
  };
  add('special-frame', 'FRAME', 30, 30, 670, 540, { fills: [solid('#353B48')], clipsContent: false });
  add('special-text-a', 'TEXT', 24, 28, 185, 52, { ...textStyle, text: 'Uniform first' });
  add('special-text-b', 'TEXT', 235, 28, 185, 52, { ...textStyle, text: 'Uniform second' });
  add('special-text-other', 'TEXT', 24, 115, 185, 52, { ...textStyle, text: 'Different fill', fills: [solid('#CF6679')] });
  add('special-export', 'FRAME', 455, 24, 175, 115, { exportSettings: [{ format: 'PNG', suffix: '', constraint: { type: 'SCALE', value: 1 } }], backgroundVisible: true, clipsContent: false });
  add('special-locked', 'RECTANGLE', 240, 115, 170, 70, { locked: true });
  add('special-vector', 'VECTOR', 24, 230, 150, 80, { vectorPaths: [{ svgPath: 'M 0 80 L 75 0 L 150 80 Z', windingRule: 'NONZERO' }], vectorViewWidth: 150, vectorViewHeight: 80 });
  add('special-line', 'LINE', 230, 245, 165, 0, { fills: [], strokes: [solid('#E4A349')], strokeWeight: 3, strokeAlign: 'CENTER' });
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  const page = { id: 'page-1', name: 'Specialized Fill', sort_index: 0, nodeCount: nodes.length,
    topLevelIds: ['special-frame'], bounds: { x: 0, y: 0, w: 740, h: 600 } };
  const base = createInspectorFillFixture().figmigEditorState.localObjects[0];
  const locals = [
    { ...base, id: 'special-local-text', kind: 'text', type: 'TEXT', label: 'Local text',
      x: 265, y: 320, width: 180, height: 52, text: 'Local uniform', ...textStyle,
      lineHeightUnit: 'PIXELS', lineHeightPx: 26, letterSpacing: 0, letterSpacingUnit: 'PIXELS', textCase: 'ORIGINAL' },
    { ...base, id: 'special-local-export', kind: 'frame', type: 'FRAME', label: 'Local export frame',
      x: 485, y: 265, width: 170, height: 95, exportSettings: [{ format: 'PNG', suffix: '', constraint: { type: 'SCALE', value: 1 } }], backgroundVisible: true },
    { ...base, id: 'special-local-slice', kind: 'slice', type: 'SLICE', label: 'Local slice', x: 55, y: 435, width: 150, height: 65, fills: [] },
    { ...base, id: 'special-local-section', kind: 'section', type: 'SECTION', label: 'Local section', x: 270, y: 435, width: 150, height: 70 },
  ].map(record => ({ ...record, parentId: 'special-frame' }));
  const tools = createLocalObjectRecordUtils({ state: { localObjects: locals }, pageById: new Map([[page.id, page]]),
    currentPage: () => page, sanitizeLocalObjectParentId: value => value, worldRectForItem: item => item,
    currentPageBackgroundColor: () => '#353B48', rgbaParts: () => ({ r: 53, g: 59, b: 72, a: 1 }) });
  return JSON.parse(JSON.stringify({ schemaVersion: 1, sourceFile: FILL_SPECIALIZED_NAME,
    meta: { file_name: FILL_SPECIALIZED_NAME, migration_fixture: 'editor-inspector-fill-specialized-v1' },
    pages: [page], nodes, imageMap: {}, providerFillStyleCatalogs: [],
    figmigEditorState: { version: 4, updatedAt: 1, fileName: FILL_SPECIALIZED_NAME, comments: [], rulerGuides: [],
      documentState: null, pageState: null, pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
      localObjects: tools.normalizeLocalObjectsCollection(locals) } }));
}

export function specializedFillUrl(href, { readonly = false } = {}) {
  const url = new URL(href), keys = ['manifest', 'audit', 'restore-local-scene', ...(readonly ? ['doc'] : [])];
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.username + url.password, '');assert.equal(url.pathname, '/design/');
  assert.deepEqual(url.searchParams.getAll('manifest'), [FILL_SPECIALIZED_MANIFEST]);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  for (const key of url.searchParams.keys()) { assert.ok(keys.includes(key), `Unexpected specialized query ${key}`);assert.equal(url.searchParams.getAll(key).length, 1); }
  if (readonly) assert.deepEqual(url.searchParams.getAll('doc'), [FILL_SPECIALIZED_VIEW_DOCUMENT]);
  const hash = new URLSearchParams(url.hash.slice(1));
  for (const key of hash.keys()) assert.ok(['page', 'selection'].includes(key), `Unexpected specialized hash ${key}`);
  assert.ok(hash.getAll('page').length <= 1 && (!hash.has('page') || hash.get('page') === 'page-1'));
  assert.ok(hash.getAll('selection').length <= 1 && (!hash.has('selection') || /^special-[a-z-]+$/.test(hash.get('selection'))));
  return url;
}

export function assertSpecializedFillFootprint(before, after, targets, field = 'fills') {
  assert.deepEqual([...after.documents.keys()], [...before.documents.keys()], 'Document membership is unchanged');
  assert.deepEqual(after.locals.map(record => record.id), before.locals.map(record => record.id), 'Local membership is unchanged');
  const selected = new Set(targets);
  for (const owner of ['document', 'local']) {
    const prior = owner === 'document' ? [...before.documents.values()] : before.locals;
    const next = owner === 'document' ? [...after.documents.values()] : after.locals;
    for (let index = 0; index < prior.length; index++) {
      const a = structuredClone(prior[index]), b = structuredClone(next[index]);
      if (selected.has(`${owner}:${a.id}`)) {
        delete a[field];delete b[field];
        if (field === 'fills' && owner === 'local') { delete a.fill;delete b.fill; }
      }
      assert.deepEqual(b, a, `${owner}:${a.id}: only ${field} may change`);
    }
  }
}

// The native-shaped checkbox input is covered by its painted sibling. The
// enclosing associated label is the visible, trusted pointer action owner.
export async function toggleSpecializedFillExport(section) {
  const input=section.getByRole('checkbox',{name:'Show in exports',exact:true});
  const before=await input.isChecked();
  await section.locator('label.design-fill-export-visibility').click();
  assert.equal(await input.isChecked(),!before,'The visible export label toggles its associated checkbox');
}

export function assertSpecializedFillPageSelection(snapshot) {
  assert.equal(snapshot.pageId,'page-1');
  assert.equal(snapshot.selectedId,snapshot.pageId,'Native empty selection owns the page record');
  assert.equal(snapshot.selectedLayerTreeId,null);
  assert.deepEqual(snapshot.selectedLayerTreeIds,[]);
  assert.equal(snapshot.activeLocalObjectId,null);
}

// A transport fixture, not a permission setter. Only the normal loader reads
// this exact private document's viewer role; unknown APIs fail explicitly.
export function installSpecializedFillReadonlyServices() {
  const url = new URL(location.href), id = '00000000-0000-4000-8000-000000000f81', workspace = '00000000-0000-4000-8000-000000000f82';
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== '/design/' || url.searchParams.getAll('doc').join() !== id
    || url.searchParams.getAll('manifest').join() !== '/inspector-fill-specialized-fixture.json'
    || url.searchParams.getAll('audit').join() !== '1'
    || [...url.searchParams.keys()].some(key => !['manifest', 'audit', 'doc'].includes(key))
    || sessionStorage.getItem('figmig:editor-inspector-fill-specialized:v1') !== '1') return false;
  const nativeFetch = window.fetch.bind(window), base = `/v1/documents/${id}`;
  const evidence = window.__fillSpecializedReadonlyTransport = { calls: [], unexpected: [] };
  const response = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  window.FIGMA_API_BASE = url.origin;
  window.fetch = (input, init = {}) => {
    const request = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, location.href);
    if (request.origin !== url.origin || !request.pathname.startsWith('/v1/')) return nativeFetch(input, init);
    const path = request.pathname, method = String(init.method || input?.method || 'GET').toUpperCase();
    evidence.calls.push({ path, method });
    if (method === 'GET' && path === `/v1/workspaces/${workspace}/members` && request.search === '?limit=200') {
      return Promise.resolve(response(200, { members: [] }));
    }
    if (!request.search) {
      if (method === 'GET' && path === '/v1/me') return Promise.resolve(response(200, { id: 'fill-specialized-viewer', display_name: 'Private viewer', email: 'viewer@example.test' }));
      if (method === 'GET' && path === '/v1/me/feature-flags') return Promise.resolve(response(200, { flags: { public_share: false } }));
      if (method === 'GET' && path === '/v1/me/notification-prefs') return Promise.resolve(response(200, { preferences: {} }));
      if (method === 'POST' && path === '/v1/auth/job-assets/session') return Promise.resolve(response(204));
      if (method === 'GET' && path === base) return Promise.resolve(response(200, { id, workspace_id: workspace, name: 'Inspector Fill specialized fixture', owner_user_id: 'different-owner', your_role: 'viewer', kind: 'design', schema_version: 1, document_revision: 1, manifest_url: new URL('/inspector-fill-specialized-fixture.json', url).href }));
      if (method === 'POST' && path === `${base}/session`) return Promise.resolve(response(503, { message: 'Private readonly fixture has no realtime provider' }));
      if (method === 'POST' && path === `${base}/viewed`) return Promise.resolve(response(204));
      if (method === 'GET' && path === `/v1/workspaces/${workspace}`) return Promise.resolve(response(200, { id: workspace, name: 'Private viewer workspace', your_role: 'viewer' }));
      const lists = new Map(['viewers', 'versions', 'branches', 'comments', 'share', 'edit-requests'].map(key => [`${base}/${key}`, key === 'share' ? 'shares' : key === 'edit-requests' ? 'requests' : key]));
      for (const key of ['members', 'projects']) lists.set(`/v1/workspaces/${workspace}/${key}`, key);
      if (method === 'GET' && lists.has(path)) return Promise.resolve(response(200, { [lists.get(path)]: [] }));
      if (method === 'GET' && path === `${base}/edit-requests/mine`) return Promise.resolve(response(200, { request: null }));
    }
    evidence.unexpected.push({ path, method });return Promise.resolve(response(501, { message: 'Unknown readonly fixture API' }));
  };
  return true;
}

/** Independent private route; runner serves the exact factory manifest first.
 * All edits use mounted controls. Read helpers inspect persisted records only.
 * Readonly is a separate loader-driven document phase; no engine/debug writes. */
export async function captureInspectorFillSpecialized({ page, checks, shot, emitArtifact }) {
  assert.equal(process.env.FIGMIG_EDITOR_INSPECTOR_FILL_SPECIALIZED, '1', 'Specialized Fill gate must be explicitly enabled');
  const originalUrl = page.url(), original = specializedFillUrl(originalUrl), fixture = createInspectorFillSpecializedFixture();
  const manifestUrl = new URL(FILL_SPECIALIZED_MANIFEST, original).href;
  const response = await page.request.get(manifestUrl);assert.equal(response.ok(), true);
  assert.deepEqual(await response.json(), fixture, 'Exact private manifest before replacing storage');
  const saved = await page.evaluate(() => ({ local: Object.entries(localStorage), session: Object.entries(sessionStorage) }));
  const evidence = { checkpoints: [], limits: ['Synthetic private document transport tests the real loader permission path; it does not prove server authorization.',
    'Screenshots are terminal observations, not action-to-paint timing or external Figma parity.',
    'Text range editing, component/instance overrides, connector and active local Pen draft remain separate acceptance cases.'] };
  let phase = 'setup', failure;
  const section = page.locator(S.section), picker = page.locator('[data-editor-paint-host="react"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]');
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const settle = async () => {
    await page.waitForFunction(() => { if (document.body.classList.contains('viewer-loading-error')) throw Error(document.getElementById('viewer-loading-error')?.textContent);const v = document.getElementById('viewport');return document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime && v?.getAttribute('aria-busy') !== 'true' && !v?.classList.contains('is-page-switch-settling'); }, null, { timeout: 45000 });
    await page.evaluate(async () => { await document.fonts.ready;await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const currentRecords = async () => { specializedFillUrl(page.url(),{readonly:new URL(page.url()).searchParams.has('doc')});assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),FILL_SPECIALIZED_SESSION),'1');return materializeInspectorFillRecords(fixture, await page.evaluate(name => [localStorage, sessionStorage].flatMap(storage => Object.keys(storage).filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } })).filter(value => value?.fileName === name).sort((a,b) => b.updatedAt-a.updatedAt)[0] || null, FILL_SPECIALIZED_NAME)); };
  const eventually = async (read, accept, label) => { const deadline = Date.now()+15000;let value;do { value = await read();if (accept(value)) return value;await page.waitForTimeout(50); } while (Date.now()<deadline);assert.fail(`${label}: ${JSON.stringify(value, (_key,item) => item instanceof Map ? [...item] : item).slice(0,7000)}`); };
  const equal = (expected,label) => eventually(currentRecords,value => isDeepStrictEqual(value,expected),label);
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const select = async (...ids) => {
    if (await layer('special-frame').getAttribute('aria-expanded') !== 'true') await layer('special-frame').locator('[data-toggle-id]').click();
    for (let index=0;index<ids.length;index++) await layer(ids[index]).locator('.layer-name').click({ modifiers:index ? [modifier] : [] });
    await settle();assertInspectorFillSelection(await state(),ids);
  };
  const owner = async (visible=true, open=false) => {
    assert.equal(await page.locator('#editor-inspector-fill-root').count(),1,'One permanent Fill island');
    assert.equal(await page.locator('#inspector-body [data-design-section="fill"]').count(),Number(visible));
    assert.equal(await section.count(),Number(visible),'Every visible Fill route is React');
    assert.equal(await page.locator('#inspector-body [data-layer-collection="fills"]').count(),0,'No legacy Fill rows');
    assert.equal(await picker.count(),Number(open));assert.equal(await page.locator('[data-color-picker-popover^="fills-"]').count(),0);
    assert.equal(await page.evaluate(() => window.FigmigEditorUI.isPaintEditorOpen('fills')),open);
  };
  const capture = async (name, visible=true, open=false) => { phase=name;await settle();await owner(visible,open);const records=await currentRecords();evidence.checkpoints.push({name,state:await state(),records:{documents:[...records.documents.values()],locals:records.locals}});await shot(name); };
  const history = async redo => { await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press(`${modifier}+${redo?'Shift+':''}z`);await settle(); };
  const close = async () => { if (await picker.count()) await picker.getByRole('button',{name:'Close',exact:true}).click();await picker.waitFor({state:'hidden'});await settle(); };
  const open = async () => { await section.locator(S.openEditor).first().click();await picker.waitFor({state:'visible'});await settle();await owner(true,true); };
    const paint = (records,id) => id.startsWith('local:') ? records.locals.find(record=>record.id===id.slice(6)).fills : records.documents.get(id.slice(9)).fills;
  const roundTrip = async (name,targets,invoke,accept,field='fills') => {
    phase=name;const before=await currentRecords();await invoke();await settle();const after=await eventually(currentRecords,value=>accept(value,before),`${name}: canonical result`);
    assert.notDeepEqual(after,before);assertSpecializedFillFootprint(before,after,targets,field);await capture(name,true,await picker.count()===1);await close();
    await history(false);await equal(before,`${name}: one complete Undo`);await history(true);await equal(after,`${name}: one complete Redo`);
    await capture(`${name}-redone`);await history(false);await equal(before,`${name}: cleanup Undo`);
  };
  try {
    await page.goto(manifestUrl);await page.evaluate(key=>{localStorage.clear();sessionStorage.clear();sessionStorage.setItem(key,'1');},FILL_SPECIALIZED_SESSION);
    const url=new URL(original);url.searchParams.delete('restore-local-scene');url.hash='page=page-1';await page.goto(url.href);await settle();
    const baseline=await currentRecords();
    await select('special-text-a','special-text-b');await owner();assert.equal(await section.locator('.design-typography-mixed-helper').count(),0);
    await roundTrip('fill-specialized-uniform-text',['document:special-text-a','document:special-text-b'],async()=>{await open();await picker.locator(S.pickerOpacity).fill('61');await picker.locator(S.pickerOpacity).press('Enter');},(records,before)=>['document:special-text-a','document:special-text-b'].every(id=>isDeepStrictEqual(paint(records,id),paint(before,id).map((item,index)=>index===0?{...item,opacity:0.61}:item))));
    checks.push('Uniform multi-Text Fill shares the mounted picker and one complete-record Undo/Redo preserves text and geometry');
    await select('special-text-a','special-text-other');await owner();assert.equal(await section.locator('.design-typography-mixed-helper').textContent(),'Click + to replace mixed content');
    await roundTrip('fill-specialized-differing-text',['document:special-text-a','document:special-text-other'],async()=>{await section.locator(S.add).click();await picker.waitFor({state:'visible'});},records=>['document:special-text-a','document:special-text-other'].every(id=>isDeepStrictEqual(paint(records,id),[{type:'SOLID',visible:true,opacity:1,blendMode:'NORMAL',color:'rgba(110,126,181,1)'}])));
    checks.push('Differing multi-Text uses exactly one React replacement section; Add replaces both original stacks and opens its captured picker with one history step');
    await select('special-text-a','layer-local:special-local-text');
    await roundTrip('fill-specialized-mixed-local-text',['document:special-text-a','local:special-local-text'],async()=>{await open();await picker.locator(S.pickerOpacity).fill('73');await picker.locator(S.pickerOpacity).press('Enter');},(records,before)=>['document:special-text-a','local:special-local-text'].every(id=>isDeepStrictEqual(paint(records,id),paint(before,id).map((item,index)=>index===0?{...item,opacity:0.73}:item))));
    checks.push('Document/local uniform Text Fill edits both native domains atomically with exact full-record history');
    for (const [id,target] of [['special-export','document:special-export'],['layer-local:special-local-export','local:special-local-export']]) {
      await select(id);const toggle=section.getByRole('checkbox',{name:'Show in exports',exact:true});assert.equal(await toggle.isChecked(),true);
      await roundTrip(`fill-specialized-${target.startsWith('local:')?'local':'document'}-export`,[target],()=>toggleSpecializedFillExport(section),records=>target.startsWith('local:')?records.locals.find(record=>record.id===target.slice(6)).backgroundVisible===false:records.documents.get(target.slice(9)).backgroundVisible===false,'backgroundVisible');
    }
    checks.push('Eligible document and local Frame Show in exports changes only backgroundVisible and each command has one exact Undo/Redo');
    await select('special-locked');await owner();const locked=await currentRecords();
    for (const selector of [S.add,'[data-inspector-fill-action="remove"]','[data-inspector-fill-action="toggle-visibility"]']) assert.equal(await section.locator(selector).first().isDisabled(),true,`Locked ${selector}`);
    for (const selector of [S.hex,S.opacity]) assert.equal(await section.locator(selector).first().isEditable(),false,`Locked ${selector}`);
    await open();assert.equal(await picker.locator(S.pickerHex).isEditable(),false);await capture('fill-specialized-locked-inspection',true,true);await close();await equal(locked,'Locked inspection preserves all records');
    checks.push('Locked Fill retains read-only inspection while all advertised record mutations are disabled');
    for (const id of ['special-vector','special-line','layer-local:special-local-section']) { await select(id);await owner();await capture(`fill-specialized-route-${id.replace('layer-local:','')}`); }
    await select('special-vector');await page.locator('[data-design-action="toggle-vector-edit-mode"]:visible').first().click();await settle();await page.locator('#quick-toolbar-vector-edit-row').waitFor({state:'visible'});await capture('fill-specialized-vector-point');
    await roundTrip('fill-specialized-vector-point-paint',['document:special-vector'],async()=>{await open();await picker.locator(S.pickerOpacity).fill('82');await picker.locator(S.pickerOpacity).press('Enter');},(records,before)=>isDeepStrictEqual(paint(records,'document:special-vector'),paint(before,'document:special-vector').map((item,index)=>index===0?{...item,opacity:0.82}:item)));
    await page.locator('#quick-toolbar [data-vector-edit-tool="close"]').click();await settle();await select('special-text-a');await open();
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press('k');await settle();assert.equal((await state()).activeMoveTool,'scale');await page.locator('[data-scale-tool-input="factor"]').waitFor({state:'visible'});await capture('fill-specialized-scale-exclusion',false);
    await page.locator('[data-scale-tool-close]').click();await settle();await select('special-text-a');await open();await page.locator('[data-inspector-tab="prototype"]').click();await capture('fill-specialized-prototype-exclusion',false);
    await page.locator('[data-inspector-tab="design"]').click();await settle();await select('layer-local:special-local-slice');await capture('fill-specialized-slice-exclusion',false);
    await select('special-text-a');await open();await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press('Escape');await settle();
    const afterEscape=await state();
    if (afterEscape.selectedId!==afterEscape.pageId || afterEscape.activeLocalObjectId) { await page.keyboard.press('Escape');await settle(); }
    assertSpecializedFillPageSelection(await state());await capture('fill-specialized-page-exclusion',false);
    await equal(baseline,'All specialized cleanup history and route changes restore every original record');
    checks.push('Vector, Line and local Section retain Fill; actual vector point mode edits paint with full history; Scale, Prototype, empty page selection and local Slice hide it and retire an open picker without record changes');
    phase='readonly loader';await page.addInitScript(installSpecializedFillReadonlyServices);
    const view=new URL(url);view.searchParams.set('doc',FILL_SPECIALIZED_VIEW_DOCUMENT);specializedFillUrl(view.href,{readonly:true});await page.goto(view.href);await settle();
    assert.equal(await page.evaluate(()=>window.FigmaViewerSessionAccess?.canEdit),false);assert.equal(await page.evaluate(()=>window.FigmaViewerSessionAccess?.role),'viewer');
    await select('special-text-a');await owner();const readBefore=await currentRecords();
    assert.equal(await section.locator(S.add).isDisabled(),true);
    for(const selector of [S.hex,S.opacity]) assert.equal(await section.locator(selector).first().isEditable(),false);
    await open();assert.equal(await picker.locator(S.pickerHex).isEditable(),false);await capture('fill-specialized-readonly-inspection',true,true);await close();await equal(readBefore,'Viewer inspection is non-writing');
    await select('special-text-a','special-text-b');
    await section.locator('[data-inspector-fill-action="opacity-picker"]').click();await picker.waitFor({state:'visible'});await settle();
    assert.equal(await picker.locator(S.pickerOpacity).isEditable(),false);await capture('fill-specialized-readonly-mixed-opacity',true,true);await close();
    await section.locator('[data-inspector-fill-action="open-library"]').click();await picker.waitFor({state:'visible'});await settle();
    await capture('fill-specialized-readonly-library',true,true);await close();
    await select('special-text-a','special-text-other');
    const disclosure=section.locator('[data-inspector-fill-action="disclosure"]');
    assert.equal(await disclosure.getAttribute('aria-expanded'),'true');await disclosure.click();
    assert.equal(await disclosure.getAttribute('aria-expanded'),'false');await disclosure.click();
    assert.equal(await disclosure.getAttribute('aria-expanded'),'true');await capture('fill-specialized-readonly-mixed-disclosure');
    await equal(readBefore,'Viewer swatch, mixed opacity, library and disclosure inspection preserve all records');
    evidence.readonly=await page.evaluate(()=>({access:window.FigmaViewerSessionAccess,transport:window.__fillSpecializedReadonlyTransport}));assert.deepEqual(evidence.readonly.transport.unexpected,[]);
    checks.push('The real document loader consumes a private viewer-role response; swatch, shared opacity, library and disclosure inspection remain real pointer targets while mutations are disabled and complete records stay unchanged');
  } catch(error) { failure=new Error(`[${phase}] ${String(error?.stack||error).slice(0,8000)}`,{cause:error});try{await shot('fill-specialized-failure');}catch{} }
  finally {
    const cleanupErrors=[], cleanup=async(label,action)=>{try{await action();}catch(error){cleanupErrors.push(`${label}: ${String(error)}`);}};
    await cleanup('release pointer',()=>page.mouse.up());await cleanup('inert manifest',()=>page.goto(manifestUrl));
    await cleanup('restore storage',()=>page.evaluate(({local,session})=>{localStorage.clear();sessionStorage.clear();for(const[key,value]of local)localStorage.setItem(key,value);for(const[key,value]of session)sessionStorage.setItem(key,value);},saved));
    await cleanup('restore route',async()=>{await page.goto(originalUrl);await settle();});
    if(emitArtifact)await cleanup('save evidence',()=>emitArtifact('fill-specialized.json',{...evidence,failure:failure?.message||null,cleanupErrors}));
    if(cleanupErrors.length)failure=new AggregateError([failure,...cleanupErrors.map(message=>Error(message))].filter(Boolean),'Specialized cleanup failed');
  }
  if(failure)throw failure;
  checks.push('Specialized Fill fixture restores its exact prior storage and route; readonly transport remains scoped to its private document');
  return evidence;
}
