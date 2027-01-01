import { createInspectorPrototypeReactAdapter } from './inspector-prototype-react-adapter.js';

const scalar = value => value == null || ['string', 'number', 'boolean', 'undefined'].includes(typeof value);
const fingerprint = value => JSON.stringify(value);
const sameScope = (left, right) => !!left && !!right
  && Object.keys(left).length === Object.keys(right).length
  && Object.keys(left).every(key => Object.hasOwn(right, key) && Object.is(left[key], right[key]));
const sameRecord = (left, right) => left?.record === right?.record
  && left?.version === right?.version && left?.fingerprint === right?.fingerprint;
const sameConcrete = (left, right) => !!left && !!right && left.topology === right.topology
  && sameRecord(left.pageEntry, right.pageEntry) && sameRecord(left.nodeEntry, right.nodeEntry);

function copyScalar(value, ancestors = new Set()) {
  if (value == null || ['string', 'boolean', 'undefined'].includes(typeof value)) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || ancestors.has(value)
    || !Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw new TypeError('Canvas Flow snapshot must contain scalar presentation values');
  ancestors.add(value);
  try {
    return Object.freeze(Array.isArray(value)
      ? value.map(entry => copyScalar(entry, ancestors))
      : Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, copyScalar(entry, ancestors)])));
  } finally { ancestors.delete(value); }
}

function pointerScalars(input) {
  if (!input || !Number.isSafeInteger(input.button) || input.button < 0 || input.button > 2
    || !Number.isSafeInteger(input.pointerId) || input.pointerId < 0
    || !Number.isFinite(input.clientX) || !Number.isFinite(input.clientY)) return null;
  const result = { button: input.button, pointerId: input.pointerId, clientX: input.clientX, clientY: input.clientY };
  if (input.buttons !== undefined) {
    if (!Number.isSafeInteger(input.buttons) || input.buttons < 0) return null;result.buttons = input.buttons;
  }
  for (const field of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== 'boolean') return null;result[field] = input[field];
    }
  }
  return Object.freeze(result);
}

/** Canvas presentation has its own concrete opening, independent of the mounted
 * Inspector selection. The existing Prototype adapter owns record plans,
 * partial-install fencing and ACK adoption; no record crosses this interface.
 * All injected ports are synchronous. getContext must include the native actor,
 * ingress, permission/history/realtime and Canvas visibility exclusions. */
