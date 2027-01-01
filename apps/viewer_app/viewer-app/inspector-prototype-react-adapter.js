import { capturePrototypeInteractionCommand } from './prototype-interaction-command-contract.js';

let adapterSequence = 0;
const scalar = value => value == null || ['string', 'boolean', 'number', 'undefined'].includes(typeof value);
const fingerprint = record => JSON.stringify(record);

function captureContext(value, requireAvailable = true) {
  if (!value || requireAvailable && value.available !== true || !Object.keys(value).every(key => scalar(value[key]))) return null;
  return Object.freeze({ ...value });
}
function sameContext(a, b) {
  const keys = b && Object.keys(b);
  return !!keys && keys.length === Object.keys(a).length
    && keys.every(key => Object.hasOwn(a, key) && Object.is(a[key], b[key]));
}
const catalogFields = ['navigationIds', 'variantIds', 'scrollIds', 'videoIds', 'animationIds', 'negativeIds'];
function captureInteractionCatalog(value) {
  if (!value || !Object.isFrozen(value) || typeof value.authorityKey !== 'string' || !value.authorityKey
    || typeof value.animationRevision !== 'string' || !value.animationRevision) return null;
  const result = { authorityKey: value.authorityKey, animationRevision: value.animationRevision };
  for (const field of catalogFields) {
    const ids = value[field];
    if (!Array.isArray(ids) || !Object.isFrozen(ids) || ids.some(id => typeof id !== 'string' || !id)
      || new Set(ids).size !== ids.length) return null;
    result[field] = Object.freeze([...ids]);
  }
  return Object.freeze(result);
}
function captureSource(source) {
  if (!source?.page || typeof source.topology !== 'string' || !Array.isArray(source.records)) return null;
  const ids = new Set(), records = [];
  for (const entry of source.records) {
    if (!entry || !['page', 'document'].includes(entry.owner) || typeof entry.id !== 'string' || !entry.id
      || ids.has(entry.id) || !entry.record || typeof entry.record !== 'object'
      || typeof entry.version !== 'string' || typeof entry.fingerprint !== 'string'
      || fingerprint(entry.record) !== entry.fingerprint) return null;
    ids.add(entry.id);
    records.push(Object.freeze({ owner: entry.owner, id: entry.id, record: entry.record,
      version: entry.version, fingerprint: entry.fingerprint }));
  }
  if (!records.some(entry => entry.owner === 'page' && entry.record === source.page)) return null;
  const interactionCatalog = source.interactionCatalog === undefined ? undefined : captureInteractionCatalog(source.interactionCatalog);
  if (source.interactionCatalog !== undefined && !interactionCatalog) return null;
  return Object.freeze({ page: source.page, node: source.node ?? null,
    records: Object.freeze(records), topology: source.topology,
    ...(interactionCatalog ? { interactionCatalog } : {}) });
}
function sameRecord(a, b) {
  return a.owner === b.owner && a.id === b.id && a.record === b.record
    && a.version === b.version && a.fingerprint === b.fingerprint;
}
function sameSource(a, b) {
  return !!b && a.page === b.page && a.node === b.node && a.topology === b.topology
    && fingerprint(a.interactionCatalog) === fingerprint(b.interactionCatalog)
    && a.records.length === b.records.length && a.records.every((entry, index) => sameRecord(entry, b.records[index]));
}
const optionEnabled = (options, value) => Array.isArray(options)
  && options.some(option => option.value === value && option.disabled !== true);
const nonWrite = new Set(['make', 'flow-select', 'flow-preview', 'flow-copy', 'interaction-open']);
const interactionCommandKinds = new Set(['interaction-trigger', 'interaction-delay', 'interaction-media-hit',
  'interaction-keyboard', 'action-type', 'action-select', 'action-add', 'action-remove', 'action-move',
  'action-reorder', 'action-field', 'action-boolean', 'action-value', 'condition-field', 'condition-value',
  'easing-flip', 'state-update', 'matching-select', 'interaction-close', 'interaction-shift']);

/** Validate scalar commands against a fresh native projection. These checks do
 * not replace native planners, translated-cohort lock checks or expression parsing. */
