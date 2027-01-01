import { createInspectorStrokeTransaction } from './inspector-stroke-transaction.js';
import { STROKE_WEIGHT_FIELDS } from './inspector-stroke-native-commands.js';

const weights = new Set(STROKE_WEIGHT_FIELDS);
const recordMaps = entries => ({
  documentRecords: new Map(entries.filter(entry => entry.owner === 'document').map(entry => [entry.id, entry.record])),
  localRecords: new Map(entries.filter(entry => entry.owner === 'local').map(entry => [entry.id, entry.record])),
});

/** Captured ordinary Stroke transaction orchestration. Native ports are the
 * actual prepareInspectorRecordPlan/installInspectorRecordPlan (silent ACK),
 * publishInspectorRecordPlan and existing preview/persistence authorities.
 *
 * The original selection is supplied by the section lease to begin/execute;
 * this module never asks for the current selection. Preview callbacks receive
 * the full captured closure + primary and exact interaction token. release
 * MUST be token/object fenced and nonpersisting for retired sources. finish
 * and persist must acknowledge synchronously; void is not a successful commit.
 *
 * beforeCapture is the shared inspector coordinator. canEdit must check the
 * captured capability/permissions without retargeting; write wrappers/native
 * sinks still own readonly rollback permission. history is the existing
 * createInspectorRecordHistory owner with native Stroke-domain wrappers.
 */
export function createInspectorStrokeRecordController(native) {
  for (const name of ['getContext', 'readTarget', 'projectTarget', 'canEdit', 'beforeCapture',
    'preparePlan', 'installPlan', 'publishPlan', 'beginPreview', 'present', 'finish', 'persist', 'release']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Stroke controller requires native ${name}`);
  }
  const { commands, records, history } = native;
  if (!commands?.numeric || !commands.field || !commands.command || !records?.capture || !records.plan
    || !history?.capture || !history.willWrite || !history.owns || !history.rollback) throw new TypeError('Stroke controller requires complete native record/history owners');
  let pending = null;
  function mutation(target, value, selection) {
    if (target.kind === 'command') return commands.command(target.command, { mixed: selection.isMulti === true,
      nodes: selection.entries.map(entry => native.projectTarget(entry.owner, native.readTarget(entry.owner, entry.sourceId)?.record)),
    });
    if (weights.has(target.field)) return commands.numeric(target.field, value, {
      nodes: selection.entries.map(entry => native.projectTarget(entry.owner, native.readTarget(entry.owner, entry.sourceId)?.record)),
    });
    return commands.field(target.field, value);
  }
  const metadata = (captured, lifecycle, reserveHistory) => {
    const result = { ...captured.mutation.options, ...lifecycle, kind: captured.mutation.options.kind,
      history: false, persist: false, deferPublication: true, source: 'inspector-stroke-continuous',
      primaryOwner: captured.primary.owner, primaryTargetId: captured.primary.id };
    if (reserveHistory) result.willWrite = changes => lifecycle.willWrite(changes) && history.willWrite(captured, changes, result);
    return result;
  };
  const tx = createInspectorStrokeTransaction({
    getContext: native.getContext, readTarget: native.readTarget, beforeCapture: native.beforeCapture,
    acceptsTarget: target => !!pending && !!mutation(target, target.kind === 'field' && weights.has(target.field) ? 0 : '0', pending.selection),
    acceptsValue: (value, target) => target.kind === 'command' ? value === null
      : weights.has(target.field) ? Number.isFinite(value) : typeof value === 'string',
    canEdit: captured => native.canEdit(captured) === true,
    capture(target) {
      const entrance = pending;
      if (!entrance || entrance.activePen || !entrance.operation.isCurrent()) return null;
      const first = mutation(target, target.kind === 'field' && weights.has(target.field) ? 0 : '0', entrance.selection);
      const captured = records.capture(entrance.selection, first, { isCurrent: entrance.operation.isCurrent });
      if (!captured) return null;
      Object.assign(captured, { target, selection: entrance.selection, mutation: first,
        historyLabel: first.options.historyLabel });
      history.capture(captured);return captured;
    },
    prepare(captured, lifecycle) { return native.beginPreview(captured, metadata(captured, lifecycle, false)) === true; },
    apply(captured, value, lifecycle) {
      const next = mutation(captured.target, value, captured.selection);
      if (!next || next.reflow !== captured.reflow) return false;
      captured.mutation = next;captured.historyLabel = next.options.historyLabel;
      const options = metadata(captured, lifecycle, true), draft = records.plan(captured, next, { isCurrent: lifecycle.isCurrent });
      if (!draft || !lifecycle.isCurrent()) return false;
      const plan = native.preparePlan(draft.documentRecords, draft.localRecords, options);
      if (!plan || !lifecycle.isCurrent()) return false;
      if (!plan.changes.length) return true;
      if (native.installPlan(plan, options) !== true || !lifecycle.isCurrent()) return false;
      if (native.publishPlan(plan, options) !== true || !lifecycle.isCurrent()) return false;
      return native.present(captured, plan, options) === true && lifecycle.isCurrent();
    },
    terminal(captured, lifecycle) {
      const options = metadata(captured, lifecycle, false);
      try {
        if (!lifecycle.rollback || !lifecycle.isCurrent()) return false;
        if (!captured.historyOwned) return !lifecycle.hasWrites && native.finish(captured, options) === true && lifecycle.isCurrent();
        if (!history.owns(captured)) return false;
        if (lifecycle.phase === 'cancel') {
          const originals = recordMaps(captured.originals);
          const plan = native.preparePlan(originals.documentRecords, originals.localRecords, options);
          if (!plan || !lifecycle.isCurrent() || native.installPlan(plan, options) !== true || !lifecycle.isCurrent()) return false;
          if (!history.rollback(captured)) return false;
          if (native.publishPlan(plan, options) !== true || !lifecycle.isCurrent()
            || native.present(captured, plan, options) !== true || !lifecycle.isCurrent()) return false;
        }
        if (native.finish(captured, options) !== true || !lifecycle.isCurrent()) return false;
        return native.persist(captured, options) === true && lifecycle.isCurrent();
      } finally { native.release(captured, options); }
    },
    report: native.report,
  });
  function withSelection(selection, operation, options, action) {
    if (pending || !selection?.entries?.length || !selection.primary || operation?.isCurrent?.() !== true || options?.activePen) return null;
    pending = { selection, operation, activePen: options?.activePen === true };
    try { return action(); } finally { pending = null; }
  }
  return Object.freeze({
    begin: (selection, field, kind, operation, options) => withSelection(selection, operation, options,
      () => tx.begin({ kind: 'field', field }, kind, operation)),
    execute: (selection, command, operation, options) => withSelection(selection, operation, options,
      () => tx.execute(command, operation)) === true,
    preview: tx.preview, finish: tx.finish, result: tx.result, interaction: tx.interaction,
    reconcile: tx.reconcile, cancel: tx.cancel, dispose: tx.dispose,
  });
}
