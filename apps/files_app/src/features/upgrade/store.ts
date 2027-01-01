import { createStore } from 'zustand/vanilla';
import { seatPlans, startSeatCheckout } from '../seat-dialogs/api';
import type { UpgradeHost, UpgradePlan, UpgradeScope } from './types';

export function upgradePlan(value: unknown): UpgradePlan | null {
  if (value === 'organization') return 'enterprise'; // Existing deep links.
  return seatPlans.includes(value as UpgradePlan) ? value as UpgradePlan : null;
}
export function planLabel(plan: string) {
  return ({ free: 'Free', starter: 'Starter', professional: 'Professional', team: 'Team', enterprise: 'Enterprise' } as Record<string, string>)[plan] || plan || 'Unknown';
}
interface UpgradeState {
  open: boolean; scope: UpgradeScope | null; selected: UpgradePlan | null; count: string; busy: boolean; error: string;
  present(plan?: unknown): void; close(reason?: 'dismiss' | 'scope'): void; sync(): void;
  choose(plan: UpgradePlan): void; back(): void; editCount(value: string): void; step(delta: number): void;
  canCheckout(): boolean; submit(): Promise<void>;
}
export function createUpgradeStore(host: UpgradeHost) {
  let generation = 0, pending: AbortController | null = null;
  return createStore<UpgradeState>()((set, get) => {
    function stop() { generation++; pending?.abort(); pending = null; }
    function valid() {
      const s = get(), now = host.scope();
      if (!s.open || !s.scope) return false;
      if (s.scope.workspaceId !== now.workspaceId || s.scope.identity !== now.identity || s.scope.navigationWorkspaceId !== now.navigationWorkspaceId) { get().close('scope'); return false; }
      return true;
    }
    return {
      open: false, scope: null, selected: null, count: '1', busy: false, error: '',
      present(plan) {
        if (get().open && valid()) return;
        stop(); const scope = host.scope();
        set({ open: true, scope, selected: upgradePlan(plan), count: '1', busy: false,
          error: !scope.workspaceId ? 'No workspace selected' : !scope.identity ? 'Sign in to continue' : '' });
      },
      close(reason = 'dismiss') {
        if (!get().open) return;
        stop(); set({ open: false, scope: null, selected: null, count: '1', busy: false, error: '' }); host.closed(reason);
      },
      sync() {
        if (!valid()) return;
        const now = host.scope(), scope = get().scope!;
        if (now.role !== scope.role || now.name !== scope.name || now.plan !== scope.plan || now.nearLimit !== scope.nearLimit) {
          if (now.role !== scope.role) stop();
          set({ scope: now, busy: pending !== null, error: ['admin', 'owner'].includes(now.role) ? get().error : 'Admin access required to upgrade.' });
        }
      },
      canCheckout() { const s = get(); return !!s.scope?.workspaceId && !!s.scope.identity && ['admin', 'owner'].includes(s.scope.role); },
      choose(plan) { if (!get().busy && valid() && seatPlans.includes(plan)) set({ selected: plan, error: '' }); },
      back() { if (!get().busy && valid()) set({ selected: null, error: '' }); },
      editCount(count) { if (!get().busy && valid()) set({ count, error: '' }); },
      step(delta) { if (Number.isFinite(delta)) get().editCount(String(Math.max(1, Math.min(1000, Math.round(Number(get().count) || 1) + delta)))); },
      async submit() {
        if (get().busy || !valid()) return;
        get().sync(); const s = get();
        if (!s.selected || !s.open) return;
        if (!s.canCheckout()) { set({ error: 'Admin access required to upgrade.' }); return; }
        const count = Number(s.count);
        if (!/^\d+$/.test(s.count.trim()) || !Number.isInteger(count) || count < 1 || count > 1000) { set({ error: 'Enter a whole number of seats from 1 to 1000' }); return; }
        const controller = new AbortController(), ticket = ++generation, scope = s.scope!;
        pending = controller; set({ busy: true, error: '' });
        const current = () => ticket === generation && pending === controller && !controller.signal.aborted && valid();
        try {
          const url = await startSeatCheckout(host.request, scope.workspaceId, s.selected, count, host.origin, controller.signal);
          if (current()) {
            // Re-read permissions after asynchronous response decoding too.
            get().sync(); if (current() && get().canCheckout()) host.checkout(url);
          }
        } catch (error) {
          if (current()) set({ busy: false, error: error instanceof Error ? error.message : 'Checkout failed. Try again.' });
        } finally {
          if (pending === controller) { pending = null; controller.abort(); }
        }
      },
    };
  });
}
