export const TEXT_STYLE_VARIABLE_FIELDS = Object.freeze([
  'FONT_FAMILY',
  'FONT_SIZE',
  'FONT_STYLE',
  'FONT_WEIGHT',
  'LETTER_SPACING',
  'LINE_HEIGHT',
  'PARAGRAPH_SPACING',
  'PARAGRAPH_INDENT',
]);

const TEXT_STYLE_VARIABLE_FIELD_SET = new Set(TEXT_STYLE_VARIABLE_FIELDS);

function cloneBindings(bindings) {
  return bindings.map((binding) => JSON.parse(JSON.stringify(binding)));
}

export function textStyleVariableBindings(node) {
  if (!Array.isArray(node?.variableBindings)) {
    return [];
  }
  return cloneBindings(node.variableBindings.filter((binding) => (
    TEXT_STYLE_VARIABLE_FIELD_SET.has(String(binding?.field || '').toUpperCase())
  )));
}

/** Preserve non-typography bindings owned by the target while replacing the
 * typography bindings owned by the applied text style. */
export function mergedTextStyleVariableBindings(targetNode, styleNode) {
  const retained = Array.isArray(targetNode?.variableBindings)
    ? targetNode.variableBindings.filter((binding) => (
      !TEXT_STYLE_VARIABLE_FIELD_SET.has(String(binding?.field || '').toUpperCase())
    ))
    : [];
  const merged = [...cloneBindings(retained), ...textStyleVariableBindings(styleNode)];
  return merged.length ? merged : undefined;
}
