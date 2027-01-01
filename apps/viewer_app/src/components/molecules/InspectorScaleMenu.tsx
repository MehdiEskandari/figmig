import { useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { ScaleState } from '../../features/inspector-scale/store';
import { InspectorScaleIcon } from '../atoms/InspectorScaleIcon';

export function InspectorScaleMenu({ store, trigger }: { store: StoreApi<ScaleState>; trigger: RefObject<HTMLButtonElement | null> }) {
  const state = useStore(store, value => value), { menu, token, snapshot } = state, ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!menu) return;
    ref.current?.querySelectorAll<HTMLButtonElement>('button')[menu.active]?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) {
        store.getState().closeMenu();
        if (document.activeElement === trigger.current) trigger.current?.blur();
      }
    };
    const reposition = (event: Event) => {
      // Input caret scrolling is local to its clipped shell. Only a viewport
      // resize or a scrolling ancestor can move the menu's actual anchor.
      const target = event.target;
      if (event.type === 'resize' || target === window || target === document
        || target instanceof Element && !!trigger.current && target.contains(trigger.current)) store.getState().closeMenu();
    };
    document.addEventListener('pointerdown', outside, true);window.addEventListener('resize', reposition);window.addEventListener('scroll', reposition, true);
    return () => { document.removeEventListener('pointerdown', outside, true);window.removeEventListener('resize', reposition);window.removeEventListener('scroll', reposition, true); };
  }, [!!menu, store, trigger]);
  if (!menu || !token || !snapshot) return null;
  const close = (restoreFocus = false) => { store.getState().closeMenu();if (restoreFocus && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true }); };
  return createPortal(<div ref={ref} className="design-scale-factor-options design-flyout-popover" role="menu" aria-label="Scale options"
    data-inspector-scale-menu="true" style={{ left: menu.left, top: menu.top }} onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button'));
        const old = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (old + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        store.getState().menuActive(index);buttons[index]?.focus({ preventScroll: true });
      } else if (event.key === 'Escape' || event.key === 'Tab') { if (event.key === 'Escape') event.preventDefault();close(event.key === 'Escape'); }
    }}>
    {snapshot.factorOptions.map((value, index) => {
      const selected = Math.abs(snapshot.values.factor - value) < 0.0001;
      return <button key={value} className={`design-scale-factor-option${selected ? ' is-selected' : ''}`} type="button" role="menuitemradio"
        aria-checked={selected} tabIndex={index === menu.active ? 0 : -1} disabled={!snapshot.editable} data-scale-tool-factor-option={value}
        onClick={event => { event.stopPropagation();const anchor = trigger.current;if (anchor) store.getState().command(token, { kind: 'factor', value }, anchor);close(); }}>
        <span className="design-scale-factor-option-content"><InspectorScaleIcon name="check" /><span>{value}x</span></span>
      </button>;
    })}
  </div>, document.body);
}
