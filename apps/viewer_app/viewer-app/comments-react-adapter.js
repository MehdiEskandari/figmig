const text = (value) => String(value ?? '');
const count = (value) => Math.max(0, Number(value) || 0);
const list = (value) => (Array.isArray(value) ? value : []);
const frozen = Object.freeze;
const author = (value) =>
  frozen({
    key: text(value?.key),
    name: text(value?.name || 'Collaborator'),
    avatarUrl: text(value?.avatarUrl),
  });
export const projectCommentAttachment = (value) =>
  frozen({
    id: text(value?.id || value?.sha256 || value?.assetUrl || value?.asset_url || value?.url),
    url: text(value?.url || value?.download_url || value?.assetUrl || value?.asset_url),
    name: text(value?.name),
    assetUrl: text(value?.assetUrl || value?.asset_url),
    contentType: text(value?.contentType || value?.content_type),
    byteSize: count(value?.byteSize ?? value?.byte_size),
    sha256: text(value?.sha256),
  });
const attachment = projectCommentAttachment;
const placement = (value) =>
  value
    ? frozen({
        x: Number(value.x) || 0,
        y: Number(value.y) || 0,
        inverseScale: Math.max(0.001, Number(value.inverseScale) || 1),
        side: ['left', 'right', 'above', 'below'].includes(value.side) ? value.side : 'right',
        offsetX: Number(value.offsetX) || 0,
        offsetY: Number(value.offsetY) || 0,
      })
    : null;
const entry = (value) =>
  frozen({
    id: text(value.id),
    revision: text(value.revision),
    author: author(value.author),
    text: text(value.text),
    timeLabel: text(value.timeLabel),
    attachments: frozen(list(value.attachments).map(attachment)),
    reactions: frozen(
      list(value.reactions).map((reaction) =>
        frozen({
          emoji: text(reaction.emoji),
          count: count(reaction.count),
          mine: reaction.mine === true,
        }),
      ),
    ),
    canEdit: value.canEdit === true,
    canDelete: value.canDelete === true,
  });
