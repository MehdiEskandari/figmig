import { fileCreationStore } from '../../features/file-creation/controller';
import { useRef, type MouseEvent } from 'react';
import { useStore } from 'zustand';
import { Button, Input } from '@figmig/ui';
import { toolbarStore, type ToolbarAction } from '../../features/toolbar/toolbar-store';
import { ToolbarIcon } from '../atoms/ToolbarIcon';

function run(action: ToolbarAction, event: MouseEvent<HTMLButtonElement>) {
  event.stopPropagation(); toolbarStore.getState().commands?.action(action, event.currentTarget);
}
export function ToolbarActions() {
  const route = useStore(toolbarStore, (s) => s.route);
  const favorite = useStore(toolbarStore, (s) => s.favorite);
  const createOpen = useStore(toolbarStore, (s) => s.menu === 'project-create');
  const emptyTrashVisible = useStore(toolbarStore, (s) => s.emptyTrashVisible);
  const importBusy = useStore(fileCreationStore, state => state.kind !== null);
  const fileInput = useRef<HTMLInputElement>(null);
  const showProjects = route === 'project' || route === 'all-projects';
  const favoriteLabel = favorite ? 'Remove from sidebar' : 'Add to sidebar';
  return <div className="toolbar-actions">
    <Button className={`all-projects-action all-projects-action--project${createOpen ? ' is-open' : ''}`} data-all-projects-new-project="" hidden={!showProjects}
      aria-haspopup={route === 'project' ? 'menu' : 'dialog'} aria-expanded={createOpen} onClick={(event) => run('create-project', event)}>
      <ToolbarIcon name="projectPlus" /><span data-project-action-label="">{route === 'project' ? 'Create' : 'Project'}</span><ToolbarIcon name="projectCaret" />
    </Button>
    <Button className="all-projects-action all-projects-action--share" data-all-projects-share="" hidden={!showProjects} onClick={(event) => run('share', event)}>Share</Button>
    <Button className="all-projects-action all-projects-action--settings" data-project-settings="" hidden={route !== 'project'} aria-label="Settings" title="Settings"
      onClick={(event) => run('settings', event)}><ToolbarIcon name="settings" /></Button>
    <Button className={`all-projects-action all-projects-action--favorite${favorite ? ' is-active' : ''}`} data-project-favorite="" hidden={route !== 'project'}
      aria-label={favoriteLabel} aria-pressed={favorite} title={favoriteLabel} onClick={(event) => run('favorite', event)}><ToolbarIcon name="star" /></Button>
    <Button className="toolbar-text-button" id="files-empty-trash" hidden={!emptyTrashVisible} onClick={(event) => run('empty-trash', event)}
      style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid #444', background: 'transparent', color: '#ddd', fontFamily: 'inherit', fontSize: '12px', cursor: 'pointer' }}>Empty trash</Button>
    <Button className="toolbar-icon-button" aria-label="Import" disabled={importBusy} aria-busy={importBusy || undefined}
      onClick={(event) => { event.stopPropagation(); fileInput.current?.click(); }}><ToolbarIcon name="import" /></Button>
    <Input ref={fileInput} type="file" accept=".fig,.figma,.figmig,.zip" style={{ display: 'none' }} disabled={importBusy}
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void toolbarStore.getState().commands?.importFile(file);
      }} />
  </div>;
}
