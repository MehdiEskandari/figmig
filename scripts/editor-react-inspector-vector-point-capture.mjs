import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {createInspectorPositionFixture, materializeInspectorPositionNodes} from './editor-react-inspector-position-capture.mjs';

export const INSPECTOR_VECTOR_POINT_NAME = 'Inspector vector point migration fixture';
export const INSPECTOR_VECTOR_POINT_MARKER = 'editor-inspector-vector-point-v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const solid = color => [{type: 'SOLID', color, opacity: 1, visible: true}];
const transform = (x, y) => ({m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y});

export function createInspectorVectorPointFixture() {
  const fixture = createInspectorPositionFixture();
  fixture.sourceFile = INSPECTOR_VECTOR_POINT_NAME;
  fixture.meta = {file_name: INSPECTOR_VECTOR_POINT_NAME, migration_fixture: INSPECTOR_VECTOR_POINT_MARKER};
  const add = (id, type, x, y, width, height, extra) => fixture.nodes.push({
    id, name: id, type, kind: type, pageId: 'page-1', parentId: 'position-frame',
    x: x + 30, y: y + 30, width, height, localWidth: width, localHeight: height,
    localTransform: transform(x, y), absoluteTransform: transform(x + 30, y + 30),
    visible: true, opacity: 1, childCount: 0,
    sort_index: fixture.nodes.filter(node => node.parentId === 'position-frame').length,
    fills: [], strokes: solid('#E4A349'), strokeWeight: 3, strokeAlign: 'CENTER', ...extra,
  });
  add('position-vector', 'VECTOR', 40, 225, 190, 45, {
    vectorPaths: [{svgPath: 'M 0 40 C 40 0 100 0 140 40 L 190 45', windingRule: 'NONZERO'}],
    vectorViewWidth: 190, vectorViewHeight: 45,
  });
  add('position-line', 'LINE', 245, 225, 70, 35, {rotation: 0});
  fixture.figmigEditorState = {
    version: 4, updatedAt: 1, fileName: INSPECTOR_VECTOR_POINT_NAME,
    comments: [], rulerGuides: [], documentState: null, pageState: null,
    pendingRealtimeMutations: [], pendingRealtimeNodeIds: [],
    localObjects: [{id: 'position-local-pen', pageId: 'page-1', parentId: 'position-frame',
      kind: 'pen', label: 'Local point path', x: 75, y: 170, width: 140, height: 45,
      points: [{x: 75, y: 195, mirrorMode: 'NONE'}, {x: 145, y: 170, mirrorMode: 'NONE'}, {x: 215, y: 215, mirrorMode: 'NONE'}],
      closed: false, stroke: '#85C899', strokeWeight: 3, strokes: solid('#85C899'),
      fill: 'none', fills: [], opacity: 1, visible: true}],
  };
  for (const node of fixture.nodes) node.childCount = fixture.nodes.filter(child => child.parentId === node.id).length;
  for (const page of fixture.pages) page.nodeCount = fixture.nodes.filter(node => node.pageId === page.id).length;
  return fixture;
}

export function inspectorVectorPointUrl(href) {
  const url = new URL(href);
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');
  assert.equal(url.searchParams.get('audit'), '1');
  assert.ok(['/fixture.json', '/inspector-vector-point-fixture.json'].includes(url.searchParams.get('manifest')));
  for (const key of ['doc', 'branch-id', 'version-id', 'share', 'prototype-flow-session', 'prototype-flow-session-mode']) assert.equal(url.searchParams.has(key), false, `Unexpected ${key}`);
  return url;
}