export function createCanvasPrototypeFlowsNative(native) {
  for (const name of ['getContext', 'currentPage', 'pageVersion', 'pageNodeIds', 'readTarget',
    'eligible', 'prepareOpening', 'snapshot', 'rename', 'select', 'preview', 'beginDrag']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Canvas Flow native requires ${name}`);
  }
  for (const name of ['withWrite', 'onCancel', 'pan']) {
    if (native[name] !== undefined && typeof native[name] !== 'function')
      throw new TypeError(`Canvas Flow native ${name} must be a function`);
  }
  let epoch = 0, opening = null, targetId = '', disposed = false;
  let openingBusy = false, terminalBusy = false, gestureBusy = false, writeDepth = 0, pendingCancel = false;

  function nativeScope() {
    const value = native.getContext();
    if (!value || typeof value !== 'object' || !Object.keys(value).every(key => scalar(value[key]))
      || Object.hasOwn(value, 'canvasFlowNativeEpoch')) return null;
    return Object.freeze({ ...value });
  }
  function scope() {
    const value = nativeScope();
    return value && Object.freeze({ ...value, canvasFlowNativeEpoch: epoch });
  }
  function concrete(id, editable) {
    const page = native.currentPage(), pageVersion = page && native.pageVersion(page);
    const rawIds = page && native.pageNodeIds(page), target = native.readTarget(id), node = target?.record;
    if (!page || typeof page.id !== 'string' || !page.id || typeof pageVersion !== 'string'
      || !Array.isArray(rawIds) || rawIds.some(value => typeof value !== 'string' || !value)
      || new Set(rawIds).size !== rawIds.length || !rawIds.includes(id)
      || !node || node.id !== id || node.type !== 'FRAME' || node.parentId !== page.id || node.pageId !== page.id
      || !node.prototypeStartingPoint || typeof node.prototypeStartingPoint !== 'object'
      || Array.isArray(node.prototypeStartingPoint) || typeof target.version !== 'string'
      || native.eligible(node, { editable }) !== true) return null;
    const ids = [...rawIds];
    return {
      page, node, topology: fingerprint([page.id, id, node.parentId, ids]),
      pageEntry: { owner: 'page', id: page.id, record: page, version: pageVersion, fingerprint: fingerprint(page) },
      nodeEntry: { owner: 'document', id, record: node, version: target.version, fingerprint: fingerprint(node) },
    };
  }
  function stableSource(id, editable) {
    const before = scope();
    if (disposed || before?.available !== true || editable && before.editable !== true) return null;
    const first = concrete(id, editable), second = concrete(id, editable);
    if (!sameConcrete(first, second) || !sameScope(before, scope()) || disposed) return null;
    return { ...second, scope: before };
  }
  function readSource() {
    if (!targetId) return null;
    const source = stableSource(targetId, true);
    return source && { page: source.page, node: source.node, topology: source.topology,
      records: [source.pageEntry, source.nodeEntry] };
  }
  function retire(value) {
    if (!value || opening !== value) return;
    epoch += 1;opening = null;targetId = '';adapter.release(value.token);
  }
  function notifyCancel() {
    if (!pendingCancel || writeDepth || adapter.interaction()) return;
    pendingCancel = false;
    try { native.onCancel?.(); } catch { /* Cancellation authority has already retired. */ }
  }
  function cancel() {
    epoch += 1;
    if (opening) adapter.release(opening.token);
    opening = null;targetId = '';
    // The native lifetime terminal also retires drag-only ownership, which is
    // deliberately not mirrored in this rename factory. React idle cancellation
    // is a no-op, including during acknowledged owned opening preparation.
    pendingCancel = true;
    if (writeDepth || adapter.interaction()) return false;
    notifyCancel();return true;
  }
  function current(token) {
    if (disposed || !opening || opening.token !== token) return false;
    try { return adapter.isCurrent(token); } catch { return false; }
  }
  function operationCurrent(token, operation) {
    if (!current(token) || operation?.sectionToken !== token || operation.signal?.aborted
      || typeof operation.isCurrent !== 'function') return false;
    const accepted = operation.isCurrent();
    return accepted === true && !operation.signal?.aborted && current(token);
  }
  const adapter = createInspectorPrototypeReactAdapter({
    getContext: scope, readSource,
    project(source) {
      const context = scope();
      const editable = context?.available === true && context.editable === true
        && native.eligible(source.node, { editable: true }) === true;
      return Object.freeze({ visible: context?.available === true, editable,
        startingPoint: Object.freeze({ nodeId: source.node.id, editable }), interactionOpen: false });
    },
    executeNative(source, command, metadata) {
      if (command.kind !== 'flow-rename' || source.node.id !== targetId || !opening?.finished) return false;
      let prepared = false, acknowledged = false;
      // Observe the original private protocol, without replacing its grammar or
      // accepting an arbitrary successful native return as a record receipt.
      const observed = Object.freeze({ ...metadata,
        prepareInstall(plans) {
          const accepted = metadata.prepareInstall(plans);
          if (accepted === true) prepared = true;
          return accepted;
        },
        acknowledgeInstall(plans) {
          const accepted = metadata.acknowledgeInstall(plans);
          if (accepted === true && prepared) acknowledged = true;
          return accepted;
        },
      });
      const accepted = native.rename(source.node.id, command.value, observed);
      return accepted === true && prepared && acknowledged;
    },
    withWrite(callback) {
      writeDepth += 1;
      try { return native.withWrite ? native.withWrite(callback) : callback(); }
      finally { writeDepth -= 1; }
    },
    closeTransient: () => false, layout: () => {},
  });

  function gesture(kind, id, input) {
    if (disposed || openingBusy || terminalBusy || gestureBusy || writeDepth || adapter.interaction()
      || typeof id !== 'string' || !id || opening && !opening.finished) return false;
    gestureBusy = true;
    try {
      if (opening) retire(opening);
      const source = stableSource(id, kind === 'beginDrag');
      if (!source) return false;
      let pointer;
      if (kind === 'beginDrag') {
        pointer = pointerScalars(input);
        if (!pointer || pointer.button !== 0) return false;
      }
      const confirmed = stableSource(id, kind === 'beginDrag');
      if (!sameConcrete(source, confirmed) || !sameScope(source.scope, confirmed?.scope)) return false;
      return native[kind](id, pointer) === true && !disposed;
    } catch { return false; }
    finally { gestureBusy = false;notifyCancel(); }
  }
  return Object.freeze({
    snapshot() {
      if (disposed) return null;
      try {
        const before = scope(), snapshot = copyScalar(native.snapshot());
        return sameScope(before, scope()) && !disposed ? snapshot : null;
      } catch { return null; }
    },
    open(id) {
      if (disposed || openingBusy || terminalBusy || gestureBusy || writeDepth || adapter.interaction()
        || typeof id !== 'string' || !id) return null;
      if (opening && !opening.finished && opening.nodeId === id && current(opening.token)) return opening.descriptor;
      openingBusy = true;
      let captured = null;
      try {
        if (opening) cancel();
        const beforeContext = nativeScope(), before = stableSource(id, true);
        if (!before || !sameScope(beforeContext, nativeScope()) || native.prepareOpening(id) !== true || disposed) return null;
        // prepareOpening owns the explicit native selection transition and its
        // actor/context fence. It cannot substitute a new same-ID Page or FRAME.
        const after = stableSource(id, true), afterContext = nativeScope();
        const withoutSelection = value => value && Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'selectionKey'));
        if (!sameConcrete(before, after) || !sameScope(withoutSelection(beforeContext), withoutSelection(afterContext))
          || !afterContext || Object.keys(beforeContext).length !== Object.keys(afterContext).length
          || Object.keys(beforeContext).some(key => !Object.hasOwn(afterContext, key))) return null;
        targetId = id;
        const token = adapter.capture();
        if (!token) { targetId = '';return null; }
        captured = { token, nodeId: id, finished: false, descriptor: null };
        opening = captured;
        const name = String(after.node.prototypeStartingPoint.name || '').trim();
        captured.descriptor = Object.freeze({ token, nodeId: id, name });
        if (!adapter.read(token)?.editable || !current(token)) { retire(captured);return null; }
        return captured.descriptor;
      } catch { if (captured) retire(captured);else targetId = '';return null; }
      finally { openingBusy = false;notifyCancel(); }
    },
    isCurrent: current,
    renameNodeId: () => opening && !opening.finished && current(opening.token) ? opening.nodeId : '',
    finish(token, value, operation) {
      if (disposed || openingBusy || terminalBusy || gestureBusy || writeDepth || adapter.interaction()
        || !opening || opening.token !== token || opening.finished) return false;
      const captured = opening;captured.finished = true;terminalBusy = true;
      let accepted = false;
      try {
        if (value !== null && typeof value !== 'string' || !operationCurrent(token, operation)) return false;
        const source = readSource();
        if (!source || !operationCurrent(token, operation)) return false;
        const normalized = value?.trim();
        if (value === null || !normalized || normalized === String(source.node.prototypeStartingPoint.name || '').trim()) {
          accepted = operationCurrent(token, operation);return accepted;
        }
        accepted = adapter.execute(token, { kind: 'flow-rename', value: normalized }, operation)
          && current(token);
        return accepted;
      } catch { return false; }
      finally {
        if (!accepted) retire(captured);
        terminalBusy = false;notifyCancel();
      }
    },
    release(token) { if (opening?.token === token) retire(opening); },
    select: id => gesture('select', id),
    preview: id => gesture('preview', id),
    beginDrag: (id, input) => gesture('beginDrag', id, input),
    pan(input) {
      if (disposed || !native.pan || openingBusy || terminalBusy || gestureBusy || writeDepth || adapter.interaction()) return false;
      gestureBusy = true;
      try {
        const pointer = pointerScalars(input), before = scope();
        if (!pointer || before?.available !== true || !sameScope(before, scope())) return false;
        return native.pan(pointer) === true && !disposed && sameScope(before, scope());
      } catch { return false; }
      finally { gestureBusy = false;notifyCancel(); }
    },
    cancel, requestCancel: cancel,
    writing: () => !!writeDepth || !!adapter.interaction(),
    interaction: () => adapter.interaction() || (opening && !opening.finished && current(opening.token) ? opening.token : null),
    dispose() { if (disposed) return;disposed = true;cancel();adapter.dispose();notifyCancel(); },
  });
}
