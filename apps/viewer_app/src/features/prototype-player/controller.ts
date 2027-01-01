import type { StoreApi } from 'zustand/vanilla';
import { prototypePlayerStore, type PlayerSlot, type PlayerUiFence, type PrototypePlayerState } from './store';
import type { InlinePreviewCommand, InlinePreviewEngine, InlinePreviewSnapshot, InlinePreviewUi, PlayerActions, PlayerCommand, PlayerSnapshot, PlayerUi, PlayerUiActions, PlayerUiCommand, PrototypePlayerEngine } from './types';
import { prototypeInlinePreviewBoundPosition, prototypeInlinePreviewDragStart, prototypeInlinePreviewDragUpdate } from '../../../viewer-app/prototype-inline-preview-drag.js';
import { preparePlayerCommandKeyboard } from './gesture-intent';

export interface PlayerCommittedObservation {
  readonly container: HTMLElement;
  readonly refs: Readonly<Record<string, HTMLElement>>;
  readonly snapshot: PlayerSnapshot | InlinePreviewSnapshot;
  readonly ui: PlayerUi | InlinePreviewUi;
  readonly layout: Readonly<{ flowWidth: number; commentsWidth: number; dialog: Readonly<{ x: number; y: number; width: number; height: number }> | null }>;
  readonly isCurrent: () => boolean;
}
export interface PlayerControllerPorts {
  /** true yields to the existing shared owner, without consuming its event. */
  sharedKeyboard?: (event: KeyboardEvent) => boolean;
  /** The existing native shortcut/runtime grammar, called once by root capture. */
  nativeKeyboard?: (event: KeyboardEvent) => boolean;
  committed?: (slot: PlayerSlot, observation: PlayerCommittedObservation) => void;
  inlineFrameEvent?: (kind: 'load' | 'error', frame: HTMLIFrameElement, isCurrent: () => boolean) => void;
  inlineReturnFocusTarget?: () => HTMLElement | null;
  canvasFocusTarget?: () => HTMLElement | null;
  report?: (error: unknown) => void;
}
export interface PlayerSchedule {
  frame(callback: () => void): number;
  cancelFrame(id: number): void;
  timeout(callback: () => void, delay: number): number;
  clearTimeout(id: number): void;
}
const menuSelector = '[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"]';
const focusSelector = 'button,input,select,textarea,a[href],iframe,[tabindex]';
const elementFor = (event: Event): Element | null => { const candidate = event.composedPath?.()[0] || event.target;return candidate && (candidate as Node).nodeType === 1 ? candidate as Element : null; };
const menuId = (ui: PlayerUi) => ui.advanced === 'device' ? 'prototype-playback-device-advanced-menu' : ui.advanced === 'options' ? 'prototype-playback-advanced-menu' : ui.menu === 'title' ? 'prototype-playback-title-menu' : ui.menu === 'options' ? 'prototype-playback-options-menu' : ui.menu === 'device' ? 'prototype-playback-device-menu' : ui.menu === 'multiplayer' ? 'prototype-playback-multiplayer-popover' : '';
const triggerId = (menu: PlayerUi['menu']) => menu === 'title' ? 'prototype-playback-title-options' : menu === 'multiplayer' ? 'prototype-playback-multiplayer' : menu === 'device' ? 'prototype-playback-device-trigger' : 'prototype-playback-options';
const consume = (event: Event) => { event.preventDefault();event.stopPropagation();event.stopImmediatePropagation?.(); };
function usable(element: HTMLElement): boolean {
  return element.isConnected && !(element as HTMLButtonElement).disabled && element.getAttribute('aria-disabled') !== 'true' && !element.closest('[hidden],[inert],[aria-hidden="true"]');
}
interface ScheduleLease { readonly fence: PlayerUiFence; readonly stamp: number; readonly slot: PlayerSlot; readonly category: 'focus' | 'reveal' | 'feedback' | 'suppress'; readonly cancel: () => void }
interface GeometryGesture {
  readonly fence: PlayerUiFence; readonly container: HTMLElement; readonly handle: HTMLElement; readonly pointerId: number;

  readonly original: InlinePreviewUi; readonly rect: { left: number; top: number; width: number; height: number };
  drag: ReturnType<typeof prototypeInlinePreviewDragStart>; moved: boolean;
}
/** DOM/timers/gesture sessions stay private. Root alone invokes handleKeyboard
 * in its existing capture ingress; this facade installs no competing grammar. */
