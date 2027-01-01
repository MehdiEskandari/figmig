import assert from 'node:assert/strict';
import test from 'node:test';

import {
  resolveVariableBoundNode,
  variableBindingScalar,
} from './variable-consumption.js';

const modeValues = new Map([
  ['light-height', 40],
  ['dark-height', 56],
  ['light-font', 14],
  ['dark-font', 18],
  ['font-style', { fontStyle: { stringValue: 'Semi Bold' } }],
]);

function resolveAlias(aliasId, activeModes) {
  const mode = activeModes?.get('theme') || 'light';
  if (aliasId === 'height') return modeValues.get(`${mode}-height`);
  if (aliasId === 'font-size') return modeValues.get(`${mode}-font`);
  return modeValues.get(aliasId);
}

test('unwraps direct, aliased, compatibility, and nested font-style values', () => {
  assert.equal(variableBindingScalar({ value: { numberValue: 0 } }), 0);
  assert.equal(variableBindingScalar({ value: { boolValue: false } }), false);
  assert.equal(variableBindingScalar({ value: { stringValue: '' } }), '');
  assert.equal(
    variableBindingScalar(
      { value: { aliasId: 'height' } },
      new Map([['theme', 'dark']]),
      resolveAlias,
    ),
    56,
  );
  assert.equal(
    variableBindingScalar({ value: { aliasId: 'font-style' } }, null, resolveAlias),
    'Semi Bold',
  );
  assert.equal(
    variableBindingScalar({
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'font-style' },
      },
    }, null, resolveAlias),
    'Semi Bold',
  );
  assert.equal(
    variableBindingScalar({ value: { type: 'variable_alias', id: 'height' } }, new Map([['theme', 'dark']]), resolveAlias),
    56,
  );
});

test('nested FONT_STYLE aliases materialize both style and numeric Canvas weight', () => {
  const resolved = resolveVariableBoundNode({
    type: 'TEXT',
    fontStyle: 'Regular',
    fontWeight: 400,
    variableBindings: [{
      field: 'FONT_STYLE',
      value: {
        type: 'FONT_STYLE',
        resolvedType: 'FONT_STYLE',
        fontStyle: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'font-style' },
      },
    }],
  }, null, {
    resolveAlias: () => ({ type: 'STRING', stringValue: 'Semi Bold' }),
  });

  assert.equal(resolved.fontStyle, 'Semi Bold');
  assert.equal(resolved.fontWeight, 600);
});

test('delegates preserved binding expressions without losing false or empty scalar results', () => {
  const booleanExpression = {
    value: {
      type: 'EXPRESSION',
      resolvedType: 'BOOLEAN',
      expression: { function: 'IS_TRUTHY', arguments: [] },
    },
  };
  const stringExpression = {
    value: {
      type: 'EXPRESSION',
      resolvedType: 'STRING',
      expression: { function: 'STRINGIFY', arguments: [] },
    },
  };
  assert.equal(variableBindingScalar(booleanExpression, null, null, () => false), false);
  assert.equal(variableBindingScalar(stringExpression, null, null, () => ''), '');
  assert.equal(variableBindingScalar(booleanExpression), undefined);
});

test('re-resolves inherited layout and typography values for every active mode', () => {
  const node = {
    width: 100,
    height: 10,
    fontSize: 10,
    variableBindings: [
      { field: 'HEIGHT', value: { aliasId: 'height' } },
      { field: 'FONT_SIZE', value: { aliasId: 'font-size' } },
    ],
  };
  const light = resolveVariableBoundNode(node, new Map([['theme', 'light']]), { resolveAlias });
  const dark = resolveVariableBoundNode(node, new Map([['theme', 'dark']]), { resolveAlias });

  assert.equal(light.height, 40);
  assert.equal(light.fontSize, 14);
  assert.equal(dark.height, 56);
  assert.equal(dark.fontSize, 18);
  assert.equal(node.height, 10, 'render-time resolution must not mutate the stored node');
});

