import { createInspectorRecordTransaction } from './inspector-record-transaction.js';

const numericTargets = new Set([
  'opacity', 'cornerRadius', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight',
  'count', 'starRatio', 'smoothing',
]);
const numericChange = (change, target) => !!change && Number.isFinite(change.value)
  && (change.kind === 'value' || (change.kind === 'delta' && target === 'cornerRadius'));
const sameScope = (left, right) => !!left && !!right
  && left.scopeKey === right.scopeKey && left.pageId === right.pageId
  && left.pageRevision === right.pageRevision && left.selectionKey === right.selectionKey;
const validScope = scope => !!scope && typeof scope.scopeKey === 'string'
  && typeof scope.pageId === 'string' && typeof scope.selectionKey === 'string'
  && Number.isSafeInteger(scope.pageRevision) && scope.pageRevision >= 0;
const commandCopy = command => {
  if (!command || typeof command !== 'object' || typeof command.kind !== 'string'
    || Object.values(command).some(value => !['string', 'number', 'boolean'].includes(typeof value))) return null;
  return Object.freeze({ ...command });
};

/** Unmounted native Appearance lifecycle. Native ports retain source records,
 * complete write plans, history, raster release and persistence. The shared
 * kernel's release result is never exposed as a successful Appearance commit.
 *
 * capture(target, gestureKind): numeric target, {kind:'blend'}, or
 * {kind:'command',command}. apply receives a detached numeric value/delta,
 * {kind:'blend',value}, or null for the captured record command. Range maps to
 * the kernel's scrub kind; gestureKind retains its actual resource semantics.
 * Metadata.kind remains a gesture kind, not a native plan's appearance/geometry
 * options.kind. Native installation must preserve the latter explicitly.
 *
 * result(token) retains at most the active result and last terminal result.
 * Commit success means status=committed. Unchanged, deferred, rejected and
 * replacement release-only outcomes return false and never invent history.
 */
