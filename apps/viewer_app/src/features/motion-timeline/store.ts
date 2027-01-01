import { createStore } from 'zustand/vanilla';
import type {
  MotionCommand, MotionFieldKey, MotionLeaseKind, MotionMarkerSnapshot, MotionNumericProperty, MotionRangeKey,
  MotionNativeToken, MotionTimelineEngine, MotionTimelineSnapshot, MotionUiCommand, MotionUiFields,
} from './types';

export interface MotionTimelineState {
  snapshot: MotionTimelineSnapshot | null;
  fields: MotionUiFields;
  ranges: Readonly<Partial<Record<MotionRangeKey, { readonly receipt: string; readonly value: string }>>>;
  install(engine: MotionTimelineEngine): void;
  disconnect(): void;
  publish(snapshot: MotionTimelineSnapshot | null): void;
  cancelInteractions(): void;
  /** Composition queues its own terminal and blocks the outgoing gesture. */
  beforeTransition(): boolean;
  prepareMutation(): boolean;
  interaction(): string | null;
  writing(): boolean;
  composing(): boolean;
  begin(field: MotionFieldKey, value: string): string | null;
  input(receipt: string, value: string): boolean;
  finish(receipt: string, reason: 'blur' | 'enter' | 'escape', value: string): boolean;
  composition(receipt: string, composing: boolean, value: string): boolean;
  beginCommand(command: MotionUiCommand): string | null;
  cancelCommand(receipt: string): void;
  command(command: MotionUiCommand, receipt?: string): boolean;
  beginRange(field: MotionRangeKey): string | null;
  inputRange(receipt: string, value: string): boolean;
  finishRange(receipt: string, reason: 'end' | 'cancel'): boolean;
}

type Lease = {
  engine: MotionTimelineEngine; epoch: number; token: MotionNativeToken; receipt: string; kind: MotionLeaseKind;
  field: MotionFieldKey | MotionRangeKey | null; range: boolean; initial: string; value: string;
  abort: AbortController; released: boolean; consumed: boolean; dirty: boolean; composing: boolean;
  queued: { kind: 'blur' } | { kind: 'command'; command: MotionUiCommand; receipt?: string } | null;
};
type Gesture = { receipt: string; engine: MotionTimelineEngine; epoch: number; command: MotionUiCommand;
  lease: Lease | null; completed: Lease | null; failed: boolean };
