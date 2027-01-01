import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { helpMenuStore as store } from '../../features/help-menu/store';
import { helpMenuItems, helpMenuSelectableItems } from '../../features/help-menu/data';
import { HelpIcon } from '../atoms/HelpIcon';
import { HelpMenuItem } from '../molecules/HelpMenuItem';

export function HelpWidget() {
  const state = useStore(store);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'trigger') trigger.current?.focus({ preventScroll: true });
    else if (state.open && state.focused !== null) menu.current?.querySelectorAll<HTMLElement>('[data-help-widget-link], [data-help-widget-action]')[state.focused]?.focus({ preventScroll: true });
  }, [state.focus]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) store.getState().close(); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); store.getState().close({ focusTrigger: true }); }
    };
    document.addEventListener('click', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', outside); document.removeEventListener('keydown', escape); };
  }, [state.open]);
  function triggerKeyboard(event: KeyboardEvent) {
    // While the desktop menu owns focus, keystrokes belong to it rather than
    // the canvas behind it, including otherwise-unhandled Delete/tool keys.
    if (state.open) {
      event.stopPropagation();
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    }
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); event.stopPropagation(); state.openMenu({ focus: 'first' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault(); event.stopPropagation(); state.openMenu({ focus: 'last' });
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); state.close();
    }
  }
  function menuKeyboard(event: KeyboardEvent) {
    // Native button/anchor activation must still run, but no menu key may
    // reach global editor shortcuts. The drawer lives outside this subtree.
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); state.close({ focusTrigger: true }); }
    else if (event.key === 'Tab') state.close();
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); state.navigate(event.key);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    else if (event.key === ' ' && event.target instanceof HTMLAnchorElement) {
      // Space activates a menu link once instead of scrolling the document.
      event.preventDefault(); event.target.click();
    }
  }
  return <div ref={root} className="help-widget-root" id="help-widget-root" data-testid="bottom-right-tools-container" data-editor-help-menu="react">
    <div className="help-widget-toolbar" data-testid="buzz-help-and-zoom-menu" role="toolbar" aria-orientation="horizontal" aria-label="Help/zoom toolbar">
      <Button ref={trigger} className="help-widget-button" id="help-widget-button" aria-label="Help" aria-haspopup="menu"
        aria-expanded={state.open} aria-controls={state.open ? 'help-widget-menu-list' : undefined} disabled={!state.ready}
        data-testid="help-widget-button" data-tooltip="Help and resources" data-tooltip-hide-immediately="true" data-tooltip-show-above="true"
        data-tooltip-show-immediately="true" data-tooltip-submenu-open={state.open ? 'true' : 'false'} data-tooltip-type="text" title="Help and resources"
        onClick={() => state.toggle()} onKeyDown={triggerKeyboard}><HelpIcon /></Button>
      <div className="help-widget-menu menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp"
        id="help-widget-menu" tabIndex={0} role="presentation" data-fpl-menu-container="true" hidden={!state.open} onKeyDown={menuKeyboard}>
        <ul ref={menu} className="menu-primitive__list__i3VRn" id="help-widget-menu-list" tabIndex={-1} role="menu"
          aria-labelledby="help-widget-button" aria-orientation="vertical">
          {helpMenuItems.map((item, index) => item === 'separator' ? <li className="menu__separator__asdZB" role="separator" key={`separator-${index}`} />
            : <HelpMenuItem key={item.action || item.href} item={item} onFocus={() => state.focusItem(helpMenuSelectableItems.indexOf(item))}
              onSelect={() => item.action ? state.runAction(item.action) : state.close()} />)}
        </ul>
      </div>
    </div>
  </div>;
}
