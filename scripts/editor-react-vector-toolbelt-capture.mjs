import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { expandPersistedNodeRecord } from '../apps/viewer_app/viewer-app/persisted-node-delta.js';
import { prototypePresentFrameHref } from '../apps/viewer_app/viewer-app/prototype-flow-preview.js';

export const VECTOR_TOOLBELT_FIXTURE_NAME = 'Vector toolbelt migration fixture';
export const VECTOR_TOOLBELT_FIXTURE_MARKER = 'editor-vector-toolbelt-v1';
export const VECTOR_TOOLBELT_FIXTURE_SESSION = 'figmig:editor-vector-toolbelt-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y});
const solid = color => [{type: 'SOLID', color, opacity: 1, visible: true}];
export function createVectorToolbeltFixture() {
  const nodes = [], add = (id, parentId, name, type, x, y, width, height, extra = {}) => {
    const parent = nodes.find(node => node.id === parentId), ax = (parent?.x || 0) + x, ay = (parent?.y || 0) + y;
    nodes.push({id, parentId, pageId: parent?.pageId || parentId, name, type, kind: type, x: ax, y: ay, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x, y), absoluteTransform: transform(ax, ay), visible: true, opacity: 1,
      sort_index: nodes.filter(node => node.parentId === parentId).length, fills: solid('#DB944D'), ...extra});
  };
  add('frame-a', 'page-1', 'Vector tools', 'FRAME', 40, 40, 340, 250, {fills: solid('#303745'), prototypeStartingPoint: {name: 'Vector tools flow'}});
  add('vector-fixture-path', 'frame-a', 'Noisy vector <safe> & فارسی', 'VECTOR', 35, 45, 240, 120, {
    vectorPaths: [{svgPath: 'M 0 0 L 10 1 L 20 -1 L 30 1.5 L 40 0 L 240 0 L 240 120 L 0 120 Z', windingRule: 'NONZERO'}],
    vectorViewWidth: 240, vectorViewHeight: 120,
  });
  add('vector-fixture-sibling', 'frame-a', 'Unrelated geometry', 'RECTANGLE', 260, 185, 45, 40, {fills: solid('#5B9FC9')});
  add('frame-b', 'page-1', 'Unchanged frame', 'FRAME', 430, 40, 200, 180, {fills: solid('#575068')});
  add('vector-other-frame', 'vector-other-page', 'Other page', 'FRAME', 40, 40, 200, 180);
  for (const node of nodes) node.childCount = nodes.filter(child => child.parentId === node.id).length;
  return {schemaVersion: 1, sourceFile: VECTOR_TOOLBELT_FIXTURE_NAME, meta: {file_name: VECTOR_TOOLBELT_FIXTURE_NAME, migration_fixture: VECTOR_TOOLBELT_FIXTURE_MARKER},
    pages: [['page-1', 'Vector tools'], ['vector-other-page', 'Other page']].map(([id, name], sort_index) => ({id, name, sort_index, nodeCount: nodes.filter(node => node.pageId === id).length,
      topLevelIds: nodes.filter(node => node.parentId === id).map(node => node.id), bounds: {x: 0, y: 0, w: 720, h: 520}})),
    nodes, tree: null, imageMap: {}, fontFaceCss: '', installedFontFamilies: ['Arial'], embeddedFontFamilies: []};
}
export function vectorToolbeltFixtureUrl(href, {player = false} = {}) {
  const url = new URL(href); assert.equal(url.protocol, 'http:'); assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Vector fixture must be loopback');
  assert.equal(url.pathname, player ? '/proto/' : '/design/'); assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/vector-toolbelt-fixture.json'].includes(url.searchParams.get('manifest')), 'Vector requires its private manifest');
  for (const key of ['doc', 'branch-id', 'version-id', 'share']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  if (player) { assert.equal(url.searchParams.get('prototype-flow-session'), 'frame-a'); assert.equal(url.searchParams.get('prototype-flow-session-mode'), 'present'); }
  else for (const key of ['prototype-flow-session', 'prototype-flow-session-mode']) assert.equal(url.searchParams.has(key), false);
  return url;
}
export async function assertVectorToolbeltFixture(page, options) {
  assert.ok(process.env.FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'vector-toolbelt', 'Set FIGMIG_EDITOR_VECTOR_TOOLBELT_CAPTURE=1 or FIGMIG_EDITOR_FOCUS_CHECK=vector-toolbelt explicitly');
  const url = vectorToolbeltFixtureUrl(page.url(), options), response = await page.request.get(new URL(url.searchParams.get('manifest'), url).href);
  assert.ok(response.ok()); const fixture = await response.json(); assert.equal(fixture.sourceFile, VECTOR_TOOLBELT_FIXTURE_NAME); assert.equal(fixture.meta?.migration_fixture, VECTOR_TOOLBELT_FIXTURE_MARKER);
  assert.equal(fixture.nodes?.find(node => node.id === 'frame-a')?.prototypeStartingPoint?.name, 'Vector tools flow');
  return {url, fixture};
}
export function vectorToolbeltPresentHref(href, fixture) {
  vectorToolbeltFixtureUrl(href); assert.equal(fixture.meta?.migration_fixture, VECTOR_TOOLBELT_FIXTURE_MARKER);
  const target = prototypePresentFrameHref(href, fixture.nodes.find(node => node.id === 'frame-a')); vectorToolbeltFixtureUrl(target, {player: true}); return target;
}
export function materializeVectorToolbeltNodes(fixture, scene) {
  const nodes = new Map(fixture.nodes.map(node => [node.id, structuredClone(node)]));
  for (const record of scene?.documentState?.updatedNodes || []) { assert.ok(nodes.has(record.id), 'Updated vector record must exist in fixture'); nodes.set(record.id, expandPersistedNodeRecord(record, nodes.get(record.id))); }
  assert.equal(scene?.documentState?.addedNodes?.length || 0, 0, 'Vector edits cannot invent nodes');
  assert.equal(scene?.documentState?.removedNodeIds?.length || 0, 0, 'Vector edits cannot delete nodes');
  return nodes;
}
export function assertVectorToolbeltResult(before, after, kind) {
  assert.equal(after?.type, 'VECTOR'); assert.equal(after.id, before.id); assert.equal(after.parentId, before.parentId); assert.equal(after.pageId, before.pageId); assert.equal(after.name, before.name);
  assert.ok(Array.isArray(after.vectorPaths) && after.vectorPaths.length === 1); assert.notEqual(after.vectorPaths[0].svgPath, before.vectorPaths[0].svgPath, `${kind}: actual editable path must change`);
  assert.match(after.vectorPaths[0].svgPath, /^M\s/); assert.match(after.vectorPaths[0].svgPath, /\bZ\s*$/);
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Number.isFinite(after[key]), `${kind}: finite ${key}`);
  assert.ok(after.width > 0 && after.height > 0); assert.deepEqual(after.fills, before.fills, `${kind}: paint is preserved`);
  for (const transform of [after.localTransform, after.absoluteTransform]) assert.ok(transform && ['m00', 'm01', 'm02', 'm10', 'm11', 'm12'].every(key => Number.isFinite(transform[key])));
}

