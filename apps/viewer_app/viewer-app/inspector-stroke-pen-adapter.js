import { createInspectorStrokeReactAdapter } from './inspector-stroke-react-adapter.js';
import { createInspectorStrokePenLease } from './inspector-stroke-pen-lease.js';
import { INSPECTOR_STROKE_RECORD_FIELDS } from './inspector-stroke-local-record.js';

const changedFields = (previous, next) => INSPECTOR_STROKE_RECORD_FIELDS.filter(field =>
  Object.hasOwn(previous, field) !== Object.hasOwn(next, field) || JSON.stringify(previous[field]) !== JSON.stringify(next[field]));

/** Explicit draft entrance around the same complete-record Stroke transaction.
 * The native factory supplies a Pen-only context and captured section closure;
 * this adapter independently captures the draft/provisional association. No
 * synthetic document record or extra history owner is introduced. Its silent
 * native install mirrors only changed Stroke fields before the whole batch ACK.
 * Native finalization must retain the provisional Stroke overlay while keeping
 * the native path builder's points/geometry (finalizedInspectorStrokePenRecord).
 */
export function createInspectorStrokePenAdapter(native) {
  let lease = null, sectionToken = null;
  const capturePen = createInspectorStrokePenLease({ getDraft: native.getDraft,
    readLocal: id => native.readTarget('local', id)?.record,
    scopeCurrent: () => native.getContext()?.available === true });
  const adapter = createInspectorStrokeReactAdapter({ ...native,
    captureSection(context) {
      const section = native.captureSection(context), next = section && capturePen(section.selection);
      if (!next) return null;
      lease?.release();lease = next;
      return { ...section, dependency: { isCurrent: () => next.isCurrent() && section.dependency.isCurrent() } };
    },
    beginPreview(captured, metadata) {
      const held = lease;
      return held?.isCurrent() === true && held.checkpoint()
        && native.beginPreview(captured, metadata) === true && lease === held && held.isCurrent();
    },
    installPlan(plan, metadata) {
      const held = lease;if (!held?.isCurrent()) return false;
      const change = plan.changes.find(row => row.owner === 'local' && row.id === held.sourceId);
      let mirrored = !change;
      return native.installPlan(plan, { ...metadata,
        beforeAcknowledge() {
          metadata.beforeAcknowledge?.();
          if (lease !== held || !held.isCurrent()) return;
          mirrored = !change || held.mirror(change.record, changedFields(change.previousRecord, change.record),
            { rollback: metadata.phase === 'cancel' });
        },
        acknowledge(changes) {
          return mirrored && lease === held && held.isCurrent() && metadata.acknowledge(changes) === true;
        },
      });
    },
  });
  return Object.freeze({ ...adapter,
    capture() { sectionToken = adapter.capture();return sectionToken; },
    release(token) {
      adapter.release(token);
      if (token === sectionToken) { lease?.release();lease = null;sectionToken = null; }
    },
    dispose() { adapter.dispose();lease?.release();lease = null;sectionToken = null; },
  });
}
