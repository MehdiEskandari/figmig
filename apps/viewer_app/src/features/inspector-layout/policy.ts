import type {
  LayoutCommand,
  LayoutContext,
  LayoutField,
  LayoutIntent,
  LayoutMenu,
  LayoutNumericTarget,
  LayoutSnapshot,
} from "./types";

export const GRID_FILL_VALUES = Object.freeze([0.25, 0.5, 0.75, 1, 2, 3, 4, 5]);
/** Spacing is a numeric command even when this local record cannot bind variables. */
export function layoutSpacingProperty(field: LayoutField) {
  return field.editable &&
    field.target.kind === "property" &&
    field.menu?.kind === "spacing" &&
    field.menu.property === field.target.property &&
    ["itemSpacing", "counterAxisSpacing", "gridColumnGap", "gridRowGap"].includes(field.menu.property)
      ? field.menu.property
      : null;
}
export function sameLayoutScope(a: LayoutContext, b: LayoutContext) {
  return (
    a.scopeKey === b.scopeKey &&
    a.pageId === b.pageId &&
    a.selectionKey === b.selectionKey
  );
}
export function layoutTargetKey(target: LayoutNumericTarget) {
  return target.kind === "property"
    ? target.property
    : target.kind === "track"
      ? `track:${target.axis}:${target.id}`
      : `spacing:${target.owner}:${target.axis}`;
}
export function layoutMenuKey(menu: LayoutMenu) {
  return (
    menu.kind +
    ("id" in menu
      ? `:${menu.axis}:${menu.id}`
      : "axis" in menu
        ? `:${menu.axis}`
        : "property" in menu
          ? `:${menu.property}`
          : "")
  );
}
export function copyLayoutTarget(
  target: LayoutNumericTarget,
): LayoutNumericTarget {
  if (target.kind === "track")
    return Object.freeze({
      kind: "track",
      axis: target.axis,
      id: String(target.id),
    });
  if (target.kind === "list-spacing")
    return Object.freeze({
      kind: "list-spacing",
      axis: target.axis,
      owner: target.owner,
    });
  return Object.freeze({ kind: "property", property: target.property });
}
export function copyLayoutMenu(menu: LayoutMenu): LayoutMenu {
  if ("id" in menu)
    return Object.freeze({
      kind: menu.kind,
      axis: menu.axis,
      id: String(menu.id),
    });
  if ("axis" in menu)
    return Object.freeze({ kind: menu.kind, axis: menu.axis });
  if ("property" in menu)
    return Object.freeze({
      kind: menu.kind,
      property: menu.property,
    }) as LayoutMenu;
  return Object.freeze({ kind: menu.kind });
}
export function copyLayoutCommand(command: LayoutCommand): LayoutCommand {
  switch (command.kind) {
    case "toggle-auto-layout":
    case "fit":
    case "aspect":
    case "clip":
    case "wrap":
    case "grid-auto-position":
      return Object.freeze({ kind: command.kind });
    case "flow":
    case "text-resize":
    case "strokes":
    case "stacking":
    case "baseline":
      return Object.freeze({
        kind: command.kind,
        value: command.value,
      }) as LayoutCommand;
    case "sizing":
      return Object.freeze({
        kind: command.kind,
        axis: command.axis,
        value: command.value,
      });
    case "alignment":
      return Object.freeze({
        kind: command.kind,
        value: command.value,
        toggleSpacing: command.toggleSpacing === true,
      });
    case "spacing":
      return Object.freeze({
        kind: command.kind,
        property: command.property,
        value: command.value,
      });
    case "remove-constraint":
    case "create-variable":
      return Object.freeze({
        kind: command.kind,
        property: command.property,
      }) as LayoutCommand;
    case "variable":
      return Object.freeze({
        kind: command.kind,
        property: command.property,
        id: command.id === null ? null : String(command.id),
      });
    case "grid-dimensions":
      return Object.freeze({
        kind: command.kind,
        columns: command.columns,
        rows: command.rows,
      });
    case "track-mode":
      return Object.freeze({
        kind: command.kind,
        axis: command.axis,
        id: String(command.id),
        value: command.value,
      });
    case "track-remove":
      return Object.freeze({
        kind: command.kind,
        axis: command.axis,
        id: String(command.id),
      });
    case "track-add":
      return Object.freeze({ kind: command.kind, axis: command.axis });
    case "track-reorder":
      return Object.freeze({
        kind: command.kind,
        axis: command.axis,
        id: String(command.id),
        beforeId: command.beforeId === null ? null : String(command.beforeId),
      });
    case "history":
      return Object.freeze({
        kind: command.kind,
        direction: command.direction,
      });
  }
}
export function copyLayoutIntent(
  intent: LayoutIntent | null,
): LayoutIntent | null {
  if (!intent) return null;
  if (intent.kind === "command")
    return Object.freeze({
      kind: "command",
      command: copyLayoutCommand(intent.command),
    });
  if (intent.kind === "constraint-draft")
    return Object.freeze({
      kind: intent.kind,
      property: intent.property,
      current: intent.current === true,
    });
  return Object.freeze({
    kind: "variables",
    property: intent.property,
    filter: String(intent.filter),
  });
}
export function layoutVariableGroups(
  rows: readonly import("./types").LayoutVariable[],
) {
  const groups = new Map<string, import("./types").LayoutVariable[]>();
  for (const row of rows) {
    const group = groups.get(row.collection) || [];
    if (!groups.has(row.collection)) groups.set(row.collection, group);
    group.push(row);
  }
  const priority = (name: string) =>
    /^Mapped\b/i.test(name)
      ? 0
      : /^Primitive\b/i.test(name)
        ? 1
        : /^Theme\b.*Component/i.test(name)
          ? 2
          : /^Theme\b.*Screen/i.test(name)
            ? 3
            : /^Theme\b/i.test(name)
              ? 4
              : /^Tokens\b/i.test(name)
                ? 5
                : 6;
  return [...groups]
    .sort(([a], [b]) => priority(a) - priority(b))
    .map(([name, values]) => ({ name, rows: values }));
}
export function copyLayoutField(field: LayoutField): LayoutField {
  return Object.freeze({
    id: String(field.id),
    target: copyLayoutTarget(field.target),
    label: String(field.label),
    icon: String(field.icon),
    prefix: String(field.prefix),
    row: field.row,
    value: Number.isFinite(field.value) ? field.value : null,
    scrubValue: Number.isFinite(field.scrubValue)
      ? field.scrubValue
      : Number.isFinite(field.value)
        ? field.value
        : null,
    display: String(field.display),
    editorValue: String(field.editorValue),
    placeholder: String(field.placeholder),
    compactMode: String(field.compactMode),
    mixed: field.mixed === true,
    editable: field.editable === true,
    scrubbable: field.scrubbable === true,
    persistent: field.persistent === true,
    live: field.live === true,
    escape: field.escape === "commit" ? "commit" : "cancel",
    min: Number.isFinite(field.min) ? field.min : null,
    max: Number.isFinite(field.max) ? field.max : null,
    fixedScrub: field.fixedScrub === true,
    menu: field.menu ? copyLayoutMenu(field.menu) : null,
    variable: field.variable,
    binding: field.binding
      ? Object.freeze({
          id: String(field.binding.id),
          name: String(field.binding.name),
          value: String(field.binding.value),
          detachable: field.binding.detachable === true,
        })
      : null,
  });
}
export function copyLayoutSnapshot(value: LayoutSnapshot): LayoutSnapshot {
  const choice = <T extends string>(
    rows: readonly import("./types").LayoutChoice<T>[],
  ) =>
    Object.freeze(
      rows.map((row) =>
        Object.freeze({
          value: row.value,
          label: String(row.label),
          icon: String(row.icon),
          selected: row.selected === true,
          disabled: row.disabled === true,
          placeholder: row.placeholder === true,
        }),
      ),
    );
  const check = (value: LayoutSnapshot["aspect"]) =>
    value
      ? Object.freeze({
          enabled: value.enabled === true,
          checked: value.checked === true,
        })
      : null;
  return Object.freeze({
    visible: value.visible === true,
    variant: value.variant,
    title: value.title,
    dimensionLabel: value.dimensionLabel,
    showDimensionLabel: value.showDimensionLabel !== false,
    fields: Object.freeze(value.fields.map(copyLayoutField)),
    flow: choice(value.flow),
    textResize: choice(value.textResize),
    fit: value.fit === true,
    toggle: check(value.toggle),
    aspect: check(value.aspect),
    clip: check(value.clip),
    wrap: value.wrap,
    gridAutoPosition: value.gridAutoPosition,
    alignment: choice(value.alignment),
    direction: value.direction,
    spaceBetween: value.spaceBetween === true,
    padding: value.padding
      ? Object.freeze({
          independent: value.padding.independent === true,
          forced: value.padding.forced === true,
        })
      : null,
    settings: value.settings
      ? Object.freeze({
          strokes: value.settings.strokes,
          stacking: value.settings.stacking,
          baseline: value.settings.baseline === true,
          baselineEnabled: value.settings.baselineEnabled === true,
        })
      : null,
    grid: value.grid
      ? Object.freeze({
          columns: value.grid.columns,
          rows: value.grid.rows,
          tracks: Object.freeze(
            value.grid.tracks.map((track) =>
              Object.freeze({
                id: String(track.id),
                axis: track.axis,
                mode: track.mode,
                value: track.value,
                display: String(track.display),
                resolved: String(track.resolved),
              }),
            ),
          ),
        })
      : null,
  });
}
export function layoutCommandAllowed(
  snapshot: LayoutSnapshot | null,
  command: LayoutCommand,
) {
  if (!snapshot?.visible) return false;
  const fields = snapshot.fields;
  const track =
    "id" in command && "axis" in command
      ? snapshot.grid?.tracks.find(
          (row) => row.id === command.id && row.axis === command.axis,
        )
      : null;
  switch (command.kind) {
    case "flow":
      return snapshot.flow.some(
        (row) =>
          row.value === command.value && !row.disabled && !row.placeholder,
      );
    case "toggle-auto-layout":
      return snapshot.toggle?.enabled === true;
    case "fit":
      return snapshot.fit;
    case "aspect":
      return snapshot.aspect?.enabled === true;
    case "clip":
      return snapshot.clip?.enabled === true;
    case "wrap":
      return snapshot.wrap !== null;
    case "grid-auto-position":
      return snapshot.gridAutoPosition !== null;
    case "text-resize":
      return snapshot.textResize.some(
        (row) => row.value === command.value && !row.disabled,
      );
    case "sizing":
      return fields.some(
        (field) =>
          field.target.kind === "property" &&
          field.target.property === command.axis &&
          field.menu?.kind === "sizing",
      );
    case "alignment":
      return snapshot.alignment.some(
        (row) => row.value === command.value && !row.disabled,
      );
    case "spacing":
      return (
        fields.some((field) => layoutSpacingProperty(field) === command.property) &&
        (command.value === "AUTO" || Number.isFinite(command.value))
      );
    case "strokes":
    case "stacking":
      return snapshot.settings !== null;
    case "baseline":
      return snapshot.settings?.baselineEnabled === true;
    case "remove-constraint":
      return fields.some(
        (field) =>
          field.target.kind === "property" &&
          field.target.property === command.property,
      );
    case "variable":
    case "create-variable":
      return fields.some((field) => field.variable === command.property);
    case "grid-dimensions":
      return (
        !!snapshot.grid &&
        Number.isInteger(command.columns) &&
        command.columns >= 1 &&
        command.columns <= 100 &&
        (command.rows === null ||
          (Number.isInteger(command.rows) &&
            command.rows >= 1 &&
            command.rows <= 100))
      );
    case "track-mode":
    case "track-remove":
      return !!track;
    case "track-reorder":
      return (
        !!track &&
        (command.beforeId === null ||
          snapshot.grid!.tracks.some(
            (row) =>
              row.axis === command.axis &&
              row.id === command.beforeId &&
              row.id !== command.id,
          ))
      );
    case "track-add":
      return !!snapshot.grid;
    case "history":
      return command.direction === "undo" || command.direction === "redo";
  }
}
export function layoutMenuAllowed(
  snapshot: LayoutSnapshot | null,
  menu: LayoutMenu,
) {
  if (!snapshot?.visible) return false;
  if (menu.kind === "settings" || menu.kind === "settings-choice")
    return !!snapshot.settings;
  if (menu.kind === "grid-dimensions" || menu.kind === "grid-rows")
    return !!snapshot.grid;
  if ("id" in menu)
    return (
      snapshot.grid?.tracks.some(
        (row) =>
          row.id === menu.id &&
          row.axis === menu.axis &&
          (menu.kind !== "track-fill" || row.mode === "FILL"),
      ) === true
    );
  if (menu.kind === "variables")
    return snapshot.fields.some((field) => field.variable === menu.property);
  return snapshot.fields.some(
    (field) => field.menu && layoutMenuKey(field.menu) === layoutMenuKey(menu),
  );
}
export function clampLayoutValue(
  field: Pick<LayoutField, "min" | "max">,
  value: number,
) {
  return Math.min(
    field.max ?? Infinity,
    Math.max(field.min ?? -Infinity, value),
  );
}
export function layoutScrubValue(
  field: LayoutField,
  initial: number,
  delta: number,
  modifiers: { shiftKey?: boolean; altKey?: boolean },
) {
  const amount = field.fixedScrub
    ? Math.sign(delta) * Math.max(Math.abs(delta) - 4, 0)
    : delta;
  const step = field.fixedScrub
    ? 1
    : modifiers.shiftKey
      ? 10
      : modifiers.altKey
        ? 0.1
        : 1;
  return clampLayoutValue(field, initial + (amount * step) / 2);
}
export function layoutScrubSpeed(delta: number) {
  const speed = Math.abs(delta);
  return speed >= 16
    ? 16
    : speed >= 8
      ? 8
      : speed >= 4
        ? 4
        : speed >= 2
          ? 2
          : 1;
}
export function handleLayoutMenuKey(
  event: {
    key: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    nativeEvent?: { isComposing?: boolean };
    stopPropagation(): void;
    preventDefault(): void;
  },
  dispatch: (key: string) => boolean,
) {
  event.stopPropagation();
  if (event.nativeEvent?.isComposing) return false;
  if (event.metaKey || event.ctrlKey) {
    event.preventDefault();
    return true;
  }
  const handled = dispatch(event.key);
  if (handled) event.preventDefault();
  return handled;
}