/** Private, read-only instrumentation. Actual bootstrap normalizers retain the
 * nodes array; syncNodeRecord/history restores mutate it in place. We preserve
 * original this/arguments/return and never edit payloads or issue commands. */
export function installVectorToolbeltObserver({marker, sessionKey, fixtureName}) {
  const allowed = () => {
    const url = new URL(location.href);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && url.pathname === '/design/' && url.searchParams.get('audit') === '1'
      && ['/fixture.json', '/vector-toolbelt-fixture.json'].includes(url.searchParams.get('manifest'))
      && !['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode'].some(key => url.searchParams.has(key))
      && marker === 'editor-vector-toolbelt-v1' && sessionKey === 'figmig:editor-vector-toolbelt-fixture:v1' && fixtureName === 'Vector toolbelt migration fixture'
      && sessionStorage.getItem(sessionKey) === marker;
  };
  if (!allowed() || window.__editorVectorToolbeltFixture) return;
  const initialUrl = new URL(location.href), expectedScope = `${initialUrl.origin}${initialUrl.pathname}?manifest=${initialUrl.searchParams.get('manifest')}`;
  const actor = () => { const value = window.FigmaViewerSessionAccess || {}; return JSON.stringify([value.userId, value.actorId, value.documentId, value.mode, value.canEdit, value.readOnly]); };
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'FigmaViewerApp'); if (originalDescriptor && !originalDescriptor.configurable) return;
  let app = window.FigmaViewerApp, original, wrapped, nodes = null, generation = 0, actorKey = null, disposed = false;
  const attach = value => {
    app = value; if (!value || typeof value.bootstrapViewer !== 'function') return;
    original = value.bootstrapViewer;
    const ownOriginal = original;
    wrapped = function (...args) {
      nodes = null; actorKey = null; generation++;
      const payload = args[0], context = args[1] || {};
      if (allowed() && payload?.sourceFile === fixtureName && payload?.meta?.migration_fixture === marker && Array.isArray(payload.nodes)
        && !context.documentId && !context.doc && context.surface !== 'prototype') nodes = payload.nodes;
      return ownOriginal.apply(this, args);
    };
    value.bootstrapViewer = wrapped;
  };
  Object.defineProperty(window, 'FigmaViewerApp', {configurable: true, enumerable: originalDescriptor?.enumerable ?? true, get: () => app, set: attach}); if (app) attach(app);
  window.__editorVectorToolbeltFixture = Object.freeze({
    read() {
      const url = new URL(location.href), currentScope = `${url.origin}${url.pathname}?manifest=${url.searchParams.get('manifest')}`;
      if (disposed || !allowed() || currentScope !== expectedScope || !nodes) throw Error('Vector observer is outside its captured private fixture');
      const pageId = window.FigmaViewerRuntime?.getStateSnapshot?.().pageId;
      if (!['page-1', 'vector-other-page'].includes(pageId)) throw Error('Vector observer has an unexpected page');
      if (actorKey === null) actorKey = actor(); else if (actorKey !== actor()) throw Error('Vector observer actor or permission changed');
      const ids = new Set(['frame-a', 'frame-b', 'vector-fixture-path', 'vector-fixture-sibling', 'vector-other-frame']);
      if (nodes.length !== ids.size || nodes.some(node => !ids.delete(node.id)) || ids.size) throw Error('Vector observer record identity escaped the fixture');
      return {generation, pageId, nodes: JSON.parse(JSON.stringify(nodes))};
    },
    dispose() {
      if (disposed) return; disposed = true; nodes = null;
      if (app?.bootstrapViewer === wrapped) app.bootstrapViewer = original;
      Object.defineProperty(window, 'FigmaViewerApp', {configurable: true, enumerable: originalDescriptor?.enumerable ?? true, writable: true, value: app});
    },
  });
}
export function vectorToolbeltCaptureError(error, phase) { return `[${String(phase).slice(0, 140)}] ${String(error?.stack || error).slice(0, 5000)}`; }

