import { copyPrototypePlayerSnapshot } from './prototype-player-presentation.js';
import { capturePlayerHrefIntent } from './prototype-player-href-intent.js';
export { capturePlayerHrefIntent } from './prototype-player-href-intent.js';

const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const denied = reason => Object.freeze({ status: 'rejected', reason });
const simpleKinds = new Set(['back', 'restart', 'open-share', 'prepare-offline', 'copy-link', 'open-editor', 'exit']);
const accessibilityKeys = new Set(['screenReaders', 'underlineLinks', 'simplifyActionsFocus', 'enhancedContrast',
  'ignoreTextFieldShortcuts', 'rotateLayersShortcut', 'autoFollowSpotlight']);
const nonempty = value => typeof value === 'string' && value.length > 0;
const exactKeys = (value, keys) => Object.keys(value).sort().join('|') === keys.sort().join('|');

export function capturePlayerCommand(value) {
  if (!object(value) || typeof value.kind !== 'string') return null;
  let command = null;
  if (simpleKinds.has(value.kind)) command = { kind: value.kind };
  else if (value.kind === 'adjacent' && [-1, 1].includes(value.offset)) command = { kind: value.kind, offset: value.offset };
  else if (value.kind === 'start-flow' && [value.entryKey, value.nodeId, value.catalogKey].every(nonempty)) {
    command = { kind: value.kind, entryKey: value.entryKey, nodeId: value.nodeId, catalogKey: value.catalogKey };
  } else if (value.kind === 'set-scale' && ['fit', 'fill', 'actual', 'width', 'responsive'].includes(value.mode)
    && typeof value.showStatus === 'boolean') command = { kind: value.kind, mode: value.mode, showStatus: value.showStatus };
  else if (value.kind === 'set-content-scaling' && ['fixed', 'responsive'].includes(value.mode)) command = { kind: value.kind, mode: value.mode };
  else if (value.kind === 'set-device-frame' && typeof value.shown === 'boolean') command = { kind: value.kind, shown: value.shown };
  else if (value.kind === 'set-ui-hidden' && typeof value.hidden === 'boolean') command = { kind: value.kind, hidden: value.hidden };
  else if (value.kind === 'set-policy' && ['shortcuts', 'hints'].includes(value.option)
    && typeof value.enabled === 'boolean') command = { kind: value.kind, option: value.option, enabled: value.enabled };
  else if (value.kind === 'set-accessibility' && accessibilityKeys.has(value.option)
    && typeof value.enabled === 'boolean') command = { kind: value.kind, option: value.option, enabled: value.enabled };
  else if (value.kind === 'activate-semantic' && [value.entryKey, value.semanticKey].every(nonempty)) {
    command = { kind: value.kind, entryKey: value.entryKey, semanticKey: value.semanticKey };
  } else if (value.kind === 'set-comments' && typeof value.open === 'boolean') command = { kind: value.kind, open: value.open };
  else if (value.kind === 'fullscreen' && typeof value.enabled === 'boolean') command = { kind: value.kind, enabled: value.enabled };
  else if (value.kind === 'set-offline' && typeof value.available === 'boolean') command = { kind: value.kind, available: value.available };
  else if (value.kind === 'cancel-offline' && nonempty(value.requestKey)) command = { kind: value.kind, requestKey: value.requestKey };
  return command && exactKeys(value, Object.keys(command)) ? Object.freeze(command) : null;
}

