import { createStore } from 'zustand/vanilla';
import type { InlinePreviewCommand, InlinePreviewEngine, InlinePreviewSnapshot, InlinePreviewUi, PlayerAccessibilityOption, PlayerCommand, PlayerExecutionResult, PlayerHrefIntent, PlayerNativeEngine, PlayerNativeToken, PlayerNativeView, PlayerRichNode, PlayerSemanticNode, PlayerSnapshot, PlayerUi, PlayerUiCommand, PrototypePlayerEngine } from './types';
import { capturePlayerHrefIntent } from '../../../viewer-app/prototype-player-href-intent.js';

export type PlayerSlot = 'player' | 'inline';
/** A locally pinned read-only lifetime. Calling it cannot capture or renew. */
export interface PlayerUiFence { readonly isCurrent: () => boolean }
export interface PlayerRunCompletion { readonly accepted: boolean; readonly fence: PlayerUiFence | null }
export interface PrototypePlayerState {
  playerSnapshot: PlayerSnapshot | null; playerUi: PlayerUi; playerPending: boolean;
  inlineSnapshot: InlinePreviewSnapshot | null; inlineUi: InlinePreviewUi; inlinePending: boolean;
  install(engine: PrototypePlayerEngine, slot?: 'player'): void;
  install(engine: InlinePreviewEngine, slot: 'inline'): void;
  publish(snapshot?: PlayerSnapshot | null, slot?: 'player'): void;
  publish(snapshot: InlinePreviewSnapshot | null | undefined, slot: 'inline'): void;
  begin(command: PlayerCommand, version: number, slot?: 'player'): string | null;
  begin(command: InlinePreviewCommand, version: number, slot: 'inline'): string | null;
  run(command: PlayerCommand, version: number, receipt?: string, slot?: 'player'): Promise<boolean>;
  run(command: InlinePreviewCommand, version: number, receipt: string | undefined, slot: 'inline'): Promise<boolean>;
  runGuarded(command: PlayerCommand, version: number, receipt?: string, slot?: 'player'): Promise<PlayerRunCompletion>;
  runGuarded(command: InlinePreviewCommand, version: number, receipt: string | undefined, slot: 'inline'): Promise<PlayerRunCompletion>;
  cancel(receipt?: string, slot?: PlayerSlot): void;
  /** Releases only an unconsumed pointer command; retained views are unchanged. */
  cancelPrepared(slot: PlayerSlot): void;
  disconnect(slot?: PlayerSlot): void;
  beforeTransition(slot?: PlayerSlot): boolean;
  changeUi(command: PlayerUiCommand, version: number): boolean;
  roving(key: string): boolean;
  reveal(visible: boolean): boolean;
  placement(patch: { titleMenuLeft?: number | null; multiplayerLeft?: number | null }, fence: PlayerUiFence): boolean;
  feedback(kind: 'scale' | 'hide-ui' | 'copy' | null, text: string): boolean;
  inlineGeometry(patch: Partial<InlinePreviewUi>, fence: PlayerUiFence): boolean;
  fence(slot?: PlayerSlot): PlayerUiFence | null;
  /** Synchronous browser-default permission; never captures an effect or view. */
  allowHref(intent: PlayerHrefIntent, version: number): boolean;
}
const text = (value: unknown): string => { if (typeof value !== 'string') throw new TypeError('Invalid Player text');return value; };
const flag = (value: unknown): boolean => { if (typeof value !== 'boolean') throw new TypeError('Invalid Player flag');return value; };
const finite = (value: unknown): number => { if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('Invalid Player number');return value; };
const integer = (value: unknown): number => { const n = finite(value);if (!Number.isSafeInteger(n) || n < 0) throw new TypeError('Invalid Player index');return n; };
const enumValue = <T extends string>(value: T, choices: readonly T[]): T => { if (!choices.includes(value)) throw new TypeError('Invalid Player enum');return value; };
const scales = ['fit', 'fill', 'actual', 'width', 'responsive'] as const;
const accessibilityKeys: readonly PlayerAccessibilityOption[] = ['screenReaders', 'underlineLinks', 'simplifyActionsFocus', 'enhancedContrast', 'ignoreTextFieldShortcuts', 'rotateLayersShortcut', 'autoFollowSpotlight'];
const initialPlayerUi = (): PlayerUi => Object.freeze({ menu: null, advanced: null, accessibilityOpen: false, flowSidebarOpen: false, spotlightActive: false, chromeVisible: false, titleMenuLeft: null, multiplayerLeft: null, rovingKey: '', offlineStatusOpen: false, feedback: Object.freeze({ kind: null, text: '' }) });
const initialInlineUi = (): InlinePreviewUi => Object.freeze({ left: null, top: null, width: null, height: null, dragging: false, resizing: false });
function rich(value: PlayerRichNode, budget: { remaining: number }, depth = 0): PlayerRichNode {
  if (--budget.remaining < 0 || depth > 128) throw new TypeError('Player rich tree exceeds display budget');
  if (value.kind === 'text') return Object.freeze({ key: text(value.key), kind: 'text', text: text(value.text) });
  return Object.freeze({ key: text(value.key), kind: enumValue(value.kind, ['p', 'br', 'div', 'strong', 'b', 'ul', 'ol', 'li', 'a']), href: text(value.href), children: Object.freeze(value.children.map(child => rich(child, budget, depth + 1))) });
}
function semantic(value: PlayerSemanticNode, budget: { remaining: number }, depth = 0): PlayerSemanticNode {
  if (--budget.remaining < 0 || depth > 256) throw new TypeError('Player semantic tree exceeds display budget');
  return Object.freeze({ key: text(value.key), kind: enumValue(value.kind, ['article', 'paragraph', 'text', 'image', 'hyperlink', 'interaction']), role: text(value.role), nodeId: text(value.nodeId), name: text(value.name), text: text(value.text), href: text(value.href), openInNewTab: flag(value.openInNewTab), children: Object.freeze(value.children.map(child => semantic(child, budget, depth + 1))) });
}
/** Only declared scalar fields cross into state; source references and opaque
 * native view/token objects are never recursively copied from native results. */
