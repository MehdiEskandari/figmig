import type { CSSProperties } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { toolbarStore } from '../../features/toolbar/toolbar-store';
import { ToolbarIcon } from '../atoms/ToolbarIcon';
import { ToolbarActions } from '../organisms/ToolbarActions';
import { ToolbarProducts } from '../organisms/ToolbarProducts';

export function FilesToolbar() {
  const route = useStore(toolbarStore, (s) => s.route);
  const title = useStore(toolbarStore, (s) => s.title);
  const workspace = useStore(toolbarStore, (s) => s.workspace);
  const open = useStore(toolbarStore, (s) => s.menu === 'project-menu' || s.menu === 'team-title-menu');
  return <>
    <div className="toolbar-title" data-workspace-initial={workspace.initial} style={{
      '--all-projects-avatar-bg': workspace.background, '--all-projects-avatar-color': workspace.color,
    } as CSSProperties}>
      <h1 className="page-title page-title--toolbar" id="files-page-title">{title}</h1>
      <Button className={`all-projects-title-menu${open ? ' is-open' : ''}`} aria-label="Open team dropdown" aria-haspopup="menu" aria-expanded={open}
        data-all-projects-title-menu="" hidden={route !== 'all-projects' && route !== 'project'}
        onClick={(event) => { event.stopPropagation(); toolbarStore.getState().commands?.action('title-menu', event.currentTarget); }}><ToolbarIcon name="titleChevron" /></Button>
    </div>
    <ToolbarProducts /><ToolbarActions />
  </>;
}
