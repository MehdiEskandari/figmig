import { createInspectorRecordTransaction } from './inspector-record-transaction.js';

const scopeValid = scope => typeof scope?.scopeKey === 'string' && typeof scope.pageId === 'string'
  && typeof scope.selectionKey === 'string' && Number.isSafeInteger(scope.pageRevision) && scope.pageRevision >= 0;
const sameScope = (a, b) => a?.scopeKey === b?.scopeKey && a?.pageId === b?.pageId
  && a?.pageRevision === b?.pageRevision && a?.selectionKey === b?.selectionKey;
const copyTarget = target => target?.kind === 'field' && typeof target.field === 'string'
  ? Object.freeze({ kind: 'field', field: target.field })
  : target?.kind === 'command' && target.command && Object.values(target.command).every(value => typeof value === 'string')
    ? Object.freeze({ kind: 'command', command: Object.freeze({ ...target.command }) }) : null;

/** Reuses the complete-record kernel, never its release-only result as a commit.
 * Native prepare/apply/terminal must install through willWrite -> full ACK,
 * publish only after ACK, and preserve exact preview/history owner on rollback.
 * Context must include native monotonic page/selection/actor epochs; pageRevision
 * is folded into the kernel scope so page ABA cannot masquerade as an old scope.
 * Only the active and last terminal scalar outcomes are retained.
 */
