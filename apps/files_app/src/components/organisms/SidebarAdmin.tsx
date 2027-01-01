import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { AdminIcon } from '../atoms/AdminIcon';

export function SidebarAdmin() {
  const admin = useStore(sidebarStore, (s) => s.admin);
  if (!admin) return null;
  return <div className="admin-sidebar-shell">
    <div className="admin-sidebar-heading">
      <Button className="admin-sidebar-back" aria-label="Back to files"
        data-admin-back={admin.organization ? undefined : ''} data-org-admin-back={admin.organization ? '' : undefined}
        onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.navigate('recents'); }}><AdminIcon name="back" /></Button>
      <span className="admin-sidebar-title" title={admin.title}>{admin.title}</span>
    </div>
    <nav className="admin-sidebar-nav" aria-label={admin.organization ? 'Organization admin tabs' : 'Admin pages'}>
      {admin.pages.map((item) => <Button key={item.id} className={`admin-sidebar-link${admin.active === item.id ? ' is-active' : ''}`}
        aria-current={admin.active === item.id ? 'page' : undefined}
        data-admin-page={admin.organization ? undefined : item.id} data-org-admin-tab={admin.organization ? item.id : undefined}
        onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.selectAdminPage(item.id, admin.organization); }}>
        <AdminIcon name={item.icon} /><span>{item.label}</span>
      </Button>)}
    </nav>
  </div>;
}
