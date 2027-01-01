// The offline renderer and portable snapshots use local-asset-* + imageUrl.
// Keep the encoded bytes on the paint only, never in the shared imageMap.
const MAX_BYTES = 700 * 1024;
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_IMAGES = 8;
const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const fields = new Set(['type', 'dataUrl', 'scaleMode', 'opacity', 'visible']);
const supportedNodes = new Set(['RECTANGLE', 'ROUNDED_RECTANGLE', 'ELLIPSE', 'FRAME', 'SYMBOL', 'INSTANCE', 'IMAGE']);
export const MAX_AGENT_IMAGE_PAYLOAD = 1_000_000;

function validSize(width, height) {
  return Number.isInteger(width) && width > 0 && width <= 8192
    && Number.isInteger(height) && height > 0 && height <= 8192 && width * height <= MAX_PIXELS;
}

function validOptions(paint) {
  return (paint.scaleMode === undefined || ['FILL', 'FIT'].includes(paint.scaleMode))
    && (paint.opacity === undefined || (Number.isFinite(paint.opacity) && paint.opacity >= 0 && paint.opacity <= 1))
    && (paint.visible === undefined || typeof paint.visible === 'boolean');
}

export function isAgentImageFill(paint) {
  return paint?.type === 'IMAGE' && Object.keys(paint).every(key => fields.has(key))
    && validOptions(paint) && typeof paint.dataUrl === 'string' && paint.dataUrl.length <= MAX_AGENT_IMAGE_PAYLOAD;
}

// Check dimensions before asking the browser to allocate decoded pixels.
// Full decoding below also rejects truncated streams and invalid image data.
function rasterSize(bytes, format) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = i => view.getUint16(i);
  const u32 = i => view.getUint32(i);
  const le32 = i => view.getUint32(i, true);
  if (format === 'png' && bytes.length >= 33 && u32(0) === 0x89504e47 && u32(4) === 0x0d0a1a0a
    && u32(8) === 13 && u32(12) === 0x49484452) {
    for (let i = 8; i + 12 <= bytes.length; i += 12 + u32(i)) {
      if (u32(i + 4) === 0x6163544c) throw new Error('Animated PNG fills are unsupported.');
      if (u32(i + 4) === 0x49444154) return [u32(16), u32(20)];
    }
  }
  if (format === 'jpeg' && bytes.length >= 12 && u16(0) === 0xffd8) {
    let i = 2;
    while (i + 9 <= bytes.length && bytes[i++] === 0xff) {
      while (bytes[i] === 0xff) i++;
      const marker = bytes[i++];
      if (i + 7 > bytes.length || marker === 0xda || marker === 0xd9) break;
      const length = u16(i);
      if (length < 2 || i + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8) return [u16(i + 5), u16(i + 3)];
      i += length;
    }
  }
  if (format === 'webp' && bytes.length >= 30 && u32(0) === 0x52494646 && u32(8) === 0x57454250
    && le32(4) + 8 === bytes.length) {
    const kind = u32(12);
    if (kind === 0x56503858 && !(bytes[20] & 2)) {
      return [(le32(23) >>> 8) + 1, (le32(26) >>> 8) + 1];
    }
    if (kind === 0x5650384c && bytes[20] === 0x2f) {
      return [(le32(21) & 0x3fff) + 1, ((le32(21) >>> 14) & 0x3fff) + 1];
    }
    if (kind === 0x56503820 && (le32(22) >>> 8) === 0x2a019d) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
  }
  throw new Error('Expected a valid still JPEG, PNG or WebP matching its declared image type.');
}

function rasterData(url) {
  const match = DATA_URL.exec(url);
  if (!match || match[2].length % 4) throw new Error('Supply a base64 JPEG, PNG or WebP data URL.');
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const [width, height] = rasterSize(bytes, match[1]);
  if (!validSize(width, height)) throw new Error('Image exceeds 8192 pixels per side or 16 megapixels.');
  return { bytes, width, height, type: 'image/' + match[1] };
}

