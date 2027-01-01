import type { ReactNode } from 'react';
import { Button, DialogSurface } from '@figmig/ui';
import type { SettingsFormKind } from '../../features/settings/form-types';

export function SettingsFormTemplate({ kind, title, busy, focus, graphic, children, actions, dismiss, submit }: {
  kind: SettingsFormKind; title: string; busy: boolean; focus: string; graphic?: ReactNode;
  children: ReactNode; actions: ReactNode; dismiss(): void; submit(): void;
}) {
  return <div className="files-settings-subdialog-layer" data-renderer="react" data-settings-subdialog-backdrop="" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface as="form" className={`files-settings-subdialog files-settings-subdialog--${kind}`} aria-labelledby="files-settings-subdialog-title" aria-busy={busy} initialFocus={focus} onDismiss={dismiss} onSubmit={event => { event.preventDefault(); submit(); }}>
      {graphic}
      <header className="files-settings-subdialog-head"><h2 id="files-settings-subdialog-title">{title}</h2>
        <Button className="files-settings-subdialog-close" aria-label="Close" aria-disabled={busy} data-close-settings-subdialog="" onClick={dismiss}>
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path fill="currentColor" d="M7.146 7.146a.5.5 0 0 1 .708 0L12 11.293l4.146-4.147a.5.5 0 0 1 .708.708L12.707 12l4.147 4.146a.5.5 0 0 1-.708.708L12 12.707l-4.146 4.147a.5.5 0 0 1-.708-.708L11.293 12 7.146 7.854a.5.5 0 0 1 0-.708" /></svg>
        </Button>
      </header>
      <div className="files-settings-subdialog-body">{children}</div>
      <footer className="files-settings-subdialog-actions">{actions}</footer>
    </DialogSurface>
  </div>;
}
