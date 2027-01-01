import assert from 'node:assert/strict';
import test from 'node:test';
import { createInspectorAppearanceVisibilityCatalog } from './inspector-appearance-visibility-catalog.js';
import { textVariablePickerMarkup } from './text-variable-picker.js';
import { createVariableIdentityMap, createVariableResolver } from '../data/variable-resolver.js';
import { variableBindingScalar } from '../data/variable-consumption.js';
import { resolveActiveVariableModes } from '../data/variable-mode-resolution.js';
import { appearanceVariableBindingForProperty } from '../inspector/appearance-variable-binding-utils.js';

const node = aliasId => ({ id: 'shape', type: 'RECTANGLE', pageId: 'page', visible: true,
  ...(aliasId ? { variableBindings: [{ field: 'VISIBLE', value: { type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId } }] } : {}) });
const bool = (id, collectionId = 'theme', value = true, extra = {}) => ({ id, name: id,
  collectionId, resolvedType: 'BOOLEAN', values: [{ modeId: 'light', value }], ...extra });
const input = (source = node(), extra = {}) => ({ active: true, route: 'node', editable: true, node: source, ...extra });
function harness(variables, collections = [{ id: 'theme', name: 'Theme', defaultModeId: 'light' }]) {
  const reads = { variables: 0, collections: 0, identity: 0 }, identities = createVariableIdentityMap(variables);
  const owner = createInspectorAppearanceVisibilityCatalog({ getVariables: () => { reads.variables++;return variables; },
    getCollections: () => { reads.collections++;return collections; }, variableById: { get(id) { reads.identity++;return identities.get(id); } } });
  return { owner, reads, variables, collections, identities };
}
const decode = value => value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
function nativeRows(h, { activeVariableId = '', query = '', sourceId = 'ALL_LIBRARIES' } = {}) {
  const html = textVariablePickerMarkup({ anchorRect: { left: 1000, bottom: 100 }, viewportWidth: 1200, viewportHeight: 800,
    variables: h.variables, collections: h.collections, bindingTarget: 'visibility', activeVariableId, query, collectionId: sourceId, showCreateAction: false });
  return [...html.matchAll(/<button\b([^>]*data-design-visibility-variable-id="([^"]*)"[^>]*)>([\s\S]*?)<\/button>/g)].map(([, attrs, id, content]) => ({
    id: decode(id), leaf: decode(content.match(/class="design-text-variable-row-name">([^<]*)</)[1]),
    value: decode(content.match(/class="design-text-variable-row-value">([^<]*)</)[1]),
    selected: attrs.includes('aria-selected="true"'), disabled: attrs.includes('aria-disabled="true"'),
  }));
}
const comparable = result => result.rows.map(({ id, leaf, value, selected, disabled }) => ({ id, leaf, value, selected, disabled }));
const assertFrozen = value => { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true);Object.values(value).forEach(assertFrozen); } };

test('inactive, point/player, local and readonly visibility catalogs stay cold before every native index read', () => {
  const fail = () => { throw Error('cold catalog traversed native data'); };
  const catalog = createInspectorAppearanceVisibilityCatalog({ getVariables: fail, getCollections: fail, variableById: { get: fail } });
  const poison = new Proxy({}, { get: fail });
  for (const request of [null, { active: false, node: poison }, input(poison, { route: 'vector-point' }), input(poison, { route: 'player' }),
    input(poison, { editable: false }), input(poison, { visibilityVariableAvailable: false }), input({ sourceLocalObjectId: 'local' }), input(null)]) {
    const result = catalog.read(request);assert.deepEqual(result, { rows: [], collections: [], sources: [], detachable: false });assertFrozen(result);
  }
});

test('Boolean type, scopes and publishability follow the real native visibility renderer', () => {
  const h = harness([bool('true'), bool('false', 'theme', { boolValue: false }), bool('string', 'theme', 'text', { resolvedType: 'STRING' }),
    bool('number', 'theme', 1, { resolvedType: 'NUMBER' }), bool('color', 'theme', '#fff', { resolvedType: 'COLOR' }),
    bool('scoped', 'theme', true, { scopes: ['OPACITY'] }), bool('unpublished', 'theme', true, { isPublishable: false }),
    bool('soft', 'theme', true, { isSoftDeleted: true }), bool('lowercase', 'theme', true, { resolvedType: 'boolean' })]);
  const result = h.owner.read(input());assert.deepEqual(comparable(result), nativeRows(h));
  assert.deepEqual(result.rows.map(row => row.id), ['false', 'lowercase', 'true']);
  assert.deepEqual(result.rows.map(row => row.value), ['False', 'True', 'True']);assertFrozen(result);
});

