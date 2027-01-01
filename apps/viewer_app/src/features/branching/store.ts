import { createStore } from 'zustand/vanilla';
import { branchMutationPending, branchRowActions, branchTabs, canRequestBranchReview, unresolvedBranchConflicts, visibleBranches } from './data';
import type { BranchingCommand, BranchingCommandContext, BranchingEngine, BranchingOpenOptions, BranchingSnapshot, BranchReviewOperation, BranchTab } from './types';
type View = 'closed' | 'manage' | 'create' | 'rename' | 'review';
type FocusTarget = 'dialog' | 'name' | 'tab' | 'row-trigger' | 'menu-item' | 'return';
interface State {
  ready: boolean; snapshot: BranchingSnapshot; view: View; tab: BranchTab;
  branchId: string; operation: BranchReviewOperation; name: string;
  rowMenuId: string; menuIndex: number; pending: readonly string[];
  focus: { sequence: number; target: FocusTarget; id: string };
  connect(engine: BranchingEngine): void; publish(): void;
  open(options: BranchingOpenOptions): void; close(options?: { focusTrigger?: boolean }): void; back(): void;
  setName(name: string): void; submitName(): Promise<boolean>;
  selectTab(tab: BranchTab, focus?: boolean): void; navigateTab(key: string): void;
  toggleRowMenu(id: string): void; closeRowMenu(restoreFocus?: boolean): void;
  navigateMenu(key: string): void; focusMenuItem(index: number): void;
  run(command: BranchingCommand): Promise<boolean>;
}
const empty: BranchingSnapshot = Object.freeze({ scopeKey: '', activeBranchId: '', mainFileName: '', loading: false, applying: false, records: Object.freeze([]), review: null });
function copySnapshot(input: BranchingSnapshot): BranchingSnapshot {
  const review = input.review;
  return Object.freeze({ scopeKey: String(input.scopeKey || ''), activeBranchId: String(input.activeBranchId || ''), mainFileName: String(input.mainFileName || ''), loading: !!input.loading, applying: !!input.applying,
    records: Object.freeze(input.records.map(record => Object.freeze({ id: String(record.id), name: String(record.name), status: record.status, serverOwned: !!record.serverOwned, displayMeta: String(record.displayMeta || ''), reviewStatus: String(record.reviewStatus || 'draft') }))),
    review: review ? Object.freeze({ branchId: String(review.branchId), ready: !!review.ready, changedCount: Math.max(0, Number(review.changedCount) || 0),
      localConflicts: Object.freeze(review.localConflicts.map(item => Object.freeze({ collectionName: String(item.collectionName), key: String(item.key) }))),
      changes: Object.freeze(review.changes.map(item => Object.freeze({ pageId: String(item.pageId), kind: String(item.kind), conflict: !!item.conflict, choice: item.choice === 'main' || item.choice === 'branch' ? item.choice : null }))),
      reviewers: Object.freeze(review.reviewers.map(item => Object.freeze({ id: String(item.id), displayName: String(item.displayName), email: String(item.email || ''), role: String(item.role || ''), selected: !!item.selected }))),
      reviewersLoaded: !!review.reviewersLoaded, reviewersLoading: !!review.reviewersLoading, reviewersError: String(review.reviewersError || ''), reviewRequestBusy: !!review.reviewRequestBusy,
    }) : null,
  });
}
const readTypes = new Set(['load', 'prepare-review', 'retry-reviewers']);
export function createBranchingStore() {
  let engine: BranchingEngine | null = null, epoch = 0, generation = 0, serialized = '';
  let scopeController = new AbortController();
  const reads = new Set<AbortController>(), pending = new Map<string, symbol>();
  return createStore<State>()((set, get) => {
    const focus = (target: FocusTarget, id = '') => ({ sequence: get().focus.sequence + 1, target, id });
    const record = (id: string) => get().snapshot.records.find(item => item.id === id);
    const owner = () => ({ engine, epoch, scopeKey: get().snapshot.scopeKey });
    const same = (token: ReturnType<typeof owner>) => token.engine === engine && token.epoch === epoch && token.scopeKey === get().snapshot.scopeKey;
    const stopReads = () => {
      for (const controller of reads) controller.abort(); reads.clear();
      for (const key of pending.keys()) if (readTypes.has(key.slice(0, key.indexOf(':')))) pending.delete(key);
      set({ pending: [...pending.keys()] });
    };
    const resetScope = () => { epoch++; generation++; scopeController.abort(); scopeController = new AbortController(); stopReads(); pending.clear(); };
    function publish() {
      if (!engine) return;
      const current = get(), snapshot = copySnapshot(engine.snapshot(current.view === 'review' ? current.branchId : undefined));
      const next = JSON.stringify(snapshot); if (next === serialized) return;
      serialized = next;
      const retired = snapshot.scopeKey !== current.snapshot.scopeKey;
      if (retired) resetScope();
      const missing = current.branchId && !snapshot.records.some(item => item.id === current.branchId);
      const expectedTransition = pending.has(`merge:${current.branchId}`) || pending.has(`archive:${current.branchId}`);
      const invalidReview = current.view === 'review' && !expectedTransition && snapshot.records.find(item => item.id === current.branchId)?.status !== 'active';
      const missingMenu = current.rowMenuId && !visibleBranches(snapshot.records, current.tab).some(item => item.id === current.rowMenuId);
      set({ snapshot, ...(retired ? { view: 'closed', branchId: '', rowMenuId: '', name: '', pending: [] } : {}),
        ...(!retired && (missing || invalidReview) ? { view: 'manage', branchId: '', rowMenuId: '', name: '', focus: focus('dialog') } : missingMenu ? { rowMenuId: '' } : {}) });
      if (!retired && (missing || invalidReview)) { generation++; stopReads(); }
    }
    function eligible(command: BranchingCommand) {
      const state = get(), branch = 'branchId' in command ? record(command.branchId) : undefined;
      if (command.type === 'load') return true;
      if (state.snapshot.applying) return false;
      if (!readTypes.has(command.type) && command.type !== 'copy-link' && branchMutationPending(state.pending, branch?.id || '')) return false;
      if (command.type === 'open-main') return !!state.snapshot.activeBranchId;
      if (command.type === 'create') return !state.snapshot.activeBranchId && !!command.name.trim();
      if (!branch) return false;
      if (command.type === 'rename') return !!command.name.trim();
      if (command.type === 'restore') return branch.status === 'archived';
      if (branch.status !== 'active') return false;
      if (command.type === 'open') return branch.id !== state.snapshot.activeBranchId;
      if (command.type === 'prepare-review') return command.operation !== 'update' || branch.serverOwned;
      if (command.type === 'archive' || command.type === 'copy-link') return true;
      if (state.view !== 'review' || state.branchId !== branch.id || state.snapshot.review?.branchId !== branch.id) return false;
      if (command.type === 'merge' || command.type === 'update-from-main') return !!state.snapshot.review.ready && !unresolvedBranchConflicts(state.snapshot)
        && (command.type === 'merge' ? state.operation === 'merge' : branch.serverOwned && state.operation === 'update');
      if (!branch.serverOwned) return false;
      if (command.type === 'retry-reviewers') return !state.snapshot.review.reviewersLoading;
      if (command.type === 'request-review') return state.operation === 'merge' && canRequestBranchReview(state.snapshot);
      if (command.type === 'set-reviewer') return state.operation === 'merge' && branch.reviewStatus === 'draft' && !state.snapshot.review.reviewRequestBusy
        && state.snapshot.review.reviewers.some(item => item.id === command.reviewerId);
      if (command.type === 'set-conflict-choice') return (command.choice === 'main' || command.choice === 'branch') && state.snapshot.review.changes.some(item => item.pageId === command.pageId && item.conflict);
      return false;
    }
    function menuIndices() {
      const busy = branchMutationPending(get().pending, get().rowMenuId) || get().snapshot.applying;
      return branchRowActions(record(get().rowMenuId)).flatMap((action, index) => !busy || action === 'copy-link' ? [index] : []);
    }
    return {
      ready: false, snapshot: empty, view: 'closed', tab: 'active', branchId: '', operation: 'merge', name: '', rowMenuId: '', menuIndex: 0, pending: [], focus: { sequence: 0, target: 'dialog', id: '' },
      connect(next) { resetScope(); engine = next; serialized = ''; set({ ready: true, snapshot: empty, view: 'closed', tab: 'active', branchId: '', operation: 'merge', name: '', rowMenuId: '', pending: [], focus: { sequence: 0, target: 'dialog', id: '' } }); publish(); },
      publish,
      open(options) {
        if (!engine) return;
        const token = owner(); publish(); if (!same(token)) return;
        if (options.view === 'create' && get().snapshot.activeBranchId) { engine.showHint('Open the main file before creating another branch.', 1800); return; }
        const branch = 'branchId' in options ? record(options.branchId) : null;
        if ('branchId' in options && (!branch || options.view === 'review' && (branch.status !== 'active' || options.operation === 'update' && !branch.serverOwned))) return;
        stopReads(); generation++; engine.closeOtherMenus();
        set({ view: options.view, rowMenuId: '', branchId: branch?.id || '', name: options.view === 'rename' ? branch?.name || '' : '',
          operation: options.view === 'review' ? options.operation || 'merge' : 'merge', tab: options.view === 'manage' ? options.tab || get().tab : get().tab,
          focus: focus(options.view === 'create' || options.view === 'rename' ? 'name' : 'dialog') });
        publish();
        if (options.view === 'manage') void get().run({ type: 'load' });
        else if (options.view === 'review') void get().run({ type: 'prepare-review', branchId: options.branchId, operation: options.operation || 'merge' });
      },
      close({ focusTrigger = false } = {}) { if (get().view === 'closed') return; generation++; stopReads(); set({ view: 'closed', rowMenuId: '', branchId: '', name: '', ...(focusTrigger ? { focus: focus('return') } : {}) }); },
      back() { get().open({ view: 'manage' }); },
      setName(value) { if (get().view === 'create' || get().view === 'rename') set({ name: value.slice(0, 120) }); },
      async submitName() {
        const state = get(), name = state.name.trim();
        if (!name || state.view !== 'create' && state.view !== 'rename') return false;
        return get().run(state.view === 'create' ? { type: 'create', name } : { type: 'rename', branchId: state.branchId, name });
      },
      selectTab(tab, restoreFocus = false) { if (get().view === 'manage' && branchTabs.includes(tab)) set({ tab, rowMenuId: '', ...(restoreFocus ? { focus: focus('tab', tab) } : {}) }); },
      navigateTab(key) {
        const index = branchTabs.indexOf(get().tab), next = key === 'Home' ? 0 : key === 'End' ? 2 : key === 'ArrowRight' ? (index + 1) % 3 : key === 'ArrowLeft' ? (index + 2) % 3 : -1;
        if (next >= 0) get().selectTab(branchTabs[next]!, true);
      },
      toggleRowMenu(id) {
        if (!engine || get().view !== 'manage') return;
        const token = owner(); publish(); if (!same(token) || !visibleBranches(get().snapshot.records, get().tab).some(item => item.id === id)) return;
        if (get().rowMenuId === id) { get().closeRowMenu(true); return; }
        set({ rowMenuId: id, menuIndex: 0 });
        const indices = menuIndices();
        if (!indices.length) { set({ rowMenuId: '' }); return; }
        set({ menuIndex: indices[0]!, focus: focus('menu-item') });
      },
      closeRowMenu(restoreFocus = false) { const id = get().rowMenuId; if (id) set({ rowMenuId: '', ...(restoreFocus ? { focus: focus('row-trigger', id) } : {}) }); },
      navigateMenu(key) {
        const indices = menuIndices(), count = indices.length; if (!count) return;
        const index = indices.indexOf(get().menuIndex), next = key === 'Home' ? 0 : key === 'End' ? count - 1 : key === 'ArrowDown' ? (index + 1) % count : key === 'ArrowUp' ? (index + count - 1) % count : Math.max(0, index);
        set({ menuIndex: indices[next]!, focus: focus('menu-item') });
      },
      focusMenuItem(index) { if (menuIndices().includes(index) && get().menuIndex !== index) set({ menuIndex: index }); },
      async run(command) {
        if (!engine) return false;
        const token = owner(); publish(); if (!same(token) || !eligible(command)) return false;
        const key = `${command.type}:${'branchId' in command ? command.branchId : ''}`;
        if (pending.has(key)) return false;
        // UI transitions and transport/domain ownership have separate lifetimes:
        // closing a dialog retires reads and UI intent; an already-issued write
        // can still finish in its original document without closing new UI.
        const session = generation, id = Symbol(key), read = readTypes.has(command.type), controller = read ? new AbortController() : scopeController;
        if (read) reads.add(controller);
        const currentScope = () => !controller.signal.aborted && same(token) && engine!.snapshot().scopeKey === token.scopeKey;
        const currentUi = () => currentScope() && generation === session;
        const context: BranchingCommandContext = Object.freeze({ scopeKey: token.scopeKey, signal: controller.signal, isCurrent: currentScope });
        pending.set(key, id); set({ pending: [...pending.keys()] });
        if (command.type !== 'set-reviewer' && command.type !== 'set-conflict-choice') get().closeRowMenu(true);
        try {
          const success = await engine.execute(Object.freeze({ ...command }), context);
          if (!currentScope()) { if (same(token)) publish(); return false; }
          publish(); if (!currentUi()) return false;
          if (success) {
            if (['create', 'rename', 'open', 'open-main', 'merge', 'update-from-main'].includes(command.type)) get().close({ focusTrigger: command.type === 'rename' });
            else if (command.type === 'archive') get().open({ view: 'manage', tab: 'archived' });
            else if (command.type === 'restore') get().selectTab('active', true);
          }
          return success;
        } catch {
          if (currentUi()) { publish(); if (currentUi()) engine.showHint(command.type === 'create' || command.type === 'rename' ? 'Could not save the branch.' : command.type === 'prepare-review' ? 'Could not load the branch review.' : 'Could not update the branch.', 2200); }
          return false;
        } finally {
          reads.delete(controller);
          if (pending.get(key) === id) { pending.delete(key); set({ pending: [...pending.keys()] }); }
        }
      },
    };
  });
}
export const branchingStore = createBranchingStore();
