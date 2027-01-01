import {
  createCommentsReactAdapter,
  projectCommentsPanel,
  projectCommentsCanvas,
} from './comments-react-adapter.js';

const text = (value) => String(value ?? '');
const list = (value) => (Array.isArray(value) ? value : []);
const stamp = (value) => (typeof value === 'number' ? value : Number(new Date(value || 0)) || 0);
const unavailable = Object.freeze({
  scopeKey: '',
  pageId: '',
  permissionKey: '',
  available: false,
  panelVisible: false,
  player: false,
  canCompose: false,
  canAttach: false,
});
const valueOf = (record, local, account) => record?.[account] ?? record?.[local];
const parentId = (record) => text(valueOf(record, 'parentId', 'parent_id'));
const pageId = (record) => text(valueOf(record, 'pageId', 'page_id'));
const body = (record) => text(valueOf(record, 'text', 'body'));
const resolved = (record) => !!valueOf(record, 'resolvedAt', 'resolved_at');
const createdAt = (record) => stamp(valueOf(record, 'createdAt', 'created_at'));
const updatedAt = (record) =>
  stamp(valueOf(record, 'updatedAt', 'updated_at')) || createdAt(record);
const readAt = (record) => valueOf(record, 'readAt', 'read_at');
const userId = (record) => text(record?.author_user_id ?? record?.authorUserId ?? record?.authorId);
const targetKey = (id, kind) => `${kind}:${id}`;

function author(record, mode, root = false) {
  const name =
    mode === 'account'
      ? text(record?.author_display_name || record?.author_email || record?.authorName || 'Deleted')
      : text(record?.authorName || record?.authorEmail || (root ? 'You' : 'Collaborator')).trim() ||
        'Collaborator';
  const avatarUrl = text(record?.author_avatar_url || record?.authorAvatarUrl || record?.avatarUrl);
  const key = text(
    userId(record) ||
      record?.author_email ||
      record?.authorEmail ||
      (mode === 'local' && avatarUrl) ||
      name,
  );
  return { name, avatarUrl, key: mode === 'local' ? key.toLowerCase() : key };
}
function attachments(record) {
  return list(record?.attachments).map((value) => ({
    id: text(value.id || value.sha256 || value.asset_url || value.assetUrl || value.url),
    url: text(value.download_url || value.url || value.asset_url || value.assetUrl),
    name: text(value.name),
    assetUrl: text(value.asset_url || value.assetUrl),
    contentType: text(value.content_type || value.contentType),
    byteSize: Number(value.byte_size ?? value.byteSize) || 0,
    sha256: text(value.sha256),
  }));
}
function reactions(record, preferred) {
  const source = record?.reactions || {},
    known = list(preferred).filter(
      (emoji, index, all) => all.indexOf(emoji) === index && Number(source[emoji]?.count) > 0,
    );
  const extra = Object.keys(source)
    .filter((emoji) => !known.includes(emoji) && Number(source[emoji]?.count) > 0)
    .sort((a, b) => a.localeCompare(b));
  return [...known, ...extra].map((emoji) => ({
    emoji,
    count: Number(source[emoji].count),
    mine: source[emoji].me_reacted === true,
  }));
}
// A refreshed server array can contain new object identities with identical
// content. Only command-relevant record changes advance its source token.
function recordSignature(record) {
  return JSON.stringify([
    text(record.id),
    parentId(record),
    pageId(record),
    body(record),
    createdAt(record),
    updatedAt(record),
    resolved(record),
    readAt(record) || '',
    userId(record),
    author(record, Object.hasOwn(record, 'body') ? 'account' : 'local'),
    text(record.author_email || record.authorEmail),
    attachments(record),
    Object.entries(record.reactions || {}).sort(([a], [b]) => a.localeCompare(b)),
    record.kind || '',
    record.serverComment === true,
    record.serverPending === true,
    text(record.syncError),
    record.canEdit,
    record.canDelete,
    [
      'x',
      'y',
      'targetId',
      'targetKind',
      'targetLabel',
      'anchorOffsetX',
      'anchorOffsetY',
      'regionWidth',
      'regionHeight',
      'position_x',
      'position_y',
      'node_id',
      'anchor_offset_x',
      'anchor_offset_y',
      'region_width',
      'region_height',
    ].map((key) => record[key] ?? null),
  ]);
}

