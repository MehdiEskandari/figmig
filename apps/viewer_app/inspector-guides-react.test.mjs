import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { createInspectorGuidesReactAdapter } from './viewer-app/inspector-guides-react-adapter.js';
import { createInspectorGuidesCommands, restoreInspectorGuides } from './viewer-app/inspector-guides-native-commands.js';

const { outputFiles } = await build({ stdin: {
  contents: "export * from './src/features/inspector-guides/store';export * from './src/features/inspector-guides/catalog';export * from './src/features/inspector-guides/menu-drag';",
  resolveDir: fileURLToPath(new URL('.', import.meta.url)),
}, bundle: true, write: false, platform: 'node', format: 'esm' });
const { createInspectorGuidesStore, selectGuideVariables, createGuideMenuDrag } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

/** The actual typed store and captured adapter, with an observed record/ACK
 * transport. Browser checks separately prove the installed native kernel. */
function harness({ mixed = false, reenter = false } = {}) {
  const context = { available: true, editable: true, page: 'page-a', selection: 'selection-a', actor: 'actor-a' };
  const errors = [], calls = [], history = [];
  const initial = { id: 'frame', width: 120.375, privateNode: { keep: true }, layoutGrids: [
    { type: 'GRID', size: 10, sectionSize: 10, count: 5, margin: 16, gutter: 20, alignment: 'STRETCH',
      color: 'rgba(255, 0, 0, 0.10)', visible: true, variableBindings: { size: 'number-size' }, privateGuide: { keep: true } },
  ] };
  let records = [initial, ...(mixed ? [{ ...structuredClone(initial), id: 'local-rect' }] : [])], version = 0, resourceKey = 'resources:1', colorReceipt = null;
  const resources = { variables: new Map([['number-size', { resolvedType: 'FLOAT' }]]), collections: new Map(), styles: new Map() };
  const store = createInspectorGuidesStore(error => errors.push(error)), get = store.getState;
  const readSource = () => ({ resourceKey, canApplyStyle: true, resources,
    targets: records.map((record, index) => ({ id: record.id, owner: index ? 'local' : 'document', record, model: record,
      version, guidesKey: JSON.stringify(record.layoutGrids) })) });
  const commands = createInspectorGuidesCommands({
    normalize: row => ({ ...row, variableBindings: { ...row.variableBindings } }),
    defaultGuide: () => structuredClone(initial.layoutGrids[0]),
    rgbaParts: () => ({ r: 255, g: 0, b: 0, a: .1 }), rgbaFromParts: () => initial.layoutGrids[0].color,
    parseColor: value => value, stylePatch: () => ({}), variableAllowed: variable => !!variable,
  });
  const native = {
    getContext: () => context, readSource, commands,
    adoptColorSource(previous, next) {
      return !!colorReceipt && previous.resourceKey === next.resourceKey && next.resourceKey === colorReceipt.resourceKey
        && next.targets.length === colorReceipt.records.length
        && next.targets.every((target, index) => target.record === colorReceipt.records[index] && target.version === colorReceipt.version);
    },
    project(source) {
      const rows = source.targets[0].record.layoutGrids.map(row => ({ ...row, label: `Grid ${row.size}px`, hex: 'FF0000', opacity: 10,
        fields: Object.fromEntries(['size', 'count', 'margin', 'gutter', 'hex', 'opacity'].map(field => [field,
          { value: field === 'size' && row.variableBindings.size ? ' Size' : String(field === 'hex' ? 'FF0000' : field === 'opacity' ? 10 : row[field]),
            numeric: field === 'hex' ? null : field === 'opacity' ? 10 : row[field], bound: !!row.variableBindings[field], bindingId: row.variableBindings[field] || '' }])) }));
      return { visible: true, editable: context.editable, mixed: false, rows, styleName: '', styles: [], variables: [], canApplyStyle: true };
    },
    beforeMutation() { calls.push('before');if (reenter) { context.page = 'page-b';get().publish(); }return true; },
    prepare(source) { calls.push('prepare');return { original: source }; },
    install(source, replacements, metadata) {
      calls.push(['install', metadata.phase]);
      if (!metadata.isCurrent()) return false;
      records = replacements.map(target => target.record);version++;
      assert.equal(metadata.acknowledge(readSource()), true);
      get().publish();
      if (metadata.phase === 'commit') return native.finish(metadata.ticket, readSource(), 'commit', metadata);
      return true;
    },
    finish(ticket, source, phase, metadata) {
      calls.push(['finish', phase]);
      if (phase === 'retire') return true;
      if (!metadata.isCurrent()) return false;
      if (phase === 'cancel') {
        records = restoreInspectorGuides(readSource(), ticket.original).map(target => target.record);version++;
        assert.equal(metadata.acknowledge(readSource()), true);
      } else if (JSON.stringify(records) !== JSON.stringify(ticket.original.targets.map(target => target.record))) history.push({ before: ticket.original, after: readSource() });
      get().publish();return true;
    },
    parse(target, value) { return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : null; },
    placeMenu: () => ({ left: 10, top: 10, width: 240, height: 128 }),
    openNative: () => true,
  };
  const adapter = createInspectorGuidesReactAdapter(native);get().connect(adapter);
  return { context, records: () => records, initial, history, calls, errors, store, get, adapter,
    colorSuccessor() {
      records = records.map(record => ({ ...record, layoutGrids: record.layoutGrids.map(row => ({ ...row, color: '#338855' })) }));version++;
      colorReceipt = { records, version, resourceKey };
    },
    foreign() { records = records.map(record => ({ ...record, width: 250, privateRemote: { keep: true } }));version++; },
    resourcesChanged() { resourceKey = 'resources:2'; },
  };
}

