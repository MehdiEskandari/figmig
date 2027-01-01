import { Button, MenuSurface } from '@figmig/ui';
import type { HelpMenuModel } from '../../features/menus/account-menu-model';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
export function HelpMenu({ model }: { model: HelpMenuModel }) {
  return <MenuSurface className="help-popover" role="menu" aria-label="Help and resources" onDismiss={() => floatingMenuStore.getState().commands?.dismiss()}>
    {model.items.map((item, index) => item.separator ? <div key={index} className="help-popover-separator" role="separator" />
      : <Button key={item.id} className="help-popover-item is-coming-soon" role="menuitem" data-utility-action={item.id} disabled aria-disabled="true" aria-label={`${item.label}, coming soon`} title="Coming soon"><span className="help-popover-item-label">{item.label}</span></Button>)}
  </MenuSurface>;
}
