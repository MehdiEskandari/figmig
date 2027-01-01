let loadPromise = null;
let loadState = null;

function isLoaded() {
  const Y = window.Y;
  return !!(Y && Y.Doc && Y.encodeStateAsUpdateV2 && Y.applyUpdateV2);
}

async function ensureLoaded(options = {}) {
  if (isLoaded()) {
    loadState = true;
    return window.Y;
  }
  if (loadPromise) {
    const pending = await loadPromise;
    if (pending || options.afterPendingFailure === true) return pending;
    // The browser can emit `online` while the bootstrap import that began
    // offline is still rejecting. Retry once after that doomed promise has
    // settled instead of returning its null result to the reconnect path.
    return ensureLoaded({ ...options, afterPendingFailure: true });
  }

  const reason = String(options.reason || 'bootstrap');
  loadState = null;
  loadPromise = import('yjs')
    .then((Y) => {
      window.Y = Y;
      loadState = true;
      window.dispatchEvent(new CustomEvent('yjs:ready', {
        detail: { loaded: true, reason },
      }));
      return Y;
    })
    .catch((err) => {
      loadState = false;
      console.warn('viewer: yjs module load failed', err);
      window.dispatchEvent(new CustomEvent('yjs:ready', {
        detail: { loaded: false, reason },
      }));
      return null;
    })
    .finally(() => {
      loadPromise = null;
    });
  return loadPromise;
}

window.FigmaYjsLoader = {
  ensureLoaded,
  isLoaded,
  state: () => loadState,
};
void ensureLoaded({ reason: 'bootstrap' });
