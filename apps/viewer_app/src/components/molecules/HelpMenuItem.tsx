import { Button } from '@figmig/ui';
import type { HelpMenuItem as Item } from '../../features/help-menu/types';

export function HelpMenuItem({ item, onFocus, onSelect }: { item: Item; onFocus(): void; onSelect(): void }) {
  const text = <span className="menu__itemText__qcxtq">{item.label}{item.shortcut &&
    <span className="menu__trail__fEaqN"><span className="menu__subText__0OMd9" aria-hidden="true">{item.shortcut}</span></span>}
  </span>;
  if (item.href) return <a className="menu__item__Tl2MO" role="menuitem" href={item.href} rel={item.rel} target="_blank"
    data-help-widget-link="true" onFocus={onFocus} onClick={onSelect}>{text}</a>;
  return <div className="help-widget-menu-item-shell">
    <Button className="menu__item__Tl2MO help-widget-menu-button" role="menuitem" data-help-widget-action={item.action}
      aria-keyshortcuts={item.ariaKeyshortcuts} onFocus={onFocus} onClick={onSelect}>{text}</Button>
  </div>;
}
