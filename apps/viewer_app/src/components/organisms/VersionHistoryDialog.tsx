import { useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { versionHistoryStore as store } from '../../features/version-history/store';
import { VersionHistoryIcon } from '../atoms/VersionHistoryIcon';
export function VersionHistoryDialog() {
  const state = useStore(store);
  const draft = state.dialog, busy = !!draft?.saving || state.snapshot.mutationBusy;
  useLayoutEffect(() => {
    if (!draft && state.focus.sequence && state.focus.target === 'add' && state.snapshot.open) {
      // The inspector is hidden at narrow widths. Restore a visible control
      // after DialogSurface has released background inertness in this root.
      const targets = [
        document.getElementById('version-history-add-trigger'),
        document.getElementById('sidebar-title-menu-trigger'),
        document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]'),
      ];
      const target = targets.find(element => element?.isConnected && !element.closest('[hidden], [inert]')
        && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden');
      target?.focus({ preventScroll: true });
    }
  }, [draft, state.focus]);
  return <div className="version-history-modal" id="version-history-modal-root" data-editor-version-history-dialog="react" hidden={!draft}>
    {draft && <>
    <div className="version-history-modal-backdrop" data-version-history-modal-dismiss onClick={() => store.getState().closeDialog({ focusAdd: true })} />
    <DialogSurface key={draft.generation} as="form" className="version-history-modal-shell" id="version-history-form" aria-labelledby="version-history-modal-title" aria-busy={busy} initialFocus="#version-history-title-input" selectInitialInput onDismiss={() => store.getState().closeDialog({ focusAdd: true })} onSubmit={event => { event.preventDefault(); void store.getState().saveDialog(); }}>
      <div className="version-history-modal-title-row">
        <h2 id="version-history-modal-title">{draft?.mode === 'edit' ? 'Edit version information' : 'Add to version history'}</h2>
        <Button className="version-history-modal-close" id="version-history-modal-close" aria-label="Close" onClick={() => store.getState().closeDialog({ focusAdd: true })}><VersionHistoryIcon name="close" /></Button>
      </div>
      <label className="version-history-field"><span>Version title</span><input id="version-history-title-input" type="text" maxLength={120} placeholder="Title" autoComplete="off" value={draft?.title || ''} onChange={event => store.getState().editDraft('title', event.target.value)} /></label>
      <label className="version-history-field"><span>Version description</span><textarea id="version-history-description-input" rows={3} maxLength={1000} placeholder="Describe what changed" value={draft?.description || ''} onChange={event => store.getState().editDraft('description', event.target.value)} /></label>
      <div className="version-history-modal-actions">
        <Button className="version-history-secondary-button" id="version-history-modal-cancel" onClick={() => store.getState().closeDialog({ focusAdd: true })}>Cancel</Button>
        <Button className="version-history-primary-button" id="version-history-modal-save" type="submit" disabled={busy || !draft?.title.trim()}>Save</Button>
      </div>
    </DialogSurface>
    </>}
  </div>;
}