export function copyPlayerSnapshot(v: PlayerSnapshot): PlayerSnapshot {
  const c = v.context, h = v.header, n = v.navigation, f = v.flows, o = v.options, d = v.device, a = v.accessibility;
  const settings = Object.freeze({ screenReaders: flag(a.settings.screenReaders), underlineLinks: flag(a.settings.underlineLinks), simplifyActionsFocus: flag(a.settings.simplifyActionsFocus), enhancedContrast: flag(a.settings.enhancedContrast), ignoreTextFieldShortcuts: flag(a.settings.ignoreTextFieldShortcuts), rotateLayersShortcut: flag(a.settings.rotateLayersShortcut), autoFollowSpotlight: flag(a.settings.autoFollowSpotlight) });
  const ids = new Set<string>();
  const startup = Object.prototype.hasOwnProperty.call(v, 'startupUi') ? v.startupUi : { flowSidebarOpen: false, chromeVisible: false };
  if (!startup || typeof startup !== 'object' || Array.isArray(startup) || Object.keys(startup).sort().join('|') !== 'chromeVisible|flowSidebarOpen') throw new TypeError('Invalid Player startup UI');
  return Object.freeze({ version: integer(v.version), context: Object.freeze({ scopeKey: text(c.scopeKey), sessionKey: text(c.sessionKey), surface: enumValue(c.surface, ['design', 'prototype']), mode: c.mode === null ? null : enumValue(c.mode, ['present', 'preview']), embedded: flag(c.embedded), available: flag(c.available) }), visible: flag(v.visible),
    startupUi: Object.freeze({ flowSidebarOpen: flag(startup.flowSidebarOpen), chromeVisible: flag(startup.chromeVisible) }),
    header: Object.freeze({ title: text(h.title), filesHref: text(h.filesHref), editorHref: text(h.editorHref), editorAction: enumValue(h.editorAction, ['navigate', 'exit']), identityName: text(h.identityName), identityInitial: text(h.identityInitial) }),
    navigation: Object.freeze({ frameKey: text(n.frameKey), frameId: text(n.frameId), frameName: text(n.frameName), index: integer(n.index), count: integer(n.count), previousEnabled: flag(n.previousEnabled), nextEnabled: flag(n.nextEnabled), restartEnabled: flag(n.restartEnabled), exitEnabled: flag(n.exitEnabled), controlsVisible: flag(n.controlsVisible), counterVisible: flag(n.counterVisible), leadingDividerVisible: flag(n.leadingDividerVisible), trailingDividerVisible: flag(n.trailingDividerVisible) }),
    flows: Object.freeze({ available: flag(f.available), anonymousDeepLink: flag(f.anonymousDeepLink), catalogKey: text(f.catalogKey), entries: Object.freeze(f.entries.map(entry => { const key = text(entry.key);if (!key || ids.has(key)) throw new TypeError('Duplicate Player Flow key');ids.add(key);return Object.freeze({ key, nodeId: text(entry.nodeId), name: text(entry.name), active: flag(entry.active) }); })), activeNodeId: text(f.activeNodeId), description: Object.freeze(f.description.map(node => rich(node, { remaining: 10000 }))) }),
    options: Object.freeze({ scaleMode: enumValue(o.scaleMode, scales), contentScaling: enumValue(o.contentScaling, ['fixed', 'responsive']), uiHidden: flag(o.uiHidden), shortcuts: flag(o.shortcuts), hints: flag(o.hints) }),
    device: Object.freeze({ available: flag(d.available), label: text(d.label), defaultLabel: text(d.defaultLabel), presetId: text(d.presetId), width: finite(d.width), height: finite(d.height), frameAvailable: flag(d.frameAvailable), frameShown: flag(d.frameShown), nextScaleMode: enumValue(d.nextScaleMode, ['fit', 'fill', 'actual']) }),
    accessibility: Object.freeze({ settings, enabled: flag(a.enabled), statusText: text(a.statusText), semanticKey: text(a.semanticKey), tree: a.tree ? semantic(a.tree, { remaining: 20000 }) : null }),
    layout: Object.freeze({ footerCenterOffset: finite(v.layout.footerCenterOffset), commentsWidth: finite(v.layout.commentsWidth) }),
    fullscreen: Object.freeze({ available: flag(v.fullscreen.available), enabled: flag(v.fullscreen.enabled) }),
    offline: Object.freeze({ available: flag(v.offline.available), requestKey: text(v.offline.requestKey), phase: enumValue(v.offline.phase, ['idle', 'preparing', 'ready', 'error']), error: text(v.offline.error) }),
    shared: Object.freeze({ shareAvailable: flag(v.shared.shareAvailable), commentsAvailable: flag(v.shared.commentsAvailable), commentsOpen: flag(v.shared.commentsOpen) }),
    loading: Object.freeze({ phase: enumValue(v.loading.phase, ['idle', 'loading', 'error', 'revoked']), title: text(v.loading.title), message: text(v.loading.message) }),
  });
}
export function copyInlinePreviewSnapshot(v: InlinePreviewSnapshot): InlinePreviewSnapshot {
  const rect = (r: NonNullable<InlinePreviewSnapshot['geometry']>['deviceRect']) => r ? Object.freeze({ x: finite(r.x), y: finite(r.y), width: finite(r.width), height: finite(r.height) }) : null;
  const g = v.geometry;
  return Object.freeze({ version: integer(v.version), scopeKey: text(v.scopeKey), openingKey: text(v.openingKey), childKey: text(v.childKey), available: flag(v.available), open: flag(v.open), nodeId: text(v.nodeId), pageId: text(v.pageId), name: text(v.name), previewHref: text(v.previewHref), presentHref: text(v.presentHref),
    load: Object.freeze({ phase: enumValue(v.load.phase, ['idle', 'loading', 'ready', 'error']), message: text(v.load.message) }),
    navigation: Object.freeze({ frameId: text(v.navigation.frameId), previousEnabled: flag(v.navigation.previousEnabled), nextEnabled: flag(v.navigation.nextEnabled) }),
    geometry: g ? Object.freeze({ mode: enumValue(g.mode, ['presentation', 'custom', 'preset']), dialogWidth: finite(g.dialogWidth), dialogHeight: finite(g.dialogHeight), deviceRect: rect(g.deviceRect), contentRect: rect(g.contentRect), sourceImageRect: rect(g.sourceImageRect), frameHref: text(g.frameHref), presetId: text(g.presetId), styleName: text(g.styleName), frameTransform: text(g.frameTransform) }) : null,
    controls: Object.freeze({ previous: flag(v.controls.previous), next: flag(v.controls.next), restart: flag(v.controls.restart), retry: flag(v.controls.retry), present: flag(v.controls.present), close: flag(v.controls.close) }),
  });
}
function playerCommand(c: PlayerCommand, s: PlayerSnapshot): PlayerCommand | null {
  if (!c || !s.visible || !s.context.available) return null;
  switch (c.kind) {
    case 'adjacent': return (c.offset === -1 && s.navigation.previousEnabled || c.offset === 1 && s.navigation.nextEnabled) ? Object.freeze({ kind: c.kind, offset: c.offset }) : null;
    case 'back': return s.navigation.previousEnabled ? Object.freeze({ kind: c.kind }) : null;
    case 'restart': return s.navigation.restartEnabled ? Object.freeze({ kind: c.kind }) : null;
    case 'exit': return s.navigation.exitEnabled ? Object.freeze({ kind: c.kind }) : null;
    case 'open-editor': return s.header.editorAction === 'exit' || !!s.header.editorHref ? Object.freeze({ kind: c.kind }) : null;
    case 'open-share': return s.shared.shareAvailable ? Object.freeze({ kind: c.kind }) : null;
    case 'copy-link': return Object.freeze({ kind: c.kind });
    case 'prepare-offline': return s.offline.available && ['idle', 'error'].includes(s.offline.phase) ? Object.freeze({ kind: c.kind }) : null;
    case 'set-offline': return s.offline.available && typeof c.available === 'boolean' && Object.keys(c).sort().join('|') === 'available|kind'
      && (c.available ? ['idle', 'error'] : ['preparing', 'ready']).includes(s.offline.phase) ? Object.freeze({ kind: c.kind, available: c.available }) : null;
    case 'cancel-offline': return typeof c.requestKey === 'string' && c.requestKey === s.offline.requestKey && ['preparing', 'error'].includes(s.offline.phase) ? Object.freeze({ kind: c.kind, requestKey: c.requestKey }) : null;
    case 'start-flow': return s.flows.available && c.catalogKey === s.flows.catalogKey && s.flows.entries.some(e => e.key === c.entryKey && e.nodeId === c.nodeId) ? Object.freeze({ kind: c.kind, entryKey: c.entryKey, nodeId: c.nodeId, catalogKey: c.catalogKey }) : null;
    case 'set-scale': return scales.includes(c.mode) && typeof c.showStatus === 'boolean' ? Object.freeze({ kind: c.kind, mode: c.mode, showStatus: c.showStatus }) : null;
    case 'set-content-scaling': return ['fixed', 'responsive'].includes(c.mode) ? Object.freeze({ kind: c.kind, mode: c.mode }) : null;
    case 'set-device-frame': return s.device.frameAvailable && typeof c.shown === 'boolean' ? Object.freeze({ kind: c.kind, shown: c.shown }) : null;
    case 'set-ui-hidden': return typeof c.hidden === 'boolean' ? Object.freeze({ kind: c.kind, hidden: c.hidden }) : null;
    case 'set-policy': return ['shortcuts', 'hints'].includes(c.option) && typeof c.enabled === 'boolean' ? Object.freeze({ kind: c.kind, option: c.option, enabled: c.enabled }) : null;
    case 'set-accessibility': return accessibilityKeys.includes(c.option) && typeof c.enabled === 'boolean' ? Object.freeze({ kind: c.kind, option: c.option, enabled: c.enabled }) : null;
    case 'activate-semantic': { const find = (n: PlayerSemanticNode | null): boolean => !!n && (n.key === c.entryKey && ['hyperlink', 'interaction'].includes(n.kind) || n.children.some(find));return s.accessibility.enabled && c.semanticKey === s.accessibility.semanticKey && find(s.accessibility.tree) ? Object.freeze({ kind: c.kind, entryKey: c.entryKey, semanticKey: c.semanticKey }) : null; }
    case 'set-comments': return s.shared.commentsAvailable && typeof c.open === 'boolean' ? Object.freeze({ kind: c.kind, open: c.open }) : null;
    case 'fullscreen': return s.fullscreen.available && typeof c.enabled === 'boolean' ? Object.freeze({ kind: c.kind, enabled: c.enabled }) : null;
    default: return null;
  }
}
function inlineCommand(c: InlinePreviewCommand, s: InlinePreviewSnapshot): InlinePreviewCommand | null {
  if (!c || !s.available || !s.open || !['previous', 'next', 'restart', 'retry', 'present', 'close'].includes(c.kind) || !s.controls[c.kind]) return null;
  if ((c.kind === 'previous' && !s.navigation.previousEnabled) || (c.kind === 'next' && !s.navigation.nextEnabled) || (c.kind === 'restart' && s.load.phase !== 'ready') || (c.kind === 'retry' && s.load.phase === 'ready')) return null;
  return Object.freeze({ kind: c.kind });
}
interface Lease<C> { readonly owner: PlayerNativeEngine<unknown, C>; readonly epoch: number; readonly token: PlayerNativeToken; readonly view: PlayerNativeView; readonly receipt: string; readonly command: C; readonly version: number; readonly abort: AbortController; consumed: boolean; released: boolean }
/** Injected engines still own all native effects. Protocol acceptance here is
 * not evidence of clipboard/fullscreen/download achievement or native ACK. */
