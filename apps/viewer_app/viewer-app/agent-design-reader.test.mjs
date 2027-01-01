import test from 'node:test';
import assert from 'node:assert/strict';
import { readAgentDesign } from './agent-design-reader.js';

function setup() {
  const page = { id: 'page', name: 'Checkout', variableModeBySet: [{ setId: 'colors', modeId: 'light' }] };
  const nodes = [
    { id: 'frame', parentId: 'page', name: 'Payment form', type: 'FRAME', x: -18.3, y: 200, width: 360, height: 900,
      stackMode: 'VERTICAL', stackHorizontalPadding: 16, itemSpacing: 8,
      variableModeBySet: [{ setId: 'colors', modeId: 'dark' }], cornerRadius: 8,
      fills: [{ type: 'SOLID', color: '#ffffff', colorVariableId: 'surface' }],
      effects: [{ type: 'DROP_SHADOW', color: '#000000', radius: 5, offset: { x: 2, y: 3 } }] },
    { id: 'text', parentId: 'frame', type: 'TEXT', name: 'Card label', text: 'Pay now', fontSize: 14, fontFamily: 'Inter',
      fontWeight: 600, lineHeight: 20, variableBindings: [{ field: 'FONT_SIZE', value: { type: 'ALIAS', aliasId: 'font-size' } }],
      textStyleRef: { nodeId: 'title-style' }, fills: [{ type: 'SOLID', color: '#123456' }] },
    { id: 'icon', parentId: 'frame', name: 'Card icon', type: 'INSTANCE', symbolId: 'credit-card',
      componentPropAssignments: [{ defId: 'rounded', value: { boolValue: false } }],
      exportSettings: [{ format: 'PNG', suffix: '@2x', constraintMode: 'scale', constraintValue: 2 }],
      fills: [{ type: 'IMAGE', imageRef: 'local-asset-023' }] },
    { id: 'brand', parentId: 'page', type: 'RECTANGLE', name: 'Brand',
      fills: [{ type: 'SOLID', color: '#ffffff', boundVariables: { color: { type: 'VARIABLE_ALIAS', id: 'surface' } } }] },
  ].map(node => ({ ...node, pageId: page.id }));
  return {
    page, nodeById: new Map(nodes.map(node => [node.id, node])),
    childrenById: new Map([['page', ['frame', 'brand']], ['frame', ['text', 'icon']]]),
    pageNodeIds: new Map([['page', nodes.map(node => node.id)]]),
    variableById: new Map([
      ['surface', { id: 'surface', collectionId: 'colors', name: 'Surface', resolvedType: 'COLOR',
        values: [{ modeId: 'light', value: { color: '#ffffff' } }, { modeId: 'dark', value: { aliasId: 'ink' } }] }],
      ['ink', { id: 'ink', collectionId: 'base', resolvedType: 'COLOR',
        valuesByMode: { primary: { colorValue: { r: 0.1, g: 0.1, b: 0.1, a: 1 } } } }],
      ['font-size', { id: 'font-size', collectionId: 'base', resolvedType: 'FLOAT',
        valuesByMode: { primary: { numberValue: 14 } } }],
      ['unused', { id: 'unused', name: 'Other document secret' }],
    ]),
    variableCollectionById: new Map([
      ['base', { id: 'base', modes: [{ id: 'primary', name: 'Default' }] }],
      ['colors', { id: 'colors', name: 'Palette', modes: [{ id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' }] }],
    ]),
    styleNodeByRef: new Map([['title-style', { id: 'title-style', styleType: 'TEXT', name: 'Action label', fontSize: 14 }]]),
  };
}

test('reads an active page with no selection, scopes depth to a layer or page and never mutates runtime records', () => {
  const env = setup(), original = structuredClone(env);
  const page = readAgentDesign(env, { depth: 0 });
  assert.equal(page.selectedId, null);
  assert.deepEqual(page.nodes.map(({ id, depth, childCount }) => [id, depth, childCount]), [['frame', 0, 2], ['brand', 0, 0]]);
  const subtree = readAgentDesign(env, { nodeId: 'frame', depth: 1 });
  assert.deepEqual(subtree.nodes.map(n => [n.id, n.depth, n.parentId]), [
    ['frame', 0, 'page'], ['text', 1, 'frame'], ['icon', 1, 'frame'],
  ]);
  assert.equal(readAgentDesign(env, { nodeId: 'frame', depth: 0 }).nodes.length, 1);
  assert.deepEqual(env, original);
  assert.deepEqual(readAgentDesign({ ...env, page: { id: 'empty' } }).nodes, []);
});

test('context retains design box, layout, shadow, component, typography and export details', () => {
  const env = setup();
  const result = readAgentDesign(env, { mode: 'context', nodeId: 'frame' });
  const [frame, label, icon] = result.nodes;
  assert.equal(frame.x, -18.3);
  assert.equal(frame.layout.layoutMode, 'VERTICAL');
  assert.equal(frame.layout.paddingLeft, 16);
  assert.equal(frame.effects[0].offsetY, 3);
  assert.equal(label.text, 'Pay now');
  assert.equal(label.typography.lineHeight, 20);
  assert.equal(icon.component.symbolId, 'credit-card');
  assert.equal(icon.component.assignments[0].value, false);
  assert.equal(icon.exportSettings[0].suffix, '@2x');
  assert.equal(icon.fills[0].assetId, 'local-asset-023');
  icon.fills[0].assetId = 'changed';
  assert.equal(env.nodeById.get('icon').fills[0].imageRef, 'local-asset-023');
});

test('variable mode distinguishes actual bindings, resolved cross-collection aliases, styles and inferred literals', () => {
  const result = readAgentDesign(setup(), { mode: 'variables' });
  assert.deepEqual(result.variables.map(v => v.id), ['surface', 'ink', 'font-size']);
  assert.deepEqual(result.variables[0].values[1], { modeId: 'dark', name: 'Dark', aliasId: 'ink' });
  assert.equal(result.nodes[0].bindings[0].modeId, 'dark');
  assert.equal(result.nodes[0].bindings[0].value.a, 1);
  assert.equal(result.nodes[3].bindings[0].value, '#ffffff');
  assert.equal(result.nodes[1].bindings[0].value, 14);
  assert.equal(result.nodes[1].styleRefs.textStyleRef, 'title-style');
  assert.equal(result.styles[0].name, 'Action label');
  assert.equal(result.styles[0].typography.fontSize, 14);
  assert.deepEqual(result.inferred.colors, [{ value: '#123456', count: 1 }]);
  assert.deepEqual(result.inferred.fonts, []);
  assert.equal(JSON.stringify(result).includes('Other document secret'), false);
});

test('search filters by name and exact type, using returned cursors across nonmatches', () => {
  const env = setup();
  const first = readAgentDesign(env, { mode: 'search', query: 'cArD', limit: 1 });
  assert.equal(first.nodes[0].id, 'text');
  const next = readAgentDesign(env, { mode: 'search', query: 'card', offset: first.nextOffset });
  assert.deepEqual(next.nodes.map(n => n.id), ['icon']);
  assert.equal(next.nextOffset, null);
  assert.deepEqual(readAgentDesign(env, { mode: 'search', query: 'card', type: 'instance' }).nodes.map(n => n.id), ['icon']);
  assert.deepEqual(readAgentDesign(env, { mode: 'search', query: 'brand', nodeId: 'frame' }).nodes, []);
});

test('rejects off-page roots, skips wrong-page records and terminates cyclic child and variable relationships', () => {
  const env = setup();
  env.nodeById.set('hidden', { id: 'hidden', name: 'private', pageId: 'other' });
  env.childrenById.set('frame', ['hidden', 'frame']);
  env.variableById.get('surface').values[1].value.aliasId = 'surface';
  env.selectedId = 'hidden';
  assert.throws(() => readAgentDesign(env, { nodeId: 'hidden' }), /active page/);
  const result = readAgentDesign(env, { nodeId: 'frame', mode: 'context', depth: 32 });
  assert.equal(result.nodes.length, 1);
  assert.equal(result.nodes[0].bindings[0].value, undefined);
  assert.equal(result.selectedId, null);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test('does not traverse media payloads, executable source, arbitrary metadata or overlong asset references', () => {
  const env = setup();
  const record = env.nodeById.get('icon');
  record.pluginData = record;
  record.code = 'secret plugin code';
  Object.defineProperty(record, 'raw', { get() { throw Error('Binary data must not be read'); } });
  record.fills = [{ type: 'IMAGE', imageRef: 'https://example.invalid/x', imageBytes: record },
    { type: 'IMAGE', imageHash: 'data:image/png;base64,abc' }, { type: 'VIDEO', videoRef: 'v'.repeat(1e6) }];
  const output = readAgentDesign(env, { mode: 'context', nodeId: 'icon' });
  assert.doesNotMatch(JSON.stringify(output), /plugin code|imageBytes|https:|base64|vvvvvvvvvv/);
  assert.equal(output.nodes[0].fills[0].assetId, undefined);
});

test('limits huge indexed searches and resumes without replaying prior rows or enumerating the file', () => {
  let reads = 0;
  const ids = new Proxy(new Array(150000), { get(arr, prop) {
    if (prop === 'length') return arr.length;
    return 'id-' + prop;
  } });
  const env = { page: { id: 'page' }, pageNodeIds: new Map([['page', ids]]),
    nodeById: { get(id) { reads++; return { id, name: id, type: 'FRAME', parentId: 'page', pageId: 'page' }; } } };
  const missing = readAgentDesign(env, { mode: 'search', query: 'absent' });
  assert.ok(missing.scanned <= 4096 && missing.nextOffset > 0);
  assert.equal(reads, missing.scanned);
  reads = 0;
  const later = readAgentDesign(env, { mode: 'search', offset: 120000, limit: 1 });
  assert.equal(later.nodes[0].id, 'id-120000');
  assert.equal(reads, 1);
});

test('resolves shared styles per layer without claiming the first layer mode for the whole style', () => {
  const env = setup();
  env.styleNodeByRef.set('card-bg', { id: 'bg', styleType: 'FILL', fills: [{ colorVariableId: 'surface' }] });
  for (const id of ['text', 'brand']) env.nodeById.get(id).fillStyleRef = { assetId: 'card-bg' };
  const result = readAgentDesign(env, { mode: 'variables' });
  const colorFor = id => result.nodes.find(n => n.id === id).bindings.find(b => b.styleRef === 'card-bg');
  assert.equal(colorFor('text').modeId, 'dark');
  assert.equal(colorFor('text').value.r, 0.1);
  assert.equal(colorFor('brand').modeId, 'light');
  assert.equal(colorFor('brand').value, '#ffffff');
  assert.deepEqual(result.styles.find(s => s.ref === 'card-bg').bindings, [{ field: 'fills[0].color', variableId: 'surface' }]);
  assert.deepEqual(result.inferred.colors, []);
});

test('keeps literal variable values distinct from aliases and omits bound spacing from inference', () => {
  const env = setup();
  const frame = env.nodeById.get('frame');
  frame.boundVariables = { itemSpacing: { type: 'VARIABLE_ALIAS', id: 'gap' } };
  frame.variableBindings = [{ field: 'FONT_FAMILY', value: { value: 'Inter' } }];
  env.variableById.set('gap', { id: 'gap', valuesByMode: { common: { value: 8 } } });
  const result = readAgentDesign(env, { mode: 'variables', nodeId: 'frame', depth: 0 });
  assert.equal(result.nodes[0].bindings.find(b => b.field === 'itemSpacing').value, 8);
  assert.equal(result.nodes[0].bindings.some(b => b.variableId === 'Inter'), false);
  assert.deepEqual(result.inferred.spacing, [{ value: 16, count: 2 }]);
});

test('ignores stale links from a subtree to a sibling and refuses to broaden a filtered read', () => {
  const env = setup();
  env.childrenById.get('frame').push('brand');
  env.selectedId = 'brand';
  const subtree = readAgentDesign(env, { nodeId: 'frame' });
  assert.equal(subtree.selectedId, null);
  assert.equal(subtree.nodes.some(n => n.id === 'brand'), false);
  assert.deepEqual(readAgentDesign(env, { mode: 'search', query: 'https://example.invalid' }).nodes, []);
});

test('resumes very wide subtrees at requested depth without reading earlier siblings', () => {
  let reads = 0;
  const ids = new Proxy(new Array(1_500_000), { get(arr, prop) {
    return prop === 'length' ? arr.length : 'leaf' + prop;
  } });
  const env = { page: { id: 'page' }, childrenById: new Map([['root', ids]]),
    nodeById: { get(id) { reads++; return { id, parentId: id === 'root' ? 'page' : 'root', pageId: 'page' }; } } };
  const later = readAgentDesign(env, { nodeId: 'root', offset: 1_000_000, depth: 1, limit: 1 });
  assert.equal(later.nodes[0].id, 'leaf999999');
  assert.ok(reads <= 3);
  reads = 0;
  const bounded = readAgentDesign(env, { nodeId: 'root', offset: 1_000_000, depth: 32, limit: 1 });
  assert.equal(bounded.truncated, true);
  assert.match(bounded.truncationReason, /Narrow/);
  assert.ok(reads < 10_000);
});

test('paginates projected detail by size and does not skip the first unreturned node', () => {
  const env = setup();
  const ids = [];
  for (let i = 0; i < 80; i++) {
    const id = 'text-' + i;
    ids.push(id);
    env.nodeById.set(id, { id, pageId: 'page', parentId: 'frame', type: 'TEXT', text: 'a'.repeat(3000) });
  }
  env.childrenById.set('frame', ids);
  const options = { mode: 'context', nodeId: 'frame', limit: 100 };
  const first = readAgentDesign(env, options);
  assert.ok(first.nodes.length < 80 && first.nextOffset > 0);
  assert.ok(JSON.stringify(first).length < 82000);
  assert.equal(first.nodes[1].textTruncated, true);
  const later = readAgentDesign(env, { ...options, offset: first.nextOffset });
  assert.equal(later.nodes[0].id, 'text-' + (first.nodes.length - 1));
});
