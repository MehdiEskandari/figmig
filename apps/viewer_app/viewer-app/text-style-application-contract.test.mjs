import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const viewerSource = readFileSync(new URL('../viewer-app.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = viewerSource.indexOf(`    function ${name}(`);
  const end = viewerSource.indexOf(`    function ${nextName}(`, start + 1);
  assert.notEqual(start, -1, `${name} must exist`);
  assert.notEqual(end, -1, `${nextName} must follow ${name}`);
  return viewerSource.slice(start, end);
}

test('applying a text style preserves layer-owned fill and alignment', () => {
  const source = functionSource('textStylePatch', 'paintStylePatch');
  assert.doesNotMatch(source, /textAlignHorizontal\s*:/);
  assert.doesNotMatch(source, /textAlignVertical\s*:/);
  assert.doesNotMatch(source, /fills\s*:/);

  const buildPatch = new Function(
    'textFontWeight',
    'mergedTextStyleVariableBindings',
    'styleRefForNode',
    `${source}; return textStylePatch;`,
  );
  const textStylePatch = buildPatch(
    (styleNode) => styleNode.fontWeight || 400,
    (targetNode) => targetNode.variableBindings || [],
    (styleNode) => ({ nodeId: styleNode.id }),
  );
  const target = {
    id: 'caption',
    fills: [{ type: 'SOLID', color: '#ff0066' }],
    textAlignHorizontal: 'RIGHT',
    textAlignVertical: 'CENTER',
    variableBindings: [{ field: 'LETTER_SPACING', value: 0 }],
  };
  const style = {
    id: 'body-style',
    name: 'Body/Regular',
    fontFamily: 'Inter',
    fontSize: 17,
    fontStyle: 'Regular',
    fontWeight: 400,
    lineHeight: 22,
    lineHeightUnit: 'PIXELS',
    letterSpacing: 0,
    letterSpacingUnit: 'PIXELS',
    fills: [{ type: 'SOLID', color: '#000000' }],
    textAlignHorizontal: 'LEFT',
    textAlignVertical: 'TOP',
  };

  const next = { ...target, ...textStylePatch(style, target) };
  assert.deepEqual(next.fills, target.fills);
  assert.equal(next.textAlignHorizontal, 'RIGHT');
  assert.equal(next.textAlignVertical, 'CENTER');
  assert.equal(next.fontFamily, 'Inter');
  assert.equal(next.fontSize, 17);
  assert.deepEqual(next.textStyleRef, { nodeId: 'body-style' });
  assert.equal(next.textStyleName, 'Body/Regular');
});

test('single and multi-layer style application retain history and persistence owners', () => {
  const source = functionSource('applyDocumentStyleToSelection', 'updateLinkedNodesForStyle');
  assert.match(source, /historyLabel:\s*'apply style'/);
  assert.match(source, /pushLocalHistorySnapshot\('apply style'\)/);
  assert.match(source, /persistLocalScene\(\)/);
  assert.match(source, /renderInspectorForDiscreteLiveMutation\(\)/);
  assert.match(source, /renderInspector\(\)/);
});

test('linked text-style updates reuse the same layer-safe patch', () => {
  const source = functionSource('updateLinkedNodesForStyle', 'updateLinkedNodesForTextStyleChanges');
  assert.match(
    source,
    /styleKind === 'TEXT'[\s\S]*textStylePatch\(styleNode, node\)/,
  );
});
