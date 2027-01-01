/** Private native Motion writer. The maps and history receipt never cross the
 * React boundary. A successful callback alone is not an installation receipt. */
export function createMotionAuthoringTransaction(native) {
  let active = null;
  let sequence = 0;
  let disposed = false;

  function cancel() {
    if (active) { active.cancelled = true; return false; }
    return true;
  }

  function commit({ createPlan, publish, operation = null } = {}) {
    if (disposed || active || typeof createPlan !== 'function' || typeof publish !== 'function') {
      if (active) active.cancelled = true;
      return false;
    }
    const owner = { id: `motion-authoring-${++sequence}`, cancelled: false };
    active = owner;
    let source = null, plan = null, history = null, receipt = null, accepted = false;
    const alive = () => !disposed && active === owner && !owner.cancelled
      && (!operation || !operation.signal?.aborted && operation.isCurrent?.() === true);
    const current = () => alive() && native.current(source, receipt) === true && alive();
    const metadata = Object.freeze({ interactionId: owner.id, isCurrent: current });
    try {
      if (!alive() || native.prepare(metadata) !== true || !alive()) return false;
      source = native.capture();
      if (!source || !current()) return false;
      plan = createPlan(source);
      if (!plan || !current()) return false;
      history = native.stageHistory(source, plan, metadata);
      if (!history || !current()) return false;
      receipt = native.install(source, plan, history, metadata);
      if (!receipt || typeof receipt !== 'object' || !current()
        || native.acknowledge(source, plan, history, receipt) !== true || !current()) return false;
      if (native.commitHistory(history, receipt, metadata) !== true || !current()) return false;
      publish(plan);
      if (!current() || native.historyCurrent(history, receipt) !== true || !current()) return false;
      accepted = true;
      return true;
    } catch {
      return false;
    } finally {
      if (!accepted && receipt) {
        // Each port checks its exact owned successor. Foreign history/records
        // must survive a cancelled or throwing subscriber.
        try { native.rollbackHistory(history, receipt); } catch { /* retain foreign history */ }
        try { native.rollback(source, plan, receipt); } catch { /* retain foreign Motion */ }
      }
      if (active === owner) active = null;
      if (!accepted && receipt) {
        try { native.restorePresentation?.(); } catch { /* authoritative data is already restored */ }
      }
    }
  }

  return Object.freeze({ commit, cancel, requestCancel: cancel,
    writing: () => !!active,
    interaction: () => active ? Object.freeze({ id: active.id }) : null,
    dispose() { disposed = true; cancel(); },
  });
}
