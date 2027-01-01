import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { TOOL_GROUPS } from '../../features/quick-toolbar/catalog';
import { sameToolbarOwner, toolbarCommandAllowed, toolbarRovingIndex } from '../../features/quick-toolbar/policy';
import { quickToolbarStore as toolbar } from '../../features/quick-toolbar/store';
import type { QuickToolbarSnapshot, ToolbarContext } from '../../features/quick-toolbar/types';
import { QuickToolbarIcon } from '../atoms/QuickToolbarIcon';
import { SidebarIcon } from '../atoms/SidebarIcon';

function canShowTools(snapshot: QuickToolbarSnapshot | null): snapshot is QuickToolbarSnapshot {
  return !!snapshot && !(snapshot.vector.visible && !snapshot.vector.coexist);
}

interface MenuProps {
  snapshot: QuickToolbarSnapshot;
  scope: ToolbarContext;
  close: () => void;
}

export function SidebarToolItems({ snapshot, scope, close }: MenuProps) {
  return TOOL_GROUPS.flatMap(group => group.items.map((item, index) => {
    const command = { kind: 'group', group: group.key, value: item.id } as const;
    if (!toolbarCommandAllowed(snapshot, command)) return null;
    const active = snapshot.activeTool === group.key && snapshot.groups[group.key] === item.id;
    return <button key={group.key + '/' + item.id} role="menuitemradio" aria-checked={active}
      className={index === 0 ? 'is-group-start' : ''} type="button" tabIndex={-1}
      onClick={() => {
        toolbar.getState().publish();
        const live = toolbar.getState();
        close();
        if (live.scope && sameToolbarOwner(scope, live.scope) && canShowTools(live.snapshot)
          && live.snapshot.mode === snapshot.mode && live.snapshot.readonly === snapshot.readonly) {
          void live.dispatch(command);
        }
      }}>
      <QuickToolbarIcon name={item.icon} />
      {item.label}
      {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
    </button>;
  }));
}

export function SidebarTools() {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState<{ scope: ToolbarContext; mode: string; readonly: boolean; last: boolean } | null>(null);
  const available = useStore(toolbar, state => canShowTools(state.snapshot));
  const snapshot = useStore(toolbar, state => opened ? state.snapshot : null);
  const scope = useStore(toolbar, state => opened ? state.scope : null);
  const visible = !!(opened && available && snapshot?.mode === opened.mode
    && snapshot.readonly === opened.readonly && scope && sameToolbarOwner(opened.scope, scope));

  function close() {
    setOpened(null);
    trigger.current?.focus({ preventScroll: true });
  }
  function open(last = false) {
    toolbar.getState().publish();
    const live = toolbar.getState();
    if (!live.scope || !canShowTools(live.snapshot)) return;
    live.closeMenus();
    setOpened({ scope: live.scope, mode: live.snapshot.mode, readonly: live.snapshot.readonly, last });
  }

  useLayoutEffect(() => {
    if (!opened) return;
    const panel = menu.current, button = trigger.current;
    if (!visible || !panel || !button) {
      setOpened(null);
      return;
    }
    const position = () => {
      const anchor = button.getBoundingClientRect();
      panel.style.top = Math.max(8, Math.min(anchor.top, window.innerHeight - panel.offsetHeight - 8)) + 'px';
      panel.style.left = Math.max(8, Math.min(anchor.right + 4, window.innerWidth - panel.offsetWidth - 8)) + 'px';
    };
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) setOpened(null);
    };
    position();
    const target = opened.last ? panel.lastElementChild : panel.querySelector('[aria-checked="true"]') || panel.firstElementChild;
    if (target instanceof HTMLElement) target.focus();
    window.addEventListener('resize', position);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss, true);
    return () => {
      window.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss, true);
    };
  }, [opened, visible]);

  return <>
    <button ref={trigger} className={'sidebar-left-rail-button' + (visible ? ' is-open' : '')}
      type="button" aria-label="Tools" title="Tools" aria-haspopup="menu" aria-expanded={visible}
      aria-controls={visible ? id : undefined} disabled={!available}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          open(event.key === 'ArrowUp');
        }
      }}
      onClick={() => visible ? close() : open()}>
      <span className="sidebar-left-rail-icon-shell" aria-hidden="true"><SidebarIcon name="tools" /></span>
      <span className="sidebar-left-rail-label" aria-hidden="true">Tools</span>
    </button>
    {visible && snapshot && opened && createPortal(
      <div id={id} ref={menu} className="sidebar-tools-menu" role="menu" aria-label="Tools"
        onKeyDown={event => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') event.preventDefault();
            close();
          } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const rows = [...event.currentTarget.querySelectorAll('button')];
            const index = rows.indexOf(event.target as HTMLButtonElement);
            rows[toolbarRovingIndex(rows.length, index, event.key)]?.focus();
          }
        }}>
        <SidebarToolItems snapshot={snapshot} scope={opened.scope} close={() => setOpened(null)} />
      </div>, document.body)}
  </>;
}
