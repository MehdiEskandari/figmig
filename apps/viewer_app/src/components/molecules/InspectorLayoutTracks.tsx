import { useStore } from "zustand";
import { inspectorLayoutStore } from "../../features/inspector-layout/store";
import { handleLayoutTrackInputKey } from "../../features/inspector-layout/interactions";
import { layoutMenuKey } from "../../features/inspector-layout/policy";
import { sameLayoutScope } from "../../features/inspector-layout/policy";
import type { LayoutTrack } from "../../features/inspector-layout/types";
import { InspectorLayoutIcon } from "../atoms/InspectorLayoutIcon";
import { InspectorLayoutMenuTrigger } from "../atoms/InspectorLayoutButton";
function TrackValue({ track }: { track: LayoutTrack }) {
  const id = `track:${track.axis}:${track.id}`,
    edit = useStore(inspectorLayoutStore, (state) =>
      state.edit?.field.id === id ? state.edit : null,
    ),
    scope = useStore(inspectorLayoutStore, (state) => state.scope),
    menu = useStore(inspectorLayoutStore, (state) =>
      state.menus.find(
        (value) =>
          value.descriptor.kind === "track-fill" &&
          value.descriptor.axis === track.axis &&
          value.descriptor.id === track.id,
      ),
    );
  const fill = track.mode === "FILL",
    hug = track.mode === "HUG";
  const input = (
    <input
      type={fill || hug ? "text" : "number"}
      className={
        fill
          ? ""
          : `design-grid-track-value${hug ? " design-grid-track-value--resolved" : ""}`
      }
      readOnly={hug}
      disabled={!scope?.editable}
      tabIndex={hug ? -1 : undefined}
      min={fill ? 0.001 : 0}
      step="any"
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      aria-label={track.axis === "column" ? "Column width" : "Row height"}
      role={fill ? "combobox" : undefined}
      aria-haspopup={fill ? "listbox" : undefined}
      aria-expanded={fill ? !!menu : undefined}
      aria-autocomplete={fill ? "list" : undefined}
      aria-controls={
        fill
          ? `inspector-layout-list:${layoutMenuKey({ kind: "track-fill", axis: track.axis, id: track.id })}`
          : undefined
      }
      aria-activedescendant={
        menu && menu.index >= 0
          ? `inspector-layout-list:${layoutMenuKey(menu.descriptor)}-option-${menu.index}`
          : undefined
      }
      value={
        edit?.draft ??
        (hug ? track.resolved : fill ? track.display : String(track.value))
      }
      data-inspector-layout-focus={`field:${id}`}
      onFocus={() => {
        if (!hug) inspectorLayoutStore.getState().beginEdit(id);
      }}
      onChange={(event) => {
        const state = inspectorLayoutStore.getState();
        if (state.beginEdit(id)) {
          state.selectTrack(track.axis, track.id);
          state.setDraft(event.currentTarget.value, state.edit?.composing);
        }
      }}
      onCompositionStart={(event) =>
        inspectorLayoutStore
          .getState()
          .setDraft(event.currentTarget.value, true)
      }
      onCompositionEnd={(event) =>
        inspectorLayoutStore
          .getState()
          .setDraft(event.currentTarget.value, false)
      }
      onBlur={() => {
        const state = inspectorLayoutStore.getState();
        if (
          scope &&
          state.scope &&
          sameLayoutScope(scope, state.scope) &&
          state.edit?.field.id === id
        )
          state.finishEdit();
      }}
      onKeyDown={(event) =>
        handleLayoutTrackInputKey(event, track, inspectorLayoutStore.getState())
      }
    />
  );
  return fill ? (
    <div className="design-grid-track-value design-grid-track-value--fill">
      {input}
      <InspectorLayoutMenuTrigger
        menu={{ kind: "track-fill", axis: track.axis, id: track.id }}
        label={track.axis === "column" ? "Column width" : "Row height"}
        className=""
        tabIndex={-1}
      >
        <InspectorLayoutIcon name="trackCaret" />
      </InspectorLayoutMenuTrigger>
    </div>
  ) : (
    input
  );
}
export function InspectorLayoutTracks() {
  const grid = useStore(inspectorLayoutStore, (state) => state.snapshot?.grid),
    selected = useStore(inspectorLayoutStore, (state) => state.trackSelection),
    drag = useStore(inspectorLayoutStore, (state) => state.reorder),
    enabled = useStore(
      inspectorLayoutStore,
      (state) => state.scope?.editable === true,
    );
  if (!grid) return null;
  return (
    <div
      className="design-grid-tracks-panel"
      data-inspector-layout-grid-panel="true"
    >
      <header className="design-grid-tracks-header">
        <h1>Grid</h1>
        <button
          type="button"
          aria-label="Close"
          title="Close"
          onClick={() => inspectorLayoutStore.getState().changePanel("section")}
        >
          <InspectorLayoutIcon name="trackClose" />
        </button>
      </header>
      {(["column", "row"] as const).map((axis) => {
        const rows = grid.tracks.filter((track) => track.axis === axis);
        return (
          <section
            key={axis}
            className={`design-grid-track-section design-grid-track-section--${axis === "column" ? "columns" : "rows"}`}
          >
            <header className="design-grid-track-section-header">
              <h2>{axis === "column" ? "Columns" : "Rows"}</h2>
              <button
                type="button"
                aria-label={`Add ${axis}`}
                data-grid-track-tooltip={`Add ${axis}`}
                disabled={!enabled}
                data-inspector-layout-focus={`track-add:${axis}`}
                onClick={() =>
                  inspectorLayoutStore
                    .getState()
                    .execute({ kind: "track-add", axis })
                }
                onKeyDown={(event) => {
                  if (
                    event.key === "Tab" &&
                    !(axis === "column" && event.shiftKey)
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    inspectorLayoutStore
                      .getState()
                      .requestFocus(
                        `track:first:${axis === "row" && event.shiftKey ? "column" : axis}`,
                      );
                  }
                }}
              >
                <InspectorLayoutIcon name="trackAdd" />
              </button>
            </header>
            <div
              className="design-grid-track-list"
              role="grid"
              aria-label={axis === "column" ? "Columns" : "Rows"}
            >
              {rows.map((track, index) => {
                const active =
                    selected?.axis === axis && selected.id === track.id,
                  source =
                    drag?.axis === axis && drag.id === track.id && drag.active,
                  before =
                    drag?.axis === axis &&
                    drag.beforeId === track.id &&
                    drag.active,
                  after =
                    drag?.axis === axis &&
                    drag.beforeId === null &&
                    drag.active &&
                    index === rows.length - 1;
                const cell = (
                  number: number,
                  children: React.ReactNode,
                  indexCell = false,
                ) => (
                  <div
                    className={`design-grid-track-cell${indexCell ? " design-grid-track-cell--index" : ""}`}
                    role="gridcell"
                    tabIndex={0}
                    data-inspector-layout-focus={`track-cell:${axis}:${track.id}:${number}`}
                    onKeyDown={(event) => {
                      if (event.target instanceof HTMLInputElement) return;
                      if (
                        inspectorLayoutStore
                          .getState()
                          .trackKey(
                            axis,
                            track.id,
                            number,
                            event.key,
                            event.shiftKey,
                          )
                      ) {
                        event.preventDefault();
                        event.stopPropagation();
                      }
                    }}
                  >
                    {children}
                  </div>
                );
                return (
                  <div
                    key={track.id}
                    className={`design-grid-track-row${active ? " is-selected" : ""}${source ? " is-grid-drag-source" : ""}${before ? " is-grid-drop-before" : ""}${after ? " is-grid-drop-after" : ""}`}
                    role="row"
                    aria-selected={active}
                    data-inspector-layout-track={track.id}
                    data-inspector-layout-axis={axis}
                    onPointerDown={() =>
                      inspectorLayoutStore
                        .getState()
                        .selectTrack(axis, track.id)
                    }
                  >
                    {cell(
                      0,
                      <button
                        type="button"
                        data-inspector-layout-track-grabber={track.id}
                        className={`design-grid-track-drag${source ? " is-dragging" : ""}`}
                        aria-label={`Grid ${axis} ${index + 1} of ${rows.length}, ${active ? "selected" : "not selected"}`}
                        disabled={!enabled}
                        onPointerDown={(event) => {
                          if (
                            event.button === 0 &&
                            inspectorLayoutStore
                              .getState()
                              .beginReorder(
                                axis,
                                track.id,
                                event.pointerId,
                                event.clientY,
                              )
                          ) {
                            event.preventDefault();
                            event.stopPropagation();
                            event.currentTarget.setPointerCapture(
                              event.pointerId,
                            );
                          }
                        }}
                        onLostPointerCapture={(event) =>
                          inspectorLayoutStore
                            .getState()
                            .finishReorder(event.pointerId, true)
                        }
                      >
                        <span
                          className="design-grid-track-index-label"
                          aria-hidden="true"
                        >
                          <span className="design-grid-track-index-text">
                            {index + 1}
                          </span>
                          <span className="design-grid-track-drag-handle">
                            <InspectorLayoutIcon name="trackDrag" />
                          </span>
                        </span>
                      </button>,
                      true,
                    )}
                    <div
                      className="design-grid-track-cell-shell"
                      role="presentation"
                    >
                      {cell(
                        1,
                        <InspectorLayoutMenuTrigger
                          menu={{ kind: "track-sizing", axis, id: track.id }}
                          label="Track sizing"
                          className="design-grid-track-sizing"
                        >
                          <span>
                            {track.mode === "FIXED"
                              ? "Fixed"
                              : track.mode === "HUG"
                                ? "Hug"
                                : "Fill"}
                          </span>
                          <InspectorLayoutIcon name="trackCaret" />
                        </InspectorLayoutMenuTrigger>,
                      )}
                    </div>
                    <div
                      className="design-grid-track-cell-shell"
                      role="presentation"
                    >
                      {cell(2, <TrackValue track={track} />)}
                    </div>
                    <div
                      className="design-grid-track-cell-shell"
                      role="presentation"
                    >
                      {cell(
                        3,
                        <button
                          type="button"
                          className="design-grid-track-remove"
                          aria-label={`Remove ${axis} ${index + 1} of ${rows.length}`}
                          disabled={!enabled}
                          data-inspector-layout-focus={`track-remove:${axis}:${track.id}`}
                          onClick={() =>
                            inspectorLayoutStore
                              .getState()
                              .execute({
                                kind: "track-remove",
                                axis,
                                id: track.id,
                              })
                          }
                        >
                          <InspectorLayoutIcon name="trackRemove" />
                        </button>,
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
