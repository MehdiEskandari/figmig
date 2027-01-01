const sameScope = (left, right) => !!left && !!right
  && left.scopeKey === right.scopeKey && left.pageId === right.pageId
  && left.selectionKey === right.selectionKey;
const targetKey = target => `${target.owner}:${target.id}`;

/** Private native lifecycle. Captured records never cross the React bridge.
 * `apply` must call willWrite before changing a batch, then acknowledge after
 * the silent writes and BEFORE publishing to synchronous UI subscribers.
 * Native ports retain geometry, history, realtime and raster ownership. */
export function createInspectorRecordTransaction({
  getContext, capture, readTarget, canEdit, prepare, apply, terminal, beforeCapture = () => true,
  acceptsTarget, acceptsValue = Number.isFinite, tokenPrefix, report = () => {},
}) {
  let active = null, sequence = 0, busy = false, disposed = false, disposePending = false;
  const context = () => ({ ...getContext() });
  const ownsTargets = session => [...session.accepted.values()].every(target => {
    const live = readTarget(target.owner, target.id);
    return live?.record === target.record && live?.version === target.version;
  });
  const scopeCurrent = session => {
    const live = context();
    return !disposed && live.available === true && sameScope(session.scope, live);
  };
  const allowed = (session, operation) => active === session && scopeCurrent(session)
    && operation?.isCurrent?.() === true && sameScope(session.scope, operation)
    && context().editable === true && ownsTargets(session)
    && canEdit(session.capture, session.property) === true;

  function writeProtocol(session, beforeWrite, afterWrite) {
    let pendingWrites = null;
    return {
      pending: () => !!pendingWrites,
      willWrite(changes) {
        if (pendingWrites || !beforeWrite() || !Array.isArray(changes) || !changes.length) return false;
        const keys = new Set();
        const valid = changes.every(change => {
          const key = targetKey(change), target = session.accepted.get(key);
          if (keys.has(key) || !target || change.previousRecord !== target.record || !change.record) return false;
          keys.add(key);return true;
        });
        if (valid) pendingWrites = new Map(changes.map(change => [targetKey(change), { ...change }]));
        return valid;
      },
      acknowledge(changes) {
        if (!afterWrite() || !pendingWrites || !Array.isArray(changes) || changes.length !== pendingWrites.size) return false;
        const next = new Map(session.accepted), keys = new Set();
        for (const change of changes) {
          const key = targetKey(change), target = next.get(key), live = readTarget(change.owner, change.id), planned = pendingWrites.get(key);
          if (keys.has(key) || !target || !planned || planned.previousRecord !== change.previousRecord || planned.record !== change.record
            || change.previousRecord !== target.record || !live || live.record !== change.record) return false;
          keys.add(key);next.set(key, { owner: change.owner, id: change.id, record: live.record, version: live.version });
        }
        session.accepted = next;pendingWrites = null;
        if (!ownsTargets(session)) return false;
        session.wrote = true;return true;
      },
    };
  }

  function finishSession(session, phase) {
    if (active !== session) return false;
    active = null;
    const previousBusy = busy;
    busy = true;
    try {
      const rollback = scopeCurrent(session) && ownsTargets(session);
      const canCommit = phase === 'commit' && session.wrote && rollback && context().editable === true
        && canEdit(session.capture, session.property) === true;
      if (session.prepared) {
        const protocol = writeProtocol(session, () => scopeCurrent(session) && ownsTargets(session), () => scopeCurrent(session));
        const metadata = terminalPhase => Object.freeze({
          interactionId: session.token, property: session.property, kind: session.kind,
          phase: terminalPhase, rollback: scopeCurrent(session) && ownsTargets(session),
          // Readonly is a capability change: owned previews can still cancel.
          // A replaced document/page/record is release-only.
          isCurrent: () => scopeCurrent(session) && ownsTargets(session),
          willWrite: protocol.willWrite, acknowledge: protocol.acknowledge,
        });
        let completed = false, failure;
        try { completed = terminal(session.capture, metadata(canCommit ? 'commit' : 'cancel')) === true; }
        catch (error) { failure = error; }
        if (canCommit && !completed) {
          try { terminal(session.capture, metadata('cancel')); }
          catch (error) { failure ||= error; }
        }
        if (failure && scopeCurrent(session)) report(failure);
      }
      return true;
    } finally { busy = previousBusy; }
  }

  return Object.freeze({
    begin(property, kind, operation) {
      if (disposed || disposePending || busy || !acceptsTarget(property) || !['input', 'scrub'].includes(kind)) return null;
      if (active) finishSession(active, 'cancel');
      if (busy || !operation?.isCurrent?.()) return null;
      if (beforeCapture() === false || !operation.isCurrent()) return null;
      const scope = context();
      if (!scope.available || !scope.editable || !sameScope(scope, operation)) return null;
      busy = true;
      try {
        const captured = capture(property, kind);
        if (disposePending || disposed || !captured || !Array.isArray(captured.targets) || !captured.targets.length
          || !operation.isCurrent() || !sameScope(scope, context())) return null;
        const accepted = new Map();
        for (const target of captured.targets) {
          if (!['document', 'local'].includes(target.owner) || !target.id || !target.record
            || accepted.has(targetKey(target))) return null;
          accepted.set(targetKey(target), { owner: target.owner, id: target.id, record: target.record, version: target.version });
        }
        const session = { token: `${tokenPrefix}:${++sequence}`, scope, property, kind,
          capture: captured, accepted, prepared: false, wrote: false, lastValue: captured.value, requestedPhase: null };
        if (!ownsTargets(session) || !canEdit(captured, property)) return null;
        active = session;
        return session.token;
      } finally { busy = false;if (disposePending) { disposePending = false;disposed = true; } }
    },
    preview(token, value, operation) {
      const session = active;
      if (!session || session.token !== token || busy || !acceptsValue(value, session.property)) return false;
      if (!allowed(session, operation)) { finishSession(session, 'cancel'); return false; }
      if (session.lastValue === value) return true;
      busy = true;
      const protocol = writeProtocol(session, () => allowed(session, operation),
        () => active === session && scopeCurrent(session) && operation.isCurrent());
      const metadata = Object.freeze({
        interactionId: token, property: session.property, kind: session.kind,
        phase: session.wrote ? 'update' : 'begin', interactive: true,
        isCurrent: () => active === session && scopeCurrent(session)
          && operation.isCurrent() && context().editable === true,
        willWrite: protocol.willWrite, acknowledge: protocol.acknowledge,
      });
      try {
        if (!session.prepared) {
          session.prepared = true;
          if (prepare(session.capture, metadata) === false || !allowed(session, operation)) {
            finishSession(session, 'cancel');return false;
          }
        }
        if (session.requestedPhase || disposePending) { finishSession(session, 'cancel');return false; }
        const accepted = apply(session.capture, value, metadata) === true;
        if (active !== session) return false;
        if (session.requestedPhase) { finishSession(session, session.requestedPhase);return false; }
        // Native scalar normalization can accept a value without a record
        // write (for example an X delta below 0.001). It must not cancel an
        // earlier valid preview or fabricate a history boundary.
        if (!accepted || protocol.pending() || !allowed(session, operation)) {
          finishSession(session, 'cancel');return false;
        }
        session.lastValue = value;
        return true;
      } catch (error) {
        const current = active === session && scopeCurrent(session);
        if (active === session) finishSession(session, 'cancel');
        if (current && scopeCurrent(session)) report(error);
        return false;
      } finally { busy = false;if (disposePending) { disposePending = false;disposed = true; } }
    },
    finish(token, phase, operation) {
      const session = active;
      if (!session || session.token !== token) return false;
      // Native publications cannot recursively commit/cancel a half-written
      // batch. The outer preview checks scope immediately after publication.
      if (busy) { session.requestedPhase = phase === 'commit' && operation?.isCurrent?.() ? 'commit' : 'cancel';return true; }
      return finishSession(session, phase === 'commit' && operation?.isCurrent?.() ? 'commit' : 'cancel');
    },
    reconcile() { if (!active || busy || (scopeCurrent(active) && ownsTargets(active))) return true;finishSession(active, 'cancel');return false; },
    cancel() { if (!active) return false;if (busy) { active.requestedPhase = 'cancel';return true; }return finishSession(active, 'cancel'); },
    dispose() { if (disposed) return;if (busy) { disposePending = true;if (active) active.requestedPhase = 'cancel';return; }if (active) finishSession(active, 'cancel');disposed = true; },
  });
}