function captureCommand(command, snapshot, context) {
  if (!command || typeof command.kind !== 'string') return null;
  if (interactionCommandKinds.has(command.kind))
    return capturePrototypeInteractionCommand(command, snapshot?.interaction, context);
  if (!snapshot?.visible) return null;
  const kind = command.kind, node = snapshot.node, flow = snapshot.startingPoint;
  const write = !nonWrite.has(kind);
  if (write && (context.editable !== true || snapshot.editable !== true)) return null;
  const string = key => typeof command[key] === 'string';
  const nodeWrite = () => node?.editable === true;
  const row = () => node?.interactionsVisible === true
    && node.interactions.some(entry => entry.id === command.interactionId);
  let result = null;
  switch (kind) {
    case 'device':
      if (string('value') && snapshot.settings.deviceGroups.some(group => group.some(entry => entry.value === command.value)))
        result = { kind, value: command.value };
      break;
    case 'preset':
      if (snapshot.settings.mode === 'PRESET' && string('value')
        && (command.field === 'model' && optionEnabled(snapshot.settings.models, command.value)
          || command.field === 'rotation' && ['PORTRAIT', 'LANDSCAPE'].includes(command.value)))
        result = { kind, field: command.field, value: command.value };
      break;
    case 'custom':
      if (snapshot.settings.mode === 'CUSTOM' && string('value')
        && (['width', 'height'].includes(command.field)
          || command.field === 'orientation' && ['PORTRAIT', 'LANDSCAPE'].includes(command.value)))
        result = { kind, field: command.field, value: command.value };
      break;
    case 'background':
      if (string('value')) result = { kind, value: command.value };
      break;
    case 'flow-add': case 'flow-remove':
      if (flow?.editable === true) result = { kind };
      break;
    case 'flow-rename':
      if (flow?.editable === true && string('value')) result = { kind, value: command.value };
      break;
    case 'flow-description':
      if (flow?.editable === true && string('text') && string('html')) result = { kind, text: command.text, html: command.html };
      break;
    case 'flow-move':
      if (flow?.editable === true && string('destinationId') && optionEnabled(flow.destinations, command.destinationId))
        result = { kind, destinationId: command.destinationId };
      break;
    case 'flow-select': case 'flow-preview': case 'flow-copy':
      if (string('nodeId') && snapshot.flows.some(entry => entry.nodeId === command.nodeId)) result = { kind, nodeId: command.nodeId };
      break;
    case 'scroll':
      if (nodeWrite() && string('value')
        && (command.field === 'position' && node.positionVisible && optionEnabled(node.positionOptions, command.value)
          || command.field === 'overflow' && node.overflowVisible && node.overflowEnabled
            && optionEnabled(node.overflowOptions, command.value))) result = { kind, field: command.field, value: command.value };
      break;
    case 'video':
      if (nodeWrite() && node.video && ['autoplay', 'loop', 'sound'].includes(command.field) && typeof command.value === 'boolean')
        result = { kind, field: command.field, value: command.value };
      break;
    case 'interaction-add':
      if (nodeWrite() && node.interactionsVisible) result = { kind };
      break;
    case 'interaction-remove':
      // Inherited rows use the same native remove command and matching-cohort guard.
      if (nodeWrite() && string('interactionId') && row()) result = { kind, interactionId: command.interactionId };
      break;
    case 'interaction-open':
      if (string('interactionId') && row()) result = { kind, interactionId: command.interactionId };
      break;
    case 'make':
      if (node?.makeVisible) result = { kind };
      break;
  }
  return result && Object.freeze(result);
}

/** Complete native records and exact install receipts remain private. React
 * receives only native projection DTOs and unique section tokens. All ports are
 * synchronous; prepare/ACK bracket record installation before any publication. */
