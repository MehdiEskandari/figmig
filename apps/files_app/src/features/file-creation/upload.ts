import type { UploadOptions, UploadResponse } from './types';
export function formatImportElapsed(elapsedMs: number) {
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000)), minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s elapsed` : `${seconds}s elapsed`;
}
export function uploadFileWithProgress(url: string, form: FormData, options: Partial<UploadOptions> = {}, createXHR = () => new XMLHttpRequest()): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const xhr = createXHR(); let settled = false;
    const cancel = () => new DOMException('Import cancelled.', 'AbortError');
    const abort = () => xhr.abort();
    function finish(callback: () => void) { if (settled) return; settled = true; options.signal?.removeEventListener('abort', abort); callback(); }
    if (options.signal?.aborted) { reject(cancel()); return; }
    xhr.open('POST', url, true); xhr.responseType = 'text';
    if (options.accessToken) xhr.setRequestHeader('Authorization', `Bearer ${options.accessToken}`);
    xhr.upload.onprogress = event => { if (!settled && !options.signal?.aborted && event.lengthComputable && event.total > 0) options.onProgress?.(event.loaded / event.total * 100); };
    xhr.upload.onload = () => { if (!settled && !options.signal?.aborted) options.onUploadComplete?.(); };
    xhr.onload = () => finish(() => { const text = xhr.responseText || ''; resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, text: async () => text, json: async () => JSON.parse(text || '{}') }); });
    xhr.onerror = () => finish(() => reject(new Error('Network error')));
    xhr.onabort = () => finish(() => reject(cancel()));
    options.signal?.addEventListener('abort', abort, { once: true });
    try { xhr.send(form); } catch (error) { finish(() => reject(error)); }
  });
}
