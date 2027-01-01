const properties = new Set(['opacity', 'cornerRadius', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight', 'visibility']);
const id = value => typeof value === 'string' && value.trim().length > 0;
const sameScope = (a, b) => !!a && !!b && a.scopeKey === b.scopeKey && a.pageId === b.pageId
  && a.pageRevision === b.pageRevision && a.selectionKey === b.selectionKey;

function copyCommand(value) {
  if (!value || typeof value !== 'object') return null;
  const { kind } = value;
  if (['toggle-visibility', 'remove-blend', 'apply-variable-property'].includes(kind)) return Object.freeze({ kind });
  if (kind === 'bind-visibility' && id(value.variableId)) return Object.freeze({ kind, variableId: value.variableId });
  if (kind === 'detach-variable' && properties.has(value.property)) return Object.freeze({ kind, property: value.property });
  if (kind === 'variable-mode' && id(value.collectionId) && id(value.modeId))
    return Object.freeze({ kind, collectionId: value.collectionId, modeId: value.modeId });
  if (kind === 'open-variable-source' && properties.has(value.property) && id(value.variableId))
    return Object.freeze({ kind, property: value.property, variableId: value.variableId });
  if (kind === 'history' && ['undo', 'redo'].includes(value.direction)) return Object.freeze({ kind, direction: value.direction });
  return null;
}

/** The native counterpart of the typed policy. It consumes the current
 * projector/menu/catalog, never the previously rendered UI or source records.
 * Authoritative resolver and exact record capabilities are checked separately.
 */
export function inspectorAppearanceCommandAllowed(view, command, catalog = null, menu = null) {
  const value = copyCommand(command);
  if (!view?.visible || !value) return false;
  const bound = ['detach-variable', 'open-variable-source'].includes(value.kind)
    ? value.property === 'visibility' ? view.visibility?.binding
      : view.fields.find(field => field.target === value.property)?.binding : null;
  switch (value.kind) {
    case 'toggle-visibility': return view.visibility?.enabled === true;
    case 'bind-visibility': return view.visibility?.enabled === true && view.visibility.variablePicker === true
      && catalog?.rows.some(row => row.id === value.variableId && !row.disabled) === true;
    case 'detach-variable': return bound?.detachable === true;
    case 'open-variable-source': return bound?.id === value.variableId;
    case 'remove-blend': return view.blend?.enabled === true && view.blend.applied === true;
    case 'variable-mode': return view.variableActionsEnabled === true
      && ((value.modeId === 'INHERIT' && view.modeRows.some(row => row.collectionId === value.collectionId && row.removable))
        || (menu?.kind === 'variable-mode' && menu.collectionId === value.collectionId
          && [menu.auto, ...menu.modes].some(row => row.value === value.modeId && !row.disabled)));
    case 'apply-variable-property': return view.applyVariableProperty === true && view.variableActionsEnabled === true;
    case 'history': return true;
    default: return false;
  }
}

/** Unimported native command boundary. `validate` is required: it must use the
 * authoritative source/capability/resolver, including Boolean eligibility,
 * alias identity and live collection/mode ownership. UI metadata alone never
 * authorizes a write. All ports are synchronous and must return true only for
 * a real acknowledged operation; void/Promise results are not success.
 *
 * `records` receives native plan names:
 *   toggle-visibility -> visibility-toggle
 *   remove-blend -> blend-remove
 *   detach-variable.property -> detach-variable.target
 *   bind-visibility -> visibility-bind
 *   variable-mode -> variable-mode
 * The native record owner must resolve binding values/active modes and install
 * complete record/geometry plans. Presence of a pure plan is not acknowledgement.
 *
 * Managers/navigation/history have separate ports and own their destination
 * focus. No focus restoration runs here. An acknowledged port may intentionally
 * retire the old selection; do not reinterpret its true result using that old
 * scope. Every port receives isCurrent for its own pre-write/terminal protocol.
 */
export function createInspectorAppearanceCommandExecutor(ports) {
  for (const name of ['getContext', 'read', 'menu', 'visibilityVariables', 'validate',
    'records', 'openVariableSource', 'applyVariableProperty', 'history']) {
    if (typeof ports?.[name] !== 'function') throw new TypeError(`Appearance commands require ${name}`);
  }

  function context() {
    const value = ports.getContext();
    if (!value || !id(value.scopeKey) || !id(value.pageId) || !id(value.selectionKey)
      || !Number.isSafeInteger(value.pageRevision) || value.pageRevision < 0) return null;
    return Object.freeze({ scopeKey: value.scopeKey, pageId: value.pageId,
      pageRevision: value.pageRevision, selectionKey: value.selectionKey,
      available: value.available === true, editable: value.editable === true });
  }

  return (command, operation) => {
    const value = copyCommand(command);
    if (!value) return false;
    const scope = context();
    if (!scope?.available || !scope.editable || !sameScope(scope, operation)
      || operation.available !== true || operation.editable !== true) return false;
    const current = () => {
      const live = context();
      if (!live?.available || !live.editable || !sameScope(scope, live) || operation.isCurrent?.() !== true) return false;
      const after = context();
      return after?.available === true && after.editable === true && sameScope(scope, after);
    };
    if (!current()) return false;
    const guarded = Object.freeze({ ...scope, isCurrent: current });
    const view = ports.read();
    if (!current() || !view?.visible) return false;

    let catalog = null, menu = null;
    if (value.kind === 'bind-visibility') {
      if (view.visibility?.enabled !== true || view.visibility.variablePicker !== true) return false;
      // Eligibility is independent of the old popup's search/source filter.
      catalog = ports.visibilityVariables('', 'ALL_LIBRARIES');
      if (!current()) return false;
    }
    if (value.kind === 'variable-mode') {
      const row = view.modeRows.find(row => row.collectionId === value.collectionId && row.enabled);
      if (!view.variableActionsEnabled || (!row && !view.applyVariableMode)) return false;
      menu = ports.menu(Object.freeze({ kind: 'variable-mode', collectionId: value.collectionId, source: row ? 'row' : 'main' }));
      if (!current()) return false;
    }
    if (!inspectorAppearanceCommandAllowed(view, value, catalog, menu)
      || ports.validate(value, guarded) !== true || !current()) return false;

    switch (value.kind) {
      case 'open-variable-source': return ports.openVariableSource(value.property, value.variableId, guarded) === true;
      case 'apply-variable-property': return ports.applyVariableProperty(guarded) === true;
      case 'history': return ports.history(value.direction, guarded) === true;
      case 'toggle-visibility': return ports.records(Object.freeze({ kind: 'visibility-toggle' }), guarded) === true;
      case 'remove-blend': return ports.records(Object.freeze({ kind: 'blend-remove' }), guarded) === true;
      case 'detach-variable': return ports.records(Object.freeze({ kind: 'detach-variable', target: value.property }), guarded) === true;
      case 'bind-visibility': return ports.records(Object.freeze({ kind: 'visibility-bind', variableId: value.variableId }), guarded) === true;
      case 'variable-mode': return ports.records(Object.freeze({ kind: 'variable-mode', collectionId: value.collectionId, modeId: value.modeId }), guarded) === true;
      default: return false;
    }
  };
}
