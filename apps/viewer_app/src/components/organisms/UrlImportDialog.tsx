import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { urlImportStore as store } from '../../features/url-import/store';
import { UrlImportField } from '../molecules/UrlImportField';
export function UrlImportDialog() {
  const state = useStore(store), root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.open && state.focus.target === 'input') root.current?.querySelector<HTMLInputElement>('[data-url-import-input]')?.focus({ preventScroll: true });
    else if (!state.open && state.focus.target === 'return') {
      const target = state.returnFocus();
      if (target?.isConnected && !target.closest('[inert]')) target.focus({ preventScroll: true });
    }
  }, [state.focus, state.open]);
  const dismiss = () => state.close({ focusTrigger: true });
  return <div ref={root} className="url-import-modal-root" data-editor-url-import="react" hidden={!state.open}>
    {state.open && <div className="url-import-modal-overlay" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
      <DialogSurface className="url-import-modal-shell" data-url-import-shell="" aria-labelledby="url-import-modal-title" initialFocus="[data-url-import-input]" selectInitialInput onDismiss={dismiss}>
        <div className="url-import-modal-header">
          <div className="url-import-modal-title-block"><h2 className="url-import-modal-title" id="url-import-modal-title">Import a webpage</h2><p className="url-import-modal-copy">Capture DOM, styles, text, and downloadable assets into a new viewer job.</p></div>
          <Button className="url-import-modal-close" data-url-import-action="close" aria-label="Close" onClick={dismiss}><svg width="16" height="16" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.224 7.082a.501.501 0 0 1 .694.693l-.065.078L12.707 12l4.146 4.146.065.078a.5.5 0 0 1-.694.694l-.078-.065L12 12.706l-4.147 4.147a.5.5 0 1 1-.707-.707l4.147-4.147-4.147-4.146-.064-.078a.501.501 0 0 1 .693-.693l.078.064L12 11.293l4.146-4.147z" /></svg></Button>
        </div>
        <form className="url-import-modal-form" data-url-import-form="" noValidate onSubmit={event => { event.preventDefault(); void state.submit(); }}>
          <UrlImportField value={state.url} disabled={state.submitting} invalid={state.tone === 'error'} onChange={state.setUrl} />
          <div className="url-import-modal-status" id="url-import-status" data-tone={state.tone || undefined} role="status" aria-live="polite">{state.status}</div>
          <div className="url-import-modal-actions">
            <Button className="url-import-modal-button" data-url-import-action="cancel" onClick={dismiss}>Cancel</Button>
            <Button className="url-import-modal-button url-import-modal-button--primary" type="submit" disabled={state.submitting}>{state.submitting ? 'Importing…' : 'Proceed'}</Button>
          </div>
        </form>
      </DialogSurface>
    </div>}
  </div>;
}
