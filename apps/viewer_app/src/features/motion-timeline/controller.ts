import type { StoreApi } from 'zustand/vanilla';
import { motionTimelineStore, type MotionTimelineState } from './store';
import type { MotionProperty, MotionSlot, MotionTimelineEngine, MotionTimelineSnapshot, MotionUiCommand } from './types';

const properties = new Set<MotionProperty>(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius', 'fill', 'strokePaint', 'strokeWeight', 'dropShadow']);
const numeric = new Set(['x', 'y', 'scaleX', 'scaleY', 'rotation', 'width', 'height', 'opacity', 'cornerRadius']);
const sourceElement = (event: Event): Element | null => {
  const target = event.composedPath?.()[0] || event.target;
  return target && (target as Node).nodeType === 1 ? target as Element : null;
};

/** Read only the initiating row/panel's actual input string. DOM references
 * stay inside this controller and never become source authority or store data. */
export function motionCommandForElement(element: Element, root: HTMLElement): MotionUiCommand | null {
  const button = element.closest('[data-motion-keyframe], [data-motion-add-animation], [data-motion-play], [data-motion-loop], [data-motion-auto], [data-motion-collapse]');
  if (!button || !root.contains(button)) return null;
  if (button.hasAttribute('data-motion-keyframe')) {
    const property = button.getAttribute('data-motion-keyframe') as MotionProperty;
    if (!properties.has(property)) return null;
    if (!numeric.has(property)) return { kind: 'keyframe', property };
    const row = button.closest('.motion-inspector-field');
    const inputs = row ? Array.from(row.querySelectorAll<HTMLInputElement>('[data-motion-field]')) : [];
    const candidate = inputs[0];
    const input = inputs.length === 1 && candidate?.getAttribute('data-motion-field') === property ? candidate : null;
    return input?.isConnected ? { kind: 'keyframe', property, value: input.value } : null;
  }
  if (button.hasAttribute('data-motion-add-animation')) {
    const inputs = Array.from(root.querySelectorAll<HTMLInputElement>('[data-motion-field="x"]'));
    const input = inputs[0];
    return inputs.length === 1 && input?.isConnected ? { kind: 'add-animation', value: input.value } : null;
  }
  for (const kind of ['play', 'loop', 'auto', 'collapse'] as const) if (button.hasAttribute(`data-motion-${kind}`)) return { kind };
  return null;
}

/** Shared retained-slot event boundary. No React clock/RAF, native state writes,
 * history, inferred source handoff, or persistent document records live here. */
export function createMotionTimelineReactController(store: StoreApi<MotionTimelineState> = motionTimelineStore) {
  const roots = new Map<MotionSlot, HTMLElement>();
  const documents = new Map<Document, () => void>();
  let blockedClick: { document: Document; target: Element } | null = null;
  function owned(element: Element) {
    return [...roots.values()].find(root => root.isConnected && root.contains(element)) || null;
  }
  function activeInput(element: Element) {
    const input = element.closest<HTMLInputElement>('[data-motion-field], [data-motion-current], [data-motion-duration]');
    if (!input || !owned(input)) return false;
    const key = input.hasAttribute('data-motion-current') ? 'currentTime'
      : input.hasAttribute('data-motion-duration') ? 'duration' : input.getAttribute('data-motion-field');
    return !!key && Object.prototype.hasOwnProperty.call(store.getState().fields, key);
  }
  function stop(event: Event) { event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.(); }
  function composeFence(event: Event, element: Element) {
    const root = owned(element);
    if (!store.getState().composing() || activeInput(element)) return false;
    const command = root && motionCommandForElement(element, root);
    if (command) {
      const receipt = store.getState().beginCommand(command);
      if (receipt) store.getState().command(command, receipt);
    } else store.getState().beforeTransition();
    blockedClick = { document: element.ownerDocument, target: element };
    stop(event);return true;
  }
  function attach(doc: Document) {
    if (documents.has(doc)) return;
    const win = doc.defaultView;
    const pointer = (event: PointerEvent) => {
      const element = sourceElement(event);if (!element) return;
      blockedClick = null;
      if (composeFence(event, element)) return;
      // Owned ordinary pointerdown keeps the original value available to its
      // button gesture before browser blur formats a native successor.
      if (owned(element)) return;
      if (!store.getState().beforeTransition()) {
        blockedClick = { document: doc, target: element };stop(event);
      }
    };
    const click = (event: MouseEvent) => {
      const element = sourceElement(event);if (!element) return;
      const blocked = blockedClick;
      if (blocked?.document === doc && (blocked.target === element || blocked.target.contains(element) || element.contains(blocked.target))) {
        blockedClick = null;stop(event);return;
      }
      composeFence(event, element);
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      blockedClick = null;
      if (event.key !== 'Escape') return;
      const element = sourceElement(event);
      // Numeric atoms own their exact terminal/ref and blur. Ranges and
      // discrete controls have no authored terminal and retire here once.
      if (!element || !owned(element) || activeInput(element)) return;
      store.getState().cancelInteractions();stop(event);
    };
    const blur = () => {
      blockedClick = null;
      store.getState().beforeTransition();
      // Composing window loss discards the old opening; no delayed write.
      store.getState().cancelInteractions();
    };
    doc.addEventListener('pointerdown', pointer, true);doc.addEventListener('click', click, true);doc.addEventListener('keydown', keyboard, true);
    win?.addEventListener('blur', blur);
    documents.set(doc, () => {
      doc.removeEventListener('pointerdown', pointer, true);doc.removeEventListener('click', click, true);doc.removeEventListener('keydown', keyboard, true);
      win?.removeEventListener('blur', blur);
    });
  }
  function prune() {
    const docs = new Set([...roots.values()].map(root => root.ownerDocument));
    for (const [doc, cleanup] of documents) if (!docs.has(doc)) { cleanup();documents.delete(doc); }
  }
  return Object.freeze({
    store,
    install: (engine: MotionTimelineEngine) => store.getState().install(engine),
    disconnect() { blockedClick = null;store.getState().disconnect(); },
    publish: (snapshot: MotionTimelineSnapshot | null) => store.getState().publish(snapshot),
    render(slot: MotionSlot, container: HTMLElement) {
      roots.set(slot, container);attach(container.ownerDocument);prune();
      return () => {
        if (roots.get(slot) !== container) return;
        roots.delete(slot);store.getState().cancelInteractions();prune();
      };
    },
    cancelInteractions() { blockedClick = null;store.getState().cancelInteractions(); },
    beforeTransition: () => store.getState().beforeTransition(),
    prepareMutation: () => store.getState().prepareMutation(),
    interaction: () => store.getState().interaction(),
    writing: () => store.getState().writing(),
    dispose() { for (const cleanup of documents.values()) cleanup();documents.clear();roots.clear();blockedClick = null;store.getState().disconnect(); },
  });
}

export type MotionTimelineReactController = ReturnType<typeof createMotionTimelineReactController>;
export const motionTimelineReactController = createMotionTimelineReactController();
