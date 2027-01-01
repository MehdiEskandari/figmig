import { parseTypographyMetricInput, stepTypographyMetricInput } from './inspector-typography-values.js';
import { TYPOGRAPHY_SETTINGS_PROPERTIES, parseTypographySettingsInput, stepTypographySettingsInput, typographySettingsChoiceAllowed } from './inspector-typography-settings.js';
import { createTextStyleEditorDraft, textStyleNodeWithEditorField, textStyleNodeWithChoice } from './text-style-editor.js';
import { nodeWithoutTypographyVariableBindings } from '../inspector/typography-variable-binding-utils.js';
import { nodeWithTypographyMetricValue } from './typography-mutation-utils.js';
import { TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES } from './inspector-typography-variables.js';

/** Native definition/cohort authority. Only display values and typed commands
 * cross the bridge. Numeric input stages a private definition until commit,
 * preserving the definition editor's existing Enter/blur semantics. */
export function createNativeTextStyleEditor(ports) {
  let lease = null, sequence = 0, pending = null, writing = 0;
  let font = null, settings = null, variable = null, childSequence = 0;
  const signature = record => JSON.stringify(record);
  const key = target => `${target.owner}:${target.id}`;
  const baseCurrent = active => {
    if (!active) return false;
    const current = ports.context();
    const valid = lease === active && !active.retired && current.available && current.scopeKey === active.scope.scopeKey
      && current.pageId === active.scope.pageId && (!active.sourceCurrent || active.sourceCurrent());
    if (!valid) active.retired = true;
    return valid;
  };
  function current() {
    const active = lease;
    if (!active) return false;
    if (!baseCurrent(active)) { active.retired = true; return false; }
    if (writing) return true;
    const live = ports.capture(ports.readStyle(active.id));
    const expectedTargets = new Map(active.targets.map(target => [key(target), target]));
    const valid = live?.length === active.targets.length && live.every(target => {
      const expected = expectedTargets.get(key(target));
      return expected && target.record === expected.record && target.version === expected.version
        && signature(target.record) === expected.signature;
    });
    if (!valid) active.retired = true;
    return !!valid;
  }
  const style = () => current() ? ports.readStyle(lease.id) : null;
  const context = () => {
    const scope = ports.context(), record = lease && ports.readStyle(lease.id);
    const editable = scope.editable === true && !(record?.catalogOnly === true && record.applicationStatus !== 'ready');
    if (lease && lease.editable !== editable) { lease.editable = editable; lease.capabilityEpoch++; pending = null; }
    return { ...scope, selectionKey: lease ? `text-style-definition:${lease.token}:${lease.capabilityEpoch}` : '',
      available: current(), editable: !!lease && current() && editable };
  };
  const allowed = operation => !!operation?.isCurrent?.() && context().editable && !writing;
  function accept(active, changes) {
    if (!baseCurrent(active)) return false;
    const changedKeys = new Set(changes.map(key));
    const next = active.targets.map(target => changedKeys.has(key(target))
      ? { ...target, ...ports.readTarget(target.owner, target.id) } : target);
    if (next.some(target => !target.record)) return false;
    active.targets = next.map(target => ({ ...target, signature: signature(target.record) }));
    return true;
  }
  function perform(next, label, operation) {
    if (!allowed(operation)) return false;
    const previous = style();
    if (!previous || !next || next.id !== previous.id) return false;
    if (ports.equivalent(previous, next)) return true;
    const active = lease;
    writing++;
    try { return ports.commit(previous, next, label, { context, targets: active.targets,
      isCurrent: () => baseCurrent(active) && ports.context().editable, acknowledge: changes => accept(active, changes) }) === true; }
    finally { writing--; ports.publish(); }
  }
  const close = (restoreFocus = false) => {
    const closing = lease;
    pending = font = settings = variable = null; lease = null;
    ports.disconnect();
    if (closing && restoreFocus) ports.restoreFocus(closing.source, closing.id, () => {
      const scope = ports.context();
      return !lease && sequence === closing.token && scope.scopeKey === closing.scope.scopeKey && scope.pageId === closing.scope.pageId && scope.available;
    });
  };
  const engine = Object.freeze({
    draftCommitPolicy: 'valid-only',
    context,
    read() {
      const node = style();
      return { presentation: node ? ports.readTypography(node) : null, settings: node ? ports.readSettings(node) : null, menuId: '' };
    },
    parse: (property, raw) => TYPOGRAPHY_SETTINGS_PROPERTIES.includes(property)
      ? parseTypographySettingsInput(property, raw) : parseTypographyMetricInput(property, raw),
    step: (property, raw, delta) => TYPOGRAPHY_SETTINGS_PROPERTIES.includes(property)
      ? stepTypographySettingsInput(property, raw, delta) : stepTypographyMetricInput(property, raw, delta),
    begin(property, kind, operation) {
      if (!allowed(operation) || !['input', 'scrub'].includes(kind)
        || !['fontSize', 'lineHeight', 'letterSpacing', ...TYPOGRAPHY_SETTINGS_PROPERTIES].includes(property)) return null;
      pending = { token: `text-style-field:${++childSequence}`, property, style: style(), operation, draft: null };
      return pending.token;
    },
    preview(token, value, operation) {
      if (!pending || pending.token !== token || !allowed(operation) || !pending.operation.isCurrent()) return false;
      const node = nodeWithoutTypographyVariableBindings(pending.style, pending.property);
      pending.draft = ['lineHeight', 'letterSpacing'].includes(pending.property)
        ? nodeWithTypographyMetricValue(node, pending.property, value, { preserveUnit: true })
        : value === 'Auto' ? (() => { const next = { ...node }; delete next[pending.property]; return next; })()
          : textStyleNodeWithEditorField(node, createTextStyleEditorDraft(node), pending.property, String(value));
      return true;
    },
    finish(token, phase, operation) {
      if (!pending || pending.token !== token) return false;
      const closing = pending; pending = null;
      return phase !== 'commit' || !closing.draft ? true : perform(closing.draft, `edit text style ${closing.property}`, operation);
    },
    execute(command, operation) {
      if (!current() || !operation?.isCurrent?.()) return false;
      if (command.kind === 'history') { if (!ports.context().editable) return false; close(); return ports.history(command.direction); }
      if (command.kind === 'font-variables' || command.kind === 'menu' && command.id === 'typography-font-style-variable') {
        return ports.openVariable(command.kind === 'font-variables' ? 'fontFamily' : 'fontStyle');
      }
      return false;
    },
    fonts: {
      open(kind, operation) { if (!current() || !operation?.isCurrent?.()) return null; font = { token: `text-style-font:${++childSequence}`, kind, operation, offered: new Set() }; return font.token; },
      current(token, operation) { return font?.token === token && current() && operation?.isCurrent?.() && font.operation.isCurrent(); },
      read(query, operation) {
        const active = font;
        if (!active || !current() || !operation?.isCurrent?.() || active.kind !== query.kind) return [];
        const rows = ports.readFonts(style(), query);
        if (font !== active || !current() || !operation.isCurrent() || !active.operation.isCurrent()) return [];
        active.offered = new Set(rows.map(row => row.value)); return rows;
      },
      choose(token, value, operation) {
        if (font?.token !== token || !font.offered.has(value) || !allowed(operation) || !font.operation.isCurrent()) return false;
        const kind = font.kind; font = null;
        return perform(textStyleNodeWithChoice(style(), kind === 'family' ? 'set-font-family' : 'set-font-style', '', value), `edit text style font ${kind}`, operation);
      },
      close(token) { if (font?.token === token) font = null; },
    },
    settings: {
      open(operation) { if (!current() || !operation?.isCurrent?.()) return null; settings = { token: `text-style-settings:${++childSequence}`, operation }; return settings.token; },
      current(token, operation) { return settings?.token === token && current() && operation?.isCurrent?.() && settings.operation.isCurrent(); },
      choose(token, choice, operation) {
        if (settings?.token !== token || !allowed(operation) || !settings.operation.isCurrent() || !typographySettingsChoiceAllowed(choice)
          || ['set-text-align', 'set-text-list-style', 'set-text-truncation'].includes(choice.action)) return false;
        const node = style();
        if (choice.action.startsWith('set-text-decoration-') && node.textDecoration !== 'UNDERLINE') return false;
        const next = choice.action === 'set-text-decoration-color'
          ? textStyleNodeWithEditorField(node, createTextStyleEditorDraft(node), 'textDecorationColor', choice.value)
          : textStyleNodeWithChoice(node, choice.action, choice.property, choice.value);
        return perform(next, 'edit text style details', operation);
      },
      close(token) { if (settings?.token === token) settings = null; },
    },
    variables: {
      open(property, operation) { if (!['fontFamily', 'fontStyle', ...TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES].includes(property) || !current() || !operation?.isCurrent?.()) return null; variable = { token: `text-style-variable:${++childSequence}`, property, operation, offered: new Map() }; return variable.token; },
      current(token, operation) { return variable?.token === token && current() && operation?.isCurrent?.() && variable.operation.isCurrent(); },
      read(token, query, operation) {
        const active = variable;
        if (active?.token !== token || active.property !== query.property || !current() || !operation?.isCurrent?.()) return null;
        const catalog = ports.readVariables(style(), query);
        if (!catalog || variable !== active || !current() || !operation.isCurrent() || !active.operation.isCurrent()) return null;
        active.offered = new Map(catalog.rows.map(row => [row.id, { row, resource: ports.captureVariable(style(), query.property, row.id) }]));
        return catalog;
      },
      choose(token, id, operation) {
        const offered = variable?.offered.get(id);
        if (variable?.token !== token || !offered || offered.row.unavailable || !allowed(operation) || !variable.operation.isCurrent()
          || !ports.variableCurrent(offered.resource)) return false;
        const next = ports.styleWithVariable(style(), variable.property, offered.resource); variable = null;
        return perform(next, 'apply text style variable', operation);
      },
      create(token, operation) { return variable?.token === token && allowed(operation) && ports.createVariable(variable.property); },
      close(token) { if (variable?.token === token) variable = null; },
    },
  });
  return Object.freeze({ engine, current, context,
    isOpen: () => !!lease,
    activeId: () => current() ? lease.id : null,
    commit(next, label) { return perform(next, label, { ...context(), isCurrent: current }); },
    bindCreatedVariable(property, id) {
      if (!['fontFamily', 'fontStyle', ...TYPOGRAPHY_NUMBER_VARIABLE_PROPERTIES].includes(property)) return false;
      const node = style(), resource = node && ports.captureVariable(node, property, id);
      return !!resource && ports.variableCurrent(resource)
        && perform(ports.styleWithVariable(node, property, resource), 'apply text style variable', { ...context(), isCurrent: current });
    },
    open(node, placement, source = '', sourceCurrent = null) {
      close();
      const scope = ports.context(), targets = ports.capture(node);
      if (!scope.available || !targets?.length || targets.some(target => !target.record) || sourceCurrent && !sourceCurrent()) return false;
      lease = { id: node.id, token: ++sequence, source, sourceCurrent, scope, placement,
        targets: targets.map(target => ({ ...target, signature: signature(target.record) })), retired: false, capabilityEpoch: 0, editable: scope.editable === true };
      ports.connect(engine); return current();
    },
    readEditor() {
      const node = style(); if (!node) return null;
      const draft = createTextStyleEditorDraft(node, lease.placement);
      return Object.freeze({ id: draft.styleId, name: draft.name, path: draft.namePath, description: draft.description,
        left: draft.left, top: draft.top, preview: ports.readSettings(node).preview,
        variableCreationOpen: ports.variableCreationCurrent?.(node.id, context().selectionKey) === true });
    },
    field(field, value, operation) {
      if (!['name', 'description'].includes(field) || typeof value !== 'string' || value.length > 4096 || field === 'name' && !value.trim()) return false;
      const node = style(); return perform(textStyleNodeWithEditorField(node, createTextStyleEditorDraft(node), field, value), `edit text style ${field}`, operation);
    },
    move(left, top, operation) {
      if (!current() || !operation?.isCurrent?.() || ![left, top].every(Number.isFinite)) return false;
      lease.placement = { left, top }; ports.publish(); return true;
    },
    delete(operation) {
      if (!allowed(operation)) return false;
      const node = style(), active = lease; writing++;
      try { return ports.delete(node, () => baseCurrent(active) && ports.context().editable); }
      finally { writing--; if (lease === active) close(); else ports.publish(); }
    },
    close,
    reconcile() { if (lease && !writing && !current()) close(); else ports.publish(); },
    dispose: () => close(),
  });
}
