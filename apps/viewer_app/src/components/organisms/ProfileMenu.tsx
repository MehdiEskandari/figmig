import { useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { profileMenuStore as store } from '../../features/profile-menu/store';
import { ProfileAvatar } from '../atoms/ProfileAvatar';
import { ProfileParticipantRow } from '../molecules/ProfileParticipantRow';

export function ProfileMenu() {
  const state = useStore(store), root = useRef<HTMLDivElement>(null);
  const { snapshot } = state;
  const peers = [...snapshot.peers].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const visiblePeers = peers.slice(0, 3), overflowCount = Math.max(0, peers.length - 3);
  const selected = snapshot.peers.find(peer => peer.userId === state.selectedPeerId);
  const card = selected || { ...snapshot.self, spotlight: false };
  const active = selected ? selected.observed : snapshot.spotlightActive;
  const label = snapshot.spotlightActive ? `Multiplayer Tools, Currently spotlighted, ${snapshot.followerCount} follower${snapshot.followerCount === 1 ? '' : 's'}` : `${[snapshot.self, ...peers].map(person => person.name).join(', ')} in this file`;
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    const target = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-profile-focus]') || []).find(element => element.dataset.profileFocus === state.focus.target);
    if (state.focus.target === 'trigger' || state.open) target?.focus({ preventScroll: true });
  }, [state.focus]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: Event) => {
      // The saved composed path remains valid if a synchronous realtime update
      // repaints the clicked avatar before the click reaches document.
      if (!event.composedPath().includes(root.current as EventTarget)) store.getState().close();
    };
    document.addEventListener('click', outside);
    document.addEventListener('focusin', outside);
    return () => { document.removeEventListener('click', outside); document.removeEventListener('focusin', outside); };
  }, [state.open]);
  function keyboard(event: KeyboardEvent) {
    // Focus inside these controls owns the keyboard. Preserve native button
    // activation and Tab defaults, while fencing canvas shortcuts (including
    // unhandled arrows/Delete) from the selected document underneath the menu.
    event.stopPropagation();
    if (event.key === 'Escape' && state.open) {
      event.preventDefault();
      if (state.peerMenu) state.closePeerMenu({ restoreFocus: true }); else state.close({ focusTrigger: true });
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      if (!state.open) state.openMenu();
      else state.navigate(event.key as 'ArrowDown' | 'ArrowUp' | 'Home' | 'End');
    } else if (event.key === 'Tab' && state.peerMenu) {
      // Nested options leave normally; restore their owning row before hiding.
      state.closePeerMenu({ restoreFocus: true });
    }
  }
  return <div ref={root} data-editor-profile-menu="react" style={{ display: 'contents' }} onKeyDown={keyboard}>
    <span className={`inspector-profile-peer-stack${visiblePeers.length ? '' : ' is-empty'}`} data-profile-peer-stack="" style={{ '--profile-peer-count': visiblePeers.length } as CSSProperties}>
      {visiblePeers.map((person, index) => <ProfileAvatar key={person.userId || person.sessionId || `anonymous:${index}`} person={person} peer onFollow={() => state.toggleFollow(person.userId)} />)}
    </span>
    <button className={`inspector-profile-button${snapshot.spotlightActive ? ' is-spotlighting' : ''}`} id="inspector-profile-trigger" type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={state.open} aria-controls="inspector-profile-menu" data-profile-focus="trigger" disabled={!state.ready} onClick={() => state.toggle()}>
      <span className={`inspector-profile-avatar-stack${overflowCount ? ' has-overflow' : ''}`} data-profile-avatar-stack="" aria-hidden="true"><ProfileAvatar person={snapshot.self} self />{overflowCount > 0 && <span className="inspector-profile-user-count" aria-hidden="true">{overflowCount}</span>}</span>
      <span className="inspector-profile-chevron-slot" aria-hidden="true"><svg width="16" height="16" fill="none" viewBox="0 0 16 16" data-fpl-icon-size="16"><path fill="currentColor" d="M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707l1.768 1.767z" /></svg></span>
    </button>
    <div className="inspector-profile-menu" id="inspector-profile-menu" role="dialog" aria-label="Multiplayer tools" tabIndex={-1} hidden={!state.open}>
      <div className="inspector-profile-card">
        <div className="inspector-profile-card-row"><span className="inspector-profile-card-user" aria-hidden="true"><span className="inspector-profile-card-avatar" data-profile-card-avatar=""><ProfileAvatar person={card} self={!selected} /></span></span><span className="inspector-profile-card-name" data-profile-card-name="">{card.name}{!selected && <> <span>(you)</span></>}</span></div>
        <div className="inspector-profile-card-actions">
          <button className={`inspector-profile-card-action${active ? ' is-active' : ''}`} id="inspector-profile-spotlight" type="button" aria-pressed={active} data-profile-focus="spotlight" onFocus={() => state.focusItem('spotlight')} onClick={() => state.activateCard()}>{selected ? active ? 'Stop following' : 'Follow' : active ? 'Stop spotlight' : 'Spotlight me'}</button>
          <button className="inspector-profile-card-action" id="inspector-profile-ask-spotlight" type="button" hidden={!selected} disabled={selected?.spotlight} data-profile-focus="ask" onFocus={() => state.focusItem('ask')} onClick={() => selected && state.requestSpotlight(selected.userId)}>{selected?.spotlight ? 'Spotlighting' : 'Ask to spotlight'}</button>
          <span className="inspector-profile-card-audio" aria-hidden="true"><svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path d="M12 5a6 6 0 0 1 6 6v5a2 2 0 0 1-2 2h-1a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h.5a.5.5 0 1 1 0 1H15v4h1a1 1 0 0 0 1-1v-5a5 5 0 1 0-10 0v5a1 1 0 0 0 1 1h1v-4h-.5a.5.5 0 0 1 0-1H9a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H8a2 2 0 0 1-2-2v-5a6 6 0 0 1 6-6" /></svg></span>
        </div>
      </div>
      <div className="inspector-profile-menu-separator" data-profile-menu-separator="" hidden={!snapshot.peers.length} aria-hidden="true"><span /></div>
      <div className="inspector-profile-participant-status" data-profile-participant-status="" role="status" aria-live="polite">{snapshot.peers.length} user{snapshot.peers.length === 1 ? '' : 's'} found</div>
      <div className="inspector-profile-participant-list" data-profile-participant-list="">
        {snapshot.peers.map((person, index) => <ProfileParticipantRow key={person.userId || person.sessionId || `anonymous:${index}`} person={person} index={index} expanded={state.peerMenu?.userId === person.userId} onFollow={() => state.toggleFollow(person.userId)} onMore={() => state.togglePeerMenu(person.userId)} onFocus={state.focusItem} />)}
      </div>
      <div className="inspector-profile-peer-menu" id="inspector-profile-peer-menu" role="menu" aria-label="More options" hidden={!state.peerMenu} style={{ '--profile-peer-menu-top': `${132 + (state.peerMenu?.rowIndex || 0) * 48}px` } as CSSProperties}>
        <button className="inspector-profile-peer-menu-item" type="button" role="menuitem" data-profile-peer-menu-action="ask-spotlight" data-profile-focus="nested:ask" onFocus={() => state.focusItem('nested:ask')} onClick={() => state.peerMenu && state.requestSpotlight(state.peerMenu.userId)}>Ask to spotlight</button>
        <button className="inspector-profile-peer-menu-item" type="button" role="menuitem" data-profile-peer-menu-action="view-profile" data-profile-focus="nested:profile" onFocus={() => state.focusItem('nested:profile')} onClick={() => state.peerMenu && state.viewProfile(state.peerMenu.userId)}>View profile</button>
      </div>
    </div>
  </div>;
}
