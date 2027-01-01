import { Button } from '@figmig/ui';
import type { WorkspaceMember, WorkspaceRole } from '../../features/workspace-dialog/types';
import { adminAvatarTone } from '../../features/admin/presentation';
export function WorkspaceMemberRow({ member, self, locked, busy, allowOwner, change, remove }: {
  member: WorkspaceMember; self: boolean; locked: boolean; busy: boolean; allowOwner: boolean;
  change(role: WorkspaceRole): void; remove(): void;
}) {
  const name = member.display_name || member.email || 'Member';
  return <div className="workspace-member-row" data-workspace-member={member.user_id}>
    <span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(name)}`}>{name.trim().charAt(0).toUpperCase() || '?'}</span>
    <span className="workspace-member-copy"><strong>{name}{self && ' (you)'}</strong><span>{member.email}</span></span>
    <select className="project-settings-input" value={member.role} aria-label={`Role for ${name}`} disabled={locked || busy} onChange={event => change(event.target.value as WorkspaceRole)}>
      <option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option>{(allowOwner || member.role === 'owner') && <option value="owner">Owner</option>}
    </select>
    {!self && <Button className="project-settings-button project-settings-button--secondary" aria-label={`Remove ${name}`} aria-disabled={locked || busy} onClick={remove}>Remove</Button>}
  </div>;
}