export function projectCommentsPanel(value = {}) {
  return frozen({
    mode: value.mode === 'account' ? 'account' : 'local',
    visible: value.visible !== false,
    notification: ['mentions', 'nothing'].includes(value.notification)
      ? value.notification
      : 'everything',
    canMarkAllRead: value.canMarkAllRead === true,
    threads: frozen(
      list(value.threads).map((card) =>
        frozen({
          id: text(card.id),
          revision: text(card.revision),
          ordinal: count(card.ordinal),
          pageId: text(card.pageId),
          pageLabel: text(card.pageLabel),
          author: author(card.author),
          authors: frozen(list(card.authors).map(author)),
          text: text(card.text),
          timeLabel: text(card.timeLabel),
          searchText: text(card.searchText),
          filterPolicy: card.filterPolicy === 'account' ? 'account' : 'local',
          searchEntries: frozen(
            list(card.searchEntries).map((value) =>
              frozen({
                fields: frozen(list(value.fields).map(text)),
                pageId: text(value.pageId),
                mine: value.mine === true,
                resolved: value.resolved === true,
              }),
            ),
          ),
          mine: card.mine === true,
          unread: card.unread === true,
          resolved: card.resolved === true,
          active: card.active === true,
          updatedAt: count(card.updatedAt),
          replyCount: count(card.replyCount),
          attachmentCount: count(card.attachmentCount),
          canDelete: card.canDelete === true,
          canResolve: card.canResolve === true,
        }),
      ),
    ),
  });
}
export function projectCommentsCanvas(value = {}) {
  return frozen({
    pins: frozen(
      list(value.pins).map((pin) =>
        frozen({
          id: text(pin.id),
          revision: text(pin.revision),
          kind: pin.kind === 'annotation' ? 'annotation' : 'comment',
          label: text(pin.label),
          title: text(pin.title),
          text: text(pin.text),
          timeLabel: text(pin.timeLabel),
          targetLabel: text(pin.targetLabel),
          placement: placement(pin.placement) || placement({}),
          active: pin.active === true,
          pending: pin.pending === true,
          syncError: pin.syncError === true,
          server: pin.server === true,
          canEdit: pin.canEdit === true,
          canDelete: pin.canDelete === true,
          resolved: pin.resolved === true,
          canResolve: pin.canResolve === true,
          attachments: frozen(list(pin.attachments).map(attachment)),
          entries: frozen(list(pin.entries).map(entry)),
        }),
      ),
    ),
    regions: frozen(
      list(value.regions).map((region) =>
        frozen({
          id: text(region.id),
          x: Number(region.x) || 0,
          y: Number(region.y) || 0,
          width: count(region.width),
          height: count(region.height),
          draft: region.draft === true,
        }),
      ),
    ),
    composerPlacement: placement(value.composerPlacement),
    currentAuthor: author(value.currentAuthor),
    mentions: frozen(
      list(value.mentions).map((mention) =>
        frozen({ id: text(mention.id), name: text(mention.name), email: text(mention.email) }),
      ),
    ),
    frequentEmojis: frozen(list(value.frequentEmojis).map(text)),
  });
}
export function createCommentsReactAdapter({
  getContext,
  getPanel,
  getCanvas,
  targetCurrent,
  measureSurface = () => null,
  validateCommand,
  executeCommand,
  uploadAttachment,
  typing = () => {},
  clearTyping = () => {},
  rememberEmoji = () => {},
  editorUi = globalThis.window?.FigmigEditorUI,
}) {
  const methods = [
    'connectComments',
    'publishCommentsPanel',
    'publishCommentsCanvas',
    'openCommentsComposer',
    'readCommentsComposer',
    'isCommentsComposing',
    'closeCommentsMenus',
    'cancelCommentsComposer',
    'handleCommentsEscape',
  ];
  if (!editorUi || methods.some((name) => typeof editorUi[name] !== 'function'))
    throw new Error('Comments could not load. Refresh the page.');
  const current = (operation) => {
    const context = getContext();
    return (
      context.available &&
      context.scopeKey === operation.scopeKey &&
      context.pageId === operation.pageId &&
      operation.isCurrent()
    );
  };
  editorUi.connectComments({
    context: getContext,
    readPanel: () => projectCommentsPanel(getPanel()),
    readCanvas: () => projectCommentsCanvas(getCanvas()),
    targetCurrent,
    measureSurface(value) {
      const scope = getContext();
      if (!scope.available || !targetCurrent(value.target)) return null;
      const result = measureSurface(value),
        live = getContext();
      return live.available &&
        ['scopeKey', 'pageId', 'permissionKey'].every((key) => scope[key] === live[key]) &&
        targetCurrent(value.target)
        ? result
        : null;
    },
    execute(command, operation) {
      if (!current(operation) || validateCommand(command) !== true || !current(operation))
        return false;
      return executeCommand(command, operation);
    },
    uploadAttachment(file, operation) {
      if (!current(operation) || !getContext().canAttach)
        throw new DOMException('The comment draft changed.', 'AbortError');
      return Promise.resolve(uploadAttachment(file, operation)).then((value) => {
        if (!current(operation)) throw new DOMException('The comment draft changed.', 'AbortError');
        return attachment(value);
      });
    },
    typing,
    clearTyping,
    rememberEmoji,
  });
  return frozen({
    publishPanel: (options) => editorUi.publishCommentsPanel(options),
    publishCanvas: () => editorUi.publishCommentsCanvas(),
    openComposer: (seed) => editorUi.openCommentsComposer(seed),
    readComposer: () => editorUi.readCommentsComposer(),
    isComposing: () => editorUi.isCommentsComposing(),
    closeMenus: () => editorUi.closeCommentsMenus(),
    cancelComposer: (options) => editorUi.cancelCommentsComposer(options),
    handleEscape: () => editorUi.handleCommentsEscape(),
  });
}
