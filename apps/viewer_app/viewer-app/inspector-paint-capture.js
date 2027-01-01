const collections = new Set(['fills', 'strokes', 'selectionColors', 'pageBackground', 'drawColor',
  'designPencilStrokes', 'effects', 'layoutGrids', 'styleVariableDraft']);
const owners = new Set(['document', 'local', 'page', 'tool', 'draft', 'style', 'variable']);
const scopeStrings = ['scopeKey', 'documentId', 'actorKey', 'pageId', 'selectionKey', 'routeKey'];
const scopeEpochs = ['generation', 'permissionEpoch', 'editorEpoch'];
const keyOf = value => JSON.stringify([value.owner, value.id]);
const slotKey = value => JSON.stringify([value.owner, value.id, value.collection, value.index]);
const versioned = value => typeof value === 'string' && value.length > 0
  || Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object';
const scalar = value => value === null || ['string', 'boolean'].includes(typeof value)
  || typeof value === 'number' && Number.isFinite(value);
let sequence = 0;

function copyContext(value) {
  if (!value || scopeStrings.some(key => typeof value[key] !== 'string')
    || ['scopeKey', 'pageId', 'selectionKey', 'routeKey'].some(key => !value[key])
    || scopeEpochs.some(key => !Number.isSafeInteger(value[key]) || value[key] < 0)
    || typeof value.available !== 'boolean' || typeof value.editable !== 'boolean') return null;
  return Object.freeze(Object.fromEntries([...scopeStrings, ...scopeEpochs, 'available', 'editable'].map(key => [key, value[key]])));
}
const sameContext = (left, right) => !!left && !!right
  && [...scopeStrings, ...scopeEpochs, 'available', 'editable'].every(key => left[key] === right[key]);
function requestCopy(value) {
  if (!value || !collections.has(value.collection) || !Number.isSafeInteger(value.index) || value.index < 0
    || value.key !== undefined && typeof value.key !== 'string') return null;
  if (['pageBackground', 'drawColor'].includes(value.collection) && value.index !== 0) return null;
  if (value.collection === 'selectionColors' && !value.key) return null;
  return Object.freeze({ collection: value.collection, index: value.index, ...(value.key === undefined ? {} : { key: value.key }) });
}
function sourceCopy(value, context) {
  if (!value || !owners.has(value.owner) || typeof value.id !== 'string' || !value.id
    || !object(value.record) || !versioned(value.version)) return null;
  if (['document', 'local'].includes(value.owner)
    && (value.record.id !== value.id || value.record.pageId !== context.pageId)) return null;
  if (value.owner === 'page' && (value.id !== context.pageId || value.record.id !== value.id)) return null;
  return Object.freeze({ owner: value.owner, id: value.id, record: value.record, version: value.version });
}
function slotAllowed(slot, request) {
  if (!slot || !Number.isSafeInteger(slot.index) || slot.index < 0) return false;
  if (request.collection === 'selectionColors') return ['document', 'local'].includes(slot.owner)
    && ['fills', 'strokes'].includes(slot.collection);
  return slot.collection === request.collection && slot.index === request.index
    && (['fills', 'strokes', 'effects', 'layoutGrids'].includes(slot.collection)
      ? ['document', 'local'].includes(slot.owner)
      : slot.owner === ({ pageBackground: 'page', drawColor: 'tool', designPencilStrokes: 'tool', styleVariableDraft: 'draft' })[slot.collection]);
}
function slotCopy(value, request) {
  if (!slotAllowed(value, request) || typeof value.id !== 'string' || !value.id
    || typeof value.exists !== 'boolean' || !versioned(value.version)
    || (value.exists ? value.item == null || (!object(value.item) && !scalar(value.item)) : value.item !== null)) return null;
  return Object.freeze({ owner: value.owner, id: value.id, collection: value.collection, index: value.index,
    exists: value.exists, item: value.item, version: value.version });
}
const sameSource = (left, right) => left?.record === right?.record && left?.version === right?.version;
const sameSlot = (left, right) => left?.exists === right?.exists && Object.is(left?.item, right?.item) && left?.version === right?.version;

