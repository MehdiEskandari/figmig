export function createDocumentRenderModeUtils({
  storageKey,
  getSearchParams,
  storageGetItem,
  storageSetItem,
  setDocumentRenderMode,
  setUseDocumentTiles,
  setUseGpuDocumentScene,
  setUsePartialGpuDocumentScene,
  clearSceneDocumentFullGpuWarmup = () => {},
  clearSceneDocumentVectorCommandCaches = () => {},
  clearRenderDeriveCaches = () => {},
  clearSceneDocumentPartialGpuCache = () => {},
  clearSceneDocumentPartialTextWarmup = () => {},
  clearSceneDocumentTileDeferredBackfill = () => {},
  clearSceneDocumentTileImageCache = () => {},
  clearRenderDocumentMarkupCache = () => {},
  clearEmbeddedSceneDocumentMarkupCache = () => {},
  clearSceneDocumentTileSnapshot = () => {},
  renderCanvas = null,
}) {
  function normalizeDocumentRenderMode(value) {
    const mode = String(value || '').trim().toLowerCase();
    if (mode === 'gpu' || mode === 'wasm' || mode === 'webgl') {
      return 'gpu';
    }
    if (mode === 'tiles' || mode === 'tiled') {
      return 'tiles';
    }
    if (mode === 'raster' || mode === 'safe' || mode === '2d') {
      return 'raster';
    }
    return '';
  }

  function initialDocumentRenderMode() {
    let mode = '';
    try {
      const params = getSearchParams ? getSearchParams() : null;
      mode = normalizeDocumentRenderMode(params?.get('render') || params?.get('documentRender'));
    } catch (error) {
      mode = '';
    }
    if (mode) {
      return mode;
    }
    try {
      const storedMode = normalizeDocumentRenderMode(storageGetItem ? storageGetItem(storageKey) : null);
      return storedMode === 'gpu' || storedMode === 'tiles' || storedMode === 'raster'
        ? storedMode
        : 'raster';
    } catch (error) {
      return 'raster';
    }
  }

  function persistDocumentRenderMode(mode) {
    try {
      if (storageSetItem && storageKey) {
        storageSetItem(storageKey, mode);
      }
    } catch (error) {
      // Persisted selection is best-effort for debug and perf.
    }
  }

  function applyDocumentRenderMode(mode, options = {}) {
    const normalized = normalizeDocumentRenderMode(mode) || 'raster';
    setDocumentRenderMode?.(normalized);
    setUseDocumentTiles?.(normalized === 'gpu' || normalized === 'tiles');
    setUseGpuDocumentScene?.(normalized === 'gpu');
    setUsePartialGpuDocumentScene?.(normalized === 'gpu' || normalized === 'tiles');
    if (options.clear !== false) {
      clearSceneDocumentFullGpuWarmup();
      clearSceneDocumentVectorCommandCaches();
      clearRenderDeriveCaches();
      clearRenderDocumentMarkupCache();
      clearEmbeddedSceneDocumentMarkupCache();
      clearSceneDocumentPartialGpuCache();
      clearSceneDocumentPartialTextWarmup();
      clearSceneDocumentTileSnapshot();
      clearSceneDocumentTileDeferredBackfill();
      clearSceneDocumentTileImageCache();
    }
    if (options.persist !== false) {
      persistDocumentRenderMode(normalized);
    }
    if (options.render !== false && typeof renderCanvas === 'function') {
      renderCanvas(false);
    }
    return normalized;
  }

  return {
    normalizeDocumentRenderMode,
    initialDocumentRenderMode,
    persistDocumentRenderMode,
    applyDocumentRenderMode,
  };
}
