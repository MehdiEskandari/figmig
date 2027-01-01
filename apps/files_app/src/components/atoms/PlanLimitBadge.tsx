import { planLimitTone } from '../../features/workspace-dashboard/presentation';

export function PlanLimitBadge({ current, max, label }: { current: number; max: number; label: string }) {
  const tone = planLimitTone(current, max), unlimited = max === -1;
  const palette = tone === 'red' ? { background: 'rgba(255, 99, 99, 0.16)', color: '#ff8a8a', borderColor: 'rgba(255, 99, 99, 0.32)' }
    : tone === 'amber' ? { background: 'rgba(255, 184, 76, 0.16)', color: '#ffc36b', borderColor: 'rgba(255, 184, 76, 0.32)' }
    : { background: 'rgba(72, 199, 119, 0.16)', color: '#5cd29a', borderColor: 'rgba(72, 199, 119, 0.32)' };
  return <span className={`plan-limit-badge plan-limit-badge--${tone}`} data-plan-limit-tone={tone}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', borderRadius: 999, fontSize: 11, lineHeight: '16px', border: '1px solid', ...palette }}>
    <strong>{current.toLocaleString()}{unlimited ? '' : ` / ${max.toLocaleString()}`}</strong> {label}
  </span>;
}
