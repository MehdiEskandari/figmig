import type { MainMenuItem as Item, MainMenuLevel } from '../../features/main-menu/types';
import { MenuCheck } from '../atoms/MenuCheck';
import { MainMenuChevron } from '../atoms/MainMenuChevron';
interface Props { item: Item; level: MainMenuLevel; index: number; focused: boolean; child: boolean; expanded: boolean; onHover(): void; onFocus(): void; onSelect(): void }
export function MainMenuItem({ item, level, index, focused, child, expanded, onHover, onFocus, onSelect }: Props) {
  const root = level === 'main', checked = !child && typeof item.checked === 'boolean';
  const shortcut = item.shortcut && <span className="menu__trail__fEaqN"><span className="menu__subText__0OMd9" aria-hidden="true">{item.shortcut}</span></span>;
  return <li role={checked ? 'menuitemcheckbox' : 'menuitem'} aria-checked={checked ? item.checked : undefined} aria-disabled={item.disabled || undefined} tabIndex={focused && !item.disabled ? 0 : -1}
    className={`menu__item__Tl2MO${!root && child ? ' menu__subtriggerItem__iLXtd' : ''}${checked ? ' menu__selectItem__I9GzL' : ''}`}
    aria-haspopup={child ? 'menu' : undefined} aria-expanded={child ? expanded : undefined} aria-controls={child ? root ? 'sidebar-main-submenu' : 'sidebar-main-nested-submenu' : undefined}
    data-sidebar-main-index={index} data-sidebar-main-menu-action={root ? item.action : undefined} data-sidebar-main-open={root ? expanded : undefined}
    data-sidebar-main-submenu-label={!root ? item.label : undefined} data-sidebar-main-child-menu={!root ? item.childMenu : undefined} data-sidebar-main-item-action={!root ? item.action : undefined}
    data-fpl-selected={!root && child ? expanded : undefined} data-fpl-nested-selection={!root && child ? false : undefined} data-sidebar-main-submenu-trigger={!root && child ? true : undefined}
    onMouseMove={onHover} onFocus={onFocus} onClick={event => {
      // The toolbar's document click listener must not dismiss a dialog
      // opened by this very click.
      if (root && item.action === 'quick-actions') event.stopPropagation();
      onSelect();
    }}>
    {root ? <span className="menu__itemText__qcxtq sidebar-main-menu__itemFrame">
      <span className="sidebar-main-menu__iconSlot" aria-hidden="true">{item.action === 'quick-actions' && <svg width="24" height="24" fill="none" viewBox="0 0 24 24"><path fill="currentColor" d="M11.5 6a5.5 5.5 0 0 1 4.226 9.019l2.127 2.127a.5.5 0 1 1-.707.707l-2.127-2.127A5.5 5.5 0 1 1 11.5 6m0 1a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9" /></svg>}</span>
      <span className="sidebar-main-menu__label">{item.label}</span>
      {item.shortcut && <span className="sidebar-main-menu__shortcut" aria-hidden="true">{item.shortcut}</span>}
      {child && <MainMenuChevron root />}
    </span> : child ? <span className="menu__itemText__qcxtq menu__subtrigger__bzQWF"><span className="menu__subTriggerText__j8Zgp">{item.label}</span><MainMenuChevron /></span>
      : <span className={`menu__itemText__qcxtq${checked ? ' menu__selectItemText__m9o3C' : ''}`}>{checked && <MenuCheck />}{item.label}{shortcut}</span>}
  </li>;
}
