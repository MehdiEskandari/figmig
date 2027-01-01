import { useStore } from "zustand";
import type { LayoutField } from "../../features/inspector-layout/types";
import { inspectorLayoutStore } from "../../features/inspector-layout/store";
import {
  layoutMenuKey,
  sameLayoutScope,
} from "../../features/inspector-layout/policy";
import { InspectorLayoutIcon } from "./InspectorLayoutIcon";
import { InspectorLayoutMenuTrigger } from "./InspectorLayoutButton";
export function InspectorLayoutField({
  field,
  mixedTextDimension = false,
}: {
  field: LayoutField;
  mixedTextDimension?: boolean;
}) {
  const edit = useStore(inspectorLayoutStore, (state) =>
      state.edit?.field.id === field.id ? state.edit : null,
    ),
    scrub = useStore(inspectorLayoutStore, (state) => state.scrub),
    scope = useStore(inspectorLayoutStore, (state) => state.scope),
    menu = useStore(inspectorLayoutStore, (state) =>
      state.menus.find(
        (menu) =>
          field.menu &&
          layoutMenuKey(menu.descriptor) === layoutMenuKey(field.menu),
      ),
    );
  // The first width sample can change Auto width to Auto height. Keep
  // the input under the same parent until editing ends, preserving focus,
  // composition and pointer capture through that layout transition.
  const persistent = edit?.field.persistent ?? field.persistent;
  const enabled = scope?.editable === true && field.editable,
    editing = !!edit,
    dimension = field.row === "dimensions",
    constraint = field.row === "min" || field.row === "max",
    bound = field.binding && !constraint;
  const classes = [
    "design-field",
    "design-layout-field",
    mixedTextDimension ? "design-layout-field--mixed-text-dimension" : "",
    field.target.kind === "list-spacing"
      ? `design-layout-field--gap design-layout-field--${field.target.owner === "selection" ? "multi" : "component-set"}-spacing`
      : "",
    dimension
      ? field.menu
        ? "design-layout-field--dimension design-layout-field--combo"
        : persistent
          ? "design-layout-field--scalar"
          : "design-layout-field--text-dimension"
      : field.row === "gap"
        ? "design-layout-field--gap"
        : constraint
          ? "design-layout-field--constraint"
          : field.row === "span"
            ? "design-layout-field--grid-child-span"
            : field.row === "padding-side"
              ? "design-layout-field--padding-side"
              : "",
    field.icon
      ? "design-layout-field--has-icon"
      : field.prefix
        ? "design-layout-field--has-label"
        : "",
    field.compactMode ? "design-layout-field--has-compact-mode" : "",
    persistent && !bound
      ? "design-field--persistent-editor design-layout-field--persistent-editor"
      : "",
    editing && !scrub && (!persistent || edit.explicit)
      ? "is-inline-editing"
      : "",
    !enabled ? "is-disabled" : "",
    bound ? "design-layout-field--bound-variable" : "",
    bound && dimension && field.menu ? "design-layout-field--bound-dimension" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const input = (
    <input
      className={
        constraint ? "design-layout-constraint-input" : "design-inline-editor"
      }
      type="text"
      aria-label={field.label}
      aria-invalid={edit?.invalid || undefined}
      aria-valuemin={field.min ?? undefined}
      aria-valuemax={field.max ?? undefined}
      aria-valuenow={field.value ?? undefined}
      role={
        field.row === "span"
          ? "spinbutton"
          : field.row === "gap" || constraint
            ? "combobox"
            : undefined
      }
      aria-haspopup={field.row === "gap" || constraint ? "listbox" : undefined}
      aria-expanded={field.row === "gap" || constraint ? !!menu : undefined}
      disabled={!enabled}
      autoComplete="off"
      spellCheck={false}
      value={edit?.draft ?? field.editorValue}
      placeholder={field.placeholder}
      data-inspector-layout-focus={`field:${field.id}`}
      onFocus={() => inspectorLayoutStore.getState().beginEdit(field.id)}
      onClick={() => {
        if (field.persistent)
          inspectorLayoutStore.getState().beginEdit(field.id, true);
      }}
      onChange={(event) => {
        const state = inspectorLayoutStore.getState();
        if (state.beginEdit(field.id))
          state.setDraft(event.currentTarget.value, state.edit?.composing);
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
          state.edit?.field.id === field.id
        )
          state.finishEdit();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        const state = inspectorLayoutStore.getState(),
          key = event.key.toLowerCase();
        if (
          (event.metaKey || event.ctrlKey) &&
          !event.altKey &&
          (key === "z" || key === "y")
        ) {
          event.preventDefault();
          event.stopPropagation();
          state.execute({
            kind: "history",
            direction: key === "y" || event.shiftKey ? "redo" : "undo",
          });
          return;
        }
        if (
          constraint &&
          event.metaKey &&
          event.key === "ArrowDown" &&
          field.menu
        ) {
          event.preventDefault();
          event.stopPropagation();
          state.openMenu(
            field.menu,
            event.currentTarget.getBoundingClientRect(),
            true,
          );
          return;
        }
        if (event.metaKey || event.ctrlKey) return;
        if (
          event.key === "=" &&
          field.variable &&
          event.currentTarget.selectionStart === 0 &&
          event.currentTarget.selectionEnd === event.currentTarget.value.length
        ) {
          event.preventDefault();
          event.stopPropagation();
          state.openMenu(
            { kind: "variables", property: field.variable },
            event.currentTarget.getBoundingClientRect(),
            true,
          );
          return;
        }
        if (state.step(field.id, event.key, event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (event.key === "Escape" || event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          state.finishEdit(event.key === "Escape" && field.escape === "cancel");
          if (constraint) state.requestFocus("canvas");
          event.currentTarget.blur();
        }
      }}
    />
  );
  const leading = (field.icon || field.prefix) && (
    <span
      className={`design-layout-field-icon${field.prefix ? " design-layout-field-icon--text" : ""}${enabled && field.scrubbable && !bound ? " is-scrubbable" : ""}${scrub?.active && edit?.field.id === field.id ? " is-active" : ""}`}
      aria-hidden="true"
      data-inspector-layout-scrub={field.id}
      onPointerDown={(event) => {
        if (
          event.button === 0 &&
          inspectorLayoutStore
            .getState()
            .beginScrub(field.id, event.pointerId, event.clientX, event.clientY)
        ) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
        }
      }}
      onLostPointerCapture={(event) =>
        inspectorLayoutStore.getState().finishScrub(event.pointerId, true)
      }
    >
      {field.icon ? <InspectorLayoutIcon name={field.icon} /> : field.prefix}
    </span>
  );
  const variable = field.variable && (
    <InspectorLayoutMenuTrigger
      menu={{ kind: "variables", property: field.variable }}
      label={`Apply variable to ${field.label.toLowerCase()}`}
      popup="dialog"
      className="design-layout-dimension-variable-button"
    >
      <InspectorLayoutIcon name="layoutDimensionVariable" />
    </InspectorLayoutMenuTrigger>
  );
  const menuControl = field.menu && (
    <InspectorLayoutMenuTrigger
      menu={field.menu}
      label={field.label}
      className={
        bound && dimension
          ? "design-layout-field-menu-button"
          : persistent
          ? "design-layout-persistent-menu-trigger"
          : field.compactMode
            ? "design-layout-field-compact-mode"
            : "design-layout-field-compact-mode design-layout-field-compact-mode--icon"
      }
    >
      {(!bound || !dimension) && field.compactMode
        ? field.compactMode
        : <InspectorLayoutIcon name="caretDown" />}
    </InspectorLayoutMenuTrigger>
  );
  if (constraint)
    return (
      <div
        className={`design-layout-constraint-menu-owner${field.binding ? " is-bound" : ""}${menu ? " is-open" : ""}`}
        role="listbox"
        tabIndex={-1}
        aria-label={`${field.label} options`}
        aria-activedescendant={
          menu && menu.index >= 0
            ? `inspector-layout-list:${layoutMenuKey(menu.descriptor)}-option-${menu.index}`
            : undefined
        }
        data-inspector-layout-focus={`constraint-owner:${field.id}`}
        data-inspector-layout-trigger={
          field.menu ? layoutMenuKey(field.menu) : undefined
        }
      >
        <div
          className={`design-layout-constraint-field${field.binding ? " is-bound" : ""}`}
          aria-label={field.label}
        >
          <span className="design-layout-constraint-icon" aria-hidden="true">
            <InspectorLayoutIcon name={field.icon} />
          </span>
          {field.binding && field.variable && (
            <InspectorLayoutMenuTrigger
              menu={{ kind: "variables", property: field.variable }}
              label={`${field.label}: ${field.binding.value}. Bound to ${field.binding.name}`}
              popup="dialog"
              className="design-layout-constraint-variable-value"
            >
              {field.binding.value || field.display || "0"}
            </InspectorLayoutMenuTrigger>
          )}
          {input}
          {!field.binding && variable}
        </div>
      </div>
    );
  return (
    <div
      className={classes}
      data-inspector-layout-field={field.id}
      onPointerEnter={() => inspectorLayoutStore.getState().hover(field.target)}
      onPointerLeave={() => inspectorLayoutStore.getState().hover(null)}
    >
      <div
        className="design-input"
        data-tooltip={field.label}
        onClick={(event) => {
          if (
            !field.persistent &&
            !bound &&
            enabled &&
            !(event.target as Element).closest("button")
          )
            inspectorLayoutStore.getState().beginEdit(field.id, true);
        }}
      >
        {leading}
        {bound && field.variable ? (
          <>
            <InspectorLayoutMenuTrigger
              menu={{ kind: "variables", property: field.variable }}
              popup="dialog"
              label={`${field.label}: ${field.binding!.value}. Bound to ${field.binding!.name}`}
              className={
                dimension && field.menu
                  ? "design-layout-bound-variable-chip"
                  : "design-layout-bound-variable-trigger"
              }
            >
              {dimension && field.menu
                ? field.binding!.value || field.display
                : <strong>{field.binding!.value || field.display}</strong>}
              {(!dimension || !field.menu) && (
                <span className="design-layout-field-compact-mode design-layout-field-compact-mode--icon">
                  <InspectorLayoutIcon name="variableNumber" />
                </span>
              )}
            </InspectorLayoutMenuTrigger>
            {menuControl}
            {field.binding!.detachable && (
              <button
                type="button"
                className="design-layout-bound-variable-detach"
                aria-label="Detach variable"
                title="Detach variable"
                disabled={!enabled}
                onClick={() =>
                  inspectorLayoutStore
                    .getState()
                    .execute({
                      kind: "variable",
                      property: field.variable!,
                      id: null,
                    })
                }
              >
                <InspectorLayoutIcon name="detach" />
              </button>
            )}
          </>
        ) : (
          <>
            {persistent ? input : <strong>{field.display}</strong>}
            {menuControl ||
              (field.compactMode && (
                <span className="design-layout-field-compact-mode">
                  {field.compactMode}
                </span>
              ))}
            {dimension && variable}
          </>
        )}
      </div>
      {!persistent && !bound && input}
    </div>
  );
}