export function playerCommandAllowed(snapshot, command) {
  if (snapshot?.context?.available !== true || snapshot.visible !== true) return false;
  if (command.kind === 'adjacent') return command.offset < 0 ? snapshot.navigation.previousEnabled : snapshot.navigation.nextEnabled;
  if (command.kind === 'restart') return snapshot.navigation.restartEnabled;
  if (command.kind === 'exit') return snapshot.navigation.exitEnabled;
  if (command.kind === 'open-share') return snapshot.shared.shareAvailable;
  if (command.kind === 'set-comments') return snapshot.shared.commentsAvailable;
  if (command.kind === 'fullscreen') return snapshot.fullscreen.available;
  if (command.kind === 'prepare-offline') return snapshot.offline.available && ['idle', 'error'].includes(snapshot.offline.phase);
  if (command.kind === 'set-offline') return snapshot.offline.available
    && (command.available ? ['idle', 'error'].includes(snapshot.offline.phase) : ['preparing', 'ready'].includes(snapshot.offline.phase));
  if (command.kind === 'cancel-offline') return snapshot.offline.requestKey === command.requestKey
    && ['preparing', 'error'].includes(snapshot.offline.phase);
  if (command.kind === 'set-device-frame') return snapshot.device.frameAvailable;
  if (command.kind === 'start-flow') return snapshot.flows.available && snapshot.flows.catalogKey === command.catalogKey
    && snapshot.flows.entries.some(entry => entry.key === command.entryKey && entry.nodeId === command.nodeId);
  if (command.kind === 'activate-semantic') {
    const contains = entry => !!entry && ((entry.key === command.entryKey && ['hyperlink', 'interaction'].includes(entry.kind)) || entry.children.some(contains));
    return snapshot.accessibility.enabled && snapshot.accessibility.semanticKey === command.semanticKey && contains(snapshot.accessibility.tree);
  }
  return true; // Remaining policy/runtime capabilities are revalidated by the mandatory native capture port.
}

function playerHrefDeclared(snapshot, intent) {
  if (snapshot?.context?.available !== true || snapshot.visible !== true) return false;
  if (intent.kind === 'files') return snapshot.header.filesHref === intent.href;
  const contains = node => node.kind !== 'text' && ((node.kind === 'a' && node.key === intent.entryKey && node.href === intent.href)
    || node.children.some(contains));
  return snapshot.flows.description.some(contains);
}

function contextCopy(value) {
  if (!object(value) || !nonempty(value.scopeKey) || typeof value.available !== 'boolean') return null;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (!(item === null || ['string', 'boolean'].includes(typeof item) || (typeof item === 'number' && Number.isFinite(item)))) return null;
    result[key] = item;
  }
  return Object.freeze(result);
}
const sameContext = (before, after) => !!before && !!after && exactKeys(before, Object.keys(after))
  && Object.keys(before).every(key => Object.is(before[key], after[key]));

/**
 * Private authority policy, not a live main binding. All source records/Window references stay in
 * these closure maps. Main must implement canonical sourceCurrent/captureCurrent and register
 * actual completion receipts. A boolean run result never acknowledges an effect.
 *
 * Required ports: getContext, readSource, sourceCurrent, project, captureSource,
 * captureCurrent(observed,captured,command), run(source,command,operation),
 * acknowledge(source,command,receipt,invocationId)->{effect,successor?:source}|null.
 * Own successor additionally requires successorCurrent(before,after,command,receipt) and
 * successorContextCurrent(beforeContext,afterContext,command,receipt), with exact native proofs.
 */
