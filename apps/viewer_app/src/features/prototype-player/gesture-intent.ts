const gestures = new WeakMap<Element, Readonly<{ cancel: () => void }>>();

/** Exact mounted element cleanup only. This never grants a command, issues a
 * receipt or reads a public attribute as authority. Native/UI fences still own
 * the subsequent activation. */
export function registerPlayerCommandGesture(element: Element, cancel: () => void): () => void {
  const owner = Object.freeze({ cancel });gestures.set(element, owner);
  return () => { if (gestures.get(element) === owner) gestures.delete(element); };
}

/** Explicit keyboard intent retires a held pointer intent before the browser
 * click (or the controller's menu click). Reentrant replacement of the mounted
 * gesture owner rejects that old keyboard action. */
export function preparePlayerCommandKeyboard(element: Element): boolean {
  const owner = gestures.get(element);
  if (!owner) return true;
  owner.cancel();
  return gestures.get(element) === owner;
}