test('materializes expression-backed boolean visibility and text through the injected evaluator', () => {
  const runtime = new Map([
    ['visible', true],
    ['count', 7],
  ]);
  const expressionScalar = (value) => {
    const fn = value?.expression?.function;
    const aliasId = value?.expression?.arguments?.[0]?.aliasId;
    const scalar = runtime.get(aliasId);
    if (fn === 'IS_TRUTHY') return Boolean(scalar);
    if (fn === 'STRINGIFY') return String(scalar ?? '');
    return undefined;
  };
  const resolved = resolveVariableBoundNode({
    visible: false,
    text: '1',
    variableBindings: [
      {
        field: 'VISIBLE',
        value: {
          type: 'EXPRESSION',
          resolvedType: 'BOOLEAN',
          expression: {
            function: 'IS_TRUTHY',
            arguments: [{ type: 'ALIAS', resolvedType: 'BOOLEAN', aliasId: 'visible' }],
          },
        },
      },
      {
        field: 'TEXT_DATA',
        value: {
          type: 'EXPRESSION',
          resolvedType: 'STRING',
          expression: {
            function: 'STRINGIFY',
            arguments: [{ type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'count' }],
          },
        },
      },
    ],
  }, null, { resolveExpression: expressionScalar });

  assert.equal(resolved.visible, true);
  assert.equal(resolved.text, '7');
  assert.equal(resolved.characters, '7');
});

test('materializes auto-resize geometry after a String binding changes text', () => {
  const source = {
    type: 'TEXT',
    text: 'Escolha sua Tigela',
    characters: 'Escolha sua Tigela',
    width: 255,
    height: 36,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    variableBindings: [{
      field: 'TEXT_DATA',
      value: { type: 'ALIAS', resolvedType: 'STRING', aliasId: 'header-copy' },
    }],
  };
  const geometryCalls = [];
  const resolved = resolveVariableBoundNode(source, new Map([['language', 'english']]), {
    resolveAlias: () => ({ type: 'STRING', stringValue: 'Choose Your Bowl' }),
    resolveTextGeometry: (node, context) => {
      geometryCalls.push({ node, context });
      return { width: 249, height: 36, lineHeightPx: 36 };
    },
  });

  assert.equal(geometryCalls.length, 1);
  assert.equal(geometryCalls[0].node.text, 'Choose Your Bowl');
  assert.equal(geometryCalls[0].context.sourceNode, source);
  assert.equal(resolved.text, 'Choose Your Bowl');
  assert.equal(resolved.characters, 'Choose Your Bowl');
  assert.equal(resolved.width, 249);
  assert.equal(resolved.localWidth, 249);
  assert.equal(resolved.height, 36);
  assert.equal(resolved.localHeight, 36);
  assert.equal(resolved.lineHeightPx, 36);
  assert.deepEqual(
    { text: source.text, width: source.width, height: source.height },
    { text: 'Escolha sua Tigela', width: 255, height: 36 },
    'render-time String resolution must not mutate the stored source node',
  );
});

