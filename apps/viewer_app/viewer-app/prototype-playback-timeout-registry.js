export function createPrototypePlaybackTimeoutRegistry({
  setTimeout,
  clearTimeout,
} = {}) {
  if (typeof setTimeout !== 'function' || typeof clearTimeout !== 'function') {
    throw new TypeError('Prototype playback timeout registry requires timer functions');
  }

  const handles = new Set();

  return {
    clear() {
      for (const handle of handles) {
        clearTimeout(handle);
      }
      handles.clear();
    },

    schedule(callback, delay = 0) {
      let handle = null;
      handle = setTimeout(() => {
        handles.delete(handle);
        callback();
      }, Math.max(Number(delay) || 0, 0));
      handles.add(handle);
      return handle;
    },

    get size() {
      return handles.size;
    },
  };
}
