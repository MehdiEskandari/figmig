import { useEffect } from 'react';
import { fileSelectionStore } from './file-selection-controller';
export function useFileSelectionKeyboard() {
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"]')
        || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const state = fileSelectionStore.getState();
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') { if (state.all()) event.preventDefault(); }
      else if (event.key === 'Escape') state.clear();
      else if (event.key === 'Meta' || event.key === 'Control') state.modifier(true);
    };
    const keyup = (event: KeyboardEvent) => { if (event.key === 'Meta' || event.key === 'Control') fileSelectionStore.getState().modifier(event.metaKey || event.ctrlKey); };
    const blur = () => fileSelectionStore.getState().modifier(false);
    document.addEventListener('keydown', keydown); document.addEventListener('keyup', keyup); window.addEventListener('blur', blur);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur); };
  }, []);
}
