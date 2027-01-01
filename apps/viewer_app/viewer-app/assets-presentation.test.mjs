import assert from 'node:assert/strict';
import test from 'node:test';
import { createAssetsPresentation } from './assets-presentation.js';
import { ASSET_LIBRARY_PRESETS } from './assets-data.js';

function fixture(options = {}) {
  const nodes = new Map([
    ['buttons', { id: 'buttons', type: 'FRAME', name: 'Buttons', description: '  Reusable controls\nfor this file.  ', privateRecord: { doNotCopy: true } }],
    ['primary', { id: 'primary', type: 'SYMBOL', name: 'Kind=Primary', variantProps: [{ value: 'Primary' }, { value: 'Large' }, { value: 'Enabled' }, { value: 'Icon' }, { value: 'Wide' }] }],
    ['secondary', { id: 'secondary', type: 'SYMBOL', name: 'Kind=Secondary', variantProps: [{ value: 'Secondary' }, { value: '' }] }],
    ['icon', { id: 'icon', type: 'SYMBOL', name: 'Icon', description: '<b>literal name</b>' }],
    ['empty', { id: 'empty', type: 'FRAME', name: 'Empty set' }],
  ]);
  const entries = [
    { id: 'buttons', nodeId: 'buttons', kind: 'set', name: 'Buttons', pageName: 'Controls', variantIds: ['primary', 'secondary'], propNames: ['Kind', 'Size', 'State', 'Icon', 'Width', 'Tone'], searchText: 'buttons controls kind size state primary secondary enabled' },
    { id: 'icon', nodeId: 'icon', kind: 'standalone', name: 'Icon', pageName: 'Icons', variantIds: [], propNames: [], searchText: 'icon icons' },
    { id: 'empty', nodeId: 'empty', kind: 'set', name: 'Empty set', pageName: 'Controls', variantIds: [], propNames: [], searchText: 'empty set controls' },
  ];
  const info = new Map(entries.map(entry => [entry.id, entry]));
  info.set('primary', { id: 'primary', nodeId: 'primary', kind: 'variant', parentSetId: 'buttons' });
  info.set('secondary', { id: 'secondary', nodeId: 'secondary', kind: 'variant', parentSetId: 'buttons' });
  const reads = { entries: 0, info: 0, nodes: 0, variables: 0, chips: 0 };
  const deps = {
    getEntries: () => { reads.entries++; return entries; }, getInfo: id => { reads.info++; return info.get(id); },
    getNode: id => { reads.nodes++; return nodes.get(id); }, getVariableCount: () => { reads.variables++; return 7; },
    nodeSummary: node => `${node?.name} summary`, variantLabel: node => node?.variantProps?.map(prop => prop.value).filter(Boolean).join(', ') || '',
    propertyChips: (values, max) => { reads.chips++; return values.length > max ? [...values.slice(0, max), `+${values.length - max}`] : values.slice(); },
    ...options,
  };
  const presentation = createAssetsPresentation(deps);
  const context = { scopeKey: 'actor:document:branch', pageId: 'page', mode: 'assets', componentQuery: '', catalogRevision: 0, editable: true };
  return { presentation, deps, entries, info, nodes, reads, context, project: (query = '', expanded = []) => presentation.project(context, query, expanded) };
}

test('inactive projection returns immutable empty metadata without reading the registry, nodes or variables', () => {
  const fail = () => { throw Error('Closed Assets scanned the native document'); };
  const projector = createAssetsPresentation({ getEntries: fail, getInfo: fail, getNode: fail, getVariableCount: fail });
  const a = projector.project({ mode: 'none', scopeKey: 'one' }, 'query', ['anything']);
  const b = projector.project({ mode: 'none', scopeKey: 'two' });
  assert.equal(a, b); assert.deepEqual(a.validSetIds, []); assert.equal(a.localCount, 0);
  assert.ok(Object.isFrozen(a)); assert.ok(Object.isFrozen(a.libraries));
});

test('landing exposes only existing placeholder library cards and local index mapping, with no source-node walk', () => {
  const h = fixture(), result = h.project();
  assert.deepEqual(result.libraries, ASSET_LIBRARY_PRESETS.map((preset, index) => ({ key: preset.key, name: preset.name, components: preset.components, art: preset.art, nodeId: h.entries[index].nodeId })));
  assert.equal(result.localCount, 3); assert.equal(result.variableCount, 7); assert.deepEqual(result.validSetIds, ['buttons', 'empty']);
  assert.equal(h.reads.nodes, 0); assert.equal(h.reads.info, 0); assert.equal(h.reads.entries, 1); assert.equal(h.reads.variables, 1);
  assert.equal('remoteConnected' in result.libraries[0], false); assert.equal('thumbnailUrl' in result.libraries[0], false);
  h.entries.splice(1); const shorter = h.project(); assert.equal(shorter.libraries[1].nodeId, ''); assert.equal(shorter.libraries[1].components, ASSET_LIBRARY_PRESETS[1].components);
});

