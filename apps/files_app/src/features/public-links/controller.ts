import { fileMetadataStore } from '../file-metadata/controller';
import { copyText } from '../../platform/clipboard';
import { createPublicLinksStore } from './store';
import type { PublicLinksHost } from './types';
type Host = Omit<PublicLinksHost, 'origin' | 'copy' | 'reserve'>;
let host: Host | null = null;
export const publicLinksStore = createPublicLinksStore({
  origin: window.location.origin,
  scope: () => host?.scope() || { identity: '', workspaceId: '', view: '', enabled: false },
  file: id => host?.file(id) || null,
  request: (url, init) => { if (!host) throw new Error('Files are not ready'); return host.request(url, init); },
  reserve: (ids, options) => fileMetadataStore.getState().reserve(ids, options), copy: copyText,
  confirm: (file, opener) => host?.confirm(file, opener) || Promise.resolve(false), cancelConfirm: () => host?.cancelConfirm(),
  restoreFocus: (id, opener) => host?.restoreFocus(id, opener), notify: message => host?.notify(message),
});
export function connectPublicLinks(next: Host) { host = next; }
