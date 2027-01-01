import { createImageUploadController } from './image-upload-controller.js';
import { isPencilPaintDefinitionConsumer, pencilPaintCollection } from './paint-definition-consumer-policy.js';

const key = value => JSON.stringify([value?.owner, value?.id]);
const sameTarget = (a, b) => ['collection', 'index', 'gradientStopIndex'].every(field => a?.[field] === b?.[field]);
const requestKey = request => JSON.stringify([request?.kind, request?.media, request?.gradientStopIndex]);
let sequence = 0;

/** Real record-picker async ports. These use the engine's native checkpoint,
 * AbortSignal and consume protocol; they never rediscover current selection.
 * Prepared handles are opaque and single-use, with records retained privately.
 *
 * Required ports: actual source/slot readers; allowed(snapshot,intent),
 * prepareMediaAsset(file,{documentId,signal,isCurrent}), mediaKindForBlob,
 * canSampleColor/sampleColor; actual planRecords and values.value;
 * install(snapshot,plan,protocol,lifecycle) is the SAME record gesture owner.
 * installMedia(snapshot,plan,{imageMap},protocol,lifecycle) must compose that
 * same installer and native resource mappings at its guarded accepted-write
 * boundary. It must not publish resources/records before full acknowledgment.
 * This factory deliberately does NOT install into live data.imageMap itself.
 *
 * mediaPaintFromAsset writes an image map as well as producing a paint. Run the
 * actual controller helper against scratch data, never the live controller's
 * mutating helper during plan/preflight. Canonical URLs remain in records;
 * signed render URLs remain only in the private install resource map.
 *
 * The upload controller owns/revokes temporary video object URLs internally.
 * Its prepared assets are server-backed and expose no deletion/lease API;
 * disposeRequest releases only this private handle, never deletes uploaded or
 * accepted server assets. Library network loading is not implemented here.
 */
