import { createPaintDefinitionCreateCapture } from './paint-definition-create-capture.js';

let sequence = 0;
const key = value => JSON.stringify([value.owner, value.id]);
const connected = anchor => anchor?.nodeType === 1 && anchor.isConnected === true && !!anchor.ownerDocument;
const receipt = value => !!value && typeof value.isCurrent === 'function' && typeof value.close === 'function';

/** Native-only, single-use local definition navigation. No document/history/UI owner.
 *
 * stage(snapshot,target,command,protocol) runs AFTER the Paint store has accepted
 * its current field's blur terminal. It transfers the exact captured closure,
 * validates the canonical definition and exact protocol.anchor, ACKs unchanged,
 * and returns {accepted:true,navigationToken}. It never opens a destination.
 *
 * Native ports: transfer(snapshot,{isCurrent}); the six existing independent
 * capture readers (canInspectSource supplies that capture's capability check);
 * canNavigate(definition,snapshot,command); captureAnchor(snapshot,target,command,
 * protocol); anchorCurrent(anchor,snapshot,target,command); destinationCurrent
 * (originalContext); openVariable/openStyle(record,anchor,options). transfer is
 * inspector-paint-dependencies.transfer; all records/parents/catalog refs stay
 * PRIVATE. No selection, definition or DOM query is performed at consumption.
 *
 * Destination options = {isCurrent,scopeCurrent,beforeRender(session)}. Native
 * opens install their native editor state, then adopt an exact {isCurrent,close}
 * session BEFORE rendering, and return that same session. The session owns a
 * monotonic destination revision and scope; own editor refreshes may survive,
 * same-ID reopen/foreign scope may not. Deferred native focus uses isCurrent.
 * destinationCurrent excludes the retired parent Paint lease but must fence
 * document/actor/page/permission/route epochs, including ABA. Native editors keep
 * all existing mutation/history authority; this bridge is not their UI cutover.
 */
export function createInspectorPaintDefinitionNavigation(native) {
  for (const name of ['transfer', 'contextCurrent', 'readSource', 'readSlot', 'readDependency', 'readCatalog',
    'canInspectSource', 'canNavigate', 'captureAnchor', 'anchorCurrent', 'destinationCurrent', 'openVariable', 'openStyle']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definition navigation requires ${name}`);
  }
  let active = null, revision = 0, disposed = false;
  function retire(entry, closeDestination = false) {
    if (!entry || entry.retired) return false;
    entry.retired = true;
    if (active === entry) active = null;
    entry.capture.dispose();
    if (closeDestination && entry.destination?.isCurrent() === true) entry.destination.close();
    return false;
  }
  function live(entry) {
    if (!entry || entry.retired || disposed || active !== entry) return false;
    const valid = entry.destination ? entry.destination.isCurrent() === true
      : entry.capture.current(entry.snapshot) && connected(entry.anchor)
        && native.anchorCurrent(entry.anchor, entry.snapshot, entry.target, entry.command) === true;
    return valid && active === entry && !entry.retired || retire(entry);
  }
  const api = {
    stage(snapshot, target, command, protocol) {
      const attempt = ++revision;
      if (disposed || !['open-definition', 'edit-definition'].includes(command?.kind)
        || !['style', 'variable'].includes(command.entryType) || typeof command.id !== 'string' || !command.id
        || !protocol?.isCurrent?.() || typeof protocol.acceptUnchanged !== 'function'
        || !['fills', 'strokes', 'selectionColors', 'designPencilStrokes'].includes(snapshot?.request?.collection)
        || ['collection', 'index', 'key'].some(name => target?.[name] !== snapshot.request[name])) return false;
      const definition = snapshot.sources.find(source => source.owner === command.entryType && source.id === command.id);
      if (!definition || definition.record?.id !== command.id
        || command.entryType === 'style' && (String(definition.record.styleType || '').toUpperCase() !== 'FILL'
          || definition.record.catalogOnly === true)
        || native.canNavigate(definition, snapshot, command) !== true || !protocol.isCurrent()) return false;
      const anchor = native.captureAnchor(snapshot, target, command, protocol);
      if (!connected(anchor) || anchor !== protocol.anchor
        || native.anchorCurrent(anchor, snapshot, target, command) !== true || !protocol.isCurrent()) return false;
      const transferred = native.transfer(snapshot, { isCurrent: protocol.isCurrent });
      if (!transferred || !protocol.isCurrent()) return false;
      const targets = transferred.targets.map(row => ({ ...row, usages: snapshot.slots
        .filter(slot => key(slot) === key(row)).map(slot => ({ collection: slot.collection, index: slot.index })) }));
      const primarySlot = snapshot.slots.find(slot => key(slot) === key(transferred.primary));
      if (!primarySlot) return false;
      const capture = createPaintDefinitionCreateCapture({ ...native, canEdit: native.canInspectSource });
      let delivered = false;
      try {
        const entrance = capture.capture(snapshot, { ...transferred, targets,
          primary: { ...transferred.primary, collection: primarySlot.collection, index: primarySlot.index } },
        { isCurrent: protocol.isCurrent });
        const captured = entrance && capture.consumeEntrance(entrance);
        if (!captured || !protocol.isCurrent() || protocol.acceptUnchanged() !== true
          || !protocol.isCurrent() || !capture.current(captured) || attempt !== revision || disposed) return false;
        const entry = { token: `paint-definition-navigation:${++sequence}`, snapshot: captured, capture,
          target: Object.freeze({ ...target }), command: Object.freeze({ ...command }), anchor,
          definition, phase: 'pending', destination: null, retired: false };
        const previous = active;active = entry;
        retire(previous, true);
        if (!live(entry) || attempt !== revision) return false;
        delivered = true;
        return Object.freeze({ accepted: true, navigationToken: entry.token });
      } finally { if (!delivered) capture.dispose(); }
    },
    isCurrent(token) { return !!active && active.token === token && live(active); },
    open(token, anchor) {
      const entry = active;
      if (!entry || entry.token !== token || entry.phase !== 'pending') return false;
      if (anchor !== entry.anchor || !live(entry)) return retire(entry);
      entry.phase = 'opening';
      let accepted = false;
      try {
        const options = Object.freeze({
          isCurrent: () => live(entry),
          scopeCurrent: () => native.destinationCurrent(entry.snapshot.context) === true,
          beforeRender(destination) {
            if (active !== entry || entry.retired || entry.phase !== 'opening' || entry.destination
              || !receipt(destination) || native.destinationCurrent(entry.snapshot.context) !== true
              || destination.isCurrent() !== true) return false;
            entry.destination = destination;entry.capture.dispose();
            return live(entry);
          },
        });
        const open = entry.command.entryType === 'variable' ? native.openVariable : native.openStyle;
        const destination = open(entry.definition.record, anchor, options);
        if (destination !== entry.destination || !receipt(destination) || !live(entry)) return false;
        entry.phase = 'opened';accepted = true;return true;
      } finally { if (!accepted) retire(entry, true); }
    },
    close(token) { if (active?.token === token) retire(active, true); },
    dispose() { disposed = true;revision++;retire(active, true); },
  };
  return Object.freeze(api);
}
