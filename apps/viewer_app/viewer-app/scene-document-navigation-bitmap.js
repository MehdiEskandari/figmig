// Bounded overview levels of the complete SVG owner. Replaying a large SVG
// on every zoom-out can stall the browser raster thread even when drawImage()
// itself returns quickly. Never magnify this bitmap: larger views keep the SVG.
export const SCENE_DOCUMENT_NAVIGATION_BITMAP_MAX_PIXELS = 16 * 1024 * 1024;

export function createSceneDocumentNavigationBitmapCache({
  createBitmap = (...args) => globalThis.createImageBitmap(...args),
  createCanvas = (width, height) => typeof globalThis.OffscreenCanvas === 'function'
    ? new globalThis.OffscreenCanvas(width, height) : null,
  yieldWork = () => new Promise(resolve => setTimeout(resolve, 0)),
  maxPixels = SCENE_DOCUMENT_NAVIGATION_BITMAP_MAX_PIXELS,
  mipLevels = 6,
} = {}) {
  let image = null;
  let bitmap = null;
  let pending = null;
  let decoding = null;
  let levels = [];
  let generation = 0;
  let error = '';

  function createCanvasMip(parent, options) {
    let canvas = null;
    let result = null;
    try {
      canvas = createCanvas(options.resizeWidth, options.resizeHeight);
      if (!canvas?.transferToImageBitmap) return null;
      const context = canvas.getContext('2d', {
        alpha: true,
        colorSpace: 'srgb',
        // Large CPU resamples stall input. Small software levels preserve the
        // high-quality filter at odd sizes without a large GPU readback.
        willReadFrequently: parent.width * parent.height < 1024 * 1024,
      });
      if (!context || context.isContextLost?.()) return null;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(parent, 0, 0, options.resizeWidth, options.resizeHeight);
      if (context.isContextLost?.()) return null;
      result = canvas.transferToImageBitmap();
      if (context.isContextLost?.()) {
        result?.close?.();
        return null;
      }
      return result;
    } catch {
      result?.close?.();
      return null;
    } finally {
      // The returned bitmap owns its pixels. Retire the scratch carrier's
      // replacement backing store without closing the source or returned level.
      if (canvas) canvas.width = canvas.height = 1;
    }
  }

  function clear() {
    generation += 1;
    for (const level of levels) level.close?.();
    levels = [];
    image = bitmap = pending = null;
    error = '';
  }

  function prepare(nextImage) {
    if (nextImage === image) return pending || Promise.resolve(bitmap);
    clear();
    const width = Number(nextImage?.naturalWidth || nextImage?.width);
    const height = Number(nextImage?.naturalHeight || nextImage?.height);
    if (!(width > 0 && height > 0 && maxPixels >= 1)) return Promise.resolve(null);
    image = nextImage;
    const token = generation;
    const levelCount = Math.max(1, Math.min(8, Math.floor(Number(mipLevels) || 1)));
    const baseBudget = maxPixels * .75 / (1 - Math.pow(.25, levelCount));
    const ratio = Math.min(1, Math.sqrt(baseBudget / (width * height)));
    const options = {
      resizeWidth: Math.max(1, Math.floor(width * ratio)),
      resizeHeight: Math.max(1, Math.floor(height * ratio)),
      resizeQuality: 'high',
    };
    // ImageBitmap creation cannot be cancelled. Serialize revisions so font
    // readiness or rapid edits cannot allocate several page overviews at once.
    const work = (decoding || Promise.resolve()).then(() => (
      generation === token ? createBitmap(nextImage, options) : null
    )).then(async result => {
      if (!result) return null;
      if (generation !== token) {
        result?.close?.();
        return null;
      }
      // Reject unexpected dimensions instead of silently exceeding the budget.
      if (!(result?.width > 0 && result?.height > 0) || result.width * result.height > maxPixels) {
        result?.close?.();
        error = 'bitmap-budget';
        return null;
      }
      bitmap = result;
      levels = [result];
      let pixels = result.width * result.height;
      let useCanvasMips = true;
      for (let i = 1; i < levelCount; i++) {
        // Resolving createImageBitmap can run the entire mip chain as one
        // microtask. Let input/cancellation run between bounded levels.
        await yieldWork();
        if (generation !== token) return null;
        const parent = levels[levels.length - 1];
        if (Math.min(parent.width, parent.height) < 64) break;
        const mipOptions = {
          resizeWidth: Math.max(1, Math.floor(parent.width / 2)),
          resizeHeight: Math.max(1, Math.floor(parent.height / 2)),
          resizeQuality: 'high',
        };
        let smaller = useCanvasMips ? createCanvasMip(parent, mipOptions) : null;
        if (!smaller) {
          // A missing/lost canvas must leave the supported bitmap path usable.
          // Retry the canvas capability on the next document revision only.
          useCanvasMips = false;
          smaller = await createBitmap(parent, mipOptions);
        }
        if (generation !== token) {
          smaller?.close?.();
          return null;
        }
        const nextPixels = (smaller?.width || 0) * (smaller?.height || 0);
        if (!nextPixels || pixels + nextPixels > maxPixels
          || smaller.width >= parent.width || smaller.height >= parent.height) {
          smaller?.close?.();
          break;
        }
        levels.push(smaller);
        pixels += nextPixels;
      }
      return bitmap;
    }).catch(reason => {
      if (generation === token) error = String(reason?.name || 'bitmap-unavailable');
      return null;
    });
    const finished = work.finally(() => {
      if (generation === token) pending = null;
      if (decoding === finished) decoding = null;
    });
    pending = decoding = finished;
    return finished;
  }

  function sourceFor(currentImage, { worldWidth, worldHeight, scale, dpr = 1 } = {}) {
    if (!bitmap || currentImage !== image) return currentImage;
    const requiredWidth = Number(worldWidth) * Number(scale) * Number(dpr);
    const requiredHeight = Number(worldHeight) * Number(scale) * Number(dpr);
    // Leave sampling headroom for thin strokes and the next pinch packet.
    if (!(requiredWidth > 0 && requiredHeight > 0)) return currentImage;
    let source = currentImage;
    // A tiny whole-page view must not resample the largest bitmap on every
    // frame. Pick the smallest prepared level that still exceeds screen detail.
    for (const level of levels) {
      if (level.width < requiredWidth * 1.25 || level.height < requiredHeight * 1.25) break;
      source = level;
    }
    return source;
  }

  return {
    prepare, sourceFor, clear,
    status: () => ({
      ready: !!bitmap,
      pending: !!pending,
      width: bitmap?.width || 0,
      height: bitmap?.height || 0,
      levels: levels.map(level => ({ width: level.width, height: level.height })),
      pixels: levels.reduce((total, level) => total + level.width * level.height, 0),
      error,
    }),
  };
}
