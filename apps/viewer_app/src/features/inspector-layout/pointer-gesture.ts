import type { StoreApi } from "zustand";
import type { LayoutState } from "./store";
import { createPositionScrubPointerLock } from "../inspector-position/scrub-pointer-lock";
const captureOwners = new WeakMap<HTMLElement, object>();
const cursorOwners = new WeakMap<HTMLElement, object>();
/** DOM resources belong to one UI gesture; native ports own its numeric transaction. */
export function installLayoutPointerGesture({
  store,
  root,
  window: windowRef,
  document: documentRef,
}: {
  store: StoreApi<LayoutState>;
  root: HTMLElement;
  window: Window;
  document: Document;
}) {
  const initial = store.getState(),
    scrub = initial.scrub,
    reorder = initial.reorder;
  if (!scrub && !reorder) return () => {};
  const field = initial.edit?.field,
    pointerId = (scrub || reorder)!.pointerId,
    owner = {};
  const target =
    scrub && field
      ? root.querySelector<HTMLElement>(
          `[data-inspector-layout-scrub="${CSS.escape(field.id)}"]`,
        )
      : root.querySelector<HTMLElement>(
          `[data-inspector-layout-track-grabber="${CSS.escape(reorder!.id)}"]`,
        );
  const body = documentRef.body,
    hadCursor = body.classList.contains("is-grid-track-reordering");
  let retired = false,
    unsubscribe = () => {},
    ownsCursor = false;
  const current = () =>
    scrub
      ? store.getState().scrub?.sequence === scrub.sequence
      : store.getState().reorder?.sequence === reorder!.sequence;
  if (target) captureOwners.set(target, owner);
  const lock =
    scrub && target && !field?.fixedScrub
      ? createPositionScrubPointerLock({
          target,
          document: documentRef,
          isCurrent: current,
          onLost: () => {
            if (current()) store.getState().finishScrub(pointerId, true);
          },
        })
      : null;
  function cleanup() {
    if (retired) return;
    retired = true;
    unsubscribe();
    windowRef.removeEventListener("pointermove", move);
    windowRef.removeEventListener("mousemove", mouse);
    windowRef.removeEventListener("pointerup", end);
    windowRef.removeEventListener("pointercancel", end);
    windowRef.removeEventListener("keydown", key, true);
    windowRef.removeEventListener("blur", cancel);
    lock?.dispose();
    if (target && captureOwners.get(target) === owner) {
      captureOwners.delete(target);
      try {
        if (target.hasPointerCapture(pointerId))
          target.releasePointerCapture(pointerId);
      } catch {
        /* Detached target. */
      }
    }
    if (ownsCursor && cursorOwners.get(body) === owner) {
      cursorOwners.delete(body);
      if (!hadCursor) body.classList.remove("is-grid-track-reordering");
    }
  }
  function cancel() {
    if (!current()) return cleanup();
    const state = store.getState();
    if (scrub) state.finishScrub(pointerId, true);
    else state.finishReorder(pointerId, true);
    cleanup();
  }
  function scrubMove(event: MouseEvent, locked: boolean) {
    if (!current()) return cleanup();
    if (
      store.getState().moveScrub(pointerId, event.clientX, event.clientY, {
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        movementX: event.movementX,
        pointerLocked: locked,
      })
    ) {
      event.preventDefault();
      // Read after the move: the threshold-crossing event starts the lease.
      if (current() && store.getState().scrub?.active) lock?.request();
    }
  }
  function move(event: PointerEvent) {
    if (event.pointerId !== pointerId || !current()) return;
    if (scrub) {
      if (!target || documentRef.pointerLockElement !== target) scrubMove(event, false);
      return;
    }
    const rows = [
      ...root.querySelectorAll<HTMLElement>(
        `[data-inspector-layout-track][data-inspector-layout-axis="${reorder!.axis}"]`,
      ),
    ].map((row) => {
      const rect = row.getBoundingClientRect();
      return {
        id: row.dataset.inspectorLayoutTrack!,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
    if (store.getState().moveReorder(pointerId, event.clientY, rows))
      event.preventDefault();
  }
  function mouse(event: MouseEvent) {
    if (scrub && target && documentRef.pointerLockElement === target)
      scrubMove(event, true);
  }
  function end(event: PointerEvent) {
    if (event.pointerId !== pointerId || !current()) return;
    const cancel = event.type === "pointercancel";
    if (scrub) {
      const state = store.getState();
      if (!cancel && (!target || documentRef.pointerLockElement !== target)
        && state.scrub?.x !== event.clientX) {
        state.moveScrub(pointerId, event.clientX, event.clientY, event);
      }
      if (current()) store.getState().finishScrub(pointerId, cancel);
    } else {
      if (!cancel && Number.isFinite(event.clientY)) move(event);
      if (current()) store.getState().finishReorder(pointerId, cancel);
    }
  }
  function key(event: KeyboardEvent) {
    if (event.key !== "Escape" || !current()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cancel();
  }
  function changed() {
    if (!current()) return cleanup();
    if (reorder && store.getState().reorder?.active && !ownsCursor) {
      ownsCursor = true;
      cursorOwners.set(body, owner);
      body.classList.add("is-grid-track-reordering");
    }
  }
  windowRef.addEventListener("pointermove", move, { passive: false });
  windowRef.addEventListener("mousemove", mouse, { passive: false });
  windowRef.addEventListener("pointerup", end);
  windowRef.addEventListener("pointercancel", end);
  windowRef.addEventListener("keydown", key, true);
  windowRef.addEventListener("blur", cancel);
  unsubscribe = store.subscribe(changed);
  changed();
  return cleanup;
}
