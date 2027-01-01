import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { fileHeaderStore as store } from '../../features/file-header/store';
import { FileHeaderIcon } from '../atoms/FileHeaderIcon';
import { ProjectMenuTrigger } from './ProjectMenuTrigger';

export function FileTitleRow() {
  const state = useStore(store), input = useRef<HTMLInputElement>(null), trigger = useRef<HTMLButtonElement>(null), composing = useRef(false);
  const { snapshot, renaming, draft, renameSession, focus } = state;
  useLayoutEffect(() => {
    if (!focus.sequence) return;
    if (focus.target === 'input' && store.getState().renaming) { input.current?.focus(); input.current?.select(); }
    else if (focus.target === 'title' && !store.getState().renaming) trigger.current?.focus();
  }, [focus.sequence, focus.target]);
  return <div className="sidebar-title-row">
    <Button ref={trigger} className="sidebar-file-title-button" id="sidebar-file-title-button" aria-label={`${snapshot.displayName}, file name`} hidden={renaming} disabled={!state.ready || !snapshot.canRename} onClick={() => state.beginRename()}>
      <span className="sidebar-file-name" id="sidebar-file-name">{snapshot.displayName}</span>
    </Button>
    <span className="sidebar-offline-sync-indicator" id="sidebar-offline-sync-indicator" role="status" aria-live="polite" hidden={!snapshot.offline.visible} aria-label={snapshot.offline.message || 'Changes are waiting to sync'} title={snapshot.offline.message || 'Changes are waiting to sync'}><FileHeaderIcon kind="cloud" size={16} /></span>
    <input ref={input} className="sidebar-file-title-input" id="sidebar-file-title-input" type="text" aria-label="File name" hidden={!renaming} value={renaming ? draft : snapshot.fileName}
      onChange={event => state.setDraft(event.target.value, renameSession)}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={event => {
        event.stopPropagation();
        if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'Enter') { event.preventDefault(); state.commitRename({ focusTrigger: true, session: renameSession }); }
        else if (event.key === 'Escape') { event.preventDefault(); state.cancelRename({ focusTrigger: true, session: renameSession }); }
      }} onBlur={() => { composing.current = false; state.commitRename({ session: renameSession }); }} />
    <ProjectMenuTrigger />
  </div>;
}
