/** Native Layout record transforms extracted from the previous controls.
 * UI command data is scalar; pure native helpers retain all geometry, sizing,
 * text measurement, variable resolution and Grid normalization. */
export function createInspectorLayoutRecordCommand({
  layout, enable, isAspectLocked, aspect, clip, fit, sizing, textChoice,
  numericValue, unbind, fixedDistribution, alignment, toggleAlignment,
  autoSizeText, gridDimensions, tracks, withTracks, updateTrack, addTrack,
  removeTrack, reorderTrack, variableFields, variableBinding, readVariable,
  variableType, resolveVariable, variableModes,
}) {
  return (command) => {
    const kind = command?.kind, property = command?.property;
    const options = { kind: kind === 'text-resize' ? 'text' : 'layout',
      historyLabel: `layout ${kind}`, reflowAutoLayout: true,
      reflowAutoLayoutAncestors: true, reflowAutoLayoutSelectionRoots: true,
      directAutoLayoutReflow: true, preserveSceneDocumentRaster: true,
      preservePendingSceneDocumentRaster: true, preserveCurrentCanvasOnPendingRaster: true };
    let mutate;
    switch (kind) {
      case 'fit': mutate = fit; break;
      case 'aspect': mutate = node => aspect(node, !isAspectLocked(node));options.reflowAutoLayout = false;break;
      case 'clip': mutate = node => clip(node, node.clipsContent !== true);options.reflowAutoLayout = false;break;
      case 'wrap': mutate = node => {
        const base = layout(node) ? node : enable(node, 'HORIZONTAL');
        const enabled = String(node.layoutWrap || '').toUpperCase() !== 'WRAP';
        const next = { ...base, layoutWrap: enabled ? 'WRAP' : 'NO_WRAP' };
        if (enabled && !base.counterAxisAlignContent && !base.alignContent) {
          next.counterAxisAlignContent = 'AUTO';next.alignContent = 'AUTO';
        }
        return next;
      }; break;
      case 'grid-auto-position': mutate = node => {
        const enabled = node.gridAutoPosition === false || String(node.gridItemsPositioning || '').toUpperCase() === 'MANUAL';
        return { ...node, gridAutoPosition: enabled, gridItemsPositioning: enabled ? 'ROW_AUTO_FLOW' : 'MANUAL' };
      }; break;
      case 'text-resize':
        if (!['Auto width', 'Auto height', 'Fixed size'].includes(command.value)) return null;
        mutate = node => textChoice(node, 'set-text-resize', '', command.value);break;
      case 'sizing':
        if (!['width', 'height'].includes(command.axis) || !['FIXED', 'HUG', 'FILL'].includes(command.value)) return null;
        mutate = node => sizing(node, command.axis, command.value);break;
      case 'alignment': mutate = node => {
        const nextAlignment = (command.toggleSpacing ? toggleAlignment : alignment)(node, command.value);
        const base = command.toggleSpacing && nextAlignment.primaryAxisAlignItems === 'SPACE_BETWEEN'
          ? fixedDistribution(node, 'primary') : node;
        return { ...base, ...nextAlignment, primaryAxisAlignment: nextAlignment.primaryAxisAlignItems,
          counterAxisAlignment: nextAlignment.counterAxisAlignItems };
      }; break;
      case 'spacing': {
        if (!['itemSpacing', 'counterAxisSpacing', 'gridColumnGap', 'gridRowGap'].includes(property)
          || (command.value !== 'AUTO' && !Number.isFinite(command.value))) return null;
        const counter = property === 'counterAxisSpacing' || property === 'gridRowGap';
        mutate = node => {
          if (command.value === 'AUTO') {
            const base = fixedDistribution(unbind(node, property), counter ? 'counter' : 'primary');
            return counter ? { ...base, counterAxisAlignContent: 'SPACE_BETWEEN', alignContent: 'SPACE_BETWEEN' }
              : { ...base, primaryAxisAlignItems: 'SPACE_BETWEEN', primaryAxisAlignment: 'SPACE_BETWEEN' };
          }
          const base = numericValue(node, property, counter ? Math.max(command.value, 0) : command.value);
          return counter ? base : { ...base, primaryAxisAlignItems: 'MIN', primaryAxisAlignment: 'MIN' };
        };break;
      }
      case 'strokes':
        if (!['INCLUDED', 'EXCLUDED'].includes(command.value)) return null;
        mutate = node => ({ ...node, layoutStrokesIncluded: command.value === 'INCLUDED',
          strokesIncludedInLayout: command.value === 'INCLUDED', includeStrokesInLayout: command.value === 'INCLUDED' });break;
      case 'stacking':
        if (!['FIRST_ON_TOP', 'LAST_ON_TOP'].includes(command.value)) return null;
        mutate = node => ({ ...node, itemReverseZIndex: command.value === 'FIRST_ON_TOP',
          layoutCanvasStacking: command.value, canvasStacking: command.value });break;
      case 'baseline':
        if (!['ENABLED', 'DISABLED'].includes(command.value)) return null;
        mutate = node => ({ ...node, layoutAlignTextBaseline: command.value === 'ENABLED',
          alignTextBaseline: command.value === 'ENABLED', textBaselineAlignment: command.value });break;
      case 'remove-constraint':
        if (!['minWidth', 'maxWidth', 'minHeight', 'maxHeight'].includes(property)) return null;
        mutate = node => { const next = { ...unbind(node, property) };delete next[property];return autoSizeText(node, next); };break;
      case 'variable': {
        const fields = variableFields(property);
        const variable = command.id === null ? null : readVariable(command.id);
        if (!fields.length || (command.id !== null && (!variable || !['FLOAT', 'NUMBER'].includes(variableType(variable))))) return null;
        mutate = node => {
          const binding = variableBinding(node, property)?.binding || null;
          let next = unbind(node, property);
          const resolved = resolveVariable(variable ? { value: { aliasId: variable.id } } : binding, variableModes(node));
          const value = Number(resolved);
          if (Number.isFinite(value)) next = numericValue(next, property, Math.max(value, ['width', 'height'].includes(property) ? 1 : 0));
          if (variable) next = { ...next, variableBindings: [...(next.variableBindings || []),
            ...fields.map(field => ({ field, value: { type: 'ALIAS', resolvedType: variableType(variable), aliasId: variable.id } }))] };
          return ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'].includes(property) ? autoSizeText(node, next) : next;
        };
        options.reflowAutoLayoutAncestors = false;
        options.directAutoLayoutReflow = !['width', 'height'].includes(property);
        options.kind = ['width', 'height'].includes(property) ? 'position' : 'layout';break;
      }
      case 'grid-dimensions':
        if (!Number.isInteger(command.columns) || command.columns < 1 || command.columns > 100
          || (command.rows !== null && (!Number.isInteger(command.rows) || command.rows < 1 || command.rows > 100))) return null;
        mutate = node => gridDimensions(node, command.columns, command.rows);break;
      case 'track-mode': case 'track-add': case 'track-remove': case 'track-reorder': {
        if (!['column', 'row'].includes(command.axis)) return null;
        if (kind === 'track-mode' && !['FIXED', 'HUG', 'FILL'].includes(command.value)) return null;
        mutate = node => {
          const current = tracks(node, command.axis), index = current.findIndex(track => track.id === command.id);
          if (kind !== 'track-add' && index < 0) return null;
          let next;
          if (kind === 'track-add') next = addTrack(current, command.axis, null, { resolvedSize: Math.max(Number(current.at(-1)?.resolvedSize) || 0, 0) });
          else if (kind === 'track-remove') next = removeTrack(current, index);
          else if (kind === 'track-reorder') {
            const before = command.beforeId === null ? current.length : current.findIndex(track => track.id === command.beforeId);
            if (before < 0 || before === index) return null;
            next = reorderTrack(current, index, before > index ? before - 1 : before);
          } else next = updateTrack(current, index, track => {
            const resolvedSize = Math.max(Number(track.resolvedSize ?? track.value) || 0, 0);
            return { ...track, mode: command.value, value: command.value === 'FILL' ? 1 : command.value === 'HUG' ? 0 : resolvedSize, resolvedSize };
          });
          return withTracks(node, command.axis, next, { explicitRowCount: command.axis === 'row', disableWhenEmpty: kind === 'track-remove' });
        };break;
      }
      default: return null;
    }
    return Object.freeze({ mutate, options: Object.freeze(options) });
  };
}