export function createInspectorPrototypeReactAdapter(native) {
  for (const name of ['getContext', 'readSource', 'project', 'executeNative', 'closeTransient', 'layout', 'withWrite']) {
    if (typeof native?.[name] !== 'function') throw new TypeError(`Prototype adapter requires ${name}`);
  }
  for (const name of ['keyboardChord', 'readDeferredSourceRecord', 'deferredUiContextCurrent', 'deferredInteractionCatalogCurrent', 'mainPanelFollowUpContextCurrent']) {
    if (native[name] !== undefined && typeof native[name] !== 'function') throw new TypeError(`Prototype adapter ${name} must be a function`);
  }
  const instance = ++adapterSequence, sections = new Map();
  let sequence = 0, held = null, disposed = false, deferredRunning = false, chordReading = false;
  const retire = section => { if (section) section.retired = true;return false; };
  const member = section => !disposed && section && !section.retired && sections.get(section.token) === section;
  function readSource() { return captureSource(native.readSource()); }
  function current(section) {
    if (!member(section)) return false;
    try {
      if (sameContext(section.context, captureContext(native.getContext())) && sameSource(section.source, readSource())) return true;
    } catch { /* Exceptions and foreign record changes permanently retire this receipt. */ }
    return retire(section);
  }
  function valid(section, operation) {
    if (!current(section) || operation?.sectionToken !== section.token || operation.signal?.aborted
      || typeof operation.isCurrent !== 'function') return false;
    try { return operation.isCurrent() === true && current(section) && !operation.signal?.aborted; }
    catch { return retire(section); }
  }
  function projection(section) {
    if (!current(section)) return null;
    try {
      const snapshot = native.project(section.source);
      if (snapshot?.interaction && section.source.interactionCatalog
        && snapshot.interaction.authorityKey !== section.source.interactionCatalog.authorityKey) { retire(section);return null; }
      return current(section) ? snapshot : null;
    }
    catch { retire(section);return null; }
  }
  function matchesInstall(section, source, plans, complete) {
    const before = section.source;
    if (!source || source.topology !== before.topology || source.records.length !== before.records.length
      || fingerprint(source.interactionCatalog) !== fingerprint(before.interactionCatalog)) return false;
    if (!before.records.every((entry, index) => {
      const next = source.records[index];
      if (entry.owner !== next.owner || entry.id !== next.id) return false;
      const plan = plans.find(item => item.owner === entry.owner && item.id === entry.id);
      if (!plan) return sameRecord(entry, next);
      const after = next.record === plan.after && next.version === plan.afterVersion && next.fingerprint === plan.afterFingerprint;
      return after || !complete && sameRecord(entry, next);
    })) return false;
    // Selected/Page raw refs follow their corresponding planned record, never
    // whichever object happens to share its ID. Synthetic selection refs stay exact.
    const rawMatches = (raw, next) => {
      const index = before.records.findIndex(entry => entry.record === raw);
      return next === (index < 0 ? raw : source.records[index].record);
    };
    return rawMatches(before.page, source.page) && rawMatches(before.node, source.node);
  }
  function protocol(section, operation, transaction) {
    let pending = null;
    const active = () => held === transaction && transaction.active && member(section)
      && operation.sectionToken === section.token && !operation.signal?.aborted;
    const contextCurrent = () => active() && sameContext(section.context, captureContext(native.getContext()));
    return Object.freeze({
      interactionId: transaction.id,
      isCurrent: () => active() && valid(section, operation),
      /** One private own UI terminal, never an install/publication bypass. The
       * native caller groups its editor ref/selection changes and publication
       * here. Registration has no authority once this writer has ended. */
      deferUi(callback) {
        if (typeof callback !== 'function' || !active() || pending || !valid(section, operation)) return false;
        if (transaction.deferredUi) { transaction.invalidDeferredUi = true;return false; }
        transaction.deferredUi = callback;return true;
      },
      isInstallingCurrent() {
        if (!pending || !active()) return false;
        try {
          // Do not invoke operation.isCurrent here: its ordinary engine check
          // intentionally rejects a not-yet-ACKed partial install. Native scalar
          // context, membership, AbortSignal and exact records fence this phase.
          return contextCurrent() && matchesInstall(section, readSource(), pending, false) || retire(section);
        }
        catch { return retire(section); }
      },
      prepareInstall(plans) {
        if (pending || !active() || section.context.editable !== true || !valid(section, operation)
          || !Array.isArray(plans) || !plans.length) return false;
        const ids = new Set(), captured = [];
        try {
          for (const plan of plans) {
            const before = section.source.records.find(entry => entry.owner === plan?.owner && entry.id === plan?.id);
            if (!before || ids.has(plan.id) || plan.before !== before.record || !plan.after
              || typeof plan.after !== 'object' || plan.after === plan.before
              || plan.after.id !== plan.before.id || typeof plan.afterVersion !== 'string') return false;
            ids.add(plan.id);
            const afterFingerprint = fingerprint(plan.after);
            if (typeof afterFingerprint !== 'string') return false;
            captured.push(Object.freeze({ owner: plan.owner, id: plan.id, before: plan.before, after: plan.after,
              afterVersion: plan.afterVersion, afterFingerprint }));
          }
          if (!valid(section, operation)) return false;
          pending = Object.freeze(captured);return true;
        } catch { return retire(section); }
      },
      acknowledgeInstall(plans) {
        if (!pending || !active()) return false;
        const batch = pending;
        try {
          if (!Array.isArray(plans) || plans.length !== batch.length || !batch.every((plan, index) => {
            const next = plans[index];
            return next?.owner === plan.owner && next.id === plan.id && next.before === plan.before
              && next.after === plan.after && next.afterVersion === plan.afterVersion;
          }) || !contextCurrent()) return retire(section);
          const source = readSource();
          if (!matchesInstall(section, source, batch, true)) return retire(section);
          // Adopt only the exact prepared successor before invoking any external
          // current callback. That callback sees legitimate own installation.
          section.source = source;pending = null;
          return valid(section, operation) || retire(section);
        } catch { return retire(section); }
      },
      hasPendingInstall: () => !!pending,
    });
  }
  function deferredRecordsCurrent(before, after) {
    // A UI transition can shrink/replace its read scope, but it cannot hide an
    // unprepared canonical successor. Main supplies the exact native ingress
    // reader when any old receipt disappears from the new presentation scope.
    for (const entry of before.records) {
      if (fingerprint(entry.record) !== entry.fingerprint) return false;
      const next = after?.records.find(value => value.owner === entry.owner && value.id === entry.id);
      if (next && !sameRecord(entry, next)) return false;
      if (native.readDeferredSourceRecord) {
        const current = native.readDeferredSourceRecord(entry.owner, entry.id);
        if (current?.record !== entry.record || current.version !== entry.version
          || fingerprint(current.record) !== entry.fingerprint) return false;
      } else if (!next) return false;
    }
    // Closing can drop the opened catalog entirely. Its absent canonical
    // targets and full Motion revision still belong to the predecessor receipt;
    // positive records alone cannot prove that those dependencies stayed exact.
    // An optional native fence reads them after the opening has retired. Without
    // it, only the unchanged, fully captured catalog can retain that authority.
    const catalog = before.interactionCatalog;
    return !catalog || (native.deferredInteractionCatalogCurrent
      ? native.deferredInteractionCatalogCurrent(catalog) === true
      : fingerprint(catalog) === fingerprint(after?.interactionCatalog));
  }
  function pinClosedMainPanel(operation, beforeContext, beforeSource, nextContext, nextSource) {
    // This is a receipt for the exact close successor, not a new capture by ID.
    // Closing may discard catalog reads, but cannot select another owner or
    // introduce records outside the acknowledged predecessor scope.
    if (!nextContext?.available || nextContext.editable !== beforeContext.editable || !nextSource
      || operation.signal?.aborted || typeof operation.acknowledgeOwnUiTransition !== 'function' || nextSource.interactionCatalog
      || nextSource.page !== beforeSource.page || nextSource.node !== beforeSource.node
      || !nextSource.records.every(entry => beforeSource.records.some(before => sameRecord(before, entry)))) return null;
    const accepted = native.mainPanelFollowUpContextCurrent
      ? native.mainPanelFollowUpContextCurrent(beforeContext, nextContext) === true
      : sameContext(beforeContext, nextContext) && sameSource(beforeSource, nextSource);
    if (!accepted || disposed || operation.signal?.aborted) return null;
    const snapshot = native.project(nextSource);
    if (!snapshot?.visible || snapshot.interactionOpen !== false || snapshot.interaction != null
      || !sameContext(nextContext, captureContext(native.getContext())) || !sameSource(nextSource, readSource())
      || !deferredRecordsCurrent(beforeSource, nextSource) || disposed || operation.signal?.aborted) return null;
    const token = `prototype-section:${instance}:${++sequence}`;
    const successor = { token, context: nextContext, source: nextSource, retired: false };
    sections.set(token, successor);
    let acceptedSuccessor = false;
    try {
      acceptedSuccessor = current(successor) && deferredRecordsCurrent(beforeSource, successor.source);
      return acceptedSuccessor ? token : null;
    } finally { if (!acceptedSuccessor) { retire(successor);sections.delete(token); } }
  }
  function finishDeferredUi(section, operation, transaction) {
    const callback = transaction.deferredUi;transaction.deferredUi = null;
    if (!callback || held || deferredRunning || disposed || !valid(section, operation)) return false;
    const source = section.source, context = section.context;
    deferredRunning = true;
    try {
      // Clear the transaction and native writer before entering this terminal.
      // Reads/captures used by publication remain available; nested commands do
      // not acquire a competing writer through the terminal callback.
      const outcome = callback();
      if (outcome !== true || outcome && typeof outcome.then === 'function' || disposed) return retire(section);
      const nextContext = captureContext(native.getContext(), false), nextSource = readSource();
      if (!nextContext || nextContext.available === true && !nextSource
        || !deferredRecordsCurrent(source, nextSource)) return retire(section);
      const contextAccepted = native.deferredUiContextCurrent
        ? native.deferredUiContextCurrent(context, nextContext) === true : sameContext(context, nextContext);
      if (!contextAccepted || disposed) return retire(section);
      // The explicit native context fence can be reentrant too. Recheck all
      // acknowledged canonical receipts after its last invocation.
      const confirmedSource = readSource();
      if (!sameContext(nextContext, captureContext(native.getContext(), false))
        || (nextSource ? !sameSource(nextSource, confirmedSource) : confirmedSource !== null)
        || !deferredRecordsCurrent(source, confirmedSource)) return retire(section);
      const transitioned = !member(section) || !sameContext(context, nextContext) || !sameSource(source, nextSource);
      if (!transitioned) {
        if (!valid(section, operation)) return false;
        if (transaction.followUp) {
          const snapshot = projection(section);
          if (!snapshot?.visible || snapshot.interactionOpen !== false || snapshot.interaction != null
            || !valid(section, operation)) return false;
          transaction.followUp.token = section.token;
        }
        return true;
      }
      // Only this accepted explicit UI terminal may retire the old opening and
      // still report its command as accepted. Old metadata never gains authority
      // over the new scope; records still matched the exact acknowledged batch.
      retire(section);
      if (operation.acknowledgeOwnUiTransition !== undefined) {
        if (typeof operation.acknowledgeOwnUiTransition !== 'function'
          || operation.acknowledgeOwnUiTransition() !== true || disposed) return false;
        // The store marker only acknowledges this accepted synchronous terminal.
        // It cannot install another canonical record or replace its UI successor.
        const acknowledgedSource = readSource();
        if (!sameContext(nextContext, captureContext(native.getContext(), false))
          || (nextSource ? !sameSource(nextSource, acknowledgedSource) : acknowledgedSource !== null)
          || !deferredRecordsCurrent(source, acknowledgedSource)) return false;
      }
      if (transaction.followUp) {
        const token = pinClosedMainPanel(operation, context, source, nextContext, nextSource);
        if (!token) return false;
        transaction.followUp.token = token;transaction.followUp.predecessor = source;
      }
      return true;
    } catch { return retire(section); }
    finally { deferredRunning = false; }
  }
  function run(section, operation, callback, followUp = null) {
    if (held || deferredRunning || chordReading || !valid(section, operation)) return false;
    const transaction = { id: `prototype-operation:${instance}:${++sequence}`, active: true,
      deferredUi: null, invalidDeferredUi: false, followUp };
    held = transaction;
    const metadata = protocol(section, operation, transaction);
    let called = false, result = false, acceptedOperation = false;
    try {
      const accepted = native.withWrite(() => {
        if (called) return retire(section);
        called = true;
        if (!transaction.active || !valid(section, operation)) return false;
        const outcome = callback(metadata);
        if (outcome && typeof outcome.then === 'function') return retire(section);
        result = outcome === true;
        if (metadata.hasPendingInstall()) return retire(section);
        if (!valid(section, operation)) return retire(section);
        return result;
      });
      if (accepted && typeof accepted.then === 'function') return retire(section);
      acceptedOperation = accepted === true && called && result && !metadata.hasPendingInstall()
        && !transaction.invalidDeferredUi && valid(section, operation);
    } catch { return retire(section); }
    finally {
      transaction.active = false;
      if (held === transaction) held = null;
      if (!acceptedOperation) transaction.deferredUi = null;
    }
    if (!acceptedOperation) { transaction.deferredUi = null;return false; }
    if (transaction.deferredUi) return finishDeferredUi(section, operation, transaction);
    if (!valid(section, operation)) return false;
    if (followUp) {
      const snapshot = projection(section);
      if (!snapshot?.visible || snapshot.interactionOpen !== false || snapshot.interaction != null
        || !valid(section, operation)) return false;
      followUp.token = section.token;
    }
    return true;
  }
  return Object.freeze({
    capture() {
      if (disposed) return null;
      let section;
      try {
        const context = captureContext(native.getContext());
        const source = context && readSource();
        if (!source) return null;
        const token = `prototype-section:${instance}:${++sequence}`;
        section = { token, context, source, retired: false };sections.set(token, section);
        if (!current(section)) { sections.delete(token);return null; }return token;
      } catch { if (section) sections.delete(section.token);return null; }
    },
    isCurrent: token => current(sections.get(token)),
    read: token => projection(sections.get(token)),
    keyboardChord(token, input) {
      const section = sections.get(token);
      if (!native.keyboardChord || held || deferredRunning || chordReading || !current(section)) return null;
      chordReading = true;
      try {
        const interaction = projection(section)?.interaction;
        if (section.context.editable !== true || interaction?.editable !== true
          || interaction.trigger?.keyboard?.visible !== true || interaction.trigger.keyboard.enabled !== true
          || !input || typeof input.key !== 'string' || typeof input.code !== 'string'
          || !Number.isSafeInteger(input.keyCode) || input.keyCode < 0) return null;
        const captured = { key: input.key, code: input.code, keyCode: input.keyCode };
        for (const field of ['repeat', 'isComposing', 'shiftKey', 'ctrlKey', 'altKey', 'metaKey']) {
          if (typeof input[field] !== 'boolean') return null;captured[field] = input[field];
        }
        if (!current(section)) return null;
        const value = native.keyboardChord(Object.freeze(captured));
        if (!value || typeof value.then === 'function' || !Array.isArray(value.keyCodes)
          || !value.keyCodes.length || value.keyCodes.length > 16
          || value.keyCodes.some(code => !Number.isSafeInteger(code) || code <= 0)
          || !['KEYBOARD', 'GAMEPAD'].includes(value.triggerDevice) || !current(section)) return null;
        const capturedChord = Object.freeze({ keyCodes: Object.freeze([...value.keyCodes]), triggerDevice: value.triggerDevice });
        return current(section) ? capturedChord : null;
      } catch { retire(section);return null; }
      finally { chordReading = false; }
    },
    execute(token, command, operation) {
      const section = sections.get(token);
      if (held || deferredRunning || chordReading || !valid(section, operation)) return false;
      let captured;
      try { const snapshot = projection(section);captured = snapshot && captureCommand(command, snapshot, section.context); }
      catch { return retire(section); }
      if (!captured || !valid(section, operation)) return false;
      return run(section, operation, metadata => {
        // The write scheduler may invoke callbacks after synchronous native
        // capability changes. Re-project at that boundary as well.
        const latest = projection(section);
        if (!latest || !captureCommand(captured, latest, section.context)) return false;
        return native.executeNative(section.source, captured, metadata, operation);
      });
    },
    closeTransient(token, operation) {
      const section = sections.get(token);
      return run(section, operation, metadata => native.closeTransient(section.source, metadata, operation));
    },
    closeTransientForFollowUp(token, operation) {
      const section = sections.get(token), followUp = { token: null, predecessor: null };
      const accepted = run(section, operation, metadata => native.closeTransient(section.source, metadata, operation), followUp);
      if (accepted && followUp.token && !held && !deferredRunning && !chordReading) {
        deferredRunning = true;
        try {
          const successor = sections.get(followUp.token);
          if (current(successor) && !operation.signal?.aborted
            && (!followUp.predecessor || deferredRecordsCurrent(followUp.predecessor, successor.source))
            && current(successor)) return followUp.token;
        } catch { /* A failed final handoff read never leaves a successor live. */ }
        finally { deferredRunning = false; }
      }
      if (followUp.token && followUp.token !== token) {
        const successor = sections.get(followUp.token);retire(successor);sections.delete(followUp.token);
      }
      return null;
    },
    layout(token) {
      const section = sections.get(token);
      if (!current(section)) return;
      try { native.layout(section.source);current(section); } catch { retire(section); }
    },
    release(token) { const section = sections.get(token);retire(section);sections.delete(token); },
    interaction: () => held?.active ? held.id : null,
    dispose() { disposed = true;for (const section of sections.values()) retire(section);sections.clear();if (held) held.active = false; },
  });
}
