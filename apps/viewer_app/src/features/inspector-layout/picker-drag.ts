import type { StoreApi } from "zustand";
import type { LayoutState } from "./store";
interface CaptureTarget {
  setPointerCapture(id: number): void;
  hasPointerCapture(id: number): boolean;
  releasePointerCapture(id: number): void;
}
const owners = new WeakMap<CaptureTarget, object>();
/** A header drag is tied to one opening, even when the same variable picker reopens. */
export function createLayoutPickerDrag(store: StoreApi<LayoutState>) {
  let drag: {
    sequence: number;
    pointerId: number;
    x: number;
    y: number;
    offset: { x: number; y: number };
    target: CaptureTarget;
    owner: object;
  } | null = null;
  const current = () =>
    drag && store.getState().menus.at(-1)?.sequence === drag.sequence;
  const end = (pointerId?: number) => {
    if (!drag || (pointerId !== undefined && pointerId !== drag.pointerId))
      return;
    const previous = drag;
    drag = null;
    if (owners.get(previous.target) !== previous.owner) return;
    owners.delete(previous.target);
    try {
      if (previous.target.hasPointerCapture(previous.pointerId))
        previous.target.releasePointerCapture(previous.pointerId);
    } catch {
      /* Target can have detached. */
    }
  };
  const unsubscribe = store.subscribe(() => {
    if (drag && !current()) end();
  });
  return {
    begin(target: CaptureTarget, pointerId: number, x: number, y: number) {
      end();
      store.getState().readUi();
      const state = store.getState(),
        menu = state.menus.at(-1);
      if (
        menu?.descriptor.kind !== "variables" ||
        !state.scope?.editable ||
        ![x, y].every(Number.isFinite)
      )
        return false;
      const owner = {};
      drag = {
        sequence: menu.sequence,
        pointerId,
        x,
        y,
        offset: state.pickerOffset,
        target,
        owner,
      };
      owners.set(target, owner);
      try {
        target.setPointerCapture(pointerId);
      } catch {
        end();
        return false;
      }
      return true;
    },
    move(pointerId: number, x: number, y: number) {
      store.getState().readUi();
      const captured = drag;
      if (!captured || pointerId !== captured.pointerId) return false;
      if (
        !current() ||
        !store
          .getState()
          .movePicker(
            captured.sequence,
            captured.offset.x + x - captured.x,
            captured.offset.y + y - captured.y,
          )
      ) {
        end();
        return false;
      }
      return true;
    },
    end,
    dispose() {
      end();
      unsubscribe();
    },
  };
}
