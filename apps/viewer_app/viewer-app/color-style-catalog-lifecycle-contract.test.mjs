import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPageStyle, readStyleCatalog } from './style-catalog-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const parserSource = readFileSync(new URL('../../../parse_canvas.cjs', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

const digitalHealthColorStyle = {
  id: '1:1559',
  name: 'Labels/Primary',
  type: 'ROUNDED_RECTANGLE',
  styleType: 'FILL',
  key: '3ac7ed558cb9313750c554b85843789ecd0b8ea5',
  version: '3083:332',
  isPublishable: false,
  sourceLibraryKey: null,
  remote: null,
  fills: [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(0, 0, 0, 1)',
    colorVariableId: '690043185feb027275f6d6e9d55eb75a2a3238d5',
    blendMode: 'NORMAL',
  }],
};

const digitalHealthColorConsumer = {
  id: '1:20286',
  name: 'Buttons/Button',
  type: 'INSTANCE',
  fillStyleRef: {
    assetId: `${digitalHealthColorStyle.key}@${digitalHealthColorStyle.version}`,
    key: digitalHealthColorStyle.key,
    version: digitalHealthColorStyle.version,
  },
  fills: [{
    type: 'SOLID',
    opacity: 1,
    color: 'rgba(127, 86, 217, 1)',
    colorVariableId: '0234552dc66b657d2a26deb3d2cc9d571475d115',
    blendMode: 'NORMAL',
  }],
};

test('parser contract preserves Color style definitions and linked fill/stroke identity', () => {
  assert.match(
    parserSource,
    /fillStyleRef:\s*summarizeStyleRef\(entry\?\.styleIdForFill\)/,
  );
  assert.match(
    parserSource,
    /strokeStyleRef:\s*summarizeStyleRef\(entry\?\.styleIdForStrokeFill\)/,
  );
  assert.match(parserSource, /styleType:\s*node\.styleType \|\| null/);
  assert.match(parserSource, /fills,\s*[\s\S]*styleType:/);
  assert.match(parserSource, /isPublishable:\s*typeof node\.isPublishable === 'boolean'/);
  assert.match(parserSource, /sourceLibraryKey:\s*node\.sourceLibraryKey \|\| null/);
});

