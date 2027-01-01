(function installUserEventsTransport(root) {
  function resolveWebSocketUrl({
    ticket,
    realtimeBase = '',
    apiBase = '',
    locationHref = '',
  } = {}) {
    const opaqueTicket = String(ticket || '').trim();
    if (!opaqueTicket) throw new Error('user-events ticket is required');
    const pageUrl = new URL(locationHref || root.location?.href || 'http://127.0.0.1/');
    const hasExplicitRealtimeBase = String(realtimeBase || '').trim().length > 0;
    const target = new URL(
      hasExplicitRealtimeBase ? realtimeBase : (apiBase || pageUrl.origin),
      pageUrl,
    );
    // Direct-service development exposes API on 8080 and realtime on 8081.
    // Production's same-origin reverse proxy keeps `/ws` on the page origin.
    if (!hasExplicitRealtimeBase && target.port === '8080') {
      target.port = '8081';
    }
    target.protocol = target.protocol === 'https:' || target.protocol === 'wss:' ? 'wss:' : 'ws:';
    target.pathname = '/ws/user-events';
    target.search = '';
    target.hash = '';
    target.searchParams.set('ticket', opaqueTicket);
    return target.toString();
  }

  root.FigmaUserEventsTransport = Object.freeze({ resolveWebSocketUrl });
})(typeof window !== 'undefined' ? window : globalThis);