export async function captureInspectorVectorPoints({page, checks, shot, expectReact = false}) {
  assert.ok(process.env.FIGMIG_EDITOR_INSPECTOR_VECTOR_POINT_CAPTURE === '1' || process.env.FIGMIG_EDITOR_FOCUS_CHECK === 'inspector-vector-point');
  const url = inspectorVectorPointUrl(page.url()), manifestUrl = new URL(url.searchParams.get('manifest'), url).href;
  const response = await page.request.get(manifestUrl); assert.ok(response.ok());
  const fixture = await response.json();
  assert.equal(fixture.sourceFile, INSPECTOR_VECTOR_POINT_NAME);
  assert.equal(fixture.meta?.migration_fixture, INSPECTOR_VECTOR_POINT_MARKER);
  const savedStorage = await page.evaluate(() => ({local: Object.entries(localStorage), session: Object.entries(sessionStorage)}));
  const state = () => page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot());
  const settle = async () => {
    await page.locator('#viewer-loading-skeleton').waitFor({state: 'hidden', timeout: 45000});
    await page.waitForFunction(() => {
      const viewport = document.getElementById('viewport');
      return !!window.FigmaViewerRuntime && viewport && viewport.getAttribute('aria-busy') !== 'true' && !viewport.classList.contains('is-page-switch-settling');
    });
    await page.evaluate(async () => {await document.fonts.ready; await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));});
  };
  const scene = () => page.evaluate(name => [localStorage, sessionStorage].flatMap(store => Object.keys(store)
    .filter(key => key.startsWith('figma-viewer:local-scene:')).map(key => {try {return JSON.parse(store.getItem(key));} catch {return null;}}))
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, INSPECTOR_VECTOR_POINT_NAME);
  const documents = async () => materializeInspectorPositionNodes(fixture, await scene());
  const locals = async () => (await scene())?.localObjects || [];
  const eventually = async (read, accept, label) => {
    const deadline = Date.now() + 15000; let value;
    do {value = await read(); if (accept(value)) return value; await page.waitForTimeout(50);} while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(value instanceof Map ? [...value] : value).slice(0, 5000)}`);
  };
  const root = page.locator('[data-design-section="vectorPath"]');
  const field = property => root.locator(`.design-position-field--${property} input`);
  const row = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const select = async id => {await row(id).locator('.layer-name').click(); await settle();};
  const canvas = page.locator('.viewer-canvas-focus-target[role="application"]');
  const history = async redo => {await canvas.focus(); await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`); await settle();};
  const closeVector = async () => {await page.locator('#quick-toolbar [data-vector-edit-tool="close"]').click(); await settle();};
  const enterVector = async (id, local = false) => {
    await select(local ? `layer-local:${id}` : id);
    await page.locator(`[data-design-action="toggle-${local ? 'local-' : ''}vector-edit-mode"]:visible`).first().click();
    await settle();
  };
  const resumeAfterHistory = async (id, local = false) => {
    // Native history intentionally restores ordinary selection and can retire
    // the point editor. Re-enter through its real UI before the next gesture.
    if (await page.locator('#quick-toolbar-vector-edit-row').isHidden()) await enterVector(id, local);
    await canvas.focus(); await page.keyboard.press('Shift+1'); await settle();
  };
  const point = (id, index, local = false) => page.locator(`.local-object-pen-point-hit[data-${local ? 'local-pen' : 'document-vector'}-point="${id}"][data-${local ? 'local-pen' : 'document-vector'}-point-index="${index}"]`);
  const clickPoint = async (id, index, local = false, multi = false) => {
    await point(id, index, local).click({modifiers: multi ? ['Shift'] : []}); await settle();
    assert.ok((await state()).selectedVectorPointIndices.includes(index));
  };
  const edit = async (property, value) => {
    if (!(await field(property).isVisible())) await root.locator(`.design-position-field--${property} .design-input`).dblclick();
    await field(property).fill(value); await field(property).press('Enter'); await settle();
  };
  let phase = 'setup', failure;
  const capture = async name => {phase = name; await settle(); await shot(name);};
  try {
    await page.goto(manifestUrl); await page.evaluate(() => {localStorage.clear(); sessionStorage.clear();});
    const next = new URL(url); next.searchParams.delete('restore-local-scene'); next.hash = 'page=page-1';
    await page.goto(next.href); await settle();
    if (await row('position-frame').getAttribute('aria-expanded') !== 'true') await row('position-frame').locator('[data-toggle-id]').click();
    await select('position-vector'); await page.locator('[data-design-action="toggle-vector-edit-mode"]:visible').first().click(); await settle();
    if (expectReact) assert.equal(await root.getAttribute('data-inspector-position'), 'react');
    assert.equal(await field('x').inputValue(), ''); assert.equal(await field('x').getAttribute('readonly'), '');
    assert.equal(await field('cornerRadius').inputValue(), '0'); assert.equal(await field('cornerRadius').getAttribute('readonly'), '');
    await capture('vector-points-document-none');
    await root.getByRole('button', {name: 'More actions', exact: true}).click();
    await capture('vector-points-document-more-none'); await page.keyboard.press('Escape');
    checks.push('Document vector mode retains blank readonly coordinates, readonly radius and More with no selected points');

    await clickPoint('position-vector', 0);
    const originalX = await field('x').inputValue(); assert.ok(Number.isFinite(Number(originalX)));
    assert.equal(await field('x').getAttribute('readonly'), null);
    const before = await documents(); await edit('x', String(Number(originalX) + 12));
    const after = await eventually(documents, value => !isDeepStrictEqual(value.get('position-vector'), before.get('position-vector')), 'Document point edit persists its real path');
    await capture('vector-points-document-x');
    await history(false); await eventually(documents, value => isDeepStrictEqual(value, before), 'Document point one Undo restores complete records');
    await history(true); await eventually(documents, value => isDeepStrictEqual(value, after), 'Document point one Redo restores complete records');
    await history(false); await eventually(documents, value => isDeepStrictEqual(value, before), 'Document point cleanup Undo');
    checks.push('Actual document anchor X changes the native path and one Undo/Redo restores complete document records');

    await resumeAfterHistory('position-vector'); await clickPoint('position-vector', 0);
    await root.getByRole('radio', {name: 'Mirror angle', exact: true}).click(); await settle();
    assert.equal(await root.getByRole('radio', {name: 'Mirror angle', exact: true}).getAttribute('aria-checked'), 'true');
    await capture('vector-points-document-mirror');
    await clickPoint('position-vector', 3, false, true);
    await capture('vector-points-document-multiple');
    checks.push('Document point mirroring and actual multi-point selection publish through the native header');
    await closeVector();

    phase = 'local vector entry'; await select('layer-local:position-local-pen');
    if (expectReact) {
      const positionRoot = page.locator('[data-design-section="position"]');
      const positionField = property => positionRoot.locator(`.design-position-field--${property} input`);
      const editPosition = async (property, value) => {await positionField(property).fill(value); await positionField(property).press('Enter'); await settle();};
      const paintedPath = () => page.locator('[data-local-object-id="position-local-pen"] path.local-object-pen-stroke').evaluate(path => {const matrix = path.getScreenCTM(), length = path.getTotalLength(), box = path.getBoundingClientRect(); return {points: [0, .5, 1].map(fraction => {const point = path.getPointAtLength(length * fraction).matrixTransform(matrix); return {x: point.x, y: point.y};}), center: {x: box.x + box.width / 2, y: box.y + box.height / 2}};});
      const paintedPathAngle = async () => {const {points} = await paintedPath(), start = points[0], end = points[2]; return Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;};
      const localBefore = await locals(), documentBefore = await documents();
      const original = localBefore.find(object => object.id === 'position-local-pen'); assert.ok(original);
      const translatedPoints = dx => original.points.map(point => ({...point, x: point.x + dx, ...(point.controlIn ? {controlIn: {...point.controlIn, x: point.controlIn.x + dx}} : {}), ...(point.controlOut ? {controlOut: {...point.controlOut, x: point.controlOut.x + dx}} : {})}));
      assert.equal(await positionField('x').inputValue(), '45');
      await editPosition('x', '55');
      const translated = await eventually(locals, value => value.find(object => object.id === original.id)?.points?.[0]?.x === original.points[0].x + 10, 'Ordinary local Position translates the authoritative path');
      const moved = translated.find(object => object.id === original.id);
      assert.deepEqual(moved.points, translatedPoints(10), 'Ordinary Position translates the complete local path while preserving point metadata');
      assert.equal(await page.evaluate(id => window.FigmaViewerRuntime.getCollaborationNodeRect(id, 'local').x, original.id), 85, 'Rendered local bounds use the translated path, not optional cached x');
      assert.equal(await positionField('x').inputValue(), '55'); assert.deepEqual(await documents(), documentBefore);
      await capture('position-local-path-x');
      await history(false); await eventually(locals, value => isDeepStrictEqual(value, localBefore), 'Local Position one Undo restores complete local records');
      await history(true); await eventually(locals, value => isDeepStrictEqual(value, translated), 'Local Position one Redo restores complete local records');
      await history(false); await eventually(locals, value => isDeepStrictEqual(value, localBefore), 'Local Position cleanup Undo');
      await select('layer-local:position-local-pen'); const originalPaintAngle = await paintedPathAngle(); await editPosition('rotation', '25');
      const rotated = await eventually(locals, value => !isDeepStrictEqual(value.find(object => object.id === original.id), original), 'Ordinary local Rotation changes canonical geometry');
      assert.equal(await positionField('rotation').inputValue(), '25°'); assert.deepEqual(await documents(), documentBefore);
      await capture('position-local-path-rotation');
      const paintedDelta = ((await paintedPathAngle()) - originalPaintAngle + 540) % 360 - 180;
      assert.ok(Math.abs(paintedDelta + 25) < 0.1, `Visible25° must rotate the actual painted path by-25°, observed ${paintedDelta}°`);
      await history(false); await eventually(locals, value => isDeepStrictEqual(value, localBefore), 'Local Rotation one Undo restores complete local records');
      await history(true); await eventually(locals, value => isDeepStrictEqual(value, rotated), 'Local Rotation one Redo restores complete local records');
      await history(false); await eventually(locals, value => isDeepStrictEqual(value, localBefore), 'Local Rotation cleanup Undo');
      await select('layer-local:position-local-pen');
      checks.push('Ordinary local Position translates the full parent-relative path and rotates it with exact local Undo/Redo while preserving document records');
      for (const [label, suffix, transform] of [
        ['Rotate 90˚ right', 'quarter-turn', (point, center) => ({x: center.x - (point.y - center.y), y: center.y + (point.x - center.x)})],
        ['Flip horizontal', 'flip-horizontal', (point, center) => ({x: 2 * center.x - point.x, y: point.y})],
        ['Flip vertical', 'flip-vertical', (point, center) => ({x: point.x, y: 2 * center.y - point.y})],
      ]) {
        phase = `Local path ${label}`; const beforeRecords = await locals(), beforeInk = await paintedPath();
        await positionRoot.getByTitle(label, {exact: true}).click(); await settle();
        const afterRecords = await eventually(locals, value => !isDeepStrictEqual(value, beforeRecords), `${label} changes actual local records`);
        await capture(`position-local-path-${suffix}`); const afterInk = await paintedPath();
        beforeInk.points.forEach((point, index) => {const expected = transform(point, beforeInk.center), actual = afterInk.points[index]; assert.ok(Math.hypot(actual.x - expected.x, actual.y - expected.y) < .1, `${label} transforms painted sample ${index}: ${JSON.stringify({actual, expected})}`);});
        assert.deepEqual(await documents(), documentBefore);
        await history(false); await eventually(locals, value => isDeepStrictEqual(value, beforeRecords), `${label} one Undo restores complete local records`);
        await history(true); await eventually(locals, value => isDeepStrictEqual(value, afterRecords), `${label} one Redo restores complete local records`);
        await history(false); await eventually(locals, value => isDeepStrictEqual(value, beforeRecords), `${label} cleanup Undo`);
        await select('layer-local:position-local-pen');
      }
      checks.push('Local Pen quarter-turn and both Flip controls transform the actual painted path with exact native Undo/Redo');
      await row('position-a').locator('.layer-name').click({modifiers: [modifier]}); await settle();
      assert.equal(await positionField('x').inputValue(), 'Mixed');
      const both = async () => ({documents: await documents(), locals: await locals()});
      const mixedBefore = await both(); await editPosition('x', '80');
      const mixedAfter = await eventually(both, value => value.documents.get('position-a').x === 110 && value.locals.find(object => object.id === original.id)?.points?.[0]?.x === 110, 'Mixed document/local Position applies the same parent-relative X to both owners');
      assert.equal(await positionField('x').inputValue(), '80');
      assert.deepEqual(mixedAfter.locals.find(object => object.id === original.id).points, translatedPoints(35), 'Mixed Position preserves the same complete local path metadata');
      assert.equal(await page.evaluate(id => window.FigmaViewerRuntime.getCollaborationNodeRect(id, 'local').x, original.id), 110);
      await capture('position-mixed-document-local-x');
      await history(false); await eventually(both, value => isDeepStrictEqual(value, mixedBefore), 'Mixed Position one Undo atomically restores document and local records');
      await history(true); await eventually(both, value => isDeepStrictEqual(value, mixedAfter), 'Mixed Position one Redo atomically restores both accepted owners');
      await history(false); await eventually(both, value => isDeepStrictEqual(value, mixedBefore), 'Mixed Position cleanup Undo');
      await select('layer-local:position-local-pen');
      checks.push('Mixed document/local Position publishes common X and restores both complete record domains in one Undo/Redo');
    }
    await page.locator('[data-design-action="toggle-local-vector-edit-mode"]:visible').first().click(); await settle();
    assert.equal((await state()).activeLocalObjectId, 'position-local-pen');
    await capture('vector-points-local-none');
    await resumeAfterHistory('position-local-pen', true); await clickPoint('position-local-pen', 0, true);
    assert.equal(await field('x').inputValue(), '45'); assert.equal(await field('y').inputValue(), '165');
    await edit('x', '55');
    const localAfterX = await eventually(locals, value => value.find(object => object.id === 'position-local-pen')?.points?.[0]?.x === 85, 'Local point native parent offset');
    await capture('vector-points-local-x');
    const docAfterLocalX = await documents();
    await clickPoint('position-local-pen', 0, true);
    await edit('cornerRadius', '8');
    const localAfterRadius = await eventually(locals, value => value.find(object => object.id === 'position-local-pen')?.points?.[0]?.cornerRadius === 8, 'Local point radius persists');
    if (expectReact) {
      assert.equal(await field('cornerRadius').inputValue(), '8', 'React radius input reflects the committed native point');
      assert.equal((await root.locator('.design-position-field--cornerRadius strong').textContent()).trim(), '8', 'Resting radius label reflects the same committed native point');
    }
    await capture('vector-points-local-radius');
    assert.deepEqual(await documents(), docAfterLocalX);
    await history(false); await eventually(locals, value => isDeepStrictEqual(value, localAfterX), 'Local radius one Undo restores complete local records');
    await history(true); await eventually(locals, value => isDeepStrictEqual(value, localAfterRadius), 'Local radius one Redo restores complete local records');
    checks.push('Local point coordinates retain parent offsets; radius changes only local records with exact one Undo/Redo');
    await resumeAfterHistory('position-local-pen', true); await clickPoint('position-local-pen', 0, true);
    await root.getByRole('radio', {name: 'Mirror angle and length', exact: true}).click(); await settle();
    await eventually(locals, value => value.find(object => object.id === 'position-local-pen')?.points?.[0]?.mirrorMode === 'ANGLE_AND_LENGTH', 'Local point mirror persistence');
    await capture('vector-points-local-mirror');
    await root.getByRole('button', {name: 'Done editing path', exact: true}).click(); await settle();
    assert.equal(await page.locator('#quick-toolbar-vector-edit-row').isVisible(), false);
    checks.push('Local mirror writes the selected point and the real Done control exits point editing');

    phase = 'native line point header'; await select('position-line');
    await canvas.focus(); await page.keyboard.press('Enter'); await settle();
    await clickPoint('position-line', 0); await capture('vector-points-native-line');
    assert.equal(await field('cornerRadius').getAttribute('readonly'), '');
    await closeVector();
    checks.push('A native Line reaches the same point header with readonly document radius');

    phase = 'active pen draft'; await canvas.focus(); await page.keyboard.press('Escape'); await page.keyboard.press('p');
    const bounds = await page.locator('#viewport').boundingBox(); assert.ok(bounds);
    await page.mouse.click(bounds.x + bounds.width * .4, bounds.y + bounds.height * .76);
    await page.mouse.click(bounds.x + bounds.width * .55, bounds.y + bounds.height * .82); await settle();
    await capture('vector-points-pen-draft');
    const draftState = await state(), draftX = await field('x').inputValue();
    assert.ok(draftX !== '' && Number.isFinite(Number(draftX)));
    const draftRect = () => page.evaluate(id => window.FigmaViewerRuntime.getCollaborationNodeRect(id, 'local'), draftState.activeLocalObjectId);
    const draftBefore = await draftRect(); assert.ok(draftBefore && draftBefore.width > 0);
    assert.deepEqual(draftState.selectedVectorPointIndices, []);
    console.log('Native active pen point ingress', JSON.stringify({state: draftState, fields: await root.locator('input').evaluateAll(inputs => inputs.map(input => ({label: input.getAttribute('aria-label'), value: input.value, readOnly: input.readOnly, disabled: input.disabled})))}));
    await edit('x', String(Number(draftX) + 20));
    await capture('vector-points-pen-draft-x');
    const draftAfter = await draftRect();
    if (expectReact) {
      assert.equal(await field('x').inputValue(), String(Number(draftX) + 20), 'Typed draft point input must represent an accepted native write');
      assert.notDeepEqual(draftAfter, draftBefore, 'Active draft input must actually change its canonical local geometry');
    } else {
      assert.equal(await field('x').inputValue(), draftX);
      assert.deepEqual(draftAfter, draftBefore);
      checks.push('NATIVE-UNAVAILABLE: active Pen displays editable last-point coordinates but X+20/Enter reverts without a geometry change; selected point indices are empty');
    }
    console.log('Active pen canonical geometry', JSON.stringify({before: draftBefore, after: draftAfter}));
    console.log('Native active pen point after numeric input', JSON.stringify({state: await state(), fields: await root.locator('input').evaluateAll(inputs => inputs.map(input => ({label: input.getAttribute('aria-label'), value: input.value, readOnly: input.readOnly, disabled: input.disabled}))), local: await locals()}));
    await page.keyboard.press('Escape'); await canvas.focus(); await page.keyboard.press('Escape'); await settle();
    checks.push(expectReact ? 'Real Pen drawing with no selected point indices accepts X+20 in both the typed header and canonical native draft geometry' : 'Real Pen drawing reaches the active draft point header; numeric ingress and native selected-point indices are captured for separate qualification');
  } catch (error) {
    failure = new Error(`[${phase}] ${String(error?.stack || error).slice(0, 5000)}`, {cause: error});
    console.error(failure.message);
    try {console.error('Vector point evidence', JSON.stringify({state: await state(), scene: await scene(), fields: await root.locator('input').evaluateAll(inputs => inputs.map(input => ({value: input.value, readOnly: input.readOnly, disabled: input.disabled, html: input.outerHTML})))}).slice(0, 10000)); await shot('vector-points-failure');} catch {}
  } finally {
    const errors = [];
    for (const [name, run] of [
      ['pointer release', () => page.mouse.up()], ['inert manifest', () => page.goto(manifestUrl)],
      ['storage restore', () => page.evaluate(({local, session}) => {localStorage.clear(); sessionStorage.clear(); for (const [key, value] of local) localStorage.setItem(key, value); for (const [key, value] of session) sessionStorage.setItem(key, value);}, savedStorage)],
      ['URL restore', async () => {await page.goto(url.href); await settle();}],
    ]) {try {await run();} catch (error) {errors.push(new Error(`${name}: ${error.message}`, {cause: error}));}}
    if (errors.length) failure = new AggregateError([failure, ...errors].filter(Boolean), 'Vector point capture cleanup failed');
  }
  if (failure) throw failure;
  checks.push('Private vector-point capture restores URL/storage and uses actual UI gestures without engine command injection');
}
