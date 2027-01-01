import { useStore } from 'zustand';
import { Button, MenuSurface } from '@figmig/ui';
import { contextMenuStore } from '../../features/menus/context-menu-store';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import { publicLinksStore } from '../../features/public-links/controller';
import { ContextMenuIcon } from '../atoms/ContextMenuIcon';

export function ContextMenu() {
  const model = useStore(contextMenuStore, (s) => s.model);
  const busy = useStore(fileMetadataStore, s => !!(model && s.statuses[model.id]?.busy));
  const linkBusy = useStore(publicLinksStore, s => !!(model && s.statuses[model.id]?.busy));
  if (!model) return null;
  const project = model.owner === 'project';
  return <MenuSurface className="context-menu-group" role="menu" tabIndex={0} aria-label={`${model.title} actions`} onDismiss={() => contextMenuStore.getState().commands?.dismiss()}>
    {model.items.map((item, index) => item.separator ? <div key={index} className="context-menu-separator" role="separator" />
      : <Button key={item.id} className={`context-menu-item${item.danger ? ' is-danger' : ''}`} role="menuitem" tabIndex={project ? undefined : -1}
        disabled={!project && (item.id === 'public-link' || item.id === 'revoke-public-links') && busy}
        aria-busy={!project && (item.id === 'public-link' || item.id === 'revoke-public-links') && linkBusy || undefined}
        data-menu-action={project ? undefined : item.id} data-card-id={project ? undefined : model.id}
        data-project-menu-action={project ? item.id : undefined} data-project-id={project ? model.id : undefined}
        onClick={() => contextMenuStore.getState().commands?.action(model.owner, item.id, model.id)}>
        <ContextMenuIcon name={item.icon} /><span className="context-menu-label">{item.label}</span><span className="context-menu-shortcut">{item.shortcut || ''}</span>
      </Button>)}
  </MenuSurface>;
}
