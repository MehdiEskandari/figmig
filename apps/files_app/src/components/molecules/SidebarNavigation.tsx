import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { SidebarIcon, type SidebarIconName } from '../atoms/SidebarIcon';

export function SidebarLink({ route, icon, label, className = '', hidden = false, disabled = false, accessibleLabel }: {
  route?: string; icon: SidebarIconName; label: string; className?: string; hidden?: boolean; disabled?: boolean; accessibleLabel?: string;
}) {
  const active = useStore(sidebarStore, (s) => (s.route === 'project' ? 'all-projects' : s.route) === route);
  return <Button className={`sidebar-link${active ? ' is-active' : ''}${disabled ? ' is-coming-soon' : ''}${className ? ` ${className}` : ''}`}
    hidden={hidden} disabled={disabled} aria-disabled={disabled || undefined} title={disabled ? 'Coming soon' : undefined}
    aria-label={accessibleLabel} data-sidebar-route={route} aria-current={active ? 'page' : undefined}
    onClick={(event) => { event.stopPropagation(); if (route) sidebarStore.getState().commands?.navigate(route); }}>
    <span className="sidebar-icon"><SidebarIcon name={icon} /></span><span>{label}</span>
  </Button>;
}
