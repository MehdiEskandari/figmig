import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { SidebarIcon } from '../atoms/SidebarIcon';

export function SidebarWorkspace() {
  const workspace = useStore(sidebarStore, (s) => s.workspace);
  const open = useStore(sidebarStore, (s) => s.menu === 'workspace');
  return <div className="workspace-row">
    <Button className={`workspace-team-button${open ? ' is-open' : ''}`} aria-label={`Plan: ${workspace.label}`} aria-haspopup="menu"
      aria-expanded={open} data-floating-panel="workspace"
      onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.openMenu('workspace', event.currentTarget); }}>
      <span className="workspace-team-content"><span className="workspace-mark-wrap">
        <span className="workspace-mark" style={workspace.logoUrl ? {
          backgroundImage: `url("${workspace.logoUrl.replace(/"/g, '%22')}")`, backgroundSize: 'cover', backgroundPosition: 'center',
        } : { backgroundColor: workspace.avatarBg, color: workspace.avatarColor }}>{workspace.logoUrl ? '' : workspace.initial}</span>
      </span><span className="workspace-name">{workspace.label}</span></span>
      <SidebarIcon name="workspaceChevron" />
    </Button>
    <Button className="workspace-plan-badge" data-plan-kind={workspace.planTone} data-sidebar-route="all-projects"
      aria-label={`Change plan. ${workspace.label} currently on ${workspace.planLabel} plan`}
      onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.navigate('all-projects'); }}>{workspace.planLabel}</Button>
  </div>;
}
