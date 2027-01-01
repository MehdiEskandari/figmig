/** Observe canonical session notifications; payloads never supply authority. */
export function installInspectorPositionScopeLifecycle({ target, publish, dispose }) {
  let active = true;
  const notify = () => { if (active) publish(); };
  const storage = event => {
    if ((event.key === null || ['figma.auth', 'figma.viewer.auth'].includes(event.key))
      && (!event.storageArea || event.storageArea === target.sessionStorage)) notify();
  };
  const pagehide = event => { if (!event.persisted) cleanup(); };
  function cleanup() {
    if (!active) return;
    active = false;
    target.removeEventListener('figma:session-access-changed', notify);
    target.removeEventListener('storage', storage);
    target.removeEventListener('pagehide', pagehide);
    dispose();
  }
  target.addEventListener('figma:session-access-changed', notify);
  target.addEventListener('storage', storage);
  target.addEventListener('pagehide', pagehide);
  return cleanup;
}
