import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { PrototypeState } from './store';
import type { PrototypeCommand, PrototypeMenu } from './types';
import { InspectorPrototype, type InspectorPrototypeActions } from '../../components/organisms/InspectorPrototype';
import { InspectorPrototypeDescription, InspectorPrototypeDeviceMenu } from '../../components/organisms/InspectorPrototypePortals';
import { PrototypeInteractionHost } from './InteractionHost';

type MainPanelAnchorHandoff = { before: string; after: string; element: HTMLElement; root: HTMLElement; carrier: HTMLElement; selector: string };
type MenuAnchor = { token: string; menu: PrototypeMenu; element: HTMLElement; preference: 'selected' | 'first' | 'last'; handoff?: MainPanelAnchorHandoff | null };
type DescriptionAnchor = { token: string; element: HTMLElement; handoff?: MainPanelAnchorHandoff | null };
const resolvedMainPanelAnchors = new WeakSet<MainPanelAnchorHandoff>();
/** A receipt rotation remounts the main Atomic tree to discard its local fields.
 * Only the initiating control may transfer its anchor into that exact remount. */
export function pinPrototypeMainPanelAnchor(before: string, after: string, element: HTMLElement, root: HTMLElement | null, selector: string): MainPanelAnchorHandoff | null {
  const captured = captureMainPanelAnchor(before, element, root, selector);
  return captured && after && after !== before ? { ...captured, after } : null;
}
function captureMainPanelAnchor(before: string, element: HTMLElement, root: HTMLElement | null, selector: string): Omit<MainPanelAnchorHandoff, 'after'> | null {
  const carrier = root?.closest<HTMLElement>('[data-inspector-react-slot="prototype"]');
  if (!before || !root?.isConnected || !carrier?.isConnected
    || !element.isConnected || !root.contains(element) || !element.matches(selector)) return null;
  return { before, element, root, carrier, selector };
}
export function resolvePrototypeMainPanelAnchor(handoff: MainPanelAnchorHandoff, receipt: string, root: HTMLElement | null): HTMLElement | null {
  if (resolvedMainPanelAnchors.has(handoff)) return null;
  resolvedMainPanelAnchors.add(handoff);
  if (receipt !== handoff.after || !root?.isConnected || root === handoff.root
    || handoff.root.isConnected || handoff.element.isConnected || !handoff.carrier.isConnected
    || root.closest('[data-inspector-react-slot="prototype"]') !== handoff.carrier) return null;
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(handoff.selector));
  const candidate = candidates.length === 1 ? candidates[0] : null;
  return candidate?.isConnected ? candidate : null;
}
const mainMenuSelector = (menu: PrototypeMenu) => menu === 'device' || menu === 'model'
  ? `[data-prototype-control="${menu === 'device' ? 'device' : 'device-model'}"]`
  : menu === 'flow-destination' ? '[data-prototype-flow-destination-toggle]' : `[data-prototype-scroll-menu="${menu}"]`;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
function enabledOptions(menu: HTMLElement | null) { return Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled]):not([aria-disabled="true"])') || []); }
function focusOption(menu: HTMLElement | null, preference: 'selected' | 'first' | 'last') {
  const options = enabledOptions(menu), target = preference === 'last' ? options.at(-1) : preference === 'first' ? options[0] : options.find(option => option.getAttribute('aria-selected') === 'true') || options[0];
  for (const option of options) option.tabIndex = option === target ? 0 : -1;
  target?.focus({ preventScroll: true });target?.scrollIntoView({ block: 'nearest' });
}

/** React owns only Prototype presentation/drafts. Every durable edit uses the
 * scalar native command port; private DOM anchors never enter Zustand. */
