const sameScope = (a, b) => a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.selectionKey === b.selectionKey;

/** Revalidate the current presentation/capability immediately before invoking
 * a native owner. This also supports non-React native entry callers. */
export function inspectorLayoutCommandAllowed(view, command) {
  if (!view?.visible || !command) return false;
  const fields = view.fields || [], property = command.property;
  const field = property => fields.some(field => field.target.kind === 'property' && field.target.property === property);
  const variable = () => fields.some(field => field.variable === property);
  const track = () => view.grid?.tracks.find(row => row.id === command.id && row.axis === command.axis);
  switch (command.kind) {
    case 'flow': return view.flow.some(row => row.value === command.value && !row.disabled && !row.placeholder);
    case 'toggle-auto-layout': return view.toggle?.enabled === true;
    case 'fit': return view.fit === true;
    case 'aspect': return view.aspect?.enabled === true;
    case 'clip': return view.clip?.enabled === true;
    case 'wrap': return typeof view.wrap === 'boolean';
    case 'grid-auto-position': return typeof view.gridAutoPosition === 'boolean';
    case 'text-resize': return view.textResize.some(row => row.value === command.value && !row.disabled);
    case 'sizing': return ['FIXED', 'HUG', 'FILL'].includes(command.value)
      && fields.some(field => field.target.kind === 'property' && field.target.property === command.axis && field.menu?.kind === 'sizing');
    case 'alignment': return view.alignment.some(row => row.value === command.value && !row.disabled);
    case 'spacing': return ['itemSpacing', 'counterAxisSpacing', 'gridColumnGap', 'gridRowGap'].includes(property)
      && fields.some(field => field.editable === true && field.target.kind === 'property'
        && field.target.property === property && field.menu?.kind === 'spacing' && field.menu.property === property)
      && (command.value === 'AUTO' || Number.isFinite(command.value));
    case 'strokes': return !!view.settings && ['INCLUDED', 'EXCLUDED'].includes(command.value);
    case 'stacking': return !!view.settings && ['FIRST_ON_TOP', 'LAST_ON_TOP'].includes(command.value);
    case 'baseline': return view.settings?.baselineEnabled === true && ['ENABLED', 'DISABLED'].includes(command.value);
    case 'remove-constraint': return ['minWidth', 'maxWidth', 'minHeight', 'maxHeight'].includes(property) && field(property);
    case 'variable': case 'create-variable': return variable();
    case 'grid-dimensions': return !!view.grid && Number.isInteger(command.columns) && command.columns >= 1 && command.columns <= 100
      && (command.rows === null || (Number.isInteger(command.rows) && command.rows >= 1 && command.rows <= 100));
    case 'track-mode': return !!track() && ['FIXED', 'HUG', 'FILL'].includes(command.value);
    case 'track-add': return !!view.grid && ['column', 'row'].includes(command.axis);
    case 'track-remove': return !!track();
    case 'track-reorder': return !!track() && (command.beforeId === null || view.grid.tracks.some(row => row.axis === command.axis && row.id === command.beforeId && row.id !== command.id));
    case 'history': return ['undo', 'redo'].includes(command.direction);
    default: return false;
  }
}

export function createInspectorLayoutCommandExecutor({
  getContext, read, validate = () => true, records, flow, createVariable, history,
}) {
  return (command, operation) => {
    const scope = getContext();
    if (!operation?.isCurrent?.() || !scope.available || !scope.editable || !sameScope(scope, operation)) return false;
    const allowed = inspectorLayoutCommandAllowed(read(), command) && validate(command) === true;
    const current = getContext();
    if (!allowed || !operation.isCurrent() || !current.available || !current.editable || !sameScope(scope, current)) return false;
    if (command.kind === 'history') return history(command.direction) === true;
    if (command.kind === 'flow' || command.kind === 'toggle-auto-layout') return flow(command, operation) === true;
    if (command.kind === 'create-variable') return createVariable(command.property, operation) === true;
    return records(command, operation) === true;
  };
}