export function createInspectorAppearanceTransaction(ports) {
  for (const name of ['getContext', 'capture', 'readTarget', 'canEdit', 'prepare', 'apply', 'terminal']) {
    if (typeof ports?.[name] !== 'function') throw new TypeError(`Appearance transactions require ${name}`);
  }
  let active = null, last = null, pendingBegin = null, operationDepth = 0;
  let observedScope = null, scopeGeneration = 0;
  const report = error => ports.report?.(error);

  function context() {
    const raw = ports.getContext();
    const valid = validScope(raw);
    const key = valid ? JSON.stringify([
      raw.scopeKey, raw.pageId, raw.pageRevision, raw.selectionKey, raw.available === true,
    ]) : null;
    if (key !== observedScope) { observedScope = key;scopeGeneration += 1; }
    // Permission loss can still roll back owned records, so it must not turn
    // rollback into scope replacement. Latch it for this token instead.
    if (active && raw?.editable !== true) active.revoked = true;
    return { ...raw, available: valid && raw.available === true,
      selectionKey: JSON.stringify([raw?.selectionKey, raw?.pageRevision, scopeGeneration]) };
  }

  function operation(value) {
    const live = context(), generation = scopeGeneration;
    if (!validScope(value) || typeof value.isCurrent !== 'function') return null;
    return { ...value,
      selectionKey: JSON.stringify([value.selectionKey, value.pageRevision, generation]),
      isCurrent() {
        context();
        return generation === scopeGeneration && sameScope(value, ports.getContext())
          && value.isCurrent() === true;
      },
      available: live.available && value.available === true,
    };
  }

  function outcome(info, status, phase, acknowledged = false, rollbackAcknowledged = false) {
    const result = Object.freeze({ token: info.token, status, phase,
      acknowledged, rollbackAcknowledged, wrote: info.wrote });
    info.result = result;
    if (!info.live) { last = result;if (active === info) active = null; }
    return result;
  }

  function metadata(info, native) {
    return Object.freeze({ ...native, gestureKind: info.gestureKind, hasWrites: info.wrote,
      acknowledge(changes) {
        const accepted = native.acknowledge(changes);
        if (accepted) info.wrote = true;
        return accepted;
      },
    });
  }

  // The kernel skips terminal for untouched sessions. Such a release is usable
  // by the next UI action only while every captured source is still exact.
  // Context alone cannot detect a remote replacement with the same selection.
  function unchangedOwned(info) {
    try {
      const allowed = () => context().editable === true && !info.revoked
        && info.operation?.isCurrent() === true;
      if (info.wrote || !allowed() || ports.canEdit(info.captured, info.target) !== true) return false;
      return info.captured.targets.every(target => {
        const live = ports.readTarget(target.owner, target.id);
        return live?.record === target.record && live?.version === target.version;
      }) && allowed();
    } catch (error) {
      if (info.operation?.isCurrent() === true) report(error);
      return false;
    }
  }

  const transactions = createInspectorRecordTransaction({
    ...ports,
    getContext: context,
    tokenPrefix: 'inspector-appearance',
    acceptsTarget: target => numericTargets.has(target) || target?.kind === 'blend'
      || (target?.kind === 'command' && ports.acceptsCommand?.(target.command) === true),
    acceptsValue: (value, target) => numericTargets.has(target) ? numericChange(value, target)
      : target?.kind === 'blend' ? value?.kind === 'blend' && ports.acceptsBlend?.(value.value) === true
        : target?.kind === 'command' && value === null,
    capture(target) {
      const captured = ports.capture(target, pendingBegin.gestureKind);
      if (!captured) return null;
      const info = { captured, target, gestureKind: pendingBegin.gestureKind,
        token: null, live: true, wrote: false, prepared: false, revoked: false,
        rejectedCommit: false, rejected: false, result: null, lastPreview: null, operation: pendingBegin.operation };
      pendingBegin.info = info;
      // Force the first requested change through the native no-op policy. A
      // NORMAL blend choice can add explicit presence despite the same value.
      return { targets: captured.targets, value: Symbol('unrequested'), info };
    },
    canEdit(wrapped, target) {
      const info = wrapped.info;
      if (info.revoked) return false;
      const allowed = ports.canEdit(info.captured, target) === true;
      if (!allowed) info.revoked = true;
      return allowed;
    },
    prepare(wrapped, native) {
      const info = wrapped.info;
      info.prepared = true;
      try {
        const accepted = ports.prepare(info.captured, metadata(info, native));
        if (accepted === false) info.rejected = true;
        return accepted;
      } catch (error) { info.rejected = true;throw error; }
    },
    apply(wrapped, value, native) {
      const info = wrapped.info;
      try {
        const accepted = ports.apply(info.captured, value, metadata(info, native));
        if (accepted !== true) info.rejected = true;
        return accepted;
      } catch (error) { info.rejected = true;throw error; }
    },
    terminal(wrapped, native) {
      const info = wrapped.info;
      info.live = false;
      const ownedBefore = native.isCurrent();
      let accepted;
      try { accepted = ports.terminal(info.captured, metadata(info, native)) === true; }
      catch (error) {
        if (native.phase === 'commit') info.rejectedCommit = true;
        outcome(info, 'rejected', native.phase);
        throw error;
      }
      const ownedAfter = native.isCurrent();
      if (native.phase === 'commit') {
        const acknowledged = accepted && info.wrote && ownedAfter
          && context().editable === true && !info.revoked && info.operation?.isCurrent() === true;
        info.rejectedCommit = !acknowledged;
        outcome(info, acknowledged ? 'committed' : ownedAfter ? 'rejected' : 'released', 'commit', acknowledged);
        return acknowledged;
      }
      const status = !ownedBefore || !ownedAfter ? 'released'
        : info.rejectedCommit || info.rejected || !accepted ? 'rejected'
          : info.wrote ? 'cancelled' : unchangedOwned(info) ? 'unchanged' : 'released';
      outcome(info, status, 'cancel', accepted && status === 'cancelled', accepted && ownedAfter && info.wrote);
      return accepted;
    },
  });

  function begin(target, gestureKind, suppliedOperation) {
    if (pendingBegin || operationDepth) return null;
    const adapted = operation(suppliedOperation);
    if (!adapted) return null;
    pendingBegin = { gestureKind, operation: adapted, info: null };
    try {
      if (active) {
        const previous = active;
        completeRelease(previous, transactions.cancel(), 'cancel');
      }
      const token = transactions.begin(target, ['scrub', 'range'].includes(gestureKind) ? 'scrub' : 'input', adapted);
      if (!token) return null;
      active = pendingBegin.info;
      active.token = token;
      outcome(active, 'active', null);
      return token;
    } catch (error) { if (adapted.isCurrent()) report(error);return null; }
    finally { pendingBegin = null; }
  }

  function preview(token, value, suppliedOperation) {
    const info = active;
    if (!info || !info.live || info.token !== token) return false;
    const adapted = operation(suppliedOperation);
    if (!adapted) return false;
    info.operation = adapted;
    if (value && info.lastPreview?.kind === value.kind && info.lastPreview?.value === value.value) value = info.lastPreview;
    else if (value) value = Object.freeze({ ...value });
    info.lastPreview = value;
    operationDepth += 1;
    try { return transactions.preview(token, value, adapted); }
    finally { operationDepth -= 1; }
  }

  function completeRelease(info, released, phase) {
    if (released && info.live) {
      if (operationDepth) outcome(info, 'deferred', phase);
      else {
        info.live = false;
        outcome(info, unchangedOwned(info) ? 'unchanged' : 'released', phase);
      }
    }
  }

  function finish(token, phase, suppliedOperation) {
    const info = active;
    if (!info || !info.live || info.token !== token || !['commit', 'cancel'].includes(phase)) return false;
    const adapted = operation(suppliedOperation);
    info.operation = adapted;
    completeRelease(info, transactions.finish(token, phase, adapted), phase);
    return info.result?.status === (phase === 'commit' ? 'committed' : 'cancelled')
      && info.result.acknowledged === true;
  }

  return Object.freeze({
    begin(target, kind, op) {
      return numericTargets.has(target) && ['input', 'scrub', 'range'].includes(kind)
        ? begin(target, kind, op) : null;
    },
    preview(token, value, op) {
      return numericTargets.has(active?.target) && numericChange(value, active.target)
        ? preview(token, { kind: value.kind, value: value.value }, op) : false;
    },
    finish,
    beginBlend: op => begin(Object.freeze({ kind: 'blend' }), 'blend', op),
    chooseBlend(token, mode, op) {
      if (active?.target?.kind !== 'blend' || ports.acceptsBlend?.(mode) !== true) return false;
      const accepted = preview(token, { kind: 'blend', value: mode }, op);
      const committed = finish(token, accepted ? 'commit' : 'cancel', op);
      return accepted && committed;
    },
    cancelBlend(token, op) { return active?.target?.kind === 'blend' ? finish(token, 'cancel', op) : false; },
    execute(command, op) {
      const copied = commandCopy(command);
      if (!copied || ports.acceptsCommand?.(copied) !== true) return false;
      const token = begin(Object.freeze({ kind: 'command', command: copied }), 'command', op);
      if (!token) return false;
      const accepted = preview(token, null, op);
      const committed = finish(token, accepted ? 'commit' : 'cancel', op);
      return accepted && committed;
    },
    result(token) { return active?.token === token ? active.result : last?.token === token ? last : null; },
    reconcile() {
      context();
      const info = active;
      if (info?.revoked) { completeRelease(info, transactions.cancel(), 'cancel');return false; }
      const current = transactions.reconcile();
      if (info && !current) completeRelease(info, true, 'cancel');
      return current;
    },
    cancel() {
      const info = active;
      if (!info) return false;
      completeRelease(info, transactions.cancel(), 'cancel');
      return info.result?.status === 'cancelled' && info.result.acknowledged;
    },
    dispose() {
      const info = active;
      transactions.dispose();
      if (info) completeRelease(info, true, 'cancel');
    },
  });
}
