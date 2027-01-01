import type { CSSProperties } from 'react';
import type { ProfilePerson } from '../../features/profile-menu/types';
export function profileInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.length ? `${parts[0]?.charAt(0) || ''}${parts.length > 1 ? parts[parts.length - 1]?.charAt(0) || '' : ''}`.toUpperCase() : '?';
}
export function ProfileAvatar({ person, self = false, peer = false, onFollow }: { person: ProfilePerson; self?: boolean; peer?: boolean; onFollow?: () => void }) {
  const style = { '--profile-avatar-color': person.color, ...(!person.avatarUrl && !peer ? { background: person.color } : {}) } as CSSProperties;
  const action = `${person.observed ? 'Unfollow' : 'Follow'} ${person.name}`;
  const image = person.avatarUrl ? <img src={person.avatarUrl} alt="" decoding="async" /> : <span className="inspector-profile-avatar-initials">{profileInitials(person.name)}</span>;
  return <span className={`inspector-profile-avatar${person.active ? ' is-active' : ''}${self ? ' is-self' : ''}${peer ? ' is-peer' : ''}${person.spotlight ? ' is-spotlighting' : ''}${person.observed ? ' is-observed' : ''}`} title={peer ? undefined : person.name} style={style}>
    {peer && person.userId && <button className="inspector-profile-peer-follow-target" type="button" data-profile-peer-avatar="" data-user-id={person.userId} aria-label={action} onClick={onFollow} />}
    {(person.spotlight || person.observed) && <svg className="inspector-profile-avatar-ring" viewBox="0 0 30 40" aria-hidden="true"><circle cx="15" cy="20" r="13" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
    {peer ? <span className="inspector-profile-peer-visual" aria-hidden="true">{image}</span> : image}
    {peer && person.userId && <span className="inspector-profile-peer-tooltip" role="tooltip"><button type="button" data-profile-peer-avatar="" data-user-id={person.userId} aria-label={action} onClick={onFollow} tabIndex={-1}><span className="inspector-profile-peer-tooltip-name">{person.name}</span><span className="inspector-profile-peer-tooltip-action">{person.observed ? 'Click to unfollow' : 'Click to follow'}</span></button></span>}
  </span>;
}
