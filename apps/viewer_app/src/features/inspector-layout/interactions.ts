import type { LayoutState } from "./store";
import type { LayoutTrack } from "./types";

/** The real track input handler; geometry and history remain behind store ports. */
export function handleLayoutTrackInputKey(
  event: {
    key: string;
    shiftKey: boolean;
    metaKey: boolean;
    ctrlKey: boolean;
    nativeEvent: { isComposing?: boolean };
    currentTarget: { getBoundingClientRect(): DOMRect };
    preventDefault(): void;
    stopPropagation(): void;
  },
  track: LayoutTrack,
  state: LayoutState,
) {
  if (event.nativeEvent.isComposing) return;
  event.stopPropagation();
  const id = `track:${track.axis}:${track.id}`;
  const menu = state.menus.at(-1)?.descriptor;
  const fillMenu =
    menu?.kind === "track-fill" &&
    menu.axis === track.axis &&
    menu.id === track.id;
  if (track.mode === "FILL" && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault();
    if (fillMenu) state.menuKey(event.key);
    else
      state.openMenu(
        { kind: "track-fill", axis: track.axis, id: track.id },
        event.currentTarget.getBoundingClientRect(),
      );
    return;
  }
  if (fillMenu && ["Enter", "Escape"].includes(event.key)) {
    event.preventDefault();
    state.menuKey(event.key);
    return;
  }
  if (fillMenu && event.key === "Tab") state.closeMenu(false, true);
  if (track.mode === "FIXED" && ["ArrowUp", "ArrowDown"].includes(event.key)) {
    event.preventDefault();
    if (!event.metaKey && !event.ctrlKey) {
      if (state.step(id, event.key, event.shiftKey))
        state.requestFocus(`field:${id}`, true);
    }
    return;
  }
  if (
    state.trackKey(track.axis, track.id, 2, event.key, event.shiftKey, true)
  ) {
    event.preventDefault();
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    state.finishEdit();
    state.requestFocus("canvas");
  }
}

/** Native grid arrows focus the action in cells 0/1/3 and the metric carrier in cell 2. */
export function layoutTrackCellFocusTarget(cell: HTMLElement, index: number) {
  return index === 2 ? cell : cell.querySelector<HTMLElement>("button") || cell;
}

export function trapLayoutDialogTab(
  event: {
    key: string;
    shiftKey: boolean;
    currentTarget: HTMLElement;
    preventDefault(): void;
  },
  activeElement: Element | null = document.activeElement,
) {
  if (event.key !== "Tab") return;
  const elements = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      'input:not([disabled]),button:not([disabled]):not([tabindex="-1"]),[tabindex="0"]',
    ),
  ].filter((element) => !element.closest("[hidden]"));
  if (!elements.length) return;
  event.preventDefault();
  const index = elements.indexOf(activeElement as HTMLElement);
  const next = event.shiftKey
    ? index <= 0
      ? elements.length - 1
      : index - 1
    : index < 0 || index === elements.length - 1
      ? 0
      : index + 1;
  elements[next]?.focus();
}

/** Settings has an authored focus order independent of its visual header order. */
export function handleLayoutSettingsTab(
  event: {
    key: string;
    shiftKey: boolean;
    currentTarget: HTMLElement;
    preventDefault(): void;
  },
  nested: boolean,
  activeElement: Element | null = document.activeElement,
) {
  if (event.key !== "Tab") return false;
  const keys = [
    "menu:settings-choice:strokes",
    "menu:settings-choice:stacking",
    ...(nested ? [] : ["settings-baseline", "settings-close"]),
  ];
  const controls = keys
    .map((key) =>
      event.currentTarget.querySelector<HTMLElement>(
        `[data-inspector-layout-focus="${key}"]:not([disabled])`,
      ),
    )
    .filter((control): control is HTMLElement => !!control);
  if (!controls.length) return false;
  const index = controls.indexOf(activeElement as HTMLElement);
  const next = event.shiftKey
    ? index <= 0
      ? controls.length - 1
      : index - 1
    : index < 0 || index === controls.length - 1
      ? 0
      : index + 1;
  event.preventDefault();
  controls[next]!.focus();
  return true;
}

export function handleLayoutBaselineKey(
  event: {
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    nativeEvent: { isComposing?: boolean };
    preventDefault(): void;
    stopPropagation(): void;
  },
  value: boolean,
  enabled: boolean,
  state: LayoutState,
) {
  if (
    !enabled ||
    event.nativeEvent.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
  )
    return false;
  event.preventDefault();
  event.stopPropagation();
  if (
    state.execute(
      { kind: "baseline", value: value ? "DISABLED" : "ENABLED" },
      true,
    )
  )
    state.requestFocus("settings-baseline");
  return true;
}

/** A nested option popup owns Tab only while focus actually resides in that popup. */
export function handleLayoutSettingsSubmenuTab(
  event: {
    key: string;
    shiftKey: boolean;
    target: { closest(selector: string): unknown };
    preventDefault(): void;
    stopPropagation(): void;
  },
  state: LayoutState,
) {
  const descriptor = state.menus.at(-1)?.descriptor;
  if (
    descriptor?.kind !== "settings-choice" ||
    event.key !== "Tab" ||
    event.target.closest('[data-inspector-layout-popup="settings"]')
  )
    return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.shiftKey)
    state.requestFocus(`menu:settings-choice:${descriptor.property}`);
  else {
    state.closeMenu(false);
    if (descriptor.property === "strokes")
      state.requestFocus("menu:settings-choice:stacking");
    else if (state.snapshot?.settings?.baselineEnabled)
      state.requestFocus("settings-baseline");
  }
  return true;
}
