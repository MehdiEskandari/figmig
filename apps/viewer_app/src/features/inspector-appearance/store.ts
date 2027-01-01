import { createStore } from 'zustand/vanilla';
import { NUMERIC_SCRUB_VALUE_PX_PER_UNIT, numericScrubSpeedMultiplier, scrubStep } from '../../../viewer-app/numeric-scrub-utils.js';
import type { AppearanceCommand, AppearanceCommandContext, AppearanceContext, AppearanceEngine, AppearanceMenu, AppearanceNumericPreview, AppearanceNumericTarget, AppearanceSnapshot, AppearanceUi, AppearanceVisibilityCatalog } from './types';
import type { AppearanceAnchor, AppearanceEdit, AppearanceFocus, AppearanceFocusLease, AppearanceOpenMenu, AppearanceScrub, AppearancePickerOrigin } from './ui-types';
import { appearanceCommandAllowed, appearanceField, appearanceMenuEnabled, appearanceMenuKey, appearanceMenuRows, appearanceStep, copyAppearanceAnchor, copyAppearanceMenu, copyAppearanceSnapshot, copyVisibilityCatalog, sameAppearanceScope } from './policy';
export interface AppearanceEditCompletion {
  /** The existing native terminal result; false for a valid unchanged release. */
  readonly accepted: boolean;
  /** A current acknowledged terminal or an explicitly unchanged owned release. */
  readonly canContinue: boolean;
}
export interface AppearanceState {
  ready: boolean;
  scope: AppearanceContext | null;
  snapshot: AppearanceSnapshot | null;
  ui: AppearanceUi;
  edit: AppearanceEdit | null;
  scrub: AppearanceScrub | null;
  menus: readonly AppearanceOpenMenu[];
  catalog: AppearanceVisibilityCatalog | null;
  query: string;
  sourceId: string;
  sourceMenuOpen: boolean;
  pickerIndex: number;
  sourceIndex: number;
  focus: AppearanceFocus | null;
  connect(engine: AppearanceEngine): void;
  disconnect(): void;
  publish(): void;
  readUi(): AppearanceUi;
  changeUi(value: { individualCornersOpen?: boolean }): boolean;
  cancelInteractions(): void;
  beginEdit(target: AppearanceNumericTarget, focus?: boolean): boolean;
  setDraft(value: string, composing?: boolean): boolean;
  setComposing(value: boolean): void;
  finishEdit(cancel?: boolean): boolean;
  completeEdit(cancel?: boolean): AppearanceEditCompletion;
  step(target: AppearanceNumericTarget, key: string, shift?: boolean, alt?: boolean): boolean;
  beginScrub(target: AppearanceNumericTarget, pointerId: number, x: number, y: number): boolean;
  moveScrub(pointerId: number, x: number, y: number, modifiers?: { shiftKey?: boolean; altKey?: boolean; movementX?: number; pointerLocked?: boolean }): boolean;
  finishScrub(pointerId?: number, cancel?: boolean): boolean;
  beginRange(): boolean;
  setRange(value: number): boolean;
  finishRange(cancel?: boolean): boolean;
  execute(command: AppearanceCommand): boolean;
  openMenu(menu: AppearanceMenu, anchor: AppearanceAnchor, keyboard?: boolean): boolean;
  closeMenu(restore?: boolean, cancel?: boolean): void;
  openCollection(index: number, keyboard?: boolean): boolean;
  chooseMenu(index: number, depth?: number): boolean;
  menuKey(key: string, depth?: number): boolean;
  setQuery(query: string): void;
  setSource(id: string): void;
  toggleSources(): void;
  pickerKey(key: string, origin?: AppearancePickerOrigin): boolean;
  requestFocus(key: string, select?: boolean): void;
  canApplyFocus(sequence: number): boolean;
  consumeFocus(sequence: number): void;
}
const EMPTY_UI: AppearanceUi = Object.freeze({ individualCornersOpen: false, menu: null });
type Session = { owner: AppearanceEngine; context: AppearanceCommandContext; token: string; target: AppearanceNumericTarget };
type BlendSession = Omit<Session, 'target'>;
export function createInspectorAppearanceStore({
  focusEnvironment = () => ({ activeElement: typeof document === 'undefined' ? null : document.activeElement, body: typeof document === 'undefined' ? null : document.body }),
  report = (error: unknown) => console.warn('Appearance interaction failed', error),
}: { focusEnvironment?: () => { activeElement: Element | null; body: Element | null }; report?: (error: unknown) => void } = {}) {
  let engine: AppearanceEngine | null = null, epoch = 0, readSequence = 0, focusSequence = 0, scrubSequence = 0;
  let busy = false, session: Session | null = null, blendSession: BlendSession | null = null, focusLease: AppearanceFocusLease | null = null;
  let snapshotKey = '';
  return createStore<AppearanceState>()((set, get) => {
    function operation(owner: AppearanceEngine, scope: AppearanceContext): AppearanceCommandContext {
      const generation = epoch;
      return { ...scope, isCurrent() {
        if (engine !== owner || generation !== epoch) return false;
        const next = owner.context();
        return engine === owner && generation === epoch && next.available && sameAppearanceScope(scope, next);
      } };
    }
    function call<T>(context: AppearanceCommandContext, run: () => T, fallback: T): T {
      try { return run(); } catch (error) { if (context.isCurrent()) report(error);return fallback; }
    }
    function setUi(patch: Partial<AppearanceUi>) {
      const before = get().ui;
      const next = Object.freeze({ individualCornersOpen: patch.individualCornersOpen ?? before.individualCornersOpen,
        menu: patch.menu === undefined ? before.menu : patch.menu });
      if (before.individualCornersOpen === next.individualCornersOpen && (before.menu === next.menu || before.menu && next.menu && appearanceMenuKey(before.menu) === appearanceMenuKey(next.menu))) return;
      const owner = engine, scope = get().scope, context = owner && scope ? operation(owner, scope) : null;
      set({ ui: next });
      if (owner && context?.isCurrent() && get().ui === next) call(context, () => owner.uiChanged(next, context), undefined);
    }
    function releaseNumeric(cancel: boolean, preserveScrub = false) {
      const closing = session;session = null;
      set({ edit: null, ...(preserveScrub ? {} : { scrub: null }) });
      if (!closing) return true;
      return call(closing.context, () => closing.owner.finish(closing.token, cancel ? 'cancel' : 'commit', closing.context), false);
    }
    function releaseBlend() {
      const closing = blendSession;blendSession = null;
      if (closing) call(closing.context, () => closing.owner.cancelBlend(closing.token, closing.context), false);
    }
    function clearMenus() { set({ menus: [], catalog: null, query: '', sourceId: 'ALL_LIBRARIES', sourceMenuOpen: false, pickerIndex: -1, sourceIndex: 0 });setUi({ menu: null }); }
    function retire(scope: AppearanceContext | null) {
      epoch++;readSequence++;snapshotKey = '';focusLease = null;
      const reset = get().scope?.scopeKey !== scope?.scopeKey;
      set({ scope, snapshot: null, focus: null });
      releaseNumeric(true);releaseBlend();clearMenus();
      if (reset) setUi({ individualCornersOpen: false });
    }
    function current(): AppearanceContext | null {
      const owner = engine;if (!owner) return null;
      const value = owner.context();if (engine !== owner) return null;
      if (!value.available) { if (get().scope) retire(null);return null; }
      const scope = Object.freeze({ scopeKey: value.scopeKey, pageId: value.pageId, pageRevision: value.pageRevision,
        selectionKey: value.selectionKey, available: true, editable: value.editable === true });
      if (!get().scope || !sameAppearanceScope(get().scope!, scope)) retire(scope);
      return get().scope;
    }
    function action<T>(run: () => T, fallback: T): T {
      if (busy) return fallback;
      busy = true;try { return run(); } finally { busy = false; }
    }
    function focus(key: string, select = false) {
      const scope = current(), owner = engine;if (!scope || !owner) return;
      focusLease = { context: operation(owner, scope), origin: focusEnvironment().activeElement };
      set({ focus: Object.freeze({ key, select, sequence: ++focusSequence }) });
    }
    function publish() {
      const owner = engine, scope = current();if (!owner || !scope) return;
      const context = operation(owner, scope), sequence = ++readSequence;
      const raw = call(context, () => owner.read(get().ui), null);
      if (!raw || !context.isCurrent() || sequence !== readSequence) return;
      const snapshot = copyAppearanceSnapshot(raw), key = JSON.stringify(snapshot);
      if (key !== snapshotKey) { snapshotKey = key;set({ snapshot }); }
      if (!context.isCurrent()) return;
      if (get().edit && !appearanceField(snapshot, get().edit!.target)?.editable) releaseNumeric(true);
      if (get().menus.some(menu => !appearanceMenuEnabled(snapshot, menu.descriptor))) { releaseBlend();clearMenus();set({ focus: null }); }
    }
    function begin(target: AppearanceNumericTarget, kind: 'input' | 'scrub' | 'range') {
      const scope = current(), owner = engine, field = appearanceField(get().snapshot, target);
      if (!scope?.editable || !owner || !field?.editable) return false;
      if (session && get().edit?.target === target && get().edit?.kind === kind) return true;
      const context = operation(owner, scope);
      if (!completeEdit(false, kind === 'scrub').canContinue || !context.isCurrent()) return false;
      if (kind !== 'range' && target !== 'smoothing') { releaseBlend();clearMenus(); }
      if (!context.isCurrent()) return false;
      const token = call(context, () => owner.begin(target, kind, context), null);
      if (!token) return false;
      if (!context.isCurrent()) { call(context, () => owner.finish(token, 'cancel', context), false);return false; }
      session = { owner, context, token, target };
      set({ edit: { target, kind, draft: field.editorValue, composing: false, valid: true } });
      return true;
    }
    function preview(value: AppearanceNumericPreview) {
      const active = session;
      if (!active || !current()?.editable || !active.context.isCurrent() || !Number.isFinite(value.value)) return false;
      const accepted = call(active.context, () => active.owner.preview(active.token, value, active.context), false);
      if (session !== active || !active.context.isCurrent()) { current();return false; }
      if (!accepted) { releaseNumeric(true);publish();return false; }
      publish();return session === active && active.context.isCurrent();
    }
    function draft(value: string, composing = get().edit?.composing || false) {
      const active = session, edit = get().edit;
      if (!active || !edit || !current()?.editable || !active.context.isCurrent()) return false;
      const parsed = composing ? null : call(active.context, () => active.owner.parse(value), null);
      if (!active.context.isCurrent() || session !== active) return false;
      set({ edit: { ...edit, draft: value, composing, valid: composing || parsed !== null && Number.isFinite(parsed) } });
      if (composing || parsed === null || !Number.isFinite(parsed)) return true;
      return preview({ kind: 'value', value: parsed });
    }
    function completeEdit(cancel = false, preserveScrub = false): AppearanceEditCompletion {
      const closing = session, generation = epoch;
      current();
      const edit = get().edit;
      // Observing a replacement can already cancel the old token. Do not turn
      // the now-empty UI session into permission to continue that old event.
      const retired = closing !== null && closing !== session;
      const accepted = retired ? false : releaseNumeric(cancel || !!edit && (!edit.valid || edit.composing), preserveScrub);
      const completion = closing && !accepted
        ? call(closing.context, () => closing.owner.completion(closing.token), null) : null;
      publish();
      const currentOwner = closing ? closing.context.isCurrent() : generation === epoch;
      const unchanged = completion?.status === 'unchanged' && !completion.wrote && !completion.acknowledged;
      return Object.freeze({ accepted, canContinue: currentOwner && !retired && (accepted || unchanged) });
    }
    function finishEdit(cancel = false, preserveScrub = false) {
      return completeEdit(cancel, preserveScrub).accepted;
    }
    function close(restore = true, cancel = true) {
      const root = get().menus[0], owner = engine, scope = current();
      const context = owner && scope ? operation(owner, scope) : null;
      const canRestore = get().edit?.target !== 'smoothing' || completeEdit(cancel).canContinue;
      releaseBlend();clearMenus();
      if (restore && canRestore && root && context?.isCurrent()) focus(`menu:${appearanceMenuKey(root.descriptor)}`);
    }
    function loadCatalog() {
      const owner = engine, scope = current();
      if (!owner || !scope?.editable || get().ui.menu?.kind !== 'visibility-variables') return;
      const context = operation(owner, scope), sequence = ++readSequence, query = get().query, sourceId = get().sourceId;
      const value = call(context, () => owner.visibilityVariables(query, sourceId), null);
      if (value && context.isCurrent() && sequence === readSequence && query === get().query && sourceId === get().sourceId && get().ui.menu?.kind === 'visibility-variables') set({ catalog: copyVisibilityCatalog(value), pickerIndex: query.trim() ? value.rows.findIndex(row => !row.disabled) : -1 });
    }
    function open(menu: AppearanceMenu, anchor: AppearanceAnchor, keyboard = false) {
      const owner = engine, scope = current(), bounded = copyAppearanceAnchor(anchor);
      if (!owner || !scope?.editable || !bounded || !appearanceMenuEnabled(get().snapshot, menu)) return false;
      const key = appearanceMenuKey(menu);
      if (get().menus.some(value => appearanceMenuKey(value.descriptor) === key)) { close(true);return true; }
      const context = operation(owner, scope);
      if (!completeEdit(false).canContinue || !context.isCurrent()) return false;
      const nested = menu.kind === 'variable-mode' && menu.source === 'main' && get().menus[0]?.descriptor.kind === 'variable-mode-main';
      if (!nested) { releaseBlend();clearMenus(); }
      if (!context.isCurrent()) return false;
      const value = call(context, () => owner.menu(menu), null);
      if (!context.isCurrent() || !value && !['smoothing', 'visibility-variables'].includes(menu.kind)) return false;
      if (menu.kind === 'blend') {
        const token = call(context, () => owner.beginBlend(context), null);
        if (!token) return false;
        if (!context.isCurrent()) { call(context, () => owner.cancelBlend(token, context), false);return false; }
        blendSession = { owner, context, token };
      }
      const snapshot = copyAppearanceMenu(value), rows = appearanceMenuRows(snapshot);
      const selected = rows.findIndex(row => row.selected && !row.disabled);
      const entry = Object.freeze({ descriptor: Object.freeze({ ...menu }), anchor: bounded, snapshot,
        index: selected >= 0 ? selected : rows.findIndex(row => !row.disabled) });
      set({ menus: nested ? [get().menus[0]!, entry] : [entry], catalog: null, query: '', sourceId: 'ALL_LIBRARIES' });
      setUi({ menu: entry.descriptor });
      if (!context.isCurrent()) return false;
      if (menu.kind === 'visibility-variables') { loadCatalog();focus('visibility-search'); }
      else if (keyboard) focus(menu.kind === 'smoothing' ? 'smoothing-dialog' : `option:${nested ? 1 : 0}:${entry.index}`);
      return true;
    }
    function execute(command: AppearanceCommand, restore = true) {
      const owner = engine, scope = current(), root = get().menus[0], menu = get().menus.at(-1)?.snapshot;
      if (!owner || !scope?.editable || !appearanceCommandAllowed(get().snapshot, command, get().catalog, menu)) return false;
      const context = operation(owner, scope);
      if (!completeEdit(false).canContinue || !context.isCurrent()) return false;
      releaseBlend();clearMenus();
      if (!context.isCurrent()) return false;
      const accepted = call(context, () => owner.execute(command, context), false);
      if (!context.isCurrent()) { current();return accepted; }
      publish();
      if (accepted && restore && root && !['open-variable-source', 'apply-variable-property'].includes(command.kind)) focus(`menu:${appearanceMenuKey(root.descriptor)}`);
      return accepted;
    }
    function collection(index: number, keyboard = false) {
      const main = get().menus[0], snapshot = main?.snapshot;
      if (!main || snapshot?.kind !== 'variable-mode-main') return false;
      const row = snapshot.collections[index];if (!row || row.disabled) return false;
      const descriptor: AppearanceMenu = { kind: 'variable-mode', collectionId: row.id, source: 'main' };
      const child = get().menus[1]?.descriptor;
      if (child?.kind === 'variable-mode' && child.collectionId === row.id) {
        if (keyboard) focus(`option:1:${get().menus[1]!.index}`);return true;
      }
      set({ menus: [{ ...main, index }] });
      return open(descriptor, main.anchor, keyboard);
    }
    function choose(index: number, depth = get().menus.length - 1) {
      const menu = get().menus[depth], snapshot = menu?.snapshot;
      const row = appearanceMenuRows(snapshot ?? null)[index];if (!menu || !row || row.disabled) return false;
      if (snapshot?.kind === 'variable-mode-main') return collection(index, true);
      if (snapshot?.kind === 'variable-mode') return execute({ kind: 'variable-mode', collectionId: snapshot.collectionId, modeId: row.id });
      if (snapshot?.kind !== 'blend') return false;
      const active = blendSession, option = snapshot.groups.flat()[index];
      if (!active || !option || !active.context.isCurrent()) { current();return false; }
      blendSession = null;clearMenus();
      if (!active.context.isCurrent()) { call(active.context, () => active.owner.cancelBlend(active.token, active.context), false);current();return false; }
      const accepted = call(active.context, () => active.owner.chooseBlend(active.token, option.value, active.context), false);
      if (!accepted) call(active.context, () => active.owner.cancelBlend(active.token, active.context), false);
      if (active.context.isCurrent()) { publish();if (accepted) focus(`menu:blend:${get().snapshot?.blend?.row ? 'row' : 'header'}`); }
      else current();
      return accepted;
    }
    return {
      ready: false, scope: null, snapshot: null, ui: EMPTY_UI, edit: null, scrub: null, menus: [], catalog: null, query: '', sourceId: 'ALL_LIBRARIES', focus: null, sourceMenuOpen: false, pickerIndex: -1, sourceIndex: 0,
      connect(owner) { if (owner === engine) return;retire(null);engine = owner;set({ ready: true });publish(); },
      disconnect() { retire(null);engine = null;set({ ready: false }); },
      publish,
      readUi() { return current() ? get().ui : EMPTY_UI; },
      changeUi(value) { return action(() => { const scope = current(), owner = engine;if (!scope || !owner) return false;const context = operation(owner, scope), open = value.individualCornersOpen;
        if (open === undefined || open === get().ui.individualCornersOpen) return true;
        if (!completeEdit(false).canContinue || !context.isCurrent()) return false;close(false);if (!context.isCurrent()) return false;setUi({ individualCornersOpen: open });publish();return context.isCurrent(); }, false); },
      cancelInteractions() { action(() => { finishEdit(true);close(false);set({ focus: null });return true; }, false);
        // A native cancellation during begin/terminal invalidates the in-flight return.
        if (busy) { epoch++;releaseNumeric(true);releaseBlend();clearMenus();set({ focus: null }); }
      },
      beginEdit: (target, request = false) => action(() => { const accepted = begin(target, 'input');if (accepted && request) focus(`field:${target}`, true);return accepted; }, false),
      setDraft: (value, composing) => action(() => draft(value, composing), false),
      setComposing(value) { action(() => { const edit = get().edit;if (!edit) return false;
        if (value) { set({ edit: { ...edit, composing: true } });return true; }return draft(edit.draft, false); }, false); },
      finishEdit: (cancel = false) => action(() => finishEdit(cancel), false),
      completeEdit: (cancel = false) => action(() => completeEdit(cancel), Object.freeze({ accepted: false, canContinue: false })),
      step: (target, key, shift = false, alt = false) => action(() => {
        const delta = appearanceStep(key, shift, alt);if (!delta || !begin(target, 'input')) return false;
        const active = session!, edit = get().edit!, field = appearanceField(get().snapshot, target)!;
        const parsed = call(active.context, () => active.owner.parse(edit.draft), null);
        const value = (parsed ?? field.value ?? 0) + delta;
        const formatted = call(active.context, () => active.owner.format(target, value), String(value));
        return active.context.isCurrent() && draft(formatted, false);
      }, false),
      beginScrub: (target, pointerId, x, y) => action(() => {
        const scope = current(), owner = engine, field = appearanceField(get().snapshot, target);if (!scope?.editable || !owner || !field?.scrubbable || field.scrubValue === null || ![x, y].every(Number.isFinite)) return false;
        const context = operation(owner, scope);
        if (!completeEdit(false).canContinue) return false;close(false);
        if (!context.isCurrent()) return false;
        set({ scrub: { target, sequence: ++scrubSequence, pointerId, startX: x, startY: y, x, y, cursorX: x, speedMultiplier: 1, value: field.scrubValue, initialValue: field.scrubValue, step: field.step || 1, kind: field.scrubKind || 'value', accumulatedDelta: 0, weightedDelta: 0, active: false } });return true;
      }, false),
      moveScrub: (pointerId, x, y, modifiers = {}) => action(() => {
        const scope = current(), scrub = get().scrub;
        if (!scope?.editable || !scrub || scrub.pointerId !== pointerId || ![x, y].every(Number.isFinite)) return false;
        const field = appearanceField(get().snapshot, scrub.target);if (!field?.scrubbable) return false;
        const accumulatedDelta = modifiers.pointerLocked ? scrub.accumulatedDelta + (modifiers.movementX || 0) : x - scrub.startX;
        const movement = accumulatedDelta - scrub.accumulatedDelta;
        if (!Number.isFinite(movement)) return false;
        const speedMultiplier = numericScrubSpeedMultiplier(movement);
        const weightedDelta = scrub.weightedDelta + movement * speedMultiplier;
        // Native activation is horizontal; even samples below the threshold
        // contribute to speed-weighted movement from the original baseline.
        if (!scrub.active && Math.abs(accumulatedDelta) < 3) {
          set({ scrub: { ...scrub, x, y, accumulatedDelta, weightedDelta } });return false;
        }
        if (!scrub.active && !begin(scrub.target, 'scrub')) return false;
        // Current modifiers apply to the accumulated native delta. Normalizing
        // limits/counts/radii remains the native command owner's responsibility.
        const value = scrub.initialValue + weightedDelta * scrubStep(modifiers, scrub.step) / NUMERIC_SCRUB_VALUE_PX_PER_UNIT;
        const accepted = preview({ kind: scrub.kind, value });
        if (accepted) set({ scrub: { ...scrub, x, y, cursorX: modifiers.pointerLocked ? scrub.cursorX + movement : x,
          speedMultiplier, accumulatedDelta, weightedDelta, value, active: true } });return accepted;
      }, false),
      finishScrub: (pointerId, cancel = false) => action(() => {
        const scrub = get().scrub;if (!scrub || pointerId !== undefined && scrub.pointerId !== pointerId) return false;
        const completion = completeEdit(cancel);if (completion.canContinue && !scrub.active && !cancel) focus(`field:${scrub.target}`, true);return completion.accepted;
      }, false),
      beginRange: () => action(() => begin('smoothing', 'range'), false),
      setRange: value => action(() => Number.isFinite(value) && begin('smoothing', 'range') && preview({ kind: 'value', value }), false),
      finishRange: (cancel = false) => action(() => get().edit?.kind === 'range' && finishEdit(cancel), false),
      execute: command => action(() => execute(command), false),
      openMenu: (menu, anchor, keyboard = false) => action(() => open(menu, anchor, keyboard), false),
      closeMenu: (restore = true, cancel = true) => { action(() => { close(restore, cancel);return true; }, false); },
      openCollection: (index, keyboard = false) => action(() => collection(index, keyboard), false),
      chooseMenu: (index, depth) => action(() => choose(index, depth), false),
      menuKey: (key, depth = get().menus.length - 1) => action(() => {
        if (!current()?.editable) return false;
        const menu = get().menus[depth];if (!menu) return false;
        if (depth === 0 && get().menus.length > 1 && ['Escape', 'ArrowRight'].includes(key)) return true;
        if (key === 'Escape' || key === 'ArrowLeft' && depth > 0) {
          if (depth > 0) { set({ menus: get().menus.slice(0, depth) });setUi({ menu: get().menus.at(-1)!.descriptor });focus(`option:0:${get().menus[0]!.index}`); }
          else close(true);return true;
        }
        if (key === 'ArrowRight' && menu.snapshot?.kind === 'variable-mode-main') return collection(menu.index, true);
        if (['Enter', ' '].includes(key)) return choose(menu.index, depth);
        const rows = appearanceMenuRows(menu.snapshot), enabled = rows.flatMap((row, index) => row.disabled ? [] : [index]);
        if (!enabled.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return false;
        const at = enabled.indexOf(menu.index), next = key === 'Home' ? enabled[0]! : key === 'End' ? enabled.at(-1)! : enabled[(at + (key === 'ArrowUp' ? -1 : 1) + enabled.length) % enabled.length]!;
        set({ menus: get().menus.map((entry, index) => index === depth ? { ...entry, index: next } : entry) });focus(`option:${depth}:${next}`);return true;
      }, false),
      setQuery(value) { action(() => { if (get().query === value) return;set({ query: value });loadCatalog(); }, undefined); },
      setSource(value) { action(() => { if (!get().catalog?.sources?.some(row => !row.divider && row.id === value)) return;
        set({ sourceId: value, sourceMenuOpen: false });loadCatalog();focus('visibility-source'); }, undefined); },
      toggleSources() { action(() => { if (!current()?.editable || get().ui.menu?.kind !== 'visibility-variables') return;
        const sources = get().catalog?.sources || [], index = sources.findIndex(row => !row.divider && row.id === get().sourceId);
        const open = !get().sourceMenuOpen;set({ sourceMenuOpen: open, sourceIndex: Math.max(0, index) });
        if (open) focus(`source:${Math.max(0, index)}`); }, undefined); },
      pickerKey: (key, origin = 'search') => action(() => {
        if (!current()?.editable || get().ui.menu?.kind !== 'visibility-variables') return false;
        if (key === 'Escape') { if (get().sourceMenuOpen && origin === 'source-option') { set({ sourceMenuOpen: false });focus('visibility-source'); }else if (origin === 'search') close(true);return true; }
        const sourceOpen = get().sourceMenuOpen && origin === 'source-option';
        if (!sourceOpen && origin !== 'search' && origin !== 'list') return false;
        const rows = sourceOpen ? (get().catalog?.sources || []).map(row => ({ id: row.id, disabled: row.divider })) : get().catalog?.rows || [];
        const enabled = rows.flatMap((row, index) => row.disabled ? [] : [index]);
        if (!enabled.length) return false;
        const highlighted = get().pickerIndex;
        const index = sourceOpen ? get().sourceIndex : highlighted >= 0 ? highlighted : (get().catalog?.rows.findIndex(row => row.selected && !row.disabled) ?? -1);
        if (key === 'Enter' || key === ' ') {
          if (!sourceOpen && (highlighted < 0 || key === ' ' && origin === 'search')) return false;
          const row = rows[index];if (!row || row.disabled) return false;
          if (sourceOpen) { set({ sourceId: row.id, sourceMenuOpen: false });loadCatalog();focus('visibility-source');return true; }
          return execute({ kind: 'bind-visibility', variableId: row.id });
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return false;
        const at = enabled.indexOf(index), next = key === 'Home' ? enabled[0]! : key === 'End' ? enabled.at(-1)! : at < 0 ? enabled[0]! : enabled[Math.max(0, Math.min(enabled.length - 1, at + (key === 'ArrowUp' ? -1 : 1)))]!;
        set(sourceOpen ? { sourceIndex: next } : { pickerIndex: next });if (sourceOpen) focus(`source:${next}`);return true;
      }, false),
      requestFocus: focus,
      canApplyFocus(sequence) { if (get().focus?.sequence !== sequence || !focusLease?.context.isCurrent()) return false;
        const env = focusEnvironment();return env.activeElement === focusLease.origin || env.activeElement === env.body || env.activeElement === null; },
      consumeFocus(sequence) { if (get().focus?.sequence === sequence) { set({ focus: null });focusLease = null; } },
    };
  });
}
export const inspectorAppearanceStore = createInspectorAppearanceStore();
