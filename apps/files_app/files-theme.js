// Shared Files/Design bootstrap: resolve the palette before any stylesheet paints.
(function (root) {
  const key = 'figma.theme';
  const valid = (mode) => ['light', 'dark', 'system'].includes(mode);
  const media = root.matchMedia('(prefers-color-scheme: dark)');
  let mode = 'system';
  function apply(next) {
    if (!valid(next)) return;
    mode = next;
    const resolved = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
    const html = root.document.documentElement;
    html.classList.remove('theme-light', 'theme-dark', 'theme-system');
    html.classList.add(`theme-${mode}`);
    html.dataset.resolvedTheme = resolved;
    html.style.colorScheme = resolved;
  }
  try {
    const saved = root.localStorage.getItem(key);
    if (valid(saved)) mode = saved;
  } catch (_) { /* Private browsing can deny storage. */ }
  apply(mode);
  media.addEventListener('change', () => { if (mode === 'system') apply(mode); });
  // Keep open editors in sync without a reload. Clearing the preference
  // returns to the system palette; malformed values cannot change the UI.
  root.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    if (event.newValue === null) apply('system');
    else if (valid(event.newValue)) apply(event.newValue);
  });
  root.FigmigTheme = root.FigmigFilesTheme = { apply };
})(window);
