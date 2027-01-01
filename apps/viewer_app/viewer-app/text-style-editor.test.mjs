import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createTextStyleEditorDraft,
  joinTextStyleName,
  linkedTextNodeWithTextStyleChanges,
  parseTextStyleMetricInput,
  splitTextStyleName,
  textStyleNodeWithChoice,
  textStyleNodeWithEditorField,
  textStyleNodeWithVariableBinding,
} from './text-style-editor.js';

test('text style numeric fields reject partial text and evaluate the same bounded arithmetic as Inspector', () => {
  const original = { id: 'style', fontSize: 20, lineHeight: 24, lineHeightUnit: 'PIXELS', paragraphIndent: 0 };
  for (const field of ['fontSize', 'lineHeight', 'paragraphIndent']) {
    for (const text of ['http://127.0.0.1/', '20/', '20px junk', '1/0']) {
      assert.equal(textStyleNodeWithEditorField(original, {}, field, text), original, `${field}: ${text}`);
    }
  }
  assert.equal(textStyleNodeWithEditorField(original, {}, 'fontSize', '12*2').fontSize, 24);
  assert.equal(textStyleNodeWithEditorField(original, {}, 'paragraphIndent', '1,5+2').paragraphIndent, 3.5);
  assert.deepEqual(parseTextStyleMetricInput('(100+20)%', 24), { value: 120, unit: 'PERCENT' });
  assert.deepEqual(parseTextStyleMetricInput('1e2/2px', 24), { value: 50, unit: 'PIXELS' });
  assert.deepEqual(parseTextStyleMetricInput('30px+2', 24, 'PERCENT'), { value: 32, unit: 'PIXELS' });
  assert.deepEqual(parseTextStyleMetricInput('Auto', 24), { value: 24, unit: 'AUTO' });
});

const style = {
  id: '161:1389',
  name: 'Headers/H2 - Medium',
  styleDescription: 'Use for medium section headings.',
  styleType: 'TEXT',
  fontFamily: 'Inter',
  fontStyle: 'Medium',
  fontSize: 32,
  lineHeight: 150,
  lineHeightUnit: 'PERCENT',
  letterSpacing: 0,
  letterSpacingUnit: 'PERCENT',
};

test('text style editor exposes the leaf name while retaining its group path', () => {
  assert.deepEqual(splitTextStyleName(style.name), { path: 'Headers', leaf: 'H2 - Medium' });
  assert.equal(joinTextStyleName('Headers', 'H2'), 'Headers/H2');
  const draft = createTextStyleEditorDraft(style, { left: 774, top: 424 });
  assert.equal(draft.name, 'H2 - Medium');
  assert.equal(draft.namePath, 'Headers');
  assert.equal(draft.description, 'Use for medium section headings.');
  assert.equal(draft.lineHeight, '150%');
  assert.equal(draft.letterSpacing, '0%');
});
test('unchanged leaf inspection preserves the exact authored folder spacing and definition record', () => {
  const original = { ...style, name: ' Typography / Shared ', privateDefinition: { retained: true } };
  const draft = createTextStyleEditorDraft(original);
  assert.equal(draft.name, 'Shared'); assert.equal(draft.namePath, 'Typography');
  assert.equal(textStyleNodeWithEditorField(original, draft, 'name', draft.name), original);
  assert.equal(textStyleNodeWithEditorField(original, draft, 'name', ' Shared '), original);
  const renamed = textStyleNodeWithEditorField(original, draft, 'name', 'Secondary');
  assert.equal(renamed.name, 'Typography/Secondary'); assert.deepEqual(renamed.privateDefinition, original.privateDefinition);
  assert.equal(textStyleNodeWithEditorField(original, { ...draft, namePath: 'Another' }, 'name', draft.name).name, 'Another/Shared');
});

test('linked updates change only style-owned deltas and preserve layer overrides', () => {
  const target = {
    id: '3169:1346',
    textStyleRef: { nodeId: style.id },
    textStyleName: style.name,
    styleName: style.name,
    lineHeight: 150,
    lineHeightUnit: 'PERCENT',
    textAlignVertical: 'CENTER',
    fills: [{ type: 'SOLID', boundVariableId: 'subtitle' }],
  };
  const nextStyle = { ...style, lineHeight: 149 };
  const updated = linkedTextNodeWithTextStyleChanges(target, style, nextStyle);
  assert.equal(updated.lineHeight, 149);
  assert.equal(updated.textAlignVertical, 'CENTER');
  assert.deepEqual(updated.fills, target.fills);
  assert.deepEqual(updated.textStyleRef, target.textStyleRef);
});

