import { Button } from '@figmig/ui';
import { adminAvatarTone } from '../../features/admin/presentation';
import type { SeatMember, SeatRole } from '../../features/seat-dialogs/types';
export function SeatMemberRow({ member, busy, locked, pending, change, remove }: { member: SeatMember; busy: boolean; locked: boolean; pending: boolean; change(role: SeatRole): void; remove(): void }) {
  const name = member.display_name || member.email || 'Member';
  return <div className="seat-member-row" data-seat-member={member.user_id} aria-busy={pending}>
    <span className={`admin-person-avatar admin-person-avatar--${adminAvatarTone(name)}`}>{name.trim().charAt(0).toUpperCase() || '?'}</span>
    <span className="seat-member-copy"><strong>{name}</strong><span>{member.email}</span></span>
    {member.role === 'owner' ? <span className="seat-member-role">Workspace owner</span> : <select className="project-settings-input" data-manage-seats-role={member.user_id} aria-label={`Role for ${name}`} value={member.role} disabled={busy || locked} onChange={event => change(event.target.value as SeatRole)}>
      <option value="viewer">View</option><option value="editor">Editor</option><option value="admin">Admin</option>
    </select>}
    <Button className="project-settings-button project-settings-button--secondary" data-manage-seats-remove={member.user_id} aria-label={`Remove ${name}`} disabled={busy || locked} onClick={remove}>Remove</Button>
  </div>;
}