test('Digital Health local unpublished Color style is catalog-visible while negative records stay hidden', () => {
  const source = functionSource('localStyleNodes', 'styleRefForNode');
  const localStyleNodes = new Function('nodes', `${source}; return localStyleNodes;`)([
    digitalHealthColorStyle,
    {
      ...digitalHealthColorStyle,
      id: 'remote-unpublished',
      name: 'Remote unpublished',
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
    {
      ...digitalHealthColorStyle,
      id: 'soft-deleted',
      name: 'Soft deleted',
      isSoftDeleted: true,
    },
    {
      id: 'private-text',
      name: 'Private text',
      styleType: 'TEXT',
      isPublishable: false,
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
  ]);

  assert.deepEqual(localStyleNodes('FILL').map((style) => style.id), ['1:1559']);
  assert.deepEqual(localStyleNodes('TEXT'), []);
});

test('paint Libraries catalog consumes localStyleNodes and marks the exact consumer identity active', () => {
  const pickerSource = functionSource('designFillColorPickerMarkup', 'designEffectColorPickerMarkup');
  assert.match(
    pickerSource,
    /const documentFillStyles = \(showDocumentLibraries \? localStyleNodes\('FILL'\) : \[\]\)/,
  );
  assert.match(
    pickerSource,
    /activeEditor\.collection === 'strokes' \? node\?\.strokeStyleRef : node\?\.fillStyleRef/,
  );
  assert.match(pickerSource, /data-design-action="apply-document-style"/);
  assert.match(pickerSource, /data-design-value="\$\{escapeHtml\(style\.id\)\}"/);
  assert.match(
    pickerSource,
    /data-design-style-collection="\$\{activeEditor\.collection === 'strokes' \? 'strokes' : 'fills'\}"/,
  );

  const catalog = readStyleCatalog(viewerSource, [digitalHealthColorStyle, digitalHealthColorConsumer]);
  const group = catalog.readPageStyleCatalogSource().groups.find(group => group.kind === 'color');
  assert.equal(group.rows.find(row => !row.folderKey).id, digitalHealthColorStyle.id);
  assert.equal(catalog.resolveStyleNode(digitalHealthColorConsumer.fillStyleRef), digitalHealthColorStyle);
  assert.equal(catalog.resolveStyleNode({ nodeId: 'other' }), null);
});

test('Color application mutates only the requested paint collection and keeps history, persistence, and hydration owners', () => {
  const patchSource = functionSource('paintStylePatch', 'effectStylePatch');
  const paintStylePatch = new Function(
    'clonePaintList',
    'styleRefForNode',
    `${patchSource}; return paintStylePatch;`,
  )(
    (paints) => paints.map((paint) => ({ ...paint })),
    (style) => ({ nodeId: style.id, assetId: style.id }),
  );
  const fillPatch = paintStylePatch(digitalHealthColorStyle, 'fills');
  const strokePatch = paintStylePatch(digitalHealthColorStyle, 'strokes');
  assert.deepEqual(Object.keys(fillPatch).sort(), ['fillStyleName', 'fillStyleRef', 'fills']);
  assert.deepEqual(Object.keys(strokePatch).sort(), ['strokeStyleName', 'strokeStyleRef', 'strokes']);
  assert.notEqual(fillPatch.fills, digitalHealthColorStyle.fills);
  assert.equal(fillPatch.fillStyleName, 'Labels/Primary');
  assert.equal(strokePatch.strokeStyleName, 'Labels/Primary');

  const applySource = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  const hydrateSource = functionSource('applyNodeStyleRefs', 'rgbaParts');
  assert.match(applySource, /const collection = options\.collection === 'strokes' \? 'strokes' : 'fills'/);
  assert.match(applySource, /paintStylePatch\(styleNode, collection\)/);
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
  assert.match(hydrateSource, /resolvePaintStyleRef\(node\.fillStyleRef\)/);
  assert.match(hydrateSource, /node\.fills = fillStyle/);
  assert.match(hydrateSource, /node\.fillStyleName = fillStyleNode\.name/);
  assert.match(hydrateSource, /resolvePaintStyleRef\(node\.strokeStyleRef\)/);
  assert.match(hydrateSource, /node\.strokes = strokeStyle/);
  assert.match(hydrateSource, /node\.strokeStyleName = strokeStyleNode\.name/);
});

test('Videos stroke style relink keeps stroke collection identity through picker dispatch', () => {
  const videosStrokeStyle = {
    id: '1615:2947',
    name: 'updated brand/blue',
    styleType: 'FILL',
    version: '1669:9',
    isPublishable: true,
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(0, 182, 255, 1)',
      blendMode: 'NORMAL',
    }],
  };
  const videosStrokeConsumer = {
    id: '524:1774',
    name: 'Vector 1912',
    type: 'VECTOR',
    fills: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(255, 255, 255, 1)',
      blendMode: 'NORMAL',
    }],
    strokes: [{
      type: 'SOLID',
      opacity: 1,
      color: 'rgba(197, 241, 142, 1)',
      blendMode: 'NORMAL',
    }],
    strokeStyleRef: { nodeId: videosStrokeStyle.id },
  };
  const patchSource = functionSource('paintStylePatch', 'effectStylePatch');
  const paintStylePatch = new Function(
    'clonePaintList',
    'styleRefForNode',
    `${patchSource}; return paintStylePatch;`,
  )(
    (paints) => paints.map((paint) => ({ ...paint })),
    (style) => ({ nodeId: style.id }),
  );
  const nextConsumer = {
    ...videosStrokeConsumer,
    ...paintStylePatch(videosStrokeStyle, 'strokes'),
  };

  assert.deepEqual(nextConsumer.fills, videosStrokeConsumer.fills);
  assert.deepEqual(nextConsumer.strokes, videosStrokeStyle.fills);
  assert.deepEqual(nextConsumer.strokeStyleRef, { nodeId: videosStrokeStyle.id });
  assert.equal(nextConsumer.strokeStyleName, videosStrokeStyle.name);
  assert.equal(Object.hasOwn(nextConsumer, 'fillStyleRef'), false);

  const start = viewerSource.indexOf("if (menuOption.dataset.designAction === 'apply-document-style')");
  const end = viewerSource.indexOf("if (menuOption.dataset.designAction === 'open-effect-shader')", start);
  assert.ok(start >= 0 && end > start);
  const dispatch = new Function('menuOption', 'applyDocumentStyleToSelection', 'state', viewerSource.slice(start, end));
  for (const [collection, expected] of [['strokes', 'strokes'], ['fills', 'fills'], [undefined, 'fills'],
    ['selectionColors', null], ['unknown', null]]) {
    const dataset = { designAction: 'apply-document-style', designStyleCollection: collection, designValue: videosStrokeStyle.id };
    const calls = [];
    const state = { activeDesignMenu: 'paint' };
    dispatch({ dataset }, (...args) => { calls.push(args); return true; }, state);
    assert.deepEqual(calls, expected ? [[videosStrokeStyle.id, { collection: expected }]] : []);
    assert.equal(state.activeDesignMenu, expected ? null : 'paint');
  }
  // Selection colors uses a separate multi-owner write path, never a fallback to a single fill.
  assert.match(viewerSource, /collections: \['selectionColors'\],\s*definitionPlanner: .*createSelectionColorDefinitionPlan/);
});