test('an unchanged bound display cancels without detaching the actual binding or creating history', () => {
  const h = harness(), token = h.get().token, id = h.get().begin(token, { index: 0, field: 'size' });
  assert.equal(h.get().edit.draft, ' Size');
  assert.equal(h.get().finish(token, id, 'enter'), true);
  assert.equal(h.history.length, 0);
  assert.equal(h.records()[0], h.initial);
  assert.equal(h.get().edit, null);
  assert.equal(h.get().token, token);
});

test('repeated valid previews use one captured history owner across document/local targets and retain the UI lease', () => {
  const h = harness({ mixed: true }), token = h.get().token, id = h.get().begin(token, { index: 0, field: 'margin' });
  for (const value of ['27.5', '31']) assert.equal(h.get().input(token, id, value), true);
  assert.equal(h.get().token, token);
  assert.equal(h.history.length, 0);
  assert.equal(h.get().finish(token, id, 'enter'), true);
  assert.equal(h.get().finish(token, id, 'enter'), false);
  assert.equal(h.history.length, 1);
  assert.equal(h.calls.filter(value => value === 'prepare').length, 1);
  for (const record of h.records()) {
    assert.equal(record.layoutGrids[0].margin, 31);
    assert.equal(record.layoutGrids[0].offset, 31);
    assert.deepEqual(record.privateNode, { keep: true });
    assert.deepEqual(record.layoutGrids[0].privateGuide, { keep: true });
  }
  assert.deepEqual(h.errors, []);
});

test('invalid Enter retains the draft; invalid blur rolls back the accepted preview without history', () => {
  const h = harness(), token = h.get().token, id = h.get().begin(token, { index: 0, field: 'margin' });
  h.get().input(token, id, '31');h.get().input(token, id, '31px junk');
  assert.equal(h.get().edit.invalid, true);
  assert.equal(h.get().finish(token, id, 'enter'), false);
  assert.equal(h.records()[0].layoutGrids[0].margin, 31);
  assert.equal(h.get().finish(token, id, 'blur'), true);
  assert.deepEqual(h.records()[0], h.initial);
  assert.equal(h.history.length, 0);
});

