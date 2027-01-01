const unavailable: Storage = {
  length: 0,
  clear() {}, removeItem() {}, key() { return null; }, getItem() { return null; },
  setItem() { throw new DOMException('Browser storage is unavailable', 'SecurityError'); },
};
/** Missing storage must fail closed without preventing the route from rendering. */
export function browserStorage(kind: 'sessionStorage' | 'localStorage', browser: Pick<Window, 'sessionStorage' | 'localStorage'> = window): Storage {
  try { return browser[kind]; } catch { return unavailable; }
}
