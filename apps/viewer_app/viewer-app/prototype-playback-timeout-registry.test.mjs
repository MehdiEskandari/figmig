import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createPrototypePlaybackTimeoutRegistry,
} from './prototype-playback-timeout-registry.js';

function fakeClock() {
  let nextHandle = 1;
  const callbacks = new Map();
  return {
    setTimeout(callback) {
      const handle = nextHandle;
      nextHandle += 1;
      callbacks.set(handle, callback);
      return handle;
    },
    clearTimeout(handle) {
      callbacks.delete(handle);
    },
    flush() {
      const pending = [...callbacks.entries()];
      callbacks.clear();
      for (const [, callback] of pending) {
        callback();
      }
    },
    get pendingCount() {
      return callbacks.size;
    },
  };
}

test('Restart retires the prior Videos AFTER_TIMEOUT and schedules the fresh frame once', () => {
  const clock = fakeClock();
  const registry = createPrototypePlaybackTimeoutRegistry(clock);
  const mutations = [];

  registry.schedule(() => {
    mutations.push('stale-swap');
  }, 100);
  assert.equal(registry.size, 1);

  // Restart uses this same clear operation before resetting runtime state and
  // publishing the starting frame.
  registry.clear();
  registry.schedule(() => {
    mutations.push('fresh-swap');
  }, 100);

  assert.equal(registry.size, 1);
  assert.equal(clock.pendingCount, 1);
  clock.flush();
  assert.deepEqual(mutations, ['fresh-swap']);
  assert.equal(registry.size, 0);
});
