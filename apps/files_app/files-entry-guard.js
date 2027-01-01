// Report a missing application bundle without running a partial application.
(() => {
  const isEntry = event => event.target instanceof HTMLScriptElement && event.target.id === 'files-application-entry';
  const cleanup = () => { document.removeEventListener('error', failed, true); document.removeEventListener('load', loaded, true); };
  const failed = event => {
    if (!isEntry(event)) return;
    cleanup(); document.documentElement.dataset.filesPlatformState = 'failed';
    const grid = document.getElementById('files-grid');
    if (grid) { grid.setAttribute('aria-busy','false'); grid.setAttribute('role','alert'); grid.textContent='Files could not load. Please refresh the page.'; }
  };
  const loaded = event => { if (isEntry(event)) cleanup(); };
  document.addEventListener('error',failed,true); document.addEventListener('load',loaded,true);
})();
