import assert from 'node:assert/strict';
import { createInspectorStrokeFixture } from './editor-react-inspector-stroke-checks.mjs';
import { materializeInspectorFillRecords } from './editor-react-inspector-fill-capture.mjs';

const NAME = 'Inspector Stroke Auto Layout React fixture';
const MARKER = 'editor-inspector-stroke-layout-v1';
const SESSION = 'figmig:editor-inspector-stroke-layout-fixture:v1';
const modifier = process.platform === 'darwin' ? 'Meta' : 'Control';
const transform = (x, y) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

// A separate private fixture leaves the accepted ordinary/Pen baseline intact.
// Three siblings occupy 57 + 73 + 47 pixels, plus two gaps and 20px padding.
// Their authored geometry already includes CENTER / OUTSIDE stroke occupancy.
export function createInspectorStrokeLayoutFixture() {
  const fixture = createInspectorStrokeFixture();
  fixture.sourceFile = NAME;fixture.meta = { file_name: NAME, migration_fixture: MARKER };
  fixture.figmigEditorState.fileName = NAME;
  const template = fixture.nodes.find(node => node.id === 'fill-solid');
  const add = (id, parentId, x, y, width, height, index, extra) => {
    const parent = fixture.nodes.find(node => node.id === parentId);
    const node = { ...structuredClone(template), id, name: id, parentId,
      x, y, width, height, localWidth: width, localHeight: height,
      localTransform: transform(x - parent.x, y - parent.y), absoluteTransform: transform(x, y),
      sort_index: index, parentPosition: `idx:0000000${index}`, childCount: 0,
      layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED', ...extra };
    fixture.nodes.push(node);return node;
  };
  add('stroke-layout', 'fill-frame', 270, 170, 217, 58, 7, {
    type: 'FRAME', kind: 'FRAME', childCount: 2, fills: [{ type: 'SOLID', color: '#353B48', opacity: 1, visible: true }], strokes: [],
    layoutMode: 'HORIZONTAL', primaryAxisSizingMode: 'AUTO', counterAxisSizingMode: 'AUTO',
    layoutSizingHorizontal: 'HUG', layoutSizingVertical: 'HUG',
    primaryAxisAlignItems: 'MIN', counterAxisAlignItems: 'MIN', layoutStrokesIncluded: true,
    itemSpacing: 10, paddingLeft: 10, paddingRight: 10, paddingTop: 10, paddingBottom: 10,
    clipsContent: false,
  });
  add('stroke-layout-a', 'stroke-layout', 281, 181, 55, 30, 0, {});
  add('stroke-layout-b', 'stroke-layout', 351, 184, 65, 30, 1, {
    strokeWeight: 4, strokeAlign: 'OUTSIDE', fills: [{ type: 'SOLID', color: '#E6A44A', opacity: 1, visible: true }],
  });
  fixture.figmigEditorState.localObjects.push({ ...structuredClone(fixture.figmigEditorState.localObjects[0]),
    id: 'stroke-layout-local', label: 'Stroke layout local', parentId: 'stroke-layout', parentOwner: 'document',
    x: 431, y: 181, width: 45, height: 30, sort_index: 2, parentPosition: 'idx:00000002',
    layoutPositioning: 'AUTO', layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
  fixture.nodes.find(node => node.id === 'fill-frame').childCount += 1;
  fixture.pages[0].nodeCount = fixture.nodes.length;
  return fixture;
}

const geometry = node => [node.x, node.y, node.width, node.height];
const geometryFields = new Set(['x', 'y', 'width', 'height', 'localWidth', 'localHeight', 'localTransform',
  'absoluteTransform', 'absoluteBoundingBox', 'bounds']);
function assertOwnedChanges(before, after, selectedFields = []) {
  const closure = new Set(['stroke-layout', 'stroke-layout-a', 'stroke-layout-b', 'stroke-layout-local']);
  const selected = new Set(['stroke-layout-a', 'stroke-layout-local']);
  for (const [owner, previous] of [['document', [...before.documents.values()]], ['local', before.locals]]) {
    for (const record of previous) {
      const next = owner === 'document' ? after.documents.get(record.id) : after.locals.find(node => node.id === record.id);
      assert.ok(next, `Complete ${owner} record ${record.id} survives`);
      const allowed = new Set(closure.has(record.id) ? geometryFields : []);
      if (selected.has(record.id)) for (const field of selectedFields) allowed.add(field);
      const unowned = node => Object.fromEntries(Object.entries(node).filter(([field]) => !allowed.has(field)));
      assert.deepEqual(unowned(next), unowned(record), `Stroke retains unowned ${owner} fields of ${record.id}`);
    }
  }
  assert.equal(after.documents.size, before.documents.size);assert.equal(after.locals.length, before.locals.length);
}

export async function checkInspectorStrokeLayout({ page, checks, shot, emitArtifact }) {
  const url = new URL(page.url());
  assert.equal(url.protocol, 'http:');assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname));
  assert.equal(url.pathname, '/design/');assert.deepEqual(url.searchParams.getAll('manifest'), ['/fixture.json']);
  assert.deepEqual(url.searchParams.getAll('audit'), ['1']);
  for (const key of url.searchParams.keys()) assert.ok(['manifest', 'audit', 'restore-local-scene'].includes(key));
  const fixture = await (await page.request.get(new URL('/fixture.json', url).href)).json();
  assert.equal(fixture.meta.migration_fixture, MARKER);assert.equal(fixture.meta.file_name, NAME);
  const evidence = [], warnings = [];
  const onConsole = message => {
    if (message.type() === 'warning' && /Stroke|strokes|Paint interaction/.test(message.text())) warnings.push(message.text());
  };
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
  const select = async (id, additive = false) => {
    await layer(id).locator('.layer-name').click({ modifiers: additive ? [modifier] : [] });await settle();
    await section.waitFor({ state: 'visible' });
  };
  const records = async () => materializeInspectorFillRecords(fixture, await page.evaluate(name =>
    Object.keys(localStorage).filter(key => key.startsWith('figma-viewer:local-scene:'))
      .map(key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } })
      .filter(value => value?.fileName === name).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null, NAME));
  const history = async redo => {
    await page.locator('.viewer-canvas-focus-target[role="application"]').focus();
    await page.keyboard.press(`${modifier}+${redo ? 'Shift+' : ''}z`);await settle();
  };
  const capture = async name => {
    phase = name;await settle();const value = await records();
    evidence.push({ name, documents: [...value.documents.values()], locals: value.locals,
      state: await page.evaluate(() => window.FigmaViewerRuntime.getStateSnapshot()) });
    return shot(name);
  };
  const rowGeometry = (value, expected) => {
    const actual = [value.documents.get('stroke-layout'), value.documents.get('stroke-layout-a'),
      value.documents.get('stroke-layout-b'), value.locals.find(node => node.id === 'stroke-layout-local')].map(geometry);
    assert.deepEqual(actual, expected, 'Complete native Hug/child geometry includes both owners and unselected sibling');
  };
  const roundTrip = async (name, action, accept, fields) => {
    phase = name;const before = await records();await action();await settle();const after = await records();
    accept(after);assertOwnedChanges(before, after, fields);await capture(name);
    await history(false);assert.deepEqual(await records(), before, `${name}: one complete Undo`);
    await history(true);assert.deepEqual(await records(), after, `${name}: one complete Redo`);
    return after;
  };
  const pixels = async (name, expected, { outside = true, tolerance = 0 } = {}) => {
    const value = await records();
    const selected = [value.documents.get('stroke-layout-a'), value.locals.find(node => node.id === 'stroke-layout-local')];
    const png = await capture(name);
    const samples = await page.evaluate(async ({ encoded, points, session }) => {
      if (sessionStorage.getItem(session) !== '1' || new URL(location.href).searchParams.get('manifest') !== '/fixture.json') throw Error('Private Stroke pixel evidence only');
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(encoded), c => c.charCodeAt(0))], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d');ctx.drawImage(bitmap, 0, 0);bitmap.close();
      return points.map(({ id, x, y }) => {
        const point = window.FigmaViewerRuntime.clientPointFromWorld(x, y);
        const px = Math.floor(point.clientX ?? point.x), py = Math.floor(point.clientY ?? point.y);
        return { id, x: px, y: py, rgba: [...ctx.getImageData(px, py, 1, 1).data] };
      });
    }, { encoded: png.toString('base64'), session: SESSION, points: selected.map(node => ({ id: node.id,
      x: node.x + node.width + (outside ? 5 : -5), y: node.y + node.height / 2 })) });
    await emitArtifact?.(`${name}.json`, JSON.stringify(samples, null, 2));
    for (const sample of samples) {
      assert.equal(sample.rgba[3], 255);
      assert.ok(expected.every((channel, index) => Math.abs(sample.rgba[index] - channel) <= tolerance),
        `${name}: actual ${sample.id} canvas color ${sample.rgba} versus ${expected} (tolerance ${tolerance})`);
    }
  };
  try {
    await page.evaluate(key => sessionStorage.setItem(key, '1'), SESSION);
    url.searchParams.delete('restore-local-scene');url.hash = 'page=page-1';await page.goto(url.href);await settle();
    for (const id of ['fill-frame', 'stroke-layout']) {
      const parent = layer(id);if (await parent.getAttribute('aria-expanded') !== 'true') await parent.locator('[data-toggle-id]').click();
    }
    await select('stroke-layout-a');
    rowGeometry(await records(), [[270, 170, 217, 58], [281, 181, 55, 30], [351, 184, 65, 30], [431, 181, 45, 30]]);
    await capture('stroke-layout-initial');
    await roundTrip('stroke-layout-document-weight', async () => { await weight().fill('12');await weight().press('Enter'); }, value => {
      assert.equal(value.documents.get('stroke-layout-a').strokeWeight, 12);
      rowGeometry(value, [[270, 170, 227, 62], [286, 186, 55, 30], [361, 184, 65, 30], [441, 181, 45, 30]]);
    }, ['strokeWeight']);
    checks.push('Mounted document Stroke weight installs the complete Hug parent and unselected document/local siblings in one native Undo/Redo');
    await select('stroke-layout-a');await select('layer-local:stroke-layout-local', true);
    assert.equal(await weight().inputValue(), '');assert.equal(await weight().getAttribute('placeholder'), 'Mixed');
    await roundTrip('stroke-layout-mixed-weight', async () => { await weight().fill('10');await weight().press('Enter'); }, value => {
      assert.equal(value.documents.get('stroke-layout-a').strokeWeight, 10);
      assert.equal(value.locals.find(node => node.id === 'stroke-layout-local').strokeWeight, 10);
      rowGeometry(value, [[270, 170, 233, 60], [285, 185, 55, 30], [359, 184, 65, 30], [443, 185, 45, 30]]);
    }, ['strokeWeight']);
    checks.push('Mounted mixed document/local Stroke weight captures every layout neighbor and one complete native history action');
    await roundTrip('stroke-layout-mixed-alignment', async () => {
      await section.getByRole('combobox', { name: 'Stroke align', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Outside', exact: true }).click();
    }, value => rowGeometry(value, [[270, 170, 253, 70], [290, 190, 55, 30], [369, 184, 65, 30], [458, 190, 45, 30]]), ['strokeAlign']);
    checks.push('Mounted mixed Outside alignment updates Hug occupancy and the unselected sibling without changing its Stroke');
    const beforeSides = await records();
    const chooseSides = async option => {
      await section.getByRole('button', { name: 'Individual strokes', exact: true }).click();
      await page.getByRole('menuitemradio', { name: option, exact: true }).click();
    };
    const sideFields = ['strokeAlign', 'strokeSideMode', 'strokeWeight', 'strokeTopWeight', 'strokeRightWeight',
      'strokeBottomWeight', 'strokeLeftWeight', 'variableBindings'];
    await roundTrip('stroke-layout-mixed-top-only', () => chooseSides('Top'), value => {
      rowGeometry(value, [[270, 170, 213, 58], [280, 185, 55, 30], [349, 184, 65, 30], [428, 185, 45, 30]]);
    }, sideFields);
    await roundTrip('stroke-layout-mixed-custom', () => chooseSides('Custom'), value => {
      rowGeometry(value, [[270, 170, 233, 60], [285, 185, 55, 30], [359, 184, 65, 30], [443, 185, 45, 30]]);
    }, sideFields);
    await roundTrip('stroke-layout-mixed-right-weight', async () => {
      const right = section.getByRole('textbox', { name: 'Right stroke weight', exact: true });await right.fill('20');await right.press('Enter');
    }, value => {
      rowGeometry(value, [[270, 170, 243, 60], [285, 185, 55, 30], [364, 184, 65, 30], [448, 185, 45, 30]]);
      assert.equal(value.documents.get('stroke-layout-a').strokeRightWeight, 20);
      assert.equal(value.locals.find(node => node.id === 'stroke-layout-local').strokeRightWeight, 20);
    }, ['strokeRightWeight', 'variableBindings']);
    await history(false);await history(false);await history(false);assert.deepEqual(await records(), beforeSides);
    checks.push('Actual mixed Top/Custom side presets and individual Right weight reflow all captured neighbors with separate complete Undo/Redo');
    await roundTrip('stroke-layout-mixed-color', async () => {
      const hex = section.locator('[data-inspector-fill-field="hex"]').first();await hex.fill('119955');await hex.press('Enter');
    }, value => {
      rowGeometry(value, [[270, 170, 253, 70], [290, 190, 55, 30], [369, 184, 65, 30], [458, 190, 45, 30]]);
      for (const node of [value.documents.get('stroke-layout-a'), value.locals.find(node => node.id === 'stroke-layout-local')]) assert.match(String(node.strokes[0].color), /17.*153.*85|119955/i);
    }, ['strokes', 'stroke', 'strokeStyleRef', 'strokeStyleName']);
    // Both flat Stroke owners read [16,153,86] for authored [17,153,85] in
    // the private Chrome capture. Preserve that measured one-channel-unit
    // qualification; exact authored records are asserted above independently.
    await pixels('stroke-layout-mixed-color-canvas', [17, 153, 85], { tolerance: 1 });
    checks.push('Mixed shared Stroke color reaches actual document/local canvas pixels while Hug and unselected paint remain unchanged');
    await roundTrip('stroke-layout-mixed-hidden', () => section.locator('[data-inspector-fill-action="toggle-visibility"]').first().click(), value => {
      rowGeometry(value, [[270, 170, 213, 58], [280, 180, 55, 30], [349, 184, 65, 30], [428, 180, 45, 30]]);
      for (const node of [value.documents.get('stroke-layout-a'), value.locals.find(item => item.id === 'stroke-layout-local')]) assert.equal(node.strokes[0].visible, false);
    }, ['strokes', 'stroke', 'strokeStyleRef', 'strokeStyleName']);
    await pixels('stroke-layout-mixed-hidden-canvas', [53, 59, 72]);
    checks.push('Shared mixed Stroke visibility removes its actual painted outsets and reflows the complete captured Hug closure through one Undo/Redo');
    await roundTrip('stroke-layout-mixed-remove', () => section.locator('[data-inspector-fill-action="remove"]').first().click(), value => {
      rowGeometry(value, [[270, 170, 213, 58], [280, 180, 55, 30], [349, 184, 65, 30], [428, 180, 45, 30]]);
      for (const node of [value.documents.get('stroke-layout-a'), value.locals.find(item => item.id === 'stroke-layout-local')]) assert.deepEqual(node.strokes, []);
    }, ['strokes', 'stroke', 'strokeStyleRef', 'strokeStyleName']);
    const beforeAdd = await records();
    await roundTrip('stroke-layout-mixed-add', () => section.getByRole('button', { name: 'Add stroke', exact: true }).click(), value => {
      rowGeometry(value, [[270, 170, 253, 70], [290, 190, 55, 30], [369, 184, 65, 30], [458, 190, 45, 30]]);
      for (const node of [value.documents.get('stroke-layout-a'), value.locals.find(item => item.id === 'stroke-layout-local')]) {
        assert.equal(node.strokes.length, 1);assert.equal(node.strokes[0].color, 'rgba(0,0,0,1)');assert.equal(node.strokeWeight, 10);
      }
    }, ['strokes', 'stroke', 'strokeWeight', 'strokeStyleRef', 'strokeStyleName']);
    await pixels('stroke-layout-mixed-add-canvas', [0, 0, 0]);
    checks.push('Mixed Stroke Remove and first Add preserve one native history action each and restore included-stroke geometry and real black pixels');
    // Mixed scrubs are intentionally unavailable. Exercise a real ordinary
    // scrub, including its unselected local/document layout dependencies.
    await select('stroke-layout-a');
    const beforeCancel = await records(), box = await section.locator('[data-inspector-stroke-field="strokeWeight"] > span').boundingBox();assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 24, box.y + box.height / 2, { steps: 4 });
    await settle();const scrubWeight = Number(await weight().inputValue());
    assert.ok(scrubWeight > beforeCancel.documents.get('stroke-layout-a').strokeWeight);
    // Native continuous previews persist only at their terminal. Read actual
    // live geometry through the production public collaboration projection,
    // then use complete persisted records for cancellation/history below.
    const liveRects = await page.evaluate(() => [
      ['stroke-layout', 'document'], ['stroke-layout-a', 'document'], ['stroke-layout-b', 'document'], ['stroke-layout-local', 'local'],
    ].map(([id, owner]) => ({ id, ...window.FigmaViewerRuntime.getCollaborationNodeRect(id, owner) })));
    const delta = scrubWeight - 10;
    assert.deepEqual(liveRects.map(geometry), [[270, 170, 253 + 2 * delta, 70 + 2 * delta],
      [290 + delta, 190 + delta, 55, 30], [369 + 2 * delta, 184, 65, 30], [458 + 2 * delta, 190, 45, 30]]);
    await emitArtifact?.('stroke-layout-document-scrub-live.json', JSON.stringify({ scrubWeight, liveRects }, null, 2));
    await capture('stroke-layout-document-scrub-preview');
    await page.keyboard.press('Escape');await page.mouse.up();await settle();assert.deepEqual(await records(), beforeCancel);
    await capture('stroke-layout-document-cancel');
    await history(false);assert.deepEqual(await records(), beforeAdd, 'Cancelled scrub leaves the previous Add as the next Undo');
    await history(true);assert.deepEqual(await records(), beforeCancel);
    checks.push('Actual document Stroke scrub previews the full Hug closure, then Escape restores all records and the exact native history cursor');
    const beforeReload = await records();await page.reload();await settle();assert.deepEqual(await records(), beforeReload);
    await select('stroke-layout-a');assert.equal(await weight().inputValue(), '10');
    await capture('stroke-layout-cold-reload');await pixels('stroke-layout-cold-reload-canvas', [0, 0, 0]);
    checks.push('Cold reload preserves the complete mixed Stroke/Auto Layout records and actual document/local paint');
    assert.deepEqual(warnings, [], 'No swallowed native Stroke or Paint errors');
  } catch (error) {
    await shot('stroke-layout-failure').catch(() => {});throw error;
  } finally {
    page.off('console', onConsole);
    const terminal = await records();
    await emitArtifact?.('stroke-layout-evidence.json', JSON.stringify({ phase, warnings, captures: evidence,
      terminal: { documents: [...terminal.documents.values()], locals: terminal.locals } }, null, 2));
  }
}