test('native collection priority, nested folders and sort positions survive a scalar-only projection', () => {
  const collections = [{ id: 'plain', name: 'Primitive', sourceLibraryName: 'Actual Imported Library' },
    { id: 'tokens', name: 'Tokens' }, { id: 'theme', name: 'Theme' }, { id: 'mapped', name: 'Mapped' }];
  const h = harness([bool('leaf-z', 'theme', true, { name: 'Controls/Nested/Zed', sortPosition: 'b' }),
    bool('leaf-a', 'theme', false, { name: 'Controls/Nested/Alpha', sortPosition: 'a' }),
    bool('other', 'theme', true, { name: 'Other/Leaf', sortPosition: '0' }), bool('token', 'tokens'),
    bool('primitive', 'plain'), bool('mapped', 'mapped')], collections);
  const result = h.owner.read(input());assert.deepEqual(comparable(result), nativeRows(h));
  assert.deepEqual(result.collections.map(row => row.id), ['theme', 'mapped', 'tokens', 'plain']);
  assert.deepEqual(result.rows.slice(0, 3).map(row => [row.id, row.folder]), [['other', 'Other'], ['leaf-a', 'Controls/Nested'], ['leaf-z', 'Controls/Nested']]);
  assert.equal(result.rows.at(-1).sourceLibraryName, 'Actual Imported Library');
  for (const query of ['Theme', 'nested/alpha', 'false', 'missing']) assert.deepEqual(comparable(h.owner.read(input(), query)), nativeRows(h, { query }));
});

test('source choices are library-source IDs, never collection filters or invented external definitions', () => {
  const h = harness([bool('local', 'theme'), bool('loaded-remote', 'imported')], [{ id: 'theme', name: 'Theme' }, { id: 'imported', name: 'Colors', sourceLibraryName: 'Observed Library' }]);
  for (const sourceId of ['ALL_LIBRARIES', 'LOCAL_FILE']) {
    const result = h.owner.read(input(), '', sourceId);assert.deepEqual(comparable(result), nativeRows(h, { sourceId }));
    assert.equal(result.rows.length, 2, 'preserve the shared native loaded-definition scope');
    assert.deepEqual(result.sources.filter(row => !row.divider).map(row => row.id), ['ALL_LIBRARIES', 'LOCAL_FILE']);
  }
  const before = { ...h.reads };
  for (const sourceId of ['theme', 'imported', 'IOS_27', 'MATERIAL_3', 'SIMPLE_DESIGN', 'unknown']) {
    assert.equal(h.owner.read(input(), '', sourceId).rows.length, 0);assert.equal(nativeRows(h, { sourceId }).length, 0);
  }
  assert.deepEqual(h.reads, before, 'unsupported sources do not traverse catalogs');
});

test('only the actually bound unavailable Boolean remains visible and disabled', () => {
  for (const mode of ['variable', 'collection', 'unpublished']) {
    const dead = bool('deleted', 'dead', false, mode === 'variable' ? { isSoftDeleted: true } : mode === 'unpublished' ? { isPublishable: false } : {});
    const h = harness([dead, bool('live')], [{ id: 'theme', name: 'Theme' }, { id: 'dead', name: 'Unavailable', ...(mode === 'collection' ? { isSoftDeleted: true } : {}) }]);
    assert.deepEqual(h.owner.read(input()).rows.map(row => row.id), ['live']);
    const result = h.owner.read(input(node('deleted')));
    assert.deepEqual(comparable(result), nativeRows(h, { activeVariableId: 'deleted' }));
    assert.equal(result.rows.find(row => row.id === 'deleted').disabled, true);assert.equal(result.rows.find(row => row.id === 'deleted').selected, true);
    assert.equal(result.detachable, true);
  }
});

