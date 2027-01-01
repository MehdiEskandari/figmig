import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { keyboardShortcutsStore as store } from '../../features/keyboard-shortcuts/store';
import { KEYBOARD_SHORTCUT_LAYOUT_LOOKUP, KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID, KEYBOARD_SHORTCUT_LAYOUT_CHOICES, KEYBOARD_SHORTCUT_LAYOUT_ARTICLE_URL } from '../../features/keyboard-shortcuts/data';
export function KeyboardLayoutPicker() {
  const state = useStore(store), picker = useRef<HTMLButtonElement>(null), listbox = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const current = KEYBOARD_SHORTCUT_LAYOUT_LOOKUP[state.layoutId] || KEYBOARD_SHORTCUT_LAYOUT_LOOKUP[KEYBOARD_SHORTCUT_DEFAULT_LAYOUT_ID]!;
  const selectedIndex = Math.max(KEYBOARD_SHORTCUT_LAYOUT_CHOICES.findIndex(layout => layout.id === state.layoutId), 0);
  useLayoutEffect(() => {
    if (!state.layoutOpen) { setPosition(null); return; }
    const positionMenu = () => {
      if (!picker.current || !listbox.current) return;
      const rect = picker.current.getBoundingClientRect();
      setPosition({ left: Math.max(8, Math.min(window.innerWidth - (listbox.current.offsetWidth || 196) - 8, rect.left - 8)), top: Math.max(8, Math.min(window.innerHeight - (listbox.current.offsetHeight || 448) - 8, rect.top - 8 - selectedIndex * 24)) });
    };
    positionMenu(); window.addEventListener('resize', positionMenu);
    return () => window.removeEventListener('resize', positionMenu);
  }, [state.layoutOpen, selectedIndex]);
  useLayoutEffect(() => {
    if (!state.focus.sequence) return;
    if (state.focus.target === 'picker') picker.current?.focus({ preventScroll: true });
    if (state.focus.target === 'option' && state.layoutOpen && position) listbox.current?.querySelector<HTMLElement>(`[data-keyboard-shortcuts-layout-option="${CSS.escape(state.focus.id)}"]`)?.focus({ preventScroll: false });
  }, [state.focus, position, state.layoutOpen]);
  useEffect(() => {
    if (!state.layoutOpen) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) store.getState().toggleLayout(false); };
    document.addEventListener('click', outside);
    return () => document.removeEventListener('click', outside);
  }, [state.layoutOpen]);
  function keyboard(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); if (state.layoutOpen) state.toggleLayout(false); else state.close({ focusTrigger: true }); }
    else if (event.key === 'Tab') { if (state.layoutOpen) state.toggleLayout(false); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
    else if (state.layoutOpen && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault(); state.navigateLayout(event.key as 'ArrowDown' | 'ArrowUp' | 'Home' | 'End');
    } else if (event.target === picker.current && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) { event.preventDefault(); state.toggleLayout(true); }
    else if (state.layoutOpen && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); state.selectLayout(state.layoutFocused); }
  }
  return <div className="keyboard-shortcuts-panel__content-shell">
    <div className="keyboard-shortcuts-layout">
      <div className="keyboard-shortcuts-layout__column keyboard-shortcuts-layout__column--meta">
        <div className="keyboard-shortcuts-layout__selector-section"><div ref={root} className="keyboard-shortcuts-layout__selector-row" onKeyDown={keyboard}>
          <label className="keyboard-shortcuts-layout__label" htmlFor="keyboard-shortcuts-layout-picker">Keyboard layout:</label>
          <Button ref={picker} className="keyboard-shortcuts-layout__select" id="keyboard-shortcuts-layout-picker" role="combobox" data-keyboard-shortcuts-layout-picker="true"
            aria-haspopup="listbox" aria-controls="keyboard-shortcuts-layout-listbox" aria-expanded={state.layoutOpen} aria-label="Keyboard layout:" onClick={() => state.toggleLayout()}>
            <span>{current.label}</span><svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg>
          </Button>
          {state.layoutOpen && <div ref={listbox} className="keyboard-shortcuts-layout__listbox" id="keyboard-shortcuts-layout-listbox" role="listbox" aria-label="Keyboard layout"
            style={{ '--keyboard-shortcuts-layout-selected-index': selectedIndex, ...(position || {}), visibility: position ? 'visible' : 'hidden' } as CSSProperties}>
            {KEYBOARD_SHORTCUT_LAYOUT_CHOICES.map(layout => <Button key={layout.id} className={`keyboard-shortcuts-layout__option${layout.id === state.layoutId ? ' is-selected' : ''}`}
              role="option" aria-selected={layout.id === state.layoutId} tabIndex={layout.id === state.layoutFocused ? 0 : -1} data-keyboard-shortcuts-layout-option={layout.id}
              onFocus={() => state.focusLayout(layout.id)} onClick={() => state.selectLayout(layout.id)}>
              <svg width="16" height="16" fill="none" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M11.584 3.723a.5.5 0 0 1 .832.554l-5 7.5a.502.502 0 0 1-.77.077l-3-3a.5.5 0 0 1 .708-.708l2.568 2.569z" /></svg><span>{layout.label}</span>
            </Button>)}
          </div>}
        </div></div>
        <div className="keyboard-shortcuts-layout__description">Figmig keyboard shortcuts won't automatically change if you change your system keyboard layout.</div>
        <div className="keyboard-shortcuts-layout__link-section"><a className="keyboard-shortcuts-layout__link" href={KEYBOARD_SHORTCUT_LAYOUT_ARTICLE_URL} rel="noopener" target="_blank">Learn more</a></div>
      </div>
      <div className="keyboard-shortcuts-layout__column"><div className="keyboard-shortcuts-layout__keyboard"><div className="keyboard-shortcuts-layout__rows">
        {current.rows.map((row, index) => <div className="keyboard-shortcuts-layout__row" key={index}>{row.map((key, keyIndex) => <span key={keyIndex} className={`keyboard-shortcuts-layout__key${key.blank ? ' keyboard-shortcuts-layout__key--space' : ''}`} style={{ width: key.width || 26.265625 }}>{key.blank ? '\u00a0' : key.label}</span>)}</div>)}
      </div></div></div>
    </div>
  </div>;
}