test('IME drafts never preview before composition ends and Escape cancels the complete gesture', () => {
  const h = harness(), token = h.get().token, id = h.get().begin(token, { index: 0, field: 'margin' });
  h.get().input(token, id, '32', true);
  assert.equal(h.get().finish(token, id, 'enter'), false);
  assert.equal(h.records()[0], h.initial);
  h.get().input(token, id, '32', false);
  assert.equal(h.records()[0].layoutGrids[0].margin, 32);
  assert.equal(h.get().finish(token, id, 'cancel'), true);
  assert.deepEqual(h.records()[0], h.initial);
  assert.equal(h.history.length, 0);
});

test('foreign complete records retire an edit without rollback onto the successor, including resource retirement', () => {
  for (const retire of ['foreign', 'resourcesChanged']) {
    const h = harness(), token = h.get().token, id = h.get().begin(token, { index: 0, field: 'margin' });
    h.get().input(token, id, '31');h[retire]();const successor = h.records()[0];
    h.get().publish();
    assert.equal(h.adapter.isCurrent(token), false);
    assert.equal(h.get().finish(token, id, 'cancel'), false);
    assert.equal(h.records()[0], successor);
    assert.equal(h.get().edit, null);
    assert.equal(h.calls.filter(value => Array.isArray(value) && value[0] === 'finish' && value[1] === 'retire').length, 1);
    assert.equal(h.history.length, 0);
  }
});

test('an exact native Color receipt retains Guide settings; an unrelated successor or resource revision retires them', () => {
  for (const retire of ['foreign', 'resourcesChanged']) {
    const h = harness({ mixed: true }), token = h.get().token;
    assert.equal(h.get().openMenu(token, { kind: 'settings', index: 0 }), true);
    h.colorSuccessor();h.get().publish();
    assert.equal(h.get().token, token);assert.deepEqual(h.get().menu, { kind: 'settings', index: 0 });
    assert.equal(h.records()[0].layoutGrids[0].color, '#338855');assert.equal(h.history.length, 0);
    h[retire]();h.get().publish();
    assert.equal(h.adapter.isCurrent(token), false);assert.notEqual(h.get().token, token);assert.equal(h.get().menu, null);
    assert.deepEqual(h.errors, []);
  }
});

test('scope retirement during preparation prevents the write and an observed ABA scope cannot reactivate a token', () => {
  const h = harness({ reenter: true }), token = h.get().token;
  assert.equal(h.get().command(token, { kind: 'visibility', index: 0 }), false);
  assert.equal(h.records()[0], h.initial);
  assert.equal(h.calls.some(value => Array.isArray(value) && value[0] === 'install'), false);
  h.context.page = 'page-a';
  assert.equal(h.adapter.isCurrent(token), false);
  assert.equal(h.get().command(token, { kind: 'visibility', index: 0 }), false);
});

test('readonly inspection keeps menus available, blocks commands, and binding closes the picker and parent', () => {
  const h = harness();h.context.editable = false;h.get().publish();let token = h.get().token;
  assert.equal(h.get().openMenu(token, { kind: 'settings', index: 0 }), true);
  assert.equal(h.get().command(token, { kind: 'remove', index: 0 }), false);
  assert.equal(h.get().begin(token, { index: 0, field: 'size' }), null);
  assert.equal(h.records()[0], h.initial);
  h.context.editable = true;h.get().publish();token = h.get().token;
  h.get().openMenu(token, { kind: 'variables', index: 0, field: 'size', parent: true });
  assert.equal(h.get().command(token, { kind: 'bind', index: 0, field: 'size', id: 'number-size' }), true);
  assert.equal(h.get().menu, null);
  assert.equal(h.get().query, '');
});

test('variable suggestions match before truncation and preserve query, collection, value and fallback behavior', () => {
  const variables = [...Array.from({ length: 50 }, (_, index) => ({ id: `radius-${index}`, name: `Radius ${index}`, collection: 'Corners', value: '4' })),
    { id: 'size', name: 'Grid/Size', collection: 'Guide Numbers', value: '12' },
    { id: 'margin', name: 'Spacing/Margin', collection: 'Guide Numbers', value: '24' }];
  assert.deepEqual(selectGuideVariables(variables, 'size', '').map(row => row.id), ['size', 'margin']);
  assert.deepEqual(selectGuideVariables(variables, 'gutter', '').map(row => row.id), ['size', 'margin']);
  assert.deepEqual(selectGuideVariables(variables, 'size', ' Guide Numbers ').map(row => row.id), ['size', 'margin']);
  assert.deepEqual(selectGuideVariables(variables, 'size', '24').map(row => row.id), ['radius-24', 'margin']);
  assert.deepEqual(selectGuideVariables(variables, 'size', 'unmatched').map(row => row.id), variables.slice(0, 48).map(row => row.id));
});

