const NUMERIC_PROPERTIES = Object.freeze(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius']);
const ADVANCED_PROPERTIES = Object.freeze(['fill', 'strokePaint', 'strokeWeight', 'dropShadow']);
const AUTHOR_COMMANDS = Object.freeze(['value', 'keyframe', 'add-animation']);
const VALUE_TRANSPORTS = Object.freeze(['time', 'seek', 'duration', 'zoom']);
const TOGGLE_TRANSPORTS = Object.freeze(['play', 'loop', 'auto', 'collapse']);

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new TypeError('Expected a scalar presentation object');
  return value;
}
function string(value) { if (typeof value !== 'string') throw new TypeError('Expected string');return value; }
function boolean(value) { if (typeof value !== 'boolean') throw new TypeError('Expected boolean');return value; }
function number(value) { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Expected finite number');return value; }
function choice(value, choices) { if (!choices.includes(value)) throw new TypeError('Unexpected scalar option');return value; }
function array(value, copy) { if (!Array.isArray(value)) throw new TypeError('Expected presentation list');return Object.freeze(value.map(copy)); }
function fields(value, schema) {
  object(value);
  return Object.freeze(Object.fromEntries(Object.entries(schema).map(([key, copy]) => [key, copy(value[key])])));
}
function unique(list, key) { if (new Set(list.map(entry => entry[key])).size !== list.length) throw new TypeError('Duplicate presentation field');return list; }

/** Explicit DTO projection. Unknown native records, expressions, private
 * receipts, history, callbacks and extra keys never cross this boundary. */
function snapshot(value) {
  const numeric = entry => fields(entry, { property: v => choice(v, NUMERIC_PROPERTIES),
    group: v => choice(v, ['transform', 'layout', 'appearance']), label: string, suffix: string,
    valueText: string, keyframeLabel: string, keyframeActive: boolean, canSetValue: boolean, canAddKeyframe: boolean });
  const advanced = entry => fields(entry, { property: v => choice(v, ADVANCED_PROPERTIES),
    group: v => choice(v, ['fill', 'stroke', 'effects']), label: string, keyframeCount: number,
    stateText: string, keyframeLabel: string, keyframeActive: boolean, canAddKeyframe: boolean });
  return fields(value, {
    visible: boolean, timelineVisible: boolean, inspectorVisible: boolean, available: boolean, editable: boolean,
    target: entry => fields(entry, { kind: v => choice(v, ['document', 'local', 'page', 'none', 'unsupported']),
      id: string, title: string, selectionCount: number, primaryOnly: boolean }),
    transport: entry => fields(entry, { playing: boolean, currentTimeMs: number, currentTimeText: string,
      durationMs: number, durationText: string, zoomPercent: number, loop: boolean, autoKeyframe: boolean }),
    controls: entry => fields(entry, { play: boolean, seek: boolean, duration: boolean, zoom: boolean,
      loop: boolean, auto: boolean, collapse: boolean, addAnimation: boolean }),
    numericFields: v => unique(array(v, numeric), 'property'),
    advancedFields: v => unique(array(v, advanced), 'property'),
    tracks: v => array(v, entry => fields(entry, { property: string, label: string, count: number,
      markers: markers => array(markers, marker => fields(marker, { timeMs: number, label: string, xRatio: number, rowIndex: number })) })),
    ticks: v => array(v, entry => fields(entry, { timeMs: number, label: string, xRatio: number })),
    progressRatio: number, stageWidthPercent: number, displayVersion: number, frameVersion: number,
  });
}

function scalarCommand(input) {
  object(input);
  const kind = choice(input.kind, [...AUTHOR_COMMANDS, ...VALUE_TRANSPORTS, ...TOGGLE_TRANSPORTS]);
  let command, keys;
  if (kind === 'value') {
    keys = ['kind', 'property', 'value'];
    command = { kind, property: choice(input.property, NUMERIC_PROPERTIES), value: string(input.value) };
  } else if (kind === 'keyframe') {
    keys = ['kind', 'property', 'value'];
    const property = choice(input.property, [...NUMERIC_PROPERTIES, ...ADVANCED_PROPERTIES]);
    command = { kind, property };
    if (Object.hasOwn(input, 'value')) {
      choice(property, NUMERIC_PROPERTIES);command.value = string(input.value);
    }
  } else if (kind === 'add-animation' || VALUE_TRANSPORTS.includes(kind)) {
    keys = ['kind', 'value'];command = { kind, value: string(input.value) };
  } else {
    keys = ['kind'];command = { kind };
  }
  if (Reflect.ownKeys(input).some(key => !keys.includes(key))) throw new TypeError('Unexpected command payload');
  return Object.freeze(command);
}

function allowed(kind, command, view, finalize) {
  if (!view.available || !view.visible) return false;
  if (AUTHOR_COMMANDS.includes(command.kind)) {
    if (kind !== 'author' || !view.editable || !view.target.id
      || !['document', 'local'].includes(view.target.kind)) return false;
    if (command.kind === 'add-animation') return view.controls.addAnimation;
    const numeric = view.numericFields.find(field => field.property === command.property);
    const advanced = view.advancedFields.find(field => field.property === command.property);
    return command.kind === 'value' ? numeric?.canSetValue === true
      : (numeric || advanced)?.canAddKeyframe === true;
  }
  if (kind !== 'transport') return false;
  const control = ['time', 'seek'].includes(command.kind) ? 'seek' : command.kind;
  return view.controls[control] === true && (command.kind !== 'collapse' || typeof finalize === 'function');
}

/** Private synchronous lease carrier for both Motion slots. The injected root
 * owns canonical capture, actual transaction receipts, controller/clock writes
 * and exact successor verification. A bare true native result is never ACK.
 *
 * sourceCurrent(oldSource, receipt) must recognize only this root's private
 * actual held writer/install receipt, including just after run has unwound.
 * Author capture ignores RAF time observation only; durable roots/revision,
 * preferences, selection, Page, records and access remain strict. accept must
 * return a fresh private source after exact native installation/history/persist
 * receipt verification, never a boolean or a UI snapshot.
 */
export function createMotionTimelineNativeAdapter(native) {
  for (const name of ['captureSource', 'sourceCurrent', 'presentation', 'prepare', 'run', 'accept']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Motion native adapter requires ${name}`);
  }
  if (native.finalize !== undefined && typeof native.finalize !== 'function') throw new TypeError('Motion finalize must be a function');
  let opening = null, completion = null, writer = null, epoch = 0, sequence = 0, disposed = false, capturing = false, reading = false;

  function retire(lease) { if (opening === lease) opening = null;lease.live = false; }
  function cancel() {
    epoch += 1;
    completion = null;
    if (opening) retire(opening);
    if (writer) { writer.cancelled = true;return false; }
    return true;
  }
  function release(token) {
    const completed = completion?.token === token;
    if (completed) completion = null;
    if (!opening || opening.token !== token) return completed;
    const lease = opening;retire(lease);
    if (writer?.lease === lease) writer.cancelled = true;
    return true;
  }
  function sourceCurrent(lease) {
    if (disposed || !lease?.live || opening !== lease || lease.epoch !== epoch || lease.checking) return false;
    lease.checking = true;
    try {
      const accepted = native.sourceCurrent(lease.source, writer?.lease === lease ? writer.receipt : undefined);
      return accepted === true && !disposed && lease.live && opening === lease && lease.epoch === epoch
        && !(writer?.lease === lease && writer.cancelled);
    } catch { return false; }
    finally { lease.checking = false; }
  }
  function isCurrent(token) {
    if (!opening || opening.token !== token) return false;
    const lease = opening;
    if (sourceCurrent(lease)) return true;
    retire(lease);if (writer?.lease === lease) writer.cancelled = true;return false;
  }
  function project(valid) {
    if (!valid()) return null;
    const view = snapshot(native.presentation());
    return valid() && view ? view : null;
  }
  function captureOpening(kind, predecessor = null) {
    if (!['author', 'transport'].includes(kind) || disposed || capturing || reading || writer) {
      if (writer) writer.cancelled = true;
      if (capturing) epoch += 1;
      return null;
    }
    if (opening) retire(opening);
    capturing = true;const stamp = epoch;
    try {
      const predecessorCurrent = () => !predecessor || predecessor.epoch === epoch
        && native.sourceCurrent(predecessor.source, predecessor.receipt) === true;
      if (!predecessorCurrent() || disposed || stamp !== epoch) return null;
      const source = native.captureSource(kind);
      if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
      const valid = () => !disposed && stamp === epoch && predecessorCurrent()
        && !disposed && stamp === epoch && native.sourceCurrent(source) === true
        && predecessorCurrent()
        && !disposed && stamp === epoch;
      const view = project(valid);
      if (!view?.available || !view.visible || kind === 'author'
        && (!view.editable || !view.target.id || !['document', 'local'].includes(view.target.kind))) return null;
      if (!valid()) return null;
      const token = Object.freeze({ id: `motion-ui-${++sequence}`, kind });
      opening = { token, kind, source, epoch: stamp, live: true, checking: false };
      return Object.freeze({ token, snapshot: view });
    } catch { return null; }
    finally { capturing = false; }
  }
  function capture(kind) {
    completion = null;
    return captureOpening(kind);
  }
  // A real accepted blur may precede its pointer's diamond click. Only this
  // exact completed opaque token can consume the verified private successor;
  // neither matching IDs nor an ordinary new capture can adopt that authority.
  function captureSuccessor(token, kind) {
    const proof = completion;
    completion = null;
    if (capturing) epoch += 1;
    if (writer) writer.cancelled = true;
    if (!proof || proof.token !== token || opening && opening !== proof.lease) return null;
    if (opening) retire(opening);
    return captureOpening(kind, proof);
  }
  function read(token) {
    if (disposed || capturing || reading) return null;
    reading = true;
    try {
      if (token !== undefined) {
        if (!isCurrent(token)) return null;
        const lease = opening;
        return project(() => opening === lease && isCurrent(token));
      }
      const stamp = epoch, source = native.captureSource('transport');
      if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
      return project(() => !disposed && epoch === stamp && native.sourceCurrent(source) === true
        && !disposed && epoch === stamp);
    } catch { return null; }
    finally { reading = false; }
  }

  function execute(token, input, options = {}) {
    completion = null;
    if (disposed || writer || capturing || reading) {
      if (writer) writer.cancelled = true;
      if (capturing) epoch += 1;
      return false;
    }
    if (!isCurrent(token) || typeof options.isCurrent !== 'function' || options.signal?.aborted) return false;
    const lease = opening;
    let command;
    try { command = scalarCommand(input); } catch { return false; }
    const held = { id: `motion-ui-write-${++sequence}`, lease, cancelled: false, receipt: undefined };
    writer = held;
    const alive = () => !disposed && writer === held && !held.cancelled
      && opening === lease && lease.live && lease.epoch === epoch && !options.signal?.aborted;
    const current = () => {
      if (!alive()) return false;
      const accepted = options.isCurrent();
      return accepted === true && alive() && sourceCurrent(lease) && alive();
    };
    const operation = Object.freeze({ interactionId: held.id, token,
      signal: options.signal, isCurrent: current });
    let accepted = false, finalized = false, fresh = null, receipt = null;
    try {
      if (!current()) return false;
      const view = project(current);
      if (!view || !allowed(lease.kind, command, view, native.finalize)) return false;
      if (native.prepare(operation) !== true || !current()) return false;
      held.receipt = native.run(lease.source, command, operation);
      if (!held.receipt || typeof held.receipt !== 'object' || Array.isArray(held.receipt)
        || typeof held.receipt.then === 'function' || !current()) return false;
      receipt = held.receipt;
      fresh = native.accept(lease.source, command, held.receipt);
      if (!fresh || typeof fresh !== 'object' || Array.isArray(fresh) || typeof fresh.then === 'function'
        || !current() || native.sourceCurrent(fresh) !== true || !current()) return false;
      lease.source = fresh;held.receipt = undefined;
      if (!current()) return false;
      accepted = true;
      if (lease.kind === 'author') {
        completion = { token, source: fresh, receipt, epoch, lease };
        retire(lease);
      } else if (command.kind === 'collapse') retire(lease);
      else completion = { token, source: fresh, receipt, epoch, lease };
      if (command.kind === 'collapse') finalized = true;
    } catch { return false; }
    finally {
      if (!accepted || held.cancelled || disposed || lease.epoch !== epoch) completion = null;
      if (!accepted && opening === lease) retire(lease);
      if (writer === held) writer = null;
      // Collapse deliberately changes native mode after the held writer clears;
      // the exact post-source port owns that one transition and its publication.
      if (accepted && finalized) {
        try {
          const valid = () => !disposed && !options.signal?.aborted && native.sourceCurrent(fresh) === true
            && options.isCurrent() === true && !disposed && !options.signal?.aborted;
          if (!valid() || native.finalize(fresh, command, receipt, Object.freeze({ ...operation, isCurrent: valid })) !== true) {
            accepted = false;
          }
        } catch { accepted = false; }
      }
    }
    return accepted;
  }

  return Object.freeze({ capture, captureSuccessor, read, isCurrent, release, execute, cancel, requestCancel: cancel,
    writing: () => !!writer, interaction: () => writer ? Object.freeze({ id: writer.id }) : null,
    dispose() { disposed = true;cancel(); } });
}
