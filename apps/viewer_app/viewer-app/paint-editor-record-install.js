const key = source => JSON.stringify([source.owner, source.id]);

/** Complete node-paint capture -> existing Inspector record installer.
 * Uses the actual normalized record plan and its native successor versions;
 * source dependencies are retained, not recomputed from a later selection.
 *
 * prepare is preparePaintRecordPlan, install is installInspectorRecordPlan.
 * install receives deferPublication:true; publishInspectorRecordPlan plus native
 * canvas/persistence work belong to the transaction's post-ack publication.
 */
export function createPaintEditorRecordInstaller(native) {
  for (const name of ['prepare', 'install', 'nextVersion', 'readSource', 'readSlot']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint record install requires ${name}`);
  }
  return function install(snapshot, plan, protocol, lifecycle) {
    if (!snapshot || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.slots)
      || !(plan?.documentRecords instanceof Map) || !(plan.localRecords instanceof Map)
      || !protocol?.isCurrent?.()) return false;
    const captured = new Map(snapshot.sources.map(source => [key(source), source]));
    if (captured.size !== snapshot.sources.length) return false;
    function current() {
      if (!protocol.isCurrent()) return false;
      for (const source of snapshot.sources) {
        const live = native.readSource(source.owner, source.id, snapshot.context);
        if (live?.record !== source.record || live.version !== source.version) return false;
      }
      return protocol.isCurrent();
    }
    if (!current()) return false;
    const typed = native.prepare(plan.documentRecords, plan.localRecords, {
      isCurrent: current,
      willWrite(changes) {
        if (!Array.isArray(changes) || !changes.length || !current()) return false;
        const replacements = new Map();
        for (const change of changes) {
          const source = captured.get(key(change));
          if (!['document', 'local'].includes(change.owner) || !source
            || source.record !== change.previousRecord || replacements.has(key(change))) return false;
          const version = native.nextVersion(change.owner, change.id, change.record);
          replacements.set(key(change), { ...source, record: change.record, version });
        }
        const sources = snapshot.sources.map(source => replacements.get(key(source)) || source);
        const slots = snapshot.slots.map(slot => {
          const replacement = replacements.get(key(slot));
          return replacement ? { ...slot, ...native.readSlot(replacement, slot, snapshot.context) } : slot;
        });
        if (!current() || protocol.willWrite({ sources, slots }) !== true) return false;
        if (native.beforeInstall && native.beforeInstall(snapshot, changes, lifecycle) !== true) return false;
        return current();
      },
    });
    if (!typed || !current()) return false;
    if (!typed.changes.length) return protocol.acceptUnchanged() === true;
    if (native.install(typed, { isCurrent: protocol.isCurrent, acknowledge: protocol.acknowledge,
      deferPublication: true, interactionId: lifecycle?.handle?.interactionId,
      phase: lifecycle?.rollback ? 'cancel' : 'update' }) !== true) return false;
    // Queuing is private and synchronous. Engine publication occurs only once
    // the enclosing capture.consume also accepts this installation.
    if (native.installed) native.installed(typed, lifecycle);
    return true;
  };
}