/** Native-only index over canonical records. It owns no document mutations or
 * editable UI state. The revision reader must advance for every actual local,
 * account, restore and realtime record ingress, including in-place changes. */
export function createCommentsNativePresentation({
  getContext,
  getRecordsVersion,
  getRecordsEpoch = () => 0,
  readRecords,
  getCurrentUserId,
  getActiveId,
  getPanelOptions,
  getCanvasLayout,
  getCapabilities,
  getPageLabel,
  getTimeLabel,
  getCurrentAuthor,
  getMentions,
  getFrequentEmojis,
  getReactionOrder = getFrequentEmojis,
}) {
  let scope = '',
    version = Symbol('unread'),
    sequence = 0,
    mode = 'local',
    recordEpoch;
  let records = new Map(),
    threads = new Map(),
    panelRoots = [],
    versions = new Map(),
    signatures = new Map();
  let cardCache = new Map(),
    entryCache = new Map();
  function index() {
    const context = getContext();
    if (!context.available) {
      reset();
      return false;
    }
    const key = JSON.stringify([context.scopeKey, context.permissionKey]),
      nextEpoch = getRecordsEpoch();
    if (key !== scope || !Object.is(recordEpoch, nextEpoch)) {
      reset();
      scope = key;
      recordEpoch = nextEpoch;
    }
    const nextVersion = getRecordsVersion();
    if (Object.is(nextVersion, version)) return true;
    const source = readRecords(),
      panel = list(source.panelRecords),
      canvas = list(source.canvasRecords);
    mode = source.mode === 'account' ? 'account' : 'local';
    const next = new Map(),
      embeddedParent = new Map();
    function collect(values, parent = '', seen = new Set()) {
      for (const record of values) {
        if (!record || !text(record.id) || seen.has(record)) continue;
        seen.add(record);
        const id = text(record.id);
        if (!next.has(id)) next.set(id, record);
        if (parent && !parentId(record) && !embeddedParent.has(id)) embeddedParent.set(id, parent);
        collect(list(record.replies), id, seen);
      }
    }
    // Raw account records include resolved roots and replies omitted from the
    // native canvas collection. They own content; canvas supplies local pending
    // records and annotations absent from the account sidebar.
    collect(panel);
    collect(canvas);
    const parent = (record) => parentId(record) || embeddedParent.get(text(record.id)) || '';
    const rootFor = (record) => {
      let current = record;
      const seen = new Set();
      while (parent(current) && next.has(parent(current))) {
        const id = parent(current);
        if (seen.has(id)) break;
        seen.add(id);
        current = next.get(id);
      }
      return text(current.id);
    };
    const nextThreads = new Map();
    for (const record of next.values()) {
      const rootId = rootFor(record);
      if (!nextThreads.has(rootId)) nextThreads.set(rootId, []);
      nextThreads.get(rootId).push(record);
    }
    for (const [id, entries] of nextThreads)
      entries.sort((a, b) =>
        text(a.id) === id ? -1 : text(b.id) === id ? 1 : createdAt(a) - createdAt(b),
      );
    const roots = panel.filter(
      (record) =>
        record?.kind !== 'annotation' &&
        (mode === 'account' ? !parentId(record) : rootFor(record) === text(record.id)),
    );
    const nextSignatures = new Map(),
      nextVersions = new Map();
    const retain = (key, signature) => {
      nextSignatures.set(key, signature);
      nextVersions.set(
        key,
        signatures.get(key) === signature ? versions.get(key) : `comment:${++sequence}`,
      );
    };
    for (const [id, record] of next) retain(targetKey(id, 'entry'), recordSignature(record));
    for (const [id, entries] of nextThreads)
      retain(
        targetKey(id, 'thread'),
        JSON.stringify(
          entries.map((record) => [
            text(record.id),
            nextVersions.get(targetKey(text(record.id), 'entry')),
          ]),
        ),
      );
    records = next;
    threads = nextThreads;
    panelRoots = roots;
    signatures = nextSignatures;
    versions = nextVersions;
    version = nextVersion;
    cardCache = new Map([...cardCache].filter(([id]) => next.has(id)));
    entryCache = new Map([...entryCache].filter(([id]) => next.has(id)));
    return true;
  }
  function reset() {
    scope = '';
    version = Symbol('unread');
    records = new Map();
    threads = new Map();
    panelRoots = [];
    versions = new Map();
    signatures = new Map();
    cardCache.clear();
    entryCache.clear();
  }
  function target(id, kind = 'thread') {
    if (!index()) return null;
    const revision = versions.get(targetKey(text(id), kind));
    return revision ? Object.freeze({ id: text(id), revision, kind }) : null;
  }
  function current(value) {
    return (
      !!value &&
      value.kind !== 'composer' &&
      target(value.id, value.kind)?.revision === value.revision
    );
  }
  function record(id) {
    return index() ? records.get(text(id)) || null : null;
  }
  function capabilities(id, kind = 'thread') {
    const value = record(id);
    return value ? getCapabilities(value, { mode, kind, context: getContext() }) || {} : {};
  }
  function entry(record) {
    const id = text(record.id),
      capability = capabilities(id, 'entry');
    const result = {
      id,
      revision: versions.get(targetKey(id, 'entry')),
      author: author(
        {
          ...record,
          authorName: record.author_display_name || record.authorName || 'Collaborator',
          authorAvatarUrl: record.author_avatar_url || record.authorAvatarUrl,
        },
        'local',
      ),
      text: body(record),
      timeLabel: getTimeLabel(record, { mode, surface: 'canvas' }),
      attachments: attachments(record),
      reactions: reactions(record, getReactionOrder()),
      canEdit: capability.canEdit === true,
      canDelete: capability.canDelete === true,
    };
    const key = JSON.stringify(result),
      old = entryCache.get(id);
    if (old?.key === key) return old.value;
    entryCache.set(id, { key, value: result });
    return result;
  }
  function panel() {
    if (!index()) return projectCommentsPanel();
    const currentUser = text(getCurrentUserId() || 'local-user'),
      activeId = text(getActiveId()),
      options = getPanelOptions();
    const ordinal = new Map(
      [...panelRoots]
        .sort((a, b) => createdAt(a) - createdAt(b))
        .map((record, i) => [text(record.id), i + 1]),
    );
    const cards = panelRoots.map((root) => {
      const id = text(root.id),
        entries =
          mode === 'account'
            ? [...(threads.get(id) || [root])].sort((a, b) => createdAt(a) - createdAt(b))
            : threads.get(id) || [root],
        capability = capabilities(id),
        seen = new Set();
      const authors = entries
        .map((record, i) => author(record, mode, i === 0))
        .filter((value) => {
          if (seen.has(value.key)) return false;
          seen.add(value.key);
          return true;
        });
      const searchEntries = entries.map((record) => ({
        fields:
          mode === 'account'
            ? [body(record), text(record.author_display_name), text(record.author_email)]
            : [
                body(record),
                text(record.authorName),
                text(record.authorEmail),
                text(record.targetLabel),
              ],
        pageId: pageId(record),
        mine:
          mode === 'account'
            ? userId(record) === currentUser
            : text(record.authorId || 'local-user') === currentUser,
        resolved: resolved(record),
      }));
      const value = {
        id,
        revision: versions.get(targetKey(id, 'thread')),
        ordinal: ordinal.get(id),
        pageId: pageId(root),
        pageLabel: getPageLabel(root, { mode }),
        author: author(root, mode, true),
        authors: mode === 'account' ? authors.slice(0, 3) : authors,
        text: body(root),
        timeLabel: getTimeLabel(root, { mode, surface: 'panel' }),
        searchText: '',
        searchEntries,
        filterPolicy: mode,
        mine:
          mode === 'account'
            ? userId(root) === currentUser
            : text(root.authorId || 'local-user') === currentUser,
        unread: mode === 'account' ? entries.some((record) => !readAt(record)) : !readAt(root),
        resolved: resolved(root),
        active: activeId === id,
        updatedAt: mode === 'account' ? createdAt(root) || updatedAt(root) : updatedAt(root),
        replyCount: entries.length - 1,
        attachmentCount:
          mode === 'account'
            ? entries.reduce((sum, record) => sum + list(record.attachments).length, 0)
            : 0,
        canDelete: capability.canDelete === true,
        canResolve: capability.canResolve === true,
      };
      const key = JSON.stringify(value),
        old = cardCache.get(id);
      if (old?.key === key) return old.value;
      cardCache.set(id, { key, value });
      return value;
    });
    return projectCommentsPanel({ ...options, mode, threads: cards });
  }
  function canvasEntries(root) {
    // Native account canvas threads walk replies depth-first; its sidebar sorts
    // the same records globally by time. Local canvas uses embedded replies.
    if (!Object.hasOwn(root, 'body')) return [root, ...list(root.replies)];
    const children = new Map();
    for (const record of threads.get(text(root.id)) || []) {
      const parent = parentId(record);
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(record);
    }
    for (const values of children.values()) values.sort((a, b) => createdAt(a) - createdAt(b));
    const result = [],
      seen = new Set();
    function append(record) {
      const id = text(record.id);
      if (seen.has(id)) return;
      seen.add(id);
      result.push(record);
      for (const child of children.get(id) || []) append(child);
    }
    append(root);
    return result;
  }
  function canvas() {
    if (!index()) return projectCommentsCanvas();
    const layout = getCanvasLayout(),
      pins = list(layout.pins).flatMap((position) => {
        const root = records.get(text(position.id));
        if (!root) return [];
        const id = text(root.id),
          capability = capabilities(id),
          entries = canvasEntries(root);
        return [
          {
            ...position,
            id,
            revision: versions.get(targetKey(id, 'thread')),
            kind: root.kind === 'annotation' ? 'annotation' : 'comment',
            text: body(root),
            timeLabel: getTimeLabel(root, { mode, surface: 'canvas' }),
            targetLabel: text(root.targetLabel),
            pending: root.serverPending === true,
            syncError: !!root.syncError,
            server:
              (mode === 'account' && root.kind !== 'annotation') || root.serverComment === true,
            canEdit: capability.canEdit === true,
            canDelete: capability.canDelete === true,
            canResolve: capability.canResolve === true,
            resolved: resolved(root),
            attachments: attachments(root),
            entries: entries.map(entry),
          },
        ];
      });
    return projectCommentsCanvas({
      pins,
      regions: layout.regions,
      composerPlacement: layout.composerPlacement,
      currentAuthor: getCurrentAuthor(),
      mentions: getMentions(),
      frequentEmojis: getFrequentEmojis(),
    });
  }
  return Object.freeze({
    panel,
    canvas,
    target,
    targetCurrent: current,
    record,
    capabilities,
    reset,
  });
}

