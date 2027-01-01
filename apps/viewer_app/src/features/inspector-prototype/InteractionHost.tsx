import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { PrototypeState } from './store';
import type { InspectorPrototypeInteractionSnapshot, PrototypeInteractionAddress, PrototypeInteractionCommand } from './interaction-types';
import { PrototypeInteractionEditor } from '../../components/organisms/PrototypeInteractionEditor';
import type { PrototypeInteractionEditorUi, PrototypeInteractionFieldIntent, PrototypeInteractionUiIntent } from '../../components/molecules/PrototypeInteractionContext';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
export interface PrototypeInteractionPlacementBounds {
  readonly width: number; readonly height: number;
  readonly anchor: Readonly<{ left: number; top: number }>;
  readonly inspectorLeft: number | null;
  readonly measuredHeight?: number;
}
/** Native 242px geometry, including the intentionally unclamped canvas top.
 * Measured DOM geometry is supplied by the local host, never by the store. */
export function prototypeInteractionPlacement(snapshot: InspectorPrototypeInteractionSnapshot, ui: PrototypeInteractionEditorUi, bounds: PrototypeInteractionPlacementBounds) {
  const width = snapshot.layout.width, state = snapshot.activeAction.resetState;
  const stateHeight = ui.stateExpanded && state.visible && !state.legacy
    ? 36 * (Number(state.scrollControl.visible) + Number(state.videoControl.visible)) : 0;
  const estimatedHeight = snapshot.layout.estimatedHeight + stateHeight;
  const availableHeight = Math.min(Math.max(bounds.height - 24, 180), snapshot.layout.maxHeight);
  const canvas = snapshot.layout.anchorKind === 'canvas' && snapshot.layout.canvasX !== null && snapshot.layout.canvasY !== null;
  const left = canvas ? clamp(snapshot.layout.canvasX! - width / 2, 12, bounds.width - width - 12)
    : clamp((bounds.inspectorLeft ?? bounds.anchor.left) - width + 3, 12, bounds.width - width - 12);
  const preferredTop = canvas ? snapshot.layout.canvasY! + 30 : bounds.anchor.top - (snapshot.layout.legacyState ? 3 : 0);
  const height = bounds.measuredHeight && bounds.measuredHeight > 0 ? bounds.measuredHeight : estimatedHeight;
  const top = canvas ? Math.max(12, preferredTop) : clamp(preferredTop, 12, bounds.height - Math.min(height, availableHeight) - 12);
  const scrollable = snapshot.layout.scrollable || estimatedHeight > availableHeight;
  return {
    dialog: { position: 'fixed', left, top, width, ...(scrollable ? { maxHeight: availableHeight, overflowX: 'hidden', overflowY: 'auto' } : {}) } as CSSProperties,
    canvasAnchor: canvas ? { left: snapshot.layout.canvasX!, top: top - 8 } as CSSProperties : {},
    scrollable,
  };
}
function rowAnchor(panel: HTMLElement | null, snapshot: InspectorPrototypeInteractionSnapshot): HTMLElement | null {
  const rows = Array.from(panel?.querySelectorAll<HTMLElement>('[data-prototype-interaction-row]') || []);
  return rows.find(row => row.getAttribute('data-prototype-interaction-row') === snapshot.interactionId
    && row.getAttribute('data-prototype-node-id') === snapshot.sourceId)
    || panel?.querySelector<HTMLElement>('[data-prototype-interaction-add]') || panel;
}
/** Placement keeps its native row carrier; focus uses its actual edit button. */
export function prototypeInteractionRowFocusTarget(panel: HTMLElement | null,
  snapshot: Pick<InspectorPrototypeInteractionSnapshot, 'sourceId' | 'interactionId'>): HTMLButtonElement | null {
  const rows = Array.from(panel?.querySelectorAll<HTMLElement>('[data-prototype-interaction-row]') || [])
    .filter(row => row.getAttribute('data-prototype-interaction-row') === snapshot.interactionId
      && row.getAttribute('data-prototype-node-id') === snapshot.sourceId);
  if (rows.length > 1) return null;
  if (rows[0]) {
    const controls = Array.from(rows[0].querySelectorAll<HTMLButtonElement>('button[data-prototype-interaction-edit]'))
      .filter(button => button.getAttribute('data-prototype-interaction-edit') === snapshot.interactionId);
    const button = controls.length === 1 ? controls[0] : null;
    return button?.isConnected && !button.disabled ? button : null;
  }
  const controls = Array.from(panel?.querySelectorAll<HTMLButtonElement>('button[data-prototype-interaction-add]') || []);
  const button = controls.length === 1 ? controls[0] : null;
  return button?.isConnected && !button.disabled ? button : null;
}
type InteractionCloseAnchor = Readonly<{ before: string; sourceId: string; interactionId: string;
  root: HTMLElement; carrier: HTMLElement; element: HTMLButtonElement }>;
