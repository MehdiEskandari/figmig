import { createNotificationsStore } from './store';
import type { NotificationApi, NotificationSocket, NotificationsHost, NotificationsRuntime } from './types';

// Browser resources are injected; one account epoch owns every socket, timer,
// ticket, callback and request. Closing the bell does not end that account epoch.
export function createNotificationsController(api: NotificationApi, host: NotificationsHost, runtime: NotificationsRuntime) {
  const store = createNotificationsStore(api, host);
  let identity = '', stopped = true, generation = 0, reconnectAttempt = 0;
  let socket: NotificationSocket | null = null, ticket: AbortController | null = null;
  let reconnect: unknown = null, poll: unknown = null;
  let removeOnline: (() => void) | null = null, removeVisibility: (() => void) | null = null;
  const alive = (version = generation) => !stopped && version === generation && !!identity && host.identity() === identity;
  function clearReconnect() { if (reconnect !== null) runtime.clearTimeout(reconnect); reconnect = null; }
  function scheduleReconnect() {
    if (!alive() || reconnect !== null || !runtime.online() || !runtime.visible()) return;
    const delay = Math.min(2 ** reconnectAttempt++ * 1000, 30000), version = generation;
    reconnect = runtime.timeout(() => { reconnect = null; if (alive(version)) void connect(); }, delay);
  }
  async function connect() {
    if (!alive()) { if (!stopped) stop(); return; }
    if (!runtime.online() || !runtime.visible()) { store.getState().setConnection('degraded'); return; }
    if (ticket || (socket && (socket.readyState === 0 || socket.readyState === 1))) return;
    clearReconnect(); const version = generation;
    const request = new AbortController(); ticket = request;
    store.getState().setConnection('connecting');
    try {
      const value = await api.ticket(request.signal);
      if (!alive(version) || request.signal.aborted) return;
      const next = runtime.socket(runtime.ticketUrl(value)); socket = next;
      const current = () => alive(version) && socket === next;
      next.addEventListener('open', () => { if (current()) { reconnectAttempt = 0; store.getState().setConnection('connected'); } });
      next.addEventListener('message', event => {
        if (!current()) return;
        try { if (typeof event.data === 'string') store.getState().push(JSON.parse(event.data)); } catch { /* malformed push must not affect the feed or badge */ }
      });
      next.addEventListener('error', () => { if (current()) store.getState().setConnection('degraded'); });
      next.addEventListener('close', () => {
        if (!current()) return;
        socket = null; store.getState().setConnection('degraded'); scheduleReconnect();
      });
    } catch {
      if (alive(version) && !request.signal.aborted) { store.getState().setConnection('degraded'); scheduleReconnect(); }
    } finally { if (ticket === request) ticket = null; }
  }
  function stop() {
    stopped = true; generation++; identity = ''; reconnectAttempt = 0;
    ticket?.abort(); ticket = null; clearReconnect();
    const old = socket; socket = null; try { old?.close(); } catch { /* resource already closed */ }
    if (poll !== null) runtime.clearInterval(poll); poll = null;
    removeOnline?.(); removeVisibility?.(); removeOnline = removeVisibility = null;
    store.getState().dispose();
  }
  function start() {
    const nextIdentity = host.identity();
    if (!nextIdentity || !host.userId()) { stop(); return; }
    if (!stopped && identity === nextIdentity) { store.getState().syncSources(); void connect(); return; }
    stop(); stopped = false; identity = nextIdentity; generation++;
    store.getState().syncActor();
    const wake = () => {
      if (!alive()) { if (!stopped) stop(); return; }
      if (runtime.visible()) { clearReconnect(); void connect(); void store.getState().refreshCount(); }
    };
    removeOnline = runtime.listenOnline(wake); removeVisibility = runtime.listenVisibility(wake);
    poll = runtime.interval(() => {
      if (!alive()) { stop(); return; }
      if (runtime.visible()) void store.getState().refreshCount();
    }, 60000);
    void connect(); void store.getState().load();
    if (runtime.visible()) void store.getState().refreshCount();
  }
  return { store, start, stop, reconnect: connect };
}
