import { useEffect, useRef } from "react";
import { createLayoutPickerDrag } from "../../features/inspector-layout/picker-drag";
import {
  trapLayoutDialogTab,
  handleLayoutSettingsTab,
  handleLayoutBaselineKey,
} from "../../features/inspector-layout/interactions";
import type { CSSProperties, KeyboardEvent } from "react";
import { useStore } from "zustand";
import { inspectorLayoutStore } from "../../features/inspector-layout/store";
import type { LayoutState } from "../../features/inspector-layout/store";
import {
  layoutMenuKey,
  layoutVariableGroups,
  sameLayoutScope,
} from "../../features/inspector-layout/policy";
import { InspectorLayoutIcon } from "../atoms/InspectorLayoutIcon";
import { InspectorLayoutMenuTrigger } from "../atoms/InspectorLayoutButton";
import { InspectorLayoutSettingsPreview } from "./InspectorLayoutSettingsPreview";
export type LayoutOpenMenu = LayoutState["menus"][number];
const stop = (event: KeyboardEvent) => event.stopPropagation();
export function InspectorLayoutSettings({
  menu,
  style,
}: {
  menu: LayoutOpenMenu;
  style: CSSProperties;
}) {
  const settings = useStore(
      inspectorLayoutStore,
      (state) => state.snapshot?.settings,
    ),
    nested = useStore(
      inspectorLayoutStore,
      (state) => state.menus.at(-1)?.descriptor,
    );
  if (!settings) return null;
  return (
    <div
      className="design-flyout-popover design-layout-settings-popover"
      style={style}
      role="dialog"
      aria-label="Auto layout settings"
      tabIndex={-1}
      data-inspector-layout-popup="settings"
      data-inspector-layout-focus="settings-dialog"
      onKeyDown={(event) => {
        stop(event);
        handleLayoutSettingsTab(event, nested?.kind === "settings-choice");
      }}
    >
      <div className="design-layout-settings-head">
        <h2 className="design-layout-settings-title">Auto layout settings</h2>
        <button
          type="button"
          className="design-layout-settings-close"
          data-inspector-layout-focus="settings-close"
          aria-label="Close"
          title="Close"
          onClick={() => inspectorLayoutStore.getState().closeMenu(true, true)}
        >
          <InspectorLayoutIcon name="close" />
        </button>
      </div>
      <InspectorLayoutSettingsPreview
        settings={settings}
        active={nested?.kind === "settings-choice" ? nested.property : ""}
      />
      <div className="design-layout-settings-controls">
        {(["strokes", "stacking"] as const).map((property) => (
          <div
            className="design-layout-settings-row"
            key={property}
            data-layout-settings-preview={property}
          >
            <div className="design-layout-settings-row-label">
              {property === "strokes" ? "Strokes" : "Canvas stacking"}
            </div>
            <InspectorLayoutMenuTrigger
              menu={{ kind: "settings-choice", property }}
              nested
              label={property === "strokes" ? "Strokes" : "Canvas stacking"}
              className="design-layout-settings-select"
            >
              <span>
                {property === "strokes"
                  ? settings.strokes === "INCLUDED"
                    ? "Included"
                    : "Excluded"
                  : settings.stacking === "FIRST_ON_TOP"
                    ? "First on top"
                    : "Last on top"}
              </span>
              <span
                className="design-layout-settings-select-caret"
                aria-hidden="true"
              >
                <InspectorLayoutIcon name="caretDown" />
              </span>
            </InspectorLayoutMenuTrigger>
          </div>
        ))}
        <div
          className="design-layout-settings-baseline"
          data-layout-settings-preview="baseline"
        >
          <div className="design-layout-settings-baseline-title">
            Align text baseline
          </div>
          <div
            className={`design-layout-settings-baseline-toggle${settings.baselineEnabled ? "" : " is-disabled"}`}
            role="radiogroup"
            aria-label="Align text baseline"
            aria-disabled={!settings.baselineEnabled}
          >
            {([false, true] as const).map((value) => (
              <button
                key={String(value)}
                type="button"
                className={settings.baseline === value ? "is-active" : ""}
                role="radio"
                aria-label={value ? "Enabled" : "Disabled"}
                title={value ? "Enabled" : "Disabled"}
                aria-checked={settings.baseline === value}
                data-inspector-layout-focus={
                  settings.baseline === value ? "settings-baseline" : undefined
                }
                disabled={!settings.baselineEnabled}
                tabIndex={
                  settings.baselineEnabled && settings.baseline === value
                    ? 0
                    : -1
                }
                onClick={() =>
                  inspectorLayoutStore
                    .getState()
                    .execute(
                      {
                        kind: "baseline",
                        value: value ? "ENABLED" : "DISABLED",
                      },
                      true,
                    )
                }
                onKeyDown={(event) =>
                  handleLayoutBaselineKey(
                    event,
                    value,
                    settings.baselineEnabled,
                    inspectorLayoutStore.getState(),
                  )
                }
              >
                <svg
                  width="24"
                  height="24"
                  fill="none"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    fill="currentColor"
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d={
                      value
                        ? "M17.91 7.285a.5.5 0 0 0-.82-.57l-5.916 8.518-3.328-3.194a.5.5 0 1 0-.692.722l3.75 3.6a.5.5 0 0 0 .757-.076z"
                        : "M18 11.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1 0-1h11a.5.5 0 0 1 .5.5"
                    }
                  />
                </svg>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
export function InspectorLayoutGridPicker({
  menu,
  style,
  rowsMenu,
}: {
  menu: LayoutOpenMenu;
  style: CSSProperties;
  rowsMenu?: LayoutOpenMenu;
}) {
  const draft = useStore(inspectorLayoutStore, (state) => state.gridDraft),
    scope = useStore(inspectorLayoutStore, (state) => state.scope),
    rowsOpen = useStore(
      inspectorLayoutStore,
      (state) => state.menus.at(-1)?.descriptor.kind === "grid-rows",
    );
  if (!draft) return null;
  const columns = Math.max(1, Number(draft.columns) || 1),
    rows = Math.max(1, Number(draft.rows) || 1),
    preview = draft.preview || { columns, rows };
  const input = (axis: "columns" | "rows") => (
    <input
      type="text"
      role={axis === "columns" ? "spinbutton" : "combobox"}
      aria-label={`Number of ${axis}`}
      aria-valuetext={draft[axis]}
      aria-valuemin={1}
      aria-valuemax={100}
      aria-valuenow={axis === "columns" ? columns : undefined}
      aria-expanded={axis === "rows" ? rowsOpen : undefined}
      aria-controls={axis === "rows" ? "inspector-layout-grid-rows" : undefined}
      aria-haspopup={axis === "rows" ? "listbox" : undefined}
      autoComplete="off"
      spellCheck={false}
      value={draft[axis]}
      data-inspector-layout-focus={`grid-${axis}`}
      onChange={(event) =>
        inspectorLayoutStore
          .getState()
          .setGridDraft(axis, event.currentTarget.value)
      }
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          inspectorLayoutStore.getState().commitGrid();
        }
      }}
      onBlur={(event) => {
        const state = inspectorLayoutStore.getState();
        if (
          scope &&
          state.scope &&
          sameLayoutScope(scope, state.scope) &&
          state.gridDraft?.dirty &&
          (event.relatedTarget as Element | null)?.closest(
            '[data-inspector-layout-popup="grid-dimensions"]',
          )
        )
          state.commitGrid(true);
      }}
    />
  );
  return (
    <div
      className="design-flyout-popover design-grid-picker"
      style={style}
      role="dialog"
      aria-label="Grid dimensions picker"
      data-inspector-layout-popup="grid-dimensions"
      onKeyDown={(event) => {
        stop(event);
        trapLayoutDialogTab(event);
      }}
      onPointerLeave={() => inspectorLayoutStore.getState().previewGrid(null)}
    >
      <label className="design-grid-picker-field">
        <InspectorLayoutIcon name="gridColumn" />
        {input("columns")}
      </label>
      <span className="design-grid-picker-times" aria-hidden="true">
        ×
      </span>
      <label className="design-grid-picker-field design-grid-picker-field--rows">
        <InspectorLayoutIcon name="gridRow" />
        {input("rows")}
        <InspectorLayoutMenuTrigger
          menu={{ kind: "grid-rows" }}
          nested
          label="Number of rows"
          tabIndex={-1}
          className=""
        >
          <InspectorLayoutIcon name="gridChevron" />
        </InspectorLayoutMenuTrigger>
      </label>
      <fieldset
        className="design-grid-picker-cells"
        role="radiogroup"
        aria-label="Grid dimensions"
      >
        <legend className="sr-only">Grid dimensions</legend>
        {Array.from({ length: 96 }, (_, index) => {
          const col = (index % 12) + 1,
            row = Math.floor(index / 12) + 1,
            selected = col === columns && row === rows;
          return (
            <button
              key={index}
              type="button"
              className={`design-grid-picker-cell${col <= columns && row <= rows ? " is-initial" : ""}${col <= preview.columns && row <= preview.rows ? " is-preview" : ""}`}
              role="radio"
              aria-checked={selected}
              aria-label={`${col} × ${row}`}
              title={`${col} × ${row}`}
              tabIndex={selected ? 0 : -1}
              data-inspector-layout-focus={`grid-cell:${col}:${row}`}
              onPointerEnter={() =>
                inspectorLayoutStore.getState().previewGrid(col, row)
              }
              onClick={() =>
                inspectorLayoutStore
                  .getState()
                  .commitGrid(false, { columns: col, rows: row })
              }
              onKeyDown={(event) => {
                if (
                  ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                    event.key,
                  )
                ) {
                  event.preventDefault();
                  event.stopPropagation();
                  const nextCol = Math.min(
                      12,
                      Math.max(
                        1,
                        col +
                          (event.key === "ArrowLeft"
                            ? -1
                            : event.key === "ArrowRight"
                              ? 1
                              : 0),
                      ),
                    ),
                    nextRow = Math.min(
                      8,
                      Math.max(
                        1,
                        row +
                          (event.key === "ArrowUp"
                            ? -1
                            : event.key === "ArrowDown"
                              ? 1
                              : 0),
                      ),
                    );
                  inspectorLayoutStore
                    .getState()
                    .requestFocus(`grid-cell:${nextCol}:${nextRow}`);
                }
              }}
            >
              <span />
            </button>
          );
        })}
      </fieldset>
      <button
        type="button"
        className="design-grid-picker-settings"
        onClick={() => inspectorLayoutStore.getState().changePanel("grid")}
      >
        Open grid settings
      </button>
      {rowsMenu && <InspectorLayoutOptionMenu menu={rowsMenu} />}
    </div>
  );
}
export function InspectorLayoutVariables({
  menu,
  style,
}: {
  menu: LayoutOpenMenu;
  style: CSSProperties;
}) {
  const query = useStore(inspectorLayoutStore, (state) => state.variableQuery),
    filter = useStore(inspectorLayoutStore, (state) => state.variableFilter),
    open = useStore(
      inspectorLayoutStore,
      (state) => state.variableLibrariesOpen,
    ),
    catalog = useStore(inspectorLayoutStore, (state) => state.variableCatalog),
    highlighted = useStore(
      inspectorLayoutStore,
      (state) => state.variableHighlightId,
    ),
    root = useRef<HTMLDivElement>(null),
    drag = useRef<ReturnType<typeof createLayoutPickerDrag> | null>(null);
  useEffect(() => {
    inspectorLayoutStore.getState().readUi();
    const current = inspectorLayoutStore.getState();
    if (
      !highlighted ||
      current.variableHighlightId !== highlighted ||
      current.menus.at(-1)?.sequence !== menu.sequence
    )
      return;
    const row = [...(
      root.current?.querySelectorAll<HTMLButtonElement>("[data-layout-variable-option]") ?? []
    )].find(value => value.dataset.layoutVariableOption === highlighted);
    row?.scrollIntoView({ block: "nearest" });
  }, [highlighted, catalog, menu.sequence]);
  useEffect(() => {
    const controller = createLayoutPickerDrag(inspectorLayoutStore);
    drag.current = controller;
    return () => {
      controller.dispose();
      if (drag.current === controller) drag.current = null;
    };
  }, []);
  if (menu.descriptor.kind !== "variables") return null;
  const property = menu.descriptor.property,
    groups = layoutVariableGroups(catalog?.rows || []),
    empty = !catalog?.rows.length,
    libraries = [
      { id: "ALL_LIBRARIES", label: "All libraries" },
      { id: "CREATED_IN_FILE", label: "Created in this file" },
      ...(catalog?.libraries || []),
    ],
    selected = libraries.findIndex((row) => row.id === filter),
    top =
      50 -
      (8 +
        Math.max(0, selected) * 24 +
        (selected > 0 ? 15 : 0) +
        (selected > 1 ? 15 : 0));
  const dialogKey = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    inspectorLayoutStore.getState().readUi();
    if (inspectorLayoutStore.getState().menus.at(-1)?.sequence !== menu.sequence)
      return;
    if (event.key === "Tab") {
      trapLayoutDialogTab(event);
      return;
    }
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return;
    const target = event.target as Element;
    if (
      !open &&
      target.matches('[data-inspector-layout-focus="variable-search"]')
    ) {
      if (inspectorLayoutStore.getState().variableSearchKey(event.key))
        event.preventDefault();
      return;
    }
    if (
      ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) &&
      (!target.matches("input") ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp")
    ) {
      const selector = open
          ? "[data-layout-library-option]"
          : "[data-layout-variable-option]",
        options = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(selector),
        ],
        current = options.indexOf(document.activeElement as HTMLButtonElement),
        index =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? options.length - 1
              : Math.max(
                  0,
                  Math.min(
                    options.length - 1,
                    current + (event.key === "ArrowUp" ? -1 : 1),
                  ),
                );
      if (options[index]) {
        event.preventDefault();
        options[index]!.focus();
        options[index]!.scrollIntoView({ block: "nearest" });
      }
    }
  };
  return (
    <div
      ref={root}
      className={`design-flyout-popover design-layout-guide-variable-menu design-layout-dimension-variable-menu${empty && query.trim() ? " has-search-no-matches" : ""}`}
      style={{ ...style, height: empty ? 163 : style.maxHeight }}
      role="dialog"
      aria-label={`${property} variable menu`}
      data-inspector-layout-popup="variables"
      onKeyDown={dialogKey}
    >
      <div
        className="design-layout-guide-variable-head"
        onPointerDown={(event) => {
          if (event.button !== 0 || (event.target as Element).closest("button"))
            return;
          event.preventDefault();
          drag.current?.begin(
            event.currentTarget,
            event.pointerId,
            event.clientX,
            event.clientY,
          );
        }}
        onPointerMove={(event) => {
          if (drag.current?.move(event.pointerId, event.clientX, event.clientY))
            event.preventDefault();
        }}
        onPointerUp={(event) => drag.current?.end(event.pointerId)}
        onPointerCancel={(event) => drag.current?.end(event.pointerId)}
        onLostPointerCapture={(event) => drag.current?.end(event.pointerId)}
      >
        <button
          type="button"
          className="design-layout-guide-variable-close"
          aria-label="Close"
          title="Close"
          onClick={() => inspectorLayoutStore.getState().closeMenu(true, true)}
        >
          <InspectorLayoutIcon name="close" />
        </button>
      </div>
      <label className="design-layout-guide-variable-search">
        <InspectorLayoutIcon name="searchSmall" />
        <input
          className="design-layout-guide-variable-search-input"
          type="text"
          aria-label="Search"
          placeholder="Search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          data-inspector-layout-focus="variable-search"
          onChange={(event) =>
            inspectorLayoutStore
              .getState()
              .setVariableSearch(event.currentTarget.value)
          }
        />
      </label>
      <div className="design-layout-guide-variable-set">
        <div className="design-layout-guide-variable-set-field">
          <label className="design-layout-guide-variable-set-label">
            Variable set
          </label>
          <button
            type="button"
            className="design-layout-guide-variable-set-trigger"
            role="combobox"
            aria-label="Variable set"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls="inspector-layout-variable-libraries"
            data-inspector-layout-focus="variable-library"
            onClick={() =>
              inspectorLayoutStore.getState().toggleVariableLibraries()
            }
          >
            <span>{libraries[selected]?.label || "All libraries"}</span>
            <InspectorLayoutIcon name="caretDown" />
          </button>
        </div>
        <div className="design-layout-guide-variable-set-actions">
          <button
            type="button"
            className="design-layout-guide-variable-set-new"
            title="New variable"
            aria-label="New variable"
            onClick={() =>
              inspectorLayoutStore
                .getState()
                .execute({ kind: "create-variable", property })
            }
          >
            <InspectorLayoutIcon name="plus" />
          </button>
        </div>
      </div>
      {open && (
        <ul
          className="design-variable-set-menu"
          id="inspector-layout-variable-libraries"
          role="listbox"
          aria-label="Variable set options"
          style={{ top }}
        >
          {libraries.map((row, index) => (
            <li key={row.id} role="presentation">
              {(index === 1 || index === 2) && (
                <div
                  className="design-variable-set-menu-separator"
                  role="separator"
                />
              )}
              <button
                type="button"
                role="option"
                className={`design-variable-set-menu-option${filter === row.id ? " is-selected" : ""}`}
                aria-selected={filter === row.id}
                tabIndex={filter === row.id ? 0 : -1}
                data-layout-library-option={row.id}
                onClick={() =>
                  inspectorLayoutStore.getState().setVariableFilter(row.id)
                }
              >
                <span className="design-variable-set-menu-check">
                  <InspectorLayoutIcon name="checkSmall" />
                </span>
                <span className="design-variable-set-menu-label">
                  {row.label}
                  {index >= 2 && <InspectorLayoutIcon name="variableLibrary" />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        className={`design-layout-guide-variable-list${empty ? " has-empty" : ""}`}
        role="listbox"
        aria-label={`${property} variables`}
      >
        {empty ? (
          <div className="design-layout-guide-variable-empty">
            {query.trim()
              ? "No matches found for this search"
              : "No variables available"}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.name}>
              <div className="design-layout-guide-variable-group">
                {group.name}
              </div>
              {group.rows.map((row, index) => (
                <div key={row.id}>
                  {row.path && row.path !== group.rows[index - 1]?.path && (
                    <div className="design-layout-guide-variable-group is-path">
                      {row.path}
                    </div>
                  )}
                  <button
                    type="button"
                    className={`design-layout-guide-variable-row${row.selected ? " is-active" : ""}${row.id === highlighted ? " is-keyboard-highlighted" : ""}`}
                    role="option"
                    aria-selected={row.selected}
                    data-layout-variable-option={row.id}
                    onClick={() =>
                      inspectorLayoutStore.getState().chooseVariable(row.id)
                    }
                  >
                    <span className="design-layout-guide-variable-token">
                      <InspectorLayoutIcon name="variableNumber" />
                    </span>
                    <span
                      className="design-layout-guide-variable-name"
                      title={row.name}
                    >
                      {row.leaf}
                    </span>
                    <span
                      className="design-layout-guide-variable-meta"
                      title={[row.collection, row.value]
                        .filter(Boolean)
                        .join(" · ")}
                    >
                      {row.value || row.collection}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
export function InspectorLayoutOptionMenu({
  menu,
  style,
}: {
  menu: LayoutOpenMenu;
  style?: CSSProperties;
}) {
  const descriptor = menu.descriptor;
  const bound = useStore(
    inspectorLayoutStore,
    (state) =>
      descriptor.kind === "constraint" &&
      !!state.snapshot?.fields.find((field) => field.id === descriptor.property)
        ?.binding,
  );
  const track =
    descriptor.kind === "track-sizing" || descriptor.kind === "track-fill";
  const fill = descriptor.kind === "track-fill";
  const gridRows = descriptor.kind === "grid-rows";
  const settings = descriptor.kind === "settings-choice";
  const key = layoutMenuKey(descriptor);
  const listId = `inspector-layout-list:${key}`;
  const className = gridRows
    ? "design-grid-picker-rows-menu"
    : track
      ? `design-flyout-popover design-grid-track-menu design-grid-track-${fill ? "fill" : "sizing"}-menu`
      : `design-flyout-popover design-select-menu-popover ${settings ? "design-layout-settings-menu" : descriptor.kind === "spacing" ? "design-layout-spacing-menu" : descriptor.kind === "constraint" ? `design-layout-constraint-menu${bound ? " is-bound" : ""}` : "design-layout-sizing-menu"}`;
  const options = menu.rows.map((row, index) =>
    row.divider ? (
      <div
        key={row.id}
        className="design-select-menu-divider"
        role="separator"
      />
    ) : (
      <button
        key={row.id}
        type="button"
        id={`${listId}-option-${index}`}
        role="option"
        aria-selected={row.selected}
        disabled={row.disabled}
        tabIndex={
          gridRows || fill
            ? undefined
            : descriptor.kind === "constraint"
              ? -1
              : menu.index === index
                ? 0
                : -1
        }
        className={
          track || gridRows
            ? undefined
            : `design-select-menu-option${row.icon ? " has-icon" : ""}${row.selected ? " is-active" : ""}${row.disabled ? " is-disabled" : ""}${menu.index === index ? " is-menu-focused" : ""}`
        }
        data-inspector-layout-focus={`menu-option:${index}`}
        data-activedescendant={fill ? menu.index === index : undefined}
        onPointerEnter={() =>
          inspectorLayoutStore.getState().highlightMenu(index)
        }
        onClick={() => inspectorLayoutStore.getState().chooseMenu(index)}
      >
        {gridRows ? (
          row.label
        ) : track ? (
          <span
            className={`design-grid-track-${fill ? "fill" : "sizing"}-option-inner${fill && menu.index === index ? " is-active" : ""}`}
          >
            <InspectorLayoutIcon name="trackCheck" />
            {row.icon && <InspectorLayoutIcon name={row.icon} />}
            <span>{row.label}</span>
          </span>
        ) : (
          <>
            {row.icon && (
              <span className="design-select-menu-option-icon">
                <InspectorLayoutIcon name={row.icon} />
              </span>
            )}
            <span className="design-select-menu-option-label">{row.label}</span>
            <span className="design-select-menu-option-check">
              {(row.selected || settings) && (
                <InspectorLayoutIcon
                  name={settings ? "checkSmall" : "checkMenu"}
                />
              )}
            </span>
          </>
        )}
      </button>
    ),
  );
  return (
    <div
      className={className}
      style={style}
      role={fill ? "none" : "listbox"}
      id={gridRows ? "inspector-layout-grid-rows" : fill ? undefined : listId}
      aria-label={
        fill
          ? undefined
          : descriptor.kind === "sizing"
            ? `${descriptor.axis === "width" ? "Width" : "Height"} sizing`
            : descriptor.kind === "constraint"
              ? `${descriptor.property} options`
              : settings
                ? descriptor.property
                : descriptor.kind === "spacing"
                  ? "Gap spacing"
                  : descriptor.kind === "track-sizing"
                    ? `${descriptor.axis === "column" ? "Column" : "Row"} sizing`
                    : "Number of rows"
      }
      data-inspector-layout-popup={key}
    >
      {gridRows || (track && !fill) ? (
        options
      ) : fill ? (
        <div id={listId} className="design-grid-track-fill-list" role="listbox">
          {options}
        </div>
      ) : (
        <div className="design-select-menu-list">{options}</div>
      )}
    </div>
  );
}
