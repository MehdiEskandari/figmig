const fingerprint = value => JSON.stringify(value);
const destinationActions = new Set(['NAVIGATE', 'SWAP_STATE', 'SCROLL_TO', 'OVERLAY', 'SWAP', 'SWAP_OVERLAY']);
const overlayActions = new Set(['OVERLAY', 'SWAP', 'SWAP_OVERLAY']);

function objectsIn(value, result = new WeakSet()) {
  if (!value || typeof value !== 'object' || result.has(value)) return result;
  result.add(value);
  for (const child of Object.values(value)) objectsIn(child, result);
  return result;
}

function sharesObject(value, originals, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  if (originals.has(value)) return true;
  seen.add(value);
  return Object.values(value).some(child => sharesObject(child, originals, seen));
}

function freezeTree(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const child of Object.values(value)) freezeTree(child, seen);
  return Object.freeze(value);
}

function scalarAddress(value) {
  if (value == null) return undefined;
  const seen = new WeakSet();
  function copy(entry) {
    if (entry == null || typeof entry === 'string' || typeof entry === 'boolean') return entry;
    if (typeof entry === 'number' && Number.isFinite(entry)) return entry;
    if (!entry || typeof entry !== 'object' || seen.has(entry)) throw new TypeError('Invalid native Interaction action address');
    seen.add(entry);
    const result = Array.isArray(entry) ? entry.map(copy) : Object.fromEntries(Object.entries(entry).map(([key, child]) => [key, copy(child)]));
    seen.delete(entry);return Object.freeze(result);
  }
  return copy(value);
}

/** Plan one private full-record batch. This helper neither installs records nor
 * owns permissions, history, realtime, persistence or dialog selection.
 *
 * Native callers resolve the exact translated cohort/action addresses and
 * eligibility before entering this planner. transformSource receives
 * {node, interactionId, actionIndex, address, destination, actionType}; each node
 * is an isolated full clone and destination is an isolated frozen read snapshot.
 * Root and conditional addresses pass through without native-action parsing.
 *
 * For NAVIGATE, firstFlow is explicitly {required:false} or
 * {required:true,nodeId,transform}. For overlay actions, use native-resolved
 * overlayInitialization:{required,transform}; the shorthand
 * initializeOverlayDestination callback means a required destination intent.
 * Every required incidental owner is captured/current/unlocked BEFORE any
 * transformation, even when its callback ultimately returns null or no change.
 *
 * A callback may return a complete successor, mutate only its isolated node and
 * return that node, or return null/undefined for no-op. All changes targeting the
 * same node merge in target order. Return {entries:[{nodeId,before,node}]} for one
 * applyMixedAutoLayoutEntries call; null denies the entire plan. An empty entries
 * array is a valid no-op and must not create a history/persistence publication.
 */
