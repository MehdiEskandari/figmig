/** Native request lifetime. No document record, render payload or controller is
 * copied into a presentation store. A retired capture cannot become current
 * again, even if the same file/selection is revisited. */
export function createCapturedExportOperation(readContext, { signal } = {}) {
  if (typeof readContext !== 'function') throw new TypeError('Export context reader required');
  const captured = { ...readContext() }, abort = new AbortController();
  let retired = false;
  const cancel = () => {
    if (retired) return;
    retired = true;
    signal?.removeEventListener('abort', cancel);
    abort.abort(new DOMException('Export cancelled.', 'AbortError'));
  };
  if (signal?.aborted || captured.available === false) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  return Object.freeze({
    signal: abort.signal,
    isCurrent() {
      if (retired || signal?.aborted) { cancel(); return false; }
      try {
        const current = readContext();
        if (current?.available === false || Object.keys(current || {}).length !== Object.keys(captured).length
          || Object.keys(captured).some(key => !Object.is(current?.[key], captured[key]))) cancel();
      } catch (_error) { cancel(); }
      return !retired;
    },
    cancel,
    dispose: cancel,
  });
}

/** Optional for existing non-Inspector callers; captured callers fail closed. */
export function exportOperationIsCurrent(operation) {
  if (!operation) return true;
  if (operation.signal?.aborted || typeof operation.isCurrent !== 'function') return false;
  try { return operation.isCurrent() === true && !operation.signal?.aborted; }
  catch (_error) { return false; }
}

export function assertExportOperationCurrent(operation) {
  if (!exportOperationIsCurrent(operation)) throw new DOMException('Export cancelled.', 'AbortError');
}

export function waitForExportTurn(milliseconds, operation) {
  assertExportOperationCurrent(operation);
  return new Promise((resolve, reject) => {
    const signal = operation?.signal;
    let timer;
    const finish = (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', aborted);
      if (error) reject(error); else resolve();
    };
    const aborted = () => finish(new DOMException('Export cancelled.', 'AbortError'));
    signal?.addEventListener('abort', aborted, { once: true });
    timer = setTimeout(() => {
      try { assertExportOperationCurrent(operation); finish(); }
      catch (error) { finish(error); }
    }, milliseconds);
    if (signal?.aborted) aborted();
  });
}
