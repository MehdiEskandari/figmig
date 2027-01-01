import { createStore } from 'zustand/vanilla';
import { BillingAccessError, createBillingPortal, fetchBillingInvoices, fetchBillingLimits, fetchBillingOverview } from './api';
import type { AdminLoadError } from '../admin/types';
import type { AdminPlanLimits } from '../admin/plan-limits';
import type { BillingContext, BillingHost, BillingInvoice, BillingOverview, BillingPanel, BillingView } from './types';
interface Resource<T> { data: T | null; loading: boolean; loaded: boolean; error: AdminLoadError }
const empty = <T>(): Resource<T> => ({ data: null, loading: false, loaded: false, error: '' });
interface BillingState {
  active: boolean; context: BillingContext; view: BillingView; panels: BillingPanel[]; invoiceId: string | null;
  overview: Resource<BillingOverview>; limits: Resource<AdminPlanLimits>; invoices: Resource<BillingInvoice[]>;
  portalBusy: boolean; portalError: string;
  present(): void; leave(): void; invalidate(id: string): void; selectView(view: BillingView): void; resetNavigation(): void;
  togglePanel(panel: BillingPanel): void; selectInvoice(id: string | null): void;
  load(): void; refresh(): void; loadOverview(force?: boolean): Promise<void>; loadLimits(force?: boolean): Promise<void>; loadInvoices(force?: boolean): Promise<void>; openPortal(): Promise<void>;
}
export function createBillingStore(host: BillingHost) {
  let identity = '', generation = 0, requestedView: BillingView | null = null;
  const reads = new Map<string, AbortController>();
  let portal: { controller: AbortController; identity: string; id: string; route: string; invoiceId: string | null } | null = null;
  return createStore<BillingState>()((set, get) => {
    const abortReads = () => { generation++; for (const controller of reads.values()) controller.abort(); reads.clear(); };
    const closeInvoice = () => {
      if (!get().invoiceId) return;
      if (portal?.invoiceId === get().invoiceId) { portal.controller.abort(); portal = null; set({ portalBusy: false, portalError: '' }); }
      set({ invoiceId: null }); host.modalChanged();
    };
    function portalCurrent() {
      if (!portal || (portal.id === host.workspace().id && portal.identity === host.identity() && portal.route === host.route())) return true;
      portal.controller.abort(); portal = null; set({ portalBusy: false, portalError: '' }); return false;
    }
    const valid = () => {
      if (identity === host.identity() && get().context.id === host.workspace().id) return true;
      abortReads(); portalCurrent(); closeInvoice(); set({ overview: { ...empty(), error: 'identity' }, limits: empty(), invoices: { ...empty(), error: 'identity' } }); return false;
    };
    const start = (key: string) => {
      if (!get().active || !get().context.id || !identity || !valid() || reads.has(key)) return null;
      const controller = new AbortController(), ticket = generation, id = get().context.id; reads.set(key, controller);
      return { id, signal: controller.signal, current: () => ticket === generation && reads.get(key) === controller && get().active && valid(), finish: () => { controller.abort(); if (reads.get(key) === controller) reads.delete(key); } };
    };
    function deny() { abortReads(); closeInvoice(); set({ overview: { ...empty(), error: 'no_access' }, limits: empty(), invoices: { ...empty(), error: 'no_access' } }); }
    return {
      active: false, context: { id: '', label: 'Workspace' }, view: 'overview', panels: [], invoiceId: null, overview: empty(), limits: empty(), invoices: empty(), portalBusy: false, portalError: '',
      present() {
        const context = host.workspace(), nextIdentity = host.identity(); portalCurrent();
        if (context.id !== get().context.id || identity !== nextIdentity || get().overview.error === 'identity' || !context.id || !nextIdentity) {
          abortReads(); closeInvoice(); identity = nextIdentity;
          const error: AdminLoadError = !context.id || !nextIdentity ? 'identity' : '';
          set({ overview: { ...empty(), error }, limits: { ...empty(), error }, invoices: { ...empty(), error }, view: requestedView || 'overview', panels: [], portalError: '' });
        }
        set({ context, active: true, ...(requestedView ? { view: requestedView } : {}) }); requestedView = null;
      },
      leave() {
        portalCurrent(); if (!get().active) return;
        abortReads(); closeInvoice(); set({ active: false, view: 'overview', panels: [], overview: { ...get().overview, loading: false }, limits: { ...get().limits, loading: false }, invoices: { ...get().invoices, loading: false } });
      },
      invalidate(id) {
        if (id !== get().context.id) return;
        abortReads(); closeInvoice(); set({ overview: empty(), limits: empty(), invoices: empty() }); if (get().active) get().load();
      },
      selectView(view) {
        if (!['overview', 'invoices', 'ai-credits'].includes(view)) return;
        if (!get().active) requestedView = view;
        closeInvoice(); set({ view, ...(view === 'overview' ? { panels: [] } : {}) });
        if (get().active && view === 'invoices') void get().loadInvoices();
      },
      resetNavigation() { requestedView = 'overview'; closeInvoice(); set({ view: 'overview', panels: [] }); },
      togglePanel(panel) { if (!['annual','monthly','billed'].includes(panel) || !valid()) return; set({ panels: get().panels.includes(panel) ? get().panels.filter(item => item !== panel) : [...get().panels, panel] }); },
      selectInvoice(id) { if (id === null) { closeInvoice(); return; } if (!get().active || !valid() || !get().invoices.data?.some(row => row.id === id)) return; set({ invoiceId: id }); host.modalChanged(); },
      load() { void get().loadOverview(); void get().loadLimits(); if (get().view === 'invoices') void get().loadInvoices(); },
      refresh() { void get().loadOverview(true); void get().loadLimits(true); if (get().view === 'invoices') void get().loadInvoices(true); },
      async loadOverview(force = false) {
        if (!force && (get().overview.loaded || get().overview.error)) return;
        const request = start('overview'); if (!request) return; set({ overview: { ...get().overview, loading: true, error: '' } });
        try { const data = await fetchBillingOverview(host.request, request.id, request.signal); if (request.current()) set({ overview: { data, loaded: true, loading: false, error: '' } }); }
        catch (error) { if (request.current()) { if (error instanceof BillingAccessError) deny(); else { closeInvoice(); set({ overview: { ...empty(), error: 'failed' } }); } } }
        finally { request.finish(); }
      },
      async loadLimits(force = false) {
        if (!force && (get().limits.loaded || get().limits.error || get().overview.error === 'no_access')) return;
        const request = start('limits'); if (!request) return; set({ limits: { ...get().limits, loading: true, error: '' } });
        try { const data = await fetchBillingLimits(host.request, request.id, request.signal); if (request.current()) set({ limits: { data, loaded: true, loading: false, error: '' } }); }
        catch (error) { if (request.current()) { if (error instanceof BillingAccessError) deny(); else set({ limits: { ...empty(), error: 'failed' } }); } }
        finally { request.finish(); }
      },
      async loadInvoices(force = false) {
        if (!force && (get().invoices.loaded || get().invoices.error || get().overview.error === 'no_access')) return;
        const request = start('invoices'); if (!request) return; set({ invoices: { ...get().invoices, loading: true, error: '' } });
        try {
          const data = await fetchBillingInvoices(host.request, request.id, request.signal);
          if (request.current()) { if (!data.some(row => row.id === get().invoiceId)) closeInvoice(); set({ invoices: { data, loaded: true, loading: false, error: '' } }); }
        } catch (error) { if (request.current()) { closeInvoice(); if (error instanceof BillingAccessError) deny(); else set({ invoices: { ...empty(), error: 'failed' } }); } }
        finally { request.finish(); }
      },
      async openPortal() {
        portalCurrent(); if (get().portalBusy) return;
        const id = host.workspace().id, account = host.identity();
        if (!id || !account) { host.notify(!id ? 'No workspace selected' : 'Sign in to continue'); return; }
        const ticket = { id, identity: account, route: host.route(), invoiceId: get().invoiceId, controller: new AbortController() }; portal = ticket; set({ portalBusy: true, portalError: '' });
        try {
          const url = await createBillingPortal(host.request, id, host.origin, ticket.controller.signal);
          if (portal === ticket && portalCurrent() && !ticket.controller.signal.aborted) host.navigate(url);
        } catch (error) {
          if (portal === ticket && portalCurrent() && !ticket.controller.signal.aborted) {
            const message = error instanceof Error ? error.message : 'Could not open Stripe portal';
            set({ portalBusy: false, portalError: message }); if (!get().active) host.notify(message);
          }
        } finally { if (portal === ticket && !get().portalBusy) { ticket.controller.abort(); portal = null; } }
      },
    };
  });
}