const closeAnchors = new WeakSet<InteractionCloseAnchor>(), consumedCloseAnchors = new WeakSet<InteractionCloseAnchor>();
export function capturePrototypeInteractionCloseAnchor(before: string, panel: HTMLElement | null,
  snapshot: Pick<InspectorPrototypeInteractionSnapshot, 'sourceId' | 'interactionId'>): InteractionCloseAnchor | null {
  const carrier = panel?.closest<HTMLElement>('[data-inspector-react-slot="prototype"]');
  const element = prototypeInteractionRowFocusTarget(panel, snapshot);
  if (!before || !panel?.isConnected || !carrier?.isConnected || !element || !panel.contains(element)) return null;
  const captured = Object.freeze({ before, sourceId: snapshot.sourceId, interactionId: snapshot.interactionId,
    root: panel, carrier, element });
  closeAnchors.add(captured);return captured;
}
function resolveClosedInteractionAnchor(anchor: InteractionCloseAnchor, panel: HTMLElement | null) {
  if (!panel?.isConnected || !anchor.carrier.isConnected
    || panel.closest('[data-inspector-react-slot="prototype"]') !== anchor.carrier) return null;
  if (panel === anchor.root) {
    return anchor.element.isConnected && panel.contains(anchor.element) && !anchor.element.disabled
      && prototypeInteractionRowFocusTarget(panel, anchor) === anchor.element ? anchor.element : null;
  }
  if (anchor.root.isConnected || anchor.element.isConnected) return null;
  return prototypeInteractionRowFocusTarget(panel, anchor);
}
function menuTrigger(dialog: HTMLElement | null, ui: PrototypeInteractionEditorUi) {
  return ui.menu ? Array.from(dialog?.querySelectorAll<HTMLButtonElement>('[data-prototype-interaction-menu]') || [])
    .find(button => button.getAttribute('data-prototype-interaction-menu') === ui.menu?.kind) || null : null;
}
function actionFocus(dialog: HTMLElement | null, address: PrototypeInteractionAddress): HTMLElement | null {
  if (address.scope === 'root') return Array.from(dialog?.querySelectorAll<HTMLElement>('[data-prototype-interaction-action-select]') || [])
    .find(button => button.getAttribute('data-prototype-interaction-action-select') === String(address.actionIndex)) || dialog?.querySelector<HTMLElement>('[data-prototype-interaction-menu="action"]') || null;
  return Array.from(dialog?.querySelectorAll<HTMLElement>('[data-prototype-conditional-branch-action]') || [])
    .find(control => control.getAttribute('data-prototype-conditional-branch-action') === String(address.branchIndex)
      && control.getAttribute('data-prototype-conditional-branch-action-index') === String(address.branchActionIndex)) || null;
}
function equalPlacement(a: ReturnType<typeof prototypeInteractionPlacement>, b: ReturnType<typeof prototypeInteractionPlacement>) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Only the exact accepted closed presentation may restore this local focus
 * target. A later selection, engine or opening retires the delayed request. */