const empty = Object.freeze({});
const numeric = new Set<MotionNumericProperty>(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius']);
const advanced = new Set(['fill', 'strokePaint', 'strokeWeight', 'dropShadow']);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const string = (value: unknown): value is string => typeof value === 'string';
const boolean = (value: unknown): value is boolean => typeof value === 'boolean';

/** Native samplers, tracks' values, records and callbacks cannot cross into UI
 * state. Unknown imported property names remain scalar decorative track rows. */
export function copyMotionTimelineSnapshot(value: MotionTimelineSnapshot): MotionTimelineSnapshot {
  if (!value || !['visible', 'timelineVisible', 'inspectorVisible', 'available', 'editable'].every(key => boolean(value[key as keyof typeof value]))
    || !finite(value.progressRatio) || !finite(value.stageWidthPercent) || !finite(value.displayVersion) || !finite(value.frameVersion)
    || !value.target || !['document', 'local', 'page', 'none', 'unsupported'].includes(value.target.kind)
    || !string(value.target.id) || !string(value.target.title) || !finite(value.target.selectionCount) || !boolean(value.target.primaryOnly)
    || !value.transport || !['currentTimeMs', 'durationMs', 'zoomPercent'].every(key => finite(value.transport[key as keyof typeof value.transport]))
    || !['playing', 'loop', 'autoKeyframe'].every(key => boolean(value.transport[key as keyof typeof value.transport]))
    || !string(value.transport.currentTimeText) || !string(value.transport.durationText)
    || !value.controls || !['play', 'seek', 'duration', 'zoom', 'loop', 'auto', 'collapse', 'addAnimation'].every(key => boolean(value.controls[key as keyof typeof value.controls]))
    || !Array.isArray(value.numericFields) || !Array.isArray(value.advancedFields) || !Array.isArray(value.tracks) || !Array.isArray(value.ticks)) {
    throw new TypeError('Invalid Motion presentation');
  }
  const seen = new Set<string>();
  const numericFields = value.numericFields.map(field => {
    if (!field || !numeric.has(field.property) || seen.has(field.property) || !['transform', 'layout', 'appearance'].includes(field.group)
      || ![field.label, field.suffix, field.valueText, field.keyframeLabel].every(string)
      || ![field.keyframeActive, field.canSetValue, field.canAddKeyframe].every(boolean)) throw new TypeError('Invalid Motion numeric field');
    seen.add(field.property);
    return Object.freeze({ property: field.property, group: field.group, label: field.label, suffix: field.suffix, valueText: field.valueText,
      keyframeLabel: field.keyframeLabel, keyframeActive: field.keyframeActive, canSetValue: field.canSetValue, canAddKeyframe: field.canAddKeyframe });
  });
  const advancedFields = value.advancedFields.map(field => {
    if (!field || !advanced.has(field.property) || seen.has(field.property) || !['fill', 'stroke', 'effects'].includes(field.group)
      || ![field.label, field.stateText, field.keyframeLabel].every(string) || !finite(field.keyframeCount)
      || ![field.keyframeActive, field.canAddKeyframe].every(boolean)) throw new TypeError('Invalid Motion advanced field');
    seen.add(field.property);
    return Object.freeze({ property: field.property, group: field.group, label: field.label, keyframeCount: field.keyframeCount,
      stateText: field.stateText, keyframeLabel: field.keyframeLabel, keyframeActive: field.keyframeActive, canAddKeyframe: field.canAddKeyframe });
  });
  const tracks = value.tracks.map(track => {
    if (!track || !string(track.property) || !string(track.label) || !finite(track.count) || !Array.isArray(track.markers)) throw new TypeError('Invalid Motion track');
    return Object.freeze({ property: track.property, label: track.label, count: track.count, markers: Object.freeze(track.markers.map((marker: MotionMarkerSnapshot) => {
      if (!marker || !finite(marker.timeMs) || !string(marker.label) || !finite(marker.xRatio) || !finite(marker.rowIndex)) throw new TypeError('Invalid Motion marker');
      return Object.freeze({ timeMs: marker.timeMs, label: marker.label, xRatio: marker.xRatio, rowIndex: marker.rowIndex });
    })) });
  });
  const ticks = value.ticks.map(tick => {
    if (!tick || !finite(tick.timeMs) || !string(tick.label) || !finite(tick.xRatio)) throw new TypeError('Invalid Motion tick');
    return Object.freeze({ timeMs: tick.timeMs, label: tick.label, xRatio: tick.xRatio });
  });
  return Object.freeze({ visible: value.visible, timelineVisible: value.timelineVisible, inspectorVisible: value.inspectorVisible,
    available: value.available, editable: value.editable,
    target: Object.freeze({ kind: value.target.kind, id: value.target.id, title: value.target.title,
      selectionCount: value.target.selectionCount, primaryOnly: value.target.primaryOnly }),
    transport: Object.freeze({ playing: value.transport.playing, currentTimeMs: value.transport.currentTimeMs,
      currentTimeText: value.transport.currentTimeText, durationMs: value.transport.durationMs, durationText: value.transport.durationText,
      zoomPercent: value.transport.zoomPercent, loop: value.transport.loop, autoKeyframe: value.transport.autoKeyframe }),
    controls: Object.freeze({ play: value.controls.play, seek: value.controls.seek, duration: value.controls.duration, zoom: value.controls.zoom,
      loop: value.controls.loop, auto: value.controls.auto, collapse: value.controls.collapse, addAnimation: value.controls.addAnimation }),
    numericFields: Object.freeze(numericFields), advancedFields: Object.freeze(advancedFields), tracks: Object.freeze(tracks), ticks: Object.freeze(ticks),
    progressRatio: value.progressRatio, stageWidthPercent: value.stageWidthPercent, displayVersion: value.displayVersion, frameVersion: value.frameVersion });
}

function allowed(snapshot: MotionTimelineSnapshot | null, command: MotionCommand): boolean {
  if (!snapshot?.visible || !snapshot.available) return false;
  if (command.kind === 'value') return snapshot.editable && snapshot.numericFields.some(field => field.property === command.property && field.canSetValue);
  if (command.kind === 'keyframe') return snapshot.editable && [...snapshot.numericFields, ...snapshot.advancedFields]
    .some(field => field.property === command.property && field.canAddKeyframe)
    && (numeric.has(command.property as MotionNumericProperty) ? string(command.value) : command.value === undefined);
  if (command.kind === 'add-animation') return snapshot.editable && snapshot.controls.addAnimation && string(command.value);
  const key = command.kind === 'time' ? 'seek' : command.kind;
  return snapshot.controls[key] === true;
}
function fieldCommand(field: MotionFieldKey, value: string): MotionCommand {
  return field === 'currentTime' ? { kind: 'time', value } : field === 'duration' ? { kind: 'duration', value }
    : { kind: 'value', property: field, value };
}
const commandKind = (command: MotionCommand): MotionLeaseKind => ['value', 'keyframe', 'add-animation'].includes(command.kind) ? 'author' : 'transport';

/** A single draft/lease owner is shared by the retained Timeline and Inspector
 * slots. Native RAF publishes scalar snapshots; it never opens an input lease. */
export function createMotionTimelineStore(report: (error: unknown) => void = error => console.warn('Motion UI operation failed', error)) {
  let engine: MotionTimelineEngine | null = null, active: Lease | null = null, executing: Lease | null = null;
  let completion: Lease | null = null, gesture: Gesture | null = null, settlingForCommand: Lease | null = null;
  let epoch = 0, sequence = 0, busy = false, reading = false, cleaning = false;
  let pendingSnapshot: MotionTimelineSnapshot | null | undefined;
  const retired = new Set<Lease>();
  const reportError = (error: unknown) => { try { report(error); } catch { /* Reporting cannot prevent cleanup. */ } };
  const same = (lease: Lease) => engine === lease.engine && epoch === lease.epoch && !lease.released
    && !lease.abort.signal.aborted && (active === lease || executing === lease || completion === lease);
  function current(lease: Lease) {
    if (!same(lease) || lease.consumed) return false;
    try { return lease.engine.isCurrent(lease.token) === true && same(lease) && !lease.consumed; }
    catch (error) { reportError(error);return false; }
  }
  function cleanup() {
    if (busy || reading || cleaning) return;
    cleaning = true;
    try {
      for (const lease of retired) {
        retired.delete(lease);if (lease.released) continue;lease.released = true;
        try { lease.engine.release(lease.token); } catch (error) { reportError(error); }
      }
    } finally { cleaning = false; }
  }
  function clearUi() {
    const state = store.getState();
    if (Object.keys(state.fields).length || Object.keys(state.ranges).length) store.setState({ fields: empty, ranges: empty });
  }
  function retire(lease: Lease) {
    if (completion === lease) completion = null;
    lease.abort.abort();lease.queued = null;lease.composing = false;retired.add(lease);
  }
  function clearGesture() {
    gesture = null;
    const held = completion;completion = null;
    if (held) retire(held);cleanup();
  }
  function drop(lease: Lease) {
    if (gesture?.lease === lease && gesture.completed !== lease) gesture.failed = true;
    if (active === lease) { active = null;clearUi(); }
    retire(lease);cleanup();
  }
  function reset() {
    epoch++;const held = active;active = null;
    // UI clears before unmount/blur can send an old field terminal.
    clearUi();clearGesture();if (held) retire(held);if (executing) retire(executing);cleanup();
  }
  function own(receipt: string) {
    const lease = active;
    if (!lease || lease.receipt !== receipt || lease.consumed) return null;
    if (!current(lease)) { drop(lease);return null; }
    return lease;
  }
  function syncUi(lease: Lease) {
    if (!same(lease) || lease.consumed || !lease.field) return;
    const field = Object.freeze({ receipt: lease.receipt, value: lease.value });
    if (lease.range) store.setState({ ranges: Object.freeze({ [lease.field]: field }), fields: empty });
    else store.setState({ fields: Object.freeze({ [lease.field]: field }), ranges: empty });
  }
  function publish(value: MotionTimelineSnapshot | null) {
    let snapshot: MotionTimelineSnapshot | null;
    try { snapshot = value ? copyMotionTimelineSnapshot(value) : null; }
    catch (error) { reportError(error);reset();store.setState({ snapshot: null });return; }
    if (busy || reading || cleaning) { pendingSnapshot = snapshot;return; }
    reading = true;
    try {
      if (active && !current(active)) drop(active);
      if (JSON.stringify(snapshot) !== JSON.stringify(store.getState().snapshot)) store.setState({ snapshot });
    } finally { reading = false;cleanup(); }
  }
  function drain() {
    cleanup();
    if (busy || reading || cleaning || pendingSnapshot === undefined) return;
    const pending = pendingSnapshot;pendingSnapshot = undefined;publish(pending);
  }
  function read(lease: Lease) {
    try {
      if (!current(lease)) { drop(lease);return null; }
      const model = lease.engine.read(lease.token);
      if (!current(lease) || !model) { drop(lease);return null; }
      const snapshot = copyMotionTimelineSnapshot(model);
      if (!current(lease)) { drop(lease);return null; }
      return snapshot;
    } catch (error) { reportError(error);drop(lease);return null; }
  }
  function capture(kind: MotionLeaseKind, field: Lease['field'], range: boolean, value: string, predecessor?: Lease | null): Lease | null {
    const owner = engine, stamp = epoch;
    if (!owner) return null;
    if (predecessor && (completion !== predecessor || !same(predecessor) || predecessor.engine !== owner || !owner.captureSuccessor)) return null;
    reading = true;
    let opening: ReturnType<MotionTimelineEngine['capture']> = null;
    try { opening = predecessor ? owner.captureSuccessor!(predecessor.token, kind) : owner.capture(kind); }
    finally { reading = false;if (predecessor) retire(predecessor); }
    if (!opening || !opening.token || typeof opening.token !== 'object' || !string(opening.token.id) || !opening.token.id || opening.token.kind !== kind) return null;
    if (engine !== owner || epoch !== stamp) { owner.release(opening.token);return null; }
    let snapshot: MotionTimelineSnapshot;
    try { snapshot = copyMotionTimelineSnapshot(opening.snapshot); }
    catch (error) { owner.release(opening.token);throw error; }
    if (engine !== owner || epoch !== stamp) { owner.release(opening.token);return null; }
    const lease: Lease = { engine: owner, epoch: stamp, token: opening.token, receipt: `motion-ui-${++sequence}`,
      kind, field, range, value, initial: value, abort: new AbortController(), released: false, consumed: false,
      dirty: false, composing: false, queued: null };
    active = lease;
    if (!current(lease)) { drop(lease);return null; }
    store.setState({ snapshot });
    return current(lease) ? lease : null;
  }
  function execute(lease: Lease, command: MotionCommand, terminal: boolean) {
    if (busy || reading || cleaning || !current(lease) || commandKind(command) !== lease.kind) return false;
    const snapshot = read(lease);if (!snapshot || !allowed(snapshot, command)) return false;
    busy = true;executing = lease;
    if (terminal) { lease.consumed = true;active = null;clearUi(); }
    let accepted = false, retained = false;
    try {
      // The native source changes during a legitimate install. The operation
      // guard therefore owns UI lifetime, not the old native source fingerprint.
      const operation = Object.freeze({ signal: lease.abort.signal,
        isCurrent: () => executing === lease && same(lease) });
      accepted = lease.engine.execute(lease.token, Object.freeze({ ...command }), operation) === true && same(lease);
      if (!accepted) return false;
      if (lease.kind === 'transport' && command.kind !== 'collapse') {
        if (terminal) lease.consumed = false;
        // Only this exact token may read its explicitly adopted preference
        // successor. A fresh capture is never used to rescue a stale range.
        if (terminal) active = lease;
        const next = read(lease);if (!next) { accepted = false;return false; }
        pendingSnapshot = next;
      }
      if (terminal && command.kind !== 'collapse' && (gesture?.lease === lease || settlingForCommand === lease)) {
        completion = lease;retained = true;
        if (gesture?.lease === lease) gesture.completed = lease;
      }
      return true;
    } catch (error) { reportError(error);return false; }
    finally {
      if (executing === lease) executing = null;
      if (terminal || !accepted) {
        if (active === lease) active = null;
        if (!retained) {
          if (gesture?.lease === lease) gesture.failed = true;
          retire(lease);
        }
        clearUi();
      }
      busy = false;drain();
    }
  }
  function settle(lease: Lease, reason: 'blur' | 'enter' | 'escape', value: string): boolean {
    if (reason === 'escape') { drop(lease);return true; }
    if (lease.composing) {
      if (reason !== 'blur') return false;
      lease.value = value;lease.dirty = value !== lease.initial;lease.queued = { kind: 'blur' };syncUi(lease);return false;
    }
    if (!lease.field || lease.range) return false;
    lease.value = value;lease.dirty = value !== lease.initial;
    if (!lease.dirty) {
      if (gesture?.lease === lease) gesture.lease = null;
      drop(lease);return true;
    }
    const command = fieldCommand(lease.field as MotionFieldKey, value);
    return execute(lease, command, true);
  }
  function prepare(): boolean {
    if (busy || reading || cleaning) return false;
    clearGesture();
    const lease = active;
    if (!lease) return true;
    if (!current(lease)) { drop(lease);return true; }
    if (lease.range) { drop(lease);return true; }
    return settle(lease, 'blur', lease.value);
  }
  function dispatch(command: MotionUiCommand, receipt?: string): boolean {
    if (busy || reading || cleaning || !command || !['keyframe', 'add-animation', 'play', 'loop', 'auto', 'collapse'].includes(command.kind)) return false;
    const owner = engine, stamp = epoch;
    const held = active;
    const pinned = receipt ? gesture : null;
    if (receipt && (!pinned || pinned.receipt !== receipt || pinned.engine !== owner || pinned.epoch !== stamp || pinned.failed
      || JSON.stringify(command) !== JSON.stringify(pinned.command))) return false;
    // Capture the actual input string before settling may replace its DOM value.
    let copied: MotionCommand;
    if (command.kind === 'keyframe') {
      if (!numeric.has(command.property as MotionNumericProperty) && !advanced.has(command.property)) return false;
      const value = numeric.has(command.property as MotionNumericProperty)
        ? command.value ?? (held?.field === command.property && !held.range ? held.value
          : store.getState().snapshot?.numericFields.find(field => field.property === command.property)?.valueText) : undefined;
      if (numeric.has(command.property as MotionNumericProperty) && !string(value)) return false;
      copied = Object.freeze({ kind: 'keyframe', property: command.property, ...(value === undefined ? {} : { value }) });
    } else if (command.kind === 'add-animation') {
      if (!string(command.value)) return false;
      copied = Object.freeze({ kind: command.kind, value: command.value });
    } else copied = Object.freeze({ kind: command.kind });
    if (held?.composing) {
      // The command belongs only to this opening. Foreign retirement discards
      // it; no later same-ID publication can acquire it again.
      held.queued = { kind: 'command', command: Object.freeze({ ...command }), ...(receipt ? { receipt } : {}) };return false;
    }
    // Consume the pointer gesture before any terminal/native dispatch. Its
    // native completion is independently pinned below until captureSuccessor.
    const completed = pinned?.completed || null;
    if (pinned) gesture = null;
    else clearGesture();
    let predecessor = completed;
    if (held) {
      if (!current(held)) { drop(held);return false; }
      if (held.range) drop(held);
      else {
        settlingForCommand = held;
        let settled = false;
        try { settled = settle(held, 'blur', held.value); }
        finally { settlingForCommand = null; }
        if (!settled) { clearGesture();return false; }
        if (completion === held) predecessor = held;
      }
    }
    if (owner !== engine || stamp !== epoch || !owner || pinned?.failed) { clearGesture();return false; }
    const kind = commandKind(copied);
    let lease: Lease | null = null;
    try {
      lease = capture(kind, null, false, '', predecessor);
      return !!lease && owner === engine && stamp === epoch && execute(lease, copied, true);
    } catch (error) { reportError(error);return false; }
    finally { if (lease && active === lease) drop(lease);if (completion) clearGesture();drain(); }
  }
  const store = createStore<MotionTimelineState>((set, get) => ({
    snapshot: null, fields: empty, ranges: empty,
    install(next) { reset();pendingSnapshot = undefined;engine = next;set({ snapshot: null }); },
    disconnect() { reset();pendingSnapshot = undefined;engine = null;set({ snapshot: null }); },
    publish,
    cancelInteractions() {
      // Native selection preparation may announce cancellation before a first
      // capture returns. A truly idle notification must not reject that open.
      if (!active && !executing && !completion && !gesture) return;
      reset();
    },
    beforeTransition: prepare, prepareMutation: prepare,
    interaction: () => executing?.token.id || active?.token.id || null,
    writing: () => !!executing,
    composing: () => active?.composing === true,
    begin(field, value) {
      if (busy || reading || cleaning || !string(value) || !numeric.has(field as MotionNumericProperty) && !['currentTime', 'duration'].includes(field)) return null;
      if (active?.field === field && !active.range && current(active)) return active.receipt;
      if (!prepare()) return null;
      let lease: Lease | null = null;
      try {
        lease = capture(numeric.has(field as MotionNumericProperty) ? 'author' : 'transport', field, false, value);
        if (!lease || !allowed(get().snapshot, fieldCommand(field, value))) { if (lease) drop(lease);return null; }
        syncUi(lease);return current(lease) ? lease.receipt : null;
      } catch (error) { reportError(error);if (lease) drop(lease);return null; }
      finally { drain(); }
    },
    input(receipt, value) {
      if (busy || reading || cleaning || !string(value)) return false;
      const lease = own(receipt);if (!lease || lease.range || !lease.field) return false;
      lease.value = value;lease.dirty = value !== lease.initial;syncUi(lease);
      if (lease.kind === 'author' || lease.composing) return true;
      const accepted = execute(lease, fieldCommand(lease.field as MotionFieldKey, value), false);
      if (accepted && current(lease)) { lease.initial = value;lease.dirty = false;syncUi(lease); }
      return accepted;
    },
    finish(receipt, reason, value) {
      if (busy || reading || cleaning || !string(value) || !['blur', 'enter', 'escape'].includes(reason)) return false;
      const lease = own(receipt);if (!lease || lease.range) return false;
      return settle(lease, reason, value);
    },
    composition(receipt, composing, value) {
      if (busy || reading || cleaning || !boolean(composing) || !string(value)) return false;
      const lease = own(receipt);if (!lease || lease.range) return false;
      lease.value = value;lease.dirty = value !== lease.initial;
      if (composing) { if (!lease.composing) lease.queued = null;lease.composing = true;syncUi(lease);return true; }
      lease.composing = false;const queued = lease.queued;lease.queued = null;syncUi(lease);
      if (queued?.kind === 'command') return dispatch(queued.command, queued.receipt);
      if (queued?.kind === 'blur') return settle(lease, 'blur', value);
      if (lease.kind === 'transport' && lease.dirty && lease.field) {
        const accepted = execute(lease, fieldCommand(lease.field as MotionFieldKey, value), false);
        if (accepted && current(lease)) { lease.initial = value;lease.dirty = false;syncUi(lease); }
        return accepted;
      }
      return true;
    },
    beginCommand(command) {
      if (busy || reading || cleaning || !engine || !command || !['keyframe', 'add-animation', 'play', 'loop', 'auto', 'collapse'].includes(command.kind)) return null;
      clearGesture();
      const lease = active;
      if (lease && !current(lease)) { drop(lease);return null; }
      const receipt = `motion-gesture-${++sequence}`;
      gesture = { receipt, engine, epoch, command: Object.freeze({ ...command }), lease, completed: null, failed: false };
      return receipt;
    },
    cancelCommand(receipt) { if (gesture?.receipt === receipt) clearGesture(); },
    command: dispatch,
    beginRange(field) {
      if (busy || reading || cleaning || !['seek', 'zoom'].includes(field)) return null;
      if (active?.range && active.field === field && current(active)) return active.receipt;
      if (!prepare()) return null;
      const value = String(field === 'seek' ? get().snapshot?.transport.currentTimeMs ?? 0 : get().snapshot?.transport.zoomPercent ?? 100);
      let lease: Lease | null = null;
      try {
        lease = capture('transport', field, true, value);
        if (!lease || !allowed(get().snapshot, { kind: field, value })) { if (lease) drop(lease);return null; }
        syncUi(lease);return current(lease) ? lease.receipt : null;
      } catch (error) { reportError(error);if (lease) drop(lease);return null; }
      finally { drain(); }
    },
    inputRange(receipt, value) {
      if (busy || reading || cleaning || !string(value)) return false;
      const lease = own(receipt);if (!lease?.range || !['seek', 'zoom'].includes(lease.field || '')) return false;
      lease.value = value;syncUi(lease);
      return execute(lease, { kind: lease.field as MotionRangeKey, value }, false);
    },
    finishRange(receipt, reason) {
      if (busy || reading || cleaning || !['end', 'cancel'].includes(reason)) return false;
      const lease = own(receipt);if (!lease?.range) return false;
      drop(lease);return true;
    },
  }));
  return store;
}

export const motionTimelineStore = createMotionTimelineStore();