function captureTarget() {
  const pointers = new Set(), events = [];
  return { events, setPointerCapture(id) { pointers.add(id);events.push(['capture', id]); },
    hasPointerCapture: id => pointers.has(id), releasePointerCapture(id) { pointers.delete(id);events.push(['release', id]); } };
}

test('Guide header drag owns only clamped UI position and reads DOMRect prototype accessors', () => {
  const h = harness(), token = h.get().token, menu = { kind: 'settings', index: 0 };
  assert.equal(h.get().openMenu(token, menu), true);
  const target = captureTarget(), controller = createGuideMenuDrag(h.store);
  const rect = Object.create({ left: 200, top: 100, width: 100, height: 60 });
  assert.equal(controller.begin(target, 7, 220, 110, rect), true);
  assert.equal(controller.move(7, -300, 600, { width: 400, height: 300 }), true);
  assert.deepEqual(h.get().menuPositions[0], { left: 12, top: 228 });
  assert.equal(h.records()[0], h.initial);assert.deepEqual(h.calls, []);assert.equal(h.history.length, 0);
  controller.end(7, menu);assert.equal(target.hasPointerCapture(7), false);controller.dispose();
});

test('retired Guide drags release their capture and late terminals cannot release a reopened menu', () => {
  const h = harness(), token = h.get().token, menu = { kind: 'settings', index: 0 };
  const target = captureTarget(), controller = createGuideMenuDrag(h.store), rect = { left: 200, top: 100, width: 100, height: 60 };
  h.get().openMenu(token, menu);assert.equal(controller.begin(target, 7, 220, 110, rect), true);
  h.foreign();h.get().publish();assert.equal(target.hasPointerCapture(7), false);assert.deepEqual(h.get().menuPositions, {});
  const nextToken = h.get().token, nextMenu = { kind: 'settings', index: 0 };assert.notEqual(nextToken, token);
  h.get().openMenu(nextToken, nextMenu);assert.equal(controller.begin(target, 7, 220, 110, rect), true);
  controller.end(7, menu);assert.equal(target.hasPointerCapture(7), true);
  assert.equal(controller.move(7, 250, 120, { width: 400, height: 300 }), true);
  assert.deepEqual(h.get().menuPositions[0], { left: 230, top: 110 });
  assert.equal(h.records()[0].width, 250);assert.equal(h.history.length, 0);
  controller.dispose();assert.equal(target.hasPointerCapture(7), false);
});

test('variable picker dragging owns a separate UI position and releases on parent return', () => {
  const h = harness(), token = h.get().token, menu = { kind: 'variables', index: 0, field: 'size', parent: true };
  const target = captureTarget(), controller = createGuideMenuDrag(h.store);
  h.get().openMenu(token, menu);
  assert.equal(controller.begin(target, 9, 220, 110, { left: 200, top: 100, width: 100, height: 60 }, 'variables'), true);
  assert.equal(controller.move(9, 250, 120, { width: 400, height: 300 }), true);
  assert.deepEqual(h.get().variableMenuPositions['0:size'], { left: 230, top: 110 });
  assert.deepEqual(h.get().menuPositions, {});
  h.get().closeMenu(token, true);assert.equal(target.hasPointerCapture(9), false);assert.equal(controller.cancel(), false);
  assert.equal(h.records()[0], h.initial);assert.deepEqual(h.calls, []);assert.equal(h.history.length, 0);
  h.foreign();h.get().publish();assert.deepEqual(h.get().variableMenuPositions, {});controller.dispose();
});
