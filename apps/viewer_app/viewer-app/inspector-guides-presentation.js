import { layoutGuideNumberVariableId } from '../data/layout-guide-variable-bindings.js';

/** Read-only projection of captured native Guide consumers into the retained UI. */
export function createInspectorGuidesPresentation({ rgbaParts, rgbaToHex, formatMetric,
  resolveStyleNode, getContext, styleMatches, compatibleVariable, variableNumber,
  variableName, variableCollectionName }) {
  return function project(source) {
    const rows = source.resolvedRows.map((guide, index) => {
      const parts = rgbaParts(guide.color), hex = rgbaToHex(guide.color).replace(/^#/, ''), fields = {};
      for (const field of ['size', 'count', 'margin', 'gutter', 'opacity', 'hex']) {
        const bindingId = layoutGuideNumberVariableId(guide, field), variable = source.resources.variables.get(bindingId);
        const value = field === 'hex' ? hex : field === 'opacity' ? Math.round(parts.a * 100) : guide[field];
        const common = source.targets.every(target => {
          const row = target.resolvedRows[index];
          const peer = !row ? undefined : field === 'hex' ? rgbaToHex(row.color).replace(/^#/, '')
            : field === 'opacity' ? Math.round(rgbaParts(row.color).a * 100) : row[field];
          return Object.is(peer, value);
        });
        fields[field] = Object.freeze({ value: bindingId ? variable ? variableName(variable).split('/').pop() : 'Unavailable variable' : common ? String(value) : 'Mixed',
          numeric: field === 'hex' || !common ? null : Number(value), bound: !!bindingId, bindingId });
      }
      return Object.freeze({ type: guide.type, alignment: guide.alignment, visible: guide.visible, color: guide.color, hex,
        opacity: Math.round(parts.a * 100), fields: Object.freeze(fields), label: guide.type === 'GRID'
          ? fields.size.numeric === null ? 'Grid Mixed' : `Grid ${formatMetric(fields.size.numeric)}px`
          : `${formatMetric(guide.count)} ${guide.type === 'ROWS' ? guide.count === 1 ? 'row' : 'rows' : guide.count === 1 ? 'column' : 'columns'}` });
    });
    const style = resolveStyleNode(source.representative.gridStyleRef), context = getContext();
    return Object.freeze({ visible: source.visible, editable: context.editable, mixed: source.mixed,
      rows: Object.freeze(rows), styleName: source.representative.gridStyleRef ? source.representative.gridStyleName || style?.name || '' : '', canApplyStyle: source.canApplyStyle,
      styles: Object.freeze([...source.resources.styles.values()].map(style => Object.freeze({ id: style.id, name: style.name, active: source.targets.every(target => styleMatches(target.model.gridStyleRef, style)) }))),
      variables: Object.freeze([...source.resources.variables.values()].filter(variable => compatibleVariable(variable, source.resources.collections))
        .map(variable => {
          const values = source.targets.map(target => variableNumber(target.model, variable.id));
          const value = values.every(value => Object.is(value, values[0])) ? Number.isFinite(values[0]) ? formatMetric(values[0]) : '' : 'Mixed';
          return Object.freeze({ id: variable.id, name: variableName(variable), collection: variableCollectionName(variable), value });
        })) });
  };
}
