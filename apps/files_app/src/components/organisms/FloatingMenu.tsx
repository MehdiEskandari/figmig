import { useStore } from 'zustand';
import { Button, MenuSurface } from '@figmig/ui';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import { MenuCheck } from '../atoms/MenuCheck';
import { FloatingActionMenu } from './FloatingActionMenu';
import { WorkspaceMenu } from './WorkspaceMenu';
import { AccountMenu } from './AccountMenu';
import { NotificationsMenu } from './NotificationsMenu';
import { HelpMenu } from './HelpMenu';

const dismiss = () => floatingMenuStore.getState().commands?.dismiss();

export function FloatingMenu() {
  const model = useStore(floatingMenuStore, (s) => s.model);
  if (!model) return null;
  if (model.type === 'workspace') return <WorkspaceMenu model={model} />;
  if (model.type === 'account') return <AccountMenu model={model} />;
  if (model.type === 'notifications') return <NotificationsMenu model={model} />;
  if (model.type === 'help') return <HelpMenu model={model} />;
  if (model.type === 'creation' || model.type === 'actions') return <FloatingActionMenu model={model} />;
  if (model.type === 'sort') return <MenuSurface className="floating-menu" role="menu" aria-label={model.label} onDismiss={dismiss}>
    {model.groups.map((group) => <div key={group.key} className="floating-menu-group" role="group" aria-label={group.title}>
      <div className="floating-menu-title">{group.title}</div>
      {group.options.map((option) => <Button key={option.value} className="floating-menu-item" role="menuitemcheckbox" aria-checked={group.selected === option.value}
        data-floating-kind={group.key} data-floating-value={option.value}
        onClick={(event) => { event.stopPropagation(); floatingMenuStore.getState().commands?.select(group.key, option.value); }}>
        <span className="floating-menu-check" aria-hidden="true"><MenuCheck /></span><span className="floating-menu-item-label">{option.label}</span>
      </Button>)}
    </div>)}
  </MenuSurface>;
  if (model.type === 'filter') return <MenuSurface className="floating-listbox" role="listbox" aria-label={model.label} onDismiss={dismiss}>
    {model.options.map((option) => <Button key={option.value} className={`floating-listbox-option${model.selected === option.value ? ' is-selected' : ''}`} role="option" aria-selected={model.selected === option.value}
      data-floating-kind={model.kind} data-floating-value={option.value}
      onClick={(event) => { event.stopPropagation(); floatingMenuStore.getState().commands?.select(model.kind, option.value); }}>
      <span className="floating-listbox-check" aria-hidden="true"><MenuCheck /></span><span className="floating-listbox-option-label">{option.label}</span>
    </Button>)}
  </MenuSurface>;
  const items = [{ tag: '', label: 'All tags', count: null }, ...model.tags.map((tag) => ({ ...tag, label: tag.tag }))];
  const message = model.loading && !model.loaded ? 'Loading tags…'
    : model.loaded && !model.tags.length ? 'No tags yet — use a card\'s “Add tag” action.' : '';
  return <MenuSurface className="floating-listbox" role="listbox" aria-label="Filter by tag" style={{ minWidth: '220px' }} onDismiss={dismiss}>
    {items.filter((item) => !item.tag || !message).map((item) => <Button key={item.tag} className={`floating-listbox-option${item.tag === model.selected ? ' is-selected' : ''}`} role="option" aria-selected={item.tag === model.selected}
      data-tag-filter-value={item.tag} onClick={(event) => { event.stopPropagation(); floatingMenuStore.getState().commands?.selectTag(item.tag); }}>
      <span className="floating-listbox-check" aria-hidden="true"><MenuCheck /></span><span className="floating-listbox-option-label">{item.label}</span>
      {item.count !== null && <span className="floating-listbox-option-meta" style={{ marginLeft: 'auto', color: 'var(--files-ink-secondary,#888)', fontSize: '11px' }}>{item.count}</span>}
    </Button>)}
    {message && <div className="floating-listbox-empty" style={{ padding: '8px 14px', color: 'var(--files-ink-secondary,#888)', fontSize: '12px' }}>{message}</div>}
  </MenuSurface>;
}
