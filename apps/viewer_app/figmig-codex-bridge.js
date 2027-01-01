const DEFAULT_AGENT_URL = 'http://127.0.0.1:8130';

function normalizedBaseUrl(value) {
  return String(value || DEFAULT_AGENT_URL).replace(/\/$/, '');
}

function fallbackClientId() {
  return `viewer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveFigmigClientId({ storage, cryptoObject } = {}) {
  const key = 'figmig:agents:client-id:v1';
  try {
    const existing = storage?.getItem(key);
    if (existing) return existing;
    const id = `viewer-${cryptoObject?.randomUUID?.() || fallbackClientId()}`;
    storage?.setItem(key, id);
    return id;
  } catch {
    return fallbackClientId();
  }
}

export function createFigmigCodexBridge({
  fetchImpl = globalThis.fetch,
  baseUrl = DEFAULT_AGENT_URL,
  clientId = 'viewer',
} = {}) {
  const serviceUrl = normalizedBaseUrl(baseUrl);

  async function requestJson(path, options = {}) {
    let response;
    try {
      response = await fetchImpl(`${serviceUrl}${path}`, options);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new Error(`Figmig Codex is unavailable at ${serviceUrl}. Start it with npm run start:agents. ${error?.message || ''}`.trim());
    }
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      // The status below still provides a useful error when a proxy returns HTML.
    }
    if (!response.ok) {
      throw new Error(payload?.error || `Figmig Codex returned HTTP ${response.status}.`);
    }
    return payload;
  }

  return Object.freeze({
    clientId,
    baseUrl: serviceUrl,
    async status() {
      return requestJson('/api/agents/status', { method: 'GET', cache: 'no-store' });
    },
    async publishContext(context) {
      return requestJson('/api/agents/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, context }),
      });
    },
    async nextCommand() {
      const payload = await requestJson(`/api/agents/commands/next?clientId=${encodeURIComponent(clientId)}`, {
        method: 'GET',
        cache: 'no-store',
      });
      return payload?.command || null;
    },
    async completeCommand(commandId, { result = null, error = '' } = {}) {
      return requestJson(`/api/agents/commands/${encodeURIComponent(commandId)}/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, result, error }),
      });
    },
    async send(request, { signal } = {}) {
      const payload = await requestJson('/api/agents/chat', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, clientId }),
      });
      if (!payload?.text) throw new Error('Figmig Codex returned an empty response.');
      return payload;
    },
  });
}

export function installFigmigCodexBridge(windowObject = globalThis.window) {
  if (!windowObject?.addEventListener || !windowObject?.fetch) return null;
  const clientId = resolveFigmigClientId({
    storage: windowObject.sessionStorage,
    cryptoObject: windowObject.crypto,
  });
  const bridge = createFigmigCodexBridge({
    fetchImpl: windowObject.fetch.bind(windowObject),
    baseUrl: windowObject.FIGMIG_CODEX_URL || DEFAULT_AGENT_URL,
    clientId,
  });
  windowObject.FigmigCodexBridge = bridge;

  let lastContext = '';
  let stopped = false;
  let processingCommand = false;
  let publishingContext = false;
  let checkingTransport = false;
  let transportReady = false;
  let transportEpoch = 0;
  let reconnectTimer = null;
  let retryDelay = 1_000;
  const connect = (force = false) => {
    const api = windowObject.FigmigAgents;
    if (!api?.connect) return false;
    if (force || !api.isConnected?.()) api.connect(bridge);
    return true;
  };
  const scheduleReconnect = (delay) => {
    if (stopped || reconnectTimer !== null) return;
    reconnectTimer = windowObject.setTimeout(() => {
      reconnectTimer = null;
      void tryAutomaticConnect();
    }, delay);
  };
  const transportUnavailable = (epoch) => {
    if (stopped || epoch !== transportEpoch) return;
    transportReady = false;
    transportEpoch += 1;
    lastContext = '';
    scheduleReconnect(retryDelay);
  };
  const tryAutomaticConnect = async (force = false) => {
    if (stopped || checkingTransport || (transportReady && !force)) return;
    checkingTransport = true;
    try {
      await bridge.status();
      if (stopped) return;
      transportReady = true;
      transportEpoch += 1;
      retryDelay = 1_000;
      connect(force);
      void publishCurrentContext();
    } catch {
      if (stopped) return;
      transportReady = false;
      transportEpoch += 1;
      lastContext = '';
      scheduleReconnect(retryDelay);
      retryDelay = Math.min(retryDelay * 2, 60_000);
    } finally {
      checkingTransport = false;
    }
  };
  const publishCurrentContext = async () => {
    // The viewer reports an installed bridge object as connected even when
    // its service is offline. Only HTTP health can authorize this heartbeat:
    // building a selection snapshot can traverse a large document branch.
    if (stopped || !transportReady || publishingContext) return;
    connect();
    const api = windowObject.FigmigAgents;
    if (!api?.isConnected?.()) return;
    publishingContext = true;
    const epoch = transportEpoch;
    try {
      const context = api.getSnapshot?.().context;
      const serialized = JSON.stringify(context || {});
      if (serialized === lastContext) return;
      try {
        await bridge.publishContext(context);
        if (!stopped && transportReady && epoch === transportEpoch) lastContext = serialized;
      } catch {
        transportUnavailable(epoch);
      }
    } catch {
      // A temporarily unavailable viewer snapshot is not a transport failure.
    } finally {
      publishingContext = false;
    }
  };
  const transportRequest = async (request, epoch) => {
    try {
      return await request();
    } catch (error) {
      transportUnavailable(epoch);
      throw error;
    }
  };
  const processNextCommand = async () => {
    if (stopped || !transportReady || processingCommand) return;
    connect();
    const api = windowObject.FigmigAgents;
    if (!api?.isConnected?.() || typeof api.executeCommand !== 'function') return;
    processingCommand = true;
    const epoch = transportEpoch;
    let command = null;
    try {
      command = await transportRequest(() => bridge.nextCommand(), epoch);
      if (!command || stopped || !transportReady || epoch !== transportEpoch) return;
      const result = await api.executeCommand(command);
      if (stopped || !transportReady || epoch !== transportEpoch) return;
      await transportRequest(() => bridge.completeCommand(command.id, { result }), epoch);
      void publishCurrentContext();
    } catch (error) {
      if (command?.id && !stopped && transportReady && epoch === transportEpoch) {
        try {
          await transportRequest(() => bridge.completeCommand(command.id, {
            error: error?.message || 'The Figmig viewer could not execute the command.',
          }), epoch);
        } catch {
          // Health probes resume polling after the local service returns.
        }
      }
    } finally {
      processingCommand = false;
    }
  };

  windowObject.addEventListener('figmig:codex-connect-request', () => {
    if (stopped) return;
    if (reconnectTimer !== null) windowObject.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    void tryAutomaticConnect(true);
  });
  const contextTimer = windowObject.setInterval(publishCurrentContext, 2_000);
  const commandTimer = windowObject.setInterval(processNextCommand, 750);
  scheduleReconnect(0);
  windowObject.addEventListener('pagehide', () => {
    stopped = true;
    if (reconnectTimer !== null) windowObject.clearTimeout(reconnectTimer);
    reconnectTimer = null;
    windowObject.clearInterval(contextTimer);
    windowObject.clearInterval(commandTimer);
  }, { once: true });
  return bridge;
}

if (typeof window !== 'undefined') installFigmigCodexBridge(window);
