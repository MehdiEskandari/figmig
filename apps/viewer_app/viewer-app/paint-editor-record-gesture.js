import { createInspectorRecordHistory } from './inspector-record-history.js';
import { createPaintEditorRecordInstaller } from './paint-editor-record-install.js';
import { createInspectorPaintRecordPlan } from './inspector-paint-record-plan.js';
import { createPaintEditorEngine } from './paint-editor-engine.js';
import { paintEditorRecordCollections } from './paint-editor-record-collections.js';

const key = value => JSON.stringify([value.owner, value.id]);
const cancelled = reason => reason === 'cancel' || reason === 'pointer-cancel';
const rejected = () => ({ status: 'rejected', accepted: false });
let sequence = 0;

/** Native Fill/Stroke gesture ownership, deliberately not registered centrally.
 *
 * Composes the actual record installer and native history cursor owner. One
 * active gesture captures original records and history references; paint/node
 * data never cross the engine's scalar UI boundary. History starts at the first
 * accepted write, not focus. Escape/blur commit (the retained field policy);
 * explicit cancel/pointer-cancel restore only this gesture's accepted records.
 * Foreign source/context/history replacement is release-only, never rollback.
 *
 * Required native ports:
 * - existing installer ports prepare/install/nextVersion/readSource/readSlot;
 * - history: createInspectorRecordHistory constructor ports (native factories);
 * - clone(owner,record), primary(snapshot), initialValue(snapshot,target,control);
 *   primary is pinned at native capture (slot ordering is not primary proof);
 * - beforeBegin(snapshot,metadata): cancel a different Inspector session BEFORE
 *   preview setup. It must not rediscover a write target;
 * - beginPreview(snapshot,metadata): captured record/primary preview setup;
 * - releasePreview(metadata): retire ONLY its matching native preview token;
 * - publishRecords(plan,metadata): actual publishInspectorRecordPlan;
 * - present(plan,metadata): native immediate document/local presentation using
 *   the plan's complete previous/current changes (not a second installation);
 * - finishPreview(metadata): native committed-raster/cancel handoff, true only
 *   when that matching preview is released/handed off;
 * - persist(metadata), publishUi(): existing persistence and store publication.
 *
 * Metadata supplies isCurrent plus an opaque interactionId and captured primary
 * owner/id; callbacks recheck around reentrant publication. A failed publication
 * throws rather than reporting a successful terminal. No async or definition,
 * navigation, media-resource, or current-selection command is manufactured.
 */