export function InspectorPrototypeHost({ store }: { store: StoreApi<PrototypeState> }) {
  const state = useStore(store, value => value), { token, snapshot, menu, descriptionEditing } = state;
  const root = useRef<HTMLDivElement>(null), optionMenu = useRef<HTMLDivElement>(null), descriptionDialog = useRef<HTMLDivElement>(null), descriptionContent = useRef<HTMLDivElement>(null);
  const menuAnchor = useRef<MenuAnchor | null>(null), descriptionAnchor = useRef<DescriptionAnchor | null>(null);
  const openingMainPanel = useRef(false), [anchorRevision, setAnchorRevision] = useState(0);
  const descriptionComposing = useRef(false), pendingDescription = useRef<{ token: string; restore: boolean } | null>(null);
  const [placement, setPlacement] = useState<{ menu: CSSProperties; description: CSSProperties }>({ menu: {}, description: {} });
  const current = (receipt: string | null) => !!receipt && store.getState().token === receipt;
  function refocus(receipt: string, target: HTMLElement | null, selector?: string) {
    const doc = root.current?.ownerDocument || target?.ownerDocument, previous = doc?.activeElement;
    doc?.defaultView?.requestAnimationFrame(() => {
      if (!current(receipt) || !doc || doc.activeElement !== previous && doc.activeElement !== doc.body) return;
      const next = selector ? root.current?.querySelector<HTMLElement>(selector) : target;
      if (next?.isConnected) next.focus({ preventScroll: true });
    });
  }
  function closeMenu(restore = true) {
    const held = menuAnchor.current;
    if (!held || !current(held.token) || !store.getState().closeMenu(held.token)) return;
    if (restore) refocus(held.token, held.element);
  }
  function open(next: PrototypeMenu, element: HTMLElement, preference?: 'selected' | 'first' | 'last') {
    if (!token || !element.isConnected || !current(token)) return;
    if (store.getState().menu === next) {
      if (preference) focusOption(optionMenu.current, preference);
      else closeMenu(false);
      return;
    }
    const previous = menuAnchor.current;
    const proof = captureMainPanelAnchor(token, element, root.current, mainMenuSelector(next));
    openingMainPanel.current = true;
    let receipt: string | null;
    try { receipt = store.getState().followUp(token, { kind: 'menu', menu: next }, element); }
    finally { openingMainPanel.current = false; }
    if (!receipt || !current(receipt)) { menuAnchor.current = previous;return; }
    const handoff = receipt === token ? null : proof && { ...proof, after: receipt };
    if (receipt !== token && !handoff) { store.getState().closeMenu(receipt);menuAnchor.current = previous;return; }
    menuAnchor.current = { token: receipt, menu: next, element, preference: preference || 'selected', handoff };
    setAnchorRevision(value => value + 1);
  }
  function command(next: PrototypeCommand, anchor?: HTMLElement) { return !!token && store.getState().command(token, next, anchor); }
  function choose(kind: PrototypeMenu, value: string) {
    if (!token || store.getState().menu !== kind || !current(token)) return;
    const model = store.getState().snapshot, held = menuAnchor.current;
    const options = kind === 'model' ? model?.settings.models : kind === 'position' ? model?.node?.positionOptions : kind === 'overflow' ? model?.node?.overflowOptions : model?.startingPoint?.destinations;
    if (kind === 'device' ? !model?.settings.deviceGroups.some(group => group.some(option => option.value === value)) : !options?.some(option => option.value === value && !option.disabled)) return;
    const next: PrototypeCommand = kind === 'device' ? { kind: 'device', value } : kind === 'model' ? { kind: 'preset', field: 'model', value }
      : kind === 'flow-destination' ? { kind: 'flow-move', destinationId: value } : { kind: 'scroll', field: kind, value };
    if (command(next) && held?.token === token) refocus(token, held.element);
  }
  function menuKeydown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    if (!token || !current(token) || !store.getState().menu || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const options = enabledOptions(event.currentTarget), active = options.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
    let target: HTMLButtonElement | undefined;
    if (event.key === 'ArrowDown') target = options[(active + 1 + options.length) % options.length];
    if (event.key === 'ArrowUp') target = options[(active - 1 + options.length) % options.length];
    if (event.key === 'Home') target = options[0];
    if (event.key === 'End') target = options.at(-1);
    if (target) { event.preventDefault(); for (const option of options) option.tabIndex = option === target ? 0 : -1; target.focus({ preventScroll: true });target.scrollIntoView({ block: 'nearest' }); }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); options[active]?.click(); }
    else if (event.key === 'Escape') { event.preventDefault(); closeMenu(); }
  }
  function finishTitle(commit: boolean, restore: boolean) {
    if (token && store.getState().finishTitle(token, commit) && restore) refocus(token, null, '[data-prototype-flow-title-edit]');
  }
  function beginDescription(element: HTMLElement) {
    if (!token || !element.isConnected || !current(token)) return;
    const previous = descriptionAnchor.current;
    const proof = captureMainPanelAnchor(token, element, root.current, '[data-prototype-flow-description-open]');
    openingMainPanel.current = true;
    let receipt: string | null;
    try { receipt = store.getState().followUp(token, { kind: 'description' }, element); }
    finally { openingMainPanel.current = false; }
    if (!receipt || !current(receipt)) { descriptionAnchor.current = previous;return; }
    const handoff = receipt === token ? null : proof && { ...proof, after: receipt };
    if (receipt !== token && !handoff) { store.getState().finishDescription(receipt, false);descriptionAnchor.current = previous;return; }
    descriptionAnchor.current = { token: receipt, element, handoff };
    setAnchorRevision(value => value + 1);
  }
  function finishDescription(commit: boolean, restore: boolean) {
    const held = descriptionAnchor.current;
    if (!held || !current(held.token) || !store.getState().descriptionEditing) return;
    if (commit && descriptionComposing.current) { pendingDescription.current = { token: held.token, restore };return; }
    pendingDescription.current = null;
    const content = descriptionContent.current;
    if (commit && content) store.getState().updateDescription(held.token, content.innerText, content.innerHTML === '<br>' ? '' : content.innerHTML);
    if (store.getState().finishDescription(held.token, commit) && restore) refocus(held.token, held.element);
  }

  // A layout read follows the actual committed interaction rows, including row
  // replacement after undo/realtime publication. layout() never publishes UI.
  useLayoutEffect(() => {
    if (!token || !snapshot?.visible || !current(token)) return;
    const carrier = root.current?.closest<HTMLElement>('.design-panel.prototype-panel');
    if (carrier) {
      const settings = state.settingsExpanded || !snapshot.node;
      carrier.classList.toggle('prototype-settings-panel', settings);
      carrier.classList.toggle('prototype-node-panel', !settings);
      if (!settings && snapshot.node) carrier.dataset.prototypeNodeId = snapshot.node.id;
      else delete carrier.dataset.prototypeNodeId;
    }
    store.getState().layout(token);
  }, [store, token, snapshot, state.settingsExpanded]);
  useLayoutEffect(() => { descriptionComposing.current = false; pendingDescription.current = null; }, [token, descriptionEditing]);
  useLayoutEffect(() => {
    if (!token || !menu || !root.current || openingMainPanel.current) return;
    const held = menuAnchor.current, doc = root.current.ownerDocument, win = doc.defaultView;
    if (held?.handoff) { const handoff = held.handoff;held.handoff = null;const element = resolvePrototypeMainPanelAnchor(handoff, token, root.current);if (element) held.element = element; }
    if (!held || held.token !== token || held.menu !== menu || !held.element.isConnected || !win) { store.getState().closeMenu(token);return; }
    function place() {
      if (!held || !win || !current(held.token) || !held.element.isConnected) return;
      if (menu !== 'device' && menu !== 'model') return;
      const rect = held.element.getBoundingClientRect(), width = menu === 'device' ? 312 : 118;
      const height = menu === 'device' ? Math.min(782, win.innerHeight - 129) : 16 + (store.getState().snapshot?.settings.models.length || 0) * 24;
      const left = clamp(menu === 'device' ? rect.right - width + 8 : rect.left - 8, 12, win.innerWidth - width - (menu === 'device' ? 8 : 12));
      const top = clamp(menu === 'device' ? rect.top : rect.top - 32, 12, win.innerHeight - height - 12);
      setPlacement(previous => previous.menu.left === left && previous.menu.top === top ? previous : { ...previous, menu: { position: 'fixed', left, top } });
    }
    place();focusOption(optionMenu.current, held.preference);
    const outside = (event: PointerEvent) => { if (!current(token) || menuAnchor.current !== held) return;const target = event.target as Node | null; if (!optionMenu.current?.contains(target) && !held.element.contains(target)) closeMenu(false); };
    const keyboard = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || !current(token) || menuAnchor.current !== held) return;
      const target = event.target as Node | null;
      if (!optionMenu.current?.contains(target) && !held.element.contains(target)) return;
      if (event.key === 'Escape') { event.preventDefault();event.stopPropagation();closeMenu(); }
      else if (event.key === 'Tab') {
        // Start native tab navigation from the trigger after retiring the menu.
        // Do not prevent default or leave focus on a removed portal option.
        if (optionMenu.current?.contains(target) && held.element.isConnected) held.element.focus({ preventScroll: true });
        closeMenu(false);
      }
    };
    const scroll = (event: Event) => { if (!optionMenu.current?.contains(event.target as Node | null)) place(); };
    doc.addEventListener('pointerdown', outside, true);doc.addEventListener('keydown', keyboard, true);win.addEventListener('resize', place);win.addEventListener('scroll', scroll, true);
    return () => { doc.removeEventListener('pointerdown', outside, true);doc.removeEventListener('keydown', keyboard, true);win.removeEventListener('resize', place);win.removeEventListener('scroll', scroll, true); };
  }, [store, token, menu, anchorRevision]);
  useLayoutEffect(() => {
    if (!token || !descriptionEditing || !root.current || openingMainPanel.current) return;
    const held = descriptionAnchor.current, doc = root.current.ownerDocument, win = doc.defaultView;
    if (held?.handoff) { const handoff = held.handoff;held.handoff = null;const element = resolvePrototypeMainPanelAnchor(handoff, token, root.current);if (element) held.element = element; }
    if (!held || held.token !== token || !held.element.isConnected || !win) { store.getState().finishDescription(token, false);return; }
    const place = () => {
      if (!current(held.token) || !held.element.isConnected) return;
      const rect = held.element.getBoundingClientRect(), inspector = root.current?.closest<HTMLElement>('.inspector')?.getBoundingClientRect();
      const left = clamp((inspector?.left ?? rect.left) - 240 - 24, 12, win.innerWidth - 240 - 12), top = clamp(rect.top - 4, 12, win.innerHeight - 238 - 12);
      setPlacement(previous => previous.description.left === left && previous.description.top === top ? previous : { ...previous, description: { position: 'fixed', left, top } });
    };
    const outside = (event: PointerEvent) => { if (!current(token) || descriptionAnchor.current !== held) return;const target = event.target as Node | null;if (!descriptionDialog.current?.contains(target) && !held.element.contains(target)) finishDescription(true, false); };
    const scroll = (event: Event) => { if (!descriptionDialog.current?.contains(event.target as Node | null)) place(); };
    place();doc.addEventListener('pointerdown', outside, true);win.addEventListener('resize', place);win.addEventListener('scroll', scroll, true);
    return () => { doc.removeEventListener('pointerdown', outside, true);win.removeEventListener('resize', place);win.removeEventListener('scroll', scroll, true); };
  }, [store, token, descriptionEditing, anchorRevision]);

  if (!token || !snapshot?.visible) return null;
  const doc = root.current?.ownerDocument || document;
  const actions: InspectorPrototypeActions = { command, open, choose, keydown: menuKeydown,
    beginTitle: () => { const anchor = root.current?.querySelector<HTMLElement>('[data-prototype-flow-title-edit]');if (anchor) store.getState().followUp(token, { kind: 'title' }, anchor); }, updateTitle: value => { store.getState().updateTitle(token, value); }, finishTitle, beginDescription,
    showSettings: () => { if (store.getState().showSettings(token) && current(token)) { store.getState().cancelInteractions();refocus(token, null, '[data-prototype-control="device"]'); } },
    dismiss: id => { store.getState().dismissHint(token, id); } };
  return <div style={{ display: 'contents' }} data-inspector-prototype-host="react"
    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()} onInput={event => event.stopPropagation()} onChange={event => event.stopPropagation()}
    onFocus={event => event.stopPropagation()} onBlur={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
    onFocusCapture={event => { const option = event.target as HTMLElement;if (!current(token) || !optionMenu.current?.contains(option) || option.getAttribute('role') !== 'option') return;for (const element of enabledOptions(optionMenu.current)) element.tabIndex = element === option ? 0 : -1; }}>
    <InspectorPrototype key={token} state={state} actions={actions} rootRef={root} menuRef={optionMenu} />
    <PrototypeInteractionHost store={store} panelRef={root} />
    {((menu === 'device' || menu === 'model') || descriptionEditing) && createPortal(<div className="design-flyout-root" data-inspector-prototype="react" data-inspector-prototype-menus="react">
    {(menu === 'device' || menu === 'model') && <InspectorPrototypeDeviceMenu menu={menu} settings={snapshot.settings} placement={placement.menu} menuRef={optionMenu} choose={value => choose(menu, value)} keydown={menuKeydown} />}
    {descriptionEditing && snapshot.startingPoint && <InspectorPrototypeDescription key={token} start={snapshot.startingPoint} placement={placement.description} dialogRef={descriptionDialog} contentRef={descriptionContent}
      current={() => current(token) && store.getState().descriptionEditing} update={(text, html) => { store.getState().updateDescription(token, text, html); }} finish={finishDescription}
      composition={active => { if (!current(token) || !store.getState().descriptionEditing) return;descriptionComposing.current = active;const pending = pendingDescription.current;if (!active && pending?.token === token) finishDescription(true, pending.restore); }} />}
    </div>, doc.body)}
  </div>;
}
