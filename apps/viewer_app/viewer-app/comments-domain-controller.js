import { createCommentsNativeOwner } from './comments-native-owner.js';
import { projectCommentAttachment } from './comments-react-adapter.js';
import { commentInverseViewportScale } from './local-comment-controller.js';

const text = (value) => String(value ?? '');
const list = (value) => (Array.isArray(value) ? value : []);
const wireAttachments = (values) =>
  list(values).map((value) => ({
    asset_url: value.assetUrl || value.asset_url || value.url,
    download_url: value.url || value.download_url,
    name: value.name || '',
    content_type: value.contentType || value.content_type || '',
    byte_size: Number(value.byteSize ?? value.byte_size) || 0,
    sha256: value.sha256 || '',
  }));
/** Native records, geometry, history and service commands. All editable draft,
 * menu, keyboard, focus and pending UI belong to the connected React feature. */
export function createCommentsDomainController({
  state,
  isReady,
  hasHost,
  getContext,
  getService,
  getApi,
  currentPage,
  scenePointFromClient,
  sceneOffsetX,
  sceneOffsetY,
  sceneBounds,
  annotationAnchorForRecord,
  getViewportMetrics,
  getCurrentAuthor,
  getMentions,
  getFrequentEmojis,
  rememberEmoji,
  getPageLabel,
  getTimeLabel,
  setComments,
  syncServerSnapshot,
  normalizeServerComment,
  publish,
  selectComment,
  setPanelOpen,
  setVisibility,
  confirmDelete,
  copyText,
  flashToolHint,
  measureSurface,
  getRealtime,
  editorUi,
  now = Date.now,
  random = Math.random,
}) {
  // This descriptor contains only native anchor/source identity. Draft text and
  // attachments exist solely in the typed UI seed/store and submitted command.
  let descriptor = null,
    descriptorSequence = 0,
    epoch = 0,
    localVersion = 0;
  let lastRecords = state.comments,
    observedScope = '',
    lastService = null,
    serviceSequence = 0;
  let notification = 'everything';
  const typingRooms = new Map();
  function context() {
    const next = getContext();
    const key = JSON.stringify([next.scopeKey, next.pageId, next.permissionKey]);
    if (observedScope && observedScope !== key) {
      descriptor = null;
      epoch++;
    }
    observedScope = key;
    return next;
  }
  function service() {
    return getService?.() || null;
  }
  function record(id) {
    return state.comments.find((value) => text(value.id) === text(id)) || null;
  }
  function sourceRecord(id) {
    const account = service()
      ?.getRecords()
      .find((value) => text(value.id) === text(id));
    if (account) return account;
    const find = (values) => {
      for (const value of values) {
        if (text(value.id) === text(id)) return value;
        const child = find(list(value.replies));
        if (child) return child;
      }
      return null;
    };
    return find(state.comments);
  }
  function currentUser() {
    return getCurrentAuthor?.() || { name: 'You', avatarUrl: '', key: 'local-user' };
  }
  function capabilities(value) {
    const ctx = context(),
      account = ctx.account === true && value.kind !== 'annotation' && value.serverPending !== true;
    const own = text(value.author_user_id || value.authorUserId) === text(currentUser().key);
    const mutate = !account || own || ctx.role === 'owner';
    return {
      canEdit: ctx.canCompose && mutate,
      canDelete: ctx.canCompose && mutate,
      canResolve: ctx.canCompose && (!account || ['owner', 'editor'].includes(ctx.role)),
      canReply: ctx.canCompose,
      canRead: true,
      canReact: ctx.canCompose,
    };
  }
  function version() {
    if (lastRecords !== state.comments) {
      lastRecords = state.comments;
      localVersion++;
    }
    const next = service();
    if (next !== lastService) {
      lastService = next;
      serviceSequence++;
    }
    return `${localVersion}:${serviceSequence}:${next?.getRevision() || 0}`;
  }
  function anchor(value) {
    const follows =
      value?.kind === 'annotation' ||
      (value?.serverComment === true &&
        value?.targetId &&
        Number.isFinite(Number(value.anchorOffsetX)) &&
        Number.isFinite(Number(value.anchorOffsetY)));
    const resolved = follows ? annotationAnchorForRecord(value) : null;
    return {
      x: Number.isFinite(Number(resolved?.x)) ? Number(resolved.x) : Number(value?.x) || 0,
      y: Number.isFinite(Number(resolved?.y)) ? Number(resolved.y) : Number(value?.y) || 0,
    };
  }
  function layout() {
    const page = currentPage(),
      bounds = sceneBounds(),
      pins = [],
      regions = [];
    if (!page || !bounds) return { pins, regions, composerPlacement: null };
    const scale = commentInverseViewportScale(state.viewport.scale);
    const placement = (value) => {
      const a = anchor(value),
        metrics = getViewportMetrics(a, bounds);
      return {
        x: sceneOffsetX(a.x, bounds),
        y: sceneOffsetY(a.y, bounds),
        inverseScale: scale,
        side: metrics && metrics.anchorX + 408 > metrics.viewportWidth - 16 ? 'left' : 'right',
        offsetX: 0,
        offsetY: 0,
      };
    };
    const region = (value, draft = false) => {
      if (Number(value.regionWidth) > 0 && Number(value.regionHeight) > 0) {
        const a = anchor(value);
        regions.push({
          id: value.id || '',
          x: sceneOffsetX(a.x - Number(value.regionWidth), bounds),
          y: sceneOffsetY(a.y - Number(value.regionHeight), bounds),
          width: Number(value.regionWidth),
          height: Number(value.regionHeight),
          draft,
        });
      }
    };
    let ordinal = 0;
    for (const value of state.comments) {
      const annotation = value.kind === 'annotation';
      if (
        value.pageId !== page.id ||
        value.id === descriptor?.commentId ||
        value.resolvedAt ||
        (!annotation && state.showComments === false) ||
        (annotation && state.showAnnotations === false)
      )
        continue;
      if (!annotation) ordinal++;
      const account = !annotation && value.serverComment === true,
        name = text(value.authorName || 'Collaborator').trim() || 'Collaborator';
      const position = placement(value);
      if (annotation) position.side = position.x < 340 ? 'right' : 'left';
      pins.push({
        id: value.id,
        label: annotation
          ? 'A'
          : account
            ? value.serverPending
              ? '…'
              : name.charAt(0).toUpperCase()
            : String(ordinal),
        title: annotation ? 'Annotation' : account ? name : `Comment ${ordinal}`,
        active: state.activeCommentId === value.id,
        placement: position,
      });
      region(value);
    }
    const draft = state.commentRegionDraft;
    if (state.activeTool === 'comment' && draft?.pageId === page.id) region(draft, true);
    const composerPlacement =
      descriptor?.pageId === page.id &&
      (descriptor.kind === 'annotation' || state.showComments !== false)
        ? placement(descriptor)
        : null;
    if (composerPlacement && descriptor) region(descriptor, true);
    return { pins, regions, composerPlacement };
  }
  function syncSilent() {
    const values = service()?.getRecords();
    if (values) syncServerSnapshot(values, { render: false });
  }
  function commit(transaction, write) {
    return transaction.commit(write, publish);
  }
  async function prepared(transaction, promise, write = () => {}) {
    const result = await promise;
    return (
      !!result &&
      result.commit(transaction, {
        write(value) {
          syncSilent();
          write(value);
        },
        publish,
      })
    );
  }
  function localUpdate(id, change, options = {}) {
    setComments(
      state.comments.map((root) =>
        root.id === id
          ? change(root)
          : list(root.replies).some((reply) => reply.id === id)
            ? {
                ...root,
                replies: root.replies.map((reply) => (reply.id === id ? change(reply) : reply)),
              }
            : root,
      ),
      { ...options, render: false },
    );
  }
  function clearDescriptor(captured, keepSelection = true) {
    if (descriptor !== captured) return false;
    descriptor = null;
    if (captured?.commentId && keepSelection) state.activeCommentId = captured.commentId;
    return true;
  }
  function newRecord(command, draft) {
    const stamp = now(),
      account = context().account === true && draft.kind !== 'annotation';
    const { target, sourceTarget, sessionId, commentId, threadRootId, ...geometry } = draft;
    return {
      ...geometry,
      id: `${draft.kind === 'annotation' ? 'annotation' : 'comment'}-${stamp.toString(36)}-${random().toString(36).slice(2, 6)}`,
      text: command.text,
      createdAt: stamp,
      updatedAt: stamp,
      attachments: wireAttachments(command.attachments),
      ...(account ? { serverComment: true, serverPending: true } : {}),
    };
  }
  async function reconcilePending(pending, ownerService) {
    const operation = ownerService.captureReconciliation(() => record(pending.id) === pending);
    // This second ticket survives the operation's own source replacement but
    // cannot publish into a replacement actor/document/branch/permission.
    const publication = ownerService.captureOperation({}, { includePage: false });
    try {
      const result = await ownerService.prepareCreate(
        {
          body: pending.text,
          pageId: pending.pageId,
          x: pending.x,
          y: pending.y,
          nodeId: pending.targetKind === 'document' ? pending.targetId : null,
          offsetX: pending.anchorOffsetX,
          offsetY: pending.anchorOffsetY,
          regionWidth: pending.regionWidth,
          regionHeight: pending.regionHeight,
          attachments: pending.attachments,
        },
        operation,
      );
      if (!result || !operation.isCurrent()) return false;
      let acknowledged = false;
      const transaction = {
        isCurrent: () => !acknowledged && operation.isCurrent(),
        commit(write, emit) {
          if (!operation.isCurrent()) return false;
          write();
          acknowledged = true;
          if (publication.isCurrent()) emit();
          return true;
        },
      };
      return result.commit(transaction, {
        write(saved) {
          const replacement = normalizeServerComment(saved) || {
            ...pending,
            id: text(saved?.id || pending.id),
            serverPending: false,
          };
          const wasActive = state.activeCommentId === pending.id;
          setComments(
            state.comments
              .filter((value) => value.id !== replacement.id || value.id === pending.id)
              .map((value) => (value === pending ? replacement : value)),
            { history: false, persist: false, render: false },
          );
          if (wasActive) state.activeCommentId = replacement.id;
          syncSilent();
        },
        publish,
      });
    } catch (error) {
      if (!operation.isCurrent()) return false;
      localUpdate(
        pending.id,
        (value) => ({ ...value, serverPending: true, syncError: text(error?.message || error) }),
        { history: false, persist: false },
      );
      publish();
      flashToolHint('Comment saved locally and will need to sync when reconnected.', 2600);
      return false;
    }
  }
  async function submit(command, transaction) {
    const draft = transaction.composer,
      ownerService = service();
    if (!draft) return false;
    if (draft.commentId) {
      const original = sourceRecord(draft.commentId);
      if (original && Object.hasOwn(original, 'body') && ownerService)
        return prepared(
          transaction,
          ownerService.prepareUpdate(
            draft.commentId,
            { body: command.text, attachments: wireAttachments(command.attachments) },
            transaction,
          ),
          () => {
            clearDescriptor(draft);
            state.activeCommentId = draft.commentId;
          },
        );
      return commit(transaction, () => {
        localUpdate(draft.commentId, (value) => ({
          ...value,
          text: command.text,
          attachments: wireAttachments(command.attachments),
          updatedAt: now(),
        }));
        clearDescriptor(draft);
        state.activeCommentId = draft.commentId;
      });
    }
    const pending = newRecord(command, draft);
    const accepted = commit(transaction, () => {
      setComments([...state.comments, pending], { render: false });
      clearDescriptor(draft, false);
      state.activeCommentId = pending.id;
      state.toolHintMessage = '';
    });
    if (accepted && pending.serverPending && ownerService)
      void reconcilePending(pending, ownerService);
    if (accepted)
      flashToolHint(
        pending.kind === 'annotation'
          ? 'Annotation attached to the selected layer.'
          : pending.serverPending
            ? 'Comment posted.'
            : 'Local comment added to the current page.',
        1800,
      );
    return accepted;
  }
  function closeNative(id) {
    if (state.activeCommentId !== id) return false;
    state.activeCommentId = null;
    return true;
  }
  async function removeCaptured(id, options = {}) {
    const before = record(id),
      scope = context(),
      own = () =>
        !options.signal?.aborted &&
        (typeof options.isCurrent !== 'function' || options.isCurrent()) &&
        context().scopeKey === scope.scopeKey &&
        context().pageId === scope.pageId &&
        context().permissionKey === scope.permissionKey;
    if (!before || !own() || !capabilities(before).canDelete) return false;
    const originalIndex = state.comments.indexOf(before);
    setComments(
      state.comments.filter((value) => value !== before),
      { render: false },
    );
    const optimistic = state.comments;
    closeNative(id);
    publish();
    if (before.serverComment && !before.serverPending && service()) {
      try {
        if (!own()) return false;
        const result = await getApi().remove(id, { ...options, isCurrent: own });
        return result !== false && own();
      } catch (error) {
        if (!own() || state.comments !== optimistic || record(id)) return false;
        const restored = state.comments.slice();
        restored.splice(Math.min(originalIndex, restored.length), 0, before);
        setComments(restored, { history: false, persist: false, render: false });
        publish();
        flashToolHint(`Comment could not be deleted: ${text(error?.message || error)}`, 2400);
        return false;
      }
    }
    return true;
  }
  async function moveComment(original, expected, patch, guard = () => true) {
    const owner = service();
    if (
      !owner ||
      !expected ||
      record(expected.id) !== expected ||
      !capabilities(expected).canEdit ||
      !guard()
    )
      return false;
    const capturedComposer = descriptor;
    const ownsSurface = () => guard() && descriptor === capturedComposer;
    const operation = owner.captureOperation({
      isCurrent: () => ownsSurface() && record(expected.id) === expected,
    });
    const publication = owner.captureOperation({ isCurrent: ownsSurface });
    try {
      const result = await owner.prepareUpdate(expected.id, patch, operation);
      if (!result || !operation.isCurrent()) return false;
      let acknowledged = false;
      return result.commit(
        {
          isCurrent: () => !acknowledged && operation.isCurrent(),
          commit(write, emit) {
            if (!operation.isCurrent()) return false;
            write();
            acknowledged = true;
            if (publication.isCurrent()) emit();
            return true;
          },
        },
        {
          write: syncSilent,
          publish() {
            publish();
            flashToolHint('Comment moved.', 1400);
          },
        },
      );
    } catch (error) {
      if (!operation.isCurrent()) return false;
      setComments(
        state.comments.map((value) => (value === expected ? original : value)),
        { history: false, persist: false, render: false },
      );
      if (publication.isCurrent()) {
        publish();
        flashToolHint(`Comment move could not sync: ${text(error?.message || error)}`, 2400);
      }
      return false;
    }
  }
  const commands = {
    visibility(command, tx) {
      return tx.commit(
        () => {
          state.showComments = command.visible;
          if (!command.visible) state.activeCommentId = null;
        },
        () => {
          setVisibility(command.visible);
          if (!command.visible) setPanelOpen(false);
          publish();
        },
      );
    },
    async select(command, tx) {
      if (state.suppressSceneClick) {
        state.suppressSceneClick = false;
        if (command.origin === 'pin') return false;
      }
      const source = sourceRecord(command.target.id),
        native = record(command.target.id);
      if (!source) return false;
      // Navigation is a domain command: acknowledge the captured click before
      // its intentional page transition, and never reuse its old-page ticket.
      const accepted = tx.commit(
        () => {
          if (command.markRead && !service())
            localUpdate(command.target.id, (value) => ({ ...value, readAt: now() }), {
              historyLabel: 'mark comment read',
            });
        },
        () =>
          selectComment(record(command.target.id) || native || source, { origin: command.origin }),
      );
      if (accepted && service()) {
        const owner = service(),
          read = owner.captureOperation();
        void owner.markThreadRead(command.target.id, read);
      }
      return accepted;
    },
    'close-thread': (command, tx) =>
      commit(tx, () => {
        closeNative(command.target.id);
      }),
    'begin-edit': (command, tx) =>
      tx.commit(
        () => {},
        () => editComment(command.target.id),
      ),
    'cancel-composer': (command, tx) =>
      commit(tx, () => clearDescriptor(tx.composer, command.keepSelection !== false)),
    submit,
    async reply(command, tx) {
      const owner = service(),
        root = record(command.target.id);
      if (owner && sourceRecord(command.target.id)?.kind !== 'annotation')
        return prepared(
          tx,
          owner.prepareCreate({ body: command.text, parentId: command.target.id }, tx),
        );
      if (!root) return false;
      const stamp = now(),
        user = currentUser(),
        reply = {
          id: `comment-reply-${stamp.toString(36)}-${random().toString(36).slice(2, 6)}`,
          parentId: root.id,
          text: command.text,
          authorName: user.name,
          createdAt: stamp,
          updatedAt: stamp,
          canEdit: true,
          reactions: {},
        };
      return commit(tx, () =>
        localUpdate(root.id, (value) => ({ ...value, replies: [...list(value.replies), reply] })),
      );
    },
    async resolve(command, tx) {
      const owner = service(),
        source = sourceRecord(command.target.id);
      if (owner && source && Object.hasOwn(source, 'body'))
        return prepared(
          tx,
          owner.prepareUpdate(source.id, { resolved: command.resolved }, tx),
          () => closeNative(source.id),
        );
      return commit(tx, () => {
        localUpdate(
          command.target.id,
          (value) => ({ ...value, resolvedAt: command.resolved ? now() : null, updatedAt: now() }),
          { historyLabel: 'resolve comment' },
        );
        closeNative(command.target.id);
      });
    },
    async read(command, tx) {
      const owner = service();
      if (owner) return prepared(tx, owner.prepareRead(command.target.id, command.read, tx));
      return commit(tx, () =>
        localUpdate(
          command.target.id,
          (value) => ({ ...value, readAt: command.read ? now() : null }),
          { historyLabel: command.read ? 'mark comment read' : 'mark comment unread' },
        ),
      );
    },
    async 'read-all'(_command, tx) {
      const owner = service();
      if (owner) return prepared(tx, owner.prepareReadAll(tx));
      return commit(tx, () =>
        setComments(
          state.comments.map((value) => ({ ...value, readAt: now() })),
          { render: false, historyLabel: 'mark comments read' },
        ),
      );
    },
    async notification(command, tx) {
      const owner = service();
      if (owner) return prepared(tx, owner.prepareNotificationMode(command.mode, tx));
      return commit(tx, () => {
        notification = command.mode;
      });
    },
    async reaction(command, tx) {
      const owner = service(),
        source = sourceRecord(command.target.id);
      if (owner && source && Object.hasOwn(source, 'body'))
        return prepared(
          tx,
          owner.prepareReaction(command.target.id, command.emoji, command.active, tx),
        );
      return commit(tx, () =>
        localUpdate(command.target.id, (value) => {
          const previous = value.reactions?.[command.emoji] || { count: 0, me_reacted: false },
            delta = command.active === (previous.me_reacted === true) ? 0 : command.active ? 1 : -1,
            count = Math.max(0, Number(previous.count || 0) + delta),
            reactions = { ...value.reactions };
          if (count) reactions[command.emoji] = { count, me_reacted: command.active };
          else delete reactions[command.emoji];
          return { ...value, reactions };
        }),
      );
    },
    async 'copy-link'(command, tx) {
      const url = new URL(globalThis.location.href);
      if (context().documentId) url.searchParams.set('doc', context().documentId);
      url.hash = `comment=${encodeURIComponent(command.target.id)}`;
      if (!tx.isCurrent()) return false;
      const copied = await copyText(url.href, tx);
      return copied !== false && tx.isCurrent() && tx.commit(() => {});
    },
    async delete(command, tx) {
      const source = sourceRecord(command.target.id);
      if (!source) return false;
      const parent = source.parent_id || source.parentId;
      if (!parent)
        return tx.commit(
          () => {},
          () => confirmDelete(command.target.id),
        );
      const owner = service();
      if (owner && Object.hasOwn(source, 'body'))
        return prepared(tx, owner.prepareRemove(command.target.id, tx));
      return commit(tx, () =>
        setComments(
          state.comments.map((root) => ({
            ...root,
            replies: list(root.replies).filter((reply) => reply.id !== command.target.id),
          })),
          { render: false },
        ),
      );
    },
  };
  commands.panel = (command, tx) =>
    tx.commit(
      () => {},
      () => setPanelOpen(command.open),
    );
  const ui = createCommentsNativeOwner({
    isReady,
    hasHost,
    getContext: context,
    getRecordsVersion: version,
    getRecordsEpoch: () => epoch,
    readRecords: () => ({
      mode: context().account ? 'account' : 'local',
      panelRecords: service()?.getRecords() || state.comments,
      canvasRecords: state.comments,
    }),
    getCurrentUserId: () => currentUser().key,
    getActiveId: () => state.activeCommentId,
    getPanelOptions: () => ({
      visible: state.showComments !== false,
      notification: service()?.getNotificationMode() || notification,
      canMarkAllRead: (service()?.getRecords() || state.comments).some(
        (value) => !(value.read_at || value.readAt),
      ),
    }),
    getCanvasLayout: layout,
    getCapabilities: capabilities,
    getPageLabel,
    getTimeLabel,
    getCurrentAuthor: currentUser,
    getMentions,
    getFrequentEmojis,
    getReactionOrder: getFrequentEmojis,
    getComposerDescriptor: () => {
      context();
      return descriptor;
    },
    commands,
    measureSurface,
    uploadAttachment: (file, tx) => {
      const owner = service();
      if (!owner) throw new Error('Comment attachments require an account document.');
      return owner.uploadAttachment(file, tx);
    },
    typing(target, value, captured) {
      const room = getRealtime();
      const key = JSON.stringify([captured.scopeKey, target]);
      const previous = typingRooms.get(key);
      if (previous && previous !== room) previous.clearTyping?.();
      if (value.trim()) {
        typingRooms.set(key, room);
        room?.setTyping?.({
          comment_id: target.kind === 'composer' ? descriptor?.threadRootId || null : target.id,
        });
      } else {
        previous?.clearTyping?.();
        typingRooms.delete(key);
      }
    },
    clearTyping(target, captured) {
      const key = JSON.stringify([captured.scopeKey, target]),
        room = typingRooms.get(key);
      room?.clearTyping?.();
      typingRooms.delete(key);
    },
    rememberEmoji,
    editorUi,
  });
  function openCommentComposer(options) {
    const page = currentPage(),
      ctx = context();
    if (!page || !options || !ctx.available || !ctx.canCompose) return false;
    const sessionId = `composer:${++descriptorSequence}`,
      sourceTarget = options.commentId
        ? ui.target(options.commentId, 'entry') || ui.target(options.commentId)
        : null;
    if (options.commentId && !sourceTarget) return false;
    descriptor = Object.freeze({
      sessionId,
      target: Object.freeze({
        id: sessionId,
        kind: 'composer',
        revision: `${epoch}:${descriptorSequence}`,
      }),
      sourceTarget,
      pageId: page.id,
      commentId: options.commentId || null,
      threadRootId: options.threadRootId || options.replyToId || null,
      kind: options.kind === 'annotation' ? 'annotation' : 'comment',
      x: Number(options.x) || 0,
      y: Number(options.y) || 0,
      targetId: options.targetId || '',
      targetKind: options.targetKind || 'document',
      targetLabel: options.targetLabel || '',
      ...(Number(options.regionWidth) > 0 && Number(options.regionHeight) > 0
        ? { regionWidth: Number(options.regionWidth), regionHeight: Number(options.regionHeight) }
        : {}),
      ...(Number.isFinite(Number(options.targetOffsetX)) &&
      Number.isFinite(Number(options.targetOffsetY))
        ? {
            anchorOffsetX: Number(options.targetOffsetX),
            anchorOffsetY: Number(options.targetOffsetY),
          }
        : {}),
    });
    state.localTextEditor = null;
    state.activeCommentId = options.commentId || null;
    state.activeLocalObjectId = null;
    ui.openComposer({
      sessionId,
      target: descriptor.target,
      kind: descriptor.kind,
      label:
        descriptor.kind === 'annotation'
          ? options.commentId
            ? 'Edit annotation'
            : 'New annotation'
          : options.commentId
            ? 'Edit comment'
            : 'Add a comment',
      pinLabel:
        descriptor.kind === 'annotation'
          ? 'A'
          : String(
              state.comments.filter(
                (value) => value.pageId === page.id && value.kind !== 'annotation',
              ).length + 1,
            ),
      targetLabel: descriptor.targetLabel,
      text: text(options.text),
      attachments: list(options.attachments).map(projectCommentAttachment),
    });
    publish();
    return true;
  }
  function focusLinkedComment(id) {
    if (context().account || !context().available || !id) return false;
    const root = state.comments.find(
      (value) => value.id === id || list(value.replies).some((reply) => reply.id === id),
    );
    if (!root || root.kind === 'annotation') return false;
    localUpdate(root.id, (value) => ({ ...value, readAt: now() }), {
      historyLabel: 'mark comment read',
    });
    setPanelOpen(true);
    selectComment(record(root.id));
    publish();
    return true;
  }
  function editComment(id) {
    const value = sourceRecord(id),
      native = record(id) || record(value?.parent_id || value?.parentId);
    if (!value || !native || !capabilities(value).canEdit) return false;
    return openCommentComposer({
      ...native,
      commentId: id,
      text: value.body ?? value.text ?? '',
      attachments: value.attachments,
      targetOffsetX: native.anchorOffsetX,
      targetOffsetY: native.anchorOffsetY,
    });
  }
  return Object.freeze({
    ...ui,
    openCommentComposer,
    editComment,
    moveComment,
    focusLinkedComment,
    commentForId: record,
    deleteComment: removeCaptured,
    addCommentAt(event, options = {}) {
      const point = scenePointFromClient(event.clientX, event.clientY);
      return openCommentComposer({ ...options, x: point.worldX, y: point.worldY, text: '' });
    },
    addAnnotationAt(event, options = {}) {
      const point = scenePointFromClient(event.clientX, event.clientY);
      return openCommentComposer({
        ...options,
        kind: 'annotation',
        x: point.worldX,
        y: point.worldY,
        text: '',
      });
    },
    pageCommentCount: (id) =>
      state.comments.filter((value) => value.pageId === id && value.kind !== 'annotation').length,
    cancelCommentComposer: (options) => ui.cancelComposer(options),
    closeComment(id) {
      if (!closeNative(id)) return false;
      publish();
      return true;
    },
    retire() {
      descriptor = null;
      epoch++;
      for (const room of typingRooms.values()) room?.clearTyping?.();
      typingRooms.clear();
    },
    publish() {
      ui.publishPanel();
      ui.publishCanvas();
    },
  });
}
