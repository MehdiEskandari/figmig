import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, Input } from '@figmig/ui';
import type { createWorkspaceDialogStore } from '../../features/workspace-dialog/store';
export function WorkspaceIdentityForm({ store }: { store: ReturnType<typeof createWorkspaceDialogStore> }) {
  const s = useStore(store), input = useRef<HTMLInputElement>(null), busy = !!s.busy;
  useLayoutEffect(() => { if (s.renaming) input.current?.focus(); }, [s.renaming]);
  return <section aria-label="Workspace name"><h3>Workspace name</h3>{s.renaming ? <form onSubmit={event => { event.preventDefault(); void s.rename(); }} className="workspace-dialog-inline-form" noValidate>
    <Input ref={input} className="project-settings-input" aria-label="Workspace name" value={s.name} readOnly={busy} onChange={event => s.editName(event.target.value)} />
    <Button className="project-settings-button project-settings-button--secondary" aria-disabled={busy} onClick={s.cancelRename}>Cancel rename</Button>
    <Button className="project-settings-button project-settings-button--primary" type="submit" aria-disabled={busy || !s.canManage()}>{s.busy === 'rename' ? 'Saving…' : 'Save name'}</Button>
  </form> : <div className="workspace-dialog-summary"><strong>{s.scope?.name}</strong>{s.canManage() && <Button className="project-settings-button project-settings-button--secondary" aria-disabled={busy} onClick={s.beginRename}>Rename</Button>}</div>}</section>;
}
