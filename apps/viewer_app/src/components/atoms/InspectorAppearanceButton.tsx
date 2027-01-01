import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import type { AppearanceCommand, AppearanceMenu } from '../../features/inspector-appearance/types';
import { appearanceMenuKey } from '../../features/inspector-appearance/policy';
import { inspectorAppearanceStore } from '../../features/inspector-appearance/store';
import { isolateAppearanceButtonKey } from '../../features/inspector-appearance/interactions';
import { InspectorAppearanceIcon } from './InspectorAppearanceIcon';
export function InspectorAppearanceButton({ label, icon, command, className, disabled = false }: { label: string; icon: string; command: AppearanceCommand; className: string; disabled?: boolean }) {
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  return <button type="button" className={className} title={label} aria-label={label} disabled={!enabled || disabled}
    onKeyDown={isolateAppearanceButtonKey} onClick={() => inspectorAppearanceStore.getState().execute(command)}><InspectorAppearanceIcon name={icon} /></button>;
}
export function InspectorAppearanceMenuTrigger({ label, menu, className, children, disabled = false }: { label: string; menu: AppearanceMenu; className: string; children: ReactNode; disabled?: boolean }) {
  const key = appearanceMenuKey(menu), open = useStore(inspectorAppearanceStore, state => state.menus.some(entry => appearanceMenuKey(entry.descriptor) === key));
  const enabled = useStore(inspectorAppearanceStore, state => state.scope?.editable === true);
  return <button type="button" className={className} title={label} aria-label={label} disabled={!enabled || disabled}
    role={menu.kind === 'variable-mode' ? 'combobox' : undefined} aria-haspopup={menu.kind === 'smoothing' || menu.kind === 'visibility-variables' ? 'dialog' : menu.kind === 'variable-mode' && menu.source === 'row' ? 'listbox' : 'menu'}
    aria-expanded={open} data-inspector-appearance-focus={`menu:${key}`}
    onClick={event => inspectorAppearanceStore.getState().openMenu(menu, event.currentTarget.getBoundingClientRect(), event.detail === 0)}
    onKeyDown={event => {
      isolateAppearanceButtonKey(event);
      if (event.key === 'ArrowDown' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();event.stopPropagation();inspectorAppearanceStore.getState().openMenu(menu, event.currentTarget.getBoundingClientRect(), true);
      }
    }}>{children}</button>;
}
