import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface, Input } from '@figmig/ui';
import { AvatarCropCanvas } from '../molecules/AvatarCropCanvas';
import type { createAvatarStore } from '../../features/settings/avatar-store';

export function AvatarEditor({ store, dismiss }: { store: ReturnType<typeof createAvatarStore>; dismiss(): void }) {
  const state = useStore(store); const save = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (state.error && !state.busy) save.current?.focus(); }, [state.error, state.busy]);
  if (state.phase !== 'editing' || !state.selected) return null;
  return <div className="files-profile-modal-layer" data-renderer="react"><div className="files-avatar-editor-layer" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className="files-avatar-editor-modal" aria-labelledby="files-avatar-editor-title" aria-busy={state.busy || undefined} initialFocus=".files-avatar-editor-save" onDismiss={dismiss}>
      <h2 id="files-avatar-editor-title" className="files-avatar-editor-sr-only">Avatar editor</h2>
      <AvatarCropCanvas image={state.selected.image} transform={state} busy={state.busy} position={state.position} />
      <div className="files-avatar-editor-zoom"><span aria-hidden="true">-</span><Input type="range" min={-0.5} max={1} step={0.001} value={state.zoom ?? 0} aria-label="Avatar scale" disabled={state.busy} onChange={event => state.zoomTo(Number(event.target.value))} /><span aria-hidden="true">+</span></div>
      <Button ref={save} className="files-avatar-editor-save" disabled={state.busy} onClick={() => { void state.save(); }}>{state.busy ? 'Saving…' : 'Save image'}</Button>
      <p className="files-avatar-editor-error" role="alert" hidden={!state.error}>{state.error}</p>
      <Button className="files-avatar-editor-close" aria-label="Close" disabled={state.busy} onClick={dismiss}><svg width="24" height="24" fill="none" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M16.854 7.146a.5.5 0 0 1 0 .707L12.707 12l4.147 4.146a.5.5 0 0 1-.708.707L12 12.708l-4.146 4.147a.5.5 0 1 1-.708-.708L11.293 12 7.146 7.854a.5.5 0 0 1 .708-.708L12 11.293l4.146-4.147a.5.5 0 0 1 .708 0" clipRule="evenodd" /></svg></Button>
    </DialogSurface>
  </div></div>;
}