async function localAssetId(bytes) {
  const digest = globalThis.crypto.subtle
    ? new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes), 0, 16)
    : globalThis.crypto.getRandomValues(new Uint8Array(16));
  return 'local-asset-' + Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
}

// Decode one image at a time before any history or document mutation. The
// caller rechecks file, page, selection, revision and expiry after this await.
export async function prepareAgentImageFills(actions, decode = blob => createImageBitmap(blob)) {
  const prepared = new Map();
  if (!Array.isArray(actions) || actions.length > 96) return prepared;
  let count = 0, bytesLeft = MAX_BYTES, pixelsLeft = MAX_PIXELS;
  for (const action of actions) {
    const raw = action?.payload;
    if (!['create_node', 'patch_node'].includes(action?.type) || typeof raw !== 'string'
      || raw.length > MAX_AGENT_IMAGE_PAYLOAD) continue;
    let payload;
    try { payload = JSON.parse(raw); } catch { continue; } // The planner reports malformed JSON.
    const fills = Array.isArray(payload?.fills) ? payload.fills : [payload?.fill];
    if (fills.length > MAX_IMAGES) throw new Error('Supply at most eight fills.');
    for (const fill of fills) {
      if (fill?.type !== 'IMAGE') continue;
      if (!isAgentImageFill(fill)) throw new Error('Invalid image fill fields or scale mode.');
      if (++count > MAX_IMAGES) throw new Error('Supply at most eight image fills per command.');
      const { bytes, type, width, height } = rasterData(fill.dataUrl);
      bytesLeft -= bytes.length;
      pixelsLeft -= width * height;
      if (bytesLeft < 0 || pixelsLeft < 0) throw new Error('Image fills exceed 700 KiB or 16 megapixels per command.');
      if (prepared.has(fill.dataUrl)) continue;
      let bitmap;
      try {
        bitmap = await decode(new Blob([bytes], { type }));
        const w = bitmap.width, h = bitmap.height;
        // EXIF orientation can swap the display dimensions.
        if (!((w === width && h === height) || (w === height && h === width))) throw new Error();
        prepared.set(fill.dataUrl, { imageRef: await localAssetId(bytes), originalImageWidth: w, originalImageHeight: h });
      } catch {
        throw new Error('The image fill could not be decoded. Supply a valid still JPEG, PNG or WebP.');
      } finally {
        bitmap?.close?.();
      }
    }
  }
  return prepared;
}

export function preparedImageFill(value, actionType, nodeType, prepared) {
  if (value?.type !== 'IMAGE') return value;
  if (!['create_node', 'patch_node'].includes(actionType) || !supportedNodes.has(nodeType)) {
    throw new Error('Use an image fill on a shape or frame with create_node or patch_node.');
  }
  const asset = prepared?.get(value.dataUrl);
  if (!asset || !isAgentImageFill(value)) throw new Error('Image fill was not decoded before editing.');
  return { ...asset, type: 'IMAGE', imageUrl: value.dataUrl,
    scaleMode: value.scaleMode || 'FILL', opacity: value.opacity ?? 1, visible: value.visible !== false };
}

export function agentImagePaint(source) {
  if (source?.type !== 'IMAGE' || !validOptions(source)
    || typeof source.imageRef !== 'string' || !/^local-asset-[a-f0-9]{32}$/.test(source.imageRef)
    || !validSize(source.originalImageWidth, source.originalImageHeight)
    || typeof source.imageUrl !== 'string' || source.imageUrl.length > MAX_AGENT_IMAGE_PAYLOAD
    || !DATA_URL.test(source.imageUrl)) throw new Error('Invalid prepared image fill.');
  return {
    type: 'IMAGE', color: 'transparent', visible: source.visible !== false,
    opacity: source.opacity ?? 1, blendMode: 'NORMAL',
    imageRef: source.imageRef, imageHash: source.imageRef, imageUrl: source.imageUrl,
    originalImageWidth: source.originalImageWidth, originalImageHeight: source.originalImageHeight,
    scaleMode: source.scaleMode || 'FILL', imageScaleMode: source.scaleMode || 'FILL',
  };
}
