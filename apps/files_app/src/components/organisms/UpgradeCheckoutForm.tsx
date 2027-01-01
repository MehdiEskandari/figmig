import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { SeatCountField } from '../molecules/SeatCountField';
import { planLabel, type createUpgradeStore } from '../../features/upgrade/store';
export function UpgradeCheckoutForm({ store }: { store: ReturnType<typeof createUpgradeStore> }) {
  const s = useStore(store), locked = s.busy || !s.canCheckout();
  return <form className="project-settings-form upgrade-checkout-form" noValidate onSubmit={event => { event.preventDefault(); void s.submit(); }}>
    <Button className="upgrade-detail-back" data-upgrade-nav="plans" aria-disabled={s.busy} onClick={s.back}>Back to plans</Button>
    <h3 className="upgrade-detail-title">{planLabel(s.selected || '')} seats</h3>
    <p className="upgrade-detail-copy">Choose the number of seats for this subscription. Review the price, billing period and taxes before confirming payment.</p>
    <SeatCountField id="upgrade-seat-count" value={s.count} busy={locked} edit={s.editCount} step={s.step} />
    {!s.canCheckout() && <p role="status">An owner or admin can upgrade this workspace.</p>}
    <div className="project-settings-form-actions"><Button className="upgrade-plan-cta" type="submit" data-upgrade-checkout={s.selected} aria-disabled={locked} aria-busy={s.busy}>{s.busy ? 'Opening checkout…' : 'Continue to checkout'}</Button></div>
  </form>;
}
