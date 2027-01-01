import { createStore } from 'zustand/vanilla';
import type { SecretRecord } from './handoffs';
import { parsePreview, responseBody, type EntryDependencies, type EntryState } from './types';
const unavailableNote = 'این لینک نامعتبر، منقضی یا قبلاً استفاده شده است. یک لینک جدید بخواهید.';
const deniedNote = 'این حساب فعلاً نمی‌تواند دعوت را بپذیرد. ایمیل حساب فعلی را تأیید کنید یا با حساب مقصد وارد شوید.';
export function createEntryStore(deps: EntryDependencies) {
  let generation = 0, disposed = false;
  let active: SecretRecord | null = null;
  let controller: AbortController | null = null;
  let cancelTimer: (() => void) | null = null;
  const stopTimer = () => { cancelTimer?.(); cancelTimer = null; };
  function cancel() { generation++; controller?.abort(); controller = null; stopTimer(); }
  const clearActive = () => { active = null; stopTimer(); deps.handoffs.clearInvite(); };
  const validActive = () => active && active.expires_at > deps.now() ? active : null;
  const preserveActive = () => { const record = validActive(); if (record) deps.handoffs.restoreInvite(record); };
  const store = createStore<EntryState>()((set, get) => ({
    phase: 'loading', busy: '', preview: null, note: '', message: null,
    async start() {
      if (disposed) return;
      preserveActive(); cancel(); active = null;
      set({ phase: 'loading', busy: '', preview: null, note: '', message: null });
      // Capture happens synchronously before reading credentials or scheduling any network request.
      if (deps.capture() === 'rejected') { set({ phase: 'unavailable' }); return; }
      const verification = deps.handoffs.readVerification(), notice = deps.handoffs.readNotice();
      const invite = deps.handoffs.readInvite();
      if (!verification && !notice && !invite) { set({ phase: 'unavailable' }); return; }
      if (!deps.identity()) { set({ phase: 'redirecting' }); deps.navigateLogin(); return; }
      if (verification) { await confirm(); return; }
      if (notice) { set({ phase: 'verification-pending' }); return; }
      active = deps.handoffs.readInvite(true);
      if (!validActive()) { clearActive(); set({ phase: 'unavailable' }); return; }
      await inspect();
    },
    async retry() {
      if (get().busy || disposed) return;
      if (get().phase === 'preview-error') await inspect();
      else if (get().phase === 'verification-retry') await confirm();
    },
    async accept() {
      if (get().busy || get().phase !== 'invite' || disposed) return;
      const record = validActive();
      if (!record) { clearActive(); set({ phase: 'unavailable' }); return; }
      const op = begin('accept'); set({ message: { kind: 'info', text: 'در حال پذیرفتن دعوت...' } });
      try {
        const response = await deps.request('/v1/invites/accept', { method: 'POST', body: JSON.stringify({ token: record.token }), signal: op.signal });
        const data = await responseBody(response);
        if (!op.current()) return;
        if (response.status === 409) {
          const fallback = get().preview;
          const received = parsePreview(data);
          clearActive(); set({ phase: 'already-member', message: null, preview: { ...received, workspaceId: received.workspaceId || fallback?.workspaceId || '', workspaceName: received.workspaceName || fallback?.workspaceName || '' } });
        } else if (response.status === 403) {
          deps.handoffs.restoreInvite(record); active = null;
          set({ phase: 'verification-pending', note: deniedNote, message: null });
        } else if (response.ok) {
          clearActive(); set({ phase: 'success', message: { kind: 'info', text: 'با موفقیت به فضای کاری اضافه شدید' } });
          scheduleNavigation(op.current, () => deps.navigateFiles());
        } else if ([400, 404, 410].includes(response.status)) {
          clearActive(); set({ phase: 'unavailable', message: null });
        } else {
          set({ message: { kind: 'error', text: typeof data.message === 'string' ? data.message : `پذیرفتن دعوت ناموفق بود (${response.status})` } }); armExpiry();
        }
      } catch (error) {
        if (recover(error, op.current)) { set({ message: { kind: 'error', text: 'پذیرفتن دعوت ناموفق بود. دوباره تلاش کنید.' } }); armExpiry(); }
      } finally { if (op.current()) set({ busy: '' }); }
    },
    async resend() {
      if (get().busy || get().phase !== 'verification-pending' || disposed) return;
      const op = begin('resend');
      try {
        const response = await deps.request('/v1/auth/email-verification/request', { method: 'POST', signal: op.signal });
        const data = await responseBody(response);
        if (!op.current()) return;
        set({ message: response.ok ? { kind: 'info', text: 'اگر ایمیل شما هنوز تأیید نشده باشد، لینک جدید ارسال شد.' } : { kind: 'error', text: typeof data.message === 'string' ? data.message : `ارسال ایمیل ناموفق بود (${response.status}).` } });
      } catch (error) { if (recover(error, op.current)) set({ message: { kind: 'error', text: 'ارسال ایمیل ناموفق بود. دوباره تلاش کنید.' } }); }
      finally { if (op.current()) set({ busy: '' }); }
    },
    back() { cancel(); clearActive(); deps.handoffs.clearVerification(); deps.handoffs.clearNotice(); set({ phase: 'redirecting', busy: '', message: null }); deps.navigateFiles(); },
    enterWorkspace() { if (get().phase === 'already-member') { const id = get().preview?.workspaceId; cancel(); deps.navigateFiles(id); } },
    switchAccount() { if (get().busy || disposed) return; preserveActive(); cancel(); active = null; set({ phase: 'redirecting', busy: '' }); deps.navigateLogin({ otherAccount: true }); },
    sessionExpired() { preserveActive(); cancel(); active = null; set({ phase: 'redirecting', busy: '', message: null }); deps.navigateLogin({ expired: true }); },
    dispose() { disposed = true; cancel(); active = null; },
  }));
  function begin(busy: EntryState['busy']) {
    cancel(); controller = new AbortController();
    const signal = controller.signal, version = generation, identity = deps.identity();
    store.setState({ busy, message: null });
    const current = () => {
      if (disposed || version !== generation || signal.aborted) return false;
      if (!identity || identity !== deps.identity()) { changed(); return false; }
      return true;
    };
    return { signal, current };
  }
  function changed() {
    cancel(); clearActive();
    store.setState({ phase: 'session-changed', busy: '', message: null });
  }
  function recover(error: unknown, current: () => boolean) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'session changed') { if (current()) changed(); return false; }
    if (message === 'session expired' || message === 'not authenticated') return false;
    return current();
  }
  function armExpiry() {
    stopTimer();
    const record = validActive();
    if (!record) { clearActive(); store.setState({ phase: 'unavailable', busy: '', message: null }); return; }
    cancelTimer = deps.schedule(() => { cancel(); clearActive(); store.setState({ phase: 'unavailable', busy: '', message: null }); }, Math.max(0, record.expires_at - deps.now()));
  }
  function scheduleNavigation(current: () => boolean, navigate: () => void) {
    stopTimer(); cancelTimer = deps.schedule(() => { cancelTimer = null; if (current()) navigate(); }, 400);
  }
  async function inspect() {
    const record = validActive();
    if (!record) { clearActive(); store.setState({ phase: 'unavailable', busy: '' }); return; }
    const op = begin('inspect'); store.setState({ phase: 'loading' });
    try {
      const response = await deps.inspect(record.token, op.signal);
      const data = await responseBody(response);
      if (!op.current()) return;
      if (response.ok && typeof data.workspace_name === 'string') store.setState({ phase: 'invite', preview: parsePreview(data) });
      else if (response.status >= 500 || response.status === 429) store.setState({ phase: 'preview-error' });
      else { clearActive(); store.setState({ phase: 'unavailable' }); }
      if (active) armExpiry();
    } catch (error) { if (recover(error, op.current)) { store.setState({ phase: 'preview-error' }); armExpiry(); } }
    finally { if (op.current()) store.setState({ busy: '' }); }
  }
  async function confirm() {
    const record = deps.handoffs.readVerification();
    if (!record) { store.setState({ phase: 'verification-pending', note: unavailableNote, busy: '', message: null }); return; }
    const op = begin('verify'); store.setState({ phase: 'loading', message: { kind: 'info', text: 'در حال تأیید ایمیل...' } });
    try {
      const response = await deps.request('/v1/auth/email-verification/confirm', { method: 'POST', body: JSON.stringify({ token: record.token }), signal: op.signal });
      if (!op.current()) return;
      if (response.ok) {
        deps.handoffs.clearVerification(); deps.handoffs.clearNotice();
        store.setState({ phase: 'success', message: { kind: 'info', text: 'ایمیل شما با موفقیت تأیید شد' } });
        scheduleNavigation(op.current, () => { if (deps.handoffs.readInvite()) void store.getState().start(); else deps.navigateFiles(); });
      } else if ([400, 403, 404, 410].includes(response.status)) {
        deps.handoffs.clearVerification(); store.setState({ phase: 'verification-pending', note: unavailableNote, message: null });
      } else store.setState({ phase: 'verification-retry', message: null });
    } catch (error) { if (recover(error, op.current)) store.setState({ phase: 'verification-retry', message: null }); }
    finally { if (op.current()) store.setState({ busy: '' }); }
  }
  return store;
}
export type EntryStore = ReturnType<typeof createEntryStore>;
