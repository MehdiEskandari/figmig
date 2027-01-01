import { createVariableIdentityMap } from '../data/variable-resolver.js';
import { paintColorVariableId, paintWithoutColorVariableBinding } from '../data/paint-variable-bindings.js';

/** Library commands against the original native Pencil array and captured
 * definition/page closure. A Style replaces the complete tool stack. Header
 * variable apply creates one solid paint; row apply/detach keeps sibling paints
 * and the native row's type/opacity. No selected node, document transaction,
 * history, publication or backing initialization belongs to this owner. */
export function createPencilPaintEditorCommands(native) {
  for (const name of ['readSource', 'readSlot', 'projectInput', 'paintStylePatch', 'variableResolvedType',
    'paintWithColor', 'defaultPaintForType', 'clonePaint', 'equivalent', 'planAuxiliary', 'install', 'readUi']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Pencil paint commands require ${name}`);
  }
  function execute(snapshot, target, command, protocol) {
    if (!['library-selection', 'detach-variable'].includes(command?.kind)
      || snapshot?.request?.collection !== 'designPencilStrokes' || !snapshot.context.editable
      || target.gradientStopIndex !== undefined || command.gradientStopIndex !== undefined
      || snapshot.slots?.length !== 1 || !protocol?.isCurrent?.()) return false;
    const slot = snapshot.slots[0], source = snapshot.sources.find(entry => entry.owner === 'tool'
      && entry.id === native.pencilToolId && entry.id === slot.id);
    if (!Array.isArray(source?.record) || slot.owner !== 'tool' || slot.collection !== 'designPencilStrokes'
      || slot.index !== snapshot.request.index || !slot.exists || source.record[slot.index] !== slot.item) return false;
    const current = () => protocol.isCurrent() === true && snapshot.sources.every(entry => {
      const live = native.readSource(entry.owner, entry.id, snapshot.context);
      return live?.record === entry.record && live.version === entry.version;
    }) && (() => {
      const live = native.readSlot(source, slot, snapshot.context);
      return live?.item === slot.item && live.exists === slot.exists && live.version === slot.version;
    })() && protocol.isCurrent() === true;
    if (!current()) return false;
    const projected = native.projectInput(snapshot, target, { isCurrent: current });
    if (!projected || !current()) return false;
    let prepared;
    if (command.kind === 'library-selection' && command.entryType === 'style') {
      const definition = snapshot.sources.find(entry => entry.owner === 'style' && entry.id === command.id)?.record;
      if (!definition || definition.styleType !== 'FILL'
        || definition.catalogOnly === true && definition.applicationStatus !== 'ready') return false;
      const paints = native.paintStylePatch(definition, 'strokes')?.strokes;
      if (!Array.isArray(paints) || !paints.length || paints.some(paint => !paint || typeof paint !== 'object' || Array.isArray(paint))) return false;
      const nextRecord = paints.map(paint => native.clonePaint(paint));
      prepared = Object.freeze({ owner: 'tool', id: source.id, collection: 'designPencilStrokes', index: slot.index,
        kind: 'replace', previousRecord: source.record, nextRecord, previousSlot: slot.item,
        nextSlot: nextRecord[slot.index] ?? null, changed: !native.equivalent(source.record, nextRecord), historyChanged: false });
    } else {
      if (command.kind === 'library-selection' && command.entryType !== 'variable') return false;
      const variables = createVariableIdentityMap(snapshot.sources.filter(entry => entry.owner === 'variable').map(entry => entry.record));
      const binding = command.kind === 'library-selection', variable = variables.get(binding ? command.id : paintColorVariableId(slot.item));
      if (binding && (!variable || native.variableResolvedType(variable) !== 'COLOR') || !binding && !paintColorVariableId(slot.item)) return false;
      const color = variable && projected.resources.variableResolver.resolveColor(variable.id, projected.resources.activeModes);
      if (binding && (typeof color !== 'string' || !color) || !current()) return false;
      const header = binding && target.entrance === 'apply-style';
      const activeGradientStop = Number(native.readUi()?.activeGradientStop) || 0;
      if (!Number.isSafeInteger(activeGradientStop) || activeGradientStop < 0 || !current()) return false;
      const paint = binding ? { ...native.paintWithColor(header ? native.defaultPaintForType('SOLID') : slot.item,
        color, { activeGradientStop }), colorVariableId: variable.id, ...(header ? { opacity: 1 } : {}) }
        : paintWithoutColorVariableBinding(slot.item, color || slot.item.color);
      if (header) {
        const nextRecord = [native.clonePaint(paint)];
        prepared = Object.freeze({ owner: 'tool', id: source.id, collection: 'designPencilStrokes', index: slot.index,
          kind: 'replace', previousRecord: source.record, nextRecord, previousSlot: slot.item,
          nextSlot: nextRecord[slot.index] ?? null, changed: !native.equivalent(source.record, nextRecord), historyChanged: false });
      } else prepared = native.planAuxiliary(snapshot, () => ({ valid: true, nextPaint: paint }), { isCurrent: current });
    }
    if (!prepared || !current()) return false;
    const accepted = prepared.changed ? native.install(snapshot, prepared, protocol, { kind: 'command', command })
      : protocol.acceptUnchanged() === true;
    return accepted && command.kind === 'library-selection' ? Object.freeze({ accepted: true, closed: true }) : accepted;
  }
  return Object.freeze({ 'library-selection': execute, 'detach-variable': execute });
}
