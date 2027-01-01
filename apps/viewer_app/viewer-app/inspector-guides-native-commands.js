import { documentRecordsEquivalent } from '../core/document-records.js';
import { LAYOUT_GUIDE_NUMBER_FIELDS, layoutGuideNumberVariableId, layoutGuideWithNumberBinding, layoutGuideWithoutNumberBinding } from '../data/layout-guide-variable-bindings.js';

export const GUIDE_NUMERIC_FIELDS = Object.freeze(['size', 'count', 'margin', 'gutter', 'opacity']);
export const GUIDE_OWNED_FIELDS = Object.freeze(['layoutGrids', 'gridStyleRef', 'gridStyleName']);
const TYPES = new Set(['GRID', 'COLUMNS', 'ROWS']);
const ALIGNMENTS = new Set(['STRETCH', 'MIN', 'CENTER', 'MAX']);

/** Native policies only. Complete canonical records and resources never enter
 * a UI store; every alias and unrelated record property keeps its own owner. */
export function createInspectorGuidesCommands({ normalize, defaultGuide, rgbaParts, rgbaFromParts, parseColor, stylePatch, variableAllowed, variableValue, resolveGuide }) {
  const guides = node => (node.layoutGrids || []).map(normalize);
  function direct(node, next) {
    if (documentRecordsEquivalent(guides(node), next)) return node;
    return { ...node, layoutGrids: next, gridStyleRef: null, gridStyleName: '' };
  }
  function edit(node, index, change) {
    const rows = guides(node);if (!Number.isInteger(index) || index < 0 || !rows[index]) return null;
    const next = change(rows[index]);if (!next) return null;
    return direct(node, rows.map((row, position) => position === index ? next : row));
  }
  return Object.freeze({
    record(command, resources) {
      if (!command || typeof command !== 'object') return null;
      const { kind, index, field, value } = command;
      if (kind === 'add') return node => direct(node, [defaultGuide(), ...guides(node)]);
      if (kind === 'apply-style') {
        const style = resources?.styles?.get(command.id);
        if (!style || style.styleType !== 'GRID') return null;
        return node => ({ ...node, ...stylePatch(style) });
      }
      if (kind === 'detach-style') return node => node.gridStyleRef
        ? { ...node, gridStyleRef: null, gridStyleName: '' } : node;
      if (kind === 'type' && !TYPES.has(value) || kind === 'alignment' && !ALIGNMENTS.has(value)) return null;
      if (kind === 'field' && (!GUIDE_NUMERIC_FIELDS.includes(field) || !Number.isFinite(value))) return null;
      if (kind === 'hex' && !/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(value))) return null;
      if (kind === 'bind' && (!['size', 'margin', 'gutter'].includes(field)
        || !variableAllowed(resources?.variables?.get(command.id), resources?.collections))) return null;
      if (kind === 'detach-variable' && !['size', 'margin', 'gutter'].includes(field)) return null;
      if (!['remove', 'visibility', 'type', 'alignment', 'field', 'hex', 'bind', 'detach-variable'].includes(kind)) return null;
      return node => {
        if (kind === 'remove') {
          const rows = guides(node);return Number.isInteger(index) && index >= 0 && rows[index]
            ? direct(node, rows.filter((_, position) => position !== index)) : null;
        }
        return edit(node, index, row => {
          if (kind === 'visibility') return { ...row, visible: row.visible === false };
          if (kind === 'type') return { ...row, type: value, pattern: value };
          if (kind === 'alignment') return { ...row, alignment: value };
          if (kind === 'bind') {
            if (variableValue && !Number.isFinite(variableValue(node, command.id))) return null;
            return layoutGuideWithNumberBinding(row, field, command.id);
          }
          if (kind === 'detach-variable') {
            const detached = layoutGuideWithoutNumberBinding(row, field);
            if (detached === row || !layoutGuideNumberVariableId(row, field)) return detached;
            const effective = resolveGuide?.(node, row) || row;
            return { ...detached, ...Object.fromEntries(LAYOUT_GUIDE_NUMBER_FIELDS[field].slice(0, 2).map(name => [name, effective[field]])) };
          }
          if (kind === 'hex') {
            const old = rgbaParts(row.color), next = rgbaParts(parseColor(`#${value}`, row.color));
            if (old.r === next.r && old.g === next.g && old.b === next.b) return row;
            return { ...row, color: rgbaFromParts({ ...next, a: old.a }) };
          }
          if (field === 'opacity') {
            const parts = rgbaParts(row.color), alpha = Math.min(100, Math.max(0, value)) / 100;
            return parts.a === alpha ? row : { ...row, color: rgbaFromParts({ ...parts, a: alpha }) };
          }
          const numeric = field === 'count' ? Math.max(1, Math.round(value)) : Math.max(field === 'size' ? 1 : 0, value);
          const pair = { size: ['sectionSize', 'size'], count: ['count', 'sectionCount'], margin: ['margin', 'offset'], gutter: ['gutterSize', 'gutter'] }[field];
          if (!pair) return null;
          const detached = layoutGuideWithoutNumberBinding(row, field);
          return { ...detached, [pair[0]]: numeric, [pair[1]]: numeric };
        });
      };
    },
  });
}

export function restoreInspectorGuides(source, original) {
  return source.targets.map((target, index) => {
    const record = { ...target.record }, previous = original.targets[index]?.record;
    if (!previous || target.owner !== original.targets[index].owner || target.id !== original.targets[index].id) return null;
    for (const field of GUIDE_OWNED_FIELDS) {
      if (Object.hasOwn(previous, field)) record[field] = previous[field];else delete record[field];
    }
    return { ...target, record };
  });
}
