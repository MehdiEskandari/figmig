import { useStore } from 'zustand';
import { Button, DialogSurface, Input } from '@figmig/ui';
import { DialogCloseIcon } from '../atoms/DialogCloseIcon';
import type { createWorkspaceLifecycleStore } from '../../features/workspace-lifecycle/store';
export function WorkspaceLifecycleDialog({ store, dismiss }: { store: ReturnType<typeof createWorkspaceLifecycleStore>; dismiss(): void }) {
  const s = useStore(store); if (!s.kind || !s.scope) return null;
  const create = s.kind === 'create', owner = !create && s.scope.role === 'owner';
  return <div className="files-profile-modal-layer" data-renderer="react">
    <div className="files-app-dialog-layer" role="presentation" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
      <DialogSurface as="form" className="files-app-dialog-modal" aria-labelledby="workspace-lifecycle-title" aria-describedby="workspace-lifecycle-copy" aria-busy={s.busy}
        initialFocus={create ? '#workspace-lifecycle-name' : '[data-workspace-lifecycle-cancel]'} onDismiss={dismiss}
        onSubmit={event => { event.preventDefault(); void s.submit(); }}>
        <header className="files-app-dialog-head"><h2 id="workspace-lifecycle-title">{create ? 'Create workspace' : 'Leave team?'}</h2><Button className="files-app-dialog-close" aria-label="Close" onClick={dismiss}><DialogCloseIcon /></Button></header>
        <div className="files-app-dialog-body" id="workspace-lifecycle-copy">
          {create ? <><label className="files-app-dialog-label" htmlFor="workspace-lifecycle-name">Workspace name</label><Input id="workspace-lifecycle-name" className="files-app-dialog-input" autoComplete="off" value={s.draft} readOnly={s.busy} aria-invalid={!!s.error} aria-describedby={s.error ? 'workspace-lifecycle-error' : undefined} onChange={event => s.edit(event.currentTarget.value)} /></>
            : <p>Leave {s.scope.name || 'this team'}? You will lose access to its projects and files.</p>}
          {owner && <p role="status">Transfer ownership before leaving this team.</p>}
          {s.error && <p className="files-app-dialog-error" id="workspace-lifecycle-error" role="alert">{s.error}</p>}
        </div>
        <footer className="files-app-dialog-actions"><Button className="files-app-dialog-button files-app-dialog-button--secondary" data-workspace-lifecycle-cancel="" onClick={dismiss}>Cancel</Button>
          <Button type="submit" className={`files-app-dialog-button files-app-dialog-button--${create ? 'primary' : 'danger'}`} data-workspace-lifecycle-submit="" aria-disabled={s.busy || owner}>{s.busy ? create ? 'Creating…' : 'Leaving…' : create ? 'Create' : 'Leave team'}</Button>
        </footer>
      </DialogSurface>
    </div>
  </div>;
}
