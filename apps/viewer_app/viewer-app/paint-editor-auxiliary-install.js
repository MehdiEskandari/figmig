const sourceKey = value => JSON.stringify([value.owner, value.id]);
const owners = { pageBackground: 'page', drawColor: 'tool', designPencilStrokes: 'tool', styleVariableDraft: 'draft' };

/** Installs a native auxiliary plan against the complete captured closure.
 * In-place Page/draft writes retain their canonical object; declared successor
 * versions come from the same native write epoch as legacy mutations. Tool
 * replacements retain their actual new object identity. No records escape to UI.
 *
 * installRecord MUST be synchronous and silent, and advance an in-place write's
 * epoch before returning. It must not publish history, realtime, persistence or
 * a React snapshot. The native transaction owns those effects after this returns
 * true. Optional beforeInstall establishes the native history boundary only
 * after willWrite has accepted the exact successor closure; it must return true.
 * A failed/partial install is never reported as accepted or rolled back here.
 */
export function createPaintEditorAuxiliaryInstaller(native) {
  for (const name of ['readSource', 'readSlot', 'version', 'installRecord']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Auxiliary install requires ${name}`);
  }
  return function install(snapshot, plan, protocol, lifecycle) {
    if (!snapshot || !plan || owners[plan.collection] !== plan.owner
      || snapshot.request?.collection !== plan.collection || snapshot.request.index !== plan.index
      || !Array.isArray(snapshot.sources) || !Array.isArray(snapshot.slots) || snapshot.slots.length !== 1
      || !protocol?.isCurrent?.()) return false;
    const source = snapshot.sources.find(value => sourceKey(value) === sourceKey(plan)), slot = snapshot.slots[0];
    if (!source || source.record !== plan.previousRecord || sourceKey(slot) !== sourceKey(plan)
      || slot.collection !== plan.collection || slot.index !== plan.index || !Object.is(slot.item, plan.previousSlot)
      || !plan.nextRecord || typeof plan.nextRecord !== 'object') return false;
    const patch = plan.owner === 'page' || plan.owner === 'draft';
    if (plan.kind !== (patch ? 'patch' : 'replace') || patch && (!plan.fields || typeof plan.fields !== 'object')) return false;
    if (patch) {
      const fields = plan.owner === 'page' ? ['backgroundColor', 'backgroundVisible']
        : ['stylePaints', 'draftPaint', 'sourceColor', 'aliasVariableId', 'detached'];
      if (Object.keys(plan.fields).some(key => !fields.includes(key))
        || Reflect.ownKeys(plan.nextRecord).length !== Reflect.ownKeys({ ...source.record, ...plan.fields }).length
        || Object.entries({ ...source.record, ...plan.fields }).some(([key, value]) => !Object.is(plan.nextRecord[key], value))) return false;
    }
    function current() {
      if (!protocol.isCurrent()) return false;
      for (const entry of snapshot.sources) {
        const live = native.readSource(entry.owner, entry.id, snapshot.context);
        if (live?.record !== entry.record || live.version !== entry.version) return false;
      }
      const liveSlot = native.readSlot(source, slot, snapshot.context);
      return liveSlot?.exists === slot.exists && Object.is(liveSlot.item, slot.item)
        && liveSlot.version === slot.version && protocol.isCurrent();
    }
    if (!current()) return false;
    if (plan.changed === false) return protocol.acceptUnchanged() === true;
    const record = patch ? source.record : plan.nextRecord;
    const version = native.version(record, patch);
    const plannedSource = { ...source, record, version };
    const projectedSlot = native.readSlot({ ...plannedSource, record: plan.nextRecord }, slot, snapshot.context);
    if (!projectedSlot || !Object.is(projectedSlot.item, plan.nextSlot) || !current()) return false;
    const sources = snapshot.sources.map(entry => sourceKey(entry) === sourceKey(source) ? plannedSource : entry);
    const slots = [{ ...slot, item: projectedSlot.item, exists: projectedSlot.exists, version }];
    if (protocol.willWrite({ sources, slots }) !== true || !current()) return false;
    if (native.beforeInstall && native.beforeInstall(snapshot, plan, lifecycle) !== true) return false;
    if (!current()) return false;
    if (native.installRecord(plan) !== true) return false;
    return protocol.acknowledge() === true;
  };
}