test('materializes auto-resize geometry after typography bindings resolve without changing text', () => {
  const source = {
    type: 'TEXT',
    text: 'Bound line height',
    characters: 'Bound line height',
    width: 160,
    height: 18,
    localWidth: 160,
    localHeight: 18,
    fontSize: 14,
    lineHeight: 18,
    lineHeightUnit: 'PIXELS',
    textAutoResize: 'HEIGHT',
    variableBindings: [{
      field: 'LINE_HEIGHT',
      value: { type: 'ALIAS', resolvedType: 'FLOAT', aliasId: 'line-height' },
    }],
  };
  const geometryCalls = [];
  const resolved = resolveVariableBoundNode(source, null, {
    resolveAlias: () => ({ type: 'FLOAT', numberValue: 24 }),
    resolveTextGeometry: (node, context) => {
      geometryCalls.push({ node, context });
      return { width: 160, height: 24, lineHeightPx: 24 };
    },
  });

  assert.equal(geometryCalls.length, 1);
  assert.equal(geometryCalls[0].node.text, source.text);
  assert.equal(geometryCalls[0].node.lineHeight, 24);
  assert.equal(geometryCalls[0].node.lineHeightPx, 24);
  assert.equal(geometryCalls[0].context.sourceNode, source);
  assert.equal(resolved.lineHeight, 24);
  assert.equal(resolved.lineHeightUnit, 'PIXELS');
  assert.equal(resolved.lineHeightPx, 24);
  assert.equal(resolved.height, 24);
  assert.equal(resolved.localHeight, 24);
  assert.equal(source.lineHeight, 18, 'render-time resolution must not mutate stale persisted input');
  assert.equal(source.height, 18);
});

test('String geometry materialization preserves explicit Width and Height bindings', () => {
  const resolved = resolveVariableBoundNode({
    type: 'TEXT',
    text: 'A',
    width: 20,
    height: 20,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    variableBindings: [
      { field: 'TEXT_DATA', value: { aliasId: 'copy' } },
      { field: 'WIDTH', value: { aliasId: 'width' } },
      { field: 'HEIGHT', value: { aliasId: 'height' } },
    ],
  }, null, {
    resolveAlias: (aliasId) => new Map([
      ['copy', 'Longer copy'],
      ['width', 80],
      ['height', 44],
    ]).get(aliasId),
    resolveTextGeometry: () => ({ width: 140, height: 60, lineHeightPx: 24 }),
  });

  assert.equal(resolved.text, 'Longer copy');
  assert.equal(resolved.width, 80);
  assert.equal(resolved.height, 44);
  assert.equal(resolved.lineHeightPx, 24);
});

test('preserves zero-dimension variable bindings exactly', () => {
  const node = {
    width: 24,
    height: 24,
    variableBindings: [
      { field: 'WIDTH', value: { aliasId: 'zero' } },
      { field: 'HEIGHT', value: { aliasId: 'zero' } },
    ],
  };
  const resolved = resolveVariableBoundNode(node, null, {
    resolveAlias: (aliasId) => aliasId === 'zero' ? 0 : null,
  });

  assert.equal(resolved.width, 0);
  assert.equal(resolved.height, 0);
  assert.equal(node.width, 24, 'render-time resolution must not mutate the stored node');
  assert.equal(node.height, 24, 'render-time resolution must not mutate the stored node');
});

