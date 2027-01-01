import { createStore } from "zustand/vanilla";
import {
  clampLayoutValue,
  copyLayoutCommand,
  copyLayoutIntent,
  GRID_FILL_VALUES,
  copyLayoutMenu,
  copyLayoutSnapshot,
  copyLayoutTarget,
  layoutCommandAllowed,
  layoutMenuAllowed,
  layoutMenuKey,
  layoutScrubSpeed,
  layoutScrubValue,
  layoutSpacingProperty,
  layoutTargetKey,
  layoutVariableGroups,
  sameLayoutScope,
} from "./policy";
import type {
  LayoutAnchor,
  LayoutCommand,
  LayoutCommandContext,
  LayoutConstraint,
  LayoutContext,
  LayoutEngine,
  LayoutField,
  LayoutFocus,
  LayoutMenu,
  LayoutMenuRow,
  LayoutNumericTarget,
  LayoutSnapshot,
  LayoutTrackAxis,
  LayoutUi,
  LayoutUiChange,
  LayoutVariableCatalog,
  LayoutVariableProperty,
} from "./types";

interface Edit {
  readonly field: LayoutField;
  // Persistent inputs can hold a focused draft without native click-edit paint.
  readonly explicit: boolean;
  readonly dirty: boolean;
  readonly draft: string;
  readonly invalid: boolean;
  readonly composing: boolean;
  readonly value: number | null;
}
interface Menu {
  readonly sequence: number;
  readonly descriptor: LayoutMenu;
  readonly anchor: LayoutAnchor;
  readonly rows: readonly LayoutMenuRow[];
  readonly index: number;
}
interface Scrub {
  readonly sequence: number;
  readonly pointerId: number;
  readonly startX: number;
  readonly x: number;
  readonly y: number;
  readonly delta: number;
  readonly weighted: number;
  readonly cursorX: number;
  readonly speedMultiplier: number;
  readonly initial: number;
  readonly active: boolean;
}
interface GridDraft {
  readonly columns: string;
  readonly rows: string;
  readonly dirty: boolean;
  readonly preview: Readonly<{ columns: number; rows: number }> | null;
}
interface Reorder {
  readonly sequence: number;
  readonly pointerId: number;
  readonly axis: LayoutTrackAxis;
  readonly id: string;
  readonly startY: number;
  readonly beforeId: string | null;
  readonly active: boolean;
}
export interface LayoutState {
  scope: LayoutContext | null;
  snapshot: LayoutSnapshot | null;
  ui: LayoutUi;
  edit: Edit | null;
  scrub: Scrub | null;
  menus: readonly Menu[];
  focus: LayoutFocus | null;
  gridDraft: GridDraft | null;
  trackSelection: Readonly<{ axis: LayoutTrackAxis; id: string }> | null;
  reorder: Reorder | null;
  variableQuery: string;
  variableFilter: string;
  variableLibrariesOpen: boolean;
  variableCatalog: LayoutVariableCatalog | null;
  variableHighlightId: string | null;
  pickerOffset: Readonly<{ x: number; y: number }>;
  connect(engine: LayoutEngine): void;
  disconnect(): void;
  publish(): void;
  readUi(): LayoutUi;
  changeUi(change: LayoutUiChange): boolean;
  cancelInteractions(): void;
  changePanel(panel: LayoutUi["panel"]): boolean;
  togglePadding(): void;
  hover(target: LayoutNumericTarget | null): void;
  beginEdit(id: string, focus?: boolean): boolean;
  setDraft(value: string, composing?: boolean): boolean;
  finishEdit(cancel?: boolean): boolean;
  step(id: string, key: string, shift?: boolean): boolean;
  beginScrub(id: string, pointerId: number, x: number, y: number): boolean;
  moveScrub(
    pointerId: number,
    x: number,
    y: number,
    modifiers?: {
      shiftKey?: boolean;
      altKey?: boolean;
      movementX?: number;
      pointerLocked?: boolean;
    },
  ): boolean;
  finishScrub(pointerId?: number, cancel?: boolean): boolean;
  execute(command: LayoutCommand, keepMenu?: boolean): boolean;
  openMenu(
    descriptor: LayoutMenu,
    anchor: LayoutAnchor,
    keyboard?: boolean,
    nested?: boolean,
  ): boolean;
  closeMenu(restore?: boolean, all?: boolean): void;
  menuKey(key: string): boolean;
  chooseMenu(index: number): boolean;
  highlightMenu(index: number): void;
  constraintDraft(property: LayoutConstraint, current?: boolean): boolean;
  setGridDraft(axis: "columns" | "rows", value: string): void;
  previewGrid(columns: number | null, rows?: number): void;
  commitGrid(
    keepOpen?: boolean,
    value?: { columns: number; rows: number | null },
  ): boolean;
  gridEscape(): boolean;
  selectTrack(axis: LayoutTrackAxis, id: string): void;
  trackKey(
    axis: LayoutTrackAxis,
    id: string,
    cell: number,
    key: string,
    shift?: boolean,
    editing?: boolean,
  ): boolean;
  beginReorder(
    axis: LayoutTrackAxis,
    id: string,
    pointerId: number,
    y: number,
  ): boolean;
  moveReorder(
    pointerId: number,
    y: number,
    rows: readonly { id: string; top: number; bottom: number }[],
  ): boolean;
  finishReorder(pointerId?: number, cancel?: boolean): boolean;
  setVariableSearch(value: string): void;
  setVariableFilter(value: string): void;
  variableSearchKey(key: string): boolean;
  toggleVariableLibraries(): void;
  chooseVariable(id: string): boolean;
  movePicker(menuSequence: number, x: number, y: number): boolean;
  requestFocus(key: string, select?: boolean): void;
  canApplyFocus(sequence: number): boolean;
  consumeFocus(sequence: number): void;
}
const EMPTY_UI: LayoutUi = Object.freeze({
  panel: "section",
  paddingIndependent: false,
  pendingConstraint: null,
  menu: null,
});
export function createInspectorLayoutStore({
  focusEnvironment = () => ({
    active: typeof document === "undefined" ? null : document.activeElement,
    body: typeof document === "undefined" ? null : document.body,
  }),
}: {
  focusEnvironment?: () => { active: Element | null; body: Element | null };
} = {}) {
  let engine: LayoutEngine | null = null,
    epoch = 0,
    ticket = 0,
    focusSequence = 0,
    gestureSequence = 0,
    closing = false,
    snapshotKey = "",
    origin: Element | null = null;
  let session: {
    owner: LayoutEngine;
    context: LayoutCommandContext;
    token: string;
  } | null = null;
  return createStore<LayoutState>()((set, get) => {
    function commandContext(
      owner: LayoutEngine,
      scope: LayoutContext,
    ): LayoutCommandContext {
      const generation = epoch;
      return {
        ...scope,
        isCurrent() {
          if (owner !== engine || generation !== epoch) return false;
          const next = owner.context();
          return (
            owner === engine &&
            generation === epoch &&
            next.available &&
            next.editable === scope.editable &&
            sameLayoutScope(scope, next)
          );
        },
      };
    }
    function updateUi(patch: Partial<LayoutUi>) {
      const previous = get().ui,
        next = Object.freeze({ ...previous, ...patch });
      if (JSON.stringify(previous) === JSON.stringify(next)) return;
      set({ ui: next });
      const owner = engine,
        scope = get().scope;
      if (owner && scope) {
        const context = commandContext(owner, scope);
        if (context.isCurrent()) owner.uiChanged(next, context);
      }
    }
    function release(cancel: boolean) {
      const active = session;
      session = null;
      set({ edit: null, scrub: null });
      if (!active) return true;
      closing = true;
      try {
        return active.owner.finish(
          active.token,
          cancel ? "cancel" : "commit",
          active.context,
        );
      } finally {
        closing = false;
      }
    }
    function retire(scope: LayoutContext | null) {
      epoch++;
      ticket++;
      snapshotKey = "";
      set({
        scope,
        snapshot: null,
        menus: [],
        focus: null,
        gridDraft: null,
        reorder: null,
        variableCatalog: null,
        variableHighlightId: null,
        variableLibrariesOpen: false,
        trackSelection: null,
      });
      updateUi({ panel: "section", pendingConstraint: null, menu: null });
      release(true);
    }
    function current() {
      const owner = engine;
      if (!owner) return null;
      const value = owner.context();
      if (owner !== engine) return null;
      if (!value.available) {
        if (get().scope) retire(null);
        return null;
      }
      const scope = Object.freeze({
        scopeKey: String(value.scopeKey),
        pageId: String(value.pageId),
        selectionKey: String(value.selectionKey),
        available: true,
        editable: value.editable === true,
      });
      const previous = get().scope;
      if (!previous || !sameLayoutScope(previous, scope)) {
        retire(scope);
        if (previous?.scopeKey !== scope.scopeKey)
          updateUi({ paddingIndependent: false });
      } else if (previous.editable !== scope.editable) {
        set({ scope });
        if (!scope.editable) {
          release(true);
          get().closeMenu(false, true);
        }
      }
      return get().scope;
    }
    function still(owner: LayoutEngine, scope: LayoutContext) {
      const next = current();
      return (
        engine === owner &&
        next &&
        sameLayoutScope(scope, next) &&
        next.editable === scope.editable
      );
    }
    function field(id: string, snapshot = get().snapshot): LayoutField | null {
      const existing = snapshot?.fields.find((value) => value.id === id);
      if (existing) return existing;
      const track = snapshot?.grid?.tracks.find(
        (value) => `track:${value.axis}:${value.id}` === id,
      );
      return track
        ? (Object.freeze({
            id,
            target: { kind: "track", axis: track.axis, id: track.id },
            label: track.axis === "column" ? "Column width" : "Row height",
            icon: "",
            prefix: "",
            row: "dimensions",
            value: track.value,
            display: track.display,
            editorValue:
              track.mode === "FILL" ? track.display : String(track.value),
            placeholder: "",
            compactMode: "",
            mixed: false,
            editable: track.mode !== "HUG",
            scrubbable: false,
            persistent: true,
            live: true,
            escape: "commit",
            min: track.mode === "FILL" ? 0.001 : 0,
            max: null,
            fixedScrub: false,
            menu: null,
            variable: null,
            binding: null,
          }) as LayoutField)
        : null;
    }
    function focus(key: string, select = false) {
      origin = focusEnvironment().active;
      set({ focus: Object.freeze({ sequence: ++focusSequence, key, select }) });
    }
    function publish() {
      const owner = engine,
        scope = current();
      if (!owner || !scope) return;
      const request = ++ticket,
        snapshot = copyLayoutSnapshot(owner.read(get().ui));
      if (!still(owner, scope) || request !== ticket) return;
      const key = JSON.stringify(snapshot);
      if (snapshotKey !== key) {
        snapshotKey = key;
        // A focused field still follows geometry updates until a draft or scrub starts.
        const { edit, scrub } = get();
        const latest = edit && !edit.dirty && !scrub && !session
          ? field(edit.field.id, snapshot) : null;
        if (edit && latest) {
          set({ snapshot, edit: { ...edit, field: latest, draft: latest.editorValue, value: latest.value } });
        } else set({ snapshot });
      }
      if (!snapshot.visible) {
        get().cancelInteractions();
        return;
      }
      if (get().ui.panel === "grid" && !snapshot.grid)
        updateUi({ panel: "section" });
      if (
        get().menus.some(
          (menu) => !layoutMenuAllowed(snapshot, menu.descriptor),
        )
      )
        get().closeMenu(false, true);
      const edit = get().edit;
      if (edit && !field(edit.field.id)?.editable) release(true);
      const selected = get().trackSelection;
      if (
        selected &&
        !snapshot.grid?.tracks.some(
          (row) => row.id === selected.id && row.axis === selected.axis,
        )
      )
        set({ trackSelection: null });
    }
    function preview(value: number, kind: "input" | "scrub") {
      const owner = engine,
        scope = current(),
        edit = get().edit;
      if (!owner || !scope?.editable || !edit || closing) return false;
      if (edit.value === value && !edit.field.binding) return true;
      if (!session) {
        const context = commandContext(owner, scope),
          token = owner.begin(
            copyLayoutTarget(edit.field.target),
            kind,
            context,
          );
        if (!token) return false;
        if (!still(owner, scope) || get().edit !== edit) {
          owner.finish(token, "cancel", context);
          return false;
        }
        session = { owner, context, token };
      }
      const active = session, before = ticket;
      if (
        !active.context.isCurrent() ||
        !owner.preview(active.token, value, active.context)
      )
        return false;
      if (!still(owner, scope) || session !== active) return false;
      set({ edit: { ...edit, value, invalid: false } });
      // Native writes normally publish synchronously. A delayed publication
      // must not leave the paired dimension behind while the ratio is locked.
      if (ticket === before && edit.field.row === "dimensions") publish();
      return true;
    }
    function readCatalog(highlightFirst = false) {
      const owner = engine,
        scope = current(),
        opening = get().menus.at(-1),
        menu = opening?.descriptor;
      if (!owner || !scope || menu?.kind !== "variables") return;
      const request = ++ticket,
        query = get().variableQuery,
        filter = get().variableFilter;
      const value = owner.variables(menu.property, query, filter);
      if (
        !still(owner, scope) ||
        request !== ticket ||
        get().menus.at(-1) !== opening ||
        get().variableQuery !== query ||
        get().variableFilter !== filter
      )
        return;
      const catalog = Object.freeze({
        rows: Object.freeze(
          value.rows.slice(0, 96).map((row) =>
            Object.freeze({
              id: String(row.id),
              name: String(row.name),
              leaf: String(row.leaf),
              collection: String(row.collection),
              path: String(row.path),
              value: String(row.value),
              selected: row.selected === true,
            }),
          ),
        ),
        libraries: Object.freeze(
          value.libraries.map((row) =>
            Object.freeze({ id: String(row.id), label: String(row.label) }),
          ),
        ),
      });
      set({
        variableCatalog: catalog,
        variableHighlightId: highlightFirst
          ? layoutVariableGroups(catalog.rows)[0]?.rows[0]?.id ?? null
          : null,
      });
    }
    return {
      scope: null,
      snapshot: null,
      ui: EMPTY_UI,
      edit: null,
      scrub: null,
      menus: [],
      focus: null,
      gridDraft: null,
      trackSelection: null,
      reorder: null,
      variableQuery: "",
      variableFilter: "ALL_LIBRARIES",
      variableLibrariesOpen: false,
      variableCatalog: null,
      variableHighlightId: null,
      pickerOffset: { x: 0, y: 0 },
      connect(owner) {
        get().disconnect();
        engine = owner;
        publish();
      },
      disconnect() {
        release(true);
        epoch++;
        ticket++;
        engine = null;
        snapshotKey = "";
        set({
          scope: null,
          snapshot: null,
          ui: EMPTY_UI,
          edit: null,
          scrub: null,
          menus: [],
          focus: null,
          gridDraft: null,
          reorder: null,
          variableCatalog: null,
          variableHighlightId: null,
          trackSelection: null,
        });
      },
      publish,
      readUi() {
        current();
        return get().ui;
      },
      changeUi(change) {
        const owner = engine,
          scope = current();
        if (!owner || !scope || closing) return false;
        const previous = get().ui;
        const patch: {
          paddingIndependent?: boolean;
          panel?: LayoutUi["panel"];
        } = {};
        if (typeof change?.paddingIndependent === "boolean")
          patch.paddingIndependent = change.paddingIndependent;
        if (change?.panel === "section" || change?.panel === "grid")
          patch.panel = change.panel;
        if (patch.panel === "grid" && !get().snapshot?.grid) return false;
        if (
          (patch.panel === undefined || patch.panel === previous.panel) &&
          (patch.paddingIndependent === undefined ||
            patch.paddingIndependent === previous.paddingIndependent)
        )
          return true;
        // Retire the old control before hiding/replacing its presentation. No commit or focus request.
        if (!release(true) || !still(owner, scope)) return false;
        set({
          menus: [],
          focus: null,
          reorder: null,
          gridDraft: null,
          variableLibrariesOpen: false,
          variableCatalog: null,
          variableHighlightId: null,
        });
        updateUi({ ...patch, menu: null, pendingConstraint: null });
        if (!still(owner, scope)) return false;
        owner.hover(null, commandContext(owner, scope));
        if (!still(owner, scope)) return false;
        publish();
        return !!still(owner, scope);
      },
      cancelInteractions() {
        const owner = engine,
          scope = current();
        release(true);
        set({
          reorder: null,
          gridDraft: null,
          menus: [],
          focus: null,
          variableLibrariesOpen: false,
          variableCatalog: null,
          variableHighlightId: null,
        });
        updateUi({ menu: null, pendingConstraint: null });
        if (owner && scope && still(owner, scope))
          owner.hover(null, commandContext(owner, scope));
      },
      changePanel(panel) {
        const scope = current(),
          enteringGrid = panel === "grid" && get().ui.panel !== "grid";
        if (!scope || (panel === "grid" && !get().snapshot?.grid)) return false;
        get().finishEdit();
        if (!current() || !sameLayoutScope(scope, get().scope!)) return false;
        get().closeMenu(false, true);
        updateUi({ panel });
        publish();
        if (current() && sameLayoutScope(scope, get().scope!)) {
          if (enteringGrid) {
            const first = get().snapshot?.grid?.tracks.find(
              (track) => track.axis === "column",
            );
            if (first) get().selectTrack("column", first.id);
          }
          focus(
            panel === "grid" ? "track:first:column" : "menu:grid-dimensions",
          );
        }
        return true;
      },
      togglePadding() {
        const scope = current();
        if (!scope?.editable || !get().snapshot?.padding) return;
        get().finishEdit();
        if (!current() || !sameLayoutScope(scope, get().scope!)) return;
        const independent = !get().ui.paddingIndependent;
        updateUi({ paddingIndependent: independent });
        publish();
        if (current() && sameLayoutScope(scope, get().scope!))
          focus(
            independent ? "field:paddingLeft" : "padding-toggle",
            independent,
          );
      },
      hover(target) {
        const owner = engine,
          scope = current();
        if (owner && scope)
          owner.hover(
            target ? copyLayoutTarget(target) : null,
            commandContext(owner, scope),
          );
      },
      beginEdit(id, requestFocus = false) {
        const owner = engine,
          scope = current(),
          target = field(id);
        if (!owner || !scope?.editable || !target?.editable || closing)
          return false;
        if (get().edit?.field.id !== id) {
          get().finishEdit();
          if (get().edit || !still(owner, scope)) return false;
          const refreshed = field(id);
          if (!refreshed?.editable) return false;
          const menu = get().menus.at(-1)?.descriptor;
          const keepsFillMenu =
            menu?.kind === "track-fill" &&
            refreshed.target.kind === "track" &&
            menu.axis === refreshed.target.axis &&
            menu.id === refreshed.target.id;
          if (!keepsFillMenu) get().closeMenu(false, true);
          set({
            edit: {
              field: refreshed,
              explicit: requestFocus,
              dirty: false,
              draft: refreshed.editorValue,
              invalid: false,
              composing: false,
              value: refreshed.value,
            },
          });
        }
        if (requestFocus) {
          const edit = get().edit;
          if (edit && !edit.explicit) set({ edit: { ...edit, explicit: true } });
          focus(`field:${id}`, true);
        }
        return true;
      },
      setDraft(value, composing = false) {
        const scope = current(),
          edit = get().edit;
        if (!scope?.editable || !edit || !engine) return false;
        set({ edit: { ...edit, dirty: true, draft: value, composing, invalid: false } });
        if (composing) return true;
        if (edit.field.row === "gap" && value.trim().toLowerCase() === "auto")
          return true;
        const parsed = engine.parse(value);
        if (parsed === null) {
          set({ edit: { ...get().edit!, invalid: true } });
          return false;
        }
        if (!edit.field.live) return true;
        return preview(clampLayoutValue(edit.field, parsed), "input");
      },
      finishEdit(cancel = false) {
        current();
        const edit = get().edit;
        if (!edit) return true;
        if (edit.composing && !cancel) return false;
        // Formatted text sizes, Mixed baselines and Auto labels are display values.
        // Simply moving focus must never write them back into the document.
        if (!edit.dirty && !session) {
          release(cancel);
          return !cancel;
        }
        const spacingProperty = layoutSpacingProperty(edit.field);
        if (
          !cancel &&
          edit.field.row === "gap" &&
          spacingProperty &&
          edit.draft.trim().toLowerCase() === "auto"
        ) {
          const owner = engine,
            scope = current(),
            property = spacingProperty;
          release(true);
          if (!owner || !scope || !still(owner, scope)) return false;
          const command = { kind: "spacing", property, value: "AUTO" } as const;
          if (!layoutCommandAllowed(get().snapshot, command)) return false;
          const context = commandContext(owner, scope),
            accepted = owner.execute(command, context);
          if (context.isCurrent()) publish();
          return accepted;
        }
        // A scrub label is rounded for display. Re-parsing it on pointerup
        // would overwrite the last accepted geometry with a second value.
        const parsed = get().scrub ? edit.value : engine?.parse(edit.draft) ?? null;
        const before = ticket;
        if (cancel || parsed === null) {
          release(true);
          if (before === ticket) publish();
          return false;
        }
        const value = clampLayoutValue(edit.field, parsed);
        if (!session && value === edit.field.value && !edit.field.binding) {
          release(false);
          return true;
        }
        if (
          (!session || value !== edit.value) &&
          !preview(value, get().scrub ? "scrub" : "input")
        ) {
          release(true);
          return false;
        }
        const prior = ticket;
        const accepted = release(false);
        if (accepted) {
          const pending = get().ui.pendingConstraint;
          updateUi({ pendingConstraint: null });
          if (pending || prior === ticket) publish();
        }
        return accepted;
      },
      step(id, key, shift = false) {
        if ((key !== "ArrowUp" && key !== "ArrowDown") || !get().beginEdit(id))
          return false;
        const edit = get().edit!,
          parsed = engine?.parse(edit.draft) ?? edit.field.value;
        if (parsed === null) return false;
        const value = clampLayoutValue(
          edit.field.row === "min" ||
            edit.field.row === "max" ||
            edit.field.target.kind === "track"
            ? { ...edit.field, min: 0.01 }
            : edit.field,
          parsed + (key === "ArrowUp" ? 1 : -1) * (shift ? 10 : 1),
        );
        set({ edit: { ...edit, dirty: true, draft: String(value) } });
        return get().finishEdit();
      },
      beginScrub(id, pointerId, x, y) {
        const owner = engine,
          scope = current(),
          target = field(id);
        if (
          !owner ||
          !scope?.editable ||
          !target?.scrubbable ||
          target.binding ||
          (target.scrubValue ?? target.value) === null ||
          ![x, y].every(Number.isFinite) ||
          closing
        )
          return false;
        get().finishEdit();
        if (!still(owner, scope)) return false;
        if (get().edit) return false;
        if (!get().beginEdit(id)) return false;
        const refreshed = get().edit?.field;
        if (
          !refreshed?.scrubbable ||
          (refreshed.scrubValue ?? refreshed.value) === null ||
          refreshed.binding
        )
          return false;
        set({
          scrub: {
            sequence: ++gestureSequence,
            pointerId,
            startX: x,
            x,
            y,
            delta: 0,
            weighted: 0,
            cursorX: x,
            speedMultiplier: 1,
            initial: (refreshed.scrubValue ?? refreshed.value)!,
            active: false,
          },
        });
        return true;
      },
      moveScrub(pointerId, x, y, modifiers = {}) {
        current();
        const scrub = get().scrub,
          edit = get().edit;
        if (
          !scrub ||
          !edit ||
          scrub.pointerId !== pointerId ||
          ![x, y].every(Number.isFinite)
        )
          return false;
        const movement = modifiers.pointerLocked
          ? Number(modifiers.movementX) || 0
          : x - scrub.x;
        const delta = scrub.delta + movement,
          speedMultiplier = edit.field.fixedScrub
            ? 1
            : layoutScrubSpeed(movement),
          weighted = scrub.weighted + movement * speedMultiplier;
        const active = scrub.active || Math.abs(delta) >= 3;
        set({
          scrub: {
            ...scrub,
            x,
            y,
            cursorX: modifiers.pointerLocked ? scrub.cursorX + movement : x,
            speedMultiplier,
            delta,
            weighted,
            active,
          },
        });
        if (!active) return true;
        const value = layoutScrubValue(
          edit.field,
          scrub.initial,
          edit.field.fixedScrub ? delta : weighted,
          modifiers,
        );
        if (value === edit.value || (!session && value === scrub.initial))
          return true;
        if (!preview(value, "scrub")) return false;
        if (get().edit)
          set({
            edit: {
              ...get().edit!,
              draft: engine!.format(edit.field.target, value),
            },
          });
        return true;
      },
      finishScrub(pointerId, cancel = false) {
        current();
        const scrub = get().scrub;
        if (
          !scrub ||
          (pointerId !== undefined && scrub.pointerId !== pointerId)
        )
          return false;
        if (!scrub.active) release(true);
        else get().finishEdit(cancel);
        return true;
      },
      execute(command, keepMenu = false) {
        const owner = engine,
          scope = current();
        if (
          !owner ||
          !scope?.editable ||
          !layoutCommandAllowed(get().snapshot, command) ||
          closing
        )
          return false;
        if (
          !get().finishEdit() ||
          !still(owner, scope) ||
          !layoutCommandAllowed(get().snapshot, command)
        )
          return false;
        const previousTracks =
          "axis" in command && command.kind.startsWith("track-")
            ? get().snapshot?.grid?.tracks.filter(
                (row) => row.axis === command.axis,
              ) || []
            : [];
        const previousIndex =
          "id" in command
            ? previousTracks.findIndex((row) => row.id === command.id)
            : -1;
        const context = commandContext(owner, scope);
        if (!keepMenu) get().closeMenu(false, true);
        if (!context.isCurrent()) return false;
        const focusAtDispatch = focusSequence;
        const accepted = owner.execute(copyLayoutCommand(command), context);
        if (context.isCurrent()) {
          if (
            accepted &&
            (command.kind === "toggle-auto-layout" ||
              command.kind === "flow")
          )
            updateUi({ paddingIndependent: false });
          publish();
          if (accepted && context.isCurrent() && command.kind === "track-mode")
            get().selectTrack(command.axis, command.id);
          if (accepted && context.isCurrent() && command.kind === "track-add") {
            const rows =
                get().snapshot?.grid?.tracks.filter(
                  (row) => row.axis === command.axis,
                ) || [],
              added =
                rows.find(
                  (row) =>
                    !previousTracks.some((before) => before.id === row.id),
                ) || rows.at(-1);
            if (added)
              set({ trackSelection: { axis: command.axis, id: added.id } });
            focus(`track-add:${command.axis}`);
          }
          if (
            accepted &&
            context.isCurrent() &&
            command.kind === "track-remove"
          ) {
            const rows =
                get().snapshot?.grid?.tracks.filter(
                  (row) => row.axis === command.axis,
                ) || [],
              next =
                rows[Math.min(Math.max(previousIndex, 0), rows.length - 1)];
            if (next) {
              set({ trackSelection: { axis: command.axis, id: next.id } });
              focus(`track-remove:${command.axis}:${next.id}`);
            } else focus("canvas");
          }
          if (
            accepted &&
            context.isCurrent() &&
            command.kind === "variable" &&
            focusSequence === focusAtDispatch &&
            !get().menus.length
          )
            focus("canvas");
        }
        return accepted;
      },
      openMenu(descriptor, anchor, keyboard = false, nested = false) {
        const owner = engine,
          scope = current();
        if (
          !owner ||
          !scope?.editable ||
          !layoutMenuAllowed(get().snapshot, descriptor) ||
          !Object.values(anchor).every(Number.isFinite) ||
          closing
        )
          return false;
        if (
          layoutMenuKey(
            get().menus.at(-1)?.descriptor ?? { kind: "settings" },
          ) === layoutMenuKey(descriptor) &&
          get().menus.length
        ) {
          get().closeMenu(true);
          return true;
        }
        get().finishEdit();
        if (get().edit || !still(owner, scope)) return false;
        const request = ++ticket,
          rows = (
            descriptor.kind === "grid-rows"
              ? [
                  {
                    id: "1",
                    label: "1",
                    icon: "",
                    divider: false,
                    selected: get().gridDraft?.rows === "1",
                    disabled: false,
                    intent: null,
                  },
                  {
                    id: "auto",
                    label: "Auto",
                    icon: "",
                    divider: false,
                    selected: get().gridDraft?.rows?.toLowerCase() === "auto",
                    disabled: false,
                    intent: null,
                  },
                ]
              : owner.menu(descriptor)
          ).map((row) =>
            Object.freeze({
              id: String(row.id),
              label: String(row.label),
              icon: String(row.icon),
              divider: row.divider === true,
              selected: row.selected === true,
              disabled: row.disabled === true,
              intent: copyLayoutIntent(row.intent),
            }),
          );
        if (!still(owner, scope) || request !== ticket) return false;
        const selected = rows.findIndex(
            (row) => row.selected && !row.disabled && !row.divider,
          ),
          index =
            descriptor.kind === "constraint" &&
            get().snapshot?.fields.find(
              (field) => field.id === descriptor.property,
            )?.binding
              ? -1
              : selected >= 0
                ? selected
                : rows.findIndex((row) => !row.disabled && !row.divider);
        const menu = Object.freeze({
          sequence: ++gestureSequence,
          descriptor: copyLayoutMenu(descriptor),
          anchor: Object.freeze({
            left: anchor.left,
            right: anchor.right,
            top: anchor.top,
            bottom: anchor.bottom,
          }),
          rows: Object.freeze(rows),
          index,
        });
        set({
          menus: Object.freeze([
            ...(nested ? get().menus.slice(0, 1) : []),
            menu,
          ]),
          pickerOffset: { x: 0, y: 0 },
          variableLibrariesOpen: false,
          variableCatalog: null,
          variableHighlightId: null,
        });
        updateUi({ menu: menu.descriptor });
        if (!still(owner, scope)) return false;
        if (descriptor.kind === "grid-dimensions") {
          const grid = get().snapshot!.grid!;
          set({
            gridDraft: {
              columns: String(grid.columns),
              rows: grid.rows === null ? "Auto" : String(grid.rows),
              dirty: false,
              preview: null,
            },
          });
        }
        if (descriptor.kind === "variables") {
          set({
            variableQuery: "",
            variableCatalog: null,
            variableHighlightId: null,
            variableFilter: [
              "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight",
            ].includes(descriptor.property)
              ? "CREATED_IN_FILE"
              : "ALL_LIBRARIES",
          });
          readCatalog();
          if (get().menus.at(-1) === menu) focus("variable-search");
        } else if (descriptor.kind === "track-fill")
          focus(`field:track:${descriptor.axis}:${descriptor.id}`);
        else if (descriptor.kind === "constraint")
          focus(`constraint-owner:${descriptor.property}`);
        else if (descriptor.kind === "grid-dimensions") focus("grid-columns");
        else if (keyboard)
          focus(
            descriptor.kind === "settings"
              ? "settings-dialog"
              : `menu-option:${index}`,
          );
        return true;
      },
      closeMenu(restore = false, all = false) {
        const scope = current(),
          menus = get().menus,
          top = all ? menus[0] : menus.at(-1);
        const next = all ? [] : menus.slice(0, -1);
        set({
          menus: next,
          focus: null,
          variableLibrariesOpen: false,
          variableCatalog: null,
          variableHighlightId: null,
        });
        updateUi({ menu: next.at(-1)?.descriptor ?? null });
        if (
          restore &&
          top &&
          scope &&
          current() &&
          sameLayoutScope(scope, get().scope!)
        )
          focus(
            top.descriptor.kind === "track-fill"
              ? `field:track:${top.descriptor.axis}:${top.descriptor.id}`
              : top.descriptor.kind === "constraint"
                ? `field:${top.descriptor.property}`
                : `menu:${layoutMenuKey(top.descriptor)}`,
          );
      },
      menuKey(key) {
        current();
        const menus = get().menus,
          menu = menus.at(-1);
        if (!menu) return false;
        if (key === "Escape") {
          if (
            menu.descriptor.kind === "grid-dimensions" ||
            menu.descriptor.kind === "grid-rows"
          ) {
            if (get().gridEscape()) {
              if (menu.descriptor.kind === "grid-rows") get().closeMenu(false);
            } else get().closeMenu(true, true);
            return true;
          }
          if (get().variableLibrariesOpen) {
            set({ variableLibrariesOpen: false });
            focus("variable-library");
            return true;
          }
          get().closeMenu(true);
          return true;
        }
        if (key === "Tab") {
          get().closeMenu(false, true);
          return false;
        }
        if (key === "Enter" || key === " ") return get().chooseMenu(menu.index);
        const rows = menu.rows
          .map((row, index) => (!row.disabled && !row.divider ? index : -1))
          .filter((index) => index >= 0);
        if (!rows.length) return false;
        let index = rows.indexOf(menu.index);
        if (key === "ArrowDown") index = Math.min(index + 1, rows.length - 1);
        else if (key === "ArrowUp") index = Math.max(index - 1, 0);
        else if (key === "Home") index = 0;
        else if (key === "End") index = rows.length - 1;
        else return false;
        const next = rows[index]!;
        set({ menus: [...menus.slice(0, -1), { ...menu, index: next }] });
        focus(
          menu.descriptor.kind === "track-fill"
            ? `field:track:${menu.descriptor.axis}:${menu.descriptor.id}`
            : menu.descriptor.kind === "constraint"
              ? `constraint-owner:${menu.descriptor.property}`
              : `menu-option:${next}`,
        );
        return true;
      },
      highlightMenu(index) {
        current();
        const menus = get().menus,
          menu = menus.at(-1),
          row = menu?.rows[index];
        if (
          menu &&
          row &&
          !row.disabled &&
          !row.divider &&
          menu.index !== index
        )
          set({ menus: [...menus.slice(0, -1), { ...menu, index }] });
      },
      chooseMenu(index) {
        const scope = current(),
          menu = get().menus.at(-1),
          row = menu?.rows[index];
        if (!scope?.editable || !menu || !row || row.disabled || row.divider)
          return false;
        if (menu.descriptor.kind === "grid-rows")
          return get().commitGrid(false, {
            columns: Math.min(
              100,
              Math.max(1, Math.round(Number(get().gridDraft?.columns) || 1)),
            ),
            rows: row.id === "auto" ? null : 1,
          });
        if (menu.descriptor.kind === "track-fill") {
          const value = Number(row.id);
          if (!GRID_FILL_VALUES.includes(value)) return false;
          const descriptor = menu.descriptor,
            id = `track:${descriptor.axis}:${descriptor.id}`;
          if (!get().beginEdit(id)) return false;
          get().setDraft(String(value));
          const accepted = get().finishEdit();
          if (accepted && current() && sameLayoutScope(scope, get().scope!)) {
            get().selectTrack(descriptor.axis, descriptor.id);
            get().closeMenu(false, true);
            focus(`field:${id}`, true);
          }
          return accepted;
        }
        if (!row.intent) return false;
        const intent = row.intent;
        if (intent.kind === "constraint-draft")
          return get().constraintDraft(intent.property, intent.current);
        if (intent.kind === "variables") {
          set({ variableFilter: intent.filter });
          return get().openMenu(
            { kind: "variables", property: intent.property },
            menu.anchor,
            true,
          );
        }
        const keep = menu.descriptor.kind === "settings-choice";
        const accepted = get().execute(intent.command, keep);
        if (accepted && current() && sameLayoutScope(scope, get().scope!)) {
          if (keep) get().closeMenu(true);
          else focus(`menu:${layoutMenuKey(menu.descriptor)}`);
        }
        return accepted;
      },
      constraintDraft(property, useCurrent = false) {
        const scope = current();
        if (!scope?.editable) return false;
        const axis = property.endsWith("Height") ? "height" : "width",
          dimension = get().snapshot?.fields.find(
            (row) =>
              row.target.kind === "property" && row.target.property === axis,
          );
        if (!dimension) return false;
        get().closeMenu(false, true);
        updateUi({ pendingConstraint: property });
        publish();
        if (!current() || !sameLayoutScope(scope, get().scope!)) return false;
        if (!get().beginEdit(property, true)) return false;
        if (useCurrent)
          set({
            edit: {
              ...get().edit!,
              dirty: true,
              draft: dimension.editorValue,
              invalid: false,
            },
          });
        return true;
      },
      setGridDraft(axis, value) {
        current();
        const draft = get().gridDraft;
        if (draft)
          set({
            gridDraft: { ...draft, [axis]: value, dirty: true, preview: null },
          });
      },
      previewGrid(columns, rows = 1) {
        current();
        const draft = get().gridDraft;
        if (draft)
          set({
            gridDraft: {
              ...draft,
              preview:
                columns === null
                  ? null
                  : {
                      columns: Math.min(12, Math.max(1, columns)),
                      rows: Math.min(8, Math.max(1, rows)),
                    },
            },
          });
      },
      commitGrid(keepOpen = false, explicit) {
        const scope = current(),
          draft = get().gridDraft;
        if (!scope?.editable || !draft) return false;
        const parse = (value: string) =>
          Math.min(100, Math.max(1, Math.round(Number(value) || 1)));
        const value = explicit ?? {
          columns: parse(draft.columns),
          rows:
            draft.rows.trim().toLowerCase() === "auto"
              ? null
              : parse(draft.rows),
        };
        const accepted = get().execute(
          { kind: "grid-dimensions", ...value },
          keepOpen,
        );
        if (accepted && current() && sameLayoutScope(scope, get().scope!)) {
          set({
            gridDraft: {
              columns: String(value.columns),
              rows: value.rows === null ? "Auto" : String(value.rows),
              dirty: false,
              preview: null,
            },
          });
          if (!keepOpen) focus("menu:grid-dimensions");
        }
        return accepted;
      },
      gridEscape() {
        const draft = get().gridDraft,
          grid = get().snapshot?.grid;
        if (!draft?.dirty || !grid) return false;
        set({
          gridDraft: {
            columns: String(grid.columns),
            rows: grid.rows === null ? "Auto" : String(grid.rows),
            dirty: false,
            preview: null,
          },
        });
        return true;
      },
      selectTrack(axis, id) {
        if (
          current() &&
          get().snapshot?.grid?.tracks.some(
            (row) => row.axis === axis && row.id === id,
          )
        )
          set({ trackSelection: { axis, id } });
      },
      trackKey(axis, id, cell, key, shift = false, editing = false) {
        if (!current() || get().ui.panel !== "grid" || get().menus.length)
          return false;
        const rows =
            get().snapshot?.grid?.tracks.filter((row) => row.axis === axis) ??
            [],
          index = rows.findIndex((row) => row.id === id);
        if (index < 0) return false;
        if (key === "Escape" && editing) {
          get().finishEdit();
          focus(`track-cell:${axis}:${id}:2`);
          return true;
        }
        if (key === "Tab") {
          focus(
            shift
              ? `track-add:${axis}`
              : axis === "column"
                ? "track-add:row"
                : "inspector-resizer",
          );
          return true;
        }
        if (editing) return false;
        if ((key === "Enter" || key === " ") && cell === 2) {
          get().beginEdit(`track:${axis}:${id}`, true);
          return true;
        }
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key))
          return false;
        const nextRow =
          rows[
            Math.max(
              0,
              Math.min(
                rows.length - 1,
                index + (key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0),
              ),
            )
          ]!;
        const nextCell = Math.max(
          0,
          Math.min(
            3,
            cell + (key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0),
          ),
        );
        focus(`track-cell:${axis}:${nextRow.id}:${nextCell}`);
        return true;
      },
      beginReorder(axis, id, pointerId, y) {
        const scope = current();
        if (
          !scope?.editable ||
          !Number.isFinite(y) ||
          !get().snapshot?.grid?.tracks.some(
            (row) => row.axis === axis && row.id === id,
          )
        )
          return false;
        get().finishEdit();
        if (!current() || !sameLayoutScope(scope, get().scope!)) return false;
        get().selectTrack(axis, id);
        set({
          reorder: {
            sequence: ++gestureSequence,
            axis,
            id,
            pointerId,
            startY: y,
            beforeId: null,
            active: false,
          },
        });
        return true;
      },
      moveReorder(pointerId, y, rows) {
        current();
        const drag = get().reorder;
        if (!drag || pointerId !== drag.pointerId || !Number.isFinite(y))
          return false;
        const allowed =
          get()
            .snapshot?.grid?.tracks.filter((row) => row.axis === drag.axis)
            .map((row) => row.id) ?? [];
        const measured = allowed.map((id) => rows.find((row) => row.id === id));
        if (
          measured.some(
            (row) =>
              !row || !Number.isFinite(row.top) || !Number.isFinite(row.bottom),
          )
        )
          return false;
        const sourceIndex = allowed.indexOf(drag.id);
        if (sourceIndex < 0) return false;
        const boundary = measured.findIndex((row) => y <= row!.bottom);
        const insertionIndex = boundary < 0 ? measured.length : boundary;
        const targetIndex = Math.max(
          0,
          Math.min(
            allowed.length - 1,
            insertionIndex - (sourceIndex < insertionIndex ? 1 : 0),
          ),
        );
        const reordered = allowed.filter((id) => id !== drag.id);
        reordered.splice(targetIndex, 0, drag.id);
        set({
          reorder: {
            ...drag,
            active: drag.active || Math.abs(y - drag.startY) >= 2,
            beforeId: reordered[targetIndex + 1] ?? null,
          },
        });
        return true;
      },
      finishReorder(pointerId, cancel = false) {
        current();
        const drag = get().reorder;
        if (!drag || (pointerId !== undefined && pointerId !== drag.pointerId))
          return false;
        set({ reorder: null });
        if (!cancel && drag.active) {
          const tracks =
              get().snapshot?.grid?.tracks.filter(
                (row) => row.axis === drag.axis,
              ) ?? [],
            index = tracks.findIndex((row) => row.id === drag.id),
            currentBefore = tracks[index + 1]?.id ?? null;
          if (
            currentBefore !== drag.beforeId &&
            get().execute({
              kind: "track-reorder",
              axis: drag.axis,
              id: drag.id,
              beforeId: drag.beforeId,
            })
          )
            focus(`track-cell:${drag.axis}:${drag.id}:0`);
        }
        return true;
      },
      setVariableSearch(value) {
        if (!current() || get().menus.at(-1)?.descriptor.kind !== "variables")
          return;
        set({ variableQuery: value, variableHighlightId: null });
        readCatalog(!!value.trim());
      },
      setVariableFilter(value) {
        if (!current() || get().menus.at(-1)?.descriptor.kind !== "variables")
          return;
        const allowed =
          value === "ALL_LIBRARIES" ||
          value === "CREATED_IN_FILE" ||
          get().variableCatalog?.libraries.some((row) => row.id === value);
        if (!allowed) return;
        const opening = get().menus.at(-1);
        set({
          variableFilter: value,
          variableLibrariesOpen: false,
          variableHighlightId: null,
        });
        readCatalog();
        if (get().menus.at(-1) === opening) focus("variable-search");
      },
      variableSearchKey(key) {
        if (
          !current() ||
          get().menus.at(-1)?.descriptor.kind !== "variables" ||
          get().variableLibrariesOpen
        )
          return false;
        const rows = layoutVariableGroups(get().variableCatalog?.rows ?? [])
          .flatMap(group => group.rows);
        if (!rows.length) return false;
        const highlighted = rows.findIndex(row => row.id === get().variableHighlightId);
        if (key === "Enter") {
          if (highlighted < 0) return false;
          get().chooseVariable(rows[highlighted]!.id);
          return true;
        }
        const active = highlighted >= 0
          ? highlighted
          : rows.findIndex(row => row.selected);
        let index: number;
        if (key === "Home") index = 0;
        else if (key === "End") index = rows.length - 1;
        else if (key === "ArrowDown" || key === "ArrowUp")
          index = active < 0 ? 0 : Math.max(
            0,
            Math.min(rows.length - 1, active + (key === "ArrowDown" ? 1 : -1)),
          );
        else return false;
        set({ variableHighlightId: rows[index]!.id });
        return true;
      },
      toggleVariableLibraries() {
        if (current() && get().menus.at(-1)?.descriptor.kind === "variables")
          set({ variableLibrariesOpen: !get().variableLibrariesOpen });
      },
      chooseVariable(id) {
        const menu = get().menus.at(-1)?.descriptor;
        if (
          !current() ||
          menu?.kind !== "variables" ||
          !get().variableCatalog?.rows.some((row) => row.id === id)
        )
          return false;
        return get().execute({ kind: "variable", property: menu.property, id });
      },
      movePicker(menuSequence, x, y) {
        if (!current() || ![x, y].every(Number.isFinite)) return false;
        const menu = get().menus.at(-1);
        if (
          menu?.descriptor.kind !== "variables" ||
          menu.sequence !== menuSequence
        )
          return false;
        set({ pickerOffset: Object.freeze({ x, y }) });
        return true;
      },
      requestFocus: focus,
      canApplyFocus(sequence) {
        if (!current() || get().focus?.sequence !== sequence) return false;
        const environment = focusEnvironment();
        return (
          !environment.active ||
          environment.active === origin ||
          environment.active === environment.body
        );
      },
      consumeFocus(sequence) {
        if (get().focus?.sequence === sequence) set({ focus: null });
      },
    };
  });
}
export const inspectorLayoutStore = createInspectorLayoutStore();
