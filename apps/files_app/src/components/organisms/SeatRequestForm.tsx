import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import type { createSeatDialogStore } from '../../features/seat-dialogs/store';
export function SeatRequestForm({ store, dismiss }: { store: ReturnType<typeof createSeatDialogStore>; dismiss(): void }) {
  const s = useStore(store), locked = s.busy || !s.scope;
  return <form className="project-settings-form" onSubmit={event => { event.preventDefault(); void s.submit(); }}>
    <p className="seat-dialog-copy">Ask an admin to give you a higher-tier seat. While your request is pending you&apos;ll get 3 days of temporary access.</p>
    {s.error && <p role="alert" className="project-settings-error">{s.error}</p>}
    <fieldset className="seat-options project-settings-field" disabled={locked}><legend>Requested role</legend><div className="seat-role-options">{(['editor','admin'] as const).map(role => <label className="seat-radio seat-radio--role" key={role}>
      <Input type="radio" name="seat-request-role" value={role} checked={s.role === role} data-seat-request-role-input="" onChange={() => s.editRole(role)} /><span><strong>{role === 'editor' ? 'Editor' : 'Admin'}</strong><span>{role === 'editor' ? 'Create and edit files' : 'Manage members, billing, and settings'}</span></span>
    </label>)}</div></fieldset>
    <label className="project-settings-field"><span>Note (optional)</span><textarea className="project-settings-textarea" data-seat-request-note-input="" placeholder="Why do you need this seat?" maxLength={500} value={s.note} readOnly={locked} onChange={event => s.editNote(event.target.value)} /></label>
    <div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" data-close-seat-request="" onClick={dismiss}>Cancel</Button><Button type="submit" className="project-settings-button project-settings-button--primary" data-seat-request-submit="" aria-disabled={locked} aria-busy={s.busy}>{s.busy ? 'Sending…' : 'Send request'}</Button></div>
  </form>;
}