export function createPrototypePlayerStore(report: (error: unknown) => void = error => console.warn('Player UI command failed', error)) {
  const error = (value: unknown) => { try { report(value); } catch { /* reports cannot prolong work */ } };
  let sequence = 0, receiptSequence = 0;const issuedFences = new WeakMap<PlayerUiFence, PlayerSlot>();
  const store = createStore<PrototypePlayerState>((set, get) => ({
    playerSnapshot: null, playerUi: initialPlayerUi(), playerPending: false, inlineSnapshot: null, inlineUi: initialInlineUi(), inlinePending: false,
    install(engine: PrototypePlayerEngine | InlinePreviewEngine, slot: PlayerSlot = 'player') { if (slot === 'player') player.install(engine as PrototypePlayerEngine);else inline.install(engine as InlinePreviewEngine); },
    publish(snapshot?: PlayerSnapshot | InlinePreviewSnapshot | null, slot: PlayerSlot = 'player') { if (slot === 'player') player.publish(snapshot as PlayerSnapshot | null | undefined);else inline.publish(snapshot as InlinePreviewSnapshot | null | undefined); },
    begin(command: PlayerCommand | InlinePreviewCommand, version: number, slot: PlayerSlot = 'player') { return slot === 'player' ? player.begin(command as PlayerCommand, version) : inline.begin(command as InlinePreviewCommand, version); },
    run(command: PlayerCommand | InlinePreviewCommand, version: number, receipt?: string, slot: PlayerSlot = 'player') { return slot === 'player' ? player.run(command as PlayerCommand, version, receipt) : inline.run(command as InlinePreviewCommand, version, receipt); },
    async runGuarded(command: PlayerCommand | InlinePreviewCommand, version: number, receipt?: string, slot: PlayerSlot = 'player') {
      let completion: PlayerUiFence | null = null;const accepted = slot === 'player' ? await player.run(command as PlayerCommand, version, receipt, fence => { completion = fence; }) : await inline.run(command as InlinePreviewCommand, version, receipt, fence => { completion = fence; });
      return Object.freeze({ accepted, fence: completion });
    },
    cancel(receipt, slot) { if (!slot || slot === 'player') player.cancel(receipt);if (!slot || slot === 'inline') inline.cancel(receipt); },
    cancelPrepared(slot) { if (slot === 'player') player.cancelPrepared();if (slot === 'inline') inline.cancelPrepared(); },
    disconnect(slot) { if (!slot || slot === 'player') player.disconnect();if (!slot || slot === 'inline') inline.disconnect(); },
    beforeTransition(slot) { get().cancel(undefined, slot);return true; },
    fence(slot = 'player') { return slot === 'player' ? player.fence() : inline.fence(); },
    allowHref(intent, version) { return player.allowHref(intent, version); },
    changeUi(command, version) {
      const s = get().playerSnapshot, previous = get().playerUi, fence = player.fence();
      if (!s || s.version !== version || !s.visible || !s.context.available || !fence?.isCurrent() || get().playerPending) return false;
      let next: PlayerUi = previous;
      switch (command.kind) {
        case 'menu': if (command.menu !== null && !['title', 'multiplayer', 'device', 'options'].includes(command.menu) || s.options.uiHidden || command.menu === 'device' && !s.device.available) return false;next = { ...previous, menu: command.menu, advanced: null, rovingKey: '', chromeVisible: true };break;
        case 'advanced': if (command.menu !== null && (!['device', 'options'].includes(command.menu) || command.menu !== previous.menu)) return false;next = { ...previous, advanced: command.menu, rovingKey: '' };break;
        case 'accessibility-dialog': if (typeof command.open !== 'boolean') return false;next = { ...previous, accessibilityOpen: command.open, menu: null, advanced: null, chromeVisible: true, rovingKey: '' };break;
        case 'flow-sidebar': if (typeof command.open !== 'boolean' || command.open && (!s.flows.available || s.context.mode !== 'present')) return false;next = { ...previous, flowSidebarOpen: command.open, chromeVisible: true };break;
        case 'spotlight': if (typeof command.active !== 'boolean') return false;next = { ...previous, spotlightActive: command.active, menu: null, advanced: null, chromeVisible: true };break;
        case 'skip-content': return true;
        case 'dismiss-feedback': next = { ...previous, feedback: Object.freeze({ kind: null, text: '' }) };break;
        case 'close-transient': next = { ...previous, menu: null, advanced: null, accessibilityOpen: false, offlineStatusOpen: false, rovingKey: '' };break;
        default: return false;
      }
      if (!fence.isCurrent()) return false;player.cancelPrepared();set({ playerUi: Object.freeze(next) });return true;
    },
    roving(key) { const f = player.fence();if (typeof key !== 'string' || !f?.isCurrent()) return false;set({ playerUi: Object.freeze({ ...get().playerUi, rovingKey: key }) });return f.isCurrent(); },
    reveal(visible) { const f = player.fence();if (typeof visible !== 'boolean' || !f?.isCurrent()) return false;set({ playerUi: Object.freeze({ ...get().playerUi, chromeVisible: visible }) });return f.isCurrent(); },
    placement(patch, fence) {
      if (!fence || issuedFences.get(fence) !== 'player' || !fence.isCurrent()) return false;const previous = get().playerUi;
      for (const value of [patch.titleMenuLeft, patch.multiplayerLeft]) if (value !== undefined && value !== null && !Number.isFinite(value)) return false;
      const next = Object.freeze({ ...previous, titleMenuLeft: patch.titleMenuLeft === undefined ? previous.titleMenuLeft : patch.titleMenuLeft, multiplayerLeft: patch.multiplayerLeft === undefined ? previous.multiplayerLeft : patch.multiplayerLeft });
      if (!fence.isCurrent()) return false;if (next.titleMenuLeft !== previous.titleMenuLeft || next.multiplayerLeft !== previous.multiplayerLeft) set({ playerUi: next });return fence.isCurrent();
    },
    feedback(kind, value) { const f = player.fence();if (kind !== null && !['scale', 'hide-ui', 'copy'].includes(kind) || typeof value !== 'string' || !f?.isCurrent()) return false;set({ playerUi: Object.freeze({ ...get().playerUi, feedback: Object.freeze({ kind, text: value }) }) });return f.isCurrent(); },
    inlineGeometry(patch, fence) {
      if (!fence || issuedFences.get(fence) !== 'inline' || !fence.isCurrent() || !get().inlineSnapshot?.open) return false;
      const prior = get().inlineUi, next = { ...prior };
      for (const key of ['left', 'top', 'width', 'height'] as const) if (patch[key] !== undefined) { const value = patch[key];if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || (key === 'width' || key === 'height') && value <= 0)) return false;next[key] = value; }
      for (const key of ['dragging', 'resizing'] as const) if (patch[key] !== undefined) { if (typeof patch[key] !== 'boolean') return false;next[key] = patch[key]; }
      if (!fence.isCurrent()) return false;set({ inlineUi: Object.freeze(next) });return fence.isCurrent();
    },
  }));
  function core<T extends PlayerSnapshot | InlinePreviewSnapshot, C>(slot: PlayerSlot, copy: (s: T) => T, command: (c: C, s: T) => C | null) {
    let engine: PlayerNativeEngine<T, C> | null = null, view: PlayerNativeView | null = null, held: Lease<C> | null = null, executing: Lease<C> | null = null;
    let epoch = 0, reading = false, capturing = false, cancelling = false, queued = false, serialized = '', scope = '', opening = '', startupConsumed = false;
    const snapshot = () => (slot === 'player' ? store.getState().playerSnapshot : store.getState().inlineSnapshot) as T | null;
    const pending = (value: boolean) => store.setState(slot === 'player' ? { playerPending: value } : { inlinePending: value });
    const display = (value: T | null) => store.setState(slot === 'player' ? { playerSnapshot: value as PlayerSnapshot | null } : { inlineSnapshot: value as InlinePreviewSnapshot | null });
    const resetUi = () => store.setState(slot === 'player' ? { playerUi: initialPlayerUi() } : { inlineUi: initialInlineUi() });
    const own = (lease: Lease<C>) => engine === lease.owner && epoch === lease.epoch && !lease.released && !lease.abort.signal.aborted;
    const safeReleaseView = (owner: PlayerNativeEngine<T, C>, value: PlayerNativeView) => { try { owner.releaseView(value); } catch (failure) { error(failure); } };
    const dropView = () => { const old = view;view = null;if (old && engine) safeReleaseView(engine, old); };
    const release = (lease: Lease<C>) => { if (lease.released) return;lease.released = true;lease.abort.abort();try { lease.owner.release(lease.token); } catch (failure) { error(failure); } };
    function cancelPrepared() { const old = held;held = null;if (old) release(old); }
    function retire(nativeCancel = false) {
      epoch++;const old = new Set([held, executing]);held = null;executing = null;for (const lease of old) if (lease) release(lease);pending(false);
      if (nativeCancel && engine && !cancelling) { cancelling = true;try { engine.cancel(); } catch (failure) { error(failure); }finally { cancelling = false; } }dropView();
    }
    const current = (owner: PlayerNativeEngine<T, C>, value: PlayerNativeView, stamp: number) => { try { return engine === owner && epoch === stamp && view === value && owner.current(value) === true && engine === owner && epoch === stamp && view === value; } catch (failure) { error(failure);return false; } };
    function fence(): PlayerUiFence | null { if (!engine || !view) return null;const owner = engine, value = view, stamp = epoch;if (!current(owner, value, stamp)) return null;const result = Object.freeze({ isCurrent: () => current(owner, value, stamp) });issuedFences.set(result, slot);return result; }
    function allowHref(value: PlayerHrefIntent, version: number): boolean {
      if (slot !== 'player' || !engine || !view) return false;
      const owner = engine as PrototypePlayerEngine, pinnedView = view, stamp = epoch, presented = snapshot() as PlayerSnapshot | null;
      const pinned = () => engine === owner && view === pinnedView && epoch === stamp && snapshot() === presented
        && !!presented && presented.version === version && presented.visible && presented.context.available;
      try {
        if (!pinned()) return false;
        const intent = capturePlayerHrefIntent(value), navigation = owner.navigationCurrent;
        if (!intent || typeof navigation !== 'function' || !pinned()) return false;
        const contains = (node: PlayerRichNode): boolean => node.kind !== 'text'
          && (node.kind === 'a' && node.key === (intent.kind === 'flow-description' ? intent.entryKey : '') && node.href === intent.href || node.children.some(contains));
        const declared = intent.kind === 'files' ? presented!.header.filesHref === intent.href : presented!.flows.description.some(contains);
        // Generic current(view) and pending are deliberately not browser href
        // authority: native navigationCurrent owns opening/access/link validity.
        return declared && pinned() && navigation.call(owner, pinnedView, intent) === true && pinned()
          && navigation.call(owner, pinnedView, intent) === true && pinned();
      } catch { return false; }
    }
    function apply(value: T, nextView: PlayerNativeView, owned = false) {
      const owner = engine, stamp = epoch, s = copy(value), key = JSON.stringify({ ...s, version: 0 });
      if (!owner || owner.current(nextView) !== true || engine !== owner || epoch !== stamp) throw new TypeError('Retired Player presentation');
      const nextScope = 'context' in s ? s.context.scopeKey : s.scopeKey, nextOpening = 'context' in s ? s.context.sessionKey : s.openingKey;
      const changedScope = scope !== nextScope, changedOpening = opening !== nextOpening;
      let appliedStamp = stamp;
      if (changedScope || changedOpening && !owned) { epoch++;appliedStamp = epoch;cancelPrepared();startupConsumed = false;resetUi(); }
      if (engine !== owner || epoch !== appliedStamp) throw new TypeError('Retired Player opening');
      if (owned) startupConsumed = true;
      scope = nextScope;opening = nextOpening;
      if (serialized === key && view && engine && engine.current(view) === true) { if (nextView !== view) safeReleaseView(engine, nextView);return; }
      cancelPrepared();dropView();view = nextView;serialized = key;const displayed: T = { ...s, version: ++sequence };Object.freeze(displayed);display(displayed);
      if (slot === 'player') {
        if (engine !== owner || epoch !== appliedStamp || view !== nextView || owner.current(nextView) !== true || engine !== owner || epoch !== appliedStamp || view !== nextView) throw new TypeError('Retired Player startup');
        const p = s as PlayerSnapshot, ui = store.getState().playerUi;
        const initialize = !startupConsumed && !owned && p.visible && p.context.available && p.loading.phase === 'idle';
        if (initialize) startupConsumed = true;
        const next = { ...ui, ...(initialize ? p.startupUi : {}), offlineStatusOpen: ['preparing', 'error'].includes(p.offline.phase), menu: p.options.uiHidden ? null : ui.menu, advanced: p.options.uiHidden ? null : ui.advanced };
        store.setState({ playerUi: Object.freeze(next) });
      }
    }
    function publish(_value?: T | null) {
      if (!engine) return;
      if (executing) {
        const lease = executing;
        try { if (lease.owner.tokenCurrent(lease.token) !== true || !own(lease)) retire(); } catch (failure) { error(failure);retire(); }
        if (executing) { queued = true;return; }
      }
      if (reading || capturing) { queued = true;return; }
      reading = true;const owner = engine, stamp = epoch;let result: ReturnType<typeof owner.read> = null;
      try {
        result = owner.read();
        if (owner !== engine || stamp !== epoch) { if (result) safeReleaseView(owner, result.view);return; }
        if (!result || owner.current(result.view) !== true || owner !== engine || stamp !== epoch) { if (result) safeReleaseView(owner, result.view);retire();serialized = '';display(null);return; }
        // Supplied display values never manufacture native authority. The paired
        // actual native read owns both detached projection and private view.
        apply(result.snapshot, result.view);
      } catch (failure) { error(failure);if (result && result.view !== view) safeReleaseView(owner, result.view);if (owner === engine && stamp === epoch) { retire();serialized = '';display(null); } }
      finally { reading = false;if (queued && !executing && engine) { queued = false;publish(); } }
    }
    function begin(c: C, version: number): string | null {
      const s = snapshot();if (reading || capturing || executing || !engine || !view || !s || s.version !== version) return null;
      const captured = command(c, s), owner = engine, sourceView = view, stamp = epoch;if (!captured || !current(owner, sourceView, stamp)) return null;
      cancelPrepared();capturing = true;let token: PlayerNativeToken | null = null, lease: Lease<C> | null = null;
      try {
        token = owner.capture(sourceView, captured);
        if (!token || typeof token !== 'object' || typeof token.id !== 'string' || !token.id) return null;
        lease = { owner: owner as PlayerNativeEngine<unknown, C>, epoch: stamp, token, view: sourceView, command: captured, version, receipt: `player-${slot}-${++receiptSequence}`, abort: new AbortController(), released: false, consumed: false };
        held = lease;
        if (!current(owner, sourceView, stamp) || !own(lease) || held !== lease || owner.tokenCurrent(token) !== true || snapshot()?.version !== version) { if (held === lease) held = null;release(lease);return null; }
        return lease.receipt;
      } catch (failure) { error(failure);if (lease) { if (held === lease) held = null;release(lease); } else if (token) { try { owner.release(token); } catch (e) { error(e); } }return null; }
      finally { capturing = false;if (queued && !executing) { queued = false;publish(); } }
    }
    async function run(c: C, version: number, receipt?: string, onAccepted?: (fence: PlayerUiFence | null) => void): Promise<boolean> {
      if (reading || capturing || executing) return false;
      const received = receipt === undefined ? begin(c, version) : receipt, s = snapshot(), lease = held;
      if (!received || !lease || lease.receipt !== received || lease.consumed || lease.version !== version || !s || s.version !== version || !own(lease)) return false;
      const captured = command(c, s);
      if (!captured || JSON.stringify(captured) !== JSON.stringify(lease.command)) { held = null;release(lease);return false; }
      try { if (lease.owner.tokenCurrent(lease.token) !== true || !own(lease) || held !== lease) { held = null;release(lease);return false; } }
      catch (failure) { error(failure);held = null;release(lease);return false; }
      lease.consumed = true;held = null;executing = lease;pending(true);
      const operation = Object.freeze({ signal: lease.abort.signal, isCurrent: () => executing === lease && own(lease) });
      let accepted = false, successor: PlayerNativeView | null = null;
      try {
        // execute is called in the initiating stack. Do not Promise.resolve or
        // schedule fullscreen/clipboard behind a microtask before this call.
        const result: PlayerExecutionResult = await lease.owner.execute(lease.token, lease.command, operation);
        if (!operation.isCurrent() || !result || result.status !== 'accepted' || !['completed', 'dispatched', 'noop'].includes(result.effect)) return false;
        successor = result.successor;
        const owner = engine!;
        if (successor) {
          if (owner.current(successor) !== true || !operation.isCurrent()) return false;
          const next = owner.read();
          if (!next) return false;
          if (owner.current(successor) !== true || owner.current(next.view) !== true || !operation.isCurrent()) { safeReleaseView(owner, next.view);return false; }
          apply(next.snapshot, next.view, true);
          if (!operation.isCurrent()) return false;
        }
        if (!successor && (!view || owner.current(view) !== true || !operation.isCurrent())) return false;
        accepted = true;
        if (slot === 'player') {
          startupConsumed = true;
          const ui = store.getState().playerUi;
          const kind = (lease.command as PlayerCommand).kind;
          // Native policy and device-frame terminals close only their own
          // menu family; Accessibility settings keep the existing modal.
          const family = ['set-policy', 'set-offline', 'prepare-offline'].includes(kind) ? 'options' : kind === 'set-device-frame' ? 'device' : null;
          const keepMenu = ['set-policy', 'set-device-frame', 'set-accessibility', 'activate-semantic', 'set-offline', 'prepare-offline', 'cancel-offline'].includes(kind);
          const menu = family ? ui.menu === family ? null : ui.menu : keepMenu ? ui.menu : null;
          const advanced = family ? ui.advanced === family ? null : ui.advanced : keepMenu ? ui.advanced : null;
          store.setState({ playerUi: Object.freeze({ ...ui, menu, advanced, rovingKey: keepMenu && menu === ui.menu && advanced === ui.advanced ? ui.rovingKey : '', chromeVisible: true }) });
        }
        const completionFence = fence();if (!operation.isCurrent()) return false;onAccepted?.(completionFence);return true;
      } catch (failure) { if (operation.isCurrent()) error(failure);return false; }
      finally {
        const currentExecution = executing === lease;
        if (currentExecution) { executing = null;pending(false); }
        release(lease);
        if (successor && engine === lease.owner && successor !== view) safeReleaseView(engine, successor);
        if (currentExecution && engine === lease.owner && epoch === lease.epoch) { queued = false;publish(); }
        else if (queued && !executing) { queued = false;publish(); }
        // A rejected return cannot synthesize a later success from publication.
        void accepted;
      }
    }
    return {
      publish, begin, run, fence, allowHref, cancelPrepared,
      install(next: PlayerNativeEngine<T, C>) { retire(true);engine = next;scope = '';opening = '';serialized = '';queued = false;startupConsumed = false;resetUi();display(null);publish(); },
      disconnect() { const owner = engine;retire(true);engine = null;scope = '';opening = '';serialized = '';queued = false;startupConsumed = false;resetUi();display(null);if (owner) try { owner.dispose(); } catch (failure) { error(failure); } },
      cancel(receipt?: string) { if (receipt !== undefined) { if (held?.receipt === receipt) cancelPrepared();else if (executing?.receipt === receipt) retire(true);return; }retire(true); },
    };
  }
  const player = core('player', copyPlayerSnapshot, playerCommand), inline = core('inline', copyInlinePreviewSnapshot, inlineCommand);
  return store;
}
export const prototypePlayerStore = createPrototypePlayerStore();
