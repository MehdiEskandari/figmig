import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { keyboardShortcutsStore as store } from '../../features/keyboard-shortcuts/store';
import { KEYBOARD_SHORTCUT_TABS, KEYBOARD_SHORTCUT_TAB_LOOKUP, KEYBOARD_SHORTCUT_TAB_WIDTHS } from '../../features/keyboard-shortcuts/data';
import { ShortcutColumns } from './ShortcutColumns';
import { KeyboardLayoutPicker } from '../molecules/KeyboardLayoutPicker';
import { hasVisibleShortcutEscapePeer } from '../../features/keyboard-shortcuts/escape-policy';
export function KeyboardShortcutsDrawer() {
  const state = useStore(store), panel = useRef<HTMLDivElement>(null);
  const tab = KEYBOARD_SHORTCUT_TAB_LOOKUP[state.tab]!;
  useLayoutEffect(() => { document.body.classList.toggle('keyboard-shortcuts-open', state.open); return () => document.body.classList.remove('keyboard-shortcuts-open'); }, [state.open]);
  useLayoutEffect(() => {
    if (!state.open || !state.focus.sequence) return;
    if (state.focus.target === 'panel') panel.current?.focus({ preventScroll: true });
    if (state.focus.target === 'tab') panel.current?.querySelector<HTMLElement>(`[data-keyboard-shortcuts-tab="${state.focus.id}"]`)?.focus({ preventScroll: true });
  }, [state.focus, state.open]);
  useEffect(() => {
    if (!state.open) return;
    const capture = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        // Intercept before the native editor's selection.clear handler when
        // canvas/Layers owns focus. Child picker and peer popup Escape remain
        // with their own handlers, rather than closing two surfaces at once.
        const targetInside = event.target instanceof Node && panel.current?.contains(event.target);
        if (!targetInside && panel.current && !hasVisibleShortcutEscapePeer(panel.current)) store.getState().closeForEscape(event);
        return;
      }
      store.getState().captureKeydown(event);
    };
    document.addEventListener('keydown', capture, true);
    return () => document.removeEventListener('keydown', capture, true);
  }, [state.open]);
  function keyboard(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); state.close({ focusTrigger: true }); return; }
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-keyboard-shortcuts-close]')) { event.stopPropagation(); return; }
    if (!event.target.closest('[data-keyboard-shortcuts-tab]')) return;
    if (event.key === 'Home' || event.key === 'End' || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault(); event.stopPropagation(); state.navigateTab(event.key);
    } else if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
  }
  return <div ref={panel} className="keyboard-shortcuts-panel" id="keyboard-shortcuts-panel" role="dialog" aria-modal="false" aria-label="Keyboard shortcuts" tabIndex={-1} hidden={!state.open}
    data-editor-keyboard-shortcuts="react" onKeyDown={keyboard}>
    <div className="keyboard-shortcuts-panel__nav-shell">
      <div className="keyboard-shortcuts-panel__tabs" id="keyboard-shortcuts-tabs" role="tablist" aria-label="Keyboard shortcuts tabs">
        {KEYBOARD_SHORTCUT_TABS.map(entry => <Fragment key={entry.id}>
          {entry.id === 'layout' && <span className="keyboard-shortcuts-panel__tab-spacer" aria-hidden="true" />}
          <Button className={`keyboard-shortcuts-panel__tab${state.completed.has(entry.id) ? ' keyboard-shortcuts-panel__tab--completed' : ''}`} id={`keyboard-shortcuts-tab-${entry.id}`}
            role="tab" aria-controls="keyboard-shortcuts-content" aria-selected={entry.id === state.tab} tabIndex={entry.id === state.tab ? 0 : -1}
            data-keyboard-shortcuts-tab={entry.id} style={{ width: KEYBOARD_SHORTCUT_TAB_WIDTHS[entry.id] }} onClick={() => state.selectTab(entry.id, { focusTab: true })}>{entry.label}</Button>
        </Fragment>)}
      </div>
      <Button className="keyboard-shortcuts-panel__close" id="keyboard-shortcuts-close" aria-label="Close keyboard shortcuts" data-keyboard-shortcuts-close="" onClick={() => state.close({ focusTrigger: true })}>
        <svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.224 7.082a.501.501 0 0 1 .694.693l-.065.078L12.707 12l4.146 4.146.065.078a.5.5 0 0 1-.694.694l-.078-.065L12 12.706l-4.147 4.147a.5.5 0 1 1-.707-.707l4.147-4.147-4.147-4.146-.064-.078a.501.501 0 0 1 .693-.693l.078.064L12 11.293l4.146-4.147z" /></svg>
      </Button>
    </div>
    <div className={`keyboard-shortcuts-panel__content${state.tab === 'layout' ? ' keyboard-shortcuts-panel__content--layout' : ''}`} id="keyboard-shortcuts-content">
      {tab.kind === 'layout' ? <KeyboardLayoutPicker /> : <ShortcutColumns tab={tab} learned={state.learned} feedback={state.feedback} />}
    </div>
  </div>;
}