export function createPlayerNativeAuthority(ports, { copySnapshot, captureCommand, commandAllowed, prefix,
  captureNavigation = null, navigationDeclared = null }) {
  const views = new Map(), tokens = new Map(), usedReceipts = new WeakSet();
  let epoch = 0, sequence = 0, disposed = false, writer = null, notifyPending = false;
  const safely = (callback, fallback = null) => { try { return callback(); } catch { return fallback; } };
  const context = () => safely(() => contextCopy(ports.getContext()));
  const sourceCurrent = source => safely(() => ports.sourceCurrent(source) === true, false);
  const alive = stamp => !disposed && stamp === epoch;
  const viewCurrent = view => {
    const member = views.get(view);
    return !!member && alive(member.epoch) && sameContext(member.context, context()) && sourceCurrent(member.source)
      && alive(member.epoch) && views.get(view) === member && sameContext(member.context, context())
      && alive(member.epoch) && views.get(view) === member;
  };
  const mint = (source, capturedContext, stamp) => {
    if (!alive(stamp) || !sameContext(capturedContext, context()) || !sourceCurrent(source)) return null;
    const snapshot = safely(() => copySnapshot(ports.project(source)));
    if (!snapshot || !alive(stamp) || !sameContext(capturedContext, context()) || !sourceCurrent(source)) return null;
    if (!alive(stamp) || !sameContext(capturedContext, context()) || !alive(stamp)) return null;
    const view = Object.freeze({ id: `${prefix}-view-${++sequence}` });
    views.set(view, { source, context: capturedContext, epoch: stamp, snapshot });
    return Object.freeze({ snapshot, view });
  };
  const read = () => {
    if (disposed) return null;
    const stamp = epoch, capturedContext = context();
    if (!capturedContext) return null;
    const source = safely(() => ports.readSource());
    if (!object(source)) return null;
    return mint(source, capturedContext, stamp);
  };
  const navigationCurrent = (view, value) => {
    const intent = captureNavigation(value), member = views.get(view);
    if (!intent || !member || !alive(member.epoch) || member.context.available !== true
      || !navigationDeclared(member.snapshot, intent) || typeof ports.navigationCurrent !== 'function') return false;
    const observedContext = context();
    if (!observedContext || observedContext.available !== true
      || !exactKeys(member.context, Object.keys(observedContext))) return false;
    const stable = () => alive(member.epoch) && views.get(view) === member && sameContext(observedContext, context())
      && alive(member.epoch) && views.get(view) === member;
    const nativeCurrent = () => safely(() => ports.navigationCurrent(member.source, intent, member.context, observedContext) === true, false);
    // A separate native opening/actor/access/sanitized-owner proof may survive frame/record
    // observations. This never renews ordinary current(), captures a source, or adopts a view.
    return stable() && nativeCurrent() && stable() && nativeCurrent() && stable();
  };
  const capture = (view, value) => {
    const command = captureCommand(value), member = views.get(view);
    if (!command || !member || !viewCurrent(view) || !commandAllowed(member.snapshot, command)) return null;
    const stamp = epoch;
    const source = safely(() => ports.captureSource(member.source, command));
    if (!object(source) || !alive(stamp) || !viewCurrent(view) || !sourceCurrent(source)
      || safely(() => ports.captureCurrent(member.source, source, command) === true, false) !== true
      || !alive(stamp) || !viewCurrent(view)) return null;
    const token = Object.freeze({ id: `${prefix}-command-${++sequence}` });
    tokens.set(token, { source, context: member.context, epoch: stamp, command, consumed: false, released: false });
    return token;
  };
  const tokenCurrent = token => {
    const member = tokens.get(token);
    if (member && member === writer && member.consumed && !member.released && alive(member.epoch)) {
      const currentContext = context();
      return safely(() => ports.writingCurrent(member.source, member.command, member.invocationId) === true, false) === true
        && safely(() => ports.writingContextCurrent(member.context, currentContext, member.command, member.invocationId) === true, false) === true
        && alive(member.epoch) && tokens.get(token) === member && writer === member && !member.released
        && sameContext(currentContext, context()) && alive(member.epoch) && writer === member;
    }
    return !!member && !member.consumed && !member.released && alive(member.epoch)
      && sameContext(member.context, context()) && sourceCurrent(member.source)
      && alive(member.epoch) && tokens.get(token) === member && !member.consumed && !member.released
      && sameContext(member.context, context()) && alive(member.epoch) && tokens.get(token) === member;
  };
  const releaseMember = (token, member) => {
    if (!member || member.released) return;
    member.released = true; tokens.delete(token);
    if (writer === member) member.releasePending = true;
    else safely(() => ports.release?.(member.source, member.command));
  };
  const operationCurrent = operation => object(operation) && operation.signal?.aborted !== true
    && safely(() => operation.isCurrent() === true, false) === true;
  const execute = (token, value, operation) => {
    const member = tokens.get(token), command = captureCommand(value);
    if (!member || member.consumed || member.released) return denied('stale');
    // Every terminal consumes once, including a malformed/mismatched attempted command.
    const current = tokenCurrent(token); member.consumed = true;
    if (!command || JSON.stringify(command) !== JSON.stringify(member.command)) return denied('invalid');
    if (!current || !operationCurrent(operation)) return denied('stale');
    if (writer) return denied('busy');
    const invocationId = `${prefix}-invocation-${++sequence}`;
    member.invocationId = invocationId;
    writer = member;
    const stamp = epoch;
    const heldCurrent = () => alive(stamp) && writer === member && !member.released && operationCurrent(operation);
    const nativeOperation = Object.freeze({ signal: operation.signal, isCurrent: () => heldCurrent()
      && ((sameContext(member.context, context()) && sourceCurrent(member.source)
        && sameContext(member.context, context())) || tokenCurrent(token)) && heldCurrent(), invocationId });
    const finish = receipt => {
      if (!heldCurrent()) return denied('cancelled');
      if (!object(receipt) || usedReceipts.has(receipt)) return denied('native');
      const completion = safely(() => ports.acknowledge(member.source, member.command, receipt, invocationId));
      if (!heldCurrent() || !object(completion) || !['completed', 'dispatched', 'noop'].includes(completion.effect)) return denied('native');
      const nextContext = context();
      let successor = null;
      if (completion.successor != null) {
        if (!object(completion.successor)
          || safely(() => ports.successorCurrent(member.source, completion.successor, member.command, receipt) === true, false) !== true
          || safely(() => ports.successorContextCurrent(member.context, nextContext, member.command, receipt) === true, false) !== true
          || !heldCurrent() || !sameContext(nextContext, context())) return denied('native');
        const projected = mint(completion.successor, nextContext, stamp);
        if (!projected || !heldCurrent() || !viewCurrent(projected.view)
          || safely(() => ports.successorCurrent(member.source, completion.successor, member.command, receipt) === true, false) !== true
          || !viewCurrent(projected.view) || !heldCurrent()) {
          if (projected) views.delete(projected.view);
          return denied('native');
        }
        successor = projected.view;
      } else if (!sameContext(member.context, nextContext) || !sourceCurrent(member.source) || !heldCurrent()
        || !sameContext(member.context, context()) || !heldCurrent()) return denied('native');
      usedReceipts.add(receipt);
      return Object.freeze({ status: 'accepted', effect: completion.effect, successor });
    };
    const unwind = () => {
      if (writer === member) writer = null;
      if (member.releasePending) { member.releasePending = false; safely(() => ports.release?.(member.source, member.command)); }
      if (notifyPending && !writer) { notifyPending = false; safely(() => ports.onCancel?.()); }
    };
    // Intentionally invoke before any Promise/await so browser user activation is preserved.
    let result;
    try { result = ports.run(member.source, member.command, nativeOperation); }
    catch { unwind(); return denied('native'); }
    if (result && typeof result.then === 'function') {
      return Promise.resolve(result).then(finish, () => denied('native')).finally(unwind);
    }
    try { return finish(result); } finally { unwind(); }
  };
  const cancel = () => {
    epoch += 1; views.clear();
    for (const [token, member] of tokens) releaseMember(token, member);
    if (writer) notifyPending = true; else safely(() => ports.onCancel?.());
  };
  return Object.freeze({ read, current: viewCurrent, capture, tokenCurrent, execute,
    release: token => releaseMember(token, tokens.get(token)), releaseView: view => { views.delete(view); },
    ...(captureNavigation && navigationDeclared ? { navigationCurrent } : {}),
    cancel, dispose: () => { if (!disposed) { disposed = true; cancel(); } } });
}

export function createPrototypePlayerNativeAdapter(ports) {
  return createPlayerNativeAuthority(ports, { copySnapshot: copyPrototypePlayerSnapshot,
    captureCommand: capturePlayerCommand, commandAllowed: playerCommandAllowed, prefix: 'player',
    captureNavigation: capturePlayerHrefIntent, navigationDeclared: playerHrefDeclared });
}
