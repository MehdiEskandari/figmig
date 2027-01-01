import { useLayoutEffect } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { seatPlans } from '../../features/seat-dialogs/api';
import { planLabel, type createUpgradeStore } from '../../features/upgrade/store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';
import { UpgradePlanCard } from '../molecules/UpgradePlanCard';
import { UpgradeCheckoutForm } from '../organisms/UpgradeCheckoutForm';
import './upgrade-dialog.css';
export function UpgradeDialog({ store, dismiss }: { store: ReturnType<typeof createUpgradeStore>; dismiss(): void }) {
  const s = useStore(store);
  useLayoutEffect(() => {
    if (s.open) document.querySelector<HTMLElement>(s.selected ? '#upgrade-seat-count' : '[data-close-upgrade-modal]')?.focus({ preventScroll: true });
  }, [s.open, s.selected]);
  if (!s.open) return null;
  return <div className="files-upgrade-modal-layer upgrade-react-layer" data-renderer="react" role="presentation" onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className="files-upgrade-modal-surface" aria-labelledby="files-upgrade-modal-title" initialFocus="[data-close-upgrade-modal]" onDismiss={dismiss}>
      <Button className="files-upgrade-modal-close" aria-label="Close" data-close-upgrade-modal="" onClick={dismiss}><BulkActionIcon kind="close" /></Button>
      <div className="files-upgrade-modal-viewport"><div className="files-upgrade-modal-body">
        <header className="files-upgrade-modal-header"><p className="upgrade-workspace-name">{s.scope?.name || 'Workspace'} · {planLabel(s.scope?.plan || '')}</p><h2 id="files-upgrade-modal-title" className="files-upgrade-modal-title">Choose a plan for your workspace</h2></header>
        {s.error && <p className="project-settings-error" role="alert">{s.error}</p>}
        {!s.selected && s.scope?.nearLimit && <p className="upgrade-limit-notice" role="status">Approaching plan limit — consider upgrading.</p>}
        {s.selected ? <UpgradeCheckoutForm store={store} /> : <><section className="files-upgrade-modal-comparison" aria-label="Available plans">{seatPlans.map(plan => <UpgradePlanCard key={plan} plan={plan} current={s.scope?.plan || ''} choose={s.choose} />)}</section><p className="upgrade-modal-footnote">Prices and billing periods are shown at checkout. Your plan changes after payment is confirmed.</p></>}
      </div></div>
    </DialogSurface>
  </div>;
}
