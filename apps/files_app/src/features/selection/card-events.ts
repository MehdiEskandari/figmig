import type { HTMLAttributes } from 'react';
import { fileCardCommands, fileSelectionStore } from './file-selection-controller';
export function fileCardEvents(id: string): HTMLAttributes<HTMLElement> {
  return {
    onClick(event) {
      if ((event.target as HTMLElement).closest('button, input, textarea, select, a, [contenteditable="true"]')) return;
      event.stopPropagation();
      fileSelectionStore.getState().activate(id, { shift: event.shiftKey, toggle: event.metaKey || event.ctrlKey });
    },
    onContextMenu(event) {
      if ((event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault(); event.stopPropagation(); fileCardCommands.menu(id, event.currentTarget, { x: event.clientX, y: event.clientY });
    },
    onKeyDown(event) {
      if ((event.target as HTMLElement).closest('button, input, textarea, select, a, [contenteditable="true"]')) return;
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); fileCardCommands.open(id); }
      else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault(); event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); fileCardCommands.menu(id, event.currentTarget, { x: rect.right - 18, y: rect.top + 18 });
      }
    },
  };
}
