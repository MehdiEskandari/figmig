import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import type { createSeatDialogStore } from '../../features/seat-dialogs/store';
import { seatPlans } from '../../features/seat-dialogs/api';
import { SeatCountField } from '../molecules/SeatCountField';
export function AddSeatsForm({ store, dismiss }: { store: ReturnType<typeof createSeatDialogStore>; dismiss(): void }) {
  const s = useStore(store), locked = s.busy || !s.scope;
  return <form className="project-settings-form" onSubmit={event => { event.preventDefault(); void s.submit(); }}>
    {s.error && <p role="alert" className="project-settings-error">{s.error}</p>}
    <SeatCountField value={s.count} busy={locked} edit={s.editCount} step={s.step} />
    <fieldset className="seat-options project-settings-field" disabled={locked}><legend>Plan</legend><div className="seat-plan-options">{seatPlans.map(plan => <label className="seat-radio" key={plan}>
      <Input type="radio" name="seats-plan" value={plan} checked={s.plan === plan} data-seats-plan-input="" onChange={() => s.editPlan(plan)} /><span>{plan.charAt(0).toUpperCase() + plan.slice(1)}</span>
    </label>)}</div></fieldset>
    <div className="project-settings-form-actions"><Button className="project-settings-button project-settings-button--secondary" data-close-add-seats="" onClick={dismiss}>Cancel</Button><Button type="submit" className="project-settings-button project-settings-button--primary" data-add-seats-checkout="" aria-disabled={locked} aria-busy={s.busy}>{s.busy ? 'Opening checkout…' : 'Continue to checkout'}</Button></div>
  </form>;
}