test('field edits preserve identity and normalize metric units', () => {
  const draft = createTextStyleEditorDraft(style);
  const renamed = textStyleNodeWithEditorField(style, draft, 'name', 'H2 Strong');
  assert.equal(renamed.id, style.id);
  assert.equal(renamed.name, 'Headers/H2 Strong');
  const lineHeight = textStyleNodeWithEditorField(renamed, draft, 'lineHeight', '48px');
  assert.equal(lineHeight.lineHeight, 48);
  assert.equal(lineHeight.lineHeightUnit, 'PIXELS');
  assert.equal('lineHeightPercent' in lineHeight, false);
  const described = textStyleNodeWithEditorField(
    lineHeight,
    draft,
    'description',
    'Use for stronger section headings.',
  );
  assert.equal(described.description, 'Use for stronger section headings.');
  assert.equal(described.styleDescription, 'Use for stronger section headings.');
  assert.deepEqual(parseTextStyleMetricInput('Auto', 48, 'PIXELS'), { value: 48, unit: 'AUTO' });
});

test('type-detail choices patch the style definition instead of a selected layer', () => {
  const aligned = textStyleNodeWithChoice(style, 'set-text-align', 'textAlignHorizontal', 'JUSTIFY');
  assert.equal(aligned.textAlignHorizontal, 'JUSTIFIED');
  const decorated = textStyleNodeWithChoice(aligned, 'set-text-decoration', '', 'UNDERLINE');
  assert.equal(decorated.textDecoration, 'UNDERLINE');
  const featured = textStyleNodeWithChoice(decorated, 'set-text-feature', 'ss01', 'ENABLED');
  assert.equal(featured.textFeatures.ss01, true);
  assert.equal(featured.id, style.id);
});

test('font menus detach only their own binding', () => {
  const bound = {
    ...style,
    fontStyleVariableId: 'weight-variable',
    boundFontStyleVariableId: 'weight-variable',
    variableBindings: [
      { field: 'FONT_FAMILY', value: { type: 'ALIAS', aliasId: 'font-variable' } },
      { field: 'FONT_STYLE', value: { type: 'ALIAS', aliasId: 'weight-variable' } },
      { field: 'LETTER_SPACING', value: { type: 'ALIAS', aliasId: 'tracking-variable' } },
    ],
  };
  const family = textStyleNodeWithChoice(bound, 'set-font-family', '', 'Roboto');
  assert.equal(family.fontFamily, 'Roboto');
  assert.deepEqual(family.variableBindings.map((binding) => binding.field), ['FONT_STYLE', 'LETTER_SPACING']);
  const fontStyle = textStyleNodeWithChoice(bound, 'set-font-style', '', 'Semi Bold');
  assert.equal(fontStyle.fontStyle, 'Semi Bold');
  assert.equal(fontStyle.fontStyleVariableId, undefined);
  assert.deepEqual(fontStyle.variableBindings.map((binding) => binding.field), ['FONT_FAMILY', 'LETTER_SPACING']);
});

test('font variable bindings merge into linked layers without replacing unrelated bindings', () => {
  const nextStyle = textStyleNodeWithVariableBinding(style, 'fontFamily', 'font-variable', 'Roboto');
  const target = {
    id: '3169:1346',
    textStyleRef: { nodeId: style.id },
    fontFamily: 'Inter',
    variableBindings: [
      { field: 'LETTER_SPACING', value: { type: 'ALIAS', aliasId: 'tracking-variable' } },
    ],
    fills: [{ type: 'SOLID', boundVariableId: 'subtitle' }],
  };
  const updated = linkedTextNodeWithTextStyleChanges(target, style, nextStyle);
  assert.equal(updated.fontFamily, 'Roboto');
  assert.deepEqual(updated.variableBindings.map((binding) => binding.field), ['LETTER_SPACING', 'FONT_FAMILY']);
  assert.deepEqual(updated.fills, target.fills);
});

test('linked typography edits preserve fixture-backed TEXT_DATA bindings and content', () => {
  const target = {
    id: '4923:12130',
    text: 'Home',
    textStyleRef: { nodeId: '3193:14824' },
    variableBindings: [
      {
        field: 'TEXT_DATA',
        value: {
          type: 'ALIAS',
          resolvedType: 'STRING',
          aliasId: '4939:24767',
        },
      },
    ],
  };
  const previousStyle = { ...style, id: '3193:14824', fontSize: 12 };
  const nextStyle = { ...previousStyle, fontSize: 13 };
  const updated = linkedTextNodeWithTextStyleChanges(target, previousStyle, nextStyle);
  assert.equal(updated.fontSize, 13);
  assert.equal(updated.text, 'Home');
  assert.deepEqual(updated.textStyleRef, target.textStyleRef);
  assert.deepEqual(updated.variableBindings, target.variableBindings);
});
