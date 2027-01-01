/** Preserve the caller's lifetime across the async Clipboard API and its fallback. */
export async function copyText(text: string, current: () => boolean = () => true): Promise<void> {
  if (!current()) throw new DOMException('Copy cancelled', 'AbortError');
  try {
    if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    if (!current()) throw new DOMException('Copy cancelled', 'AbortError');
  }
  const focus = document.activeElement;
  const input = document.createElement('textarea');
  input.value = text; input.setAttribute('aria-label', 'Copy link');
  Object.assign(input.style, { position: 'fixed', left: '-9999px', top: '0' });
  try {
    document.body.appendChild(input); input.select();
    if (!document.execCommand('copy')) throw new Error('Could not copy. Try again.');
  } finally {
    input.remove();
    if (current() && focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
  }
}
