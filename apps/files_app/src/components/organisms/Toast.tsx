import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { toastStore } from '../../features/feedback/toast-store';

export function Toast() {
  const model = useStore(toastStore, (s) => s.model);
  return <div className="files-toast" id="files-toast" hidden={!model} aria-live="polite" data-renderer="react">
    {model?.variant === 'progress' ? <div className="files-toast-content">
      {model.spinner && <span className="files-toast-spinner" aria-hidden="true" />}
      <span className="files-toast-text">{model.message}</span>
      {model.onCancel && <Button className="files-toast-cancel" aria-label="Cancel import" onClick={() => toastStore.getState().cancel()}>Cancel</Button>}
    </div> : model?.message}
  </div>;
}