/** Each named command port keeps its existing native persistence/API authority.
 * A port must call transaction.commit at its final silent write boundary before
 * publishing; optimistic service ownership is not implemented in this presenter. */
export function createCommentsNativeOwner({
  isReady,
  hasHost,
  getContext,
  getRecordsVersion,
  getRecordsEpoch,
  readRecords,
  getCurrentUserId,
  getActiveId,
  getPanelOptions,
  getCanvasLayout,
  getCapabilities,
  getPageLabel,
  getTimeLabel,
  getCurrentAuthor,
  getMentions,
  getFrequentEmojis,
  getReactionOrder,
  getComposerDescriptor,
  commands,
  uploadAttachment,
  measureSurface = () => null,
  typing = () => {},
  clearTyping = () => {},
  rememberEmoji = () => {},
  editorUi,
}) {
  function context() {
    if (!isReady() || !hasHost()) return unavailable;
    const live = getContext();
    return Object.freeze({
      scopeKey: text(live.scopeKey),
      pageId: text(live.pageId),
      permissionKey: text(live.permissionKey),
      available: live.available === true,
      panelVisible: live.panelVisible === true,
      player: live.player === true,
      canCompose: live.canCompose === true,
      canAttach: live.canAttach === true,
    });
  }
  const presentation = createCommentsNativePresentation({
    getContext: context,
    getRecordsVersion,
    getRecordsEpoch,
    readRecords,
    getCurrentUserId,
    getActiveId,
    getPanelOptions,
    getCanvasLayout,
    getCapabilities,
    getPageLabel,
    getTimeLabel,
    getCurrentAuthor,
    getMentions,
    getFrequentEmojis,
    getReactionOrder,
  });
  function targetCurrent(target) {
    if (!context().available) return false;
    if (target?.kind !== 'composer') return presentation.targetCurrent(target);
    const descriptor = getComposerDescriptor();
    return (
      !!descriptor &&
      descriptor.target.id === target.id &&
      descriptor.target.revision === target.revision &&
      (!descriptor.sourceTarget || presentation.targetCurrent(descriptor.sourceTarget))
    );
  }
  function validate(command) {
    const live = context();
    if (
      !live.available ||
      !Object.hasOwn(commands, command.kind) ||
      typeof commands[command.kind] !== 'function'
    )
      return false;
    if ('target' in command && !targetCurrent(command.target)) return false;
    const cap =
      'target' in command && command.target.kind !== 'composer'
        ? presentation.capabilities(command.target.id, command.target.kind)
        : {};
    switch (command.kind) {
      case 'begin-edit':
        return cap.canEdit === true;
      case 'delete':
        return cap.canDelete === true;
      case 'resolve':
        return cap.canResolve === true;
      case 'reply':
        return live.canCompose && cap.canReply === true && !!command.text.trim();
      case 'reaction':
        return cap.canReact === true && !!command.emoji;
      case 'read':
        return cap.canRead === true;
      case 'read-all':
        return getPanelOptions().canMarkAllRead === true;
      case 'submit':
      case 'cancel-composer': {
        const descriptor = getComposerDescriptor();
        return (
          descriptor?.sessionId === command.sessionId &&
          (command.kind === 'cancel-composer' || (live.canCompose && !!command.text.trim()))
        );
      }
      case 'notification':
        return ['everything', 'mentions', 'nothing'].includes(command.mode);
      case 'panel':
      case 'visibility':
      case 'select':
      case 'close-thread':
      case 'copy-link':
        return true;
      default:
        return false;
    }
  }
  function transaction(command, operation) {
    const captured = context(),
      descriptor = command.target?.kind === 'composer' ? getComposerDescriptor() : null;
    let committed = false;
    const sameScope = () => {
      const live = context();
      return (
        live.available &&
        ['scopeKey', 'pageId', 'permissionKey'].every((key) => live[key] === captured[key])
      );
    };
    const isCurrent = () =>
      !committed &&
      !operation.signal.aborted &&
      sameScope() &&
      operation.isCurrent() &&
      validate(command) &&
      sameScope() &&
      operation.isCurrent();
    return Object.freeze({
      context: captured,
      target: command.target,
      composer: descriptor,
      signal: operation.signal,
      isCurrent,
      canPublish: () => sameScope() && operation.canPublish(),
      record: () => (isCurrent() && command.target ? presentation.record(command.target.id) : null),
      commit(write, publish = () => {}) {
        if (!isCurrent()) return false;
        // write is deliberately synchronous and must not render or publish. A
        // successful write may remove its own source or composer descriptor.
        const result = write();
        if (result && typeof result.then === 'function')
          throw new TypeError('Comments commit must be synchronous.');
        if (result === false || !sameScope() || !operation.acknowledge()) return false;
        committed = true;
        if (operation.canPublish()) publish();
        return true;
      },
    });
  }
  const typingOwners = new Map();
  const ui = createCommentsReactAdapter({
    getContext: context,
    getPanel: presentation.panel,
    getCanvas: presentation.canvas,
    targetCurrent,
    measureSurface,
    validateCommand: validate,
    executeCommand(command, operation) {
      const ticket = transaction(command, operation);
      return ticket.isCurrent() ? commands[command.kind](command, ticket) : false;
    },
    async uploadAttachment(file, operation) {
      const command = {
          kind: 'submit',
          target: operation.target,
          sessionId: getComposerDescriptor()?.sessionId,
          text: 'attachment',
        },
        ticket = transaction(command, operation);
      if (!context().canAttach || !ticket.isCurrent())
        throw new DOMException('The comment draft changed.', 'AbortError');
      const result = await uploadAttachment(file, ticket);
      if (!context().canAttach || !ticket.isCurrent())
        throw new DOMException('The comment draft changed.', 'AbortError');
      return result;
    },
    typing(target, value) {
      if (!targetCurrent(target)) return;
      const key = JSON.stringify(target),
        captured = context();
      typingOwners.set(key, captured);
      typing(target, value, captured);
    },
    // A target can retire while the current realtime room changes. Cleanup uses
    // the room context captured when typing began, never the replacement room.
    clearTyping(target) {
      const key = JSON.stringify(target),
        captured = typingOwners.get(key);
      if (!captured) return;
      typingOwners.delete(key);
      clearTyping(target, captured);
    },
    rememberEmoji,
    editorUi,
  });
  return Object.freeze({
    ...ui,
    context,
    target: presentation.target,
    targetCurrent,
    presentation,
    openComposer(seed) {
      if (!targetCurrent(seed.target) || getComposerDescriptor()?.sessionId !== seed.sessionId)
        return false;
      ui.openComposer(seed);
      return true;
    },
  });
}
