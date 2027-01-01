import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button, Input } from '@figmig/ui';
import { viewOptionsStore as store } from '../../features/view-options/store';
import type { ViewSubmenu, ViewToggle, ZoomAction } from '../../features/view-options/types';
import { ViewMenuItem } from '../molecules/ViewMenuItem';

const menuClass = 'menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp';
const zoomItems: readonly [ZoomAction, string, string?, number?][] = [
  ['zoom-in', 'Zoom in', '⌘+'], ['zoom-out', 'Zoom out', '⌘−'], ['zoom-fit', 'Zoom to fit', '⇧1'],
  ['zoom-50', 'Zoom to 50%', '', 50], ['zoom-100', 'Zoom to 100%', '⌘0', 100], ['zoom-200', 'Zoom to 200%', '', 200],
];
const toggles: readonly [ViewToggle, string, string?][] = [
  ['pixel-grid', 'Pixel grid', '⇧′'], ['snap-pixel-grid', 'Snap to pixel grid', '⇧⌘′'],
  ['layout-guides', 'Layout guides', '⇧G'], ['rulers', 'Rulers', '⇧R'],
  ['multiplayer-cursors', 'Multiplayer cursors', '⌥⌘\\'], ['property-labels', 'Property labels'], ['comments', 'Comments', '⇧C'],
];
const outlines: readonly [ViewToggle, string, string?][] = [['show-outlines', 'Show outlines', '⇧⌘O'], ['outlines-hidden-layers', 'Include hidden layers'], ['outlines-object-bounds', 'Include object bounds']];
const Separator = () => <li className="menu__separator__asdZB" role="separator" />;

