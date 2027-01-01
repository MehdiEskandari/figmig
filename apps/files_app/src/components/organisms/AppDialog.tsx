import { useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface, Input } from '@figmig/ui';
import { dialogStore } from '../../features/dialogs/dialog-store';
import { DialogCloseIcon } from '../atoms/DialogCloseIcon';
import { MultilineText } from '../atoms/MultilineText';

export function AppDialog({ submit, dismiss }: { submit(): boolean; dismiss(): void }) {
  const model = useStore(dialogStore, (s) => s.model);
  const draft = useStore(dialogStore, (s) => s.draft);
  const error = useStore(dialogStore, (s) => s.error);
  const input = useRef<HTMLInputElement>(null);
  if (!model) return null;
  const alert = model.kind === 'alert'; const prompt = model.kind === 'prompt';
  const prefix = alert ? 'files-app-alert' : 'files-app-dialog';
  const initialFocus = prompt ? '#files-app-dialog-input' : alert ? '.files-app-alert-button'
    : model.initialFocus === 'cancel' ? '.files-app-dialog-button--secondary' : '[data-app-dialog-confirm]';
  const confirm = () => { if (!submit()) input.current?.focus({ preventScroll: true }); };
  return <div className="files-profile-modal-layer" data-renderer="react">
    <div className={`${prefix}-layer`} role="presentation" data-close-app-alert={alert ? '' : undefined} data-app-dialog-cancel={alert ? undefined : ''}
      onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
      <DialogSurface key={model.id} as={prompt ? 'form' : 'section'} className={`${prefix}-modal`} role={alert ? 'alertdialog' : 'dialog'}
        aria-labelledby={`${prefix}-title`} aria-describedby={`${prefix}-copy`} data-app-prompt-form={prompt ? '' : undefined}
        initialFocus={initialFocus} selectInitialInput={prompt} onDismiss={dismiss} onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); confirm(); }}>
        <header className={`${prefix}-head`}><h2 id={`${prefix}-title`}>{model.title}</h2>
          <Button className={`${prefix}-close`} aria-label="Close" data-close-app-alert={alert ? '' : undefined} data-app-dialog-cancel={alert ? undefined : ''} onClick={dismiss}><DialogCloseIcon alert={alert} /></Button>
        </header>
        <div className={`${prefix}-body`} id={`${prefix}-copy`}>
          {prompt ? <>
            <label className="files-app-dialog-label" htmlFor="files-app-dialog-input"><MultilineText value={model.inputLabel} /></label>
            <Input ref={input} id="files-app-dialog-input" className="files-app-dialog-input" type="text" value={draft} onChange={(event) => dialogStore.getState().setDraft(event.currentTarget.value)} autoComplete="off" aria-describedby="files-app-dialog-input-error" aria-invalid={error ? 'true' : undefined} />
            <p className="files-app-dialog-error" id="files-app-dialog-input-error" role="alert" aria-live="assertive" data-app-prompt-error="" hidden={!error}>{error}</p>
          </> : alert ? model.message : <MultilineText value={model.message} />}
        </div>
        <footer className={`${prefix}-actions`}>
          {!alert && <Button className="files-app-dialog-button files-app-dialog-button--secondary" data-app-dialog-cancel="" onClick={dismiss}>{model.cancelLabel}</Button>}
          <Button className={alert ? 'files-app-alert-button' : `files-app-dialog-button files-app-dialog-button--${model.kind === 'confirm' ? model.tone : 'primary'}`}
            type={prompt ? 'submit' : 'button'} data-close-app-alert={alert ? '' : undefined} data-app-dialog-confirm={alert ? undefined : ''} onClick={prompt ? undefined : confirm}>{alert ? model.actionLabel : model.confirmLabel}</Button>
        </footer>
      </DialogSurface>
    </div>
  </div>;
}
