import { Button, MenuSurface } from '@figmig/ui';
import type { WorkspaceMenuModel } from '../../features/menus/account-menu-model';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import { MenuCheck } from '../atoms/MenuCheck';
import { WorkspaceCreateIcon, WorkspaceSettingsIcon } from '../atoms/AccountMenuIcon';

export function WorkspaceMenu({ model }: { model: WorkspaceMenuModel }) {
  const commands = () => floatingMenuStore.getState().commands;
  return <MenuSurface className="workspace-switcher-popover" role="menu" aria-label="Workspace switcher" onDismiss={() => commands()?.dismiss()}>
    <div className="workspace-switcher-group" role="group" aria-label="Workspaces">
      {model.workspaces.map((item) => <Button key={item.id} className="workspace-switcher-item workspace-switcher-item--select" role="menuitemradio"
        aria-checked={item.id === model.selected} data-workspace-id={item.id} onClick={() => commands()?.workspace(item.id)}>
        <span className="workspace-switcher-check" aria-hidden="true"><MenuCheck /></span>
        <span className="workspace-switcher-avatar-slot" aria-hidden="true"><span className="workspace-switcher-avatar" style={{ backgroundColor: item.avatarBg, color: item.avatarColor }}>{item.initial}</span></span>
        <span className="workspace-switcher-label">{item.label}</span>
        <span className="workspace-switcher-trail"><span className={`workspace-switcher-badge workspace-switcher-badge--${item.planTone}`}>{item.planLabel}</span></span>
      </Button>)}
    </div>
    {!!model.organizations.length && <div className="workspace-switcher-group" role="group" aria-label="Organizations">
      <div className="account-popover-group-title">Organizations</div>
      {model.organizations.map((org) => <Button key={org.id} className="workspace-switcher-item workspace-switcher-item--select" role="menuitem"
        data-org-admin-id={org.id} data-org-admin-link-tab="overview" onClick={() => commands()?.organization(org.id)}>
        <span className="workspace-switcher-check" aria-hidden="true"><MenuCheck /></span>
        <span className="workspace-switcher-avatar-slot" aria-hidden="true"><span className="workspace-switcher-avatar" style={{ backgroundColor: '#2d2d2d', color: '#fff' }}>{org.initial}</span></span>
        <span className="workspace-switcher-label">{org.name}</span>
        <span className="workspace-switcher-trail"><span className="workspace-switcher-badge workspace-switcher-badge--free">Admin</span></span>
      </Button>)}
    </div>}
    {model.canRequestSeat && <Button className="workspace-switcher-item workspace-switcher-item--create" role="menuitem" data-workspace-action="request-seat" onClick={() => commands()?.workspaceAction('request-seat')}><span className="workspace-switcher-plus" aria-hidden="true"><WorkspaceCreateIcon /></span><span className="workspace-switcher-create-label">Request a seat upgrade</span></Button>}
    {(['create', 'settings'] as const).map((action) => <Button key={action} className="workspace-switcher-item workspace-switcher-item--create" role="menuitem"
      data-workspace-action={action} onClick={() => commands()?.workspaceAction(action)}>
      <span className="workspace-switcher-plus" aria-hidden="true">{action === 'create' ? <WorkspaceCreateIcon /> : <WorkspaceSettingsIcon />}</span>
      <span className="workspace-switcher-create-label">{action === 'create' ? 'Create new' : 'Workspace settings'}</span>
    </Button>)}
  </MenuSurface>;
}
