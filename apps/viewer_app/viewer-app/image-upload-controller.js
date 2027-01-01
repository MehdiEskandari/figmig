export function createImageUploadController({
  el,
  state,
  flashToolHint,
  data,
  currentPage,
  nextDocumentNodeName,
  createLocalNodeId,
  roundMetric,
  addNodeToPageIndex,
  childrenById,
  syncNodeRecord,
  normalizeSiblingOrder,
  pushLocalHistorySnapshot,
  withLocalHistorySuppressed,
  structuralMutationFinalize,
  scenePointFromClient,
  viewerContext,
  PASTE_IMAGE_MAX_BYTES,
  SUPPORTED_PASTE_IMAGE_MIME,
  PASTE_VIDEO_MAX_BYTES = 300 * 1024 * 1024,
  SUPPORTED_PASTE_VIDEO_MIME = /^video\/(mp4|quicktime|webm)$/i,
}) {
  const operationCurrent = (operation = {}) => !operation.signal?.aborted && (typeof operation.isCurrent !== 'function' || operation.isCurrent());
  function assertOperation(operation) {
    if (!operationCurrent(operation)) throw new DOMException('The image operation changed.', 'AbortError');
  }
  function isViewerReadOnlyForUpload() {
    if (typeof document === 'undefined' || !document.body) return false;
    return document.body.classList.contains('viewer-mode-public-role-viewer');
  }

  function viewerCanvasCenterWorldPoint() {
    if (!el.sceneStage) return { worldX: 0, worldY: 0 };
    const rect = el.sceneStage.getBoundingClientRect();
    return scenePointFromClient(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
  }

  function generateLocalImageNodeId() {
    // Mirrors `createLocalNodeId()`'s shape so the existing
    // "local-node-…" id pattern stays uniform.
    return createLocalNodeId();
  }

  function generateImageAssetRef(sha256) {
    const hex = typeof sha256 === 'string' && sha256
      ? sha256.replace(/[^a-f0-9]/gi, '').slice(0, 32)
      : Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    return `local-asset-${hex}`;
  }

  function mediaKindForBlob(blob) {
    const mime = String(blob?.type || '').trim().toLowerCase();
    if (SUPPORTED_PASTE_IMAGE_MIME.test(mime)) return 'IMAGE';
    if (SUPPORTED_PASTE_VIDEO_MIME.test(mime)) return 'VIDEO';
    return '';
  }

  function defaultMediaFilename(blob, mediaType) {
    const raw = String(blob?.name || '').trim();
    if (raw) return raw;
    const mime = String(blob?.type || '').toLowerCase();
    if (mediaType === 'VIDEO') {
      if (/quicktime/.test(mime)) return 'placed.mov';
      if (/webm/.test(mime)) return 'placed.webm';
      return 'placed.mp4';
    }
    if (/svg/.test(mime)) return 'pasted.svg';
    if (/gif/.test(mime)) return 'pasted.gif';
    if (/webp/.test(mime)) return 'pasted.webp';
    if (/jpe?g/.test(mime)) return 'pasted.jpg';
    return 'pasted.png';
  }

  function loadImageNaturalSize(url) {
    return new Promise((resolve) => {
      try {
        const img = new Image();
        img.onload = () => {
          const w = Number(img.naturalWidth) || 0;
          const h = Number(img.naturalHeight) || 0;
          if (w > 0 && h > 0) {
            resolve({ width: w, height: h });
          } else {
            resolve({ width: 200, height: 200 });
          }
        };
        img.onerror = () => resolve({ width: 200, height: 200 });
        img.decoding = 'async';
        img.src = url;
      } catch (_) {
        resolve({ width: 200, height: 200 });
      }
    });
  }

  function waitForMediaEvent(media, successEvents, timeoutMs = 8000, operation = {}) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const cleanup = () => {
        successEvents.forEach((eventName) => media.removeEventListener(eventName, succeed));
        media.removeEventListener('error', fail);
        operation.signal?.removeEventListener('abort', fail);
        if (timer !== null) clearTimeout(timer);
      };
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };
      const succeed = () => finish(true);
      const fail = () => finish(false);
      successEvents.forEach((eventName) => media.addEventListener(eventName, succeed, { once: true }));
      media.addEventListener('error', fail, { once: true });
      operation.signal?.addEventListener('abort', fail, { once: true });
      timer = setTimeout(() => finish(false), timeoutMs);
      if (!operationCurrent(operation)) finish(false);
    });
  }

  async function loadVideoMetadataAndPoster(blob, operation = {}) {
    const fallback = { width: 200, height: 200, duration: 0, posterBlob: null };
    if (
      typeof document === 'undefined'
      || typeof document.createElement !== 'function'
      || typeof URL === 'undefined'
      || typeof URL.createObjectURL !== 'function'
    ) {
      return fallback;
    }
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    try {
      assertOperation(operation);
      const metadataReady = waitForMediaEvent(video, ['loadedmetadata'], 8000, operation);
      video.src = objectUrl;
      video.load?.();
      if (!await metadataReady) return fallback;
      assertOperation(operation);

      const width = Math.max(Number(video.videoWidth) || 200, 1);
      const height = Math.max(Number(video.videoHeight) || 200, 1);
      const duration = Number.isFinite(Number(video.duration)) ? Math.max(Number(video.duration), 0) : 0;
      let frameReady = video.readyState >= 2;
      if (duration > 0.02) {
        const seekReady = waitForMediaEvent(video, ['seeked', 'loadeddata'], 8000, operation);
        try {
          video.currentTime = Math.min(0.1, duration / 2);
        } catch (_) {
        }
        frameReady = await seekReady;
      } else if (!frameReady) {
        frameReady = await waitForMediaEvent(video, ['loadeddata'], 8000, operation);
      }
      assertOperation(operation);
      if (!frameReady) return { width, height, duration, posterBlob: null };

      const maxPosterSide = 2048;
      const scale = Math.min(1, maxPosterSide / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(Math.round(width * scale), 1);
      canvas.height = Math.max(Math.round(height * scale), 1);
      const context = canvas.getContext('2d');
      if (!context || typeof canvas.toBlob !== 'function') {
        return { width, height, duration, posterBlob: null };
      }
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const posterBlob = await new Promise((resolve) => {
        canvas.toBlob((value) => resolve(value || null), 'image/png');
      });
      assertOperation(operation);
      return { width, height, duration, posterBlob };
    } catch (_) {
      return fallback;
    } finally {
      video.removeAttribute?.('src');
      video.load?.();
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function uploadDocumentAsset(blob, operation) {
    assertOperation(operation);
    const docId = operation.documentId, apiFetch = operation.apiFetch;
    if (!docId || typeof apiFetch !== 'function') {
      throw new Error('asset upload bridge is unavailable');
    }
    const form = new FormData();
    form.append('file', blob, defaultMediaFilename(blob, mediaKindForBlob(blob)));
    const response = await apiFetch(
      `/v1/documents/${encodeURIComponent(docId)}/assets`,
      { method: 'POST', body: form, ...(operation.signal ? { signal: operation.signal } : {}) },
    );
    assertOperation(operation);
    if (!response.ok) {
      let serverMessage = '';
      try {
        const body = await response.json();
        assertOperation(operation);
        serverMessage = String(body?.detail || body?.message || body?.error || '').trim();
      } catch (_) {
        assertOperation(operation);
        try {
          serverMessage = (await response.text()).slice(0, 160);
          assertOperation(operation);
        } catch (_) {
          serverMessage = '';
        }
      }
      const error = new Error(serverMessage || `asset upload HTTP ${response.status || 0}`);
      error.status = response.status || 0;
      throw error;
    }
    const body = await response.json();
    assertOperation(operation);
    if (typeof body?.asset_url !== 'string' || !body.asset_url) {
      throw new Error('asset upload returned no canonical URL');
    }
    return {
      assetUrl: body.asset_url,
      renderUrl: (typeof body.download_url === 'string' && body.download_url) || body.asset_url,
      sha256: body.sha256 || '',
      contentType: body.content_type || String(blob?.type || ''),
    };
  }

  function mediaPaintFromAsset(asset, currentPaint = null) {
    const mediaType = asset?.mediaType === 'VIDEO' ? 'VIDEO' : 'IMAGE';
    const assetRef = generateImageAssetRef(asset?.sha256);
    if (!data.imageMap || typeof data.imageMap !== 'object') data.imageMap = {};
    data.imageMap[assetRef] = asset?.renderUrl || asset?.assetUrl || '';
    const base = {
      ...(currentPaint || {}),
      type: mediaType,
      visible: currentPaint?.visible !== false,
      opacity: typeof currentPaint?.opacity === 'number' ? currentPaint.opacity : 1,
      blendMode: currentPaint?.blendMode || 'NORMAL',
      mediaName: asset?.mediaName || currentPaint?.mediaName || (mediaType === 'VIDEO' ? 'Video' : 'Image'),
      scaleMode: currentPaint?.scaleMode || currentPaint?.imageScaleMode || 'FILL',
      imageScaleMode: currentPaint?.imageScaleMode || currentPaint?.scaleMode || 'FILL',
      originalImageWidth: Math.max(Number(asset?.naturalWidth) || 200, 1),
      originalImageHeight: Math.max(Number(asset?.naturalHeight) || 200, 1),
    };
    if (mediaType === 'IMAGE') {
      Object.assign(base, {
        imageRef: assetRef,
        imageHash: assetRef,
        imageUrl: asset.assetUrl,
        assetRef,
        assetUrl: asset.assetUrl,
      });
      ['videoRef', 'videoUrl', 'posterRef', 'posterUrl', 'duration', 'autoplay', 'loop', 'muted']
        .forEach((key) => delete base[key]);
      return base;
    }

    const posterRef = asset?.posterSha256 ? generateImageAssetRef(asset.posterSha256) : '';
    if (posterRef && (asset.posterRenderUrl || asset.posterAssetUrl)) {
      data.imageMap[posterRef] = asset.posterRenderUrl || asset.posterAssetUrl;
    }
    Object.assign(base, {
      videoRef: assetRef,
      videoUrl: asset.assetUrl,
      assetRef,
      assetUrl: asset.assetUrl,
      imageRef: posterRef,
      imageHash: posterRef,
      imageUrl: asset.posterAssetUrl || '',
      posterRef,
      posterUrl: asset.posterAssetUrl || '',
      duration: Math.max(Number(asset?.duration) || 0, 0),
      autoplay: currentPaint?.autoplay === true,
      loop: currentPaint?.loop === true,
      muted: currentPaint?.muted === true,
    });
    delete base.imageAdjustments;
    return base;
  }

  function insertMediaNodeFromAsset({
    assetUrl,
    renderUrl,
    sha256,
    mediaType = 'IMAGE',
    mediaName = '',
    naturalWidth,
    naturalHeight,
    duration = 0,
    posterAssetUrl = '',
    posterRenderUrl = '',
    posterSha256 = '',
    worldX,
    worldY,
    worldRect,
  }) {
    const page = currentPage();
    if (!page?.id) {
      return null;
    }
    const baseW = Math.max(Number(naturalWidth) || 200, 1);
    const baseH = Math.max(Number(naturalHeight) || 200, 1);
    // Figma places media at its original pixel dimensions on a click. A drag
    // still owns the explicit rectangle supplied below.
    const defaultWidth = roundMetric(baseW);
    const defaultHeight = roundMetric(baseH);

    const center = (typeof worldX === 'number' && typeof worldY === 'number' && Number.isFinite(worldX) && Number.isFinite(worldY))
      ? { x: worldX, y: worldY }
      : viewerCanvasCenterWorldPoint().worldX !== undefined
        ? { x: viewerCanvasCenterWorldPoint().worldX, y: viewerCanvasCenterWorldPoint().worldY }
        : { x: 0, y: 0 };
    const explicitRect = worldRect && Number.isFinite(Number(worldRect.x)) && Number.isFinite(Number(worldRect.y))
      && Number.isFinite(Number(worldRect.width)) && Number.isFinite(Number(worldRect.height))
      ? worldRect
      : null;
    const width = roundMetric(Math.max(Number(explicitRect?.width) || defaultWidth, 1));
    const height = roundMetric(Math.max(Number(explicitRect?.height) || defaultHeight, 1));
    const nodeX = explicitRect ? roundMetric(explicitRect.x) : roundMetric(center.x - width / 2);
    const nodeY = explicitRect ? roundMetric(explicitRect.y) : roundMetric(center.y - height / 2);

    const parentId = page.id;
    const siblingIds = (childrenById.get(parentId) || []).slice();
    const insertIndex = siblingIds.length;

    const nodeId = generateLocalImageNodeId();
    const imagePaint = mediaPaintFromAsset({
      assetUrl,
      renderUrl,
      sha256,
      mediaType,
      mediaName,
      naturalWidth: baseW,
      naturalHeight: baseH,
      duration,
      posterAssetUrl,
      posterRenderUrl,
      posterSha256,
    });
    const node = {
      id: nodeId,
      name: nextDocumentNodeName(mediaType === 'VIDEO' ? 'Video' : 'Image'),
      type: 'RECTANGLE',
      pageId: parentId,
      parentId,
      index: insertIndex,
      parentPosition: `idx:${String(insertIndex).padStart(8, '0')}`,
      visible: true,
      locked: false,
      opacity: 1,
      x: nodeX,
      y: nodeY,
      width,
      height,
      rotation: 0,
      cornerRadius: 0,
      cornerRadii: null,
      fills: [imagePaint],
      strokes: [],
      strokeWeight: 0,
      strokeAlign: 'INSIDE',
      effects: [],
    };

    // Insertion and its sibling order are one structural user action. Each
    // syncNodeRecord would otherwise capture an intermediate undo snapshot.
    pushLocalHistorySnapshot(mediaType === 'VIDEO' ? 'insert video' : 'insert image', { historyDomain: 'layers-structure' });
    withLocalHistorySuppressed(() => {
      syncNodeRecord(nodeId, node);
      addNodeToPageIndex(node);
      siblingIds.push(nodeId);
      childrenById.set(parentId, siblingIds);
      childrenById.set(nodeId, []);
      normalizeSiblingOrder(parentId);
    });
    structuralMutationFinalize(nodeId, { expandId: parentId });
    return nodeId;
  }

  const insertImageNodeFromAsset = insertMediaNodeFromAsset;

  async function prepareMediaAsset(blob, options = {}) {
    // Capture transport and destination before video metadata or any upload.
    // Optional guards preserve existing callers while scoped toolbar commands
    // can retire every following request, hint and publication.
    const operation = { ...options,
      documentId: options.documentId ?? viewerContext?.documentId ?? null,
      apiFetch: typeof window !== 'undefined' ? window.FigmaViewerApi?.apiFetch : null,
    };
    if (!operationCurrent(operation)) return null;
    if (!blob) {
      return null;
    }
    if (isViewerReadOnlyForUpload()) {
      flashToolHint('Read-only mode', 2000);
      return null;
    }
    const mediaType = mediaKindForBlob(blob);
    if (!mediaType) {
      flashToolHint('Choose a PNG, JPEG, WebP, GIF, SVG, MP4, MOV, or WebM file', 2400);
      return null;
    }
    const maxBytes = mediaType === 'VIDEO' ? PASTE_VIDEO_MAX_BYTES : PASTE_IMAGE_MAX_BYTES;
    if (Number.isFinite(blob.size) && blob.size > maxBytes) {
      flashToolHint(mediaType === 'VIDEO' ? 'Video too large (max 300MB)' : 'Image too large (max 10MB)', 2400);
      return null;
    }
    const label = mediaType === 'VIDEO' ? 'video' : 'image';
    flashToolHint(`Uploading ${label}…`, 30000);
    try {
      const videoMetadata = mediaType === 'VIDEO'
        ? await loadVideoMetadataAndPoster(blob, operation)
        : null;
      assertOperation(operation);
      const uploaded = await uploadDocumentAsset(blob, operation);
      assertOperation(operation);
      const dims = mediaType === 'VIDEO'
        ? videoMetadata
        : await loadImageNaturalSize(uploaded.renderUrl);
      assertOperation(operation);
      let poster = null;
      if (mediaType === 'VIDEO' && videoMetadata?.posterBlob) {
        try {
          const posterFile = typeof File === 'function'
            ? new File([videoMetadata.posterBlob], `${defaultMediaFilename(blob, mediaType)}-poster.png`, { type: 'image/png' })
            : videoMetadata.posterBlob;
          poster = await uploadDocumentAsset(posterFile, operation);
        } catch (_) {
          poster = null;
        }
      }
      assertOperation(operation);
      return {
        ...uploaded,
        mediaType,
        mediaName: defaultMediaFilename(blob, mediaType),
        naturalWidth: dims.width,
        naturalHeight: dims.height,
        duration: Number(dims.duration) || 0,
        posterAssetUrl: poster?.assetUrl || '',
        posterRenderUrl: poster?.renderUrl || '',
        posterSha256: poster?.sha256 || '',
      };
    } catch (error) {
      if (!operationCurrent(operation)) return null;
      if (error?.status === 413) {
        flashToolHint(mediaType === 'VIDEO' ? 'Video too large (max 300MB)' : 'Image too large (max 10MB)', 2400);
      } else if (error?.status === 400 && error?.message) {
        flashToolHint(error.message, 2400);
      } else {
        flashToolHint(`Couldn't upload ${label}`, 2400);
      }
      return null;
    }
  }

  async function prepareImageAsset(blob, options = {}) {
    if (!operationCurrent(options)) return null;
    if (mediaKindForBlob(blob) !== 'IMAGE') {
      flashToolHint('Choose an image file', 2000);
      return null;
    }
    return prepareMediaAsset(blob, options);
  }

  async function uploadMediaAsset(blob, options = {}) {
    const asset = await prepareMediaAsset(blob, options);
    if (!asset || !operationCurrent(options)) {
      return null;
    }
    if (options.deferInsert === true) {
      return asset;
    }
    try {
      const insertedId = insertMediaNodeFromAsset({
        ...asset,
        worldX: options.worldX,
        worldY: options.worldY,
      });
      if (!insertedId) {
        flashToolHint(`Couldn't upload ${asset.mediaType === 'VIDEO' ? 'video' : 'image'}`, 2400);
        return null;
      }
      flashToolHint(asset.mediaType === 'VIDEO' ? 'Video added' : 'Image added', 1800);
      return { ...asset, nodeId: insertedId };
    } catch (error) {
      flashToolHint(`Couldn't upload ${asset.mediaType === 'VIDEO' ? 'video' : 'image'}`, 2400);
      return null;
    }
  }

  const uploadImageAsset = uploadMediaAsset;

  function viewerExtractFirstClipboardImage(clipboardData) {
    if (!clipboardData) return null;
    const items = clipboardData.items;
    if (items && items.length) {
      for (const item of items) {
        if (item && item.kind === 'file' && typeof item.type === 'string' && /^(?:image|video)\//i.test(item.type)) {
          const file = item.getAsFile?.();
          if (file) return file;
        }
      }
    }
    const files = clipboardData.files;
    if (files && files.length) {
      for (const file of files) {
        if (file && /^(?:image|video)\//i.test(file.type || '')) {
          return file;
        }
      }
    }
    return null;
  }

  function viewerExtractFirstDropImage(dataTransfer) {
    if (!dataTransfer) return null;
    const files = dataTransfer.files;
    if (!files || !files.length) return null;
    for (const file of files) {
      if (file && /^(?:image|video)\//i.test(file.type || '')) {
        return file;
      }
    }
    return null;
  }

  function viewerPasteEventTargetsTextInput(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = String(target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  return {
    isViewerReadOnlyForUpload,
    uploadImageAsset,
    uploadMediaAsset,
    prepareImageAsset,
    prepareMediaAsset,
    viewerExtractFirstClipboardImage,
    viewerExtractFirstDropImage,
    viewerPasteEventTargetsTextInput,
    insertImageNodeFromAsset,
    insertMediaNodeFromAsset,
    mediaPaintFromAsset,
    mediaKindForBlob,
    generateImageAssetRef,
    generateLocalImageNodeId,
  };
}
