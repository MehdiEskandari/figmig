import { createInspectorPaintCapture } from './inspector-paint-capture.js';
import { createInspectorPaintTargets } from './inspector-paint-targets.js';
import { createInspectorPaintDependencies } from './inspector-paint-dependencies.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createPaintEditorRecordGestures } from './paint-editor-record-gesture.js';
import { createSelectionColorInputValues } from './selection-color-values.js';

const sourceKey = value => JSON.stringify([value.owner, value.id]);
const invalid = () => Object.freeze({ accepted: false, valid: false });
const released = () => Object.freeze({ accepted: false, status: 'released' });
let sequence = 0;

/** Native inline palette fields. The complete shared paint capture, planner,
 * installer, history and presentation own every preview/terminal. The inline
 * policy deliberately preserves authored alpha decomposition and requires six
 * hex characters before the terminal; the shared Custom picker has a different
 * policy. Escape cancels BOTH palette fields. No node/paint/scope is returned
 * to the UI; captureRow validates its displayed section receipt first.
 */
export function createSelectionColorFields(native) {
  for (const name of ['captureRow', 'rgbaToHex', 'parseNumber', 'arrowAdjustment', 'formatNumber']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Palette fields require ${name}`);
  }
  let opening = null, held = null, pending = null, busy = false, disposed = false;
  const report = error => { try { native.report?.(error); } catch {} };
  const readers = createInspectorPaintTargets({ ...native, dependencies: () => null });
  const values = createSelectionColorInputValues(native);
  const planRecords = createInspectorPaintRecordPlan({ ...native, ...readers });
  const gestures = createPaintEditorRecordGestures({ ...native, ...readers, collections: ['selectionColors'],
    primary: () => held?.primary || opening?.primary,
    initialValue: () => held?.value || opening?.value || '',
  });
  const capture = createInspectorPaintCapture({ ...native, ...readers,
    resolveTarget(request, context) {
      if (!opening || opening.entry.key !== request.key || request.collection !== 'selectionColors' || request.index !== 0) return null;
      const dependencies = createInspectorPaintDependencies({ ...native, ...readers, readPage: native.readPageRecord,
        capturePrimary: () => opening.primary });
      return createInspectorPaintTargets({ ...native, dependencies: dependencies.dependencies,
        selectionColorEntry: key => key === opening.entry.key ? opening.entry : null,
        selectionColorScopeForEntry: entry => entry === opening.entry ? opening.scope : null,
      }).resolveTarget(request, context);
    },
    canUse(snapshot, intent, context) {
      if (intent === 'inspect') return true;
      if (!context.editable || snapshot.request.collection !== 'selectionColors') return false;
      const targets = new Set(snapshot.slots.map(sourceKey));
      return snapshot.sources.filter(source => targets.has(sourceKey(source)))
        .every(source => native.canEdit(source, intent, context) === true);
    },
    consume: (snapshot, intent, protocol) => pending?.(snapshot, intent, protocol) === true,
    report,
  });
  function current(candidate, operation) {
    return held === candidate && !disposed && operation?.sectionToken === candidate.sectionToken
      && !operation?.signal?.aborted && operation?.isCurrent?.() === true
      && capture.isCurrent(candidate.captureToken) && held === candidate;
  }
  function retire(candidate, reason) {
    if (!candidate) return;
    if (held === candidate) held = null;
    gestures.releaseGesture(candidate.handle, reason);capture.release(candidate.captureToken);
  }
  function run(callback, fallback) {
    if (busy || disposed) return fallback;
    busy = true;
    const candidate = held;
    try { return callback(); }
    catch (error) { retire(candidate || held, 'error');report(error);return fallback; }
    finally { busy = false; }
  }
  function consume(candidate, intent, operation, callback) {
    if (pending || !current(candidate, operation)) return false;
    pending = (snapshot, _intent, protocol) => callback(snapshot, Object.freeze({ ...protocol,
      isCurrent: () => !operation.signal?.aborted && protocol.isCurrent(),
    }));
    let accepted;
    try { accepted = capture.consume(candidate.captureToken, intent); }
    finally { pending = null; }
    if (!accepted) { retire(candidate, 'retire');return false; }
    gestures.publish();
    return current(candidate, operation);
  }
  function preview(candidate, raw, operation, terminal) {
    if (!current(candidate, operation)) { retire(candidate, 'retire');return invalid(); }
    const value = values.read(raw, candidate.field, terminal);
    if (!value) return Object.freeze({ accepted: true, valid: false });
    const accepted = consume(candidate, { kind: 'preview', control: 'field', field: candidate.field }, operation,
      (snapshot, protocol) => {
        const plan = planRecords(snapshot, paint => ({ valid: true, nextPaint: value.mutate(paint) }), {
          isCurrent: protocol.isCurrent, authoredPaint: true, selectionStyle: false,
        });
        return !!plan && (plan.changed ? gestures.install(snapshot, plan, protocol, { kind: 'preview', handle: candidate.handle,
          control: { kind: 'field', field: candidate.field } }) : protocol.acceptUnchanged());
      });
    return Object.freeze({ accepted, valid: accepted });
  }
  return Object.freeze({
    begin(sectionToken, rowKey, field, operation) {
      return run(() => {
        if (!['hex', 'opacity'].includes(field) || held || operation?.sectionToken !== sectionToken
          || operation?.signal?.aborted || operation?.isCurrent?.() !== true) return null;
        const row = native.captureRow(sectionToken, rowKey);
        if (!row || row.entry.styleId || row.entry.variableId || !row.scope?.selection?.entries?.length
          || field === 'hex' && row.entry.paintType !== 'SOLID' || operation.isCurrent() !== true) return null;
        const primary = row.scope.selection.entries.find(entry => entry.owner === row.scope.usages[0]?.owner
          && entry.sourceId === row.scope.usages[0]?.nodeId);
        if (!primary) return null;
        const value = field === 'hex' ? native.rgbaToHex(row.entry.color).slice(1)
          : String(Number(((row.entry.paintType === 'SOLID' ? native.rgbaParts(row.entry.color).a : row.entry.opacity ?? 1) * 100).toFixed(2)));
        opening = { ...row, primary: { owner: primary.owner, id: primary.sourceId }, value };
        const captureToken = capture.capture({ collection: 'selectionColors', index: 0, key: row.entry.key });
        let started;
        try {
          if (!captureToken || !operation.isCurrent()) { if (captureToken) capture.release(captureToken);return null; }
          const descriptor = capture.describe(captureToken);
          if (!descriptor) { capture.release(captureToken);return null; }
          const sources = row.scope.selection.entries.map(entry => readers.readSource(entry.owner, entry.sourceId, descriptor.scope));
          // The actual begin uses the complete capture snapshot (including
          // definitions/ancestors), supplied by its reserved consume callback.
          pending = (snapshot, _intent, protocol) => {
            started = gestures.begin(snapshot, snapshot.request, { kind: 'field', field }, 'field');
            return !!started && protocol.acceptUnchanged();
          };
          if (sources.some(source => !source) || !capture.consume(captureToken, { kind: 'begin', control: 'field', field }) || !started || !operation.isCurrent()) {
            if (started) gestures.releaseGesture(started.handle, 'retire');capture.release(captureToken);return null;
          }
          held = { token: `selection-color-field:${++sequence}`, captureToken, handle: started.handle, field,
            primary: opening.primary, value, sectionToken, rowKey, entry: row.entry };
          return Object.freeze({ sessionToken: held.token, value });
        } finally { opening = null;pending = null; }
      }, null);
    },
    isCurrent(sessionToken) { return held?.token === sessionToken && capture.isCurrent(held.captureToken); },
    preview(sessionToken, raw, operation, terminal = false) {
      return run(() => held?.token === sessionToken ? preview(held, raw, operation, terminal) : invalid(), invalid());
    },
    step(sessionToken, raw, event, operation) {
      return run(() => {
        const candidate = held;if (candidate?.token !== sessionToken || candidate.field !== 'opacity' || !current(candidate, operation)) return null;
        const adjustment = native.arrowAdjustment(event, { action: 'paint-opacity' }), number = native.parseNumber(raw);
        if (!adjustment || number === null) return null;
        const draft = native.formatNumber(native.clamp(number + adjustment.delta, 0, 100));
        const result = preview(candidate, draft, operation, true);
        return result.accepted && result.valid ? Object.freeze({ draft }) : null;
      }, null);
    },
    finish(sessionToken, raw, reason, operation) {
      return run(() => {
        const candidate = held;if (candidate?.token !== sessionToken) return released();
        if (!current(candidate, operation)) { retire(candidate, 'retire');return released(); }
        const cancel = ['escape', 'cancel'].includes(reason);
        if (!cancel) {
          const result = preview(candidate, raw, operation, true);
          if (!result.accepted) return released();
        }
        let result;
        const accepted = consume(candidate, { kind: 'finish', reason: cancel ? 'cancel' : reason }, operation, (snapshot, protocol) => {
          result = gestures.finish(snapshot, candidate.handle, cancel ? 'cancel' : reason, protocol);
          return result.accepted;
        });
        retire(candidate, accepted ? 'terminal' : 'retire');
        return accepted && result ? result : released();
      }, released());
    },
    interaction: gestures.interaction,
    // Native section model only. Never place this private cohort on the UI facade.
    pinnedRow() { return held ? { sectionToken: held.sectionToken, entry: held.entry } : null; },
    release(sessionToken) { if (held?.token === sessionToken) retire(held, 'retire'); },
    dispose() { retire(held, 'disconnect');capture.dispose();gestures.dispose();disposed = true; },
  });
}
