import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import type { createSeatDialogStore } from '../../features/seat-dialogs/store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { AddSeatsForm } from '../organisms/AddSeatsForm';
import { ManageSeatsForm } from '../organisms/ManageSeatsForm';
import { SeatRequestForm } from '../organisms/SeatRequestForm';
import './seat-dialogs.css';
const dialogNames = { add: 'add-seats', manage: 'manage-seats', request: 'seat-request' };
export function SeatDialogs({ store, dismiss }: { store: ReturnType<typeof createSeatDialogStore>; dismiss(): void }) {
  const { kind, busy, loading, confirming } = useStore(store), lastAction = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!confirming && !busy && lastAction.current) {
      const button = lastAction.current; lastAction.current = null;
      if (button.isConnected) button.focus({ preventScroll: true });
      else document.querySelector<HTMLElement>('[data-close-manage-seats]')?.focus({ preventScroll: true });
    }
  }, [confirming, busy]);
  if (!kind) return null;
  const name = dialogNames[kind], closeAttribute = { [`data-close-${name}`]: '' };
  const focus = kind === 'add' ? '[data-seats-count-input]' : kind === 'request' ? '[data-seat-request-note-input]' : '[data-close-manage-seats]';
  return <div className={`project-settings-layer ${name}-layer seat-dialog-layer`} role="presentation" hidden={confirming} data-renderer="react" onClick={event => { event.stopPropagation(); if (!confirming && event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface key={kind} active={!confirming} className="project-settings-modal" aria-labelledby={`${name}-title`} aria-busy={busy || loading} initialFocus={focus} onDismiss={dismiss}>
      <header className="project-settings-head"><h2 id={`${name}-title`}>{kind === 'add' ? 'Add seats' : kind === 'manage' ? 'Manage seats' : 'Request a seat upgrade'}</h2><Button className="project-settings-close" aria-label="Close" {...closeAttribute} onClick={dismiss}><BulkActionIcon kind="close" /></Button></header>
      <div className="project-settings-body">
        {kind === 'add' ? <AddSeatsForm store={store} dismiss={dismiss} /> : kind === 'manage' ? <ManageSeatsForm store={store} dismiss={dismiss} rememberFocus={() => { lastAction.current = document.activeElement as HTMLElement; }} /> : <SeatRequestForm store={store} dismiss={dismiss} />}
      </div>
    </DialogSurface>
  </div>;
}
