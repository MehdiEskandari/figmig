import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { SidebarIcon } from '../atoms/SidebarIcon';

export function SidebarStarred() {
  const expanded = useStore(sidebarStore, (s) => s.starredExpanded);
  const starred = useStore(sidebarStore, (s) => s.starred);
  return <>
    <Button className="starred-toggle" aria-expanded={expanded} onClick={sidebarStore.getState().toggleStarred}>
      <SidebarIcon name="starredChevron" /><span>Starred</span>
    </Button>
    <ul className="starred-list" style={{ display: expanded ? 'block' : 'none' }}>
      {starred.map((item) => <li key={item.id}><a href={item.href}>{item.title}</a></li>)}
    </ul>
  </>;
}
