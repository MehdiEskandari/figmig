import type { MouseEvent,FocusEvent } from 'react';
import type {EditorContextMenuAction as Action,EditorContextMenuLevel as Level} from '../../features/context-menu/types';
import {EditorContextMenuIcon} from '../atoms/EditorContextMenuIcon';
import {EditorContextMenuChevron} from '../atoms/EditorContextMenuChevron';
interface Props {item:Action;level:Level;focused:boolean;expanded:boolean;onHover(event:MouseEvent<HTMLButtonElement>|FocusEvent<HTMLButtonElement>):void;onActivate(event:MouseEvent<HTMLButtonElement>):void}
export function EditorContextMenuItem({item,level,focused,expanded,onHover,onActivate}:Props) {
  return <button type="button" className={`${item.active||expanded?'is-active':''}${item.danger?' is-danger':''}`.trim()} role={item.role} tabIndex={focused&&!item.disabled?0:-1}
    data-editor-context-key={item.key} data-context-action={item.action} data-context-id={item.id} data-context-hint={item.hint||undefined} data-context-target-page={item.targetPageId||undefined} data-context-submenu={item.submenu?'true':undefined}
    aria-haspopup={item.submenu?'menu':undefined} aria-expanded={item.submenu?expanded:undefined} aria-controls={item.submenu?(level===0?'context-submenu':'context-nested-submenu'):undefined}
    aria-keyshortcuts={item.ariaKeyshortcuts||undefined} aria-label={item.ariaLabel||undefined} aria-disabled={item.disabled} aria-checked={item.role==='menuitemcheckbox'?item.checked:undefined}
    onMouseOver={onHover} onFocus={onHover} onClick={onActivate}>
    <span className="context-menu-item-row">{(item.icon||item.iconSpace)&&<span className="context-menu-item-icon" aria-hidden="true">{item.icon&&<EditorContextMenuIcon name={item.icon}/>}</span>}<span className="context-menu-item-text">{item.label}</span>
      {(item.shortcut.length>0||item.submenu)&&<span className="context-menu-item-right">{item.shortcut.length>0&&<span className="context-menu-shortcut" aria-hidden="true"><span className="context-menu-shortcut-key">{item.shortcut.join('')}</span></span>}{item.submenu&&<EditorContextMenuChevron/>}</span>}
    </span>
  </button>;
}
