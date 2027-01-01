import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

// Realtime fixtures execute their native receivers against the actual Zustand
// disclosure owner. UI disclosure must survive a peer document update; keeping
// an unused state.expanded Set in a native stub would no longer test that owner.
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../src/features/layers/store.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const { createLayersStore } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

export function createLayersDisclosureHarness(pageId, ids = []) {
  const store = createLayersStore();
  const context = { scopeKey: 'realtime-fixture:receiver', pageId, active: false, query: '' };
  store.getState().connect({
    context: () => context,
    tree() { assert.fail('Disclosure preservation must not rebuild the Layers tree'); },
    selection() { assert.fail('Disclosure preservation must not acquire document selection'); },
    run() { assert.fail('Disclosure observation must not mutate document state'); },
    dragIds: () => [], resolveDrop: () => null, persistDisclosure() {}, treePublished() {}, focusCanvas() {},
  });
  store.getState().changeDisclosure({ pageId, replace: ids });
  return {
    store,
    replace(nextIds) { store.getState().changeDisclosure({ pageId, replace: nextIds }); },
    snapshot() { return [...(store.getState().serializeDisclosure().find(([id]) => id === pageId)?.[1] || [])]; },
  };
}
