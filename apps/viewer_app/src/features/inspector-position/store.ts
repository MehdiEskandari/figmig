import { createStore } from 'zustand/vanilla';
import {
  POSITION_CONSTRAINTS,
  POSITION_MORE,
  positionArrowDelta,
  positionCommandAllowed,
  positionMenuEnabled,
  positionMenuIndices,
  positionScrubValue,
  positionRadiusScrubSpeed,
  samePositionScope,
} from './policy';
import type {
  PositionAnchor,
  PositionCommand,
  PositionCommandContext,
  PositionContext,
  PositionEdit,
  PositionEngine,
  PositionFocus,
  PositionMenu,
  PositionProperty,
  PositionScrub,
  PositionSnapshot,
  PositionUi,
  PositionScrubModifiers,
} from './types';
export interface PositionState {
  ready: boolean;
  scope: PositionContext | null;
  snapshot: PositionSnapshot | null;
  previewOpen: boolean;
  edit: PositionEdit | null;
  scrub: PositionScrub | null;
  menu: Readonly<{ kind: PositionMenu; anchor: PositionAnchor; index: number }> | null;
  focus: PositionFocus | null;
  connect(engine: PositionEngine): void;
  disconnect(): void;
  publish(): void;
  readUi(): PositionUi;
  cancelInteractions(): void;
  beginEdit(property: PositionProperty, focus?: boolean): boolean;
  setDraft(value: string, composing?: boolean): boolean;
  setComposing(value: boolean): void;
  finishEdit(cancel?: boolean): boolean;
  step(property: PositionProperty, key: string, shift?: boolean): boolean;
  history(direction: 'undo' | 'redo'): boolean;
  beginScrub(property: PositionProperty, pointerId: number, x: number, y: number): boolean;
  moveScrub(pointerId: number, x: number, y: number, modifiers?: PositionScrubModifiers): boolean;
  finishScrub(pointerId?: number, cancel?: boolean): boolean;
  execute(command: PositionCommand): boolean;
  togglePreview(): void;
  openMenu(kind: PositionMenu, anchor: PositionAnchor, keyboard?: boolean): boolean;
  closeMenu(restore?: boolean): void;
  menuKey(key: string): boolean;
  chooseMenu(index: number): boolean;
  canApplyFocus(sequence: number): boolean;
  consumeFocus(sequence: number): void;
}
export function createInspectorPositionStore({
  focusEnvironment = () => ({
    activeElement: typeof document === 'undefined' ? null : document.activeElement,
    body: typeof document === 'undefined' ? null : document.body,
  }),
}: { focusEnvironment?: () => { activeElement: Element | null; body: Element | null } } = {}) {
  let engine: PositionEngine | null = null,
    epoch = 0,
    readTicket = 0,
    focusSequence = 0,
    scrubSequence = 0,
    snapshotKey = '',
    focusOrigin: Element | null = null;
  let session: { owner: PositionEngine; context: PositionCommandContext; token: string } | null =
    null;
  const emptyUi: PositionUi = Object.freeze({ constraintsPreviewOpen: false, menu: null });
  let cachedUi: PositionUi = emptyUi;
  return createStore<PositionState>()((set, get) => {
    function uiValue(): PositionUi {
      const next = get();
      const menu = next.menu?.kind ?? null;
      if (cachedUi.constraintsPreviewOpen !== next.previewOpen || cachedUi.menu !== menu)
        cachedUi = Object.freeze({ constraintsPreviewOpen: next.previewOpen, menu });
      return cachedUi;
    }
    function update(patch: Partial<PositionState>) {
      const before = uiValue();
      set(patch);
      const next = uiValue(),
        owner = engine,
        scope = get().scope;
      if (before !== next && owner && scope) {
        const context = commandContext(owner, scope);
        if (context.isCurrent()) owner.uiChanged(next, context);
      }
    }
    function commandContext(owner: PositionEngine, scope: PositionContext): PositionCommandContext {
      const generation = epoch;
      return {
        ...scope,
        isCurrent() {
          if (engine !== owner || generation !== epoch) return false;
          const next = owner.context();
          return (
            engine === owner &&
            generation === epoch &&
            next.available &&
            samePositionScope(scope, next)
          );
        },
      };
    }
    function release(phase: 'commit' | 'cancel') {
      const closing = session;
      session = null;
      update({ edit: null, scrub: null });
      if (closing) closing.owner.finish(closing.token, phase, closing.context);
    }
    function retire(scope: PositionContext | null) {
      epoch++;
      readTicket++;
      snapshotKey = '';
      update({ scope, snapshot: null, menu: null, focus: null });
      release('cancel');
    }
    function current(): PositionContext | null {
      const owner = engine;
      if (!owner) return null;
      const value = owner.context();
      if (engine !== owner) return null;
      if (!value.available) {
        if (get().scope) retire(null);
        return null;
      }
      const scope = Object.freeze({
        scopeKey: value.scopeKey,
        pageId: value.pageId,
        selectionKey: value.selectionKey,
        available: true,
        editable: value.editable === true,
      });
      if (!get().scope || !samePositionScope(get().scope!, scope)) {
        const reset = get().scope?.scopeKey !== scope.scopeKey;
        retire(scope);
        if (reset) update({ previewOpen: false });
      } else if (get().scope!.editable !== scope.editable) {
        update({ scope });
        if (!scope.editable) {
          release('cancel');
          update({ menu: null, focus: null });
        }
      }
      return get().scope;
    }
    function still(owner: PositionEngine, scope: PositionContext) {
      const next = current();
      return engine === owner && !!next && samePositionScope(scope, next);
    }
    function field(property: PositionProperty) {
      return get().snapshot?.fields.find((item) => item.property === property);
    }
    function requestFocus(value: Omit<PositionFocus, 'sequence'>) {
      focusOrigin = focusEnvironment().activeElement;
      update({ focus: { ...value, sequence: ++focusSequence } });
    }
    function publish() {
      const owner = engine,
        scope = current();
      if (!owner || !scope) return;
      const ticket = ++readTicket,
        value = owner.read();
      if (!still(owner, scope) || ticket !== readTicket) return;
      const mode = value.mode === 'vector-point' ? 'vector-point' : 'node',
        vector =
          mode === 'vector-point' && value.vector
            ? Object.freeze({
                source: value.vector.source,
                editing: value.vector.editing === true,
                editToggle: value.vector.editToggle === true,
                mirrorMode: value.vector.mirrorMode,
                mirrorEnabled: value.vector.mirrorEnabled === true,
              })
            : null;
      const snapshot: PositionSnapshot = Object.freeze({
        mode,
        vector,
        visible: value.visible === true,
        multi: value.multi === true,
        kicker: String(value.kicker),
        note: String(value.note),
        fields: Object.freeze(
          value.fields.map((item) =>
            Object.freeze({
              property: item.property,
              value: item.value,
              display: String(item.display),
              editorValue: String(item.editorValue),
              mixed: item.mixed === true,
              editable: item.editable === true,
              scrubbable: item.scrubbable === true,
            }),
          ),
        ),
        alignmentEnabled: value.alignmentEnabled === true,
        rotateEnabled: value.rotateEnabled === true,
        flipEnabled: value.flipEnabled === true,
        more: value.more,
        layoutPositioning: value.layoutPositioning,
        autoLayoutChild: value.autoLayoutChild === true,
        constraints: value.constraints
          ? Object.freeze({
              horizontal: value.constraints.horizontal,
              vertical: value.constraints.vertical,
              forcedOpen: value.constraints.forcedOpen === true,
            })
          : null,
      });
      const key = JSON.stringify(snapshot);
      if (snapshotKey !== key) {
        snapshotKey = key;
        // Focus alone does not pin the old coordinates when the selection moves.
        const { edit, scrub } = get();
        const latest = edit && !edit.dirty && !edit.composing && !scrub && !session
          ? snapshot.fields.find(item => item.property === edit.property) : null;
        if (edit && latest) {
          update({ snapshot, edit: { ...edit, draft: latest.editorValue, lastValue: latest.value } });
        } else update({ snapshot });
      }
      const editing = get().edit;
      if (editing && (!snapshot.visible || !field(editing.property)?.editable)) {
        release('cancel');
      }
      const menu = get().menu;
      if (menu && !positionMenuEnabled(snapshot, menu.kind)) update({ menu: null, focus: null });
    }
    function preview(value: number, kind: 'input' | 'scrub') {
      const owner = engine,
        scope = current(),
        editing = get().edit;
      if (
        !owner ||
        !scope?.editable ||
        !editing ||
        !Number.isFinite(value) ||
        !field(editing.property)?.editable
      )
        return false;
      if (editing.lastValue === value) return true;
      if (!session) {
        const context = commandContext(owner, scope),
          token = owner.begin(editing.property, kind, context);
        if (!token) return false;
        if (!context.isCurrent() || get().edit !== editing) {
          owner.finish(token, 'cancel', context);
          return false;
        }
        session = { owner, context, token };
        update({ edit: { ...editing, token } });
      }
      const active = session;
      if (!active.context.isCurrent()) {
        release('cancel');
        return false;
      }
      const before = readTicket;
      const accepted = active.owner.preview(active.token, value, active.context);
      if (session !== active || !active.context.isCurrent()) {
        if (session === active) release('cancel');
        return false;
      }
      if (!accepted) {
        release('cancel');
        publish();
        return false;
      }
      if (get().edit) update({ edit: { ...get().edit!, lastValue: value, invalid: false } });
      // The synchronous native preview already publishes the new position.
      if (before === readTicket) publish();
      return true;
    }
    return {
      ready: false,
      scope: null,
      snapshot: null,
      previewOpen: false,
      edit: null,
      scrub: null,
      menu: null,
      focus: null,
      connect(owner) {
        release('cancel');
        engine = owner;
        retire(null);
        update({ ready: true, previewOpen: false });
        publish();
      },
      disconnect() {
        release('cancel');
        engine = null;
        retire(null);
        update({ ready: false });
      },
      publish,
      readUi() {
        return current() ? uiValue() : emptyUi;
      },
      cancelInteractions() {
        release('cancel');
        update({ menu: null, focus: null });
        publish();
      },
      beginEdit(property, focus = false) {
        const scope = current(),
          value = field(property);
        if (!scope?.editable || !value?.editable) return false;
        if (get().edit?.property === property) {
          if (focus)
            requestFocus({ target: 'field', property, index: 0, menu: null, select: true });
          return true;
        }
        get().finishEdit();
        const after = current(),
          next = field(property);
        if (!after?.editable || !samePositionScope(scope, after) || !next?.editable) return false;
        update({
          edit: {
            property,
            token: null,
            dirty: false,
            draft: next.editorValue,
            invalid: false,
            lastValue: next.value,
            composing: false,
          },
          menu: null,
          focus: null,
        });
        if (
          !current() ||
          !samePositionScope(scope, get().scope!) ||
          get().edit?.property !== property
        )
          return false;
        if (focus) requestFocus({ target: 'field', property, index: 0, menu: null, select: true });
        return true;
      },
      setDraft(value, composing = false) {
        const scope = current(),
          editing = get().edit,
          owner = engine;
        if (!editing || !owner || !scope?.editable) return false;
        const parsed = composing ? null : owner.parse(value);
        update({
          edit: {
            ...editing,
            dirty: true,
            draft: value,
            composing,
            invalid: !composing && !!value.trim() && parsed === null,
          },
        });
        return composing || parsed === null ? true : preview(parsed, 'input');
      },
      setComposing(value) {
        const editing = get().edit;
        if (editing) update({ edit: { ...editing, composing: value } });
      },
      finishEdit(cancel = false) {
        current();
        const editing = get().edit;
        if (!editing) return false;
        const incomplete = editing.invalid || !editing.draft.trim();
        const before = readTicket;
        release(cancel || editing.composing || incomplete ? 'cancel' : 'commit');
        if (before === readTicket) publish();
        return true;
      },
      step(property, key, shift = false) {
        const delta = positionArrowDelta(property, key, shift);
        if (delta === null || !get().beginEdit(property) || !engine) return false;
        const parsed = engine.parse(get().edit!.draft);
        if (parsed === null) return true;
        const draft = engine.format(property, parsed + delta);
        if (!get().setDraft(draft)) return true;
        requestFocus({ target: 'field', property, index: 0, menu: null, select: true });
        return true;
      },
      history(direction) {
        if (get().edit) return false;
        return get().execute({ kind: 'history', direction });
      },
      beginScrub(property, pointerId, x, y) {
        const scope = current();
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          !Number.isInteger(pointerId) ||
          !scope?.editable ||
          !field(property)?.scrubbable
        )
          return false;
        get().finishEdit();
        const after = current(),
          value = field(property);
        if (
          !after?.editable ||
          !samePositionScope(scope, after) ||
          !value?.scrubbable ||
          !get().beginEdit(property)
        )
          return false;
        update({
          scrub: {
            sequence: ++scrubSequence,
            property,
            pointerId,
            startX: x,
            x,
            y,
            initialValue: value.value ?? 0,
            active: false,
            accumulatedDelta: 0,
            weightedDelta: 0,
            speedMultiplier: 1,
          },
        });
        return true;
      },
      moveScrub(pointerId, x, y, modifiers = {}) {
        current();
        const scrub = get().scrub;
        if (!scrub || scrub.pointerId !== pointerId || !Number.isFinite(x) || !Number.isFinite(y))
          return false;
        const radius = scrub.property === 'cornerRadius',
          locked = radius && modifiers.pointerLocked === true;
        const delta = locked
          ? scrub.accumulatedDelta + (Number(modifiers.movementX) || 0)
          : x - scrub.startX;
        const movement = delta - scrub.accumulatedDelta,
          speedMultiplier = radius ? positionRadiusScrubSpeed(movement) : 1;
        const weightedDelta = scrub.weightedDelta + movement * speedMultiplier,
          active = scrub.active || Math.abs(delta) >= 3;
        update({
          scrub: {
            ...scrub,
            x: locked ? scrub.x + movement : x,
            y,
            active,
            accumulatedDelta: delta,
            weightedDelta,
            speedMultiplier,
          },
        });
        if (!active) return true;
        const value = positionScrubValue(
          scrub.property,
          scrub.initialValue,
          weightedDelta,
          modifiers,
        );
        if (value === get().edit?.lastValue) return true;
        if (engine && get().edit)
          update({ edit: { ...get().edit!, draft: engine.format(scrub.property, value) } });
        return preview(value, 'scrub');
      },
      finishScrub(pointerId, cancel = false) {
        current();
        const scrub = get().scrub;
        if (!scrub || (pointerId !== undefined && pointerId !== scrub.pointerId)) return false;
        return get().finishEdit(cancel);
      },
      execute(command) {
        const owner = engine,
          scope = current();
        if (!owner || !scope?.editable || !positionCommandAllowed(get().snapshot, command))
          return false;
        get().finishEdit();
        if (
          !still(owner, scope) ||
          !get().scope?.editable ||
          !positionCommandAllowed(get().snapshot, command)
        )
          return false;
        const context = commandContext(owner, scope);
        update({ menu: null, focus: null });
        const accepted = context.isCurrent() && owner.execute(command, context);
        if (context.isCurrent()) publish();
        return accepted;
      },
      togglePreview() {
        if (!current() || !get().snapshot?.constraints) return;
        update({ previewOpen: !get().previewOpen });
      },
      openMenu(kind, anchor, keyboard = false) {
        const scope = current(),
          snapshot = get().snapshot;
        if (
          !scope?.editable ||
          !snapshot ||
          !positionMenuEnabled(snapshot, kind) ||
          !Object.values(anchor).every(Number.isFinite)
        )
          return false;
        if (get().menu?.kind === kind) {
          get().closeMenu();
          return true;
        }
        get().finishEdit();
        const after = current();
        if (
          !after?.editable ||
          !samePositionScope(scope, after) ||
          !positionMenuEnabled(get().snapshot, kind)
        )
          return false;
        const indices = positionMenuIndices(snapshot, kind);
        let index = indices[0] ?? 0;
        if (kind !== 'more') {
          const selected = POSITION_CONSTRAINTS[kind].findIndex(
            ([value]) => value === snapshot.constraints?.[kind],
          );
          if (selected >= 0) index = selected;
        }
        update({
          menu: {
            kind,
            index,
            anchor: Object.freeze({
              left: anchor.left,
              right: anchor.right,
              top: anchor.top,
              bottom: anchor.bottom,
            }),
          },
        });
        if (!current() || !samePositionScope(scope, get().scope!) || get().menu?.kind !== kind)
          return false;
        if (keyboard)
          requestFocus({ target: 'menu', property: null, index, menu: kind, select: false });
        return true;
      },
      closeMenu(restore = false) {
        const scope = current(),
          menu = get().menu;
        update({ menu: null, focus: null });
        const after = current();
        if (restore && menu && scope && after && samePositionScope(scope, after))
          requestFocus({
            target: 'trigger',
            property: null,
            index: 0,
            menu: menu.kind,
            select: false,
          });
      },
      menuKey(key) {
        current();
        const menu = get().menu,
          snapshot = get().snapshot;
        if (!menu || !snapshot) return false;
        if (key === 'Escape') {
          get().closeMenu(true);
          return true;
        }
        if (key === 'Tab') {
          get().closeMenu();
          return false;
        }
        if (key === 'Enter' || key === ' ') {
          get().chooseMenu(menu.index);
          return true;
        }
        const indices = positionMenuIndices(snapshot, menu.kind);
        let index = indices.indexOf(menu.index);
        if (key === 'ArrowDown') index = (index + 1) % indices.length;
        else if (key === 'ArrowUp') index = (index + indices.length - 1) % indices.length;
        else if (key === 'Home') index = 0;
        else if (key === 'End') index = indices.length - 1;
        else return false;
        const next = indices[index] ?? 0;
        update({ menu: { ...menu, index: next } });
        requestFocus({
          target: 'menu',
          property: null,
          index: next,
          menu: menu.kind,
          select: false,
        });
        return true;
      },
      chooseMenu(index) {
        const scope = current();
        const menu = get().menu,
          snapshot = get().snapshot;
        if (!menu || !snapshot || !positionMenuIndices(snapshot, menu.kind).includes(index))
          return false;
        const command: PositionCommand =
          menu.kind === 'more'
            ? { kind: 'more', action: POSITION_MORE[index]![0] }
            : {
                kind: 'constraint',
                axis: menu.kind,
                value: POSITION_CONSTRAINTS[menu.kind][index]![0],
              };
        const result = get().execute(command);
        const after = current();
        if (result && scope && after && samePositionScope(scope, after))
          requestFocus({
            target: 'trigger',
            property: null,
            index: 0,
            menu: menu.kind,
            select: false,
          });
        return result;
      },
      canApplyFocus(sequence) {
        const focus = get().focus;
        if (!focus || focus.sequence !== sequence || !current() || get().focus !== focus)
          return false;
        const environment = focusEnvironment();
        return (
          environment.activeElement === focusOrigin ||
          environment.activeElement === environment.body
        );
      },
      consumeFocus(sequence) {
        if (get().focus?.sequence === sequence) update({ focus: null });
      },
    };
  });
}
export const inspectorPositionStore = createInspectorPositionStore();
