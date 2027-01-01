import { useStore } from 'zustand';
import type { ReactNode } from 'react';
import type { LayoutCommand, LayoutMenu } from '../../features/inspector-layout/types';
import { inspectorLayoutStore } from '../../features/inspector-layout/store';
import { layoutMenuKey, sameLayoutScope } from '../../features/inspector-layout/policy';
import { InspectorLayoutIcon } from './InspectorLayoutIcon';
function anchorFor(menu: LayoutMenu, target: HTMLElement) {
  const carrier = menu.kind === 'sizing' ? target.closest('.design-input') : null;
  return (carrier || target).getBoundingClientRect();
}
export function InspectorLayoutButton({
  label,
  icon,
  command,
  checked,
  disabled = false,
  onClick,
  focusKey,
}: {
  label: string;
  icon: string;
  command?: LayoutCommand;
  checked?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  focusKey?: string;
}) {
  const enabled = useStore(inspectorLayoutStore, (state) => state.scope?.editable === true);
  return (
    <button
      type="button"
      className={`design-layout-icon-button${checked ? ' is-active' : ''}`}
      aria-label={label}
      title={label}
      role={checked === undefined ? undefined : 'checkbox'}
      aria-checked={checked}
      disabled={!enabled || disabled}
      data-inspector-layout-focus={focusKey}
      onClick={() =>
        onClick ? onClick() : command && inspectorLayoutStore.getState().execute(command)
      }
    >
      <InspectorLayoutIcon name={icon} />
    </button>
  );
}
export function InspectorLayoutMenuTrigger({
  menu,
  label,
  children,
  className = 'design-layout-icon-button',
  nested = false,
  tabIndex,
  popup,
}: {
  menu: LayoutMenu;
  label: string;
  children: ReactNode;
  className?: string;
  nested?: boolean;
  tabIndex?: number;
  popup?: 'listbox' | 'dialog';
}) {
  const key = layoutMenuKey(menu),
    open = useStore(inspectorLayoutStore, (state) =>
      state.menus.some((value) => layoutMenuKey(value.descriptor) === key),
    ),
    scope = useStore(inspectorLayoutStore, (state) => state.scope),
    enabled = scope?.editable === true;
  return (
    <button
      type="button"
      className={`${className}${open ? ' is-open' : ''}${open && className.split(/\s+/).some(value => value === 'design-layout-icon-button' || value === 'design-layout-bound-variable-chip') ? ' is-active' : ''}`}
      style={
        className.split(/\s+/).includes('design-layout-persistent-menu-trigger')
          ? { border: 0, padding: 0, background: 'transparent', color: '#9aa0a7' }
          : undefined
      }
      aria-label={label}
      title={label}
      role={popup === 'dialog' ? undefined : 'combobox'}
      aria-haspopup={popup || 'listbox'}
      aria-controls={
        popup === 'dialog'
          ? undefined
          : menu.kind === 'grid-rows'
            ? 'inspector-layout-grid-rows'
            : `inspector-layout-list:${key}`
      }
      aria-expanded={open}
      disabled={!enabled}
      tabIndex={tabIndex}
      data-inspector-layout-trigger={key}
      data-inspector-layout-focus={`menu:${key}`}
      onClick={(event) =>
        inspectorLayoutStore
          .getState()
          .openMenu(menu, anchorFor(menu, event.currentTarget), event.detail === 0, nested)
      }
      onKeyDown={(event) => {
        if (menu.kind === 'track-sizing' || menu.kind === 'track-fill') {
          if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation();
            return;
          }
          if (menu.kind === 'track-fill' && open && ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            inspectorLayoutStore.getState().readUi();
            let current = inspectorLayoutStore.getState();
            if (!scope || !current.scope?.editable || !sameLayoutScope(scope, current.scope)
              || layoutMenuKey(current.menus.at(-1)?.descriptor ?? { kind: 'settings' }) !== key) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
              current.requestFocus(`field:track:${menu.axis}:${menu.id}`);
            } else {
              current.closeMenu(false, true);
              current.readUi();
              current = inspectorLayoutStore.getState();
              if (current.scope?.editable && sameLayoutScope(scope, current.scope) && !current.menus.length)
                current.requestFocus(`track-cell-carrier:${menu.axis}:${menu.id}:3`);
            }
          }
          return;
        }
        if (event.key === 'Escape' && menu.kind === 'settings' && !open) {
          event.preventDefault();
          event.stopPropagation();
          inspectorLayoutStore.getState().readUi();
          const current = inspectorLayoutStore.getState();
          if (scope && current.scope?.editable && sameLayoutScope(scope, current.scope) && !current.menus.length)
            current.requestFocus('canvas');
          return;
        }
        if (event.key === 'ArrowDown' && !event.metaKey && !event.ctrlKey) {
          event.preventDefault();
          event.stopPropagation();
          inspectorLayoutStore
            .getState()
            .openMenu(menu, anchorFor(menu, event.currentTarget), true, nested);
        }
      }}
    >
      {children}
    </button>
  );
}
