import type { LayoutAnchor, LayoutMenu, LayoutMenuRow } from "./types";
/** UI measurement only; no document geometry crosses this boundary. */
export function layoutPopoverPosition(
  menu: LayoutMenu,
  anchor: LayoutAnchor,
  rows: readonly LayoutMenuRow[],
  viewport: { width: number; height: number; inspectorLeft: number },
  offset = { x: 0, y: 0 },
) {
  const selected = Math.max(
      0,
      rows.findIndex((row) => row.selected),
    ),
    cadence = menu.kind === "sizing" || menu.kind === "constraint",
    natural = Math.max(
      56,
      rows.reduce(
        (sum, row) => sum + (row.divider ? 17 : 24),
        cadence || menu.kind === "settings-choice" ? 16 : 8,
      ),
    ),
    activeOffset = rows
      .slice(0, selected)
      .reduce((sum, row) => sum + (row.divider ? 17 : 24), 8);
  let width =
    menu.kind === "sizing"
      ? menu.axis === "width"
        ? 164.71875
        : 163.5625
      : menu.kind === "spacing"
        ? 156
        : menu.kind === "settings"
          ? 240
          : menu.kind === "settings-choice"
            ? 128
            : menu.kind === "grid-dimensions"
              ? 210
              : menu.kind === "track-fill"
                ? 92
                : menu.kind === "variables"
                  ? 216
                  : menu.kind === "track-sizing"
                    ? 216
                    : 178;
  let height =
    menu.kind === "settings"
      ? 281
      : menu.kind === "grid-dimensions"
        ? 204
        : menu.kind === "variables"
          ? Math.min(387, Math.max(220, viewport.height - 24))
          : menu.kind === "track-fill"
            ? 208
            : natural;
  let left = anchor.right - width,
    top = anchor.top - 8;
  if (menu.kind === "settings") {
    left = viewport.inspectorLeft - width;
    top = anchor.top;
  }
  if (menu.kind === "settings-choice") {
    left = anchor.left - 8;
    top = anchor.top - 31;
  }
  if (menu.kind === "grid-dimensions") {
    left = anchor.left - 12;
    top = anchor.top - 40;
  }
  if (menu.kind === "variables") {
    left = anchor.right - width - 1 + offset.x;
    top = anchor.top - (/^(min|max)/.test(menu.property) ? 4 : 24) + offset.y;
  }
  if (menu.kind === "spacing") {
    top = anchor.top - activeOffset;
  }
  if (menu.kind === "sizing") top = anchor.top - activeOffset;
  if (menu.kind === "constraint") {
    left = menu.property.endsWith("Height")
      ? anchor.right - width
      : anchor.left;
    top = anchor.bottom;
  }
  if (menu.kind === "track-sizing") {
    left = anchor.left - 8;
    top = anchor.bottom;
    height = 100;
  }
  if (menu.kind === "track-fill") {
    left = anchor.left + 8;
    top = anchor.top - (8 + selected * 24);
  }
  width = Math.min(width, Math.max(1, viewport.width - 24));
  height = Math.min(height, Math.max(1, viewport.height - 24));
  return {
    left: Math.max(12, Math.min(left, viewport.width - width - 12)),
    top: Math.max(12, Math.min(top, viewport.height - height - 12)),
    ...(menu.kind === "track-sizing" ? {} : { width }),
    maxHeight: height,
  };
}

export type LayoutMenuViewport = {
  width: number;
  height: number;
  inspectorLeft: number;
};

/** Settings aligns to the scroll content, inside the inspector's border. */
export function layoutInspectorContentLeft(
  root: Pick<HTMLElement, "closest"> | null,
  fallback: number,
) {
  return (
    root?.closest(".inspector-scroll")?.getBoundingClientRect().left ??
    root?.closest(".inspector-body")?.getBoundingClientRect().left ??
    root?.closest(".inspector")?.getBoundingClientRect().left ??
    fallback
  );
}
/** Cache only UI measurements. Highlights, text drafts and dragging reuse a menu's anchor. */
export function createLayoutMenuMeasurement(read: () => LayoutMenuViewport) {
  let key = "",
    value: LayoutMenuViewport | null = null;
  return (menus: readonly { sequence: number }[]) => {
    if (!menus.length) {
      key = "";
      value = null;
      return null;
    }
    const next = menus.map((menu) => menu.sequence).join(":");
    if (next !== key) {
      key = next;
      value = read();
    }
    return value;
  };
}
