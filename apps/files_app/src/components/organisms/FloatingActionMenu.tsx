import { MenuSurface } from '@figmig/ui';
import { floatingMenuStore, type FloatingMenuModel } from '../../features/menus/floating-menu-store';
import { CreationMenuIcon, type CreationAction } from '../atoms/CreationMenuIcon';

const creationLabels: Record<CreationAction, string> = { design: 'Design', figjam: 'FigJam', slides: 'Slides', make: 'Make', buzz: 'Buzz', site: 'Site', import: 'Import' };
const projectActions = [
  { action: 'copy-link', label: 'Copy link' }, { action: 'share', label: 'Share…' },
  { action: 'move', label: 'Move…', groupStart: true }, { action: 'trash', label: 'Move to trash' }, { action: 'settings', label: 'Settings', groupStart: true },
];
const teamActions = [
  { action: 'view-members', label: 'View members' }, { action: 'view-settings', label: 'View settings' }, { action: 'share', label: 'Share...' },
  { action: 'separator-1', label: '', separator: true }, { action: 'copy-link', label: 'Copy link' },
  { action: 'separator-2', label: '', separator: true }, { action: 'leave-team', label: 'Leave team...' },
];
const dismiss = () => floatingMenuStore.getState().commands?.dismiss();

export function FloatingActionMenu({ model }: { model: Extract<FloatingMenuModel, { type: 'creation' | 'actions' }> }) {
  if (model.type === 'creation') {
    const actions: CreationAction[] = model.mode === 'product-more' ? ['buzz', 'site', 'import'] : ['design', 'figjam', 'slides', 'make', 'buzz', 'site', 'import'];
    return <MenuSurface as="ul" className="project-create-menu" role="menu" aria-label={model.mode === 'product-more' ? 'More' : 'Create'} onDismiss={dismiss}>
      {actions.map((action) => {
        const disabled = action !== 'design' && action !== 'import';
        return <li key={action} className={`project-create-item${action === 'import' ? ' is-separated' : ''}${disabled ? ' is-disabled' : ''}`}
          role="menuitem" tabIndex={-1} data-project-create-action={action} aria-disabled={disabled || undefined}
          style={disabled ? { opacity: 0.5, cursor: 'not-allowed', pointerEvents: 'none' } : undefined}
          onClick={(event) => { event.stopPropagation(); if (!disabled) floatingMenuStore.getState().commands?.create(model.mode, action); }}>
          <CreationMenuIcon action={action} /><span className="project-create-label">{creationLabels[action]}</span>
          {(action === 'buzz' || action === 'site') && model.mode === 'project-create' && <span className="project-create-badge">Beta</span>}
        </li>;
      })}
    </MenuSurface>;
  }
  const project = model.variant === 'project';
  const items: readonly { action: string; label: string; groupStart?: boolean; separator?: boolean }[] = project ? projectActions : teamActions;
  const className = project ? 'project-top-menu' : 'team-title-menu';
  return <MenuSurface as="ul" className={className} role="menu" aria-label={model.label} onDismiss={dismiss}>
    {items.map((item) => item.separator ? <li key={item.action} className="team-title-menu-separator" role="separator" /> :
      <li key={item.action} className={`${className}-item${item.groupStart ? ' is-group-start' : ''}`} role="menuitem" tabIndex={-1}
        data-project-top-action={project ? item.action : undefined} data-team-title-action={!project ? item.action : undefined}
        onClick={(event) => { event.stopPropagation(); floatingMenuStore.getState().commands?.action(model.variant, item.action, item.label); }}><span>{item.label}</span></li>)}
  </MenuSurface>;
}