export function schedulePrototypeInteractionCloseFocus(store: Pick<StoreApi<PrototypeState>, 'getState'>,
  doc: Document | null | undefined, target: HTMLElement | null,
  anchor: InteractionCloseAnchor | null = null, panel: (() => HTMLElement | null) | null = null,
  expectedReceipt: string | null = null) {
  const accepted = store.getState(), receipt = accepted.token, previous = doc?.activeElement;
  if (!doc || !receipt || expectedReceipt && receipt !== expectedReceipt || accepted.snapshot?.interaction) return;
  if (anchor) {
    if (!closeAnchors.has(anchor) || consumedCloseAnchors.has(anchor)) return;
    consumedCloseAnchors.add(anchor);
    if (anchor.before === receipt || accepted.snapshot?.node?.id !== anchor.sourceId || !panel) return;
  }
  doc.defaultView?.requestAnimationFrame(() => {
    if (store.getState().isInteractionCloseReceiptCurrent?.(receipt) !== true) return;
    const current = store.getState();
    if (current.token !== receipt || current.snapshot?.interaction
      || doc.activeElement !== previous && doc.activeElement !== doc.body
      || anchor && current.snapshot?.node?.id !== anchor.sourceId) return;
    const element = anchor ? resolveClosedInteractionAnchor(anchor, panel!()) : target;
    // A root/ref reader can reenter; it never grants a later receipt focus.
    if (store.getState().isInteractionCloseReceiptCurrent?.(receipt) !== true) return;
    const fresh = store.getState();
    if (fresh.token !== receipt || fresh.snapshot?.interaction
      || doc.activeElement !== previous && doc.activeElement !== doc.body || !element?.isConnected) return;
    element.focus({ preventScroll: true });
  });
}

/** A composing field may queue Close. Its original DOM target stays private
 * until that exact field terminal reports an accepted closed presentation. */
export function createPrototypeInteractionCloseFocusController(store: Pick<StoreApi<PrototypeState>, 'getState'>,
  panel: () => HTMLElement | null, fallback: () => HTMLElement | null) {
  type Attempt = Readonly<{ receipt: string; authorityKey: string; anchor: InteractionCloseAnchor | null;
    doc: Document | null; target: HTMLElement | null }>;
  let latest: Attempt | null = null, pending: Attempt | null = null;
  function clear() { latest = null;pending = null; }
  function schedule(attempt: Attempt) {
    const receipt = store.getState().takeInteractionCloseReceipt?.(attempt.receipt, attempt.authorityKey);
    const current = store.getState();
    if (!receipt || current.token !== receipt || receipt === attempt.receipt || current.snapshot?.interaction) return;
    schedulePrototypeInteractionCloseFocus(store, attempt.doc, attempt.target, attempt.anchor, panel, receipt);
  }
  return {
    clear,
    begin(receipt: string, snapshot: InspectorPrototypeInteractionSnapshot) {
      clear();
      const root = panel(), current = store.getState();
      if (current.token !== receipt || current.snapshot?.interaction?.authorityKey !== snapshot.authorityKey) return null;
      const target = fallback();
      latest = Object.freeze({ receipt, authorityKey: snapshot.authorityKey,
        anchor: capturePrototypeInteractionCloseAnchor(receipt, root, snapshot),
        doc: root?.ownerDocument || target?.ownerDocument || null, target });
      return latest;
    },
    finishCommand(attempt: Attempt | null, accepted: boolean) {
      if (!attempt || latest !== attempt) return;
      latest = null;
      if (!accepted) return;
      const current = store.getState();
      if (current.token === attempt.receipt && current.snapshot?.interaction?.authorityKey === attempt.authorityKey) pending = attempt;
      else schedule(attempt);
    },
    runField(receipt: string, event: PrototypeInteractionFieldIntent, execute: () => boolean) {
      const attempt = pending;
      const before = store.getState();
      if (before.token !== receipt || before.snapshot?.interaction?.authorityKey !== event.authorityKey) { clear();return false; }
      const accepted = execute();
      if (!attempt || pending !== attempt) return accepted;
      if (attempt.receipt !== receipt || attempt.authorityKey !== event.authorityKey) { clear();return accepted; }
      if (!['composition-end', 'commit', 'cancel'].includes(event.phase)) return accepted;
      pending = null;
      if (accepted && event.phase !== 'cancel') schedule(attempt);
      return accepted;
    },
  };
}

