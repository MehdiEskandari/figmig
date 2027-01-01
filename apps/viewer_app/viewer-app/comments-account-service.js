/** Canonical account Comments service extracted from viewer-loader. Native UI
 * and React share these requests; this module has no DOM or comment editor. */
let nextCommentScopeEpoch = 0;

export function createCommentPayload(input = {}) {
  const body = String(input.body || '').trim();
  if (!body) throw new Error('comment body must not be empty');
  const payload = {
    body,
    ...(input.parentId ? { parent_id: input.parentId } : {}),
    ...(input.nodeId ? { node_id: input.nodeId } : {}),
    ...(input.pageId ? { page_id: input.pageId } : {}),
    ...(input.x != null &&
    input.y != null &&
    Number.isFinite(Number(input.x)) &&
    Number.isFinite(Number(input.y))
      ? { position_x: Number(input.x), position_y: Number(input.y) }
      : {}),
    ...(input.offsetX != null &&
    input.offsetY != null &&
    Number.isFinite(Number(input.offsetX)) &&
    Number.isFinite(Number(input.offsetY))
      ? {
          anchor_offset_x: Number(input.offsetX),
          anchor_offset_y: Number(input.offsetY),
        }
      : {}),
    ...(input.regionWidth != null &&
    input.regionHeight != null &&
    Number.isFinite(Number(input.regionWidth)) &&
    Number.isFinite(Number(input.regionHeight)) &&
    Number(input.regionWidth) > 0 &&
    Number(input.regionHeight) > 0
      ? {
          region_width: Number(input.regionWidth),
          region_height: Number(input.regionHeight),
        }
      : {}),
    ...(Array.isArray(input.attachments) && input.attachments.length
      ? {
          attachments: input.attachments.slice(0, 5).map((attachment) => ({
            asset_url: attachment.asset_url,
            content_type: attachment.content_type,
            byte_size: Number(attachment.byte_size),
            sha256: attachment.sha256,
          })),
        }
      : {}),
  };
  return payload;
}
export function updateCommentPayload(commentId, patch = {}) {
  const id = String(commentId || '').trim();
  if (!id) throw new Error('comment id is required');
  const payload = {};
  if (Object.prototype.hasOwnProperty.call(patch, 'body')) {
    payload.body = String(patch.body || '').trim();
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'resolved')) {
    payload.resolved = patch.resolved === true;
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'nodeId')) {
    if (patch.nodeId) {
      payload.node_id = patch.nodeId;
    } else {
      payload.detach_node = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'pageId')) {
    if (patch.pageId) payload.page_id = patch.pageId;
  }
  if (
    Object.prototype.hasOwnProperty.call(patch, 'x') &&
    Object.prototype.hasOwnProperty.call(patch, 'y')
  ) {
    if (patch.x == null && patch.y == null) {
      payload.clear_position = true;
    } else {
      payload.position_x = Number(patch.x);
      payload.position_y = Number(patch.y);
    }
  }
  if (
    Object.prototype.hasOwnProperty.call(patch, 'offsetX') &&
    Object.prototype.hasOwnProperty.call(patch, 'offsetY')
  ) {
    if (patch.offsetX == null && patch.offsetY == null) {
      payload.clear_anchor_offset = true;
    } else {
      payload.anchor_offset_x = Number(patch.offsetX);
      payload.anchor_offset_y = Number(patch.offsetY);
    }
  }
  if (
    Object.prototype.hasOwnProperty.call(patch, 'regionWidth') &&
    Object.prototype.hasOwnProperty.call(patch, 'regionHeight')
  ) {
    if (patch.regionWidth == null && patch.regionHeight == null) {
      payload.clear_region = true;
    } else {
      payload.region_width = Number(patch.regionWidth);
      payload.region_height = Number(patch.regionHeight);
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'attachments')) {
    payload.attachments = (Array.isArray(patch.attachments) ? patch.attachments : [])
      .slice(0, 5)
      .map((attachment) => ({
        asset_url: attachment.asset_url,
        content_type: attachment.content_type,
        byte_size: Number(attachment.byte_size),
        sha256: attachment.sha256,
      }));
  }
  return { id, payload };
}

