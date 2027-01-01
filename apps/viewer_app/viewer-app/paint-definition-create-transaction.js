const sameEntries = (a, b) => a.length === b.length && a.every((entry, index) => entry === b[index]);
const rejected = () => Object.freeze({ accepted: false, status: 'rejected', snapshot: null });
let sequence = 0;

/** A captured, synchronous definition + all-consumer transaction.
 *
 * Required native boundary (not registered by this module):
 * - beforeBegin(snapshot, metadata): finish another owner before preflight;
 * - current(snapshot): exact context/permission + complete source/catalog lease;
 * - prepare(snapshot, plan, metadata): validate/normalize the WHOLE batch, IDs,
 *   definition state and target footprint without writes; returns {changed,...};
 * - preparedCurrent(prepared, phase): exact accepted/planned source identities;
 *   phase is before, installing, or after. It must never accept foreign refs;
 * - install(prepared, metadata): silently install definitions and every consumer,
 *   then call metadata.acknowledge(successorSnapshot) exactly once. No UI,
 *   realtime, Assets/Agents subscriber, or persistence publication in this port;
 * - validateSuccessor(prepared, snapshot): validate the COMPLETE acknowledged
 *   closure, retaining original targets/usages (no new selection capture);
 * - rollback(prepared, metadata): restore only exact own installed refs and
 *   definitions, returning a successor snapshot with native successor versions.
 *   validateRollback(prepared, snapshot) checks that complete restoration;
 *   return null on foreign replacement, never force restore or rewind epochs;
 * - publish(prepared, metadata), persist(metadata): native post-ACK owners;
 * - history + pushFull(label,metadata): actual native full-snapshot history;
 *   definition creation cannot use a node-only/local-only compact snapshot.
 *
 * Existing replaceVariableDefinitionState publishes synchronously, so it is
 * NOT a silent installer just because mirrorRealtime/invalidate are false.
 * The central caller must provide a genuinely deferred definition seam.
 */
export function createPaintDefinitionCreateTransaction(native) {
  for (const name of ['beforeBegin', 'current', 'prepare', 'preparedCurrent', 'install',
    'validateSuccessor', 'rollback', 'validateRollback', 'publish', 'persist', 'pushFull']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint definition transaction requires ${name}`);
  }
  if (!Array.isArray(native.history?.undo) || !Array.isArray(native.history?.redo)) {
    throw new TypeError('Paint definition transaction requires native history');
  }
  let active = null, disposed = false;
  const cursor = () => ({ undo: native.history.undo.slice(), redo: native.history.redo.slice() });
  const sameCursor = value => sameEntries(native.history.undo, value.undo) && sameEntries(native.history.redo, value.redo);

  function commit(snapshot, plan, callbacks = {}) {
    if (disposed || active || !snapshot || !plan || !native.current(snapshot)) return rejected();
    const handle = { id: `paint-definition:${++sequence}`, prepared: null, phase: 'before',
      acknowledged: false, successor: null, historyBefore: null, historyOwned: null,
      installStarted: false, published: false };
    active = handle;
    const owns = () => !disposed && active === handle;
    const scopeCurrent = () => owns() && (handle.prepared
      ? native.preparedCurrent(handle.prepared, handle.phase) === true
      : native.current(snapshot) === true);
    const current = () => scopeCurrent() && (!handle.historyOwned || sameCursor(handle.historyOwned));
    const metadata = {
      interactionId: handle.id, source: 'inspector-paint-definition', kind: 'appearance',
      historyDomain: 'inspector-paint-definition', isCurrent: current,
      acknowledge(successor) {
        if (handle.acknowledged || handle.phase !== 'installing' || !current()
          || native.validateSuccessor(handle.prepared, successor) !== true || !current()) return false;
        handle.successor = successor;
        handle.acknowledged = true;
        handle.phase = 'after';
        // The native draft owner must adopt its accepted source lease before a
        // synchronous UI subscriber reads it during the later publication.
        if (callbacks.acknowledge && callbacks.acknowledge(successor) !== true) return false;
        return current();
      },
    };
    try {
      if (native.beforeBegin(snapshot, metadata) !== true || !current()) return rejected();
      handle.prepared = native.prepare(snapshot, plan, metadata);
      if (!handle.prepared || !current()) return rejected();
      if (handle.prepared.changed !== true) {
        if (plan.definition) return rejected();
        return Object.freeze({ accepted: true, status: 'unchanged', snapshot });
      }
      handle.historyBefore = cursor();
      native.pushFull(plan.historyLabel || 'create paint definition', metadata);
      if (!scopeCurrent() || sameCursor(handle.historyBefore)) return rejected();
      handle.historyOwned = cursor();
      handle.phase = 'installing';
      handle.installStarted = true;
      if (native.install(handle.prepared, metadata) !== true || !handle.acknowledged || !current()) return rejected();
      // From here failure is release-only. A subscriber may already have seen
      // the complete batch; silently restoring it would create an unmirrored edit.
      handle.published = true;
      if (native.publish(handle.prepared, metadata) !== true || !current()
        || native.persist(metadata) !== true || !current()) return rejected();
      return Object.freeze({ accepted: true, status: 'committed', snapshot: handle.successor });
    } catch (error) {
      native.report?.(error);
      return rejected();
    } finally {
      if (!handle.published && handle.historyOwned && sameCursor(handle.historyOwned)) {
        let restored = native.current(snapshot) === true;
        if (!restored && handle.installStarted && scopeCurrent()) {
          try {
            const rollbackSnapshot = native.rollback(handle.prepared, metadata);
            restored = !!rollbackSnapshot && native.validateRollback(handle.prepared, rollbackSnapshot) === true
              && native.current(rollbackSnapshot) === true;
          }
          catch (error) { native.report?.(error); }
        }
        if (restored && sameCursor(handle.historyOwned)) {
          native.history.undo = handle.historyBefore.undo.slice();
          native.history.redo = handle.historyBefore.redo.slice();
        }
      }
      if (active === handle) active = null;
    }
  }

  return Object.freeze({ commit, interaction: () => active?.id || null,
    dispose() { disposed = true;active = null; } });
}
