import { createStore } from 'zustand/vanilla';
import type { SidebarCommand, SidebarCommandContext, SidebarEngine, SidebarMode, SidebarPage, SidebarRenameOptions, SidebarRowBounds, SidebarSizeKind, SidebarSnapshot, SidebarTab, SidebarUi, SidebarUiPatchOptions } from './types';
import { PAGE_MENU_ACTIONS, sidebarMetricValue, sidebarVisibility, type PageMenuAction } from './policy';
// These helpers operate on scalar row geometry, never on document replicas.
import { pageReorderTargetIndex } from '../../../viewer-app/page-reorder.js';

const defaultUi: SidebarUi = { mode: 'file', tab: 'layers', query: '', utilitiesOpen: false, pagesExpanded: true };
const emptySnapshot: SidebarSnapshot = Object.freeze({ scopeKey: '', activePageId: '', pages: Object.freeze([]), canMutate: false, minimized: false, missingFontsOpen: false, findVisible: false, devMode: false, drawMode: false, variablesOpen: false, sectionTitle: 'Layers', sectionCount: '', overlayMode: 'focus', showPreview: false, width: Object.freeze({ value: 298, min: 298, max: 501 }), pagesHeight: Object.freeze({ value: 180, min: 0, max: 180 }), chromeWidth: 58 });
function detachedSnapshot(value: SidebarSnapshot, pages: readonly SidebarPage[]): SidebarSnapshot {
  return Object.freeze({
    scopeKey: String(value.scopeKey), activePageId: String(value.activePageId || ''),
    pages,
    canMutate: !!value.canMutate, minimized: !!value.minimized, missingFontsOpen: !!value.missingFontsOpen,
    findVisible: !!value.findVisible, devMode: !!value.devMode, drawMode: !!value.drawMode, variablesOpen: !!value.variablesOpen,
    sectionTitle: String(value.sectionTitle || ''), sectionCount: String(value.sectionCount || ''),
    overlayMode: value.overlayMode === 'frame' ? 'frame' : 'focus', showPreview: !!value.showPreview,
    width: Object.freeze({ value: value.width.value, min: value.width.min, max: value.width.max }),
    pagesHeight: Object.freeze({ value: value.pagesHeight.value, min: value.pagesHeight.min, max: value.pagesHeight.max }), chromeWidth: value.chromeWidth,
  });
}
interface Rename { readonly pageId: string; readonly draft: string; readonly session: number }
interface Reorder { readonly pageId: string; readonly pointerId: number; readonly sourceIndex: number; readonly targetIndex: number; readonly startX: number; readonly startY: number; readonly active: boolean; readonly order: string }
interface Resize { readonly kind: SidebarSizeKind; readonly pointerId: number; readonly startCoordinate: number; readonly startValue: number }
interface PageMenu { readonly pageId: string; readonly x: number; readonly y: number; readonly index: number }
interface State {
  ready: boolean; ui: Readonly<SidebarUi>; snapshot: SidebarSnapshot;
  rename: Rename | null; renameSession: number; reorder: Reorder | null; resize: Resize | null; menu: PageMenu | null;
  pending: readonly string[]; suppressedClickId: string;
  focus: Readonly<{ sequence: number; target: 'rename' | 'page' | 'menu' | 'none'; pageId: string }>;
  connect(engine: SidebarEngine): void; disconnect(): void; publish(): void; measureLayout(): void;
  patchUi(patch: Partial<SidebarUi>, options?: SidebarUiPatchOptions): void;
  setRoute(mode: SidebarMode, tab?: SidebarTab): void;
  openFind(returnFocus: HTMLElement | null): void;
  run(command: SidebarCommand): Promise<boolean>;
  beginRename(pageId: string): void; setRenameDraft(value: string, session: number): void;
  commitRename(options?: SidebarRenameOptions): void; cancelRename(options?: SidebarRenameOptions): void;
  openMenu(pageId: string, x: number, y: number): void; closeMenu(focusPage?: boolean): void;
  moveMenu(key: string): void; activateMenu(action?: PageMenuAction): void;
  beginReorder(pageId: string, pointerId: number, x: number, y: number): boolean;
  moveReorder(pointerId: number, x: number, y: number, rows: readonly SidebarRowBounds[] | (() => readonly SidebarRowBounds[])): boolean;
  finishReorder(pointerId: number, cancel?: boolean): boolean; consumeClick(pageId: string): boolean;
  beginResize(kind: SidebarSizeKind, pointerId: number, coordinate: number): boolean;
  moveResize(pointerId: number, coordinate: number): boolean; finishResize(pointerId?: number, cancel?: boolean, coordinate?: number): boolean;
  resizeByKey(kind: SidebarSizeKind, key: string, step?: number): boolean;
  cancelInteractions(): void;
}
export function createSidebarStore() {
  let engine: SidebarEngine | null = null, epoch = 0, uiEpoch = 0, serialized = '', nextRename = 0;
  let sourcePages: readonly SidebarPage[] | null = null, detachedPages: readonly SidebarPage[] = emptySnapshot.pages;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;
  return createStore<State>()((set, get) => {
    const focus = (target: State['focus']['target'], pageId = '') => Object.freeze({ sequence: get().focus.sequence + 1, target, pageId });
    const order = () => get().snapshot.pages.map(row => row.id).join('\u0000');
    const context = (): SidebarCommandContext => {
      const owner = engine, ticket = epoch, scopeKey = get().snapshot.scopeKey;
      return Object.freeze({ scopeKey, isCurrent: () => engine === owner && epoch === ticket && owner?.scopeKey() === scopeKey });
    };
    const metric = (kind: SidebarSizeKind) => kind === 'width' ? get().snapshot.width : get().snapshot.pagesHeight;
    const pagesVisible = () => !get().snapshot.minimized && sidebarVisibility(get().ui, get().snapshot).pages;
    function clearSuppression() { if (suppressTimer) clearTimeout(suppressTimer); suppressTimer = null; set({ suppressedClickId: '' }); }
    function publish() {
      if (!engine) return;
      const source = engine.snapshot();
      // Native publication replaces this immutable metadata array only when
      // document chrome is refreshed; scalar sizing preserves row identity.
      if (source.pages !== sourcePages) {
        sourcePages = source.pages;
        detachedPages = Object.freeze(source.pages.map(row => Object.freeze({ id: String(row.id), name: String(row.name || ''), divider: !!row.divider, readyTargetId: String(row.readyTargetId || '') })));
      }
      const snapshot = detachedSnapshot(source, detachedPages), previous = get();
      const changedScope = snapshot.scopeKey !== previous.snapshot.scopeKey;
      if (changedScope) { epoch++; uiEpoch++; clearSuppression(); }
      const next = JSON.stringify(snapshot);
      const hidden = snapshot.minimized || !sidebarVisibility(previous.ui, snapshot).pages;
      if (hidden && !previous.snapshot.minimized && sidebarVisibility(previous.ui, previous.snapshot).pages) uiEpoch++;
      const ids = new Set(snapshot.pages.map(row => row.id));
      const retire = changedScope || hidden;
      const rename = previous.rename && !retire && snapshot.canMutate && ids.has(previous.rename.pageId) ? previous.rename : null;
      const menu = previous.menu && !retire && ids.has(previous.menu.pageId) ? previous.menu : null;
      const reorder = previous.reorder && !retire && snapshot.canMutate && previous.reorder.order === snapshot.pages.map(row => row.id).join('\u0000') ? previous.reorder : null;
      const resize = previous.resize && !changedScope && !snapshot.minimized && (previous.resize.kind === 'width' || (!hidden && previous.ui.pagesExpanded)) ? previous.resize : null;
      if (next === serialized && rename === previous.rename && menu === previous.menu && reorder === previous.reorder && resize === previous.resize && !changedScope) return;
      serialized = next;
      set({ snapshot, rename, menu, reorder, resize, ...(changedScope ? { pending: [], focus: focus('none'), ...(previous.snapshot.scopeKey ? { ui: Object.freeze({ ...previous.ui, query: '', utilitiesOpen: false }) } : {}) } : {}) });
      // The owning React handle releases capture/classes when this session
      // disappears. Settle a same-document preview before hiding the handle;
      // never write a retired document's size into a replacement scope.
      if (previous.resize && !resize && !changedScope) {
        engine.resize(previous.resize.kind, previous.resize.kind === 'width' ? snapshot.width.value : snapshot.pagesHeight.value, 'commit', context());
      }
    }
    function latest() { const ticket = epoch; publish(); return !!engine && ticket === epoch; }
    function allowed(command: SidebarCommand) {
      const { snapshot } = get();
      if ('pageId' in command && !snapshot.pages.some(row => row.id === command.pageId)) return false;
      if (['create-page', 'rename-page', 'duplicate-page', 'delete-page', 'reorder-page'].includes(command.type) && !snapshot.canMutate) return false;
      if (command.type === 'delete-page' && snapshot.pages.length < 2) return false;
      if (command.type === 'focus-ready' && snapshot.pages.find(row => row.id === command.pageId)?.readyTargetId !== command.nodeId) return false;
      return true;
    }
    function normalizedUi(patch: Partial<SidebarUi>) {
      const ui = { ...get().ui, ...patch };
      if (!['file', 'assets', 'agents'].includes(ui.mode)) ui.mode = 'file';
      if (!['layers', 'components', 'fonts'].includes(ui.tab)) ui.tab = 'layers';
      if (ui.mode === 'assets' && ui.tab === 'layers') ui.tab = 'components';
      if (ui.mode === 'file' && ui.tab === 'layers') ui.utilitiesOpen = false;
      ui.query = String(ui.query || ''); ui.utilitiesOpen = !!ui.utilitiesOpen; ui.pagesExpanded = !!ui.pagesExpanded;
      return Object.freeze(ui);
    }
    return {
      ready: false, ui: Object.freeze({ ...defaultUi }), snapshot: emptySnapshot, rename: null, renameSession: 0, reorder: null, resize: null, menu: null, pending: [], suppressedClickId: '', focus: Object.freeze({ sequence: 0, target: 'none', pageId: '' }),
      connect(next) {
        epoch++; uiEpoch++; engine = next; serialized = ''; sourcePages = null; clearSuppression();
        set({ ready: true, ui: Object.freeze({ ...defaultUi }), rename: null, menu: null, reorder: null, resize: null, pending: [], focus: focus('none') });
        set({ ui: normalizedUi(next.initialUi()) }); publish();
      },
      disconnect() { epoch++; uiEpoch++; engine = null; serialized = ''; clearSuppression(); set({ ready: false, rename: null, menu: null, reorder: null, resize: null, pending: [], focus: focus('none') }); },
      publish,
      measureLayout() { engine?.measureLayout?.(); publish(); },
      patchUi(patch, { notify = true } = {}) {
        const previous = get().ui, ui = normalizedUi(patch);
        if (JSON.stringify(ui) === JSON.stringify(previous)) return;
        if (previous.mode !== ui.mode || previous.tab !== ui.tab || previous.pagesExpanded !== ui.pagesExpanded) uiEpoch++;
        if (get().resize && (previous.mode !== ui.mode || previous.tab !== ui.tab || !ui.pagesExpanded)) get().finishResize(undefined, false);
        set({ ui, ...(previous.mode !== ui.mode || previous.tab !== ui.tab || !ui.pagesExpanded ? { rename: null, menu: null, reorder: null } : {}) });
        if (notify) engine?.uiChanged(previous);
        publish();
      },
      setRoute(mode, tab) { get().patchUi({ mode, tab: tab ?? (mode === 'file' ? 'layers' : mode === 'assets' ? 'components' : get().ui.tab) }); },
      openFind(returnFocus) { if (latest()) { get().cancelInteractions(); engine?.openFind(returnFocus); publish(); } },
      async run(command) {
        if (!latest() || !allowed(command) || !engine) return false;
        const owner = engine, expected = context(), key = command.type + ('pageId' in command ? `:${command.pageId}` : '');
        if (get().pending.includes(key)) return false;
        const createSession = nextRename, createUiEpoch = uiEpoch;
        set({ pending: Object.freeze([...get().pending, key]) });
        try {
          const result = await owner.execute(Object.freeze({ ...command }), expected);
          if (!expected.isCurrent()) { publish(); return false; }
          publish();
          if (result === false) return false;
          if (command.type === 'create-page' && typeof result === 'string' && createSession === nextRename
            && createUiEpoch === uiEpoch && pagesVisible() && get().snapshot.pages.some(page => page.id === result)) {
            // The plus button stays available while Pages is collapsed.
            // Expand only for this successful creation, never a retired result.
            if (!get().ui.pagesExpanded) get().patchUi({ pagesExpanded: true });
            if (expected.isCurrent() && createSession === nextRename) get().beginRename(result);
          }
          return true;
        } catch {
          if (expected.isCurrent()) owner.showHint('Could not complete the page action. Try again.');
          return false;
        } finally { if (expected.isCurrent()) { set({ pending: Object.freeze(get().pending.filter(item => item !== key)) }); publish(); } }
      },
      beginRename(pageId) {
        if (!latest() || !pagesVisible() || !get().ui.pagesExpanded || !get().snapshot.canMutate) return;
        const page = get().snapshot.pages.find(row => row.id === pageId); if (!page) return;
        get().closeMenu(); nextRename++;
        set({ rename: Object.freeze({ pageId, draft: page.name, session: nextRename }), renameSession: nextRename, reorder: null, focus: focus('rename', pageId) });
      },
      setRenameDraft(draft, session) { if (latest() && get().rename?.session === session) set({ rename: Object.freeze({ ...get().rename!, draft }) }); },
      commitRename({ focusPage = false, session } = {}) {
        if (!latest()) return;
        const rename = get().rename; if (!rename || (session !== undefined && rename.session !== session)) return;
        const name = rename.draft.trim();
        set({ rename: null, ...(focusPage ? { focus: focus('page', rename.pageId) } : {}) });
        if (name && name !== get().snapshot.pages.find(row => row.id === rename.pageId)?.name) void get().run({ type: 'rename-page', pageId: rename.pageId, name });
      },
      cancelRename({ focusPage = false, session } = {}) {
        const rename = get().rename; if (!rename || (session !== undefined && rename.session !== session)) return;
        nextRename++; set({ rename: null, ...(focusPage ? { focus: focus('page', rename.pageId) } : {}) });
      },
      openMenu(pageId, x, y) {
        if (!latest() || !pagesVisible() || !get().snapshot.pages.some(row => row.id === pageId)) return;
        const expected = context(); engine?.closeOtherMenus(); if (!expected.isCurrent()) return;
        get().commitRename();
        if (!expected.isCurrent() || !get().snapshot.pages.some(row => row.id === pageId)) return;
        set({ menu: Object.freeze({ pageId, x, y, index: -1 }), reorder: null, focus: focus('menu', pageId) });
      },
      closeMenu(focusPage = false) { const menu = get().menu; if (menu) set({ menu: null, ...(focusPage ? { focus: focus('page', menu.pageId) } : {}) }); },
      moveMenu(key) {
        if (!latest() || !get().menu) return;
        const menu = get().menu!, indices = PAGE_MENU_ACTIONS.map((action, index) => action === 'copy-page-link' || (get().snapshot.canMutate && (action !== 'delete-page' || get().snapshot.pages.length > 1)) ? index : -1).filter(index => index >= 0);
        const current = indices.indexOf(menu.index);
        const index = key === 'Home' ? indices[0]! : key === 'End' ? indices.at(-1)! : current < 0 ? (key === 'ArrowUp' ? indices.at(-1)! : indices[0]!) : indices[(current + (key === 'ArrowUp' ? -1 : 1) + indices.length) % indices.length]!;
        set({ menu: Object.freeze({ ...menu, index }), focus: focus('menu', menu.pageId) });
      },
      activateMenu(action) {
        if (!latest() || !get().menu) return;
        const menu = get().menu!, selected = action ?? PAGE_MENU_ACTIONS[menu.index]; if (!selected) return;
        if (selected !== 'copy-page-link' && (!get().snapshot.canMutate || (selected === 'delete-page' && get().snapshot.pages.length < 2))) return;
        get().closeMenu(true);
        if (selected === 'rename-page') get().beginRename(menu.pageId);
        else void get().run({ type: selected, pageId: menu.pageId });
      },
      beginReorder(pageId, pointerId, x, y) {
        if (!latest() || !pagesVisible() || !get().ui.pagesExpanded || !get().snapshot.canMutate || get().rename || get().snapshot.pages.length < 2) return false;
        const sourceIndex = get().snapshot.pages.findIndex(row => row.id === pageId); if (sourceIndex < 0) return false;
        clearSuppression(); get().closeMenu();
        set({ reorder: Object.freeze({ pageId, pointerId, sourceIndex, targetIndex: sourceIndex, startX: x, startY: y, active: false, order: order() }) }); return true;
      },
      moveReorder(pointerId, x, y, bounds) {
        // Hovering over Pages must not measure every row or publish the document.
        if (get().reorder?.pointerId !== pointerId || !latest()) return false;
        const reorder = get().reorder; if (!reorder || reorder.pointerId !== pointerId) return false;
        if (!reorder.active && Math.hypot(x - reorder.startX, y - reorder.startY) < 4) return false;
        const rows = typeof bounds === 'function' ? bounds() : bounds;
        const targetIndex = pageReorderTargetIndex(rows, reorder.pageId, y);
        if (targetIndex < 0) return false;
        if (reorder.active && targetIndex === reorder.targetIndex) return true;
        set({ reorder: Object.freeze({ ...reorder, targetIndex, active: true }) }); return true;
      },
      finishReorder(pointerId, cancel = false) {
        if (!latest()) return false;
        const reorder = get().reorder; if (!reorder || reorder.pointerId !== pointerId) return false;
        set({ reorder: null }); if (!reorder.active || cancel) return false;
        set({ suppressedClickId: reorder.pageId });
        suppressTimer = setTimeout(clearSuppression, 0);
        if (reorder.targetIndex !== reorder.sourceIndex) {
          void get().run({ type: 'reorder-page', pageId: reorder.pageId, targetIndex: reorder.targetIndex });
        }
        return true;
      },
      consumeClick(pageId) { if (get().suppressedClickId !== pageId) return false; clearSuppression(); return true; },
      beginResize(kind, pointerId, coordinate) {
        if (!latest() || get().snapshot.minimized || (kind === 'pages' && (!pagesVisible() || !get().ui.pagesExpanded))) return false;
        if (get().resize) get().finishResize(undefined, false);
        set({ resize: Object.freeze({ kind, pointerId, startCoordinate: coordinate, startValue: metric(kind).value }) }); return true;
      },
      moveResize(pointerId, coordinate) {
        if (get().resize?.pointerId !== pointerId || !latest()) return false;
        const resize = get().resize; if (!resize || resize.pointerId !== pointerId) return false;
        engine?.resize(resize.kind, sidebarMetricValue(resize.startValue + coordinate - resize.startCoordinate, metric(resize.kind)), 'preview', context()); publish(); return true;
      },
      finishResize(pointerId, cancel = false, coordinate) {
        if (!latest()) return false;
        const resize = get().resize; if (!resize || (pointerId !== undefined && resize.pointerId !== pointerId)) return false;
        // A release can be newer than the final pointermove. Lost capture
        // has no reliable coordinates and should instead keep the preview.
        const bounds = metric(resize.kind);
        const finalValue = coordinate !== undefined && Number.isFinite(coordinate)
          ? resize.startValue + coordinate - resize.startCoordinate : bounds.value;
        set({ resize: null });
        engine?.resize(resize.kind, sidebarMetricValue(cancel ? resize.startValue : finalValue, bounds), cancel ? 'cancel' : 'commit', context()); publish(); return true;
      },
      resizeByKey(kind, key, step = 10) {
        if (!latest() || get().snapshot.minimized || (kind === 'pages' && (!pagesVisible() || !get().ui.pagesExpanded))) return false;
        const bounds = metric(kind), decrease = kind === 'width' ? 'ArrowLeft' : 'ArrowUp', increase = kind === 'width' ? 'ArrowRight' : 'ArrowDown';
        if (![decrease, increase, 'Home', 'End'].includes(key)) return false;
        const value = key === 'Home' ? bounds.min : key === 'End' ? bounds.max : bounds.value + (key === decrease ? -step : step);
        engine?.resize(kind, sidebarMetricValue(value, bounds), 'commit', context()); publish(); return true;
      },
      cancelInteractions() { uiEpoch++; get().finishResize(undefined, true); get().cancelRename(); get().closeMenu(); set({ reorder: null }); },
    };
  });
}
export const sidebarStore = createSidebarStore();