export function createPaintEditorRecordResources(native) {
  for (const name of ['readSource', 'readSlot', 'allowed', 'prepareMediaAsset', 'mediaKindForBlob',
    'canSampleColor', 'sampleColor', 'planRecords', 'install', 'installMedia']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Paint resources require ${name}`);
  }
  if (typeof native.values?.value !== 'function') throw new TypeError('Paint resources require values.value');
  const pending = new WeakMap();
  const collectionSupported = snapshot => ['fills', 'strokes'].includes(snapshot?.request?.collection)
    || snapshot?.request?.collection === pencilPaintCollection && snapshot.slots?.length === 1
      && snapshot.slots[0].owner === 'tool' && snapshot.slots[0].id === native.pencilToolId
      && snapshot.sources?.some(source => isPencilPaintDefinitionConsumer(source, native.pencilToolId));

  function capture(snapshot, isCurrent) {
    if (!snapshot?.context?.available || !snapshot.context.editable || typeof isCurrent !== 'function'
      || !collectionSupported(snapshot)
      || !Array.isArray(snapshot.sources) || !snapshot.sources.length || !Array.isArray(snapshot.slots) || !snapshot.slots.length) return null;
    const sources = snapshot.sources.map(source => Object.freeze({ ...source }));
    const slots = snapshot.slots.map(slot => Object.freeze({ ...slot }));
    const bySource = new Map(sources.map(source => [key(source), source]));
    if (bySource.size !== sources.length || slots.some(slot => !bySource.has(key(slot)))) return null;
    const current = () => isCurrent() === true && sources.every(source => {
      const live = native.readSource(source.owner, source.id, snapshot.context);
      return live?.record === source.record && live.version === source.version
        && (live.owner === undefined || live.owner === source.owner) && (live.id === undefined || live.id === source.id);
    }) && slots.every(slot => {
      const live = native.readSlot(bySource.get(key(slot)), slot, snapshot.context);
      return live?.exists === slot.exists && live?.item === slot.item && live?.version === slot.version;
    }) && isCurrent() === true;
    return current() ? { sources, slots, current } : null;
  }
  function supported(snapshot, request) {
    if (!collectionSupported(snapshot)) return false;
    const kind = request.kind === 'request' ? request.request : request.kind;
    return ['media-file', 'eyedropper'].includes(kind) && native.allowed(snapshot, request) === true
      && (kind !== 'eyedropper' || native.canSampleColor() === true);
  }
  async function request(snapshot, target, request, operation) {
    if (!operation?.signal || operation.signal.aborted || !supported(snapshot, request)) return null;
    const checkpoint = capture(snapshot, () => !operation.signal.aborted && operation.isCurrent());
    if (!checkpoint || !sameTarget(target, { ...snapshot.request, gradientStopIndex: target.gradientStopIndex })) return null;
    const pinnedTarget = Object.freeze({ ...target });
    const pinnedRequest = Object.freeze({ ...request });
    let payload;
    if (request.kind === 'media-file') {
      const expected = request.media === 'image' ? 'IMAGE' : request.media === 'video' ? 'VIDEO' : '';
      if (!expected || native.mediaKindForBlob(request.file) !== expected || request.gradientStopIndex !== undefined || !checkpoint.current()) return null;
      payload = await native.prepareMediaAsset(request.file, { documentId: snapshot.context.documentId,
        signal: operation.signal, isCurrent: checkpoint.current });
      if (!payload || payload.mediaType !== expected || typeof payload.assetUrl !== 'string' || !payload.assetUrl
        || !checkpoint.current()) return null;
      payload = Object.freeze({ ...payload });
    } else {
      const result = await native.sampleColor({ signal: operation.signal, isCurrent: checkpoint.current });
      if (!checkpoint.current() || typeof result?.sRGBHex !== 'string' || !/^#[0-9a-f]{6}$/i.test(result.sRGBHex)) return null;
      payload = Object.freeze({ color: result.sRGBHex });
    }
    if (!checkpoint.current()) return null;
    const handle = Object.freeze({ token: `paint-resource:${++sequence}` });
    pending.set(handle, { checkpoint, target: pinnedTarget, request: pinnedRequest, payload });
    return handle;
  }
  function commitRequest(snapshot, target, request, prepared, protocol) {
    const held = prepared && pending.get(prepared);
    // Consume before any injected callback: a reentrant consume cannot reuse it.
    if (!held) return false;
    pending.delete(prepared);
    if (!sameTarget(held.target, target) || requestKey(held.request) !== requestKey(request)
      || held.request.file !== request.file || !held.checkpoint.current() || !protocol?.isCurrent?.()
      || !supported(snapshot, request)) return false;
    const checkpoint = capture(snapshot, () => held.checkpoint.current() && protocol.isCurrent());
    if (!checkpoint || held.checkpoint.sources.length !== snapshot.sources.length || held.checkpoint.slots.length !== snapshot.slots.length
      || !held.checkpoint.sources.every(old => snapshot.sources.some(next => key(old) === key(next)
        && old.record === next.record && old.version === next.version))
      || !held.checkpoint.slots.every(old => snapshot.slots.some(next => key(old) === key(next)
        && old.collection === next.collection && old.index === next.index && old.item === next.item && old.version === next.version))) return false;
    const media = request.kind === 'media-file';
    const scratch = { imageMap: Object.create(null) };
    const controller = media ? createImageUploadController({ data: scratch }) : null;
    const plan = native.planRecords(snapshot, paint => media
      ? { valid: true, nextPaint: controller.mediaPaintFromAsset(held.payload, paint) }
      : native.values.value(paint, { kind: 'field', field: 'hex' }, held.payload.color,
        { collection: snapshot.request.collection, gradientStopIndex: request.gradientStopIndex }),
    { isCurrent: checkpoint.current });
    if (!plan || !checkpoint.current()) return false;
    const lifecycle = Object.freeze({ kind: 'request', request });
    if (!media) return plan.changed ? native.install(snapshot, plan, protocol, lifecycle) === true : protocol.acceptUnchanged() === true;
    const resources = Object.freeze({ imageMap: Object.freeze({ ...scratch.imageMap }) });
    return native.installMedia(snapshot, plan, resources, protocol, lifecycle) === true;
  }
  return Object.freeze({ requestAllowed: supported, request, commitRequest,
    disposeRequest(prepared) { if (prepared && typeof prepared === 'object') pending.delete(prepared); } });
}

// Shared across decorators so a newer reentrant accepted install, including an
// identical URL, owns its mapping independently of an older failed operation.
const mediaMapClaims = new WeakMap();

/** Decorate the SAME gesture installer with its resource-map acceptance phase.
 * getResourceMap() returns the current canonical mutable data.imageMap object;
 * it is called only during terminal acceptance, never during pure planning.
 * All record willWrite/install checks still run inside install. Mappings are
 * installed immediately before full ACK (or accepted no-op), before publication.
 * False/throw/stale results restore only entries this invocation still owns.
 * Other writers using this decorator get an explicit per-entry claim; direct
 * legacy writes with a different value are also preserved. A same-value direct
 * legacy reassignment has no observable identity/version in native imageMap;
 * new captured media writers must consistently use this decorator.
 */
export function createPaintEditorMediaInstaller({ install, getResourceMap }) {
  if (typeof install !== 'function' || typeof getResourceMap !== 'function') throw new TypeError('Media installation requires install and getResourceMap');
  return function installMedia(snapshot, plan, resources, protocol, lifecycle) {
    const mappings = resources?.imageMap;
    if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings) || !protocol?.isCurrent?.()) return false;
    const entries = Object.entries(mappings);
    if (!entries.length || entries.some(([name, value]) => !name || ['__proto__', 'constructor', 'prototype'].includes(name)
      || typeof value !== 'string' || !value)) return false;
    let map, claims, accepted = false, attempted = false, succeeded = false, open = true;
    const claim = {}, changed = [];
    const owns = entry => claims?.get(entry.name) === claim && Object.hasOwn(map, entry.name) && Object.is(map[entry.name], entry.value);
    function current() {
      return protocol.isCurrent() === true && getResourceMap() === map && changed.every(owns);
    }
    function rollback() {
      if (!map || getResourceMap() !== map) return;
      for (let i = changed.length - 1; i >= 0; i--) {
        const entry = changed[i];if (!owns(entry)) continue;
        if (entry.previous) Object.defineProperty(map, entry.name, entry.previous);else delete map[entry.name];
        if (entry.previousClaim) claims.set(entry.name, entry.previousClaim);else claims.delete(entry.name);
      }
    }
    function accept(callback) {
      if (!open || attempted || typeof callback !== 'function' || !protocol.isCurrent()) return false;
      attempted = true;map = getResourceMap();
      if (!map || typeof map !== 'object' || Array.isArray(map) || !protocol.isCurrent()) return false;
      claims = mediaMapClaims.get(map);
      if (!claims) { claims = new Map();mediaMapClaims.set(map, claims); }
      // Complete map preflight before a single mapping is installed.
      for (const [name] of entries) {
        const descriptor = Object.getOwnPropertyDescriptor(map, name);
        if (descriptor && (!Object.hasOwn(descriptor, 'value') || !descriptor.writable)
          || !descriptor && !Object.isExtensible(map)) return false;
      }
      for (const [name, value] of entries) {
        if (!protocol.isCurrent() || getResourceMap() !== map) return false;
        const previous = Object.getOwnPropertyDescriptor(map, name), previousClaim = claims.get(name);
        Object.defineProperty(map, name, previous ? { ...previous, value }
          : { value, configurable: true, writable: true, enumerable: true });
        claims.set(name, claim);changed.push({ name, value, previous, previousClaim });
      }
      if (!current()) return false;
      accepted = callback() === true;
      return accepted && current();
    }
    try {
      const result = install(snapshot, plan, { ...protocol,
        acknowledge: () => accept(protocol.acknowledge),
        acceptUnchanged: () => accept(protocol.acceptUnchanged),
      }, lifecycle);
      if (result && typeof result.then === 'function') { Promise.resolve(result).catch(() => {});return false; }
      if (result === true && accepted && current()) { succeeded = true;return true; }
      return false;
    } finally {
      // The result may be false AFTER an accepted inner ACK. Only the outer
      // install's final truthful result owns permanent resources.
      open = false;
      if (!succeeded) rollback();
    }
  };
}
