import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import type { createSeatDialogStore } from '../../features/seat-dialogs/store';
import { SeatMemberRow } from '../molecules/SeatMemberRow';
export function ManageSeatsForm({ store, dismiss, rememberFocus }: { store: ReturnType<typeof createSeatDialogStore>; dismiss(): void; rememberFocus(): void }) {
  const s = useStore(store);
  return <><div className="project-settings-form seat-members-form">
    {s.error && <p role="alert" className="project-settings-error">{s.error}</p>}
    {s.loading && <p role="status" className="seat-dialog-copy">Loading members…</p>}
    {!s.loading && s.error && s.scope && <Button className="project-settings-button project-settings-button--secondary" data-seat-members-retry="" disabled={s.busy} onClick={() => void s.load()}>Reload members</Button>}
    {!s.loading && s.members?.length === 0 && <p className="seat-dialog-copy">No members yet.</p>}
    {s.members?.map(member => <SeatMemberRow key={member.user_id} member={member} busy={s.busy || s.loading || !s.scope} locked={!s.canEdit(member)} pending={s.busyUserId === member.user_id} change={role => void s.changeRole(member.user_id, role)} remove={() => { rememberFocus(); void s.remove(member.user_id); }} />)}
  </div><div className="project-settings-form-actions seat-members-footer"><Button className="project-settings-button project-settings-button--secondary" data-close-manage-seats="" onClick={dismiss}>Close</Button></div></>;
}
