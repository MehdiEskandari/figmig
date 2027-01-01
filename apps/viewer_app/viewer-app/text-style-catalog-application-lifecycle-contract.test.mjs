import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createPageStyle, readStyleCatalog, typographyPicker } from './style-catalog-test-support.mjs';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');
const parserSource = readFileSync(new URL('../../../parse_canvas.cjs', import.meta.url), 'utf8');
const typographySource = readFileSync(new URL('../inspector/typography-section.js', import.meta.url), 'utf8');

function viewerFunctionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

function typographyFunctionSource(name, nextName) {
  const start = typographySource.indexOf(`  function ${name}(`);
  const end = typographySource.indexOf(`  function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return typographySource.slice(start, end);
}

const digitalHealthTextStyle = {
  id: '1:34',
  name: 'Text sm/Medium',
  type: 'TEXT',
  styleType: 'TEXT',
  key: '9714330675e0f1b00fd149d0f8bc0538fb053c5a',
  version: '7649:605',
  isPublishable: false,
  sourceLibraryKey: null,
  remote: null,
  fontFamily: 'Inter',
  fontSize: 14,
  fontStyle: 'Medium',
  fontWeight: 500,
  lineHeight: 20,
  lineHeightUnit: 'PIXELS',
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
  fills: [],
};

const digitalHealthTextConsumer = {
  id: '1:70',
  name: 'Label',
  type: 'TEXT',
  textStyleRef: {
    assetId: `${digitalHealthTextStyle.key}@${digitalHealthTextStyle.version}`,
    key: digitalHealthTextStyle.key,
    version: digitalHealthTextStyle.version,
  },
  fontFamily: 'Inter',
  fontSize: 14,
  fontStyle: 'Medium',
  fontWeight: 500,
  lineHeight: 20,
  lineHeightUnit: 'PIXELS',
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
  fills: [{ type: 'SOLID', color: 'rgba(83, 88, 98, 1)' }],
  textAlignHorizontal: 'CENTER',
  textAlignVertical: 'CENTER',
};

test('parser contract preserves Text style definitions and canonical linked identity', () => {
  assert.match(
    parserSource,
    /textStyleRef:\s*summarizeStyleRef\(entry\?\.styleIdForText\)/,
  );
  assert.match(parserSource, /styleType:\s*node\.styleType \|\| null/);
  assert.match(parserSource, /function summarizeTextFields\(source,/);
  assert.match(parserSource, /fontFamily:\s*fontMeta\?\.family \|\| source\.fontName\?\.family \|\| null/);
  assert.match(parserSource, /const fontSize = uniformDerivedTextFontSize\(source\) \?\? round\(source\.fontSize\)/);
  assert.match(parserSource, /lineHeight:\s*lineHeight\.value/);
  assert.match(parserSource, /isPublishable:\s*typeof node\.isPublishable === 'boolean'/);
  assert.match(parserSource, /sourceLibraryKey:\s*node\.sourceLibraryKey \|\| null/);
});

test('Digital Health local unpublished Text style is catalog-visible while negative records stay hidden', () => {
  const source = viewerFunctionSource('localStyleNodes', 'styleRefForNode');
  const localStyleNodes = new Function('nodes', `${source}; return localStyleNodes;`)([
    digitalHealthTextStyle,
    {
      ...digitalHealthTextStyle,
      id: 'remote-unpublished',
      name: 'Remote unpublished',
      sourceLibraryKey: 'remote-library',
      remote: true,
    },
    {
      ...digitalHealthTextStyle,
      id: 'soft-deleted',
      name: 'Soft deleted',
      isSoftDeleted: true,
    },
  ]);

  assert.deepEqual(localStyleNodes('TEXT').map((style) => style.id), ['1:34']);
});

test('page catalog and Typography picker share Text admission and preserve exact active identity', () => {
  const catalog = readStyleCatalog(viewerSource, [
    digitalHealthTextStyle, digitalHealthTextConsumer,
    { ...digitalHealthTextStyle, id: 'deleted', key: 'other', name: 'Deleted', isSoftDeleted: true },
  ]);
  const group = catalog.readPageStyleCatalogSource().groups.find(group => group.kind === 'text');
  const pageRows = group.rows.filter(row => !row.folderKey);
  assert.deepEqual(pageRows.map(row => [row.id, row.meta]), [[digitalHealthTextStyle.id, '14/20']]);

  const typography = typographyPicker(catalog);
  const picker = typography.readTypographyStyles(digitalHealthTextConsumer);
  assert.deepEqual(picker.rows.map(row => [row.id, row.active]), [[digitalHealthTextStyle.id, true]]);
  const markup = typography.designTypographyStylePickerPopoverMarkup(
    digitalHealthTextConsumer,
    { left: 240, top: 80 },
  );

  assert.match(markup, /data-design-text-style-group="Text sm"/);
  assert.match(markup, /data-design-text-style-id="1:34"/);
  assert.match(markup, /class="design-text-style-row is-active"/);
  assert.match(markup, /aria-selected="true"/);
  assert.match(markup, /data-design-action="apply-document-style"/);
  assert.match(markup, /data-design-value="1:34"/);
  assert.match(markup, /class="design-text-style-row-name">Medium<\/span>/);
  assert.match(markup, /class="design-text-style-row-metric">&middot; 14\/20<\/span>/);
  assert.match(markup, /data-design-style-picker-action="create-text-style"/);

  const chipSource = typographyFunctionSource(
    'designTypographyStyledSummaryMarkup',
    'designTypographyTypeSettingsPopoverMarkup',
  );
  const summary = typography.readTypographyPresentation({
    ...digitalHealthTextConsumer, textStyleName: 'Stale name', fontSize: 99,
  }).style;
  assert.equal(summary.name, digitalHealthTextStyle.name);
  assert.equal(summary.metric, '14/20');
  assert.match(chipSource, /data-design-menu-trigger="typography-style-pill"/);
  assert.match(chipSource, /design-typography-style-ref-name/);
});

test('Text application preserves layer-owned paint and alignment with history and persistence', () => {
  const patchSource = viewerFunctionSource('textStylePatch', 'paintStylePatch');
  const textStylePatch = new Function(
    'textFontWeight',
    'mergedTextStyleVariableBindings',
    'styleRefForNode',
    `${patchSource}; return textStylePatch;`,
  )(
    (style) => style.fontWeight || 400,
    (target) => target.variableBindings || [],
    (style) => ({ nodeId: style.id, assetId: style.id }),
  );
  const next = {
    ...digitalHealthTextConsumer,
    ...textStylePatch(digitalHealthTextStyle, digitalHealthTextConsumer),
  };

  assert.deepEqual(next.fills, digitalHealthTextConsumer.fills);
  assert.equal(next.textAlignHorizontal, 'CENTER');
  assert.equal(next.textAlignVertical, 'CENTER');
  assert.equal(next.fontFamily, 'Inter');
  assert.equal(next.fontSize, 14);
  assert.equal(next.lineHeight, 20);
  assert.deepEqual(next.textStyleRef, { nodeId: '1:34', assetId: '1:34' });
  assert.equal(next.textStyleName, 'Text sm/Medium');

  const applySource = viewerFunctionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  assert.match(applySource, /styleKind === 'TEXT'[\s\S]*textStylePatch\(styleNode, node\)/);
  assert.match(applySource, /historyLabel:\s*'apply style'/);
  assert.match(applySource, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(applySource, /persistLocalScene\(\)/);
});

test('hydration restores linked Text metadata without overwriting decoded typography metrics', () => {
  const hydrateSource = viewerFunctionSource('applyNodeStyleRefs', 'rgbaParts');
  assert.match(hydrateSource, /const textStyleNode = resolveStyleNode\(node\.textStyleRef\)/);
  assert.match(hydrateSource, /node\.textStyleName = textStyleNode\.name/);
  assert.match(hydrateSource, /node\.styleName = textStyleNode\.name/);
  assert.doesNotMatch(
    hydrateSource.slice(hydrateSource.indexOf('const textStyleNode')),
    /node\.(fontFamily|fontSize|fontStyle|fontWeight|lineHeight|letterSpacing)\s*=/,
  );

  const rebuildSource = viewerFunctionSource('rebuildNodeCollections', 'cloneHistoryValue');
  assert.ok(
    rebuildSource.indexOf('styleNodeByRef.set(`${node.key}@${node.version}`, node)')
      < rebuildSource.indexOf('applyNodeStyleRefs(node)'),
    'whole-record restores must rebuild canonical style identity before hydration',
  );
  assert.match(viewerSource, /persistLocalScene\(\)/);
});

test('Text creation remains in the TEXT family and links only typography identity', () => {
  const createSource = viewerFunctionSource('createLocalStyleNode', 'syncStyleNodeRecord');
  const createLocalStyleNode = new Function(
    'nextDocumentStyleName',
    'textStyleVariableBindings',
    'cloneStylePaintsForNode',
    'textFontWeight',
    'cloneEffectList',
    'normalizeLayoutGuide',
    `${createSource}; return createLocalStyleNode;`,
  )(
    () => 'Text style',
    () => [],
    (node, collection) => (node[collection] || []).map((paint) => ({ ...paint })),
    (node) => node.fontWeight || 400,
    (effects) => effects.map((effect) => ({ ...effect })),
    (guide) => guide,
  );

  const created = createLocalStyleNode('TEXT', 'Text sm/Local medium', digitalHealthTextConsumer, 'fills');
  assert.equal(created.styleType, 'TEXT');
  assert.equal(created.fontFamily, 'Inter');
  assert.equal(created.fontSize, 14);
  assert.equal(created.fontStyle, 'Medium');
  assert.equal(created.fontWeight, 500);
  assert.equal(created.lineHeight, 20);
  assert.deepEqual(created.effects, []);

  const documentCreateSource = viewerFunctionSource('createDocumentStyleFromSelection', 'textStylePatch');
  assert.match(documentCreateSource, /styleKind === 'TEXT'[\s\S]*isTextDesignSelection\(source\)/);
  assert.match(documentCreateSource, /textStyleRef:\s*styleRef/);
  assert.match(documentCreateSource, /textStyleName:\s*nextStyle\.name/);
  assert.match(documentCreateSource, /pushLocalHistorySnapshot\('create style'\)/);
  assert.match(documentCreateSource, /persistLocalScene\(\)/);

  assert.deepEqual(createPageStyle(viewerSource, 'text'), { accepted: true, calls: [['TEXT', '']] });
  assert.deepEqual(createPageStyle(viewerSource, 'text', { current: false }), { accepted: false, calls: [] });
  assert.match(
    viewerSource,
    /action === 'create-text-style' \|\| action === 'create-style'[\s\S]*createDocumentStyleFromSelection\('TEXT', 'fills'\)/,
  );
});
