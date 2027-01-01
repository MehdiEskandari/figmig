import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { AppDialog } from '../components/organisms/AppDialog';
import { Toast } from '../components/organisms/Toast';
import { dialogStore, type DialogRequest, type DialogResult } from '../features/dialogs/dialog-store';
import { toastStore, type ToastRequest } from '../features/feedback/toast-store';

// This temporary synchronous seam lets legacy callers measure/focus only after
// React has mounted or retired its modal, including the background inert state.
export function showDialog(request: DialogRequest) {
  let result!: Promise<DialogResult>;
  flushSync(() => { result = dialogStore.getState().show(request); });
  return result;
}
export function dismissDialog(kind?: DialogRequest['kind']) { flushSync(() => dialogStore.getState().dismiss(kind)); }
export function isDialogOpen() { return dialogStore.getState().model !== null; }
function submitDialog() { let accepted = false; flushSync(() => { accepted = dialogStore.getState().submit(); }); return accepted; }
export function showToast(request: ToastRequest) { flushSync(() => toastStore.getState().show(request)); }
export function mountFeedback(dialogHost: HTMLElement, toastHost: HTMLElement) {
  const dialogRoot = createRoot(dialogHost); const toastRoot = createRoot(toastHost);
  flushSync(() => { dialogRoot.render(<AppDialog submit={submitDialog} dismiss={() => dismissDialog()} />); toastRoot.render(<Toast />); });
}
