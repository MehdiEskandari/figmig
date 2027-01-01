import assert from 'node:assert/strict';
import { createInspectorFillFixture, materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';
import { materializeFillDefinitionState } from './editor-react-inspector-fill-definition-capture.mjs';
import { paintColorVariableId } from '../apps/viewer_app/data/paint-variable-bindings.js';

const NAME = 'Inspector Stroke React fixture';
const MARKER = 'editor-inspector-stroke-v1';
const SESSION = 'figmig:editor-inspector-stroke-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const paint = () => ({ type: 'SOLID', color: '#123456', opacity: 1, visible: true, blendMode: 'NORMAL' });

export function createInspectorStrokeFixture() {
  const fixture = createInspectorFillFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState.fileName = NAME;
  for (const node of fixture.nodes.filter(node => ['fill-solid', 'fill-stack', 'fill-other'].includes(node.id))) {
    Object.assign(node, { strokes: [paint()], strokeWeight: 2, strokeAlign: 'CENTER',
      strokeJoin: 'MITER', strokeType: 'BASIC', strokeStyleMode: 'SOLID' });
  }
  const local = fixture.figmigEditorState.localObjects[0];
  Object.assign(local, { strokes: [paint()], stroke: '#123456', strokeWeight: 2, strokeAlign: 'CENTER' });
  fixture.nodes.find(node => node.id === 'fill-stack').strokes = [paint(), { ...paint(), color: '#AA3377' }, { ...paint(), color: '#4477AA' }];
  const bound = fixture.nodes.find(node => node.id === 'fill-gradient');
  Object.assign(bound, { strokes: [paint()], strokeWeight: 1, strokeSideMode: 'CUSTOM',
    strokeTopWeight: 1, strokeRightWeight: 1, strokeBottomWeight: 1, strokeLeftWeight: 1,
    variableBindings: ['TOP', 'RIGHT', 'BOTTOM', 'LEFT'].map(side => ({ field: `BORDER_${side}_WEIGHT`,
      value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'stroke-weight-alias' } })) });
  fixture.nodes.find(node => node.id === 'fill-frame').variableModeBySet = [{ setId: 'stroke-sizing', modeId: 'thick' }];
  fixture.variableCollections = [{ id: 'stroke-sizing', name: 'Stroke fixture sizing', defaultModeId: 'thin',
    modes: [{ id: 'thin', name: 'Thin' }, { id: 'thick', name: 'Thick' }] }];
  fixture.variables = [{ id: 'stroke-weight-value', collectionId: 'stroke-sizing', name: 'Stroke/Value', resolvedType: 'FLOAT',
    values: [{ modeId: 'thin', value: { numberValue: 2 } }, { modeId: 'thick', value: { numberValue: 4 } }] },
  { id: 'stroke-weight-alias', collectionId: 'stroke-sizing', name: 'Stroke/Alias', resolvedType: 'FLOAT',
    values: ['thin', 'thick'].map(modeId => ({ modeId, value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'stroke-weight-value' } })) }];
  fixture.nodes.find(node => node.id === 'fill-other').locked = true;
  const line = { ...structuredClone(fixture.nodes.find(node => node.id === 'fill-solid')), id: 'local-node-stroke-line', name: 'Stroke native line',
    type: 'LINE', kind: 'LINE', nativeToolKind: 'line', sort_index: 6, childCount: 0, x: 415, y: 345,
    width: 120, height: 0, localWidth: 120, localHeight: 0, vectorViewWidth: 120, vectorViewHeight: 0,
    fills: [], localLineStartX: 0, localLineStartY: 0, localLineEndX: 120, localLineEndY: 0,
    strokeStartCap: 'NONE', strokeEndCap: 'NONE', strokeCap: 'NONE',
    localTransform: { m00: 1, m01: 0, m02: 385, m10: 0, m11: 1, m12: 315 },
    absoluteTransform: { m00: 1, m01: 0, m02: 415, m10: 0, m11: 1, m12: 345 } };
  fixture.nodes.push(line);fixture.nodes.find(node => node.id === 'fill-frame').childCount += 1;
  fixture.pages[0].nodeCount = fixture.nodes.length;
  return fixture;
}

/** Actual private browser ingress, no debug mutation/selection shortcuts. Only
 * public Layers, Inspector, keyboard and persisted complete records are used. */