export async function captureVectorToolbelts({page, checks, shot, expectReact = false}) {
  const {url, fixture} = await assertVectorToolbeltFixture(page), originalUrl = url.href, manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const storage = await page.evaluate(() => ({local: Object.entries(localStorage), session: Object.entries(sessionStorage)}));
  let phase = 'private fixture setup', failure;
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({state: 'hidden', timeout: 45000});
    await page.waitForFunction(() => { const viewport = document.getElementById('viewport'); return !!window.FigmaViewerRuntime && viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling'); }, null, {timeout: 45000});
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
  };
  const capture = async name => {phase = name; await settle(); await shot(name);};
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const live = async () => new Map((await page.evaluate(() => window.__editorVectorToolbeltFixture.read())).nodes.map(node => [node.id, node]));
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(store => Object.keys(store).filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {try {return JSON.parse(store.getItem(key));} catch {return null;}})).filter(value => value?.fileName === name).sort((a,b) => b.updatedAt-a.updatedAt)[0] || null, VECTOR_TOOLBELT_FIXTURE_NAME);
  const durable = async () => materializeVectorToolbeltNodes(fixture, await scene());
  const eventually = async (read, accept, label) => {const deadline = Date.now()+20000;let value;do {value=await read();if(accept(value))return value;await page.waitForTimeout(50);}while(Date.now()<deadline);assert.fail(`${label}: ${JSON.stringify(value instanceof Map?[...value]:value)}`);};
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`), belt = kind => page.locator(`#vector-${kind}-toolbelt-root`);
  const canvasFocus = () => page.locator('.viewer-canvas-focus-target[role="application"]').focus();
  const file = async () => {await page.locator('[data-sidebar-mode="file"]:visible').first().click();await settle();if(await row('frame-a').getAttribute('aria-expanded')!=='true')await row('frame-a').locator('[data-toggle-id]').click();await settle();};
  const select = async id => {await row(id).locator('.layer-name').click();await settle();assert.equal((await state()).selectedId,id);};
  const history = async redo => {await canvasFocus();await page.keyboard.press(`${modifier}+${redo?'Shift+':''}z`);await settle();};
  const launch = async (kind, via='actions') => {
    phase = `launch ${kind} via ${via}`;
    if(via==='vector-menu') {await page.locator('#sidebar-left-rail-main-menu-trigger:visible, #sidebar-menu-trigger:visible').first().click();await page.locator('[data-sidebar-main-menu-action="vector"]').hover();await page.locator('#sidebar-main-submenu').waitFor();await page.locator(`[data-sidebar-main-item-action="vector.${kind}"]`).click();}
    else {await page.locator('#quick-toolbar [data-quick-tool="actions"]').click();const panel=page.locator('#quick-toolbar [data-toolbar-menu="actions"]');await panel.waitFor();await panel.locator('[data-quick-actions-search]').fill(`${kind==='simplify'?'Simplify':'Offset'} vector`);const action=panel.locator(`[data-quick-actions-command="vector.${kind}"]`);await action.waitFor();assert.notEqual(await action.getAttribute('aria-disabled'),'true');await action.click();}
    await belt(kind).waitFor();await settle();
    const input=belt(kind).locator(kind==='simplify'?'[data-vector-simplify-threshold]':'[data-vector-offset-number]');
    await eventually(()=>input.evaluate(node=>node===document.activeElement),Boolean,`${kind} real initial focus`);
    assert.equal(await belt(kind==='simplify'?'offset':'simplify').isHidden(),true);
    if(expectReact)assert.equal(await belt(kind).getAttribute('data-editor-vector-toolbelt'),'react');
  };
  const cancel = async (kind, key=false) => {if(key)await page.keyboard.press('Escape');else await belt(kind).locator(`[data-vector-${kind}-cancel]`).click();await belt(kind).waitFor({state:'hidden'});await settle();};
  const assertUnrelated = (before, after) => {assert.equal(after.size,before.size);for(const [id,record]of before)if(id!=='vector-fixture-path')assert.deepEqual(after.get(id),record,`Vector controls preserve ${id}`);};
  const roundtrip = async kind => {
    const before=await live();await launch(kind,kind==='offset'?'vector-menu':'actions');
    if(kind==='simplify'){await belt(kind).locator('[data-vector-simplify-threshold]').focus();await page.keyboard.press('Home');}
    else {await belt(kind).locator('[data-vector-offset-number]').fill('4');await belt(kind).locator('label[title="Round"]').click();}
    await settle();const preview=await live();assertVectorToolbeltResult(before.get('vector-fixture-path'),preview.get('vector-fixture-path'),kind);assertUnrelated(before,preview);
    await capture(`vector-${kind}-preview`);if(kind==='offset'){await belt(kind).locator('[data-vector-offset-number]').focus();await page.keyboard.press('Enter');}else await belt(kind).locator(`[data-vector-${kind}-confirm]`).click();await belt(kind).waitFor({state:'hidden'});await settle();
    const accepted=await eventually(live,value=>!isDeepStrictEqual(value.get('vector-fixture-path'),before.get('vector-fixture-path')),`${kind} live final record`);
    assert.deepEqual(accepted,preview,'Apply consumes the exact preview');
    await eventually(durable,value=>isDeepStrictEqual(value,accepted),`${kind} observer must match full persisted records`);
    await capture(`vector-${kind}-applied`);
    await history(false);await eventually(live,value=>isDeepStrictEqual(value,before),`${kind} one Undo restores all live records`);await eventually(durable,value=>isDeepStrictEqual(value,before),`${kind} one Undo restores all durable records`);
    await history(true);await eventually(live,value=>isDeepStrictEqual(value,accepted),`${kind} one Redo restores full live result`);await eventually(durable,value=>isDeepStrictEqual(value,accepted),`${kind} one Redo restores full durable result`);
    await page.reload();await settle();await file();await select('vector-fixture-path');assert.deepEqual(await live(),accepted,`${kind} reload proves the observer follows the restored runtime array`);assert.deepEqual(await durable(),accepted);await capture(`vector-${kind}-reloaded`);
    checks.push(`${kind}: real menu/input preview and Apply match full native/durable records, preserve unrelated nodes, and pass exact one Undo/Redo plus reload`);
  };
  try {
    await page.addInitScript(installVectorToolbeltObserver,{marker:VECTOR_TOOLBELT_FIXTURE_MARKER,sessionKey:VECTOR_TOOLBELT_FIXTURE_SESSION,fixtureName:VECTOR_TOOLBELT_FIXTURE_NAME});
    await page.goto(manifestUrl);await page.evaluate(({key,marker})=>{localStorage.clear();sessionStorage.clear();sessionStorage.setItem(key,marker);},{key:VECTOR_TOOLBELT_FIXTURE_SESSION,marker:VECTOR_TOOLBELT_FIXTURE_MARKER});
    const privateUrl=new URL(url);privateUrl.searchParams.delete('restore-local-scene');privateUrl.hash='page=page-1';await page.goto(privateUrl.href);await settle();await file();await select('vector-fixture-path');
    const original=await live();assert.equal(original.size,fixture.nodes.length);assert.equal(original.get('vector-fixture-path').type,'VECTOR');
    await launch('simplify');assert.equal(await belt('simplify').locator('[data-vector-simplify-threshold]').inputValue(),'3');await capture('vector-simplify-initial');
    await page.keyboard.press('Home');await page.keyboard.press('ArrowRight');await settle();assert.equal(await belt('simplify').locator('[data-vector-simplify-threshold]').inputValue(),'-1.9');
    assertVectorToolbeltResult(original.get('vector-fixture-path'),(await live()).get('vector-fixture-path'),'simplify');await cancel('simplify');assert.deepEqual(await live(),original);
    await launch('simplify','vector-menu');await page.keyboard.press('Home');await cancel('simplify',true);assert.deepEqual(await live(),original);
    checks.push('Simplify launches from visible Actions and Vector menu; real range keys change the live path; Cancel and Escape restore every original record');

    await launch('offset');const number=belt('offset').locator('[data-vector-offset-number]');assert.equal(await number.inputValue(),'2');await capture('vector-offset-initial');
    await number.fill('');assert.equal(await number.inputValue(),'');await number.fill('4');await belt('offset').locator('[data-vector-offset-range]').focus();await page.keyboard.press('ArrowRight');await settle();assert.equal(await number.inputValue(),'4.01');
    await belt('offset').locator('label[title="Round"]').click();assert.equal(await belt('offset').locator('input[value="round"]').isChecked(),true);await capture('vector-offset-round');
    await belt('offset').locator('label[title="Square"]').click();assert.equal(await belt('offset').locator('input[value="miter"]').isChecked(),true);await cancel('offset');assert.deepEqual(await live(),original);
    await launch('offset','vector-menu');await number.fill('5');await number.focus();await cancel('offset',true);assert.deepEqual(await live(),original);
    checks.push('Offset retains default2, empty numeric draft, synchronized real number/range edits and Square/Round joins; Cancel/Escape restore complete originals');

    await launch('offset');await number.fill('4');await select('vector-fixture-sibling');await belt('offset').waitFor({state:'hidden'});assert.deepEqual(await live(),original);await capture('vector-outside-selection');
    await select('vector-fixture-path');await launch('simplify');await page.keyboard.press('Home');await page.locator('#quick-toolbar [data-toolbar-mode-option="illustration"]').click();await settle();await belt('simplify').waitFor({state:'hidden'});assert.equal((await state()).activeToolbarMode,'illustration');assert.deepEqual(await live(),original);
    await page.locator('#quick-toolbar [data-toolbar-mode-option="design"]').click();await settle();await file();await select('vector-fixture-path');
    await launch('offset');await number.fill('4');await page.locator('[data-page-id="vector-other-page"]').click();await settle();assert.equal((await state()).pageId,'vector-other-page');await belt('offset').waitFor({state:'hidden'});assert.deepEqual(await live(),original);
    await page.locator('[data-page-id="page-1"]').click();await settle();await file();await select('vector-fixture-path');assert.deepEqual(await live(),original);
    checks.push('Actual outside selection, Draw mode switch and page-away/back cancel only the preview and preserve all records before the new native action');

    if(expectReact){await launch('offset');await number.fill('4');const beforeKeys=await live();await number.focus();await page.keyboard.press('Delete');await page.keyboard.press('Space');await settle();assert.deepEqual(await live(),beforeKeys,'Focused non-mutating input keys cannot delete or pan the document');await cancel('offset');assert.deepEqual(await live(),original);checks.push('React control keyboard ownership isolates Delete/Space from native canvas commands');}
    else checks.push('QUALIFIED: native focused-control Delete/Space isolation is not claimed; React acceptance adds it without mutating this legacy baseline');
    await roundtrip('simplify');await roundtrip('offset');

    phase='source replacement while open';await select('vector-fixture-path');const beforeSource=await live();await launch('offset');await number.fill('4');const preview=await live();await canvasFocus();await page.keyboard.press('ArrowRight');await settle();const afterNudge=await live();
    assert.notDeepEqual(afterNudge.get('vector-fixture-path'),preview.get('vector-fixture-path'),'Real canvas key replaces the source while toolbelt is open');assertUnrelated(preview,afterNudge);
    if(expectReact){await belt('offset').waitFor({state:'hidden'});assert.deepEqual(await live(),afterNudge,'Retired preview never overwrites newer source');await eventually(durable,value=>isDeepStrictEqual(value,afterNudge),'Source replacement persists its own record');checks.push('React source replacement from a real canvas nudge retires preview without stale rollback into the new record');}
    else if(await belt('offset').isVisible()){await capture('vector-native-source-replacement');await cancel('offset');const afterCancel=await live();if(isDeepStrictEqual(afterCancel,beforeSource))checks.push('NATIVE DEFECT OBSERVED: canvas nudge replaces the preview source, but stale Cancel overwrites it with the old original; React must preserve the newer record');else assert.deepEqual(afterCancel,afterNudge,'Native cancellation must either preserve newer source or match the explicitly observed legacy defect');}
    else {assert.deepEqual(await live(),afterNudge);checks.push('Native source replacement already retires its preview without overwriting the new record');}

    phase='prototype absence';await page.goto(vectorToolbeltPresentHref(privateUrl.href,fixture));await settle();await assertVectorToolbeltFixture(page,{player:true});
    await page.waitForFunction(()=>document.querySelector('.app')?.classList.contains('prototype-playback-active'),null,{timeout:45000});
    assert.equal(await page.locator('#editor-vector-toolbelt-root,#vector-simplify-toolbelt-root,#vector-offset-toolbelt-root,[data-editor-vector-toolbelt]').count(),0,'Player has no mounted or detached vector editing UI');
    assert.equal(await page.evaluate(()=>typeof window.__editorVectorToolbeltFixture),'undefined','Private observer never attaches to player');await capture('vector-player-no-editors');checks.push('Native Present URL enters real player playback without any vector toolbelt roots or private editing observer');
  } catch(error) {
    failure=new Error(vectorToolbeltCaptureError(error,phase),{cause:error});console.error('Vector toolbelt capture failure',failure.message);
    try{console.error('Vector bounded evidence',JSON.stringify({phase,url:page.url(),runtime:await state(),live:[...await live()],durable:[...await durable()]}).slice(0,24000));}catch{/* preserve original */}
    try{await shot('vector-toolbelt-failure');}catch{/* preserve original */}
  } finally {
    const failures=[],clean=async(name,run)=>{try{await run();}catch(error){const detail=vectorToolbeltCaptureError(error,name);console.error(detail);failures.push(new Error(detail,{cause:error}));}};
    await clean('cleanup pointer',()=>page.mouse.up());await clean('cleanup inert manifest',()=>page.goto(manifestUrl));
    await clean('cleanup original storage',()=>page.evaluate(({local,session})=>{localStorage.clear();sessionStorage.clear();for(const[key,value]of local)localStorage.setItem(key,value);for(const[key,value]of session)sessionStorage.setItem(key,value);},storage));
    await clean('cleanup original URL',async()=>{await page.goto(originalUrl);await settle();});
    if(failures.length)failure=new AggregateError([failure,...failures].filter(Boolean),[failure,...failures].filter(Boolean).map(value=>value.message).join('\n'));
  }
  if(failure)throw failure;
  checks.push('Private Vector capture restores URL and both storage areas after pagehide persistence; read-only bootstrap instrumentation retires with its exact fixture marker');
}