const modes = ['everything', 'mentions', 'nothing'];
const detached = (records) => records.map((record) => ({ ...record }));
const abortError = () => new DOMException('The comment context changed.', 'AbortError');

export function createCommentsAccountService({
  documentId,
  workspaceId,
  role,
  apiFetch,
  getScope,
  isMounted,
  getRecords,
  setRecords,
  getMetadata,
  setMetadata,
  render,
  publish,
  renderMenus,
  warn = (...args) => console.warn(...args),
  FileClass = globalThis.File,
  FormDataClass = globalThis.FormData,
  now = () => new Date().toISOString(),
  subscribeScope = () => () => {},
}) {
  const docId = String(documentId),
    workspace = String(workspaceId || ''),
    preferenceKey = (mode) => `email.comments.file.${docId}.${mode}`;
  let revision = 0,
    refreshPromise = null,
    refreshOperation = null,
    refreshSequence = 0,
    snapshotSequence = 0,
    disposed = false;
  const reactions = new Map(),
    preferenceRequests = new Map();
  const scopeTokens = new Map(),
    capturedOperations = new WeakSet();
  function liveScope(includePage = true) {
    const key = includePage ? 'page' : 'document',
      value = getScope({ includePage });
    const previous = scopeTokens.get(key);
    if (!previous || previous.value !== value)
      scopeTokens.set(key, { value, sequence: ++nextCommentScopeEpoch });
    return scopeTokens.get(key);
  }
  function capture(options = {}, { includePage = true } = {}) {
    if (capturedOperations.has(options)) return options;
    const captured = liveScope(includePage);
    const operation = Object.freeze({
      signal: options.signal,
      scoped: !!options.signal || typeof options.isCurrent === 'function',
      isCurrent() {
        try {
          return (
            !disposed &&
            !options.signal?.aborted &&
            isMounted() &&
            liveScope(includePage) === captured &&
            (typeof options.isCurrent !== 'function' || options.isCurrent() === true)
          );
        } catch {
          return false;
        }
      },
    });
    capturedOperations.add(operation);
    return operation;
  }
  const current = (operation) => operation.isCurrent();
  const optionsFor = (operation) => (operation.signal ? { signal: operation.signal } : {});
  function syncDefaultNotificationMode({ notify = true } = {}) {
    const metadata = getMetadata();
    if (metadata.notificationModeExplicit) return;
    const count = metadata.me?.id
      ? getRecords().filter((record) => record.author_user_id === metadata.me.id).length
      : 0;
    setMetadata({ notificationMode: role === 'owner' || count >= 2 ? 'everything' : 'mentions' });
    if (notify) renderMenus();
  }
  function assign(records, { notify = true } = {}) {
    setRecords(records);
    revision++;
    syncDefaultNotificationMode({ notify: false });
    if (notify) {
      render();
      publish();
    }
  }
  function emit() {
    render();
    publish();
  }
  async function request(path, init, operation, label, { json = false, allow404 = false } = {}) {
    if (!current(operation)) return null;
    const response = await apiFetch(path, { ...init, ...optionsFor(operation) });
    if (!current(operation)) return null;
    if (!response.ok && !(allow404 && response.status === 404))
      throw new Error(`${label} ${response.status}`);
    if (!json) return { response };
    const data = await response.json();
    return current(operation) ? { response, data } : null;
  }
  async function readSnapshot(operation) {
    if (!current(operation)) return null;
    const sequence = ++refreshSequence;
    const result = await request(
      `/v1/documents/${encodeURIComponent(docId)}/comments`,
      {},
      operation,
      'comments',
      { json: true },
    );
    return result
      ? { records: Array.isArray(result.data.comments) ? result.data.comments : [], sequence }
      : null;
  }
  function applySnapshot(snapshot, operation, notify = true) {
    if (!snapshot || !current(operation)) return false;
    if (snapshot.sequence < snapshotSequence) return true;
    snapshotSequence = snapshot.sequence;
    assign(snapshot.records, { notify: false });
    if (notify) {
      render();
      if (!current(operation)) return false;
      publish();
    }
    return true;
  }
  async function refreshCaptured(operation) {
    try {
      const snapshot = await readSnapshot(operation);
      if (!snapshot || !applySnapshot(snapshot, operation)) return false;
      return detached(getRecords());
    } catch (error) {
      if (!current(operation)) return false;
      if (operation.scoped) throw error;
      warn('viewer-loader: comments fetch failed', error);
      return detached(getRecords());
    }
  }
  function refresh(options = {}) {
    const operation = capture(options);
    if (operation.scoped) return refreshCaptured(operation);
    if (refreshPromise && refreshOperation?.isCurrent()) return refreshPromise;
    refreshOperation = operation;
    const task = refreshCaptured(operation);
    refreshPromise = task.finally(() => {
      if (refreshPromise === wrapped) refreshPromise = null;
    });
    const wrapped = refreshPromise;
    return wrapped;
  }
  function staged(value, snapshot, operation) {
    let used = false;
    return Object.freeze({
      value,
      isCurrent: () => !used && current(operation),
      commit(transaction, { write = () => {}, publish: publishExtra = () => {} } = {}) {
        if (used || !current(operation) || !transaction?.isCurrent()) return false;
        // Neither assignment nor the caller's domain write may publish before
        // the transaction acknowledges its own source change.
        const success = transaction.commit(
          () => {
            if (
              !current(operation) ||
              !(typeof snapshot === 'function'
                ? snapshot() !== false
                : applySnapshot(snapshot, operation, false))
            )
              return false;
            write(value);
            used = true;
          },
          () => {
            emit();
            publishExtra(value);
          },
        );
        return success === true;
      },
    });
  }
  async function mutation(
    path,
    init,
    label,
    options = {},
    { json = true, allow404 = false, prepare = false } = {},
  ) {
    const operation = capture(options);
    try {
      const result = await request(path, init, operation, label, { json, allow404 });
      if (!result) return false;
      const value = json ? result.data : true;
      if (!prepare && !operation.scoped) {
        // Legacy create/update already accepted their server write; an ordinary
        // refresh failure returns cached data instead of reporting that write
        // as failed. Explicit staged/scoped calls retain strict refresh errors.
        const refreshed = await refresh();
        return refreshed !== false && current(operation) ? value : false;
      }
      const snapshot = await readSnapshot(operation);
      if (!snapshot || !current(operation)) return false;
      if (prepare) return staged(value, snapshot, operation);
      return applySnapshot(snapshot, operation) ? value : false;
    } catch (error) {
      if (!current(operation)) return false;
      throw error;
    }
  }
  const create = (input = {}, options = {}) =>
    mutation(
      `/v1/documents/${encodeURIComponent(docId)}/comments`,
      { method: 'POST', body: JSON.stringify(createCommentPayload(input)) },
      'create',
      options,
    );
  const update = (id, patch = {}, options = {}) => {
    const command = updateCommentPayload(id, patch);
    return mutation(
      `/v1/comments/${encodeURIComponent(command.id)}`,
      { method: 'PATCH', body: JSON.stringify(command.payload) },
      'update',
      options,
    );
  };
  const prepareCreate = (input = {}, options = {}) =>
    mutation(
      `/v1/documents/${encodeURIComponent(docId)}/comments`,
      { method: 'POST', body: JSON.stringify(createCommentPayload(input)) },
      'create',
      options,
      { prepare: true },
    );
  const prepareUpdate = (id, patch = {}, options = {}) => {
    const command = updateCommentPayload(id, patch);
    return mutation(
      `/v1/comments/${encodeURIComponent(command.id)}`,
      { method: 'PATCH', body: JSON.stringify(command.payload) },
      'update',
      options,
      { prepare: true },
    );
  };
  const prepareRemove = (commentId, options = {}) => {
    const id = String(commentId || '').trim();
    if (!id) throw new Error('comment id is required');
    // The legacy Sharing remove method below keeps its existing publication
    // contract. React reply deletion acknowledges before this staged GET emits.
    return mutation(
      `/v1/comments/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      'delete',
      options,
      { json: false, allow404: true, prepare: true },
    );
  };
  async function remove(commentId, options = {}) {
    const id = String(commentId || '').trim();
    if (!id) throw new Error('comment id is required');
    const operation = capture(options);
    try {
      const result = await request(
        `/v1/comments/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
        operation,
        'delete',
        { allow404: true },
      );
      if (!result) return false;
      // Preserve Sharing's independent scoped DELETE -> GET ordering. Legacy
      // callers retain the coalesced/cached-data refresh behavior.
      const refreshed = operation.scoped ? await refreshCaptured(operation) : await refresh();
      return refreshed !== false && current(operation);
    } catch (error) {
      if (!current(operation)) return false;
      throw error;
    }
  }
  async function uploadAttachment(file, options = {}) {
    if (!(file instanceof FileClass)) throw new Error('attachment file is required');
    if (!['image/png', 'image/jpeg', 'image/gif'].includes(file.type))
      throw new Error('comments support PNG, JPEG, and GIF attachments');
    if (file.size <= 0 || file.size > 10 * 1024 * 1024)
      throw new Error('comment attachments must be 10 MiB or smaller');
    const operation = capture(options);
    if (!current(operation)) throw abortError();
    const formData = new FormDataClass();
    formData.append('file', file, file.name);
    try {
      const result = await request(
        `/v1/documents/${encodeURIComponent(docId)}/assets?purpose=comment`,
        { method: 'POST', body: formData },
        operation,
        'attachment upload',
        { json: true },
      );
      if (!result) throw abortError();
      const uploaded = result.data;
      return {
        asset_url: uploaded.asset_url,
        download_url: uploaded.download_url || uploaded.asset_url,
        content_type: uploaded.content_type,
        byte_size: uploaded.byte_size,
        sha256: uploaded.sha256,
        name: file.name,
      };
    } catch (error) {
      if (!current(operation)) throw abortError();
      throw error;
    }
  }
  function rootIdFor(commentId) {
    const byId = new Map(getRecords().map((record) => [record.id, record]));
    let value = byId.get(commentId);
    const seen = new Set();
    while (value?.parent_id && !seen.has(value.id)) {
      seen.add(value.id);
      value = byId.get(value.parent_id) || value;
      if (!value?.parent_id) break;
    }
    return value?.id || commentId;
  }
  function threadIds(commentId) {
    const ids = new Set([rootIdFor(commentId)]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const record of getRecords())
        if (record.parent_id && ids.has(record.parent_id) && !ids.has(record.id)) {
          ids.add(record.id);
          changed = true;
        }
    }
    return ids;
  }
  async function setRead(commentId, read, options = {}, all = false, prepare = false) {
    const rootId = all ? '' : rootIdFor(commentId),
      ids = all ? new Set(getRecords().map((record) => record.id)) : threadIds(rootId),
      operation = capture(options);
    if (!current(operation)) return false;
    const path = all
      ? `/v1/documents/${encodeURIComponent(docId)}/comments/read`
      : `/v1/comments/${encodeURIComponent(rootId)}/read`;
    const init = read ? { method: 'POST', body: JSON.stringify({}) } : { method: 'DELETE' };
    if (prepare)
      return mutation(
        path,
        init,
        all ? 'mark all comments read' : read ? 'mark thread read' : 'mark thread unread',
        options,
        { json: false, prepare: true },
      );
    if (!getRecords().some((record) => ids.has(record.id) && !!record.read_at !== read))
      return true;
    const previous = getRecords(),
      next = previous.map((record) =>
        ids.has(record.id) ? { ...record, read_at: read ? now() : null } : record,
      );
    assign(next);
    const ownRevision = revision;
    try {
      return !!(await request(
        path,
        init,
        operation,
        all ? 'mark all comments read' : read ? 'mark thread read' : 'mark thread unread',
      ));
    } catch (error) {
      if (!current(operation)) return false;
      if (revision === ownRevision && getRecords() === next) {
        if (read && !all) await refresh(options);
        else assign(previous);
      }
      warn('viewer-loader: comment read state update failed', error);
      return false;
    }
  }
  async function setReaction(commentId, emoji, active, options = {}, prepare = false) {
    const comment = getRecords().find((record) => record.id === commentId),
      key = `${commentId}:${emoji}`;
    const previousRequest = reactions.get(key);
    if (previousRequest && !previousRequest.operation.isCurrent()) reactions.delete(key);
    if (!comment || !emoji || reactions.has(key)) return false;
    const operation = capture(options),
      token = { operation };
    if (!current(operation)) return false;
    reactions.set(key, token);
    const path = active
      ? `/v1/comments/${encodeURIComponent(commentId)}/reactions`
      : `/v1/comments/${encodeURIComponent(commentId)}/reactions/${encodeURIComponent(emoji)}`;
    const init = active
      ? { method: 'POST', body: JSON.stringify({ emoji }) }
      : { method: 'DELETE' };
    if (prepare) {
      try {
        return await mutation(path, init, 'reaction', options, { json: false, prepare: true });
      } finally {
        if (reactions.get(key) === token) reactions.delete(key);
      }
    }
    const previous =
      comment.reactions && typeof comment.reactions === 'object'
        ? JSON.parse(JSON.stringify(comment.reactions))
        : {};
    const existing = previous[emoji] || { count: 0, me_reacted: false },
      delta = active === (existing.me_reacted === true) ? 0 : active ? 1 : -1;
    const next = { ...previous },
      count = Math.max(0, (Number(existing.count) || 0) + delta);
    if (count) next[emoji] = { count, me_reacted: active };
    else delete next[emoji];
    comment.reactions = next;
    revision++;
    render();
    try {
      const result = await request(path, init, operation, 'reaction');
      if (!result) return false;
      return (await refresh(options)) !== false;
    } catch (error) {
      if (!current(operation)) return false;
      if (
        getRecords().find((record) => record.id === commentId) === comment &&
        comment.reactions === next
      ) {
        comment.reactions = previous;
        revision++;
        render();
      }
      warn('viewer-loader: comment reaction failed', error);
      return false;
    } finally {
      if (reactions.get(key) === token) {
        reactions.delete(key);
        if (current(operation)) render();
      }
    }
  }
  async function loadMe() {
    const operation = capture({}, { includePage: false });
    try {
      const result = await request('/v1/me', {}, operation, 'me', { json: true });
      if (result) {
        setMetadata({ me: result.data });
        revision++;
      }
    } catch {
      /* retain native best-effort identity load */
    }
  }
  async function loadMentionCandidates() {
    if (!workspace) return [];
    const operation = capture({}, { includePage: false });
    try {
      const result = await request(
        `/v1/workspaces/${encodeURIComponent(workspace)}/members?limit=200`,
        {},
        operation,
        'members',
        { json: true },
      );
      if (!result) return [];
      const mentionCandidates = (Array.isArray(result.data.members) ? result.data.members : [])
        .filter((member) => member?.email)
        .map((member) => ({
          userId: member.user_id || null,
          displayName: member.display_name || member.email,
          email: member.email,
        }));
      setMetadata({ mentionCandidates });
      revision++;
      return mentionCandidates.map((candidate) => ({ ...candidate }));
    } catch {
      if (current(operation)) {
        setMetadata({ mentionCandidates: [] });
        revision++;
      }
      return [];
    }
  }
  async function loadNotificationMode() {
    const operation = capture({}, { includePage: false });
    try {
      const result = await request(
        '/v1/me/notification-prefs',
        {},
        operation,
        'notification prefs',
        { json: true },
      );
      if (!result) return false;
      const mode = modes.find((mode) => result.data?.prefs?.[preferenceKey(mode)] === true);
      setMetadata({
        notificationModeExplicit: !!mode,
        ...(mode ? { notificationMode: mode } : {}),
      });
      revision++;
      if (mode) renderMenus();
      else syncDefaultNotificationMode();
      return true;
    } catch (error) {
      if (current(operation)) warn('viewer-loader: comment notification prefs fetch failed', error);
      return false;
    }
  }
  async function persistNotificationMode(nextMode, options = {}) {
    const normalized = modes.includes(nextMode) ? nextMode : 'everything',
      operation = capture(options),
      key = 'notification',
      token = {};
    if (!current(operation)) return false;
    preferenceRequests.set(key, token);
    const previous = getMetadata();
    setMetadata({ notificationMode: normalized, notificationModeExplicit: true });
    revision++;
    renderMenus();
    try {
      const prefs = Object.fromEntries(
        modes.map((mode) => [preferenceKey(mode), mode === normalized]),
      );
      return !!(await request(
        '/v1/me/notification-prefs',
        { method: 'PATCH', body: JSON.stringify({ prefs }) },
        operation,
        'notification prefs',
      ));
    } catch (error) {
      if (!current(operation)) return false;
      if (preferenceRequests.get(key) === token) {
        setMetadata({
          notificationMode: previous.notificationMode,
          notificationModeExplicit: previous.notificationModeExplicit,
        });
        revision++;
        renderMenus();
      }
      warn('viewer-loader: comment notification prefs update failed', error);
      return false;
    } finally {
      if (preferenceRequests.get(key) === token) preferenceRequests.delete(key);
    }
  }
  async function prepareNotificationMode(nextMode, options = {}) {
    const normalized = modes.includes(nextMode) ? nextMode : 'everything',
      operation = capture(options);
    try {
      const prefs = Object.fromEntries(
        modes.map((mode) => [preferenceKey(mode), mode === normalized]),
      );
      const result = await request(
        '/v1/me/notification-prefs',
        { method: 'PATCH', body: JSON.stringify({ prefs }) },
        operation,
        'notification prefs',
      );
      if (!result) return false;
      return staged(
        true,
        () => {
          setMetadata({ notificationMode: normalized, notificationModeExplicit: true });
          revision++;
        },
        operation,
      );
    } catch (error) {
      if (!current(operation)) return false;
      throw error;
    }
  }
  function observeScope() {
    liveScope();
    liveScope(false);
  }
  const unsubscribeScope = subscribeScope(observeScope);
  return Object.freeze({
    refresh,
    create,
    update,
    remove,
    uploadAttachment,
    prepareCreate,
    prepareUpdate,
    prepareRemove,
    markThreadRead: (id, options) => setRead(id, true, options),
    markThreadUnread: (id, options) => setRead(id, false, options),
    markAllCommentsRead: (options) => setRead('', true, options, true),
    prepareRead: (id, read, options) => setRead(id, read, options, false, true),
    prepareReadAll: (options) => setRead('', true, options, true, true),
    setReaction,
    prepareReaction: (id, emoji, active, options) => setReaction(id, emoji, active, options, true),
    loadMe,
    loadMentionCandidates,
    loadNotificationMode,
    persistNotificationMode,
    prepareNotificationMode,
    syncDefaultNotificationMode,
    observeScope,
    captureOperation: capture,
    getRecords: () => getRecords(),
    // Observe actor/document ABA without exposing auth tokens or record snapshots to UI.
    getScopeEpoch: () => liveScope(false).sequence,
    getRevision: () => revision,
    getCurrentUser: () => (getMetadata().me ? { ...getMetadata().me } : null),
    getMentionCandidates: () => getMetadata().mentionCandidates.map((value) => ({ ...value })),
    getNotificationMode: () => getMetadata().notificationMode,
    isReactionPending: (key) => reactions.get(key)?.operation.isCurrent() === true,
    // Called only after a pending record has been accepted locally. Its source
    // predicate is the captured pending record, not the now-closed draft. Page
    // focus may change; actor/document/branch/permission and record may not.
    captureReconciliation: (isPendingCurrent) =>
      capture({ isCurrent: isPendingCurrent }, { includePage: false }),
    dispose() {
      disposed = true;
      unsubscribeScope?.();
      reactions.clear();
      preferenceRequests.clear();
    },
  });
}
