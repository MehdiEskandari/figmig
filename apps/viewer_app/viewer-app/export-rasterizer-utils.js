import { exportOperationIsCurrent } from './export-operation.js';

export function exportRasterColorSpace(colorProfile, fileColorProfile = 'srgb') {
  const requested = String(colorProfile || '').trim().toLowerCase();
  if (requested === 'display p3' || requested === 'display-p3') {
    return 'display-p3';
  }
  if (requested === 'srgb') {
    return 'srgb';
  }
  return String(fileColorProfile || '').trim().toLowerCase() === 'display-p3'
    ? 'display-p3'
    : 'srgb';
}

function createCanvasImageMarkupPromise(
  svgMarkup,
  width,
  height,
  mimeType,
  useDataUrl = false,
  options = {},
) {
  return new Promise((resolve) => {
    const empty = useDataUrl ? '' : null, operation = options.operation;
    if (!exportOperationIsCurrent(operation)) { resolve(empty);return; }
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      operation?.signal?.removeEventListener('abort', retire);
      image.onload = null;image.onerror = null;
      URL.revokeObjectURL(url);
      if (value === empty) { try { image.src = ''; } catch (_error) { /* URL and handlers are already retired. */ } }
      resolve(value);
    };
    const retire = () => finish(empty);
    operation?.signal?.addEventListener('abort', retire, { once: true });
    image.onload = () => {
      if (settled) return;
      if (!exportOperationIsCurrent(operation)) { finish(empty);return; }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(Math.round(width) || 1, 1);
        canvas.height = Math.max(Math.round(height) || 1, 1);
        const colorSpace = exportRasterColorSpace(options.colorProfile, options.fileColorProfile);
        const ctx = canvas.getContext('2d', { colorSpace });
        if (!ctx || (useDataUrl && typeof canvas.toDataURL !== 'function')) {
          finish(empty);
          return;
        }
        if (!useDataUrl && typeof canvas.toBlob !== 'function') {
          finish(empty);
          return;
        }

        const detailedResampling = String(options.imageResampling || 'Detailed') !== 'Basic';
        ctx.imageSmoothingEnabled = detailedResampling;
        if (detailedResampling) {
          ctx.imageSmoothingQuality = 'high';
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

        const quality = mimeType === 'image/jpeg' ? 0.92 : undefined;
        if (useDataUrl) {
          const dataUrl = canvas.toDataURL(mimeType, quality);
          finish(exportOperationIsCurrent(operation) ? dataUrl : empty);
          return;
        }

        canvas.toBlob((pngBlob) => {
          finish(exportOperationIsCurrent(operation) ? pngBlob || null : empty);
        }, mimeType, quality);
      } catch (_error) {
        finish(empty);
      }
    };
    image.onerror = () => {
      finish(empty);
    };
    try { if (operation?.signal?.aborted) retire();else image.src = url; }
    catch (_error) { finish(empty); }
  });
}

export function rasterizeSvgMarkupToBlob(svgMarkup, width, height, mimeType, options = {}) {
  return createCanvasImageMarkupPromise(svgMarkup, width, height, mimeType, false, options);
}

export function rasterizeSvgMarkupToDataUrl(svgMarkup, width, height, mimeType, options = {}) {
  return createCanvasImageMarkupPromise(svgMarkup, width, height, mimeType, true, options);
}
