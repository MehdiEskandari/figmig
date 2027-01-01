import {
  parseViewerClipboardPayloadHtml,
  parseViewerClipboardPayloadText,
  viewerClipboardPayloadHtml,
} from './clipboard-payload.js';

export function createClipboardTextController({
  navigatorApi = typeof navigator !== 'undefined' ? navigator : null,
  ownerDocument = typeof document !== 'undefined' ? document : null,
  ClipboardItemClass = typeof ClipboardItem === 'undefined' ? null : ClipboardItem,
  BlobClass = typeof Blob === 'undefined' ? null : Blob,
  clipboardKey = '_figma_clipboard',
}) {
  async function copyTextToClipboard(text, { isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    if (navigatorApi?.clipboard?.writeText) {
      try {
        await navigatorApi.clipboard.writeText(text);
        return isCurrent();
      } catch (error) {
        // Fall back to legacy copy flow below.
      }
    }
    if (!isCurrent()) return false;
    const textarea = ownerDocument?.createElement?.('textarea');
    if (!textarea) {
      return false;
    }
    textarea.value = text;
    textarea.setAttribute('readonly', 'readonly');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    ownerDocument.body.appendChild(textarea);
    textarea.select();
    let copied = false;
    try {
      copied = ownerDocument.execCommand('copy');
    } catch (error) {
      copied = false;
    }
    textarea.remove();
    return copied;
  }

  async function readTextFromClipboard() {
    if (!navigatorApi?.clipboard?.readText) {
      return null;
    }
    try {
      return String(await navigatorApi.clipboard.readText());
    } catch (error) {
      return null;
    }
  }

  async function readViewerClipboardPayload() {
    if (navigatorApi?.clipboard?.read) {
      try {
        const items = await navigatorApi.clipboard.read();
        for (const mimeType of ['text/html', 'text/plain']) {
          for (const item of items || []) {
            if (!Array.from(item?.types || []).includes(mimeType) || !item?.getType) continue;
            const blob = await item.getType(mimeType);
            const raw = typeof blob?.text === 'function' ? await blob.text() : '';
            const payload = mimeType === 'text/html'
              ? parseViewerClipboardPayloadHtml(raw, clipboardKey)
              : parseViewerClipboardPayloadText(raw, clipboardKey);
            if (payload) return { available: true, payload };
          }
        }
        return { available: true, payload: null };
      } catch (_) {
        return { available: false, payload: null };
      }
    }
    const rawText = await readTextFromClipboard();
    return {
      available: rawText !== null,
      payload: rawText === null
        ? null
        : parseViewerClipboardPayloadText(rawText, clipboardKey),
    };
  }

  async function copyViewerClipboardPayload(payload, { isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    const text = JSON.stringify(payload);
    const html = viewerClipboardPayloadHtml(payload, clipboardKey);
    if (
      html
      && navigatorApi?.clipboard?.write
      && ClipboardItemClass
      && BlobClass
    ) {
      try {
        await navigatorApi.clipboard.write([
          new ClipboardItemClass({
            'text/html': new BlobClass([html], { type: 'text/html' }),
            'text/plain': new BlobClass([text], { type: 'text/plain' }),
          }),
        ]);
        return isCurrent();
      } catch (_) {
        // Fall through to the plain-text compatibility path.
      }
    }
    if (!isCurrent()) return false;
    return copyTextToClipboard(text, { isCurrent });
  }

  return {
    copyTextToClipboard,
    copyViewerClipboardPayload,
    readViewerClipboardPayload,
    readTextFromClipboard,
  };
}
