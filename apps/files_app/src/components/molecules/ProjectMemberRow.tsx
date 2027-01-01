import { useRef } from 'react';
import { Button } from '@figmig/ui';
import type { MemberRole, ProjectMember } from '../../features/sharing/types';
export function ProjectMemberRow({ member, canManage, busy, removing, requestRemove, change }: {
  member: ProjectMember; canManage: boolean; busy: boolean; removing: boolean;
  requestRemove(id: string): void; change(id: string, role: MemberRole | null): void;
}) {
  const removeButton = useRef<HTMLButtonElement>(null);
  return <div className="project-share-roster-row" data-project-member={member.user_id}>
    <span className="project-share-avatar" aria-hidden="true">{(member.display_name || member.email).charAt(0).toUpperCase()}</span>
    <span className="project-share-member-copy"><strong>{member.display_name || member.email}</strong><small>{member.email}</small></span>
    {canManage ? <><select aria-label={`Role for ${member.email}`} className="sharing-role-select" value={member.role} aria-disabled={busy} onChange={event => change(member.user_id, event.target.value as MemberRole)}>{(['viewer', 'editor', 'admin'] as const).map(role => <option key={role} value={role}>{role}</option>)}</select><Button ref={removeButton} className="sharing-text-button" aria-label={`Remove ${member.email}`} disabled={busy} onClick={() => requestRemove(member.user_id)}>Remove</Button></> : <span className="project-share-member-role">{member.role}</span>}
    {removing && <div className="project-share-remove-confirm"><span>Remove this project membership?</span><Button className="sharing-text-button" disabled={busy} onClick={() => { requestRemove(''); removeButton.current?.focus(); }}>Cancel</Button><Button className="sharing-text-button" data-confirm-remove-member={member.user_id} aria-disabled={busy} onClick={() => change(member.user_id, null)}>Remove member</Button></div>}
  </div>;
}
