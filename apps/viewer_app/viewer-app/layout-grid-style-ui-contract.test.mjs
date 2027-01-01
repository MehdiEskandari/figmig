import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  gridStyleCatalogEntries,
} from '../data/layout-guide-catalog.js';
import { createInspectorGuidesPresentation } from './inspector-guides-presentation.js';
import { renderGuideSnapshot } from './inspector-guides-react-test-support.mjs';
import { variableDefinitionAvailableForBinding } from '../data/variable-lifecycle.js';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const digitalHealthGridStyle = {
  id: '1:3',
  name: 'Grid',
  type: 'FRAME',
  styleType: 'GRID',
  key: '354e2f9a66a8233f84186c2909df89b7a4bfa90c',
  version: '9:1',
  isPublishable: false,
  sourceLibraryKey: null,
  layoutGrids: [{
    pattern: 'COLUMNS',
    type: 'COLUMNS',
    alignment: 'STRETCH',
    visible: true,
    count: 4,
    sectionCount: 4,
    sectionSize: 10,
    gutterSize: 16,
    margin: 20,
    offset: 20,
    color: 'rgba(255, 0, 0, 0.1)',
  }],
};

const digitalHealthConsumer = {
  id: '1:20235',
  name: 'Patient View-Home, Daily Tracker',
  type: 'FRAME',
  gridStyleRef: {
    assetId: `${digitalHealthGridStyle.key}@${digitalHealthGridStyle.version}`,
    key: digitalHealthGridStyle.key,
    version: digitalHealthGridStyle.version,
  },
  layoutGrids: digitalHealthGridStyle.layoutGrids,
};

test('GRID catalog keeps the Digital Health local unpublished style and rejects negative records', () => {
  const entries = gridStyleCatalogEntries([
    { ...digitalHealthGridStyle, sortPosition: 'B' },
    { ...digitalHealthGridStyle, id: 'remote-duplicate', remote: true, sourceLibraryKey: 'library', sortPosition: 'A' },
    { id: 'deleted-grid', name: 'Deleted', styleType: 'GRID', isSoftDeleted: true },
    { id: 'effect', name: 'Grid', styleType: 'EFFECT' },
    { id: '', name: 'Missing identity', styleType: 'GRID' },
  ]);

  assert.deepEqual(entries.map((style) => style.id), ['1:3']);
  assert.equal(entries[0].isPublishable, false);
});

test('layout-guide number picker excludes soft-deleted variables and owning collections in both search and fallback paths', () => {
  const activeCollection = { id: '3148:30', name: 'Primitive [ Level 1 ]' };
  const deletedCollection = { id: '4927:20196', name: 'numbers', isSoftDeleted: true };
  const available = {
    id: 'available-spacing',
    name: 'Spacing/Available',
    collectionId: activeCollection.id,
    resolvedType: 'FLOAT',
    values: [{ value: { numberValue: 8 } }],
  };
  const softDeleted = {
    id: '3150:885',
    name: 'Spacing/Spacing-28',
    collectionId: activeCollection.id,
    resolvedType: 'FLOAT',
    isSoftDeleted: true,
    values: [{ value: { numberValue: 28 } }],
  };
  const hiddenByCollection = {
    id: '4927:20198',
    name: 'spacing/base',
    collectionId: deletedCollection.id,
    resolvedType: 'FLOAT',
    values: [{ value: { numberValue: 4 } }],
  };
  const variables = [available, softDeleted, hiddenByCollection];
  const collections = new Map([[activeCollection.id, activeCollection], [deletedCollection.id, deletedCollection]]);
  const project = createInspectorGuidesPresentation({ rgbaParts: () => ({ a: .1 }), rgbaToHex: () => '#ff0000', formatMetric: String,
    resolveStyleNode: () => null, getContext: () => ({ editable: true }), styleMatches: () => false,
    compatibleVariable: (variable, collections) => ['FLOAT', 'NUMBER'].includes(variable.resolvedType) && variableDefinitionAvailableForBinding(variable, collections),
    variableNumber: (_node, id) => variables.find(variable => variable.id === id).values[0].value.numberValue,
    variableName: variable => variable.name, variableCollectionName: variable => collections.get(variable.collectionId)?.name || '' });
  const row = { type: 'COLUMNS', count: 4, size: 10, margin: 20, gutter: 16, visible: true, color: 'rgba(255,0,0,.1)' };
  const node = { id: 'frame', layoutGrids: [row] };
  const snapshot = project({ representative: node, resolvedRows: [row], visible: true, mixed: false, canApplyStyle: true,
    targets: [{ model: node, resolvedRows: [row] }], resources: { variables: new Map(variables.map(variable => [variable.id, variable])), collections, styles: new Map() } });
  assert.deepEqual(snapshot.variables.map(variable => variable.id), ['available-spacing']);
  const markup = renderGuideSnapshot(snapshot, { kind: 'variables', index: 0, field: 'margin', parent: true });
  assert.match(markup, /Spacing\/Available/);
  assert.doesNotMatch(markup, /Spacing\/Spacing-28|spacing\/base/);
});

