import { createFileCreationStore } from './store';
import { uploadFileWithProgress, formatImportElapsed } from './upload';
import type { FileCreationHost } from './types';
import { toastStore, type ToastRequest } from '../feedback/toast-store';
import { fileMetadataStore } from '../file-metadata/controller';
type Host = Omit<FileCreationHost, 'upload' | 'progress'>;
let host: Host | null = null, importToast: ToastRequest | null = null;
export const fileCreationStore = createFileCreationStore({
  scope: () => host?.scope() || { identity: '', workspaceId: '', route: '', view: '', role: '', workspaceName: '' }, converterBase: () => host?.converterBase() || '',
  request: (url, init) => { if (!host) throw new Error('Files are not ready'); return host.request(url, init); }, upload: uploadFileWithProgress,
  token: refresh => host?.token(refresh) || Promise.resolve(null), expired: () => host?.expired(), ensureAssetSession: () => host?.ensureAssetSession() || Promise.resolve(),
  createWorkspace: () => host?.createWorkspace() || Promise.resolve(null), cancelWorkspace: () => host?.cancelWorkspace(),
  gate: (...args) => host?.gate(...args), created: document => { fileMetadataStore.getState().invalidateReads(); host?.created(document); }, notify: message => host?.notify(message),
  progress(model, cancel) {
    if (!model) { if (toastStore.getState().model === importToast) toastStore.getState().dismiss(); importToast = null; return; }
    const message = model.stage === 'processing' ? `Processing ${model.name} · ${formatImportElapsed(model.elapsedMs)}` : `${model.stage === 'uploading' ? 'Uploading' : model.stage === 'finalizing' ? 'Finalizing' : 'Creating file'} ${model.name}${model.percent === null ? '' : ` · ${model.percent}%`}`;
    importToast = { message, variant: 'progress', sticky: true, spinner: true, onCancel: cancel }; toastStore.getState().show(importToast);
  },
});
export function connectFileCreation(next: Host) { host = next; }
