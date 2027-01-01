import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { planLabel } from '../../features/upgrade/store';
import type { createWorkspaceDialogStore } from '../../features/workspace-dialog/store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { WorkspaceMemberRow } from '../molecules/WorkspaceMemberRow';
import { WorkspaceIdentityForm } from '../organisms/WorkspaceIdentityForm';
import { WorkspaceInvitations } from '../organisms/WorkspaceInvitations';
import './workspace-dialog.css';
export function WorkspaceDialog({ store, dismiss, upgrade }: { store: ReturnType<typeof createWorkspaceDialogStore>; dismiss(): void; upgrade(): void }) {
  const s = useStore(store), container = useRef<HTMLDivElement>(null), busy = !!s.busy;
  useLayoutEffect(() => {
    if (s.open && !busy && !s.confirming && !container.current?.contains(document.activeElement)) container.current?.querySelector<HTMLButtonElement>('[data-close-workspace-dialog]')?.focus();
  }, [s.open, busy, s.confirming, s.members]);
  if (!s.open) return null;
  return <div ref={container} className="project-settings-layer workspace-dialog-layer" data-renderer="react" role="presentation" onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className="project-settings-modal workspace-dialog" aria-labelledby="workspace-dialog-title" initialFocus="[data-close-workspace-dialog]" onDismiss={dismiss}>
      <header className="project-settings-head"><h2 id="workspace-dialog-title">Workspace settings</h2><Button className="project-settings-close" data-close-workspace-dialog="" aria-label="Close workspace settings" onClick={dismiss}><BulkActionIcon kind="close" /></Button></header>
      <div className="project-settings-body workspace-dialog-body">
        {s.error && <p className="project-settings-error" role="alert">{s.error}</p>}
        <WorkspaceIdentityForm store={store} />
        <section aria-label="Workspace plan"><h3>Plan</h3><div className="workspace-dialog-summary"><span>{planLabel(s.scope?.plan || '')}</span><Button className="project-settings-button project-settings-button--secondary" aria-disabled={busy} onClick={() => { if (!busy) upgrade(); }}>View plans</Button></div></section>
        <WorkspaceInvitations store={store} />
        <section aria-label="Members"><h3>Members</h3>{s.loading.members && <p role="status">Loading members…</p>}{s.errors.members && <p className="project-settings-error" role="alert">{s.errors.members}</p>}
          {!s.loading.members && s.members === null && <Button className="project-settings-button project-settings-button--secondary" aria-disabled={busy} onClick={() => void s.load('members')}>Reload members</Button>}
          {s.members?.length === 0 && <p>No members yet.</p>}
          {s.members?.map(member => <WorkspaceMemberRow key={member.user_id} member={member} self={member.user_id === s.scope?.userId} locked={!s.canEdit(member)} busy={busy || s.loading.members} allowOwner={s.scope?.role === 'owner'} change={role => void s.changeRole(member.user_id, role)} remove={() => void s.removeMember(member.user_id)} />)}
        </section>
      </div>
    </DialogSurface>
  </div>;
}
