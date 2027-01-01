import type { ProfileFocus, ProfilePerson } from '../../features/profile-menu/types';
import { ProfileAvatar } from '../atoms/ProfileAvatar';
export function ProfileParticipantRow({ person, index, expanded, onFollow, onMore, onFocus }: { person: ProfilePerson; index: number; expanded: boolean; onFollow(): void; onMore(): void; onFocus(target: ProfileFocus): void }) {
  return <div className={`inspector-profile-participant-row${person.observed ? ' is-observed' : ''}${expanded ? ' is-menu-open' : ''}`} data-profile-participant-row="" data-user-id={person.userId} data-session-id={person.sessionId} data-row-index={index}>
    <button className="inspector-profile-participant-follow" type="button" data-profile-participant-follow="" data-user-id={person.userId} data-profile-focus={`follow:${person.userId}`} aria-label={`${person.observed ? 'Stop following' : 'Click to follow'} ${person.name}`} disabled={!person.userId} onClick={onFollow} onFocus={() => onFocus(`follow:${person.userId}`)} />
    <div className="inspector-profile-participant-content" aria-hidden="true">
      <span className="inspector-profile-participant-avatar"><ProfileAvatar person={person} /></span>
      <span className="inspector-profile-participant-copy"><span className="inspector-profile-participant-name">{person.name}{person.role && <> <span>({person.role})</span></>}</span><span className="inspector-profile-participant-action">{person.observed ? 'Stop following' : 'Click to follow'}</span></span>
    </div>
    <button className="inspector-profile-participant-more" type="button" data-profile-peer-more="" data-user-id={person.userId} data-session-id={person.sessionId} data-row-index={index} data-profile-focus={`more:${person.userId}`} aria-label="More options" aria-haspopup="menu" aria-expanded={expanded} aria-controls={expanded ? 'inspector-profile-peer-menu' : undefined} disabled={!person.userId} onClick={onMore} onFocus={() => onFocus(`more:${person.userId}`)}>
      <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 11.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m6 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0m4.5 1.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3" clipRule="evenodd" /></svg>
    </button>
  </div>;
}