test('bound scoped Boolean follows native inspectability, while wrong-type and missing references only expose detach', () => {
  const h = harness([bool('scoped', 'theme', true, { scopes: ['OPACITY'] }), bool('wrong', 'theme', 'text', { resolvedType: 'STRING' })]);
  const scoped = h.owner.read(input(node('scoped')));assert.deepEqual(comparable(scoped), nativeRows(h, { activeVariableId: 'scoped' }));
  assert.equal(scoped.rows[0].disabled, false, 'active scoped Boolean is retained by native picker policy');
  for (const id of ['wrong', 'missing']) { const result = h.owner.read(input(node(id)));assert.equal(result.rows.length, 0);assert.equal(result.detachable, true); }
});

test('published bound identity selects its canonical row through the actual native identity map', () => {
  const variable = bool('canonical', 'theme', true, { key: 'published-key', identityAliases: ['older-id'], isSoftDeleted: true });
  const h = harness([variable, bool('other')]);
  for (const id of ['canonical', 'published-key', 'older-id']) {
    const request = input(node(id));assert.equal(appearanceVariableBindingForProperty(request.node, 'visibility').aliasId, id);
    const result = h.owner.read(request);assert.equal(result.rows.find(row => row.id === 'canonical').selected, true);
    assert.deepEqual(comparable(result), nativeRows(h, { activeVariableId: variable.id }));
  }
  const collision = harness([bool('a', 'theme', true, { key: 'collision' }), bool('b', 'theme', false, { key: 'collision' })]);
  assert.equal(collision.owner.read(input(node('collision'))).rows.some(row => row.selected), false, 'ambiguous identities never choose an arbitrary row');
});

test('catalog output is detached immutable scalar metadata and fresh reads observe source changes', () => {
  const variable = bool('visible', 'theme', { boolValue: true }, { name: 'Controls/Shown', privateMetadata: { secret: 'do-not-transport' } });
  const h = harness([variable]), result = h.owner.read(input(node('visible')));assertFrozen(result);
  variable.name = 'Controls/Renamed';variable.values[0].value.boolValue = false;h.collections[0].name = 'Updated';
  assert.equal(result.rows[0].leaf, 'Shown');assert.equal(result.rows[0].value, 'True');assert.equal(result.rows[0].collectionName, 'Theme');
  assert.equal(JSON.stringify(result).includes('do-not-transport'), false);assert.equal(JSON.stringify(result).includes('variableBindings'), false);
  const next = h.owner.read(input());assert.equal(next.rows[0].leaf, 'Renamed');assert.equal(next.rows[0].value, 'False');assert.equal(next.rows[0].collectionName, 'Updated');
});


test('stored picker preview stays distinct from native active-mode/alias resolution used by the binding command', () => {
  const collections = [{ id: 'theme', name: 'Theme', defaultModeId: 'light', modes: [{ id: 'light' }, { id: 'dark' }] }];
  const resolver = createVariableResolver({ variableCollections: collections, variables: [
    bool('terminal', 'theme', { boolValue: true }, { values: [{ modeId: 'light', value: { boolValue: true } }, { modeId: 'dark', value: { boolValue: false } }] }),
    bool('alias', 'theme', { type: 'ALIAS', aliasId: 'terminal' }),
  ] });
  const h = harness(resolver.getAllVariables(), resolver.getAllCollections());
  const selected = { ...node('alias'), variableModeBySet: [{ setId: 'theme', modeId: 'dark' }] };
  const catalog = h.owner.read(input(selected));assert.deepEqual(comparable(catalog), nativeRows(h, { activeVariableId: 'alias' }));
  assert.equal(catalog.rows.find(row => row.id === 'terminal').value, 'True', 'native picker displays the first stored scalar');
  assert.equal(catalog.rows.find(row => row.id === 'alias').value, '', 'do not invent a stored scalar for an alias definition');
  assert.equal(catalog.rows.find(row => row.id === 'alias').selected, true, 'selection names the bound alias, not its terminal');
  const modes = resolveActiveVariableModes(selected, { nodeById: new Map([[selected.id, selected]]), pageById: new Map() });
  const binding = appearanceVariableBindingForProperty(selected, 'visibility');
  assert.equal(variableBindingScalar(binding.binding, modes, resolver.resolveValue), false, 'binding command resolves the current mode through the actual native resolver');
  assert.deepEqual(comparable(h.owner.read(input(selected), 'true')), nativeRows(h, { activeVariableId: 'alias', query: 'true' }), 'search follows native stored preview semantics');
});
