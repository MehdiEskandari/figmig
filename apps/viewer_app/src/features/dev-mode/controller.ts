import type { StoreApi } from 'zustand/vanilla';
import { devModeStore, type DevModeState } from './store';
import type { DevModeEngine, DevModeSnapshot } from './types';

export type DevModeSlot = 'inspector' | 'ready';
const elementFor = (event: Event): Element | null => {
  const candidate = event.composedPath?.()[0] || event.target;
  return candidate && (candidate as Node).nodeType === 1 ? candidate as Element : null;
};
/** Retained roots/listeners survive native reconnects. DOM references are local
 * event ownership only, never captured node/source authority or Zustand state. */
export function createDevModeReactController(store: StoreApi<DevModeState> = devModeStore) {
  const roots = new Map<DevModeSlot, HTMLElement>(), documents = new Map<Document, () => void>();
  const owned = (element: Element) => [...roots.values()].some(root => root.isConnected && root.contains(element));
  function attach(doc: Document) {
    if (documents.has(doc)) return;
    const pointer = (event: PointerEvent) => { const element = elementFor(event);if (element && !owned(element)) store.getState().beforeTransition(); };
    const key = (event: KeyboardEvent) => {
      const element = elementFor(event);
      if (event.isComposing || event.keyCode === 229 || event.key !== 'Escape' || !element || !owned(element)) return;
      store.getState().cancel();event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.();
    };
    const blur = () => store.getState().cancel();
    doc.addEventListener('pointerdown', pointer, true);doc.addEventListener('keydown', key, true);doc.defaultView?.addEventListener('blur', blur);
    documents.set(doc, () => { doc.removeEventListener('pointerdown', pointer, true);doc.removeEventListener('keydown', key, true);doc.defaultView?.removeEventListener('blur', blur); });
  }
  function prune() {
    const current = new Set([...roots.values()].map(root => root.ownerDocument));
    for (const [doc, cleanup] of documents) if (!current.has(doc)) { cleanup();documents.delete(doc); }
  }
  return Object.freeze({
    store,
    install: (engine: DevModeEngine) => store.getState().install(engine),
    publish: (snapshot?: DevModeSnapshot | null) => store.getState().publish(snapshot),
    render(slot: DevModeSlot, container: HTMLElement) {
      roots.set(slot, container);attach(container.ownerDocument);prune();
      return () => { if (roots.get(slot) !== container) return;roots.delete(slot);store.getState().cancel();prune(); };
    },
    cancel: () => store.getState().cancel(),
    beforeTransition: () => store.getState().beforeTransition(),
    disconnect: () => store.getState().disconnect(),
    dispose() { for (const cleanup of documents.values()) cleanup();documents.clear();roots.clear();store.getState().disconnect(); },
  });
}
export type DevModeReactController = ReturnType<typeof createDevModeReactController>;
export const devModeReactController = createDevModeReactController();