test('linked Digital Health GRID consumers expose their active style chip and accessible Apply styles option', () => {
  for (const id of ['1:20235', '1:20307', '1:20378']) {
    const node = { ...digitalHealthConsumer, id }, resolvedRows = node.layoutGrids;
    const project = createInspectorGuidesPresentation({ rgbaParts: () => ({ a: 0.1 }), rgbaToHex: () => '#ff0000', formatMetric: String,
      resolveStyleNode: () => digitalHealthGridStyle, getContext: () => ({ editable: true }),
      styleMatches: (ref, style) => ref?.assetId === `${style.key}@${style.version}`, compatibleVariable: () => false });
    const section = renderGuideSnapshot(project({ representative: node, resolvedRows, visible: true, mixed: false, canApplyStyle: true,
      targets: [{ model: node, resolvedRows }], resources: { variables: new Map(), collections: new Map(), styles: new Map([[digitalHealthGridStyle.id, digitalHealthGridStyle]]) } }));
    assert.match(section, /data-inspector-guides="react"/);
    assert.match(section, /data-design-menu-trigger="layout-guide-apply-styles"/);
    assert.match(section, /aria-expanded="false"/);
    assert.match(section, /aria-current="true"/);
    assert.match(section, /Layout guide style: Grid/);
    assert.match(section, /design-effect-consumed-style-name">Grid</);
    assert.doesNotMatch(section, /data-design-grid-style-detach/);
  }

  const row = digitalHealthConsumer.layoutGrids[0];
  const popup = renderGuideSnapshot({ visible: true, editable: true, rows: [{ ...row, fields: {}, label: '4 columns' }],
    styleName: 'Grid', variables: [], styles: [{ id: '1:3', name: 'Grid', active: true }] }, { kind: 'styles', index: -1 });
  assert.match(popup, /role="dialog" aria-label="Layout guide styles"/);
  assert.match(popup, /role="listbox" aria-label="Layout guide styles"/);
  assert.match(popup, /data-design-grid-style-id="1:3"/);
  assert.match(popup, /aria-selected="true"/);
  assert.doesNotMatch(popup, /data-design-grid-style-detach/);
});

test('local style catalog visibility treats only current-file unpublished GRID styles as discoverable', () => {
  const source = functionSource('localStyleNodes', 'styleRefForNode');
  const localStyleNodes = new Function('nodes', `${source}; return localStyleNodes;`)([
    digitalHealthGridStyle,
    { ...digitalHealthGridStyle, id: 'remote-grid', name: 'Remote grid', sourceLibraryKey: 'library', remote: true },
    { ...digitalHealthGridStyle, id: 'deleted-grid', name: 'Deleted grid', isSoftDeleted: true },
    {
      id: 'remote-private-fill',
      name: 'Remote private color',
      styleType: 'FILL',
      isPublishable: false,
      sourceLibraryKey: 'library',
      remote: true,
    },
  ]);

  assert.deepEqual(localStyleNodes('GRID').map((style) => style.id), ['1:3']);
  assert.deepEqual(localStyleNodes('FILL'), []);
});

test('GRID style creation preserves guide payload and never falls through to a fill style', () => {
  const source = functionSource('createLocalStyleNode', 'syncStyleNodeRecord');
  const createLocalStyleNode = new Function(
    'nextDocumentStyleName',
    'textStyleVariableBindings',
    'cloneStylePaintsForNode',
    'textFontWeight',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${source}; return createLocalStyleNode;`,
  )(
    () => 'Grid',
    () => [],
    () => [],
    () => 400,
    (effects) => effects,
    (guide) => ({ ...guide, normalized: true }),
  );

  const created = createLocalStyleNode('GRID', 'Mobile grid', digitalHealthConsumer);
  assert.equal(created.type, 'FRAME');
  assert.equal(created.styleType, 'GRID');
  assert.deepEqual(created.fills, []);
  assert.deepEqual(created.layoutGrids, [{
    ...digitalHealthGridStyle.layoutGrids[0],
    normalized: true,
  }]);
  assert.notEqual(created.layoutGrids, digitalHealthConsumer.layoutGrids);

  // Page styles now enter through the installed React catalog's native command
  // adapter. The superseded delegated DOM handler is no longer an active owner.
  const pageCreateStart = viewerSource.indexOf("if (command.kind === 'style-create') {");
  const pageCreateEnd = viewerSource.indexOf('const style = source.styles.records.find', pageCreateStart);
  assert.notEqual(pageCreateStart, -1);assert.ok(pageCreateEnd > pageCreateStart);
  const pageCreateSource = viewerSource.slice(pageCreateStart, pageCreateEnd);
  assert.match(pageCreateSource, /grid:\s*'GRID'/);
  assert.match(pageCreateSource, /createDocumentStyleFromSelection\(kind, kind === 'FILL' \? 'fills' : ''\)/);
});

test('viewer wires the GRID inspector to captured native commands instead of delegated legacy markup', () => {
  assert.match(viewerSource, /createInspectorGuidesCommands\(/);
  assert.match(viewerSource, /project: createInspectorGuidesPresentation\(/);
  assert.doesNotMatch(viewerSource, /createLayoutGuideSectionRenderer|getLayoutGuideSectionRenderer/);
});

test('GRID picker preserves active/empty readonly options in its installed React presentation', () => {
  const snapshot = { visible: true, editable: false, rows: [], styleName: '', variables: [], styles: [{ id: 'grid', name: 'Grid', active: true }] };
  const popup = renderGuideSnapshot(snapshot, { kind: 'styles', index: -1 });
  assert.match(popup, /data-design-grid-style-id="grid"/);
  assert.match(popup, /aria-selected="true"/);
  assert.match(popup, /disabled=""/);
  const empty = renderGuideSnapshot({ ...snapshot, styles: [] }, { kind: 'styles', index: -1 });
  assert.match(empty, /No layout guide styles found/);
});
