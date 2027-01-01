import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SettingsForm } from '../components/organisms/SettingsForm';
import { createSettingsFormStore } from '../features/settings/form-store';
import type { SettingsFormHost, SettingsFormModel } from '../features/settings/form-types';

let host: SettingsFormHost | null = null;
let root: Root | null = null;
let lifecycle = 0;
const store = createSettingsFormStore({
  request: (url, init) => { if (!host) throw new Error('Settings are not ready. Reopen Settings.'); return host.request(url, init); },
  identity: () => host?.identity() || '',
  commit: result => host?.commit(result),
  dismissed: (kind, reason) => {
    // Retire React isolation before the existing parent shell restores focus.
    const ticket = ++lifecycle;
    queueMicrotask(() => {
      if (ticket !== lifecycle || store.getState().model) return;
      flushSync(render); host?.dismissed(kind, reason); host?.modalChanged();
    });
  },
  external: action => host?.external(action), modalChanged: () => host?.modalChanged(),
});
function render() { root?.render(<SettingsForm store={store} dismiss={() => { closeSettingsForm(); }} external={action => host?.external(action)} />); }
export function connectSettingsForm(next: SettingsFormHost) { host = next; }
export function mountSettingsForm(element: HTMLElement) { root = createRoot(element); flushSync(render); }
export function showSettingsForm(model: SettingsFormModel) { lifecycle++; flushSync(() => store.getState().open(model)); host?.modalChanged(); }
export function closeSettingsForm({ force = false, reason = 'close' }: { force?: boolean; reason?: 'close' | 'saved' | 'identity' } = {}) {
  let closed = false; flushSync(() => { closed = store.getState().close(force, reason); }); return closed;
}
export function isSettingsFormOpen() { return !!store.getState().model; }
