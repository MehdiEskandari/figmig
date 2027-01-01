import { createPrototypeInlinePreviewNativeAdapter } from './prototype-inline-preview-native-adapter.js';
import { readPrototypeInlinePreviewPresentation } from './prototype-inline-preview-presentation.js';
import { PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM, prototypeInlinePreviewCommandMessage, prototypeInlinePreviewNonceFromHref } from './prototype-inline-preview-protocol.js';

/** Actual Inline command boundary. Sources, iframe windows and effect receipts
 * remain private; React receives only the adapter's scalar view/token protocol.
 * postMessage/window.open acceptance describes dispatch, never child paint or
 * successful browser navigation. Retry/Close require the actual native state
 * transition and its exact successor before an effect can be acknowledged. */
export function createPrototypeInlinePreviewRuntime(ports) {
  const sources = new WeakSet(), receipts = new WeakMap();
  let writing = null, disposed = false;
  const safe = (read, fallback = false) => { try { return read(); } catch { return fallback; } };
  const current = source => !disposed && sources.has(source) && safe(() => ports.current(source) === true);
  const scopeCurrent = source => !disposed && sources.has(source) && safe(() => ports.scopeCurrent(source) === true);
  const commandCurrent = (source, command) => current(source)
    && safe(() => ports.commandCurrent(source, command) === true);
  function capture() {
    if (disposed) return null;
    const source = safe(() => ports.capture(), null);
    if (!source || typeof source !== 'object') return null;
    sources.add(source);
    return current(source) ? source : null;
  }
  function run(source, command, operation) {
    if (writing || !commandCurrent(source, command) || operation.signal.aborted || !operation.isCurrent()) return null;
    const invocation = Object.freeze({ source, command, operation, id: operation.invocationId });
    writing = invocation;
    let effect = 'dispatched';
    try {
      if (['previous', 'next', 'restart'].includes(command.kind)) {
        const message = prototypeInlinePreviewCommandMessage(source.session?.nodeId, source.session?.nonce, command.kind);
        const frameWindow = source.frameWindow, send = source.postMessage;
        if (!message || typeof send !== 'function' || frameWindow?.postMessage !== send || !current(source)) return null;
        send.call(frameWindow, message, source.origin);
      } else if (command.kind === 'present') {
        const open = source.windowOpen;
        if (!source.session?.presentHref || typeof open !== 'function' || source.windowRef.open !== open || !current(source)) return null;
        // Invoke in the initiating event stack, including noopener's legitimate
        // null return. This records invocation, not a fabricated opened window.
        open.call(source.windowRef, source.session.presentHref, '_blank', 'noopener');
      } else if (command.kind === 'retry') {
        if (ports.retry(source) !== true) return null;
      } else if (command.kind === 'close') {
        if (ports.close(source) !== true) return null;
        effect = 'completed';
      } else return null;
      if (!scopeCurrent(source) || operation.signal.aborted || writing !== invocation) return null;
      const successor = capture();
      if (!successor || !safe(() => ports.sameScope(source, successor) === true)) return null;
      if (command.kind === 'retry') {
        const target = successor.session ? new URL(successor.session.previewHref) : null;
        if (!successor.session || successor.session === source.session
          || successor.session.nodeId !== source.session.nodeId || successor.session.pageId !== source.session.pageId
          || !successor.session.nonce || successor.session.nonce === source.session.nonce
          || successor.load.phase !== 'loading'
          || target.origin !== source.origin || target.searchParams.get('prototype-flow-session') !== successor.session.nodeId
          || target.searchParams.get('prototype-flow-session-mode') !== 'preview'
          || target.searchParams.getAll(PROTOTYPE_INLINE_PREVIEW_NONCE_PARAM).length !== 1
          || prototypeInlinePreviewNonceFromHref(successor.session.previewHref) !== successor.session.nonce) return null;
      } else if (command.kind === 'close') {
        if (successor.session !== null || successor.load.phase !== 'idle') return null;
      } else if (successor.session !== source.session || successor.load !== source.load
        || successor.navigation !== source.navigation || !current(source)) return null;
      const receipt = Object.freeze({});
      receipts.set(receipt, Object.freeze({ invocation, successor, effect }));
      return receipt;
    } catch (error) {
      safe(() => ports.report?.(error));
      return null;
    } finally {
      // A registered receipt keeps only this exact synchronous invocation until
      // acknowledge; failed/foreign attempts cannot occupy the writer later.
      if (writing === invocation && (!scopeCurrent(source) || operation.signal.aborted)) writing = null;
    }
  }
  const engine = createPrototypeInlinePreviewNativeAdapter({
    getContext: ports.getContext,
    readSource: capture,
    sourceCurrent: current,
    project: source => readPrototypeInlinePreviewPresentation(source.presentation),
    captureSource: (source, command) => commandCurrent(source, command) ? source : null,
    captureCurrent: (before, captured) => before === captured && current(before),
    run,
    acknowledge(source, command, receipt, invocationId) {
      const proof = receipts.get(receipt), invocation = proof?.invocation;
      if (!proof || writing !== invocation || invocation.source !== source || invocation.id !== invocationId
        || JSON.stringify(invocation.command) !== JSON.stringify(command) || !scopeCurrent(source)
        || !current(proof.successor) || !safe(() => ports.sameScope(source, proof.successor) === true)) return null;
      writing = null;
      return Object.freeze({ effect: proof.effect, successor: proof.successor });
    },
    successorCurrent(before, after, command, receipt) {
      const proof = receipts.get(receipt);
      return !!proof && proof.invocation.source === before && proof.successor === after
        && JSON.stringify(proof.invocation.command) === JSON.stringify(command)
        && scopeCurrent(before) && current(after) && safe(() => ports.sameScope(before, after) === true);
    },
    successorContextCurrent: (before, after) => JSON.stringify(before) === JSON.stringify(after),
    writingCurrent(source, command, invocationId) {
      return !!writing && writing.source === source && writing.id === invocationId
        && JSON.stringify(writing.command) === JSON.stringify(command)
        && !writing.operation.signal.aborted && scopeCurrent(source);
    },
    writingContextCurrent: (before, after) => JSON.stringify(before) === JSON.stringify(after),
    release(source, command) {
      if (writing?.source === source && JSON.stringify(writing.command) === JSON.stringify(command)) writing = null;
    },
    onCancel() { writing = null; },
  });
  return Object.freeze({ ...engine, dispose() { if (disposed) return;disposed = true;writing = null;engine.dispose(); } });
}
