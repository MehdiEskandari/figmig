import type { AppearanceBinding, AppearanceCommand, AppearanceContext, AppearanceField, AppearanceMenu, AppearanceMenuSnapshot, AppearanceNumericTarget, AppearanceSnapshot, AppearanceVisibilityCatalog } from './types';
import type { AppearanceAnchor } from './ui-types';
export const sameAppearanceScope = (a: AppearanceContext, b: AppearanceContext) => a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.pageRevision === b.pageRevision && a.selectionKey === b.selectionKey && a.editable === b.editable;
export const appearanceMenuKey = (menu: AppearanceMenu) => menu.kind === 'blend' ? `blend:${menu.source}` : menu.kind === 'variable-mode' ? `variable-mode:${menu.source}:${menu.collectionId}` : menu.kind;
export function copyAppearanceAnchor(value: AppearanceAnchor): AppearanceAnchor | null {
  if (![value.left, value.right, value.top, value.bottom].every(Number.isFinite) || value.right < value.left || value.bottom < value.top) return null;
  return Object.freeze({ left: value.left, right: value.right, top: value.top, bottom: value.bottom });
}
const binding = (value: AppearanceBinding | null): AppearanceBinding | null => value ? Object.freeze({ id: value.id, name: value.name, leaf: value.leaf, fields: Object.freeze([...value.fields]), detachable: value.detachable }) : null;
export function copyAppearanceSnapshot(value: AppearanceSnapshot): AppearanceSnapshot {
  return Object.freeze({ visible: value.visible, title: 'Appearance', multi: value.multi, mixedText: value.mixedText,
    fields: Object.freeze(value.fields.map(field => Object.freeze({ target: field.target, label: field.label, icon: field.icon, row: field.row,
      value: field.value, display: field.display, editorValue: field.editorValue, placeholder: field.placeholder, mixed: field.mixed,
      editable: field.editable, scrubbable: field.scrubbable, scrubValue: field.scrubValue, scrubKind: field.scrubKind,
      manualEditOnValue: field.manualEditOnValue, min: field.min, max: field.max, step: field.step, binding: binding(field.binding) }))),
    individualCorners: Object.freeze({ supported: value.individualCorners.supported, open: value.individualCorners.open, enabled: value.individualCorners.enabled }),
    smoothing: value.smoothing ? Object.freeze({ percent: value.smoothing.percent, display: value.smoothing.display, enabled: value.smoothing.enabled }) : null,
    visibility: value.visibility ? Object.freeze({ visible: value.visibility.visible, mixed: value.visibility.mixed, checked: value.visibility.checked,
      label: value.visibility.label, title: value.visibility.title, enabled: value.visibility.enabled, variablePicker: value.visibility.variablePicker, binding: binding(value.visibility.binding) }) : null,
    blend: value.blend ? Object.freeze({ value: value.blend.value, label: value.blend.label, mixed: value.blend.mixed, applied: value.blend.applied,
      header: value.blend.header, row: value.blend.row, enabled: value.blend.enabled }) : null,
    applyVariableMode: value.applyVariableMode, applyVariableProperty: value.applyVariableProperty, variableActionsEnabled: value.variableActionsEnabled,
    modeRows: Object.freeze(value.modeRows.map(row => Object.freeze({ collectionId: row.collectionId, collectionName: row.collectionName,
      modeId: row.modeId, inheritedModeId: row.inheritedModeId, label: row.label, explicit: row.explicit, removable: row.removable, enabled: row.enabled }))),
  });
}
export function copyAppearanceMenu(value: AppearanceMenuSnapshot): AppearanceMenuSnapshot {
  if (!value) return null;
  const option = <T extends string>(row: { value: T; label: string; selected: boolean; disabled: boolean }) => Object.freeze({ value: row.value, label: row.label, selected: row.selected, disabled: row.disabled });
  if (value.kind === 'blend') return Object.freeze({ kind: value.kind, source: value.source, role: value.role, label: value.label, groups: Object.freeze(value.groups.map(group => Object.freeze(group.map(option)))) });
  if (value.kind === 'variable-mode-main') return Object.freeze({ kind: value.kind, role: value.role, heading: value.heading,
    collections: Object.freeze(value.collections.map(row => Object.freeze({ id: row.id, name: row.name, applied: row.applied, disabled: row.disabled }))) });
  return Object.freeze({ kind: value.kind, collectionId: value.collectionId, source: value.source, role: value.role, label: value.label,
    activeIndex: value.activeIndex, auto: option(value.auto), modes: Object.freeze(value.modes.map(option)) });
}
export function copyVisibilityCatalog(value: AppearanceVisibilityCatalog): AppearanceVisibilityCatalog {
  return Object.freeze({ detachable: value.detachable,
    rows: Object.freeze(value.rows.map(row => Object.freeze({ id: row.id, name: row.name, leaf: row.leaf, collectionId: row.collectionId, collectionName: row.collectionName, value: row.value, selected: row.selected, folder: row.folder, sourceLibraryName: row.sourceLibraryName, disabled: row.disabled === true }))),
    collections: Object.freeze(value.collections.map(row => Object.freeze({ id: row.id, name: row.name }))),
    sources: Object.freeze((value.sources || []).map(row => Object.freeze({ id: row.id, name: row.name, divider: row.divider === true }))) });
}
export function appearanceField(view: AppearanceSnapshot | null, target: AppearanceNumericTarget): AppearanceField | null {
  if (!view?.visible) return null;
  if (target !== 'smoothing') return view.fields.find(field => field.target === target) || null;
  const smoothing = view.smoothing;
  return smoothing ? { target, label: 'Corner smoothing percentage', icon: 'appearanceCornerSmoothing', row: 'main', value: smoothing.percent,
    display: smoothing.display, editorValue: smoothing.display, placeholder: '', mixed: false, editable: smoothing.enabled,
    scrubbable: false, scrubValue: null, scrubKind: null, manualEditOnValue: false, min: 0, max: 100, step: 1, binding: null } : null;
}
export function appearanceMenuEnabled(view: AppearanceSnapshot | null, menu: AppearanceMenu) {
  if (!view?.visible) return false;
  switch (menu.kind) {
    case 'blend': return view.blend?.enabled === true && (menu.source === 'header' ? view.blend.header === 'apply' : view.blend.row);
    case 'smoothing': return view.smoothing?.enabled === true;
    case 'visibility-variables': return view.visibility?.enabled === true && view.visibility.variablePicker;
    case 'variable-mode-main': return view.applyVariableMode && view.variableActionsEnabled;
    case 'variable-mode': return menu.source === 'main' ? view.applyVariableMode && view.variableActionsEnabled : view.modeRows.some(row => row.collectionId === menu.collectionId && row.enabled);
  }
}
export function appearanceMenuRows(snapshot: AppearanceMenuSnapshot) {
  if (!snapshot) return [];
  if (snapshot.kind === 'blend') return snapshot.groups.flat().map(row => ({ id: row.value, label: row.label, selected: row.selected, disabled: row.disabled }));
  if (snapshot.kind === 'variable-mode-main') return snapshot.collections.map(row => ({ id: row.id, label: row.name, selected: row.applied, disabled: row.disabled }));
  return [snapshot.auto, ...snapshot.modes].map(row => ({ id: row.value, label: row.label, selected: row.selected, disabled: row.disabled }));
}
export function appearanceCommandAllowed(view: AppearanceSnapshot | null, command: AppearanceCommand, catalog: AppearanceVisibilityCatalog | null, menu: AppearanceMenuSnapshot = null) {
  if (!view?.visible) return false;
  const bound = command.kind === 'detach-variable' || command.kind === 'open-variable-source' ? command.property === 'visibility' ? view.visibility?.binding : view.fields.find(field => field.target === command.property)?.binding : null;
  switch (command.kind) {
    case 'toggle-visibility': return view.visibility?.enabled === true;
    case 'bind-visibility': return view.visibility?.enabled === true && view.visibility.variablePicker && !!catalog?.rows.some(row => row.id === command.variableId && !row.disabled);
    case 'detach-variable': return bound?.detachable === true;
    case 'open-variable-source': return bound?.id === command.variableId;
    case 'remove-blend': return view.blend?.enabled === true && view.blend.applied;
    case 'variable-mode': return command.modeId === 'INHERIT' && view.modeRows.some(row => row.collectionId === command.collectionId && row.removable)
      || menu?.kind === 'variable-mode' && menu.collectionId === command.collectionId && [menu.auto, ...menu.modes].some(row => row.value === command.modeId && !row.disabled);
    case 'apply-variable-property': return view.applyVariableProperty && view.variableActionsEnabled;
    case 'history': return true;
  }
}
// Keyboard arrows retain the native scalar steps; Alt precision belongs to scrubbing.
export const appearanceStep = (key: string, shift = false, _alt = false) => (key === 'ArrowUp' ? 1 : key === 'ArrowDown' ? -1 : 0) * (shift ? 10 : 1);