/** Private native paint target lease, NOT a picker state, history or write owner.
 *
 * getContext() returns scalar scopeKey/documentId/actorKey/pageId/selectionKey/
 * routeKey, generation/permissionEpoch/editorEpoch and available/editable.
 * Epochs MUST advance on retirement (including unobserved A→B→A), never ordinary
 * menu or input-draft publication. Reconcile on native context/source ingresses.
 *
 * resolveTarget(request, context) runs only at capture and returns {sources,
 * slots, guard?}. Sources are {owner,id,record,version}; slots add collection,
 * index, item, exists, version. Include the ENTIRE native affected/dependency
 * closure. Missing slots are explicit exists:false,item:null, never inferred.
 * canUse(snapshot,intent,context) retains authoritative eligibility, locks,
 * virtual/definition/missing-slot policies. 'inspect' is a reserved read intent.
 *
 * readSource(owner,id,context) returns canonical record/version (optional owner/id
 * must match). readSlot(source,slot,context) returns item/exists/version from its
 * backing source, NOT newly allocated projected/synthetic paint identity. Page
 * colors and tool settings use actual backing properties/records. cloneRecord
 * is the existing owner-qualified native deep clone, not a UI document replica.
 *
 * Public capture/checkpoint tokens are opaque strings. describe() exposes only
 * frozen scalar metadata. signal() is a NATIVE-ONLY accessor; never bridge it or
 * the injected consume callback's private snapshot into Zustand/React.
 *
 * consume(snapshot,intent,protocol) is injected once, synchronous, and must call
 * willWrite({sources,slots}) with exact planned NEXT refs AND versions before any
 * native install, then acknowledge() after the entire silent batch and before
 * external publication. Unplanned sources/slots must remain exact. An explicit
 * acceptUnchanged() is the only no-write success. A false/throw/Promise/partial
 * result retires the lease; this module never rolls back records or claims a
 * partially installed native batch succeeded. Native transaction owns recovery.
 * protocol.isCurrent() tolerates only exact old/planned members while installing;
 * any observed foreign member permanently retires the lease, including ABA.
 *
 * inspect(token,intent) is a separate no-write path for Fill/Stroke/Guide Color
 * tab navigation and captured provider-style details. It requires explicit
 * canInspect(snapshot,intent,context) and inspect(snapshot,intent,protocol)
 * native ports. Its null-prototype protocol exposes only isCurrent and
 * acceptUnchanged; it never grants a write lease or advances record revisions.
 * Inspection is synchronous and its protocol expires on return.
 *
 * checkpoint(token) pins the current accepted revision for awaited work. Native
 * async caller passes signal(ticket), then consumes that ticket after await.
 * Any other acknowledged edit retires pending checkpoints. No completion ever
 * rediscovers selection; only previously captured owner-qualified keys are read.
 */
