import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { MenuCheck } from '../atoms/MenuCheck';
interface Props extends Omit<ComponentPropsWithoutRef<'li'>, 'onSelect'> { label: string; shortcut?: string; checked?: boolean; radio?: boolean; submenu?: boolean; leading?: ReactNode; onSelect(): void }
export function ViewMenuItem({ label, shortcut, checked, radio, submenu, leading, tabIndex = -1, onSelect, ...props }: Props) {
  return <li {...props} role={checked === undefined ? 'menuitem' : radio ? 'menuitemradio' : 'menuitemcheckbox'} tabIndex={tabIndex} aria-checked={checked}
    className={`menu__item__Tl2MO${checked !== undefined ? ' menu__selectItem__I9GzL' : ''}${submenu ? ' menu__subtriggerItem__iLXtd' : ''}`}
    onClick={onSelect} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelect(); } }}>
    <span className={`menu__itemText__qcxtq${checked !== undefined ? ' menu__selectItemText__m9o3C' : ''}${submenu ? ' menu__subtrigger__bzQWF' : ''}`}>
      {checked !== undefined && <MenuCheck />}{leading && <span className="menu__lead__EftIO" aria-hidden="true">{leading}</span>}<span className={submenu ? 'menu__subTriggerText__j8Zgp' : undefined}>{label}</span>
      {shortcut && <span className="menu__trail__fEaqN"><span className="menu__subText__0OMd9" aria-hidden="true">{shortcut}</span></span>}
      {submenu && <span className="menu__iconContainer__aYOvR"><svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d="M11.146 9.646a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1 0 .708l-2 2a.5.5 0 0 1-.708-.708L12.793 12l-1.647-1.646a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg></span>}
    </span>
  </li>;
}