export function createInspectorStrokeTransaction(ports) {
  for (const name of ['getContext', 'capture', 'readTarget', 'canEdit', 'prepare', 'apply', 'terminal', 'acceptsTarget', 'acceptsValue']) {
    if (typeof ports?.[name] !== 'function') throw new TypeError(`Stroke transactions require ${name}`);
  }
  let active = null, last = null, opening = null, depth = 0;
  const context = () => {
    const raw = ports.getContext() || {};
    if (active && raw.editable !== true) active.revoked = true;
    return { ...raw, available: scopeValid(raw) && raw.available === true,
      selectionKey: JSON.stringify([raw.selectionKey, raw.pageRevision]) };
  };
  const operation = supplied => scopeValid(supplied) && typeof supplied.isCurrent === 'function'
    ? { ...supplied, selectionKey: JSON.stringify([supplied.selectionKey, supplied.pageRevision]),
      isCurrent: () => sameScope(supplied, ports.getContext()) && supplied.isCurrent() === true } : null;
  function outcome(info, status, acknowledged = false) {
    const result = Object.freeze({ status, accepted: acknowledged, wrote: info.wrote });
    info.result = result;if (!info.live) { last = { token: info.token, result };if (active === info) active = null; }
    return result;
  }
  function unchanged(info) {
    if (info.wrote || info.revoked || !info.operation?.isCurrent() || context().editable !== true
      || ports.canEdit(info.captured, info.target) !== true) return false;
    return info.captured.targets.every(target => {
      const live = ports.readTarget(target.owner, target.id);
      return live?.record === target.record && live?.version === target.version;
    }) && info.operation.isCurrent();
  }
  const metadata = (info, native) => Object.freeze({ ...native, hasWrites: info.wrote,
    acknowledge(changes) { const accepted = native.acknowledge(changes);if (accepted) info.wrote = true;return accepted; } });
  const kernel = createInspectorRecordTransaction({ ...ports, tokenPrefix: 'inspector-stroke', getContext: context,
    capture(target, kind) {
      const captured = ports.capture(target, kind);if (!captured) return null;
      const info = { captured, target, token: null, operation: opening.operation,
        live: true, wrote: false, revoked: false, rejected: false, result: null };
      opening.info = info;
      return { targets: captured.targets, value: Symbol('unrequested-stroke'), info };
    },
    canEdit(wrapper, target) {
      const info = wrapper.info;
      if (info.revoked) return false;
      if (ports.canEdit(info.captured, target) !== true) { info.revoked = true;return false; }
      return true;
    },
    prepare(wrapper, native) {
      try { const accepted = ports.prepare(wrapper.info.captured, metadata(wrapper.info, native));if (accepted === false) wrapper.info.rejected = true;return accepted; }
      catch (error) { wrapper.info.rejected = true;throw error; }
    },
    apply(wrapper, value, native) {
      try { const accepted = ports.apply(wrapper.info.captured, value, metadata(wrapper.info, native));if (accepted !== true) wrapper.info.rejected = true;return accepted; }
      catch (error) { wrapper.info.rejected = true;throw error; }
    },
    terminal(wrapper, native) {
      const info = wrapper.info;info.live = false;
      const before = native.isCurrent();let accepted;
      try { accepted = ports.terminal(info.captured, metadata(info, native)) === true; }
      catch (error) { info.rejected = true;outcome(info, 'rejected');throw error; }
      const owned = before && native.isCurrent();
      if (native.phase === 'commit') {
        const committed = owned && accepted && info.wrote && !info.revoked && context().editable === true && info.operation?.isCurrent();
        if (!committed) info.rejected = true;
        outcome(info, committed ? 'committed' : owned ? 'rejected' : 'released', committed === true);
        return committed === true;
      }
      const status = !owned ? 'released' : info.rejected || !accepted ? 'rejected'
        : info.wrote ? 'cancelled' : unchanged(info) ? 'unchanged' : 'released';
      outcome(info, status, status === 'cancelled' && accepted);
      return accepted;
    },
  });
  function completeRelease(info, released) {
    if (released && info.live) {
      if (depth) outcome(info, 'deferred');
      else { info.live = false;outcome(info, unchanged(info) ? 'unchanged' : 'released'); }
    }
  }
  function begin(target, kind, supplied) {
    if (opening || depth || !['input', 'scrub'].includes(kind)) return null;
    const copied = copyTarget(target), op = operation(supplied);
    if (!copied || !op || !ports.acceptsTarget(copied)) return null;
    opening = { operation: op, info: null };
    try {
      if (active) completeRelease(active, kernel.cancel());
      const token = kernel.begin(copied, kind, op);if (!token) return null;
      active = opening.info;active.token = token;outcome(active, 'active');return token;
    } finally { opening = null; }
  }
  function preview(token, value, supplied) {
    const info = active, op = operation(supplied);
    if (!info || info.token !== token || !info.live || !op || depth
      || ports.acceptsValue(value, info.target) !== true) return false;
    info.operation = op;depth++;
    let accepted = false;
    try { accepted = kernel.preview(token, value, op);return accepted; }
    finally {
      depth--;
      // A stale untouched capture is released by the kernel before prepare,
      // so no native terminal callback exists to retire this scalar wrapper.
      if (!accepted && info.live) completeRelease(info, true);
    }
  }
  function finish(token, phase, supplied) {
    const info = active;if (!info || info.token !== token || !info.live || !['commit', 'cancel'].includes(phase)) return null;
    info.operation = operation(supplied);completeRelease(info, kernel.finish(token, phase, info.operation));return info.result;
  }
  return Object.freeze({ begin, preview, finish,
    result: token => active?.token === token ? active.result : last?.token === token ? last.result : null,
    interaction: () => active?.live ? active.token : null,
    execute(command, supplied) {
      const token = begin({ kind: 'command', command }, 'input', supplied);if (!token) return false;
      const accepted = preview(token, null, supplied), result = finish(token, accepted ? 'commit' : 'cancel', supplied);
      return accepted && result?.status === 'committed' && result.accepted === true;
    },
    reconcile() {
      context();const info = active;
      if (info?.revoked) { completeRelease(info, kernel.cancel());return false; }
      const accepted = kernel.reconcile();if (info && !accepted) completeRelease(info, true);return accepted;
    },
    cancel() { const info = active;if (!info) return null;completeRelease(info, kernel.cancel());return info.result; },
    dispose() { const info = active;kernel.dispose();if (info) completeRelease(info, true); },
  });
}
