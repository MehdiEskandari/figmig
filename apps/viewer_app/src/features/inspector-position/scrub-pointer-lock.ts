/** Pointer lock is a transient UI resource; native geometry stays behind the edit token. */
export interface PositionLockTarget {
  requestPointerLock?(): void | Promise<void>;
}
export interface PositionLockDocument {
  readonly pointerLockElement: PositionLockTarget | null;
  exitPointerLock(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}
const owners = new WeakMap<PositionLockTarget, object>();
export function createPositionScrubPointerLock({
  target,
  document: documentRef,
  isCurrent,
  onLost,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}: {
  target: PositionLockTarget;
  document: PositionLockDocument;
  isCurrent(): boolean;
  onLost(): void;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  const owner = {};
  let requested = false,
    retired = false,
    pending = false,
    acquired = false,
    cleaned = false,
    timer: ReturnType<typeof setTimeout> | null = null;
  const owns = () => owners.get(target) === owner;
  function cleanup() {
    if (cleaned) return;
    cleaned = true;
    if (timer !== null) clearTimer(timer);
    documentRef.removeEventListener('pointerlockchange', changed);
    documentRef.removeEventListener('pointerlockerror', failed);
    if (owns()) owners.delete(target);
  }
  function exitOwned() {
    if (owns() && documentRef.pointerLockElement === target) documentRef.exitPointerLock();
  }
  function changed() {
    if (!owns()) {
      cleanup();
      return;
    }
    const locked = documentRef.pointerLockElement === target;
    if (retired || !isCurrent()) {
      retired = true;
      if (locked) exitOwned();
      if (!pending || locked) cleanup();
      return;
    }
    if (locked) {
      pending = false;
      acquired = true;
      return;
    }
    if (acquired) {
      acquired = false;
      cleanup();
      onLost();
    }
  }
  function failed() {
    pending = false;
    if (retired || !isCurrent()) cleanup();
  }
  function settled() {
    pending = false;
    changed();
    if (retired) cleanup();
  }
  return {
    request() {
      if (requested || retired || !isCurrent() || !target.requestPointerLock) return;
      requested = true;
      pending = true;
      owners.set(target, owner);
      documentRef.addEventListener('pointerlockchange', changed);
      documentRef.addEventListener('pointerlockerror', failed);
      try {
        const result = target.requestPointerLock();
        if (result && typeof result.then === 'function') void result.then(settled, failed);
        else
          timer = setTimer(() => {
            pending = false;
            if (retired) cleanup();
          }, 180);
      } catch {
        failed();
      }
    },
    dispose() {
      if (retired) return;
      retired = true;
      exitOwned();
      if (!pending) cleanup();
    },
  };
}