test('consumes the complete scalar layout and typography binding surface', () => {
  const values = new Map([
    ['radius', 6], ['gap', 12], ['row-gap', 8], ['padding', 16],
    ['stroke', 2], ['width', 170], ['height', 56], ['min-width', 120],
    ['max-width', 240], ['min-height', 40], ['max-height', 80], ['opacity', 0.75],
    ['visible', false], ['copy', 'Checkout'], ['family', 'Inter'], ['style', 'Medium'],
    ['weight', 500], ['font-size', 18], ['line-height', 24], ['tracking', -0.25],
    ['paragraph-spacing', 10], ['paragraph-indent', 14],
  ]);
  const bindings = [
    ['RECTANGLE_CORNER_RADIUS', 'radius'],
    ['STACK_SPACING', 'gap'],
    ['STACK_COUNTER_SPACING', 'row-gap'],
    ['STACK_PADDING_TOP', 'padding'],
    ['STACK_PADDING_RIGHT', 'padding'],
    ['STACK_PADDING_BOTTOM', 'padding'],
    ['STACK_PADDING_LEFT', 'padding'],
    ['STROKE_WEIGHT', 'stroke'],
    ['WIDTH', 'width'],
    ['HEIGHT', 'height'],
    ['MIN_WIDTH', 'min-width'],
    ['MAX_WIDTH', 'max-width'],
    ['MIN_HEIGHT', 'min-height'],
    ['MAX_HEIGHT', 'max-height'],
    ['OPACITY', 'opacity'],
    ['VISIBLE', 'visible'],
    ['TEXT_DATA', 'copy'],
    ['FONT_FAMILY', 'family'],
    ['FONT_STYLE', 'style'],
    ['FONT_WEIGHT', 'weight'],
    ['FONT_SIZE', 'font-size'],
    ['LINE_HEIGHT', 'line-height'],
    ['LETTER_SPACING', 'tracking'],
    ['PARAGRAPH_SPACING', 'paragraph-spacing'],
    ['PARAGRAPH_INDENT', 'paragraph-indent'],
  ].map(([field, aliasId]) => ({ field, value: { aliasId } }));
  const resolved = resolveVariableBoundNode({ variableBindings: bindings }, null, {
    resolveAlias: (aliasId) => values.get(aliasId),
    clampOpacity: (value) => Math.max(0, Math.min(1, Number(value))),
  });

  assert.deepEqual(resolved.cornerRadii, { topLeft: 6, topRight: 6, bottomRight: 6, bottomLeft: 6 });
  assert.equal(resolved.cornerRadius, 6);
  assert.equal(resolved.itemSpacing, 12);
  assert.equal(resolved.counterAxisSpacing, 8);
  assert.deepEqual(
    [resolved.paddingTop, resolved.paddingRight, resolved.paddingBottom, resolved.paddingLeft],
    [16, 16, 16, 16],
  );
  assert.equal(resolved.strokeWeight, 2);
  assert.deepEqual(
    [resolved.width, resolved.height, resolved.minWidth, resolved.maxWidth, resolved.minHeight, resolved.maxHeight],
    [170, 56, 120, 240, 40, 80],
  );
  assert.equal(resolved.opacity, 0.75);
  assert.equal(resolved.visible, false);
  assert.equal(resolved.text, 'Checkout');
  assert.equal(resolved.characters, 'Checkout');
  assert.deepEqual(
    [resolved.fontFamily, resolved.fontStyle, resolved.fontWeight, resolved.fontSize],
    ['Inter', 'Medium', 500, 18],
  );
  assert.equal(resolved.lineHeight, 24);
  assert.equal(resolved.lineHeightUnit, 'PIXELS');
  assert.equal(resolved.letterSpacing, -0.25);
  assert.equal(resolved.letterSpacingUnit, 'PIXELS');
  assert.equal(resolved.paragraphSpacing, 10);
  assert.equal(resolved.paragraphIndent, 14);
});

test('maps grid gaps, per-side radii and strokes, and legacy compatibility ids', () => {
  const values = new Map([
    ['column-gap', 20], ['row-gap', 24], ['corner', 9], ['stroke', 3],
    ['copy', 'Mode-aware copy'], ['style', 'Bold Italic'],
  ]);
  const resolved = resolveVariableBoundNode({
    textVariableId: 'copy',
    fontStyleVariableId: 'style',
    variableBindings: [
      { field: 'GRID_COLUMN_GAP', value: { aliasId: 'column-gap' } },
      { field: 'GRID_ROW_GAP', value: { aliasId: 'row-gap' } },
      { field: 'RECTANGLE_TOP_LEFT_CORNER_RADIUS', value: { aliasId: 'corner' } },
      { field: 'BORDER_TOP_WEIGHT', value: { aliasId: 'stroke' } },
    ],
  }, null, { resolveAlias: (aliasId) => values.get(aliasId) });

  assert.equal(resolved.gridColumnGap, 20);
  assert.equal(resolved.gridRowGap, 24);
  assert.equal(resolved.cornerRadii.topLeft, 9);
  assert.equal(resolved.strokeTopWeight, 3);
  assert.equal(resolved.text, 'Mode-aware copy');
  assert.equal(resolved.fontStyle, 'Bold Italic');
});
