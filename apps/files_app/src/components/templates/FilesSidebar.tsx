import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import type { MouseEvent } from 'react';
import { sidebarStore } from '../../features/sidebar/sidebar-store';
import { SidebarIcon } from '../atoms/SidebarIcon';
import { SidebarLink } from '../molecules/SidebarNavigation';
import { SidebarSearch } from '../molecules/SidebarSearch';
import { SidebarAccount } from '../organisms/SidebarAccount';
import { SidebarWorkspace } from '../organisms/SidebarWorkspace';
import { SidebarStarred } from '../organisms/SidebarStarred';
import { SidebarAdmin } from '../organisms/SidebarAdmin';
import './files-sidebar.css';

function openUpgrade(event: MouseEvent<HTMLButtonElement>) {
  event.stopPropagation(); sidebarStore.getState().commands?.openUpgrade(event.currentTarget);
}

export function FilesSidebar() {
  const plan = useStore(sidebarStore, (s) => s.plan);
  const upgradeExpanded = useStore(sidebarStore, (s) => s.upgradeExpanded);
  const draftOpen = useStore(sidebarStore, (s) => s.menu === 'draft-create');
  return <>
    <div className="files-sidebar-top">
      <SidebarAccount /><SidebarSearch />
      <nav className="sidebar-primary" aria-label="Primary">
        <SidebarLink route="recents" icon="recents" label="Recents" />
        <SidebarLink icon="community" label="Community" disabled hidden accessibleLabel="Community, coming soon" />
      </nav>
    </div>
    <div className="sidebar-divider" />
    <div className="workspace-block">
      <SidebarWorkspace />
      <div className="sidebar-secondary">
        <div className="sidebar-drafts-row">
          <SidebarLink route="drafts" icon="drafts" label="Drafts" className="sidebar-link--drafts" />
          <Button className={`sidebar-plus${draftOpen ? ' is-open' : ''}`} aria-label="New file" aria-haspopup="menu" aria-expanded={draftOpen}
            data-floating-panel="draft-create" onClick={(event) => { event.stopPropagation(); sidebarStore.getState().commands?.openMenu('draft-create', event.currentTarget); }}><SidebarIcon name="plus" /></Button>
        </div>
        <SidebarLink route="all-projects" icon="folders" label="All folders" accessibleLabel="All folders" />
        <SidebarLink icon="resources" label="Resources" disabled accessibleLabel="Resources, coming soon" />
        <SidebarLink route="trash" icon="trash" label="Trash" />
        <SidebarLink route="admin" icon="admin" label="Admin" className="sidebar-link--admin" hidden={!plan.showAdmin} />
      </div>
      <Button className="plan-summary-link" aria-label="See what's included — your plan and usage" data-open-upgrade-modal=""
        hidden={!plan.showUpgrade} aria-expanded={upgradeExpanded} onClick={openUpgrade}>
        <span className="plan-summary-copy"><span className="plan-summary-title">See what's included</span><span className="plan-summary-sub">Your plan and usage</span></span>
        <span className="plan-summary-chevron" aria-hidden="true"><SidebarIcon name="planChevron" /></span>
      </Button>
      <SidebarStarred /><div className="sidebar-spacer" />
      <div className="upgrade-card-region" hidden={plan.nudgeHidden}><div className="upgrade-card">
        <div className="upgrade-badge"><SidebarIcon name="upgradeBadge" /></div>
        <p>{plan.nudgeMessage}</p>
        <Button className="primary-action" aria-haspopup="dialog" aria-expanded={upgradeExpanded} aria-controls="files-upgrade-modal-layer" data-open-upgrade-modal="" onClick={openUpgrade}>View plans</Button>
      </div></div>
      <SidebarAdmin />
    </div>
    <Button className="sidebar-upgrade-button" data-open-upgrade-modal="" aria-haspopup="dialog" aria-expanded={upgradeExpanded} hidden={!plan.showUpgrade} onClick={openUpgrade}>
      <SidebarIcon name="upgrade" /><span>Upgrade</span>
    </Button>
  </>;
}
