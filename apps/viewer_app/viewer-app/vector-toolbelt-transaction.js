import { normalizedVectorSimplifyThreshold } from './vector-path-simplify.js';
import { normalizedVectorOffsetAmount, normalizedVectorOffsetJoin, vectorOffsetRange } from './vector-path-offset.js';
const sameOwner = (a, b) => a.scopeKey === b.scopeKey && a.pageId === b.pageId && a.ownerKey === b.ownerKey;
/** Native preview transaction. Document records never leave this controller.
 * writePreview is synchronous and silent; publishPreview runs AFTER the actual
 * accepted record has been acknowledged. commit retains native history/realtime. */
export function createVectorToolbeltTransaction({ getContext, capture, readNode, calculate, makePreview, writePreview, publishPreview, commit, report = () => {} }) {
  let active = null, terminal = null, sequence = 0, request = 0, disposed = false;
  const context = () => ({ ...getContext() });
  const ownsRecord = record => readNode(record.nodeId) === record.accepted;
  const allowed = (record, operation) => !disposed && active === record && operation?.isCurrent?.() === true
    && context().available === true && sameOwner(record.context, context()) && sameOwner(record.context, operation) && ownsRecord(record);
  const descriptor = record => Object.freeze({ id: record.id, kind: record.kind, range: record.range, value: record.value, join: record.join, canConfirm: !!record.result && !!record.preview });
  function rollback(record, quiet = true) {
    const next = context(), rollback = next.available === true && next.scopeKey === record.context.scopeKey && ownsRecord(record);
    if (rollback && record.accepted !== record.initial) { writePreview(record.nodeId, record.original); publishPreview(); }
    if (!quiet && rollback && sameOwner(record.context, context())) report('cancel', { kind: record.kind });
  }
  function cancel(id, { quiet = false } = {}) {
    const record = active; if (!record || record.id !== id) return false;
    active = null; request++; rollback(record, quiet); return true;
  }
  return Object.freeze({
    begin(kind, operation) {
      if (disposed || terminal || !['simplify', 'offset'].includes(kind) || !operation?.isCurrent?.()) return null;
      if (active) cancel(active.id, { quiet: true });
      const ticket = ++request, scope = context();
      if (!scope.available || !sameOwner(scope, operation) || !operation.isCurrent()) return null;
      const source = capture(kind);
      if (!source || !source.node?.id || !source.original || !source.geometry || !source.sourcePath) { if (request === ticket && operation.isCurrent()) report('unavailable', { kind }); return null; }
      if (request !== ticket || !operation.isCurrent() || !context().available || !sameOwner(scope, context()) || readNode(source.node.id) !== source.node) return null;
      const range = Object.freeze(kind === 'simplify' ? { min: -2, max: 3, step: .1 } : { ...vectorOffsetRange(source.geometry.width, source.geometry.height), step: .01 });
      active = { id: ++sequence, kind, context: scope, nodeId: source.node.id, initial: source.node, accepted: source.node,
        original: source.original, geometry: source.geometry, sourcePath: source.sourcePath, range,
        value: kind === 'simplify' ? 3 : normalizedVectorOffsetAmount(2, range), join: 'miter', preview: null, result: null };
      return descriptor(active);
    },
    read(id) {
      const record = active; if (!record || record.id !== id) return null;
      const next = context();
      if (disposed || !next.available || !sameOwner(record.context, next) || !ownsRecord(record)) { cancel(id, { quiet: true }); return null; }
      return descriptor(record);
    },
    preview(id, controls, operation) {
      const record = active; if (!record || record.id !== id || !allowed(record, operation)) return null;
      record.value = record.kind === 'simplify' ? normalizedVectorSimplifyThreshold(controls.value) : normalizedVectorOffsetAmount(controls.value, record.range);
      record.join = normalizedVectorOffsetJoin(controls.join ?? record.join);
      let result = null;
      try { result = calculate(record.kind, record.sourcePath, Object.freeze({ value: record.value, join: record.join })); }
      catch (error) { if (allowed(record, operation)) report('preview-error', { kind: record.kind, error }); }
      if (!allowed(record, operation)) return null;
      record.preview = null; record.result = null;
      if (!result?.path) return descriptor(record);
      const preview = makePreview(record.original, record.geometry, result);
      if (!preview || !allowed(record, operation)) return null;
      const accepted = writePreview(record.nodeId, preview);
      if (active !== record || !accepted || readNode(record.nodeId) !== accepted) return null;
      record.accepted = accepted; record.preview = accepted; record.result = result;
      publishPreview();
      return allowed(record, operation) ? descriptor(record) : null;
    },
    confirm(id, operation) {
      const record = active;
      if (!record || record.id !== id || !record.preview || !record.result || !allowed(record, operation)) return false;
      // Consume before the native commit publishes its own record replacement.
      active = null; terminal = record; request++;
      try {
        const success = commit(record.original, record.preview, record.result, record.kind, operation) === true;
        if (!success) rollback(record);
        return success;
      } catch (error) { rollback(record); throw error; }
      finally { if (terminal === record) terminal = null; }
    }, cancel,
    dispose() { if (disposed) return; if (active) cancel(active.id, { quiet: true }); disposed = true; request++; },
  });
}
