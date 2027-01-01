import { useFileSelectionKeyboard } from '../../features/selection/use-file-selection-keyboard';
import { fileSelectionStore } from '../../features/selection/file-selection-controller';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { useStore } from 'zustand';
import { Button, MenuSurface } from '@figmig/ui';
import { bulkActionsStore } from '../../features/selection/bulk-actions-store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';

export interface BulkBarActions { clear(): void; trash(): void; restore(): void; purge(): void; move(projectId: string | null): void }
const barStyle: CSSProperties = { position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 50, background: 'rgb(30, 30, 30)', color: '#fff', borderRadius: 13, boxShadow: '0 10px 16px rgba(0, 0, 0, 0.35), 0 2px 5px rgba(0, 0, 0, 0.35), inset 0 0 0 0.5px rgba(255, 255, 255, 0.35), inset 0 0.5px 0 rgba(255, 255, 255, 0.08)', padding: 6, display: 'flex', alignItems: 'center', gap: 2, fontSize: 12, lineHeight: '16px', minHeight: 40, boxSizing: 'border-box' };
const menuStyle: CSSProperties = { position: 'absolute', bottom: 'calc(100% + 8px)', left: 8, minWidth: 220, maxHeight: 320, overflowY: 'auto', background: 'rgb(30,30,30)', borderRadius: 10, boxShadow: '0 10px 16px rgba(0,0,0,0.35),0 2px 5px rgba(0,0,0,0.35),inset 0 0 0 0.5px rgba(255,255,255,0.35)', padding: 6, display: 'flex', flexDirection: 'column', gap: 2 };
const menuItemStyle: CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px', border: 0, background: 'transparent', color: '#f2f2f2', fontSize: 12, cursor: 'pointer', borderRadius: 6, fontFamily: 'inherit' };
function Action({ kind, label, action, caret = false, expanded, disabled }: { kind: 'move' | 'trash' | 'restore' | 'purge'; label: string; action(): void; caret?: boolean; expanded?: boolean; disabled?: boolean }) {
  return <Button disabled={disabled} data-bulk-action={kind} className={`files-bulk-button${kind === 'purge' ? ' files-bulk-button--danger' : ''}`} onClick={action} aria-haspopup={caret ? 'menu' : undefined} aria-expanded={expanded}><BulkActionIcon kind={kind} /><span>{label}</span>{caret && <BulkActionIcon kind="chevron" />}</Button>;
}
export function BulkActionBar({ actions }: { actions: BulkBarActions }) {
  useFileSelectionKeyboard();
  const viewModel = useStore(bulkActionsStore, state => state.model);
  const ids = useStore(fileSelectionStore, state => state.ids);
  const modifier = useStore(fileSelectionStore, state => state.modifierHeld);
  const model = { ...viewModel, ids, count: ids.length, deleteModifierHeld: modifier }; const moveOpen = useStore(bulkActionsStore, state => state.moveOpen);
  const busy = useStore(fileMetadataStore, state => model.ids.some(id => state.statuses[id]?.busy));
  const bar = useRef<HTMLDivElement>(null); const keyboardOpen = useRef(false);
  const dismissMenu = () => { bulkActionsStore.getState().setMoveOpen(false); bar.current?.querySelector<HTMLButtonElement>('[data-bulk-action="move"]')?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!moveOpen) return;
    const outside = (event: MouseEvent) => { if (event.target instanceof Node && !bar.current?.contains(event.target)) bulkActionsStore.getState().setMoveOpen(false); };
    document.addEventListener('click', outside); return () => document.removeEventListener('click', outside);
  }, [moveOpen]);
  useLayoutEffect(() => { if (moveOpen && keyboardOpen.current) bar.current?.querySelector<HTMLElement>('[data-bulk-move-target]')?.focus({ preventScroll: true }); }, [moveOpen]);
  if (model.count === 0) return null;
  return <div ref={bar} id="files-bulk-action-bar" role="toolbar" aria-label="Selected files actions" data-renderer="react" aria-busy={busy} style={barStyle} onClick={event => event.stopPropagation()} onKeyDown={event => {
    if (!busy && (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') && (event.target as HTMLElement).closest('[data-bulk-action="move"]')) {
      keyboardOpen.current = true;
      if (event.key === 'ArrowDown') { event.preventDefault(); bulkActionsStore.getState().setMoveOpen(true); }
    }
  }} onPointerDown={() => { keyboardOpen.current = false; }}>
    <div data-bulk-bar-row="" className="files-bulk-row"><span data-bulk-count="" className="files-bulk-count">{`${model.count} selected`}</span><span className="files-bulk-divider" aria-hidden="true" />
      {!model.isTrash ? <><Action disabled={busy} kind="move" label="Move to project" caret expanded={moveOpen} action={() => bulkActionsStore.getState().setMoveOpen(!moveOpen)} /><Action disabled={busy} kind="trash" label="Move to trash" action={actions.trash} /></>
        : <><Action disabled={busy} kind="restore" label="Restore" action={actions.restore} />{model.deleteModifierHeld && <Action disabled={busy} kind="purge" label="Delete permanently" action={actions.purge} />}</>}
      <span className="files-bulk-divider" aria-hidden="true" /><Button data-bulk-clear="" className="files-bulk-icon-button" aria-label="Clear selection" onClick={actions.clear}><BulkActionIcon kind="close" /></Button>
      {moveOpen && <MenuSurface data-bulk-move-dropdown="" role="menu" aria-label="Move to project" style={menuStyle} onDismiss={dismissMenu}>
        <Button role="menuitem" data-bulk-move-target="__drafts__" style={menuItemStyle} onClick={() => { dismissMenu(); actions.move(null); }}>(Move to drafts)</Button>
        {model.projects.length === 0 ? <div style={{ padding: '8px 12px', color: '#888', fontSize: 11 }}>No projects yet</div>
          : model.projects.map(project => <Button key={project.id} role="menuitem" data-bulk-move-target={project.id} style={menuItemStyle} onClick={() => { dismissMenu(); actions.move(project.id); }}>{project.name || 'Untitled project'}</Button>)}
      </MenuSurface>}
    </div>
  </div>;
}
