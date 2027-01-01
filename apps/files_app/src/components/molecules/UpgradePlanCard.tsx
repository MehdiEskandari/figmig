import { Button } from '@figmig/ui';
import type { UpgradePlan } from '../../features/upgrade/types';
import { planLabel } from '../../features/upgrade/store';
export function UpgradePlanCard({ plan, current, choose }: { plan: UpgradePlan; current: string; choose(plan: UpgradePlan): void }) {
  return <article className="upgrade-plan-card">
    <div className="upgrade-plan-title-row"><h3 className="upgrade-plan-title">{planLabel(plan)}</h3>{current === plan && <span className="upgrade-plan-badge">Current plan</span>}</div>
    <p className="upgrade-plan-description">Choose seats and review your subscription at checkout.</p>
    <Button className="upgrade-plan-cta" data-upgrade-action={plan} onClick={() => choose(plan)}>{current === plan ? 'Review seats' : `Choose ${planLabel(plan)}`}</Button>
  </article>;
}