export function planPrototypeInteractionDestinationBatch(options) {
  try {
    if (!options || typeof options.pageId !== 'string' || !options.pageId
      || !destinationActions.has(options.actionType) || typeof options.destinationId !== 'string' || !options.destinationId
      || !Array.isArray(options.capturedRecords) || !Array.isArray(options.targets) || !options.targets.length) return null;
    for (const name of ['getNodeById', 'readRecordVersion', 'nodeEffectivelyLocked', 'isCurrent', 'cloneRecord', 'transformSource'])
      if (typeof options[name] !== 'function') return null;
    const { pageId, actionType, destinationId } = options;
    const current = () => options.isCurrent() === true;
    if (!current()) return null;
    const captures = new Map(), originalObjects = new WeakSet();
    for (const entry of options.capturedRecords) {
      if (!entry || !['page', 'document'].includes(entry.owner) || typeof entry.id !== 'string' || !entry.id
        || !entry.record || entry.record.id !== entry.id || typeof entry.version !== 'string' || !entry.version
        || typeof entry.fingerprint !== 'string' || fingerprint(entry.record) !== entry.fingerprint) return null;
      if (entry.owner !== 'document') continue;
      if (captures.has(entry.id)) return null;
      captures.set(entry.id, entry);objectsIn(entry.record, originalObjects);
    }
    const targets = [], targetKeys = new Set();
    for (const target of options.targets) {
      if (!target || typeof target.nodeId !== 'string' || !target.nodeId
        || typeof target.interactionId !== 'string' || !target.interactionId
        || !Number.isInteger(target.actionIndex) || target.actionIndex < 0) return null;
      const address = scalarAddress(target.address);
      const value = Object.freeze({ nodeId: target.nodeId, interactionId: target.interactionId,
        actionIndex: target.actionIndex, ...(address !== undefined ? { address } : {}) });
      const key = fingerprint(value);if (targetKeys.has(key)) return null;
      targetKeys.add(key);targets.push(value);
    }
    // The source/cohort list is complete before any callback. Parent capability
    // validation decides eligibility; this fence guards record identity/scope.
    const required = new Map();
    for (const target of targets) required.set(target.nodeId, true);
    let overlay = null, firstFlow = null;
    if (overlayActions.has(actionType)) {
      if (options.overlayInitialization !== undefined) {
        overlay = options.overlayInitialization;
        if (!overlay || typeof overlay.required !== 'boolean'
          || typeof overlay.transform !== 'function') return null;
      } else {
        if (typeof options.initializeOverlayDestination !== 'function') return null;
        overlay = { required: true, transform: options.initializeOverlayDestination };
      }
      if (overlay.required) required.set(destinationId, true);
    }
    if (actionType === 'NAVIGATE') {
      firstFlow = options.firstFlow;
      if (!firstFlow || typeof firstFlow.required !== 'boolean') return null;
      if (firstFlow.required) {
        if (typeof firstFlow.nodeId !== 'string' || !firstFlow.nodeId || typeof firstFlow.transform !== 'function') return null;
        required.set(firstFlow.nodeId, true);
      }
    }
    // Referencing a locked navigation target is not itself a document write.
    // A required overlay/starting-point intent remains locked even if no-op.
    function captured(id, write = false) {
      const entry = captures.get(id);if (!entry || entry.record.pageId !== pageId) return null;
      const live = options.getNodeById(id);
      if (live !== entry.record || options.readRecordVersion(id, live) !== entry.version
        || fingerprint(live) !== entry.fingerprint || write && options.nodeEffectivelyLocked(live) !== false) return null;
      return entry;
    }
    const destinationReceipt = captured(destinationId);if (!destinationReceipt) return null;
    for (const id of required.keys()) if (!captured(id, true)) return null;
    function dependenciesCurrent() {
      for (const entry of captures.values()) {
        const live = options.getNodeById(entry.id);
        if (live !== entry.record || options.readRecordVersion(entry.id, live) !== entry.version
          || fingerprint(live) !== entry.fingerprint) return false;
      }
      return current();
    }
    if (!dependenciesCurrent()) return null;
    if (!current()) return null;
    function isolated(entry) {
      const node = options.cloneRecord(entry.record);
      if (!node || node === entry.record || node.id !== entry.id || node.pageId !== pageId
        || fingerprint(node) !== entry.fingerprint || sharesObject(node, originalObjects))
        throw new TypeError('Native Interaction destination planner requires isolated exact full-record clones');
      return node;
    }
    const destination = freezeTree(isolated(destinationReceipt));
    const working = new Map();
    function transformed(id, transform, context) {
      const entry = captures.get(id), before = working.get(id) || isolated(entry);
      // Returning no-op cannot retain accidental edits made before that return.
      // The next callback always receives its own isolated full working clone.
      const input = options.cloneRecord(before);
      if (!input || input === before || input.id !== id || input.pageId !== pageId
        || fingerprint(input) !== fingerprint(before) || sharesObject(input, originalObjects)
        || sharesObject(input, objectsIn(before))) throw new TypeError('Invalid isolated native Interaction working clone');
      const node = transform({ node: input, ...context });
      if (node == null) return;
      if (node && typeof node.then === 'function') throw new TypeError('Asynchronous native Interaction destination transform');
      if (!node || node.id !== id || node.pageId !== pageId || typeof fingerprint(node) !== 'string'
        || Object.keys(before).some(key => !Object.hasOwn(node, key))
        || sharesObject(node, originalObjects)) throw new TypeError('Invalid native Interaction full-record successor');
      working.set(id, node);
    }
    for (const target of targets) {
      if (!current()) return null;
      transformed(target.nodeId, options.transformSource, { interactionId: target.interactionId,
        actionIndex: target.actionIndex, address: target.address, destination, actionType });
    }
    const sources = Object.freeze([...targets]);
    const sourceChanged = targets.some(target => working.has(target.nodeId)
      && fingerprint(working.get(target.nodeId)) !== captures.get(target.nodeId).fingerprint);
    if (sourceChanged && overlay?.required) {
      if (!current()) return null;
      transformed(destinationId, overlay.transform, { destination, actionType, targets: sources });
    }
    if (sourceChanged && firstFlow?.required) {
      if (!current()) return null;
      transformed(firstFlow.nodeId, firstFlow.transform, { destination, actionType, targets: sources });
    }
    if (!current() || !captured(destinationId)) return null;
    for (const id of required.keys()) if (!captured(id, true)) return null;
    // A trusted native callback may reenter ingress through other getters. The
    // complete captured dependency fence remains exact, not just changed nodes.
    if (!dependenciesCurrent()) return null;
    const entries = [];
    for (const [nodeId, node] of working) {
      const before = captures.get(nodeId);
      if (fingerprint(node) === before.fingerprint) continue;
      if (!required.has(nodeId) || !captured(nodeId, true)) return null;
      entries.push(Object.freeze({ nodeId, before: before.record, node }));
    }
    return Object.freeze({ entries: Object.freeze(entries) });
  } catch { return null; }
}
