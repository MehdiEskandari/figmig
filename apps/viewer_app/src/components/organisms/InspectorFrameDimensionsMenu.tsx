import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore, type StoreApi } from 'zustand';
import type { FrameDimensionsState } from '../../features/inspector-frame-dimensions/store';
import { FrameDimensionsMenuIcon } from '../atoms/FrameDimensionsMenuIcon';
import { FrameDimensionsMenuItem } from '../molecules/FrameDimensionsMenuItem';

export function InspectorFrameDimensionsMenu({ store }: { store: StoreApi<FrameDimensionsState> }) {
  const state = useStore(store, value => value), { menu, snapshot } = state;
  const root = useRef<HTMLDivElement>(null), scroll = useRef<HTMLDivElement>(null);
  const [arrows, setArrows] = useState({ up: false, down: true });
  const syncScroll = () => { const node = scroll.current; if (node) setArrows({ up: node.scrollTop > 8,
    down: node.scrollTop < Math.max(node.scrollHeight - node.clientHeight, 0) - 8 }); };
  useLayoutEffect(() => {
    let frame = 0;
    const key = (event: KeyboardEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('#inspector-body [data-design-menu-trigger="frame-presets"]') : null;
      if (!anchor || !['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();event.stopImmediatePropagation();
      if (event.key === 'Enter' || event.key === ' ' || !store.getState().menu) anchor.click();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const token = store.getState().token, last = event.key === 'ArrowUp';cancelAnimationFrame(frame);
        const focus = () => {
          store.getState().publish();if (!token || store.getState().token !== token) return;
          const buttons = root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
          buttons?.[last ? buttons.length - 1 : 0]?.focus();
        };
        if (root.current) focus();else frame = requestAnimationFrame(focus);
      }
    };
    document.addEventListener('keydown', key, true);
    return () => { cancelAnimationFrame(frame);document.removeEventListener('keydown', key, true); };
  }, [store]);
  useLayoutEffect(() => {
    if (!menu) return;
    syncScroll();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)
      && !menu.anchor.contains(event.target as Node)) store.getState().close(); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); store.getState().close();
        if (menu.anchor.isConnected) menu.anchor.focus({ preventScroll: true }); }
      else if (event.target === menu.anchor && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();event.stopImmediatePropagation();
        const buttons = root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        const index = event.key === 'ArrowUp' || event.key === 'End' ? (buttons?.length || 1) - 1 : 0;
        buttons?.[index]?.focus();
      }
    };
    const reposition = (event: Event) => {
      const target = event.target;
      if (event.type === 'resize' || target === window || target === document
        || target instanceof Element && target.contains(menu.anchor)) store.getState().close();
    };
    const observer = new MutationObserver(() => { if (!menu.anchor.isConnected) store.getState().close(); });
    observer.observe(document.getElementById('inspector-body') || document.body, { childList: true, subtree: true });
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true);
    window.addEventListener('resize', reposition); window.addEventListener('scroll', reposition, true);
    return () => { observer.disconnect();document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', reposition); window.removeEventListener('scroll', reposition, true); };
  }, [menu, store]);
  if (!menu || !snapshot) return null;
  const preset = state.selection?.identity === snapshot.identity ? state.selection.key : '';
  return createPortal(<div className="design-flyout-root" data-inspector-frame-dimensions-host="react" data-design-readonly-allowed="true"
    onPointerDown={event => event.stopPropagation()}>
    <div ref={root} className="design-flyout-popover design-frame-menu-popover" data-inspector-frame-dimensions-menu="true"
    style={{ left: menu.left, top: menu.top }} onClick={event => event.stopPropagation()} onKeyDown={event => {
      event.stopPropagation();
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); const buttons = Array.from(root.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next]?.focus();
      } else if (event.key === 'Tab') store.getState().close();
    }}>
    <div ref={scroll} className="design-frame-menu-scroll" data-design-frame-menu-scroll="true" onScroll={syncScroll}>
      <ul className="design-frame-menu-list" role="menu" aria-orientation="vertical" aria-label="Frame Dimension Presets">
        <div className="design-frame-menu-scroll-arrow design-frame-menu-scroll-arrow--up" data-design-frame-scroll="up" data-scroll-visible={arrows.up} aria-hidden="true"
          onClick={() => scroll.current?.scrollBy({ top: -176, behavior: 'smooth' })} />
        <ul className="design-frame-menu-group" role="group" aria-labelledby="design-frame-menu-layout-group">
          <li id="design-frame-menu-layout-group" role="none" className="inspector-visually-hidden">Frame Layout Options</li>
          {snapshot.layouts.map(option => <FrameDimensionsMenuItem key={option.value} {...option} kind="layout"
            active={snapshot.layout === option.value} disabled={snapshot.layout !== option.value} choose={() => {}} />)}
        </ul>
        {snapshot.groups.map((group, index) => <ul key={group.id} className="design-frame-menu-group" role="group" aria-labelledby={`design-frame-menu-group-${index + 1}`}>
          <li id={`design-frame-menu-group-${index + 1}`} role="none" className="inspector-visually-hidden">{group.heading}</li>
          {group.items.map(item => <FrameDimensionsMenuItem key={item.key} label={item.label} value={item.key} kind="preset"
            active={preset === item.key} disabled={!snapshot.editable} dimensions={[item.width, item.height]} choose={() => store.getState().choose(item.key)} />)}
        </ul>)}
        <div className="design-frame-menu-scroll-arrow design-frame-menu-scroll-arrow--down" data-design-frame-scroll="down" data-scroll-visible={arrows.down} aria-hidden="true"
          onClick={() => scroll.current?.scrollBy({ top: 176, behavior: 'smooth' })}><FrameDimensionsMenuIcon name="down" /></div>
      </ul>
    </div>
    </div>
  </div>, document.body);
}
