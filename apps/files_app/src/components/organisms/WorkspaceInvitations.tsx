import { useStore } from 'zustand';
import { Button, Input } from '@figmig/ui';
import type { createWorkspaceDialogStore } from '../../features/workspace-dialog/store';
import type { SeatRole } from '../../features/seat-dialogs/types';
export function WorkspaceInvitations({ store }: { store: ReturnType<typeof createWorkspaceDialogStore> }) {
  const s = useStore(store), busy = !!s.busy;
  if (!s.canManage()) return null;
  return <><section aria-label="Invite by email"><h3>Invite by email</h3>
    <form className="workspace-dialog-inline-form" noValidate onSubmit={event => { event.preventDefault(); void s.invite(); }}>
      <Input type="email" className="project-settings-input" aria-label="Invitation email" placeholder="someone@example.com" value={s.email} readOnly={busy} onChange={event => s.editEmail(event.target.value)} />
      <select className="project-settings-input" aria-label="Invitation role" value={s.inviteRole} disabled={busy} onChange={event => s.editInviteRole(event.target.value as SeatRole)}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option></select>
      <Button className="project-settings-button project-settings-button--primary" type="submit" aria-disabled={busy}>{s.busy === 'invite' ? 'Inviting…' : 'Invite'}</Button>
    </form>
    {s.inviteMessage && <p role="status">{s.inviteMessage}</p>}
    {s.inviteUrl && <Button className="project-settings-button project-settings-button--secondary" onClick={() => void s.copyInvite()}>Copy invitation link</Button>}
  </section><section aria-label="Pending invitations"><h3>Pending invitations</h3>
    {s.loading.invites && <p role="status">Loading invitations…</p>}
    {s.errors.invites && <p role="alert" className="project-settings-error">{s.errors.invites}</p>}
    {!s.loading.invites && s.invites === null && <Button className="project-settings-button project-settings-button--secondary" aria-disabled={busy} onClick={() => void s.load('invites')}>Reload invitations</Button>}
    {s.invites?.length === 0 && <p>No pending invitations.</p>}
    {s.invites?.map(row => <div className="workspace-invitation-row" key={row.id} data-workspace-invitation={row.id}><span><strong>{row.email}</strong><small>{row.role} · Expires {new Date(row.expiresAt).toLocaleDateString()}</small></span><Button className="project-settings-button project-settings-button--secondary" aria-label={`Cancel invitation for ${row.email}`} aria-disabled={busy} onClick={() => void s.cancelInvite(row.id)}>{s.busy === `cancel:${row.id}` ? 'Cancelling…' : 'Cancel invitation'}</Button></div>)}
  </section></>;
}