export function ViewOptionsMenu() {
  const state = useStore(store);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), input = useRef<HTMLInputElement>(null);
  const keyboardSubmenu = useRef(false);
  const positionSubmenu = () => {
    const name = store.getState().submenu;
    if (!name || !root.current) return;
    const menu = root.current.querySelector<HTMLElement>('#inspector-zoom-menu');
    const item = root.current.querySelector<HTMLElement>(`[data-zoom-menu-submenu="${name}"]`);
    const panel = root.current.querySelector<HTMLElement>(`[data-zoom-submenu-panel="${name}"]`);
    if (!menu || !item || !panel) return;
    panel.style.top = `${menu.offsetTop + item.getBoundingClientRect().top - menu.getBoundingClientRect().top - 4}px`;
    panel.style.right = `${menu.getBoundingClientRect().width + 8}px`;
  };
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'trigger') trigger.current?.focus();
    else if (state.open) { input.current?.focus(); input.current?.select(); }
  }, [state.focus]);
  useLayoutEffect(() => {
    positionSubmenu();
    if (state.submenu && keyboardSubmenu.current) {
      root.current?.querySelector<HTMLElement>(`[data-zoom-submenu-panel="${state.submenu}"] [role^="menuitem"]`)?.focus();
      keyboardSubmenu.current = false;
    }
  }, [state.open, state.submenu]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) store.getState().close(); };
    document.addEventListener('click', outside); window.addEventListener('resize', positionSubmenu);
    return () => { document.removeEventListener('click', outside); window.removeEventListener('resize', positionSubmenu); };
  }, [state.open]);
  function keyboard(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); state.close({ focusTrigger: true }); return; }
    if (event.key === 'Tab') { state.close(); return; }
    const target = event.target as HTMLElement;
    const name = target.dataset.zoomMenuSubmenu as ViewSubmenu | undefined;
    if (event.key === 'ArrowRight' && name) {
      event.preventDefault(); event.stopPropagation();
      if (state.submenu === name) root.current?.querySelector<HTMLElement>(`[data-zoom-submenu-panel="${name}"] [role^="menuitem"]`)?.focus();
      else { keyboardSubmenu.current = true; state.showSubmenu(name); }
      return;
    }
    if (event.key === 'ArrowLeft' && state.submenu) {
      event.preventDefault(); event.stopPropagation(); root.current?.querySelector<HTMLElement>(`[data-zoom-menu-submenu="${state.submenu}"]`)?.focus(); state.showSubmenu(''); return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const menu = target.closest('[role="menu"]');
    if (!menu) return;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]'));
    if (!items.length) return;
    const index = items.indexOf(target);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (index + 1) % items.length : (index <= 0 ? items.length : index) - 1;
    event.preventDefault(); event.stopPropagation(); items[next]?.focus();
  }
  function submenu(name: Exclude<ViewSubmenu, ''>, label: string) {
    return <ViewMenuItem key={name} id={`zoom-submenu-trigger-${name}`} label={label} submenu aria-haspopup="menu" aria-expanded={state.submenu === name}
      aria-controls={`inspector-zoom-submenu-${name}`} data-zoom-menu-submenu={name} data-fpl-selected={state.submenu === name ? 'true' : 'false'}
      onMouseMove={() => state.showSubmenu(name)} onSelect={() => state.showSubmenu(state.submenu === name ? '' : name)} />;
  }
  function toggle(row: readonly [ViewToggle, string, string?]) {
    const [id, label, shortcut] = row;
    return <ViewMenuItem key={id} label={label} shortcut={shortcut} checked={state.snapshot.toggles[id]} data-zoom-menu-toggle={id}
      onMouseMove={() => state.showSubmenu('')} onSelect={() => state.toggle(id)} />;
  }
  return <div ref={root} data-editor-view-options="react" onKeyDown={keyboard} style={{ display: 'contents' }}>
    <Button ref={trigger} className="inspector-zoom-button" id="inspector-zoom-trigger" disabled={!state.ready} aria-haspopup="menu" aria-expanded={state.open} aria-controls="inspector-zoom-menu" data-zoom-menu-trigger=""
      onClick={event => { event.preventDefault(); state.toggleMenu(); }}>
      <span className="zoom-value" id="zoom-value">{state.snapshot.percent}%</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.768 6.768a.5.5 0 0 1 .707.707l-2.12 2.121a.5.5 0 0 1-.708 0L5.525 7.475a.5.5 0 0 1 .708-.707L8 8.535z" /></svg>
    </Button>
    <div className={`inspector-zoom-menu ${menuClass}`} id="inspector-zoom-menu" tabIndex={-1} hidden={!state.open} onScroll={positionSubmenu}>
      <ul className="menu-primitive__list__i3VRn" role="menu" aria-labelledby="inspector-zoom-trigger" aria-orientation="vertical">
        <li className="inspector-zoom-menu-inputRow" role="presentation" onMouseMove={() => state.showSubmenu('')}><div className="zoom_menu--zoomInputContainer--7vCEd">
          <label htmlFor="inspector-zoom-input" className="inspector-visually-hidden">Zoom/view options</label>
          <Input ref={input} className="input--input--QtrL6 zoom_menu--input---pn3q input--darkInput--bPXl6 zoom_menu--normalizeFont--jOkOm" dir="auto" id="inspector-zoom-input" value={state.draft}
            onChange={event => state.edit(event.target.value)} onFocus={() => state.setEditing(true)} onBlur={() => state.setEditing(false)}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); state.commit(); } }} />
        </div></li><Separator />
        {zoomItems.map(([action, label, shortcut, percent]) => <ViewMenuItem key={action} label={label} shortcut={shortcut} checked={percent === undefined ? undefined : state.snapshot.percent === percent}
          data-zoom-menu-action={action} data-zoom-menu-preset={percent} onMouseMove={() => state.showSubmenu('')} onSelect={() => state.zoom(action)} />)}
        <Separator />{submenu('pixel-preview', 'Pixel preview')}{toggles.slice(0, 4).map(toggle)}{submenu('outlines', 'Outlines')}{toggles.slice(4, 6).map(toggle)}<Separator />{toggles.slice(6).map(toggle)}
      </ul>
    </div>
    {(['pixel-preview', 'outlines'] as const).map(name => <section key={name} className={`inspector-zoom-submenu inspector-zoom-submenu--${name} ${menuClass}`} id={`inspector-zoom-submenu-${name}`} data-zoom-submenu-panel={name}
      aria-labelledby={`zoom-submenu-trigger-${name}`} tabIndex={-1} hidden={!state.open || state.submenu !== name}>
      <ul className="menu-primitive__list__i3VRn" role="menu" aria-labelledby={`zoom-submenu-trigger-${name}`} aria-orientation="vertical">
        {name === 'pixel-preview' ? (['disabled', '1x', '2x'] as const).map(mode => <ViewMenuItem key={mode} label={mode === 'disabled' ? 'Disabled' : mode} shortcut={mode !== '2x' ? '⇧⌘P' : undefined} checked={state.snapshot.pixelPreview === mode} radio
          data-zoom-submenu-choice="pixel-preview" data-zoom-submenu-value={mode} onSelect={() => state.preview(mode)} />)
          : outlines.map(([id, label, shortcut], index) => <Fragment key={id}>
            {index === 1 && <Separator />}
            <ViewMenuItem label={label} shortcut={shortcut} checked={state.snapshot.toggles[id]}
              data-zoom-submenu-toggle={id} onSelect={() => state.toggle(id)} />
          </Fragment>)}
      </ul>
    </section>)}
  </div>;
}
