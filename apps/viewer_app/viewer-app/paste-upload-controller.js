import {
  parseViewerClipboardPayloadHtml,
  parseViewerClipboardPayloadText,
} from './clipboard-payload.js';

export { parseViewerClipboardPayloadText } from './clipboard-payload.js';

export function createPasteUploadController({
  windowLike = typeof window === 'undefined' ? null : window,
  el,
  state,
  flashToolHint,
  pasteClipboardPayload,
  isViewerReadOnlyForUpload,
  viewerPasteEventTargetsTextInput,
  viewerExtractFirstClipboardImage,
  viewerExtractFirstDropImage,
  uploadImageAsset,
  scenePointFromClient,
  VIEWER_CLIPBOARD_KEY,
}) {
  const cleanups = [];

  function parseClipboardPayloadText(rawText) {
    return parseViewerClipboardPayloadText(rawText, VIEWER_CLIPBOARD_KEY);
  }

  function readClipboardData(event, mimeType) {
    try {
      return event.clipboardData?.getData?.(mimeType) || '';
    } catch (_) {
      return '';
    }
  }

  function handlePaste(event) {
    // Don't intercept paste targeting form controls / contentEditable.
    if (viewerPasteEventTargetsTextInput?.(event.target)) {
      return;
    }
    if (state.vectorEditNodeId) {
      event.preventDefault();
      flashToolHint('Paste is disabled while editing vector points.', 1400);
      return;
    }

    const clipboardHtml = readClipboardData(event, 'text/html');
    const clipboardText = readClipboardData(event, 'text/plain');
    const payload = parseViewerClipboardPayloadHtml(clipboardHtml, VIEWER_CLIPBOARD_KEY)
      || parseClipboardPayloadText(clipboardText);
    if (payload) {
      event.preventDefault();
      if (isViewerReadOnlyForUpload()) {
        flashToolHint('Read-only mode', 2000);
        return;
      }
      const result = pasteClipboardPayload(payload);
      if (!result?.ok) {
        flashToolHint('Nothing to paste', 1400);
        return;
      }
      const label = result.count === 1 ? 'layer' : 'layers';
      flashToolHint(`Pasted ${result.count} ${label}`, 1400);
      return;
    }

    const blob = viewerExtractFirstClipboardImage?.(event.clipboardData);
    if (!blob) return;
    if (isViewerReadOnlyForUpload()) {
      event.preventDefault();
      flashToolHint('Read-only mode', 2000);
      return;
    }
    event.preventDefault();
    void uploadImageAsset?.(blob);
  }

  function handleSceneDragOver(event) {
    const dt = event.dataTransfer;
    if (!dt) return;
    const hasFile = (dt.types && Array.from(dt.types).includes('Files'))
      || (dt.items && Array.from(dt.items).some((item) => item && item.kind === 'file'));
    if (!hasFile) return;
    event.preventDefault();
    if (dt.dropEffect !== 'copy') dt.dropEffect = 'copy';
  }

  function handleSceneDrop(event) {
    const dt = event.dataTransfer;
    if (!dt || !dt.files || !dt.files.length) return;
    const hasAnyMedia = Array.from(dt.files).some((file) => file && /^(?:image|video)\//i.test(file.type || ''));
    const hasAnyFile = dt.files.length > 0;
    if (!hasAnyFile) return;
    event.preventDefault();
    if (isViewerReadOnlyForUpload()) {
      flashToolHint('Read-only mode', 2000);
      return;
    }
    if (!hasAnyMedia) {
      flashToolHint('Only images and videos can be dropped here', 2000);
      return;
    }
    const blob = viewerExtractFirstDropImage?.(dt);
    if (!blob) {
      flashToolHint('Only images and videos can be dropped here', 2000);
      return;
    }
    const point = scenePointFromClient(event.clientX, event.clientY);
    void uploadImageAsset?.(blob, { worldX: point.worldX, worldY: point.worldY });
  }

  function attach() {
    if (!windowLike) return { detach: () => {} };
    const onPaste = handlePaste;
    windowLike.addEventListener('paste', onPaste);
    cleanups.push(() => windowLike.removeEventListener('paste', onPaste));

    if (el?.sceneStage) {
      const onDragOver = handleSceneDragOver;
      const onDrop = handleSceneDrop;
      el.sceneStage.addEventListener('dragover', onDragOver);
      el.sceneStage.addEventListener('drop', onDrop);
      cleanups.push(() => {
        el.sceneStage.removeEventListener('dragover', onDragOver);
        el.sceneStage.removeEventListener('drop', onDrop);
      });
    }

    return { detach };
  }

  function detach() {
    while (cleanups.length) {
      const cleanup = cleanups.shift();
      try {
        cleanup();
      } catch (_) {
      }
    }
  }

  return {
    attach,
    detach,
    parseClipboardPayloadText,
    handlePaste,
    handleSceneDragOver,
    handleSceneDrop,
  };
}