export function createPaintEditorRecordGestures(native) {
  const collections = paintEditorRecordCollections(native?.collections);
  const supported = snapshot => collections.has(snapshot?.request?.collection);
  for (const name of ['clone', 'primary', 'initialValue', 'beforeBegin', 'beginPreview', 'releasePreview',
    'publishRecords', 'present', 'finishPreview', 'persist', 'publishUi']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint record gestures require ${name}`);
  }
  const history = createInspectorRecordHistory(native.history);
  let active = null, pending = [], disposed = false;

  function sourceCurrent(snapshot) {
    return snapshot.sources.every(source => {
      const current = native.readSource(source.owner, source.id, snapshot.context);
      return current?.record === source.record && current.version === source.version;
    });
  }
  function metadata(handle, phase, isCurrent) {
    return Object.freeze({ source: 'inspector-paint-continuous', kind: 'appearance',
      collection: handle.collection, index: handle.index, interactionId: handle.interactionId,
      primaryOwner: handle.primary.owner, primaryTargetId: handle.primary.id,
      phase, persist: false, history: false, isCurrent });
  }
  function matching(handle) { return !disposed && active === handle && !handle.released; }
  function owned(handle, isCurrent) {
    return matching(handle) && isCurrent() && (!handle.historyOwned || history.owns(handle));
  }
  function release(handle, reason) {
    if (!handle || handle.released) return;
    // A rejected prepare can have reserved history without installing records.
    // Restore that cursor only while every original source is still exact.
    if (!handle.wrote && handle.historyOwned && history.owns(handle) && handle.current()) history.rollback(handle);
    handle.released = true;
    if (active === handle) active = null;
    pending = pending.filter(entry => entry.handle !== handle);
    // No restoration or persistence after retirement. The native port must
    // compare this token before touching a newer raster/DOM preview owner.
    if (handle.prepared) native.releasePreview(metadata(handle, reason, () => false));
  }
  function makeHandle(snapshot, target, control, kind) {
    if (disposed || !supported(snapshot) || !snapshot.context.editable || !sourceCurrent(snapshot)) return null;
    if (active) release(active, 'replace');
    const primary = native.primary(snapshot);
    if (!primary || !['document', 'local'].includes(primary.owner)
      || !snapshot.slots.some(slot => key(slot) === key(primary))) return null;
    const handle = { interactionId: `paint-record:${++sequence}`, collection: snapshot.request.collection,
      index: snapshot.request.index, primary: { owner: primary.owner, id: primary.id }, kind,
      historyLabel: snapshot.request.collection === 'selectionColors' ? 'selection color'
        : `change ${snapshot.request.collection === 'effects' ? 'effect color' : snapshot.request.collection === 'layoutGrids' ? 'layout guide color' : snapshot.request.collection === 'strokes' ? 'stroke' : 'fill'}`,
      originals: snapshot.sources.filter(value => ['document', 'local'].includes(value.owner))
        .map(value => ({ owner: value.owner, id: value.id, record: native.clone(value.owner, value.record) })),
      touched: new Set(), prepared: false, wrote: false, released: false, terminal: false,
      context: snapshot.context, current: () => sourceCurrent(snapshot) };
    active = handle;
    const meta = metadata(handle, 'begin', () => matching(handle) && sourceCurrent(snapshot));
    try {
      if (native.beforeBegin(snapshot, meta) !== true || !meta.isCurrent()) { release(handle, 'retire');return null; }
      // A previous owner may finish and change history synchronously here. Claim
      // the cursor only after that transition, while this capture is still exact.
      history.capture(handle);
      const value = native.initialValue(snapshot, target, control);
      if (typeof value !== 'string' || !meta.isCurrent()) { release(handle, 'retire');return null; }
      return { handle, value };
    } catch (error) { release(handle, 'error');throw error; }
  }
  const install = createPaintEditorRecordInstaller({ ...native,
    beforeInstall(snapshot, changes, lifecycle) {
      const handle = lifecycle.handle;
      if (!owned(handle, lifecycle.isCurrent)) return false;
      if (!lifecycle.rollback) {
        const meta = metadata(handle, 'update', lifecycle.isCurrent);
        if (!history.willWrite(handle, changes, meta) || !owned(handle, lifecycle.isCurrent)) return false;
        if (!handle.prepared) {
          handle.prepared = true;
          if (native.beginPreview(snapshot, meta) !== true || !owned(handle, lifecycle.isCurrent)) return false;
        }
      }
      return owned(handle, lifecycle.isCurrent);
    },
    installed(plan, lifecycle) {
      const handle = lifecycle.handle;
      handle.wrote = true;
      plan.changes.forEach(change => handle.touched.add(key(change)));
      handle.current = lifecycle.publicationCurrent;
      pending.push({ handle, plan, phase: lifecycle.rollback ? 'cancel' : 'update', current: lifecycle.publicationCurrent });
    },
  });

  return Object.freeze({
    begin(snapshot, target, control, kind) { return makeHandle(snapshot, target, control, kind); },
    install(snapshot, plan, protocol, lifecycle) {
      if (!supported(snapshot) || disposed || !protocol.isCurrent()) return false;
      const discrete = lifecycle.kind !== 'preview';
      const handle = discrete ? makeHandle(snapshot, snapshot.request, null, 'command')?.handle : lifecycle.handle;
      if (!handle || !owned(handle, protocol.isCurrent)) return false;
      let accepted;
      const publicationCurrent = protocol.publicationCurrent || protocol.isCurrent;
      try { accepted = install(snapshot, plan, protocol, { ...lifecycle, handle,
        isCurrent: protocol.isCurrent, publicationCurrent }); }
      catch (error) { release(handle, 'error');throw error; }
      if (!accepted) { release(handle, 'retire');return false; }
      if (discrete) {
        handle.terminal = true;
        pending.push({ handle, phase: 'commit', current: publicationCurrent });
      }
      return true;
    },
    finish(snapshot, handle, reason, protocol) {
      if (!supported(snapshot) || !owned(handle, protocol.isCurrent) || handle.terminal) return rejected();
      const cancel = cancelled(reason);
      if (cancel && handle.wrote) {
        const originals = handle.originals.filter(value => handle.touched.has(key(value)));
        const plan = { documentRecords: new Map(originals.filter(value => value.owner === 'document')
          .map(value => [value.id, native.clone(value.owner, value.record)])),
        localRecords: new Map(originals.filter(value => value.owner === 'local')
          .map(value => [value.id, native.clone(value.owner, value.record)])) };
        if (!install(snapshot, plan, protocol, { kind: 'terminal', handle, rollback: true,
          isCurrent: protocol.isCurrent, publicationCurrent: protocol.publicationCurrent || protocol.isCurrent })
          || !owned(handle, protocol.isCurrent) || !history.rollback(handle) || !protocol.isCurrent()) return rejected();
        // The owned history cursor has now deliberately returned to its origin.
        handle.historyOwned = null;
      } else if (!protocol.acceptUnchanged()) return rejected();
      handle.terminal = true;
      pending.push({ handle, phase: cancel ? 'cancel' : 'commit', current: protocol.publicationCurrent || protocol.isCurrent });
      return { status: cancel ? 'cancelled' : handle.wrote ? 'committed' : 'unchanged', accepted: true };
    },
    releaseGesture: release,
    publish({ skipUi = false } = {}) {
      const work = pending;pending = [];
      for (const entry of work) {
        const handle = entry.handle;
        try {
          const current = () => matching(handle) && entry.current()
            && (!handle.historyOwned || history.owns(handle));
          if (!current()) {
            release(handle, 'retire');throw new Error('Paint record publication lost its captured owner');
          }
          const meta = metadata(handle, entry.phase, current);
          if (entry.plan) {
            if (native.publishRecords(entry.plan, meta) !== true || !current()
              || native.present(entry.plan, meta) !== true || !current()) {
              release(handle, 'retire');throw new Error('Paint record publication retired before completion');
            }
          } else {
            if (handle.prepared && (native.finishPreview(meta) !== true || !current())) {
              release(handle, 'retire');throw new Error('Paint preview terminal was not acknowledged');
            }
            if (handle.wrote && (!current() || native.persist(meta) !== true || !current())) {
              release(handle, 'retire');throw new Error('Paint persistence terminal retired before completion');
            }
            handle.released = true;
            if (active === handle) active = null;
          }
        } catch (error) { release(handle, 'error');throw error; }
      }
      if (skipUi) return;
      const publishedHandle = active;
      try { native.publishUi(); }
      catch (error) { release(publishedHandle, 'error');throw error; }
    },
    interaction() { return active && !active.released ? active.interactionId : null; },
    releaseInteraction(interactionId, reason) {
      if (active?.interactionId === interactionId) release(active, reason);
    },
    dispose() { if (active) release(active, 'disconnect');pending = [];disposed = true; },
  });
}

/** Full ordinary Fill/Stroke composition. Captured-target readers/projector and
 * value policy are supplied by the native entrance, not rebuilt from selection.
 * Unsupported auxiliary/definition/resource commands stay explicitly absent. */
export function createRecordPaintEditorEngine({ engine: ports, native }) {
  const collections = paintEditorRecordCollections(native?.collections);
  const gestures = createPaintEditorRecordGestures(native);
  const planRecords = createInspectorPaintRecordPlan(native);
  // Dedicated native binding/definition commands must share this install and
  // history owner. The factory receives no UI or current-selection authority.
  const commands = typeof ports.createCommands === 'function'
    ? ports.createCommands(Object.freeze({ planRecords, install: gestures.install }))
    : ports.commands;
  const engine = createPaintEditorEngine({ ...ports, ...gestures, planRecords, planAuxiliary: () => null,
    ...(collections.has('selectionColors') ? { publishClosing: () => gestures.publish({ skipUi: true }) } : {}),
    commands,
    capture: { ...ports.capture,
      resolveTarget: (request, context) => collections.has(request.collection)
        ? ports.capture.resolveTarget(request, context) : null } });
  let editorToken = null;
  function close(token, reason) {
    if (token !== editorToken) return false;
    const interaction = gestures.interaction();
    if (editorToken === token) editorToken = null;
    // Commands and resource completions can own a native handle without the
    // engine having a field/pointer gesture. A rejected consume still needs
    // release-only cleanup of that exact handle, including when capture has
    // already retired. Never release a newer reentrant native interaction.
    try { return engine.close(token, reason); }
    finally { gestures.releaseInteraction(interaction, reason); }
  }
  return Object.freeze({ ...engine, interaction: gestures.interaction,
    open(target) {
      if (editorToken !== null) close(editorToken, 'replace');
      const token = engine.open(target);
      editorToken = token;
      return token;
    },
    close,
    dispose() { if (editorToken !== null) close(editorToken, 'disconnect');engine.dispose();gestures.dispose(); } });
}