test('Assets uses ranked plural/token search and first variant insertion while Components keeps native family substring filtering', () => {
  const h = fixture(), result = h.project('button');
  assert.deepEqual(result.results.map(item => item.id), ['buttons']); assert.equal(result.results[0].sourceId, 'primary');
  assert.equal(result.results[0].kind, 'set'); assert.equal(result.results[0].variantCount, 2); assert.equal(result.results[0].canInsert, true);
  assert.deepEqual(h.project('enabled buttons').results.map(item => item.id), ['buttons']);
  assert.deepEqual(h.project('no such component').results, []);
  h.context.mode = 'components'; h.context.componentQuery = 'enabled buttons';
  assert.deepEqual(h.project().sections, [], 'Components retains contiguous family substring semantics');
  h.context.componentQuery = 'PRIMARY'; const components = h.project();
  assert.deepEqual(components.sections[0].rows.map(row => row.id), ['buttons', 'primary', 'secondary']);
  assert.equal(components.sections[0].rows[0].expanded, true, 'A matching family reveals all direct variants');
  assert.equal(components.totalComponents, 3); assert.equal(components.familyCount, 1); assert.equal(components.variantCount, 2);
});

test('search rank is stable and retains the native 100-result cap', () => {
  const h = fixture(); h.entries.splice(0); h.info.clear(); h.nodes.clear();
  for (let i = 0; i < 130; i++) {
    const entry = { id: `item-${i}`, nodeId: `item-${i}`, kind: 'standalone', name: i === 129 ? 'Button' : `Button ${i}`, searchText: 'button', variantIds: [] };
    h.entries.push(entry); h.nodes.set(entry.id, { id: entry.id, type: 'SYMBOL', name: entry.name }); h.info.set(entry.id, entry);
  }
  const results = h.project('buttons').results;
  assert.equal(results.length, 100); assert.equal(results[0].id, 'item-129'); assert.equal(results[1].id, 'item-0'); assert.equal(results.at(-1).id, 'item-98');
});

test('Components projects explicit hierarchy, summaries and native chip overflow without transporting markup or source records', () => {
  const h = fixture(); h.context.mode = 'components';
  const result = h.project('', ['buttons']), [sets, standalone] = result.sections;
  assert.equal(sets.label, 'Local components'); assert.equal(standalone.label, 'Standalone components');
  assert.deepEqual(sets.rows.map(row => [row.id, row.parentSetId]), [['buttons', ''], ['primary', 'buttons'], ['secondary', 'buttons'], ['empty', '']]);
  assert.equal(sets.rows[0].summary, '2 variants · Controls'); assert.deepEqual(sets.rows[0].chips, ['Kind', 'Size', 'State', 'Icon', 'Width', '+1']);
  assert.deepEqual(sets.rows[1].chips, ['Primary', 'Large', 'Enabled', 'Icon', '+1']);
  assert.equal(standalone.rows[0].summary, 'Icon summary'); assert.equal(standalone.rows[0].kind, 'standalone');
  assert.equal(result.familyCount, 3); assert.equal(result.variantCount, 2);
  assert.equal(sets.count, 3, 'Native count is two family blocks plus one joined variant block, not four rows');
  assert.equal(JSON.stringify(result).includes('privateRecord'), false);
  assert.equal('node' in sets.rows[0], false); assert.equal('html' in sets.rows[0], false); assert.equal('glyphMarkup' in sets.rows[0], false);
  assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(sets.rows)); assert.ok(Object.isFrozen(sets.rows[0].properties));
  h.entries[0].propNames[0] = 'Mutated'; h.nodes.get('primary').variantProps[0].value = 'Changed';
  assert.equal(sets.rows[0].properties[0], 'Kind'); assert.equal(sets.rows[1].chips[0], 'Primary');
});

test('empty disclosed sets preserve native joined-block count; whitespace does not force Components expansion', () => {
  const h = fixture(); h.context.mode = 'components'; h.context.componentQuery = '   ';
  let result = h.project(); assert.equal(result.sections[0].rows[0].expanded, false); assert.equal(result.sections[0].count, 2);
  result = h.project('', ['empty']); assert.equal(result.sections[0].rows.at(-1).expanded, true); assert.equal(result.sections[0].count, 3);
});

test('details use literal names, trimmed source description and full property names; variant-only and removed entries fail closed', () => {
  const h = fixture(), details = h.presentation.details('buttons');
  assert.equal(details.description, 'Reusable controls\nfor this file.'); assert.equal(details.properties.length, 6);
  assert.equal(details.sourceId, 'primary'); assert.equal(details.kind, 'set'); assert.equal(h.presentation.details('icon').description, '<b>literal name</b>');
  assert.equal(h.presentation.details('primary'), null); assert.equal(h.presentation.details('unknown'), null);
  assert.ok(Object.isFrozen(details)); assert.ok(Object.isFrozen(details.properties));
  h.nodes.get('buttons').description = 'New description'; assert.equal(details.description, 'Reusable controls\nfor this file.');
  assert.equal(h.presentation.details('buttons').description, 'New description');
  h.nodes.delete('buttons'); assert.equal(h.presentation.details('buttons'), null); assert.equal(h.presentation.hasEntry('buttons'), false);
});

