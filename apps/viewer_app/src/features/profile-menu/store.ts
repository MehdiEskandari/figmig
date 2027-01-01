import { createStore } from 'zustand/vanilla';
import type { ProfileFocus, ProfileMenuEngine, ProfileMenuSnapshot, ProfileNavigation, ProfilePerson } from './types';

function avatarUrl(value: string) {
  const url = String(value || '').trim();
  if (!url || /[\u0000-\u001f\u007f\\]/.test(url)) return '';
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (/^https?:\/\//i.test(url) || /^blob:https?:\/\//i.test(url) || /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(url)) return url;
  return '';
}
function copyPerson(person: ProfilePerson): ProfilePerson {
  return Object.freeze({ userId: String(person.userId || '').trim(), sessionId: String(person.sessionId || '').trim(),
    name: String(person.name || 'Guest').trim() || 'Guest', avatarUrl: avatarUrl(person.avatarUrl), color: String(person.color || '#6b6b6b'),
    role: String(person.role || '').trim().toLowerCase(), active: person.active === true, observed: person.observed === true, spotlight: person.spotlight === true });
}
function copySnapshot(snapshot: ProfileMenuSnapshot): ProfileMenuSnapshot {
  return Object.freeze({ actorKey: String(snapshot.actorKey || ''), self: copyPerson(snapshot.self),
    peers: Object.freeze(snapshot.peers.map(copyPerson)), spotlightActive: snapshot.spotlightActive === true,
    followerCount: Number.isFinite(snapshot.followerCount) ? Math.max(0, Math.floor(snapshot.followerCount)) : 0 });
}
const empty = copySnapshot({ actorKey: '', self: { userId: '', sessionId: '', name: 'You', avatarUrl: '', color: '#6b6b6b', role: '', active: true, observed: false, spotlight: false }, peers: [], spotlightActive: false, followerCount: 0 });
interface State {
  ready: boolean; snapshot: ProfileMenuSnapshot; open: boolean; selectedPeerId: string;
  peerMenu: Readonly<{ userId: string; sessionId: string; rowIndex: number }> | null;
  focused: ProfileFocus; focus: Readonly<{ sequence: number; target: ProfileFocus }>;
  connect(engine: ProfileMenuEngine): void; publish(): void;
  openMenu(options?: { peerUserId?: string }): void; toggle(): void; close(options?: { focusTrigger?: boolean }): void;
  togglePeerMenu(userId: string): void; closePeerMenu(options?: { restoreFocus?: boolean }): void;
  focusItem(target: ProfileFocus): void; navigate(key: ProfileNavigation): void;
  toggleFollow(userId: string): void; activateCard(): void; requestSpotlight(userId: string): void; viewProfile(userId: string): void;
}
export function createProfileMenuStore() {
  let engine: ProfileMenuEngine | null = null, snapshotKey = '';
  return createStore<State>()((set, get) => {
    const focus = (target: ProfileFocus) => ({ focused: target, focus: Object.freeze({ sequence: get().focus.sequence + 1, target }) });
    function publish() {
      if (!engine) return;
      const next = copySnapshot(engine.snapshot()), key = JSON.stringify(next);
      if (key === snapshotKey) return;
      snapshotKey = key;
      const current = get(), actorChanged = current.snapshot.actorKey !== next.actorKey;
      const selectedGone = current.selectedPeerId && !next.peers.some(peer => peer.userId === current.selectedPeerId);
      const selected = current.peerMenu && next.peers.find(peer => peer.userId === current.peerMenu?.userId);
      const peerMenu = selected ? Object.freeze({ userId: selected.userId, sessionId: selected.sessionId, rowIndex: next.peers.indexOf(selected) }) : null;
      set({ snapshot: next, ...(actorChanged || selectedGone ? { open: false, selectedPeerId: '', peerMenu: null } : { peerMenu }),
        ...(!actorChanged && !selectedGone && current.peerMenu && !selected && current.focused.startsWith('nested:') ? focus('spotlight') : {}) });
    }
    // A stale DOM button must not operate after the current identity changes or
    // its peer leaves between an awareness update and the browser click.
    function currentPeer(userId: string) {
      const actor = get().snapshot.actorKey; publish();
      if (actor !== get().snapshot.actorKey) return null;
      return get().snapshot.peers.find(peer => peer.userId && peer.userId === userId) || null;
    }
    return {
      ready: false, snapshot: empty, open: false, selectedPeerId: '', peerMenu: null, focused: 'spotlight', focus: Object.freeze({ sequence: 0, target: 'spotlight' }),
      connect(next) { engine = next; snapshotKey = ''; set({ ready: true, open: false, selectedPeerId: '', peerMenu: null }); publish(); },
      publish,
      openMenu({ peerUserId = '' } = {}) {
        if (!engine) return;
        engine.closeOtherMenus(); publish();
        if (peerUserId && !get().snapshot.peers.some(peer => peer.userId === peerUserId)) return;
        set({ open: true, selectedPeerId: peerUserId, peerMenu: null, ...focus('spotlight') });
      },
      toggle() { if (get().open) get().close(); else get().openMenu(); },
      close({ focusTrigger = false } = {}) {
        if (!get().open && !focusTrigger) return;
        set({ open: false, selectedPeerId: '', peerMenu: null, ...(focusTrigger ? focus('trigger') : {}) });
      },
      togglePeerMenu(userId) {
        if (!get().open) return;
        const peer = currentPeer(userId); if (!peer || !get().open) return;
        if (get().peerMenu?.userId === userId) { get().closePeerMenu({ restoreFocus: true }); return; }
        set({ peerMenu: Object.freeze({ userId, sessionId: peer.sessionId, rowIndex: get().snapshot.peers.indexOf(peer) }), ...focus('nested:ask') });
      },
      closePeerMenu({ restoreFocus = false } = {}) {
        const peer = get().peerMenu; if (!peer) return;
        set({ peerMenu: null, ...(restoreFocus ? focus(`more:${peer.userId}`) : {}) });
      },
      focusItem(focused) { if (get().focused !== focused) set({ focused }); },
      navigate(key) {
        const s = get(); if (!s.open) return;
        const card = s.snapshot.peers.find(peer => peer.userId === s.selectedPeerId);
        const targets: ProfileFocus[] = s.peerMenu ? ['nested:ask', 'nested:profile'] : ['spotlight', ...(card && !card.spotlight ? ['ask' as const] : []), ...s.snapshot.peers.flatMap(peer => peer.userId ? [`follow:${peer.userId}` as const, `more:${peer.userId}` as const] : [])];
        const index = targets.indexOf(s.focused), length = targets.length;
        const next = key === 'Home' ? 0 : key === 'End' ? length - 1 : index < 0 ? (key === 'ArrowUp' ? length - 1 : 0) : (index + (key === 'ArrowDown' ? 1 : -1) + length) % length;
        set(focus(targets[next] || 'spotlight'));
      },
      toggleFollow(userId) { if (!currentPeer(userId)) return; engine?.toggleFollow(userId); publish(); },
      activateCard() {
        if (!engine || !get().open) return;
        const actor = get().snapshot.actorKey, selected = get().selectedPeerId; publish();
        if (!get().open || actor !== get().snapshot.actorKey) return;
        if (selected) { get().toggleFollow(selected); return; }
        engine.toggleSpotlight(); publish();
      },
      requestSpotlight(userId) {
        if (!get().open || !currentPeer(userId) || !get().open) return;
        engine?.requestSpotlight(userId); get().close({ focusTrigger: true }); publish();
      },
      viewProfile(userId) {
        if (!get().open || !currentPeer(userId) || !get().open) return;
        // Keep opening the profile in the originating user activation.
        engine?.viewProfile(userId); get().close({ focusTrigger: true }); publish();
      },
    };
  });
}
export const profileMenuStore = createProfileMenuStore();
