import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { prototypeLaunchStore as store } from '../../features/prototype-launch/store';
import { PrototypeModeIcon } from '../atoms/PrototypeModeIcon';
import { ViewMenuItem } from '../molecules/ViewMenuItem';

export function PrototypeLaunchMenu() {
  const state = useStore(store);
  const root = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'trigger') trigger.current?.focus({ preventScroll: true });
    else if (state.open) root.current?.querySelector<HTMLElement>(`[data-prototype-view-mode="${state.focused}"]`)?.focus({ preventScroll: true });
  }, [state.focus]);
  useEffect(() => {
    if (!state.open) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) store.getState().close(); };
    document.addEventListener('click', outside);
    return () => document.removeEventListener('click', outside);
  }, [state.open]);
  function keyboard(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); state.close({ focusTrigger: true }); }
    else if (event.key === 'Tab') { event.stopPropagation(); state.close(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); event.stopPropagation(); state.navigate(event.key);
    }
  }
  return <div ref={root} data-editor-prototype-launch="react" style={{ display: 'contents' }}>
    <div className="inspector-present-group" role="group" aria-label="Prototype view">
      <Button className="inspector-present-button inspector-present-button--primary" id="inspector-present-primary" aria-label="Present" disabled={!state.ready}
        onClick={() => state.launch('present', trigger.current)}><PrototypeModeIcon mode="present" /></Button>
      <Button ref={trigger} className="inspector-present-button inspector-present-button--trigger" id="inspector-present-trigger" aria-label="Prototype view" aria-haspopup="menu" aria-expanded={state.open} aria-controls="inspector-prototype-menu" disabled={!state.ready}
        onClick={() => state.toggle()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d="M9.646 11.146a.5.5 0 0 1 .708 0L12 12.793l1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg>
      </Button>
    </div>
    <div className="inspector-prototype-menu menu-primitive__container__5lt-5 menu__container__ZmSkT menu__dark__crKxV menu__allowsIndent__1tnRp" id="inspector-prototype-menu" tabIndex={-1} hidden={!state.open} onKeyDown={keyboard}>
      <ul className="menu-primitive__list__i3VRn" role="menu" aria-labelledby="inspector-present-trigger" aria-orientation="vertical">
        {(['present', 'preview'] as const).map(mode => <ViewMenuItem key={mode} label={mode === 'present' ? 'Present' : 'Preview'} radio checked={state.mode === mode}
          leading={<PrototypeModeIcon mode={mode} />} shortcut={mode === 'present' ? '⌥⌘↩' : '⇧Space'} data-prototype-view-mode={mode}
          tabIndex={state.focused === mode ? 0 : -1} onFocus={() => state.focusItem(mode)} onSelect={() => state.launch(mode, trigger.current)} />)}
      </ul>
    </div>
  </div>;
}