/** Portal, measured placement and local DOM/focus refs share the existing
 * Prototype authority store. This host never retains a native node/interaction. */
export function PrototypeInteractionHost({ store, panelRef }: { readonly store: StoreApi<PrototypeState>; readonly panelRef: RefObject<HTMLElement | null> }) {
  const state = useStore(store, value => value), token = state.token, snapshot = state.snapshot?.interaction;
  const dialog = useRef<HTMLDivElement>(null), anchor = useRef<HTMLElement | null>(null), focusBeforeOpening = useRef<HTMLElement | null>(null);
  const closeFocus = useRef<ReturnType<typeof createPrototypeInteractionCloseFocusController> | null>(null);
  if (!closeFocus.current) closeFocus.current = createPrototypeInteractionCloseFocusController(store, () => panelRef.current, () => focusBeforeOpening.current);
  const [placement, setPlacement] = useState<ReturnType<typeof prototypeInteractionPlacement> | null>(null);
  const current = (receipt: string, authorityKey: string) => store.getState().token === receipt && store.getState().snapshot?.interaction?.authorityKey === authorityKey;
  const scheduleFocus = (receipt: string, authorityKey: string, target: () => HTMLElement | null) => {
    const doc = dialog.current?.ownerDocument || panelRef.current?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (!doc || !current(receipt, authorityKey) || doc.activeElement !== previous && doc.activeElement !== doc.body && !dialog.current?.contains(doc.activeElement)) return;
      const element = target();if (element?.isConnected) element.focus({ preventScroll: true });
    });
  };
  function closeMenu(receipt: string, authorityKey: string, restore: boolean) {
    const held = store.getState().interactionUi, trigger = menuTrigger(dialog.current, held);
    if (store.getState().interactionIntent(receipt, { kind: 'menu-close', authorityKey, restoreFocus: restore }) && restore)
      scheduleFocus(receipt, authorityKey, () => trigger);
  }
  function command(next: PrototypeInteractionCommand) {
    if (!token || !snapshot || !current(token, next.authorityKey)) return;
    const closeAttempt = next.kind === 'interaction-close' ? closeFocus.current!.begin(token, snapshot) : null;
    if (next.kind !== 'interaction-close') closeFocus.current!.clear();
    const accepted = store.getState().interactionCommand(token, next);
    if (next.kind === 'interaction-close') closeFocus.current!.finishCommand(closeAttempt, accepted);
    if (!accepted) return;
    if (next.kind === 'action-move' || next.kind === 'action-reorder' || next.kind === 'action-select') {
      const address: PrototypeInteractionAddress = next.kind === 'action-move'
        ? next.address.scope === 'root' ? { ...next.address, actionIndex: next.address.actionIndex + next.direction }
          : { ...next.address, branchActionIndex: next.address.branchActionIndex + next.direction }
        : next.kind === 'action-reorder' ? { ...next.address, actionIndex: next.targetIndex } : next.address;
      scheduleFocus(token, next.authorityKey, () => actionFocus(dialog.current, address));
    } else if (next.kind === 'interaction-trigger' && next.value === 'ON_KEY_DOWN') {
      scheduleFocus(token, next.authorityKey, () => dialog.current?.querySelector<HTMLElement>('[data-prototype-keyboard-capture]') || null);
    }
  }
  function ui(intent: PrototypeInteractionUiIntent) {
    if (!token || !snapshot || !current(token, intent.authorityKey)) return;
    if (intent.kind === 'menu-close') { closeMenu(token, intent.authorityKey, intent.restoreFocus);return; }
    if (!store.getState().interactionIntent(token, intent)) return;
    if (intent.kind === 'keyboard-input') scheduleFocus(token, intent.authorityKey, () => dialog.current?.querySelector<HTMLElement>('[data-prototype-keyboard-capture]') || null);
  }

  useLayoutEffect(() => {
    if (!token || !snapshot || !dialog.current || !current(token, snapshot.authorityKey)) return;
    const doc = dialog.current.ownerDocument;
    const previous = doc.activeElement;
    focusBeforeOpening.current = previous && 'focus' in previous ? previous as HTMLElement : null;
    anchor.current = rowAnchor(panelRef.current, snapshot);
    dialog.current.focus({ preventScroll: true });
    return () => { store.getState().cancelInteractionEditor(token, snapshot.authorityKey); };
    // The opaque native opening is the only opening/focus boundary. Own action
    // publications keep the same mounted dialog and do not focus it again.
  }, [store, snapshot?.authorityKey]);

  useLayoutEffect(() => {
    if (!token || !snapshot || !dialog.current || !current(token, snapshot.authorityKey)) { setPlacement(null);return; }
    const doc = dialog.current.ownerDocument, win = doc.defaultView;if (!win) return;
    function place() {
      const element = dialog.current, fresh = store.getState(), model = fresh.snapshot?.interaction;
      if (!element || !model || !current(token!, snapshot!.authorityKey)) return;
      anchor.current = rowAnchor(panelRef.current, model);
      const rect = anchor.current?.getBoundingClientRect() || { left: win!.innerWidth, top: 12 };
      const inspector = panelRef.current?.closest<HTMLElement>('.inspector')?.getBoundingClientRect();
      const next = prototypeInteractionPlacement(model, fresh.interactionUi, { width: win!.innerWidth, height: win!.innerHeight, anchor: rect,
        inspectorLeft: inspector?.left ?? null, measuredHeight: element.getBoundingClientRect().height });
      element.classList.toggle('is-scrollable', next.scrollable);
      setPlacement(previous => previous && equalPlacement(previous, next) ? previous : next);
      // Retain each native menu's relative geometry, then apply only the
      // minimum viewport correction to its local carrier.
      const menu = element.querySelector<HTMLElement>('.prototype-interaction-option-menu');
      if (menu) {
        menu.style.transform = '';
        const bounds = menu.getBoundingClientRect(), dx = clamp(bounds.left, 12, win!.innerWidth - bounds.width - 12) - bounds.left;
        const dy = clamp(bounds.top, 12, win!.innerHeight - Math.min(bounds.height, win!.innerHeight - 24) - 12) - bounds.top;
        if (dx || dy) menu.style.transform = `translate(${dx}px, ${dy}px)`;
      }
    }
    const scroll = (event: Event) => { if (!dialog.current?.contains(event.target as Node | null)) place(); };
    place();const Observer = (win as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
    const observer = Observer ? new Observer(place) : null;
    observer?.observe(dialog.current);if (anchor.current) observer?.observe(anchor.current);
    win.addEventListener('resize', place);win.addEventListener('scroll', scroll, true);
    return () => { observer?.disconnect();win.removeEventListener('resize', place);win.removeEventListener('scroll', scroll, true); };
  }, [store, token, snapshot, state.interactionUi.stateExpanded, state.interactionUi.menu]);

  useLayoutEffect(() => {
    if (!token || !snapshot || !dialog.current) return;
    const doc = dialog.current.ownerDocument, win = doc.defaultView;
    const outside = (event: PointerEvent) => {
      if (event.defaultPrevented || !current(token, snapshot.authorityKey)) return;
      const target = event.target as Node | null, held = store.getState().interactionUi;
      const menu = dialog.current?.querySelector<HTMLElement>('.prototype-interaction-option-menu'), trigger = menuTrigger(dialog.current, held);
      if (held.menu && !menu?.contains(target) && !trigger?.contains(target)) closeMenu(token, snapshot.authorityKey, false);
      if (dialog.current?.contains(target)) return;
      const element = target && 'closest' in target ? target as HTMLElement : target?.parentElement;
      if (panelRef.current?.contains(target) && element?.closest('[data-prototype-interaction-edit],[data-prototype-interaction-add],[data-prototype-interaction-remove],'
        + '[data-prototype-flow-title-edit],[data-prototype-flow-description-open],[data-prototype-flow-destination-toggle],'
        + '[data-prototype-control="device"],[data-prototype-control="device-model"],[data-prototype-scroll-menu],[data-prototype-show-settings]')) return;
      command({ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'outside' });
    };
    const keyboard = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || !current(token, snapshot.authorityKey)) return;
      if (event.key === 'Shift') {
        const hidden = event.type === 'keydown';
        if (store.getState().interactionHidden !== hidden) store.getState().interactionCommand(token, { kind: 'interaction-shift', authorityKey: snapshot.authorityKey, hidden });
        return;
      }
      if (event.type !== 'keydown' || event.key !== 'Escape' || event.isComposing || event.keyCode === 229 || dialog.current?.contains(event.target as Node | null)) return;
      const held = store.getState().interactionUi;
      event.preventDefault();event.stopPropagation();
      if (held.drag) store.getState().interactionIntent(token, { kind: 'drag-cancel', authorityKey: snapshot.authorityKey });
      else if (held.menu) closeMenu(token, snapshot.authorityKey, true);
      else command({ kind: 'interaction-close', authorityKey: snapshot.authorityKey, reason: 'escape' });
    };
    const blur = () => {
      if (!current(token, snapshot.authorityKey)) return;
      store.getState().interactionIntent(token, { kind: 'drag-cancel', authorityKey: snapshot.authorityKey });
      if (store.getState().interactionHidden) store.getState().interactionCommand(token, { kind: 'interaction-shift', authorityKey: snapshot.authorityKey, hidden: false });
    };
    doc.addEventListener('pointerdown', outside, true);doc.addEventListener('keydown', keyboard, true);doc.addEventListener('keyup', keyboard, true);
    // Native HTML drag starts by cancelling its pointer stream. Its dragend,
    // Escape, blur and source retirement own cancellation; pointercancel must
    // not discard the accepted ordered-action receipt before drop.
    win?.addEventListener('blur', blur);
    return () => { doc.removeEventListener('pointerdown', outside, true);doc.removeEventListener('keydown', keyboard, true);doc.removeEventListener('keyup', keyboard, true);
      win?.removeEventListener('blur', blur); };
  }, [store, token, snapshot?.authorityKey]);

  if (!token || !snapshot || !state.snapshot?.visible) return null;
  const doc = panelRef.current?.ownerDocument || (typeof document === 'undefined' ? null : document);
  if (!doc) return null;
  return createPortal(<div className="design-flyout-root" data-inspector-prototype="react" data-inspector-prototype-interaction="react"
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()}
    onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
    onDragStart={event => event.stopPropagation()} onDragOver={event => event.stopPropagation()} onDrop={event => event.stopPropagation()} onDragEnd={event => event.stopPropagation()}>
    <PrototypeInteractionEditor snapshot={snapshot} ui={state.interactionUi} dialogRef={dialog} placement={placement?.dialog}
      canvasAnchorPlacement={placement?.canvasAnchor} hidden={state.interactionHidden} onCommand={command} onUi={ui}
      onField={event => {
        if (!token || !current(token, event.authorityKey)) { closeFocus.current?.clear();return; }
        closeFocus.current?.runField(token, event, () => store.getState().interactionField(token, event));
      }} />
  </div>, doc.body);
}