test('insertion capability requires an actual SYMBOL source and never invents a later eligible variant', () => {
  const h = fixture(); h.nodes.get('primary').type = 'COMPONENT';
  const result = h.project('buttons').results[0];
  assert.equal(result.sourceId, 'primary'); assert.equal(result.canInsert, false); assert.equal(result.sourceVersion, '');
  assert.equal(h.presentation.sourceVersion('buttons'), ''); assert.equal(h.presentation.sourceVersion('primary'), '');
  h.nodes.delete('primary'); assert.equal(h.presentation.details('buttons').canInsert, false);
  assert.equal(h.presentation.sourceVersion('secondary').length > 0, true);
  assert.equal(h.presentation.hasEntry('primary'), false);
});

test('source versions stay stable across reads and metadata projection but change on actual same-ID record replacement', () => {
  const h = fixture(), before = h.presentation.sourceVersion('primary');
  for (let i = 0; i < 5; i++) { h.project('buttons'); assert.equal(h.presentation.sourceVersion('primary'), before); }
  const untouched = h.presentation.sourceVersion('secondary');
  h.nodes.set('primary', { ...h.nodes.get('primary') });
  assert.notEqual(h.presentation.sourceVersion('primary'), before); assert.equal(h.presentation.sourceVersion('secondary'), untouched);
  assert.equal(h.project('buttons').results[0].sourceVersion, h.presentation.sourceVersion('primary'));
});

test('authoritative source revisions cover in-place edits and combine with record replacement identity', () => {
  const revisions = new Map([['primary', 0], ['secondary', 4], ['buttons', 2]]);
  const h = fixture({ getSourceVersion: id => revisions.get(id) });
  const before = h.presentation.sourceVersion('primary'); assert.notEqual(before, '', 'Revision zero is valid');
  h.nodes.get('primary').name = 'Renamed in place'; assert.equal(h.presentation.sourceVersion('primary'), before);
  revisions.set('primary', 1); const edited = h.presentation.sourceVersion('primary'); assert.notEqual(edited, before);
  h.nodes.set('primary', { ...h.nodes.get('primary') }); assert.notEqual(h.presentation.sourceVersion('primary'), edited);
  revisions.delete('primary'); assert.equal(h.presentation.sourceVersion('primary'), '');
});

test('identical projection preserves rows and arrays; a touched source changes only its metadata and section ancestors', () => {
  const h = fixture(); h.context.mode = 'components';
  const before = h.project('', ['buttons']); const again = h.project('', ['buttons']); assert.equal(again, before);
  h.nodes.get('primary').name = 'Changed primary';
  const after = h.project('', ['buttons']);
  assert.notEqual(after, before); assert.notEqual(after.sections[0].rows[1], before.sections[0].rows[1]);
  assert.equal(after.sections[0].rows[0], before.sections[0].rows[0]); assert.equal(after.sections[0].rows[2], before.sections[0].rows[2]);
  assert.equal(after.sections[1], before.sections[1]); assert.equal(after.validSetIds, before.validSetIds);
  h.context.scopeKey = 'replacement-document'; assert.notEqual(h.project('', ['buttons']).sections[0].rows[0], after.sections[0].rows[0]);
});

test('catalog removals prune live disclosure metadata and cannot return cached removed rows or details', () => {
  const h = fixture(); h.context.mode = 'components'; h.project('', ['buttons']); h.presentation.details('buttons');
  h.entries.splice(0, 1); h.info.delete('buttons');
  const after = h.project('', ['buttons']); assert.deepEqual(after.validSetIds, ['empty']);
  assert.equal(after.sections.flatMap(section => section.rows).some(row => row.id === 'buttons' || row.id === 'primary'), false);
  assert.equal(h.presentation.details('buttons'), null);
});

test('cheap source/details membership reads do not enumerate the registry or accept arbitrary kinds', () => {
  const h = fixture(); h.presentation.details('buttons'); h.presentation.sourceVersion('primary'); h.presentation.hasEntry('primary');
  assert.equal(h.reads.entries, 0); assert.equal(h.reads.variables, 0);
  h.info.set('foreign', { kind: 'foreign', nodeId: 'foreign' }); h.nodes.set('foreign', { id: 'foreign', type: 'SYMBOL' });
  assert.equal(h.presentation.hasEntry('foreign'), false); assert.equal(h.presentation.details('foreign'), null);
});
