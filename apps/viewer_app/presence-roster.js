(function initPresenceRoster(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.FigmaPresenceRoster = api;
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function presenceRosterFactory() {
  'use strict';

  /**
   * Remove awareness-only presence that has stopped producing frames.
   *
   * The REST viewers endpoint remains the durable live-roster source. This
   * cache only bridges the short window between a peer's first awareness frame
   * and that peer appearing in the REST response. Keeping expired entries here
   * would re-add a disconnected or revoked peer forever after REST correctly
   * removed the session.
   */
  function pruneExpiredAwarenessActivity(activityByUser, now, maxAgeMs) {
    if (!activityByUser || typeof activityByUser.entries !== 'function') return [];
    const timestamp = Number(now);
    const ttl = Math.max(0, Number(maxAgeMs) || 0);
    const removedUserIds = [];
    for (const [userId, entry] of activityByUser.entries()) {
      const lastUpdate = Number(entry?.lastUpdate);
      if (!Number.isFinite(lastUpdate) || !Number.isFinite(timestamp) || timestamp - lastUpdate > ttl) {
        activityByUser.delete(userId);
        removedUserIds.push(String(userId));
      }
    }
    return removedUserIds;
  }

  /**
   * Decide whether a peer's final leaving frame still owns the visible
   * presence entry. Reloads create a fresh transport while the old socket is
   * closing, so frames from the two sockets can cross in flight. Once a newer
   * presence session has been observed, the older socket must not erase it.
   *
   * Peers from an older build do not send a presence_session_id. Preserve the
   * legacy behavior for those frames so rolling deployments still clean up.
   */
  function shouldAcceptPresenceLeave(activityByUser, payload) {
    if (!payload || payload.leaving !== true) return true;
    const userId = String(payload.from || '');
    if (!userId || !activityByUser || typeof activityByUser.get !== 'function') return true;
    const incomingSessionId = String(payload.presence_session_id || '').trim();
    const currentSessionId = String(
      activityByUser.get(userId)?.presenceSessionId || '',
    ).trim();
    return !incomingSessionId || !currentSessionId || incomingSessionId === currentSessionId;
  }

  function presenceLastActiveMs(viewer) {
    const value = viewer?.last_active ?? viewer?.lastActive ?? null;
    if (value == null || value === '') return Number.NEGATIVE_INFINITY;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
  }

  function preferredPresenceSession(current, candidate) {
    if (!current) return candidate;
    if (!candidate) return current;
    const activeDelta = Number(candidate.active === true) - Number(current.active === true);
    if (activeDelta !== 0) return activeDelta > 0 ? candidate : current;
    const currentLastActive = presenceLastActiveMs(current);
    const candidateLastActive = presenceLastActiveMs(candidate);
    return candidateLastActive > currentLastActive ? candidate : current;
  }

  function firstPresentValue(...values) {
    return values.find((value) => value != null && String(value).trim() !== '');
  }

  function mergePresenceSessions(current, candidate) {
    const preferred = preferredPresenceSession(current, candidate);
    const alternate = preferred === current ? candidate : current;
    const merged = { ...alternate, ...preferred };
    for (const key of [
      'user_id',
      'id',
      'session_id',
      'display_name',
      'name',
      'email',
      'avatar_url',
      'avatar',
      'color',
      'role',
    ]) {
      const value = firstPresentValue(preferred?.[key], alternate?.[key]);
      if (value != null) merged[key] = value;
    }
    merged.active = current?.active === true || candidate?.active === true;
    merged.spotlight = current?.spotlight === true || candidate?.spotlight === true;
    merged.observed = current?.observed === true || candidate?.observed === true;
    return merged;
  }

  /**
   * Collapse transport sessions into Figma-style human collaborators.
   *
   * Redis intentionally tracks one presence row per websocket so reconnects,
   * tab closes, and ownership cleanup remain correct. The editor roster is a
   * people surface, though: three tabs owned by the same account must produce
   * one avatar and one Follow target. Keep the newest active session as the
   * deterministic representative for the few nested actions that still carry
   * a session id, while OR-ing user-level activity flags across all sessions.
   */
  function collapsePresenceSessions(viewers, options = {}) {
    if (!Array.isArray(viewers)) return [];
    const excludedUserId = String(options.excludeUserId || '').trim();
    const collapsedByIdentity = new Map();
    viewers.forEach((viewer, index) => {
      if (!viewer || typeof viewer !== 'object') return;
      const userId = String(viewer.user_id || viewer.id || '').trim();
      if (userId && excludedUserId && userId === excludedUserId) return;
      // Do not merge anonymous guests merely because their display names
      // match. Their session id is the only stable identity available.
      const sessionId = String(viewer.session_id || '').trim();
      const identity = userId || (sessionId ? `session:${sessionId}` : `anonymous:${index}`);
      const existing = collapsedByIdentity.get(identity);
      collapsedByIdentity.set(
        identity,
        existing ? mergePresenceSessions(existing, viewer) : { ...viewer },
      );
    });
    return Array.from(collapsedByIdentity.values());
  }

  return {
    collapsePresenceSessions,
    pruneExpiredAwarenessActivity,
    shouldAcceptPresenceLeave,
  };
}));