export function createPrototypePlayerReactController(store: StoreApi<PrototypePlayerState> = prototypePlayerStore, initialPorts: PlayerControllerPorts = {}, scheduler?: PlayerSchedule) {
  let ports = initialPorts, disposed = false, committing = false;const lifetime = { player: 0, inline: 0 };
  const roots = new Map<PlayerSlot, HTMLElement>(), rootBoundaries = new Map<PlayerSlot, () => void>(), documents = new Map<Document, () => void>(), schedules = new Set<ScheduleLease>();
  const lastCommit = new Map<PlayerSlot, string>(), lastSnapshots = new Map<PlayerSlot, PlayerSnapshot | InlinePreviewSnapshot>();
  let gesture: GeometryGesture | null = null, suppressClick: { fence: PlayerUiFence; handle: HTMLElement } | null = null;
  let returnFocus: HTMLElement | null = null, inlineCloseSequence = 0;
  let clickOrigin: { target: Element; pointer: boolean; physicalPointer: boolean } | null = null;
  let resizeBinding: { dialog: HTMLElement; fence: PlayerUiFence; observer: ResizeObserver; width: number; height: number } | null = null;
  function clearResize() { resizeBinding?.observer.disconnect();resizeBinding = null; }
  const error = (value: unknown) => { try { ports.report?.(value); } catch { /* local reporting cannot renew authority */ } };
  const snapshot = (slot: PlayerSlot) => slot === 'player' ? store.getState().playerSnapshot : store.getState().inlineSnapshot;
  const defaultSchedule = (slot: PlayerSlot): PlayerSchedule | null => {
    const win = roots.get(slot)?.ownerDocument.defaultView;if (!win) return null;
    return { frame: callback => win.requestAnimationFrame(callback), cancelFrame: id => win.cancelAnimationFrame(id), timeout: (callback, delay) => win.setTimeout(callback, delay), clearTimeout: id => win.clearTimeout(id) };
  };
  function clearSchedules(slot?: PlayerSlot, category?: ScheduleLease['category']) { for (const lease of [...schedules]) if ((!slot || lease.slot === slot) && (!category || lease.category === category)) { schedules.delete(lease);lease.cancel(); } }
  function schedule(slot: PlayerSlot, callback: () => void, delay?: number, category: ScheduleLease['category'] = 'focus', pinned?: PlayerUiFence): boolean {
    const fence = pinned || store.getState().fence(slot), clock = scheduler || defaultSchedule(slot), stamp = lifetime[slot];
    if (!fence?.isCurrent() || !clock || disposed) return false;
    let id = 0;const lease: ScheduleLease = { fence, stamp, slot, category, cancel: () => delay === undefined ? clock.cancelFrame(id) : clock.clearTimeout(id) };
    const run = () => { schedules.delete(lease);if (disposed || lifetime[slot] !== stamp || !fence.isCurrent()) return;try { callback(); } catch (failure) { error(failure); } };
    schedules.add(lease);id = delay === undefined ? clock.frame(run) : clock.timeout(run, delay);
    if (!fence.isCurrent() || lifetime[slot] !== stamp) { schedules.delete(lease);lease.cancel();return false; }return true;
  }
  function ref(slot: PlayerSlot, id: string, fence: PlayerUiFence): HTMLElement | null {
    const root = roots.get(slot);if (!root?.isConnected || !fence.isCurrent()) return null;
    const found = [...root.querySelectorAll<HTMLElement>('[id]')].filter(element => element.id === id);
    if (root.id === id) found.unshift(root);
    const result = found.length === 1 ? found[0]! : null;
    return result?.isConnected && root.contains(result) && fence.isCurrent() ? result : null;
  }
  function focus(slot: PlayerSlot, resolve: (fence: PlayerUiFence) => HTMLElement | null, permitExternal = false, pinned?: PlayerUiFence, initiatingFocus?: Element | null): boolean {
    const root = roots.get(slot), doc = root?.ownerDocument, expected = initiatingFocus === undefined ? doc?.activeElement : initiatingFocus;
    if (!doc) return false;
    return schedule(slot, () => {
      const fence = pinned || store.getState().fence(slot);if (!fence?.isCurrent()) return;
      const currentActive = doc.activeElement;
      // Do not steal focus moved by the user between intent and React commit.
      if (currentActive !== expected && !(expected && (!((expected as Node).isConnected) || !usable(expected as HTMLElement)) && currentActive === doc.body)) return;
      const target = resolve(fence);
      if (!target || !usable(target) || target.ownerDocument !== doc || !permitExternal && !root?.contains(target) || !fence.isCurrent()) return;
      target.focus({ preventScroll: true });
    }, undefined, 'focus', pinned);
  }
  function items(menu: HTMLElement | null): HTMLElement[] { return menu ? [...menu.querySelectorAll<HTMLElement>(menuSelector)].filter(usable) : []; }
  function focusMenu(key: 'Home' | 'End' | 'Selected' | 'Current' = 'Home', current?: HTMLElement | null) {
    return focus('player', fence => {
      const ui = store.getState().playerUi, menu = ref('player', menuId(ui), fence), rows = items(menu);
      const target = key === 'Current' && current && rows.includes(current) ? current : key === 'End' ? rows.at(-1) : key === 'Selected' ? rows.find(row => row.getAttribute('aria-checked') === 'true') || rows[0] : rows[0];
      if (target) store.getState().roving(target.dataset.playerMenuKey || target.id);return target || null;
    });
  }
  function closeMenus(restore = false) {
    const s = store.getState().playerSnapshot, ui = store.getState().playerUi;if (!s || !ui.menu) return false;
    if (!store.getState().changeUi({ kind: 'menu', menu: null }, s.version)) return false;
    if (restore) focus('player', fence => ref('player', triggerId(ui.menu), fence));return true;
  }
  function changeUi(command: PlayerUiCommand, version: number, focusOpening = true): boolean {
    const prior = store.getState().playerUi, origin = clickOrigin;clickOrigin = null;
    if (focusOpening && origin?.pointer && (command.kind === 'advanced' || command.kind === 'menu' && (command.menu === 'device' || command.menu === 'options'))) focusOpening = false;
    if (!store.getState().changeUi(command, version)) return false;
    if (command.kind === 'skip-content') return focus('player', fence => ref('player', store.getState().playerSnapshot?.accessibility.enabled ? 'prototype-playback-accessibility-tree' : 'prototype-playback-screenreader-status', fence));
    if (command.kind === 'menu') {
      if (command.menu && focusOpening) { if (command.menu === 'multiplayer') focus('player', fence => ref('player', 'prototype-playback-multiplayer-spotlight', fence));else focusMenu(command.menu === 'title' ? 'Home' : 'Selected'); }
      else if (!command.menu && focusOpening) focus('player', fence => ref('player', triggerId(prior.menu), fence));
    } else if (command.kind === 'advanced') {
      if (command.menu && focusOpening) focusMenu();
      else if (!command.menu && focusOpening) focus('player', fence => {
        const menu = ref('player', prior.advanced === 'device' ? 'prototype-playback-device-menu' : 'prototype-playback-options-menu', fence);
        return menu?.querySelector<HTMLElement>('[data-prototype-playback-device-action="advanced"],[data-prototype-playback-options-action="advanced"]') || null;
      });
    } else if (command.kind === 'accessibility-dialog') {
      if (command.open) focus('player', fence => ref('player', 'prototype-accessibility-screen-readers', fence) || ref('player', 'prototype-playback-accessibility-dialog', fence));
      else focus('player', fence => ref('player', 'prototype-playback-options', fence));
    } else if (command.kind === 'spotlight') focus('player', fence => ref('player', 'prototype-playback-multiplayer', fence));
    else if (command.kind === 'flow-sidebar' && !command.open) focus('player', fence => ref('player', 'prototype-playback-flow-sidebar-toggle', fence));
    return true;
  }
  function playerActions(): PlayerActions {
    return Object.freeze({ begin: (command: PlayerCommand, version: number) => store.getState().begin(command, version), cancel: (receipt: string) => store.getState().cancel(receipt, 'player'), run: (command: PlayerCommand, version: number, receipt?: string) => runPlayer(command, version, receipt), allowHref: (intent: Parameters<PlayerActions['allowHref']>[0], version: number) => store.getState().allowHref(intent, version), changeUi });
  }
  function inlineActions(): PlayerUiActions<InlinePreviewCommand> {
    return Object.freeze({ begin: (command: InlinePreviewCommand, version: number) => store.getState().begin(command, version, 'inline'), cancel: (receipt: string) => store.getState().cancel(receipt, 'inline'), run: (command: InlinePreviewCommand, version: number, receipt?: string) => runInline(command, version, receipt) });
  }
  async function runPlayer(command: PlayerCommand, version: number, receipt?: string): Promise<boolean> {
    const initiatingRoot = roots.get('player'), initiatingFocus = initiatingRoot?.ownerDocument.activeElement, initiatingMenu = store.getState().playerUi.menu, origin = clickOrigin, keyboardActivation = !origin?.pointer;clickOrigin = null;
    const restartTarget = command.kind === 'restart' && origin?.physicalPointer ? origin.target.closest<HTMLElement>('#prototype-playback-restart') : null;
    const completion = await store.getState().runGuarded(command, version, receipt);
    if (!completion.accepted) return false;const pinned = completion.fence;if (!pinned?.isCurrent()) return true;
    const s = store.getState().playerSnapshot;
    if (restartTarget && initiatingFocus === restartTarget && initiatingRoot?.contains(restartTarget) && roots.get('player') === initiatingRoot
      && ref('player', 'prototype-playback-restart', pinned) === restartTarget && pinned.isCurrent()
      && initiatingRoot.ownerDocument.activeElement === restartTarget && restartTarget.isConnected) restartTarget.blur();
    if (command.kind === 'start-flow' && keyboardActivation && s && store.getState().playerUi.flowSidebarOpen) focus('player', fence => {
      const root = roots.get('player');return [...root?.querySelectorAll<HTMLElement>('[data-prototype-playback-flow-start]') || []].find(row => row.dataset.prototypePlaybackFlowStart === command.nodeId && fence.isCurrent()) || null;
    }, false, pinned, initiatingFocus);
    if ((command.kind === 'set-scale' || command.kind === 'set-content-scaling') && initiatingMenu) focus('player', fence => ref('player', triggerId(initiatingMenu), fence), false, pinned, initiatingFocus);
    if (command.kind === 'set-scale' && command.showStatus) feedback('scale', `Device scale: ${command.mode === 'fit' ? 'Fit width and height' : command.mode === 'fill' ? 'Fill screen' : command.mode === 'actual' ? 'Actual size (100%)' : command.mode === 'width' ? 'Fit width' : 'Responsive'}`, 1800, pinned);
    if (command.kind === 'set-ui-hidden' && command.hidden) feedback('hide-ui', 'Press ⌘\\ to show the Figmig UI again', 3000, pinned);
    if (command.kind === 'prepare-offline' || command.kind === 'set-offline' && command.available) focus('player', fence => ref('player', 'prototype-playback-offline-status-close', fence), false, pinned, initiatingFocus);
    return true;
  }
  async function runInline(command: InlinePreviewCommand, version: number, receipt?: string, closeFocus: 'return' | 'canvas' = 'return'): Promise<boolean> {
    const initiatingFocus = roots.get('inline')?.ownerDocument.activeElement, target = returnFocus;
    const initiatingGeneration = inlineCloseSequence;
    const completion = await store.getState().runGuarded(command, version, receipt, 'inline');
    if (!completion.accepted) return false;const pinned = completion.fence;if (!pinned?.isCurrent()) return true;
    if (command.kind === 'close') {
      if (initiatingGeneration !== inlineCloseSequence || store.getState().inlineSnapshot?.open !== false) return true;
      const closedGeneration = ++inlineCloseSequence;
      returnFocus = null;
      focus('inline', fence => {
        if (!fence.isCurrent() || closedGeneration !== inlineCloseSequence || store.getState().inlineSnapshot?.open !== false) return null;
        const next = closeFocus === 'canvas' ? ports.canvasFocusTarget?.() || null : target;
        return next?.isConnected && fence.isCurrent() && closedGeneration === inlineCloseSequence && store.getState().inlineSnapshot?.open === false ? next : null;
      }, true, pinned, initiatingFocus);
    }
    return true;
  }
  function feedback(kind: 'scale' | 'hide-ui' | 'copy', value: string, duration = 2000, pinned?: PlayerUiFence): boolean {
    if (pinned && !pinned.isCurrent()) return false;clearSchedules('player', 'feedback');if (!store.getState().feedback(kind, value)) return false;
    return schedule('player', () => { store.getState().feedback(null, ''); }, duration, 'feedback', pinned);
  }
  function reveal(autoHide = false): boolean {
    clearSchedules('player', 'reveal');if (!store.getState().reveal(true)) return false;
    if (autoHide) schedule('player', () => {
      const root = roots.get('player'), ui = store.getState().playerUi;
      if (ui.menu || ui.accessibilityOpen || ui.offlineStatusOpen || root?.contains(root.ownerDocument.activeElement)) return;
      store.getState().reveal(false);
    }, 2000, 'reveal');
    return true;
  }
  function trap(event: KeyboardEvent, slot: PlayerSlot, id: string): boolean {
    const fence = store.getState().fence(slot);if (!fence) return false;
    const dialog = ref(slot, id, fence);if (!dialog) return false;
    // Native Inline navigation stays in the button/iframe Tab loop when it is
    // only aria-disabled. Menus and the Accessibility modal retain the stricter
    // disabled/aria-disabled exclusion used by their native focus owner.
    const all = [...dialog.querySelectorAll<HTMLElement>(slot === 'inline' ? 'button,iframe' : focusSelector)].filter(item =>
      slot === 'inline' ? item.isConnected && !(item as HTMLButtonElement).disabled && !item.closest('[hidden],[inert],[aria-hidden="true"]') : usable(item) && item.tabIndex >= 0);
    const current = dialog.ownerDocument.activeElement, index = all.indexOf(current as HTMLElement);
    const target = event.shiftKey ? all[index <= 0 ? all.length - 1 : index - 1] : all[index < 0 || index >= all.length - 1 ? 0 : index + 1];
    if (!target || !fence.isCurrent()) return false;consume(event);target.focus({ preventScroll: true });return true;
  }
  function handleKeyboard(event: KeyboardEvent, slot: PlayerSlot = 'player'): boolean {
    if (disposed || ports.sharedKeyboard?.(event) === true) return false;
    if (event.isComposing || event.keyCode === 229) return false;
    const fence = store.getState().fence(slot), s = snapshot(slot);if (!s || !fence?.isCurrent()) return false;
    if (slot === 'inline') {
      const inline = s as InlinePreviewSnapshot;if (!inline.open) return false;
      if (event.key === 'Escape') { consume(event);cancelGeometry();void runInline({ kind: 'close' }, inline.version, undefined, 'canvas');return true; }
      if (event.key === 'Tab') return trap(event, 'inline', 'prototype-inline-preview');
      return false;
    }
    const p = s as PlayerSnapshot, ui = store.getState().playerUi;
    if (!p.visible) return false;
    if (ui.accessibilityOpen && event.key === 'Tab') return trap(event, 'player', 'prototype-playback-accessibility-dialog');
    if (event.key === 'Escape') {
      if (ui.accessibilityOpen) { consume(event);changeUi({ kind: 'accessibility-dialog', open: false }, p.version);return true; }
      if (ui.offlineStatusOpen) { consume(event);void runPlayer({ kind: 'cancel-offline', requestKey: p.offline.requestKey }, p.version);return true; }
      if (ui.advanced) { consume(event);changeUi({ kind: 'advanced', menu: null }, p.version);return true; }
      if (ui.menu) { consume(event);closeMenus(true);return true; }
      if (ui.spotlightActive) { consume(event);changeUi({ kind: 'spotlight', active: false }, p.version);return true; }
      // Shared close/Comments priority and final playback exit stay in native.
      return ports.nativeKeyboard?.(event) === true;
    }
    if (ui.accessibilityOpen) return false;
    const target = elementFor(event), menu = ref('player', menuId(ui), fence), item = target?.closest<HTMLElement>(menuSelector);
    if (menu && item && menu.contains(item)) {
      const all = items(menu), index = all.indexOf(item);
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        const next = event.key === 'Home' ? all[0] : event.key === 'End' ? all.at(-1) : all[(index + (event.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length];
        if (!next || !fence.isCurrent()) return false;consume(event);store.getState().roving(next.dataset.playerMenuKey || next.id);next.focus({ preventScroll: true });return true;
      }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        consume(event);
        if (event.key === 'ArrowLeft' && ui.advanced) changeUi({ kind: 'advanced', menu: null }, p.version);
        else if (event.key === 'ArrowRight' && (item.dataset.prototypePlaybackDeviceAction === 'advanced' || item.dataset.prototypePlaybackOptionsAction === 'advanced')) changeUi({ kind: 'advanced', menu: ui.menu === 'device' ? 'device' : 'options' }, p.version);
        return true;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        if (!fence.isCurrent() || !usable(item)) return false;consume(event);
        if (preparePlayerCommandKeyboard(item) && fence.isCurrent() && usable(item) && menu.contains(item)) item.click();
        return true;
      }
    }
    const flow = target?.closest<HTMLElement>('[data-prototype-playback-flow-start]'), root = roots.get('player');
    if (flow && root?.contains(flow) && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      const all = [...root.querySelectorAll<HTMLElement>('[data-prototype-playback-flow-start]')].filter(usable), index = all.indexOf(flow);
      const next = event.key === 'Home' ? all[0] : event.key === 'End' ? all.at(-1) : all[(index + (event.key === 'ArrowUp' ? -1 : 1) + all.length) % all.length];
      if (next && fence.isCurrent()) { consume(event);next.focus({ preventScroll: true });return true; }
    }
    return ports.nativeKeyboard?.(event) === true;
  }
  function geometryCurrent(g: GeometryGesture): boolean { return gesture === g && roots.get('inline') === g.container && g.container.isConnected && g.handle.isConnected && g.fence.isCurrent() && store.getState().inlineSnapshot?.open === true; }
  const dimensions = (g: GeometryGesture) => ({ viewportWidth: g.container.ownerDocument.defaultView?.innerWidth || 0, viewportHeight: g.container.ownerDocument.defaultView?.innerHeight || 0, width: store.getState().inlineUi.width ?? g.rect.width });
  function beginGeometry(event: PointerEvent): boolean {
    const target = elementFor(event), root = roots.get('inline'), fence = store.getState().fence('inline');
    if (!root || !target || !root.contains(target) || !fence?.isCurrent() || !store.getState().inlineSnapshot?.open || event.button !== 0 || event.isPrimary === false || !Number.isSafeInteger(event.pointerId) || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return false;
    const header = target.closest<HTMLElement>('#prototype-inline-preview-toolbar');
    if (!header || target.closest('[data-prototype-inline-preview-drag-exclude="true"]')) return false;
    const dialog = ref('inline', 'prototype-inline-preview', fence);if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();if (!fence.isCurrent() || !Number.isFinite(rect.width) || rect.width <= 0) return false;
    cancelGeometry();const handle = header;
    const drag = prototypeInlinePreviewDragStart({ pointerId: event.pointerId, button: event.button, isPrimary: event.isPrimary, clientX: event.clientX, clientY: event.clientY, left: rect.left, top: rect.top });
    if (!drag) return false;
    gesture = { fence, container: root, handle, pointerId: event.pointerId, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, original: store.getState().inlineUi, drag, moved: false };
    if (!geometryCurrent(gesture)) { cancelGeometry();return false; }
    // Document capture must leave the target/React pointer preparation reachable.
    // The retained native drag also uses Window move/up rather than retargeting
    // ordinary child-button clicks with capture on the toolbar.
    return true;
  }
  function moveGeometry(event: PointerEvent): boolean {
    const g = gesture;if (!g || event.pointerId !== g.pointerId) return false;
    if (!geometryCurrent(g)) { cancelGeometry();return false; }
    const result = prototypeInlinePreviewDragUpdate(g.drag, { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY }, dimensions(g));
    if (!result.handled) return false;
    const crossedThreshold = !g.moved && result.moved;g.drag = result.session;g.moved = result.moved;
    // A dragged toolbar control will have its click stopped in document
    // capture. Retire its exact still-unconsumed pointer command so the Atomic
    // local receipt cannot dispatch that old intent on a later keyboard click.
    if (crossedThreshold) { store.getState().cancelPrepared('inline');if (!geometryCurrent(g)) { cancelGeometry();return false; } }
    if (result.moved && result.position) { store.getState().inlineGeometry({ ...result.position, dragging: true }, g.fence);event.preventDefault(); }
    return true;
  }
  function finishGeometry(event: PointerEvent): boolean {
    const g = gesture;if (!g || event.pointerId !== g.pointerId) return false;
    if (!geometryCurrent(g)) { cancelGeometry();return false; }
    gesture = null;store.getState().inlineGeometry({ dragging: false, resizing: false }, g.fence);
    if (g.moved) { suppressClick = { fence: g.fence, handle: g.handle };schedule('inline', () => { suppressClick = null; }, 0, 'suppress');event.preventDefault(); }return true;
  }
  function cancelGeometry(pointerId?: number): boolean {
    const g = gesture;if (!g || pointerId !== undefined && pointerId !== g.pointerId) return false;
    gesture = null;if (g.fence.isCurrent()) store.getState().inlineGeometry({ ...g.original, dragging: false, resizing: false }, g.fence);
    return true;
  }
  function attach(doc: Document) {
    if (documents.has(doc)) return;
    const pointer = (event: PointerEvent) => {
      const target = elementFor(event);if (!target) return;
      const player = roots.get('player'), inline = roots.get('inline');
      if (inline?.contains(target)) beginGeometry(event);
      if (player?.contains(target)) { reveal(false);return; }
      if (player && store.getState().playerUi.menu) closeMenus(false);
    };
    const click = (event: MouseEvent) => { const target = elementFor(event), pending = suppressClick;
      if (target && roots.get('player')?.contains(target)) { const origin = { target, pointer: event.detail !== 0, physicalPointer: event.detail > 0 || ['mouse', 'touch', 'pen'].includes(String((event as PointerEvent).pointerType || '').toLowerCase()) };clickOrigin = origin;queueMicrotask(() => { if (clickOrigin === origin) clickOrigin = null; }); }
      if (!pending || !target || !pending.handle.contains(target)) return;suppressClick = null;if (pending.fence.isCurrent()) consume(event); };
    const focusin = (event: FocusEvent) => { const target = elementFor(event);if (target && roots.get('player')?.contains(target)) reveal(false); };
    const hover = (event: PointerEvent) => {
      const target = elementFor(event), root = roots.get('player'), s = store.getState().playerSnapshot;if (!target || !root?.contains(target) || !s || event.pointerType === 'touch') return;
      const item = target.closest<HTMLElement>('[data-prototype-playback-device-action="advanced"],[data-prototype-playback-options-action="advanced"]');
      if (item) changeUi({ kind: 'advanced', menu: item.dataset.prototypePlaybackDeviceAction === 'advanced' ? 'device' : 'options' }, s.version, false);
    };
    const move = (event: PointerEvent) => moveGeometry(event), up = (event: PointerEvent) => finishGeometry(event), cancel = (event: PointerEvent) => cancelGeometry(event.pointerId);
    const blur = () => { cancelGeometry();clearSchedules();lifetime.player++;lifetime.inline++;store.getState().cancel(); };
    const resize = () => { if (gesture) cancelGeometry();const ui = store.getState().inlineUi, f = store.getState().fence('inline'), root = roots.get('inline');if (f && root && ui.left !== null && ui.top !== null) { const dialog = ref('inline', 'prototype-inline-preview', f);if (dialog) store.getState().inlineGeometry(prototypeInlinePreviewBoundPosition(ui, { viewportWidth: doc.defaultView?.innerWidth || 0, viewportHeight: doc.defaultView?.innerHeight || 0, width: dialog.getBoundingClientRect().width }), f); }commit('player');commit('inline'); };
    doc.addEventListener('pointerdown', pointer, true);doc.addEventListener('click', click, true);doc.addEventListener('focusin', focusin, true);doc.addEventListener('pointerover', hover, true);doc.addEventListener('lostpointercapture', cancel, true);
    doc.defaultView?.addEventListener('pointermove', move, true);doc.defaultView?.addEventListener('pointerup', up, true);doc.defaultView?.addEventListener('pointercancel', cancel, true);doc.defaultView?.addEventListener('blur', blur);doc.defaultView?.addEventListener('resize', resize);
    documents.set(doc, () => { doc.removeEventListener('pointerdown', pointer, true);doc.removeEventListener('click', click, true);doc.removeEventListener('focusin', focusin, true);doc.removeEventListener('pointerover', hover, true);doc.removeEventListener('lostpointercapture', cancel, true);doc.defaultView?.removeEventListener('pointermove', move, true);doc.defaultView?.removeEventListener('pointerup', up, true);doc.defaultView?.removeEventListener('pointercancel', cancel, true);doc.defaultView?.removeEventListener('blur', blur);doc.defaultView?.removeEventListener('resize', resize); });
  }
  function observeResize(dialog: HTMLElement, fence: PlayerUiFence) {
    if (resizeBinding?.dialog === dialog && resizeBinding.fence.isCurrent()) return;clearResize();
    const Observer = (dialog.ownerDocument.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver;
    if (!Observer || !fence.isCurrent()) return;
    const initial = dialog.getBoundingClientRect();if (!fence.isCurrent()) return;
    const binding = { dialog, fence, observer: null as unknown as ResizeObserver, width: initial.width, height: initial.height };
    binding.observer = new Observer(() => {
      if (resizeBinding !== binding || !dialog.isConnected || !fence.isCurrent()) return;
      const actual = dialog.getBoundingClientRect();if (!fence.isCurrent()) return;
      if (actual.width === binding.width && actual.height === binding.height) return;
      binding.width = actual.width;binding.height = actual.height;
      // The browser remains the existing CSS resize:both/grip owner. Only
      // explicit pixel dimensions it actually installed become UI observations.
      const pixel = (value: string) => /^\d+(?:\.\d+)?px$/.test(value) ? Number.parseFloat(value) : null;
      const width = pixel(dialog.style.width), height = pixel(dialog.style.height);
      if (fence.isCurrent() && (width !== null || height !== null)) store.getState().inlineGeometry({ ...(width !== null ? { width } : {}), ...(height !== null ? { height } : {}) }, fence);
      if (fence.isCurrent()) commit('inline');
    });resizeBinding = binding;binding.observer.observe(dialog);
  }
  function commit(slot: PlayerSlot): boolean {
    if (committing || disposed) return false;const root = roots.get(slot), s = snapshot(slot), f = store.getState().fence(slot);
    if (!root?.isConnected || !s || !f?.isCurrent()) return false;
    const refs: Record<string, HTMLElement> = {}, duplicates = new Set<string>();
    for (const element of [root, ...root.querySelectorAll<HTMLElement>('[id]')]) if (element.id) { if (refs[element.id]) duplicates.add(element.id);else refs[element.id] = element; }
    for (const id of duplicates) delete refs[id];
    if (!f.isCurrent()) return false;
    const ui = slot === 'player' ? store.getState().playerUi : store.getState().inlineUi;
    if (slot === 'player') {
      const title = refs['prototype-playback-title-options']?.getBoundingClientRect(), multiplayer = refs['prototype-playback-multiplayer']?.getBoundingClientRect();
      if (!f.isCurrent()) return false;
      store.getState().placement({ titleMenuLeft: title ? Math.round((title.left + title.width / 2) * 100) / 100 : null, multiplayerLeft: multiplayer ? Math.round((multiplayer.left + multiplayer.width / 2) * 100) / 100 : null }, f);
    }
    const dialogRect = refs['prototype-inline-preview']?.getBoundingClientRect(), flow = refs['prototype-playback-flow-sidebar'];
    const layout = Object.freeze({ flowWidth: flow && usable(flow) ? flow.getBoundingClientRect().width : 0, commentsWidth: slot === 'player' ? (s as PlayerSnapshot).layout.commentsWidth : 0, dialog: dialogRect ? Object.freeze({ x: dialogRect.left, y: dialogRect.top, width: dialogRect.width, height: dialogRect.height }) : null });
    if (!f.isCurrent()) return false;
    const signature = JSON.stringify({ version: s.version, layout, ids: Object.keys(refs), ui: slot === 'player' ? { flow: (ui as PlayerUi).flowSidebarOpen, menu: (ui as PlayerUi).menu } : ui });
    if (lastCommit.get(slot) !== signature) {
      lastCommit.set(slot, signature);committing = true;
      try { ports.committed?.(slot, Object.freeze({ container: root, refs: Object.freeze(refs), snapshot: s, ui, layout, isCurrent: f.isCurrent })); } catch (failure) { error(failure); }finally { committing = false; }
    }
    const previous = lastSnapshots.get(slot);lastSnapshots.set(slot, s);
    if (slot === 'inline') {
      const dialog = refs['prototype-inline-preview'];if (dialog && (s as InlinePreviewSnapshot).open) observeResize(dialog, f);else clearResize();
      const now = s as InlinePreviewSnapshot, old = previous as InlinePreviewSnapshot | undefined;
      if (now.open && (!old?.open || old.openingKey !== now.openingKey)) {
        inlineCloseSequence++;
        const nativeTarget = ports.inlineReturnFocusTarget?.(), active = nativeTarget || root.ownerDocument.activeElement;
        returnFocus = active && (active as Node).nodeType === 1 && (active as Node).isConnected && !root.contains(active) ? active as HTMLElement : null;
        focus('inline', fence => ref('inline', 'prototype-inline-preview-frame', fence));
      }
    }
    return f.isCurrent();
  }
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.playerSnapshot !== previous.playerSnapshot && !store.getState().fence('player')) clearSchedules('player');
    if (state.inlineSnapshot !== previous.inlineSnapshot) {
      if (!store.getState().fence('inline')) { cancelGeometry();clearResize();clearSchedules('inline'); }
      else if (state.inlineSnapshot?.openingKey !== previous.inlineSnapshot?.openingKey) { cancelGeometry();suppressClick = null; }
    }
  });
  return Object.freeze({
    store,
    configure(next: PlayerControllerPorts) { ports = next;lastCommit.clear(); },
    install(engine: PrototypePlayerEngine | InlinePreviewEngine, slot: PlayerSlot = 'player') { clearSchedules(slot);if (slot === 'inline') cancelGeometry();lifetime[slot]++;if (slot === 'player') store.getState().install(engine as PrototypePlayerEngine);else store.getState().install(engine as InlinePreviewEngine, 'inline'); },
    publish(value?: PlayerSnapshot | InlinePreviewSnapshot | null, slot: PlayerSlot = 'player') { if (slot === 'player') store.getState().publish(value as PlayerSnapshot | null | undefined);else store.getState().publish(value as InlinePreviewSnapshot | null | undefined, 'inline'); },
    render(slot: PlayerSlot, container: HTMLElement) {
      rootBoundaries.get(slot)?.();roots.set(slot, container);attach(container.ownerDocument);lastCommit.delete(slot);
      // Stop only at the owned root's bubble boundary. stopPropagation here
      // leaves same-root React delegation/target preparation available while
      // preventing a later native scene bubble from treating Preview as canvas.
      const isolate = (event: Event) => { const target = elementFor(event);if (roots.get(slot) === container && target && container.contains(target)) event.stopPropagation(); };
      const leave = () => {
        if (disposed || slot !== 'player' || rootBoundaries.get(slot) !== boundary
          || roots.get(slot) !== container || !container.isConnected) return;
        // reveal() pins this event's current native fence and lifetime; its
        // timeout retains the existing menu/modal/focused-control protection.
        reveal(true);
      };
      const boundary = () => { if (slot === 'inline') container.removeEventListener('pointerdown', isolate);else container.removeEventListener('pointerleave', leave); };
      rootBoundaries.set(slot, boundary);
      if (slot === 'inline') container.addEventListener('pointerdown', isolate);else container.addEventListener('pointerleave', leave);
      return () => {
        boundary();if (rootBoundaries.get(slot) !== boundary) return;rootBoundaries.delete(slot);
        if (roots.get(slot) !== container) return;roots.delete(slot);store.getState().cancel(undefined, slot);lastCommit.delete(slot);lastSnapshots.delete(slot);clearSchedules(slot);if (slot === 'inline') { cancelGeometry();clearResize(); }const activeDocs = new Set([...roots.values()].map(root => root.ownerDocument));for (const [doc, cleanup] of documents) if (!activeDocs.has(doc)) { cleanup();documents.delete(doc); }
      };
    },
    commit, playerActions, inlineActions, handleKeyboard, reveal, feedback, beginGeometry, moveGeometry, finishGeometry, cancelGeometry,
    frameEvent(kind: 'load' | 'error', frame: HTMLIFrameElement) { const f = store.getState().fence('inline'), root = roots.get('inline');if (f?.isCurrent() && root?.contains(frame) && frame === ref('inline', 'prototype-inline-preview-frame', f)) ports.inlineFrameEvent?.(kind, frame, f.isCurrent); },
    cancel(slot?: PlayerSlot) { clearSchedules(slot);if (!slot || slot === 'player') clickOrigin = null;if (!slot || slot === 'inline') { cancelGeometry();clearResize();suppressClick = null; }if (slot) lifetime[slot]++;else { lifetime.player++;lifetime.inline++; }store.getState().cancel(undefined, slot); },
    beforeTransition(slot?: PlayerSlot) { clearSchedules(slot);if (!slot || slot === 'player') clickOrigin = null;if (!slot || slot === 'inline') { cancelGeometry();clearResize(); }if (slot) lifetime[slot]++;else { lifetime.player++;lifetime.inline++; }return store.getState().beforeTransition(slot); },
    disconnect(slot?: PlayerSlot) { clearSchedules(slot);if (!slot || slot === 'player') clickOrigin = null;if (!slot || slot === 'inline') { cancelGeometry();clearResize();returnFocus = null;suppressClick = null; }if (slot) lifetime[slot]++;else { lifetime.player++;lifetime.inline++; }lastCommit.clear();lastSnapshots.clear();store.getState().disconnect(slot); },
    dispose() { if (disposed) return;disposed = true;clearSchedules();cancelGeometry();clearResize();lifetime.player++;lifetime.inline++;unsubscribe();for (const cleanup of rootBoundaries.values()) cleanup();rootBoundaries.clear();for (const cleanup of documents.values()) cleanup();documents.clear();roots.clear();clickOrigin = null;returnFocus = null;suppressClick = null;store.getState().disconnect(); },
  });
}
export type PrototypePlayerReactController = ReturnType<typeof createPrototypePlayerReactController>;
export const prototypePlayerReactController = createPrototypePlayerReactController();