test('Color creation remains in the FILL family, preserves paints, and links only the chosen collection', () => {
  const createSource = functionSource('createLocalStyleNode', 'syncStyleNodeRecord');
  const createLocalStyleNode = new Function(
    'nextDocumentStyleName',
    'textStyleVariableBindings',
    'cloneStylePaintsForNode',
    'textFontWeight',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${createSource}; return createLocalStyleNode;`,
  )(
    () => 'Color style',
    () => [],
    (node, collection) => (node[collection] || []).map((paint) => ({ ...paint })),
    () => 400,
    (effects) => effects.map((effect) => ({ ...effect })),
    (guide) => guide,
  );

  const created = createLocalStyleNode('FILL', 'Labels/local-primary', digitalHealthColorConsumer, 'fills');
  assert.equal(created.styleType, 'FILL');
  assert.deepEqual(created.fills, digitalHealthColorConsumer.fills);
  assert.notEqual(created.fills, digitalHealthColorConsumer.fills);
  assert.deepEqual(created.effects, []);

  const documentCreateSource = functionSource('createDocumentStyleFromSelection', 'textStylePatch');
  assert.match(documentCreateSource, /styleKind === 'FILL'[\s\S]*cloneStylePaintsForNode\(source, collection\)/);
  assert.match(documentCreateSource, /\[collection === 'strokes' \? 'strokeStyleRef' : 'fillStyleRef'\]: styleRef/);
  assert.match(documentCreateSource, /\[collection === 'strokes' \? 'strokeStyleName' : 'fillStyleName'\]: nextStyle\.name/);
  assert.match(documentCreateSource, /pushLocalHistorySnapshot\('create style'\)/);
  assert.match(documentCreateSource, /persistLocalScene\(\)/);

  assert.deepEqual(createPageStyle(viewerSource, 'color'), { accepted: true, calls: [['FILL', 'fills']] });
  assert.deepEqual(createPageStyle(viewerSource, 'color', { editable: false }), { accepted: false, calls: [] });
  assert.match(
    viewerSource,
    /data-design-create-style="\$\{escapeHtml\(activeEditor\.collection === 'strokes' \? 'strokes' : 'fills'\)\}"/,
  );
});
