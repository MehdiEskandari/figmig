import type { ProjectMenuItem as Item, ProjectMenuLevel } from '../../features/project-menu/types';
import { MenuCheck } from '../atoms/MenuCheck';
import { MainMenuChevron } from '../atoms/MainMenuChevron';
interface Props { item: Item; level: ProjectMenuLevel; focused: boolean; expanded: boolean; onFocus(): void; onHover(): void; onSelect(): void }
export function ProjectMenuItem({ item, level, focused, expanded, onFocus, onHover, onSelect }: Props) {
  const checked = typeof item.checked === 'boolean';
  return <li className={`menu__item__Tl2MO${item.submenu ? ' menu__subtriggerItem__iLXtd' : ''}${checked ? ' menu__selectItem__I9GzL' : ''}`}
    id={item.submenu ? `sidebar-project-submenu-trigger-${item.submenu}` : undefined} role={checked ? 'menuitemradio' : 'menuitem'} tabIndex={focused && !item.disabled && !item.hidden ? 0 : -1}
    hidden={item.hidden} aria-disabled={item.disabled || undefined} aria-checked={checked ? item.checked : undefined}
    aria-haspopup={item.submenu ? 'menu' : undefined} aria-expanded={item.submenu ? expanded : undefined} aria-controls={item.submenu ? `sidebar-project-submenu-${item.submenu}` : undefined}
    data-fpl-selected={item.submenu ? expanded : undefined} data-fpl-nested-selection={item.submenu ? false : undefined}
    data-project-menu-id={item.id} data-sidebar-project-menu-action={level === 'main' && item.id !== 'publish-library' ? item.id : undefined} data-sidebar-project-menu-submenu={item.submenu}
    data-export-scale={item.exportScale} data-sidebar-project-submenu-action={item.action === 'add-starred' ? 'add-starred' : undefined}
    data-sidebar-project-color-profile={item.id === 'color-profile-srgb' ? 'srgb' : item.id === 'color-profile-display-p3' ? 'display-p3' : undefined}
    onFocus={onFocus} onMouseMove={onHover} onClick={onSelect}>
    {item.submenu ? <span className="menu__itemText__qcxtq menu__subtrigger__bzQWF" style={{ fontFamily: 'var(--figma-ui-font)' }}><span className="menu__subTriggerText__j8Zgp">{item.label}</span><MainMenuChevron /></span>
      : <span className={`menu__itemText__qcxtq${checked ? ' menu__selectItemText__m9o3C' : ''}`} style={{ fontFamily: 'var(--figma-ui-font)' }}>
        {checked && <MenuCheck />}{checked ? <span>{item.label}</span> : item.label}
        {item.shortcut && <span className="menu__trail__fEaqN"><span className="menu__subText__0OMd9" aria-hidden="true">{item.shortcut}</span></span>}
      </span>}
  </li>;
}