export async function checkInspectorStroke({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const response = await page.request.get(new URL('/fixture.json', url).href), fixture = await response.json();
  assert.equal(fixture.meta.migration_fixture, MARKER);assert.equal(fixture.meta.file_name, NAME);
  const warnings = [], captures = [];
  const onConsole = message => { if (message.type() === 'warning' && /Stroke|strokes|Paint interaction/.test(message.text())) warnings.push(message.text()); };
  page.on('console', onConsole);
  let phase = 'bootstrap';
  const settle = async () => {
    await page.waitForFunction(() => document.body.classList.contains('viewer-ready') && window.FigmaViewerRuntime
      && !document.getElementById('viewport')?.classList.contains('is-page-switch-settling'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
  const layer = id => page.locator(`#sidebar-panel .layer-row[data-node-id="${id}"]`);
  const section = page.locator('#inspector-body [data-inspector-stroke="true"]');
  const weight = () => section.getByRole('textbox', { name: 'Stroke weight', exact: true });
  const choose = async (root, label, option) => {
    await root.getByRole('combobox', { name: label, exact: true }).click();
    await page.getByRole('menuitemradio', { name: option, exact: true }).click();await settle();
  };
  const select = async (id, additive = false) => {
    await layer(id).locator('.layer-name').click({ modifiers: additive ? [modifier] : [] });await settle();
    await section.waitFor({ state: 'visible' });
  };
  const scene = () => page.evaluate(name => Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
    .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
    .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME);
  const records = async () => materializeInspectorFillRecords(fixture, await scene());
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle();
  };
  const capture = async name => {
    phase = name;await settle();captures.push({ name, records: await records(), state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()) });
    await shot(name);
  };
  const roundTrip = async (name, invoke, accept) => {
    phase = name;const before = await records();await invoke();await settle();const after = await records();accept(after);
    await capture(name);await history(false);assert.deepEqual(await records(), before, `${name}: complete Undo`);
    await history(true);assert.deepEqual(await records(), after, `${name}: complete Redo`);
  };
  try {
    await page.evaluate(key => sessionStorage.setItem(key, '1'), SESSION);
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();
    const parent = layer('fill-frame');
    if (await parent.getAttribute('aria-expanded') !== 'true') await parent.locator('[data-toggle-id]').click();
    await select('fill-solid');
    assert.equal(await section.count(), 1);assert.equal(await section.locator('[data-layer-collection="strokes"]').count(), 0);
    assert.equal(await section.locator('[data-inspector-fill-row="strokes"]').count(), 1);
    assert.equal(await weight().inputValue(), '2');await capture('stroke-document');
    checks.push('Actual Stroke route mounts one retained React section and shared paint row without a legacy editable row');
    await roundTrip('stroke-document-weight', async () => { await weight().fill('3+4.5');await weight().press('Enter'); },
      value => assert.equal(value.documents.get('fill-solid').strokeWeight, 7.5));
    checks.push('Document Stroke expression writes through the native complete record and one Undo/Redo');
    await weight().fill('8');await weight().press('Enter');await settle();
    await section.locator('[data-inspector-fill-action="open-editor"]').first().click();
    const immediatePicker = page.locator('[data-paint-host-surface="main"] [data-paint-editor-root="true"]');
    await immediatePicker.waitFor();await immediatePicker.getByRole('button', { name: 'Close', exact: true }).click();
    await roundTrip('stroke-paint-after-geometry', async () => {
      const hex = section.locator('[data-inspector-fill-field="hex"]').first();await hex.fill('AA3366');await hex.press('Enter');
    }, value => assert.ok(/170.*51.*102|AA3366/i.test(String(value.documents.get('fill-solid').strokes[0].color))));
    checks.push('Geometry ACK republishes the paint lease: the next swatch and hex gesture work directly without selection or history navigation');
    const beforeCancel = await records();await weight().fill('12');await weight().press('ArrowUp');await weight().press('Escape');
    await settle();assert.deepEqual(await records(), beforeCancel);await capture('stroke-scalar-cancel');
    checks.push('Actual numeric arrow preview followed by Escape restores the full native records');
    await select('layer-local:fill-local');
    await roundTrip('stroke-local-weight', async () => { await weight().fill('4.25');await weight().press('Enter'); },
      value => assert.equal(value.locals.find(node => node.id === 'fill-local').strokeWeight, 4.25));
    await select('fill-solid');await select('layer-local:fill-local', true);
    await roundTrip('stroke-mixed-weight', async () => { await weight().fill('9');await weight().press('Enter'); }, value => {
      assert.equal(value.documents.get('fill-solid').strokeWeight, 9);assert.equal(value.locals.find(node => node.id === 'fill-local').strokeWeight, 9);
    });
    checks.push('Local and additive mixed weight preserve complete records with one native Undo/Redo each');
    await select('fill-empty');
    await roundTrip('stroke-first-add', () => section.getByRole('button', { name: 'Add stroke', exact: true }).click(), value => {
      const node = value.documents.get('fill-empty');assert.equal(node.strokeWeight, 1);assert.equal(node.strokes.length, 1);
      assert.equal(node.strokes[0].color, 'rgba(0,0,0,1)');
    });
    checks.push('First Stroke Add authors the actual black paint and minimum weight with complete Undo/Redo');
    await select('fill-solid');await section.getByRole('button', { name: 'Stroke settings', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Stroke settings', exact: true });await dialog.waitFor();
    await roundTrip('stroke-dynamic-settings', async () => { await dialog.getByRole('combobox', { name: 'Stroke Type', exact: true }).click();await page.getByRole('menuitemradio', { name: 'Dynamic', exact: true }).click(); },
      value => assert.equal(value.documents.get('fill-solid').strokeType, 'DYNAMIC'));
    // History changes selection ownership; reopen through the actual trigger.
    if (!await dialog.isVisible()) await section.getByRole('button', { name: 'Stroke settings', exact: true }).click();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();await dialog.waitFor({ state: 'hidden' });
    await section.locator('[data-inspector-fill-action="open-editor"]').first().click();
    const picker = page.locator('[data-paint-host-surface="main"] [data-paint-editor-root="true"]');await picker.waitFor();
    assert.equal(await page.locator('[data-color-picker-popover^="strokes-"]').count(), 0);await capture('stroke-shared-picker');
    await picker.getByRole('button', { name: 'Close', exact: true }).click();
    checks.push('Settings uses the captured native Stroke commands; Stroke paint opens the single shared React picker');
    await select('fill-solid');
    const beforeRepeated = await records(), carrier = await weight().elementHandle();assert.ok(carrier);
    await weight().fill('10.25');await weight().press('Enter');await settle();const firstRepeated = await records();
    assert.equal(firstRepeated.documents.get('fill-solid').strokeWeight, 10.25);
    await weight().fill('11.5');await weight().press('Enter');await settle();const secondRepeated = await records();
    assert.equal(secondRepeated.documents.get('fill-solid').strokeWeight, 11.5, 'second Enter without leaving the retained input');
    assert.equal(await carrier.evaluate(input => input === document.activeElement), true);
    await capture('stroke-repeated-enter');await history(false);assert.deepEqual(await records(), firstRepeated);
    await history(false);assert.deepEqual(await records(), beforeRepeated);await history(true);assert.deepEqual(await records(), firstRepeated);
    await history(true);assert.deepEqual(await records(), secondRepeated);
    checks.push('Repeated Enter keeps the same focused field and native Undo/Redo retains each completed scalar edit');
    await roundTrip('stroke-pointer-weight', async () => {
      const box = await section.locator('[data-inspector-stroke-field="strokeWeight"] > span').boundingBox();assert.ok(box);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2, { steps: 5 });await page.mouse.up();
    }, value => assert.ok(value.documents.get('fill-solid').strokeWeight > 9));
    const beforeScrubCancel = await records(), scrubBox = await section.locator('[data-inspector-stroke-field="strokeWeight"] > span').boundingBox();assert.ok(scrubBox);
    await page.mouse.move(scrubBox.x + scrubBox.width / 2, scrubBox.y + scrubBox.height / 2);await page.mouse.down();
    await page.mouse.move(scrubBox.x + scrubBox.width / 2 + 24, scrubBox.y + scrubBox.height / 2, { steps: 4 });
    await page.keyboard.press('Escape');await page.mouse.up();await settle();assert.deepEqual(await records(), beforeScrubCancel);
    await capture('stroke-pointer-cancel');checks.push('Actual pointer scrubbing commits one complete native action and Escape restores its own full gesture');
    await select('fill-stack');
    assert.deepEqual(await section.locator('[data-inspector-fill-field="hex"]').evaluateAll(inputs => inputs.map(input => input.value)), ['123456', 'AA3377', '4477AA']);
    await roundTrip('stroke-forward-stack-visibility', () => section.locator('[data-inspector-fill-action="toggle-visibility"]').nth(1).click(),
      value => { const rows = value.documents.get('fill-stack').strokes;assert.equal(rows[1].visible, false);assert.equal(rows[0].visible, true);assert.equal(rows[2].visible, true); });
    checks.push('Forward Stroke paint order retains exact decoded indices and visibility affects only the captured middle paint');
    await select('fill-gradient');
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) assert.equal(await section.getByRole('textbox', { name: `${side} stroke weight`, exact: true }).inputValue(), '4');
    await roundTrip('stroke-bound-top-weight', async () => {
      const top = section.getByRole('textbox', { name: 'Top stroke weight', exact: true });await top.fill('6');await top.press('Enter');
    }, value => { const node = value.documents.get('fill-gradient');assert.equal(node.strokeTopWeight, 6);
      assert.deepEqual(node.variableBindings.map(binding => binding.field), ['BORDER_RIGHT_WEIGHT', 'BORDER_BOTTOM_WEIGHT', 'BORDER_LEFT_WEIGHT']); });
    checks.push('Captured inherited alias modes supply individual weights; a direct Top edit detaches only its owned binding with full Undo/Redo');
    await roundTrip('stroke-bound-side-preset', async () => {
      await section.getByRole('button', { name: 'Individual strokes', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Right', exact: true }).click();
    }, value => { const node = value.documents.get('fill-gradient');assert.equal(node.strokeSideMode, 'RIGHT');
      assert.deepEqual([node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight], [0, 6, 0, 0]);
      assert.deepEqual(node.variableBindings.map(binding => binding.field), ['BORDER_RIGHT_WEIGHT']); });
    await roundTrip('stroke-bound-custom-preset', async () => {
      await section.getByRole('button', { name: 'Individual strokes', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Custom', exact: true }).click();
    }, value => { const node = value.documents.get('fill-gradient');assert.equal(node.strokeSideMode, 'CUSTOM');
      assert.deepEqual([node.strokeTopWeight, node.strokeRightWeight, node.strokeBottomWeight, node.strokeLeftWeight], [0, 4, 0, 0]); });
    assert.equal(await section.getByRole('textbox', { name: 'Right stroke weight', exact: true }).inputValue(), '4');
    checks.push('Side presets preserve the native first-visible-side seed and selected side binding; Custom rematerializes its inherited alias value through complete history');
    await select('local-node-stroke-line');
    await roundTrip('stroke-native-endpoint', () => choose(section, 'End point', 'Triangle arrow'), value => {
      const line = value.documents.get('local-node-stroke-line');assert.equal(line.strokeEndCap, 'ARROW_EQUILATERAL');
      assert.ok(line.strokeVectorPaths?.length, 'actual native geometry produces complete endpoint paths');
    });
    await roundTrip('stroke-native-endpoint-swap', () => section.getByRole('button', { name: 'Swap start and end points', exact: true }).click(), value => {
      const line = value.documents.get('local-node-stroke-line');assert.equal(line.strokeStartCap, 'ARROW_EQUILATERAL');assert.equal(line.strokeEndCap, 'NONE');
      assert.ok(line.strokeVectorPaths?.length);
    });
    checks.push('Native Line endpoint and swap commands install actual generated vector paths with complete Undo/Redo');
    const openSettings = async () => { if (!await dialog.isVisible()) await section.getByRole('button', { name: 'Stroke settings', exact: true }).click();await dialog.waitFor(); };
    await roundTrip('stroke-brush-settings', async () => { await openSettings();await choose(dialog, 'Stroke Type', 'Brush'); },
      value => assert.equal(value.documents.get('local-node-stroke-line').strokeType, 'BRUSH'));
    await roundTrip('stroke-scatter-preset', async () => { await openSettings();await choose(dialog, 'Brush', 'Bubblegum'); }, value => {
      const line = value.documents.get('local-node-stroke-line');assert.equal(line.strokeBrush, 'Bubblegum');assert.equal(line.strokeBrushRotation, 45);
    });
    await roundTrip('stroke-scatter-field', async () => { await openSettings();const gap = dialog.getByRole('textbox', { name: 'Gap', exact: true });await gap.fill('42');await gap.press('Enter'); },
      value => assert.equal(value.documents.get('local-node-stroke-line').strokeBrushGap, 42));
    await openSettings();await dialog.locator('.design-stroke-brush-sample').waitFor();
    await page.waitForFunction(() => { const image = document.querySelector('[data-inspector-stroke-settings="true"] .design-stroke-brush-sample');return image?.complete && image.naturalWidth > 0; });
    checks.push('Brush mode, actual scatter preset and live Gap edit retain complete native records across Undo/Redo');
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await select('fill-other');const beforeLocked = await records();
    assert.equal(await weight().getAttribute('readonly'), '');assert.equal(await section.getByRole('button', { name: 'Add stroke fill', exact: true }).isEnabled(), false);
    await capture('stroke-locked');assert.deepEqual(await records(), beforeLocked);checks.push('Locked native selection remains inspectable without authoring or exposing an enabled Stroke write');
    const beforeReload = await records();await page.reload();await settle();
    assert.deepEqual(await records(), beforeReload);await select('local-node-stroke-line');
    assert.equal(await weight().inputValue(), String(beforeReload.documents.get('local-node-stroke-line').strokeWeight));
    await capture('stroke-cold-reload');checks.push('A cold page reload restores the complete authored Stroke records through native persistence');
    phase = 'stroke-pen-create';
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press('Shift+1');await settle();await page.keyboard.press('p');await settle();
    assert.equal((await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot())).activeTool, 'pen');
    const penPoint = async (x, y) => {
      const point = await page.evaluate(({ x, y }) => {
        const point = window.FigmaViewerRuntime.clientPointFromWorld(x, y);
        const rect = window.FigmaViewerRuntime.getCanvasClientRect(), px = point.clientX ?? point.x, py = point.clientY ?? point.y;
        if (![px, py].every(Number.isFinite) || px <= rect.left || px >= rect.right || py <= rect.top || py >= rect.bottom) throw Error('Private Pen gesture must stay inside the canvas');
        return { x: px, y: py };
      }, { x, y });
      await page.mouse.click(point.x, point.y);await settle();
    };
    await penPoint(590, 365);await penPoint(640, 390);await section.waitFor();
    const penId = (await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot())).activeLocalObjectId;assert.ok(penId);
    await weight().fill('7.25');await weight().press('Enter');await settle();
    assert.equal((await records()).locals.find(node => node.id === penId)?.strokeWeight, 7.25);
    await choose(section, 'End point', 'Triangle arrow');
    await section.getByRole('button', { name: 'Stroke settings', exact: true }).click();await dialog.waitFor();
    await choose(dialog, 'Style', 'Dashed');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();await dialog.waitFor({ state: 'hidden' });
    await capture('stroke-pen-geometry-settings');
    const penHex = section.locator('[data-inspector-fill-field="hex"]').first();
    await penHex.fill('3B8FBC');await penHex.press('Enter');await settle();
    const draftStroke = page.locator('[data-local-draft-slot="true"] .local-draft-pen-stroke--pen');
    await draftStroke.waitFor();
    assert.equal(await draftStroke.evaluate(path => getComputedStyle(path).stroke), 'rgb(59, 143, 188)', 'Active Pen preview must consume the acknowledged Stroke row color');
    assert.equal(await draftStroke.evaluate(path => getComputedStyle(path).strokeWidth), '7.25px');
    await capture('stroke-pen-paint-preview');
    const complete = async () => materializeFillDefinitionState(fixture, await scene(), await records());
    const createPenDefinition = async (kind, hex, name) => {
      phase = `stroke-pen-${kind}-definition`;
      const before = await complete();
      await section.locator('[data-inspector-fill-action="open-editor"]').first().click();await picker.waitFor();
      await picker.getByRole('button', { name: 'New style or variable', exact: true }).click();
      const form = page.locator('[data-paint-nested-definition="true"]');await form.waitFor();
      await form.getByRole('tab', { name: kind === 'style' ? 'Style' : 'Variable', exact: true }).click();
      await form.locator(kind === 'style' ? '.design-style-variable-create-paint-swatch' : '.design-style-variable-create-direct > button').first().click();
      const custom = page.locator('[data-paint-definition-custom-host="true"] > [data-paint-host-surface="main"] > [data-paint-editor-root="true"]');
      await custom.waitFor();const customHex = custom.locator('[data-paint-editor-field="hex"]');
      await customHex.fill(hex);await customHex.press('Enter');await settle();
      assert.deepEqual(await complete(), before, 'Pen definition Custom color stays private before Create');
      await capture(`stroke-pen-${kind}-private`);
      await custom.getByRole('button', { name: 'Close', exact: true }).click();await custom.waitFor({ state: 'hidden' });
      await form.getByRole('textbox', { name: 'Name', exact: true }).fill(name);await page.keyboard.press('Enter');
      await form.waitFor({ state: 'hidden' });await settle();
      const after = await complete(), pen = after.locals.find(node => node.id === penId);assert.ok(pen);
      const allowed = new Set(['strokes', 'strokeStyleRef', 'strokeStyleName']);
      const unowned = record => Object.fromEntries(Object.entries(record).filter(([field]) => !allowed.has(field)));
      for (const original of before.locals) assert.deepEqual(original.id === penId ? unowned(pen) : after.locals.find(node => node.id === original.id),
        original.id === penId ? unowned(original) : original, 'Definition changes only the captured Pen Stroke fields');
      for (const [id, original] of before.documents) assert.deepEqual(after.documents.get(id), original, 'Definition leaves every existing document record intact');
      if (kind === 'style') {
        const styles = [...after.documents.values()].filter(node => !before.documents.has(node.id));assert.equal(styles.length, 1);
        const style = styles[0];assert.equal(style.styleType, 'FILL');assert.equal(style.name, name);
        assert.deepEqual(pen.strokes, style.fills);assert.deepEqual(pen.strokeStyleRef, { nodeId: style.id, assetId: style.id });
        assert.equal(pen.strokeStyleName, name);assert.deepEqual(after.definitions, before.definitions);
      } else {
        assert.equal(after.documents.size, before.documents.size);
        const added = after.definitions.variables.filter(variable => !before.definitions.variables.some(original => original.id === variable.id));
        assert.equal(added.length, 1);assert.equal(added[0].resolvedType, 'COLOR');assert.equal(added[0].name, name);
        assert.equal(paintColorVariableId(pen.strokes[0]), added[0].id);
        for (const original of before.definitions.variables) assert.deepEqual(after.definitions.variables.find(variable => variable.id === original.id), original);
      }
      if (await picker.isVisible()) await picker.getByRole('button', { name: 'Close', exact: true }).click();
      const rgb = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16));
      assert.equal(await draftStroke.evaluate(path => getComputedStyle(path).stroke), `rgb(${rgb.join(', ')})`, 'Definition ACK updates the same actual Pen preview');
      await capture(`stroke-pen-${kind}-created`);
      checks.push(`Actual Pen ${kind} creation keeps Custom color private, then installs the complete definition and exact Stroke consumer before painting the draft`);
      return { before, after };
    };
    const penStyle = await createPenDefinition('style', '6E4CAD', 'Pen captured Stroke style');
    const penVariable = await createPenDefinition('variable', '285EA8', 'Pen captured Stroke color');
    await penPoint(620, 430);
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();await page.keyboard.press('Enter');await settle();
    const finalPen = (await records()).locals.find(node => node.id === penId);assert.ok(finalPen);
    assert.equal(finalPen.points.length, 3);assert.equal(finalPen.strokeWeight, 7.25);
    assert.equal(finalPen.strokeEndCap, 'ARROW_EQUILATERAL');assert.equal(finalPen.strokeStyleMode, 'DASHED');
    assert.ok(finalPen.dashPattern.length > 0);assert.match(String(finalPen.strokes[0].color), /40.*94.*168|285EA8/i);
    await capture('stroke-pen-finalized');
    const finalComplete = await complete();
    await history(false);assert.deepEqual(await complete(), penVariable.before, 'One variable Undo restores complete Pen and catalog');
    await history(false);assert.deepEqual(await complete(), penStyle.before, 'One style Undo restores complete Pen and catalog');
    await history(true);assert.deepEqual(await complete(), penVariable.before, 'One style Redo restores complete Pen and catalog');
    await history(true);assert.deepEqual(await complete(), finalComplete, 'One variable Redo restores the final complete Pen and catalog');
    checks.push('After actual Pen continuation and finalization, each Style/Variable action has its own complete-record/catalog Undo/Redo');
    await page.reload();await settle();assert.deepEqual(await complete(), finalComplete);
    await select(`layer-local:${penId}`);assert.equal(await weight().inputValue(), '7.25');await capture('stroke-pen-reload');
    checks.push('Actual Pen drawing retains acknowledged geometry, endpoints, dash settings and paint in the live draft, point continuation, finalization and complete reload');
    assert.deepEqual(warnings, [], 'Mounted native Stroke operations report no swallowed errors');
  } catch (error) {
    await shot('stroke-failure').catch(() => {});throw error;
  } finally {
    page.off('console', onConsole);
    await emitArtifact?.('stroke-mounted-evidence.json', JSON.stringify({ phase, warnings, captures: captures.map(value => ({ ...value,
      records: { documents: [...value.records.documents.values()], locals: value.records.locals } })) }, null, 2));
  }
}
