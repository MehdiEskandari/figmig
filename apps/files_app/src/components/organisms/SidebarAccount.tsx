import { useStore } from 'zustand';
import { Avatar, Button } from '@figmig/ui';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { SidebarIcon } from '../atoms/SidebarIcon';

export function SidebarAccount() {
  const profile = useStore(sidebarStore, (s) => s.profile);
  const menu = useStore(sidebarStore, (s) => s.menu);
  const count = useStore(sidebarStore, (s) => s.unreadCount);
  return <div className="profile-row">
    <Button className={`profile-button${menu === 'profile' ? ' is-open' : ''}`} aria-label="Open account dropdown" aria-haspopup="menu"
      aria-expanded={menu === 'profile'} data-floating-panel="profile"
      onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.openMenu('profile', event.currentTarget); }}>
      <Avatar className="profile-avatar" src={profile.avatar} letter={profile.letter} background={profile.background} color={profile.color} />
      <span className="profile-name">{profile.name}</span><SidebarIcon name="profileChevron" />
    </Button>
    <Button className={`icon-button${menu === 'notifications' ? ' is-open' : ''}`} aria-label="Notifications" aria-haspopup="dialog"
      aria-expanded={menu === 'notifications'} data-floating-panel="notifications" style={{ position: 'relative' }}
      onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.openMenu('notifications', event.currentTarget); }}>
      <SidebarIcon name="notifications" />
      {count > 0 && <span className="notifications-badge">{count > 99 ? '99+' : count}</span>}
    </Button>
  </div>;
}
