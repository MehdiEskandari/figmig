import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { inspectorLayoutStore } from "../../features/inspector-layout/store";
import {
  handleLayoutMenuKey,
  layoutMenuKey,
} from "../../features/inspector-layout/policy";
import {
  layoutPopoverPosition,
  createLayoutMenuMeasurement,
  layoutInspectorContentLeft,
} from "../../features/inspector-layout/menu-position";
import {
  layoutTrackCellFocusTarget,
  handleLayoutSettingsSubmenuTab,
} from "../../features/inspector-layout/interactions";
import { installLayoutPointerGesture } from "../../features/inspector-layout/pointer-gesture";
import { InspectorLayoutScrubChrome } from "../atoms/InspectorLayoutScrubChrome";
import { InspectorLayoutBody } from "../molecules/InspectorLayoutBody";
import { InspectorLayoutTracks } from "../molecules/InspectorLayoutTracks";
import {
  InspectorLayoutGridPicker,
  InspectorLayoutOptionMenu,
  InspectorLayoutSettings,
  InspectorLayoutVariables,
} from "../molecules/InspectorLayoutMenus";
/** Persistent island. Native Inspector routing chooses its slot, never its children. */
export function InspectorLayoutSection() {
  const root = useRef<HTMLElement>(null),
    snapshot = useStore(inspectorLayoutStore, (state) => state.snapshot),
    scope = useStore(inspectorLayoutStore, (state) => state.scope),
    panel = useStore(inspectorLayoutStore, (state) => state.ui.panel),
    menus = useStore(inspectorLayoutStore, (state) => state.menus),
    focus = useStore(inspectorLayoutStore, (state) => state.focus),
    scrub = useStore(inspectorLayoutStore, (state) => state.scrub),
    reorder = useStore(inspectorLayoutStore, (state) => state.reorder),
    offset = useStore(inspectorLayoutStore, (state) => state.pickerOffset);
  useEffect(
    () => () => inspectorLayoutStore.getState().cancelInteractions(),
    [],
  );
  useEffect(() => {
    if ((!scrub && !reorder) || !root.current) return;
    return installLayoutPointerGesture({
      store: inspectorLayoutStore,
      root: root.current,
      window,
      document,
    });
  }, [scrub?.sequence, reorder?.sequence]);
  const [viewport, setViewport] = useState({
    width: 1440,
    height: 900,
    inspectorLeft: 1200,
  });
  const measurement = useRef<ReturnType<
    typeof createLayoutMenuMeasurement
  > | null>(null);
  if (!measurement.current)
    measurement.current = createLayoutMenuMeasurement(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
      inspectorLeft: layoutInspectorContentLeft(
        root.current,
        window.innerWidth - 240,
      ),
    }));
  const menuGeneration = menus.map((menu) => menu.sequence).join(":");
  useLayoutEffect(() => {
    const measured = measurement.current!(
      inspectorLayoutStore.getState().menus,
    );
    if (measured) setViewport(measured);
  }, [menuGeneration]);
  useEffect(() => {
    if (!menus.length) return;
    const outside = (event: Event) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(
          "[data-inspector-layout-popup],[data-inspector-layout-trigger]",
        )
      )
        inspectorLayoutStore.getState().closeMenu(false, true);
    };
    const scroll = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-inspector-layout-popup]")
      )
        return;
      inspectorLayoutStore.getState().closeMenu(false, true);
    };
    const resize = () => inspectorLayoutStore.getState().closeMenu(false, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", resize);
    };
  }, [menus.length]);
  useLayoutEffect(() => {
    if (
      !focus ||
      !inspectorLayoutStore.getState().canApplyFocus(focus.sequence)
    )
      return;
    let target: HTMLElement | null | undefined;
    if (focus.key.startsWith("track:first:"))
      target = root.current?.querySelector(
        `[data-inspector-layout-axis="${focus.key.split(":").at(-1)}"] [role="gridcell"]`,
      );
    else if (focus.key === "inspector-resizer")
      target = document.getElementById("inspector-width-resizer");
    else if (focus.key === "canvas")
      target =
        document.querySelector(".viewer-canvas-focus-target") ||
        document.getElementById("viewport");
    else if (focus.key.startsWith("track-cell-carrier:"))
      target = root.current?.querySelector(
        `[data-inspector-layout-focus="${CSS.escape(focus.key.replace("track-cell-carrier:", "track-cell:"))}"]`,
      );
    else
      target = document.querySelector(
        `[data-inspector-layout-focus="${CSS.escape(focus.key)}"]`,
      );
    if (
      target &&
      (focus.key.startsWith("track-cell:") ||
        focus.key.startsWith("track:first:"))
    )
      target = layoutTrackCellFocusTarget(
        target,
        focus.key.startsWith("track:first:")
          ? 0
          : Number(focus.key.split(":").at(-1)),
      );
    target?.focus({ preventScroll: true });
    if (focus.select && target instanceof HTMLInputElement) target.select();
    else if (focus.key === "grid-columns" && target instanceof HTMLInputElement)
      target.setSelectionRange(target.value.length, target.value.length);
    if (focus.key.startsWith("menu-option:"))
      target?.scrollIntoView({ block: "nearest" });
    inspectorLayoutStore.getState().consumeFocus(focus.sequence);
  }, [focus]);
  if (!snapshot?.visible) return null;
  const flyouts = menus.map((menu, index) => {
    if (menu.descriptor.kind === "grid-rows") return null;
    const style = layoutPopoverPosition(
        menu.descriptor,
        menu.anchor,
        menu.rows,
        viewport,
        offset,
      ),
      key = layoutMenuKey(menu.descriptor);
    if (menu.descriptor.kind === "settings")
      return <InspectorLayoutSettings key={key} menu={menu} style={style} />;
    if (menu.descriptor.kind === "grid-dimensions")
      return (
        <InspectorLayoutGridPicker
          key={key}
          menu={menu}
          style={style}
          rowsMenu={menus.find((item) => item.descriptor.kind === "grid-rows")}
        />
      );
    if (menu.descriptor.kind === "variables")
      return <InspectorLayoutVariables key={key} menu={menu} style={style} />;
    return (
      <InspectorLayoutOptionMenu
        key={`${key}:${index}`}
        menu={menu}
        style={style}
      />
    );
  });
  return (
    <section
      ref={root}
      className={
        panel === "grid"
          ? "design-layout-grid-island"
          : "design-section design-layout-section"
      }
      data-design-section="autoLayout"
      data-layout-state={snapshot.variant}
      data-open="true"
      data-inspector-layout="react"
      onKeyDownCapture={(event) => {
        const menu = inspectorLayoutStore.getState().menus.at(-1);
        if (!menu) return;
        const descriptor = menu.descriptor,
          dialog = [
            "settings",
            "variables",
            "grid-dimensions",
            "grid-rows",
          ].includes(descriptor.kind);
        if (
          descriptor.kind === "track-fill" &&
          (event.target instanceof HTMLInputElement ||
            (["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(event.key) &&
              (event.target as Element).closest<HTMLElement>("[data-inspector-layout-trigger]")?.dataset.inspectorLayoutTrigger === layoutMenuKey(descriptor)))
        )
          return;
        if (
          handleLayoutSettingsSubmenuTab(
            event as unknown as Parameters<
              typeof handleLayoutSettingsSubmenuTab
            >[0],
            inspectorLayoutStore.getState(),
          )
        )
          return;
        const settingsParent =
          descriptor.kind === "settings-choice" &&
          (event.target as Element).closest(
            '[data-inspector-layout-popup="settings"]',
          );
        if (dialog || settingsParent) {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            inspectorLayoutStore.getState().menuKey("Escape");
          } else if (
            (event.metaKey || event.ctrlKey) &&
            !(event.target instanceof HTMLInputElement)
          ) {
            event.preventDefault();
            event.stopPropagation();
          }
          return;
        }
        handleLayoutMenuKey(event, (key) =>
          inspectorLayoutStore.getState().menuKey(key),
        );
      }}
      onKeyDown={(event) => {
        if (
          (event.key === " " || event.key === "Enter") &&
          !event.metaKey &&
          !event.ctrlKey &&
          (event.target as Element).closest('button,input[type="checkbox"]')
        )
          event.stopPropagation();
      }}
    >
      {panel === "grid" ? (
        <InspectorLayoutTracks />
      ) : (
        <InspectorLayoutBody
          snapshot={snapshot}
          enabled={scope?.editable === true}
        />
      )}
      {typeof document === "undefined"
        ? flyouts
        : createPortal(
            <>
              <div className="design-flyout-root" data-inspector-layout-flyouts>
                {flyouts}
              </div>
              <InspectorLayoutScrubChrome
                scrub={scrub}
                fixed={
                  inspectorLayoutStore.getState().edit?.field.fixedScrub ===
                  true
                }
                width={window.innerWidth}
                height={window.innerHeight}
              />
            </>,
            document.body,
          )}
    </section>
  );
}
