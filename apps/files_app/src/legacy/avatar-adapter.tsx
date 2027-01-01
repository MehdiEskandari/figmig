import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { AvatarEditor } from '../components/organisms/AvatarEditor';
import { createAvatarStore, type AvatarHost } from '../features/settings/avatar-store';
import { exportAvatar, pickAvatarFile, readAvatarFile } from '../features/settings/avatar-image';
import { uploadAvatar } from '../features/settings/avatar-api';

type Host = Pick<AvatarHost, 'identity' | 'available' | 'opened' | 'commit' | 'dismissed' | 'error'> & { request(url: string, init: RequestInit): Promise<Response>; modalChanged(): void };
let host: Host | null = null;
let root: Root | null = null;
let opener: HTMLElement | null = null;
let lifecycle = 0;
const store = createAvatarStore({
  identity: () => host?.identity() || '', available: () => !!opener?.isConnected && !!host?.available(),
  pick: pickAvatarFile, read: readAvatarFile, export: exportAvatar,
  upload: (file, signal) => uploadAvatar((url, init) => { if (!host) throw new Error('Reopen Settings to upload your avatar.'); return host.request(url, init); }, file, signal),
  opened: () => host?.opened(), commit: profile => host?.commit(profile), error: message => host?.error(message),
  dismissed: reason => {
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().phase !== 'idle') return;
      flushSync(render); host?.dismissed(reason); host?.modalChanged();
      if (reason !== 'identity' && opener?.isConnected) opener.focus({ preventScroll: true });
      opener = null;
    });
  },
});
function render() { root?.render(<AvatarEditor store={store} dismiss={() => { closeAvatarEditor(); }} />); }
export function mountAvatarEditor(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function connectAvatarEditor(next: Host) { host = next; }
export function showAvatarEditor(trigger: HTMLElement) {
  if (store.getState().phase !== 'idle') return;
  lifecycle++; opener = trigger; void store.getState().open();
}
export function closeAvatarEditor(force = false) { let closed = false; flushSync(() => { closed = store.getState().close(force); }); return closed; }
export function isAvatarEditorOpen() { return store.getState().phase === 'editing'; }
