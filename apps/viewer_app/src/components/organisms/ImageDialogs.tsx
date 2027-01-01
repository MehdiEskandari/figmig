import { useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { DialogSurface } from '@figmig/ui';
import { imageDialogStore as store } from '../../features/image-dialog/store';
import { ImagePromptForm } from '../molecules/ImagePromptForm';
import { ImageVectorForm } from '../molecules/ImageVectorForm';
const visible = (element: HTMLElement | null | undefined): element is HTMLElement => !!element?.isConnected
  && !element.closest('[hidden],[inert]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
export function ImageDialogs() {
  const state = useStore(store), { dialog, focus } = state;
  useLayoutEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() => {
      if (store.getState().canApplyFocus(focus.id)) {
        const target = focus.target === 'prompt' ? document.querySelector<HTMLTextAreaElement>('[data-image-toolbar-prompt-input]')
          : [store.getState().returnFocus(), document.querySelector<HTMLElement>('[data-image-toolbar-action="edit-prompt"]'), document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')].find(visible);
        if (visible(target)) { target.focus({ preventScroll: true }); if (focus.target === 'prompt' && target instanceof HTMLTextAreaElement) target.setSelectionRange(target.value.length, target.value.length); }
      }
      store.getState().consumeFocus(focus.id);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  return <div className="image-tools-modal-root" id="image-tools-modal-root" data-editor-image-dialog="react" hidden={!dialog}>
    {dialog && <div className="image-tools-dialog-backdrop" data-image-toolbar-dialog-backdrop="true" onClick={event => { if (event.target === event.currentTarget) store.getState().close(); }}>
      <DialogSurface key={dialog.id} className={`image-tools-dialog image-tools-dialog--${dialog.kind === 'vectorize' ? 'vectorize' : 'prompt'}`} aria-labelledby="image-tools-dialog-title" aria-busy={state.busy}
        initialFocus={dialog.kind === 'vectorize' ? 'input[name="image-vector-mode"]:checked' : '[data-image-toolbar-prompt-input]'} onDismiss={() => store.getState().close()}>
        <header className="image-tools-dialog-header"><span className="image-tools-dialog-spark" aria-hidden="true">{dialog.kind === 'vectorize' ? '⌁' : '✦'}</span>
          <div><h2 id="image-tools-dialog-title">{dialog.kind === 'vectorize' ? 'Vectorize image' : 'Edit image with prompt'}</h2><p>{dialog.kind === 'vectorize' ? 'Convert the selected raster fill into editable painted vector paths.' : 'Describe a visual adjustment. The result is written back to the selected image fill.'}</p></div>
          <button className="image-tools-dialog-close" type="button" aria-label="Close" data-image-toolbar-dialog-close="true" onClick={() => store.getState().close()}>×</button>
        </header>
        {dialog.kind === 'vectorize'
          ? <ImageVectorForm mode={state.vectorMode} colorCount={state.colorCount} threshold={state.threshold} busy={state.busy} onMode={value => store.getState().setVectorMode(value)} onColors={value => store.getState().setColorCount(value)} onThreshold={value => store.getState().setThreshold(value)} onSubmit={() => { void store.getState().submit(); }} />
          : <ImagePromptForm prompt={state.prompt} busy={state.busy} onPrompt={value => store.getState().setPrompt(value)} onSuggestion={value => store.getState().setPrompt(value, { focus: true })} onSubmit={() => { void store.getState().submit(); }} />}
        {state.error && <p role="alert">{state.error}</p>}
      </DialogSurface>
    </div>}
  </div>;
}