export function createInspectorPaintCapture(ports) {
  for (const name of ['getContext', 'resolveTarget', 'readSource', 'readSlot', 'cloneRecord', 'canUse']) {
    if (typeof ports?.[name] !== 'function') throw new TypeError(`Paint capture requires ${name}`);
  }
  let active = null, busy = false, disposed = false;
  const tickets = new Map();
  const report = error => { try { ports.report?.(error); } catch {} };
  const context = () => copyContext(ports.getContext());
  function retireTicket(ticket) {
    tickets.delete(ticket.token);ticket.controller.abort();
  }
  function retire(capture) {
    if (!capture || capture.retired) return;
    capture.retired = true;
    if (active === capture) active = null;
    for (const ticket of [...tickets.values()]) if (ticket.capture === capture) retireTicket(ticket);
    capture.controller.abort();
  }
  function reference(token) {
    if (typeof token !== 'string' || disposed) return null;
    if (active?.token === token) return { capture: active, ticket: null };
    const ticket = tickets.get(token);
    if (!ticket || ticket.capture !== active || ticket.revision !== active.revision) {
      if (ticket) retireTicket(ticket);return null;
    }
    return { capture: ticket.capture, ticket };
  }
  function snapshot(capture, sources = capture.sources, slots = capture.slots) {
    return Object.freeze({ request: capture.request, context: capture.context,
      sources: Object.freeze([...sources.values()]), slots: Object.freeze([...slots.values()]),
      originals: capture.originals });
  }
  function scoped(capture) {
    return !disposed && !capture.retired && active === capture && sameContext(capture.context, context())
      && capture.context.available && (!capture.guard || capture.guard() === true)
      && !capture.retired && active === capture && sameContext(capture.context, context());
  }
  function matches(capture, sources = capture.sources, slots = capture.slots) {
    if (!scoped(capture)) return false;
    for (const source of sources.values()) {
      const raw = ports.readSource(source.owner, source.id, capture.context);
      if (raw?.owner !== undefined && raw.owner !== source.owner || raw?.id !== undefined && raw.id !== source.id) return false;
      const live = sourceCopy({ ...raw, owner: source.owner, id: source.id }, capture.context);
      if (!live || !sameSource(source, live)) return false;
    }
    for (const slot of slots.values()) {
      const raw = ports.readSlot(sources.get(keyOf(slot)), slot, capture.context);
      if (!raw || ['owner', 'id', 'collection', 'index'].some(key => raw[key] !== undefined && raw[key] !== slot[key])
        || !sameSlot(slot, raw)) return false;
    }
    return scoped(capture);
  }
  // During a synchronous silent install, a captured member may be either its
  // acknowledged source or its exact planned successor. This is only the
  // native writer guard; public reads remain closed until full acknowledgement.
  function installing(capture, plan) {
    if (!scoped(capture)) return false;
    const liveSources = new Map();
    for (const previous of capture.sources.values()) {
      const raw = ports.readSource(previous.owner, previous.id, capture.context);
      if (raw?.owner !== undefined && raw.owner !== previous.owner || raw?.id !== undefined && raw.id !== previous.id) return false;
      const live = sourceCopy({ ...raw, owner: previous.owner, id: previous.id }, capture.context);
      if (!live || !sameSource(live, previous) && !sameSource(live, plan.sources.get(keyOf(previous)))) return false;
      liveSources.set(keyOf(previous), live);
    }
    for (const previous of capture.slots.values()) {
      const raw = ports.readSlot(liveSources.get(keyOf(previous)), previous, capture.context);
      if (!raw || ['owner', 'id', 'collection', 'index'].some(key => raw[key] !== undefined && raw[key] !== previous[key])
        || !sameSlot(raw, previous) && !sameSlot(raw, plan.slots.get(slotKey(previous)))) return false;
    }
    return scoped(capture);
  }
  function current(token) {
    const ref = reference(token);
    if (!ref) return null;
    try {
      if (matches(ref.capture) && ports.canUse(snapshot(ref.capture), 'inspect', ref.capture.context) === true
        && matches(ref.capture)) return ref;
    } catch (error) { report(error); }
    retire(ref.capture);return null;
  }
  function descriptor(capture) {
    return Object.freeze({ token: capture.token, ...capture.request, scope: capture.context,
      sourceCount: capture.sources.size, slotCount: capture.slots.size });
  }
  return Object.freeze({
    capture(value) {
      if (disposed || busy) return null;
      const request = requestCopy(value);if (!request) return null;
      busy = true;
      let captured = null;
      try {
        retire(active);
        const scope = context();if (!scope?.available) return null;
        const resolved = ports.resolveTarget(request, scope);
        if (!resolved || !Array.isArray(resolved.sources) || !resolved.sources.length
          || !Array.isArray(resolved.slots) || !resolved.slots.length
          || resolved.guard !== undefined && typeof resolved.guard !== 'function') return null;
        const sources = new Map(), slots = new Map();
        for (const input of resolved.sources) {
          const source = sourceCopy(input, scope);
          if (!source || sources.has(keyOf(source))) return null;
          sources.set(keyOf(source), source);
        }
        for (const input of resolved.slots) {
          const slot = slotCopy(input, request);
          if (!slot || !sources.has(keyOf(slot)) || slots.has(slotKey(slot))) return null;
          slots.set(slotKey(slot), slot);
        }
        const originals = [];
        for (const source of sources.values()) {
          const record = ports.cloneRecord(source.owner, source.record);
          if (!object(record) || record === source.record) return null;
          originals.push(Object.freeze({ ...source, record }));
        }
        captured = { token: `inspector-paint:${++sequence}`, request, context: scope, sources, slots,
          originals: Object.freeze(originals), guard: resolved.guard, revision: 0,
          controller: new AbortController(), retired: false };
        active = captured;
        if (!current(captured.token)) return null;
        return captured.token;
      } catch (error) { retire(captured);report(error);return null; }
      finally { busy = false; }
    },
    describe(token) { const ref = current(token);return ref ? descriptor(ref.capture) : null; },
    isCurrent(token) { return !!current(token); },
    signal(token) { const ref = current(token);return ref ? (ref.ticket?.controller || ref.capture.controller).signal : null; },
    checkpoint(token) {
      if (busy || tickets.size >= 32) return null;
      const ref = current(token);if (!ref) return null;
      const ticket = { token: `inspector-paint-checkpoint:${++sequence}`, capture: ref.capture,
        revision: ref.capture.revision, controller: new AbortController() };
      tickets.set(ticket.token, ticket);return ticket.token;
    },
    inspect(token, intent) {
      if (busy || typeof ports.inspect !== 'function' || typeof ports.canInspect !== 'function'
        || !intent || intent.kind !== 'execute' || !Object.values(intent).every(scalar)
        || intent.gradientStopIndex !== undefined
        || !(intent.command === 'select-tab' && ['custom', 'libraries'].includes(intent.tab)
          || intent.command === 'open-definition' && intent.entryType === 'style'
            && typeof intent.id === 'string' && intent.id.length > 0)) return false;
      const command = Object.freeze({ ...intent });
      let ref, success = false, accepted = false, running = true;
      busy = true;
      try {
        ref = current(token);
        if (!ref || !['fills', 'strokes', 'layoutGrids'].includes(ref.capture.request.collection)
          || ports.canInspect(snapshot(ref.capture), command, ref.capture.context) !== true
          || !current(token)) return false;
        // Do not inherit ambient methods (including a poisoned writer method)
        // or expose the mutation protocol through a user-controlled flag.
        const protocol = Object.freeze(Object.assign(Object.create(null), {
          isCurrent: () => running && !!current(token),
          acceptUnchanged() {
            if (!running || accepted || !current(token)) return false;
            accepted = true;return true;
          },
        }));
        const result = ports.inspect(snapshot(ref.capture), command, protocol);
        if (result && typeof result.then === 'function') { Promise.resolve(result).catch(report);return false; }
        success = result === true && accepted && !!current(token);
        return success;
      } catch (error) { report(error);return false; }
      finally {
        running = false;
        if (ref && !success) retire(ref.capture);
        if (ref?.ticket && tickets.has(ref.ticket.token)) retireTicket(ref.ticket);
        busy = false;
      }
    },
    consume(token, intent) {
      if (busy || typeof ports.consume !== 'function' || !intent || typeof intent.kind !== 'string'
        || !Object.values(intent).every(scalar)) return false;
      const command = Object.freeze({ ...intent });
      let ref, pending = null, acknowledged = false, unchanged = false, success = false;
      busy = true;
      try {
        ref = current(token);
        if (!ref || !ref.capture.context.editable
          || ports.canUse(snapshot(ref.capture), command, ref.capture.context) !== true
          || !current(token)) return false;
        const capture = ref.capture;
        const protocol = Object.freeze({
          signal: (ref.ticket?.controller || capture.controller).signal,
          isCurrent() {
            if (!pending) return !!current(token);
            try { if (installing(capture, pending)) return true; }
            catch (error) { report(error); }
            retire(capture);return false;
          },
          willWrite(plan) {
            if (pending || acknowledged || unchanged || !current(token)
              || !Array.isArray(plan?.sources) || !Array.isArray(plan?.slots)) return false;
            const sources = new Map(capture.sources), slots = new Map(capture.slots), seen = new Set();
            let changed = false;
            for (const entry of plan.sources) {
              const next = sourceCopy(entry, capture.context), key = next && keyOf(next);
              if (!next || seen.has(key) || !sources.has(key)) return false;
              seen.add(key);changed ||= !sameSource(sources.get(key), next);sources.set(key, next);
            }
            seen.clear();
            for (const entry of plan.slots) {
              const next = slotCopy(entry, capture.request), key = next && slotKey(next);
              if (!next || seen.has(key) || !slots.has(key)) return false;
              seen.add(key);changed ||= !sameSlot(slots.get(key), next);slots.set(key, next);
            }
            if (!changed || !current(token)) return false;
            pending = { sources, slots };return true;
          },
          acknowledge() {
            if (!pending || acknowledged || unchanged) return false;
            if (!matches(capture, pending.sources, pending.slots)) { retire(capture);return false; }
            capture.sources = pending.sources;capture.slots = pending.slots;pending = null;
            capture.revision++;acknowledged = true;
            for (const ticket of [...tickets.values()]) {
              if (ticket.capture !== capture) continue;
              if (ticket === ref.ticket) ticket.revision = capture.revision;
              else retireTicket(ticket);
            }
            return !!current(token);
          },
          acceptUnchanged() {
            if (pending || acknowledged || unchanged || !current(token)) return false;
            unchanged = true;return true;
          },
        });
        const result = ports.consume(snapshot(capture), command, protocol);
        // Native writes must be synchronous. Retire immediately, and observe a
        // mistaken async port's rejection without leaving an unhandled promise.
        if (result && typeof result.then === 'function') { Promise.resolve(result).catch(report);return false; }
        success = result === true && !pending && (acknowledged || unchanged) && !!current(token);
        return success;
      } catch (error) { report(error);return false; }
      finally {
        if (ref && !success) retire(ref.capture);
        if (ref?.ticket && tickets.has(ref.ticket.token)) retireTicket(ref.ticket);
        busy = false;
      }
    },
    release(token) {
      const ref = reference(token);if (!ref) return false;
      if (ref.ticket) retireTicket(ref.ticket);else retire(ref.capture);
      return true;
    },
    reconcile() { return active ? !!current(active.token) : true; },
    dispose() { disposed = true;retire(active); },
  });
}
