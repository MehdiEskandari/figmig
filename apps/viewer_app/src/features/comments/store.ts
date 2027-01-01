import { createStore } from 'zustand/vanilla';
import {
  initialCommentFilters,
  insertCommentDraftText,
  sameCommentsDocument,
  sameCommentsPage,
  type CommentFilters,
} from './policy';
import type {
  CommentCancelOptions,
  CommentComposerSeed,
  CommentDraft,
  CommentTarget,
  CommentMeasuredSurface,
  CommentSurfaceKind,
  CommentSurfaceMeasurement,
  CommentsCanvasSnapshot,
  CommentsCommand,
  CommentsContext,
  CommentsEngine,
  CommentsFocus,
  CommentsOperation,
  CommentsPanelSnapshot,
  CommentsToast,
} from './types';
export interface CommentsState {
  context: CommentsContext | null;
  panel: CommentsPanelSnapshot | null;
  canvas: CommentsCanvasSnapshot | null;
  filters: CommentFilters;
  menu: string;
  reactionPicker: string;
  emojiQuery: string;
  emojiCategory: string;
  composer: CommentDraft | null;
  reply: { target: CommentTarget; text: string } | null;
  measurementRevision: number;
  placements: Readonly<Partial<Record<CommentSurfaceKind, CommentMeasuredSurface>>>;
  pending: Readonly<Record<string, boolean>>;
  error: string;
  toast: CommentsToast | null;
  focus: CommentsFocus | null;
  connect(engine: CommentsEngine): void;
  disconnect(): void;
  publishPanel(options?: { focusSearch?: boolean; focusPanel?: boolean }): void;
  publishCanvas(): void;
  isComposing(): boolean;
  measureSurface(measurement: CommentSurfaceMeasurement): boolean;
  cancelComposer(options?: CommentCancelOptions): Promise<boolean>;
  handleEscape(): boolean;
  setFilter<K extends keyof CommentFilters>(key: K, value: CommentFilters[K]): void;
  openMenu(menu: string): void;
  closeMenus(restore?: boolean): void;
  setReactionPicker(id: string): void;
  setEmojiQuery(value: string): void;
  setEmojiCategory(value: string): void;
  openComposer(seed: CommentComposerSeed): void;
  setComposerText(value: string, start?: number, end?: number): void;
  setComposerSelection(start: number, end: number): void;
  setComposerPicker(value: '' | 'emoji' | 'mention'): void;
  insertComposer(value: string, mention?: boolean): void;
  removeAttachment(index: number): void;
  escapeComposer(): boolean;
  setReply(target: CommentTarget, text: string): void;
  dispatch(command: CommentsCommand): Promise<boolean>;
  submitComposer(): Promise<boolean>;
  submitReply(): Promise<boolean>;
  upload(files: readonly File[]): Promise<boolean>;
  dismissToast(): void;
  undoResolve(): Promise<boolean>;
  canApplyFocus(sequence: number): boolean;
  consumeFocus(sequence: number): void;
}
export function createCommentsStore({
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  focusEnvironment = () => ({
    active: typeof document === 'undefined' ? null : document.activeElement,
    body: typeof document === 'undefined' ? null : document.body,
  }),
}: {
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  focusEnvironment?: () => { active: Element | null; body: Element | null };
} = {}) {
  let engine: CommentsEngine | null = null,
    epoch = 0,
    sequence = 0,
    toastSequence = 0,
    toastTimer: ReturnType<typeof setTimeout> | null = null;
  let activeThread = '',
    threadEpoch = 0,
    attachmentSequence = 0;
  const requests = new Map<
    string,
    { controller: AbortController; accepted: boolean; sessionId?: string; threadBound: boolean }
  >();
  return createStore<CommentsState>()((set, get) => {
    const clearToast = () => {
      toastSequence++;
      if (toastTimer !== null) clearTimer(toastTimer);
      toastTimer = null;
      set({ toast: null });
    };
    function retire() {
      epoch++;
      threadEpoch++;
      activeThread = '';
      for (const request of requests.values()) request.controller.abort();
      requests.clear();
      const draft = get().composer;
      if (draft) engine?.clearTyping(draft.target);
      if (get().reply) engine?.clearTyping(get().reply!.target);
      clearToast();
      set({
        menu: '',
        reactionPicker: '',
        composer: null,
        reply: null,
        measurementRevision: get().measurementRevision + 1,
        placements: {},
        pending: {},
        error: '',
        focus: null,
        emojiQuery: '',
        emojiCategory: 'frequent',
      });
    }
    function current() {
      const owner = engine;
      if (!owner) return null;
      const next = owner.context(),
        previous = get().context;
      if (!next.available) {
        if (previous) {
          retire();
          set({ context: null, panel: null, canvas: null });
        }
        return null;
      }
      if (!sameCommentsPage(previous, next)) {
        retire();
        set({
          context: Object.freeze({ ...next }),
          panel: sameCommentsDocument(previous, next) ? get().panel : null,
          canvas: null,
          ...(!sameCommentsDocument(previous, next) ? { filters: initialCommentFilters() } : {}),
        });
      } else if (JSON.stringify(previous) !== JSON.stringify(next))
        set({ context: Object.freeze({ ...next }) });
      return get().context;
    }
    function focus(selector: string, select?: { start: number; end: number }) {
      set({ focus: { sequence: ++sequence, selector, origin: focusEnvironment().active, select } });
    }
    function publishPanel(options: { focusSearch?: boolean; focusPanel?: boolean } = {}) {
      const owner = engine,
        scope = current();
      if (!owner || !scope) return;
      const value = owner.readPanel();
      if (
        owner === engine &&
        sameCommentsPage(scope, owner.context()) &&
        owner.context().available
      ) {
        set({ panel: value });
        if (scope.panelVisible) {
          if (options.focusSearch) focus('[data-vc-search]');
          else if (options.focusPanel) focus('#viewer-comments-panel');
        }
      } else current();
    }
    function publishCanvas() {
      const owner = engine,
        scope = current();
      if (!owner || !scope) return;
      const draft = get().composer;
      if (
        draft &&
        !owner.targetCurrent(draft.target) &&
        ![...requests.values()].some(
          (request) => request.accepted && request.sessionId === draft.sessionId,
        )
      ) {
        retire();
      }
      const value = owner.readCanvas();
      if (
        owner === engine &&
        sameCommentsPage(scope, owner.context()) &&
        owner.context().available
      ) {
        const nextActive = value.pins.find((pin) => pin.active && pin.kind === 'comment')?.id || '';
        if (activeThread !== nextActive) {
          threadEpoch++;
          activeThread = nextActive;
          for (const [key, request] of requests) {
            if (request.threadBound) {
              request.controller.abort();
              requests.delete(key);
              pending(key, false);
            }
          }
          const reply = get().reply;
          if (reply) owner.clearTyping(reply.target);
          set({
            reply: null,
            reactionPicker: '',
            measurementRevision: get().measurementRevision + 1,
            placements: { ...get().placements, thread: undefined, reaction: undefined },
            menu: get().menu.startsWith('canvas-') ? '' : get().menu,
          });
        }
        set({ canvas: value });
        if (
          get().reply &&
          !value.pins.some((pin) => pin.active && pin.id === get().reply!.target.id)
        )
          set({ reply: null });
      } else current();
    }
    function ownsMeasurement(value: CommentSurfaceMeasurement) {
      if (value.session !== get().measurementRevision || !engine?.targetCurrent(value.target))
        return false;
      if (value.kind === 'composer')
        return (
          get().composer?.target.id === value.target.id &&
          get().composer?.target.revision === value.target.revision
        );
      if (value.kind === 'reaction') return get().reactionPicker === value.target.id;
      return (
        get().canvas?.pins.some(
          (pin) =>
            pin.active && pin.id === value.target.id && pin.revision === value.target.revision,
        ) === true
      );
    }
    function measureSurface(value: CommentSurfaceMeasurement) {
      const owner = engine,
        scope = current(),
        ticket = epoch;
      if (!owner || !scope || !ownsMeasurement(value)) return false;
      const result = owner.measureSurface(value);
      if (
        !result ||
        owner !== engine ||
        ticket !== epoch ||
        !sameCommentsPage(scope, owner.context()) ||
        !owner.context().available ||
        !ownsMeasurement(value)
      )
        return false;
      const previous = get().placements[value.kind];
      if (
        previous?.target.id === value.target.id &&
        previous.target.revision === value.target.revision &&
        previous.placement.side === result.side &&
        previous.placement.offsetX === result.offsetX &&
        previous.placement.offsetY === result.offsetY
      )
        return true;
      set({
        placements: {
          ...get().placements,
          [value.kind]: Object.freeze({
            target: Object.freeze({ ...value.target }),
            placement: Object.freeze({ ...result }),
          }),
        },
      });
      return true;
    }
    function cancelComposer(options: CommentCancelOptions = {}) {
      if (!current()) return Promise.resolve(false);
      const draft = get().composer;
      if (!draft) return Promise.resolve(false);
      // Tool/route cancellation retires attachments and submission work belonging
      // to this draft before a new composer can reuse the same DOM carrier.
      for (const [key, request] of requests) {
        if (request.sessionId === draft.sessionId) {
          request.controller.abort();
          requests.delete(key);
          pending(key, false);
        }
      }
      return dispatch({
        kind: 'cancel-composer',
        target: draft.target,
        sessionId: draft.sessionId,
        keepSelection: options.keepSelection,
      });
    }
    function pending(key: string, value: boolean) {
      const next = { ...get().pending };
      if (value) next[key] = true;
      else delete next[key];
      set({ pending: next });
    }
    function operation(
      key: string,
      target?: CommentTarget,
      sessionId?: string,
      threadBound = false,
    ) {
      const owner = engine,
        scope = current();
      if (!owner || !scope || requests.has(key)) return null;
      const controller = new AbortController(),
        ticket = epoch,
        threadTicket = threadEpoch,
        record = { controller, accepted: false, sessionId, threadBound };
      requests.set(key, record);
      pending(key, true);
      set({ error: '' });
      const canPublish = () =>
        engine === owner &&
        epoch === ticket &&
        !controller.signal.aborted &&
        owner.context().available &&
        sameCommentsPage(scope, owner.context()) &&
        (!threadBound || threadTicket === threadEpoch) &&
        (!sessionId || record.accepted || get().composer?.sessionId === sessionId);
      const op: CommentsOperation = Object.freeze({
        scopeKey: scope.scopeKey,
        pageId: scope.pageId,
        target,
        signal: controller.signal,
        canPublish,
        acknowledge() {
          if (!canPublish()) return false;
          record.accepted = true;
          return true;
        },
        isCurrent: () =>
          !record.accepted && canPublish() && (!target || owner.targetCurrent(target)),
      });
      return {
        owner,
        op,
        finish() {
          if (requests.get(key) === record) {
            requests.delete(key);
            pending(key, false);
          }
        },
      };
    }
    function showToast(value: CommentsToast, milliseconds: number) {
      clearToast();
      const ticket = epoch,
        toastTicket = toastSequence,
        scope = get().context;
      set({ toast: value });
      toastTimer = setTimer(() => {
        if (
          ticket === epoch &&
          toastTicket === toastSequence &&
          scope &&
          engine &&
          sameCommentsPage(scope, engine.context())
        )
          set({ toast: null });
        toastTimer = null;
      }, milliseconds);
    }
    async function dispatch(command: CommentsCommand) {
      const target = 'target' in command ? command.target : undefined,
        sessionId =
          command.kind === 'submit' || command.kind === 'cancel-composer'
            ? command.sessionId
            : undefined,
        key =
          command.kind === 'reaction'
            ? `reaction:${target?.id}:${command.emoji}`
            : `${command.kind}:${target?.id || ''}`,
        request = operation(
          key,
          target,
          sessionId,
          command.kind === 'reply' || command.kind === 'reaction',
        );
      if (!request) return false;
      try {
        if (!request.op.isCurrent()) return false;
        const success = await request.owner.execute(command, request.op);
        if (!success || !request.op.canPublish()) return false;
        if (command.kind === 'submit' || command.kind === 'cancel-composer') {
          request.owner.clearTyping(command.target);
          set({ composer: null });
        }
        if (command.kind === 'reply' && get().reply?.target.id === command.target.id) {
          request.owner.clearTyping(command.target);
          set({ reply: { target: command.target, text: '' } });
        }
        if (command.kind === 'copy-link')
          showToast({ message: 'Link to selection copied to clipboard' }, 3000);
        if (command.kind === 'resolve' && command.resolved && command.toast !== false)
          showToast(
            { message: 'Comment resolved', undo: { target: command.target, resolved: false } },
            5000,
          );
        if (command.kind === 'reaction' && command.active)
          request.owner.rememberEmoji(command.emoji);
        publishPanel();
        publishCanvas();
        return true;
      } catch (error) {
        if (request.op.canPublish())
          set({
            error:
              error instanceof Error ? error.message : 'This comment action could not complete.',
          });
        return false;
      } finally {
        request.finish();
      }
    }
    return {
      context: null,
      panel: null,
      canvas: null,
      filters: initialCommentFilters(),
      menu: '',
      reactionPicker: '',
      emojiQuery: '',
      emojiCategory: 'frequent',
      composer: null,
      reply: null,
      measurementRevision: 0,
      placements: {},
      pending: {},
      error: '',
      toast: null,
      focus: null,
      connect(owner) {
        retire();
        engine = owner;
        set({ context: null, panel: null, canvas: null, filters: initialCommentFilters() });
        publishPanel();
        publishCanvas();
      },
      disconnect() {
        retire();
        engine = null;
        set({ context: null, panel: null, canvas: null });
      },
      publishPanel,
      publishCanvas,
      isComposing() {
        if (!current()) return false;
        const draft = get().composer;
        if (
          draft &&
          !engine?.targetCurrent(draft.target) &&
          ![...requests.values()].some(
            (request) => request.accepted && request.sessionId === draft.sessionId,
          )
        )
          retire();
        return !!get().composer;
      },
      measureSurface,
      cancelComposer,
      handleEscape() {
        if (!current()) return false;
        if (get().reactionPicker) {
          const id = get().reactionPicker;
          set({
            reactionPicker: '',
            measurementRevision: get().measurementRevision + 1,
            placements: { ...get().placements, reaction: undefined },
          });
          focus(`[data-comment-thread-message=${JSON.stringify(id)}]`);
          return true;
        }
        if (get().menu) {
          get().closeMenus(true);
          return true;
        }
        if (get().composer) return get().escapeComposer();
        const pin = get().canvas?.pins.find((value) => value.active);
        if (!pin) return false;
        void dispatch({
          kind: 'close-thread',
          target: { id: pin.id, revision: pin.revision, kind: 'thread' },
        });
        return true;
      },
      setFilter(key, value) {
        if (!current()) return;
        set({ filters: { ...get().filters, [key]: value }, menu: '' });
      },
      openMenu(menu) {
        if (!current()) return;
        set({
          menu: get().menu === menu ? '' : menu,
          reactionPicker: '',
          measurementRevision: get().measurementRevision + 1,
        });
        if (get().menu) focus(`[data-comments-menu-key=${JSON.stringify(menu)}]`);
      },
      closeMenus(restore = false) {
        const menu = get().menu;
        if (!menu && !get().reactionPicker) return;
        set({
          menu: '',
          reactionPicker: '',
          measurementRevision: get().measurementRevision + 1,
          placements: { ...get().placements, reaction: undefined },
        });
        if (restore && menu) focus(`[data-comments-menu-trigger=${JSON.stringify(menu)}]`);
      },
      setReactionPicker(id) {
        if (!current()) return;
        set({
          reactionPicker: get().reactionPicker === id ? '' : id,
          menu: '',
          measurementRevision: get().measurementRevision + 1,
          placements: { ...get().placements, reaction: undefined },
          emojiQuery: '',
          emojiCategory: 'frequent',
        });
      },
      setEmojiQuery(value) {
        if (current()) set({ emojiQuery: value });
      },
      setEmojiCategory(value) {
        if (current()) set({ emojiCategory: value });
      },
      openComposer(seed) {
        if (!current() || !engine?.targetCurrent(seed.target)) return;
        retire();
        set({
          composer: {
            ...seed,
            target: Object.freeze({ ...seed.target }),
            attachments: seed.attachments.map((value) =>
              Object.freeze({ ...value, occurrenceKey: `attachment:${++attachmentSequence}` }),
            ),
            selectionStart: seed.text.length,
            selectionEnd: seed.text.length,
            picker: '',
            escapeArmed: false,
          },
        });
        focus('[data-comment-compose-input="true"]');
        publishCanvas();
      },
      setComposerText(value, start = value.length, end = start) {
        if (!current()) return;
        const draft = get().composer;
        if (!draft || get().pending[`submit:${draft.target.id}`]) return;
        set({
          composer: {
            ...draft,
            text: value,
            selectionStart: start,
            selectionEnd: end,
            escapeArmed: false,
          },
        });
        engine?.typing(draft.target, value);
      },
      setComposerSelection(start, end) {
        if (!current()) return;
        const draft = get().composer;
        if (draft) set({ composer: { ...draft, selectionStart: start, selectionEnd: end } });
      },
      setComposerPicker(value) {
        if (!current()) return;
        const draft = get().composer;
        if (!draft) return;
        const picker = draft.picker === value ? '' : value;
        let next = { ...draft, picker };
        // The native toolbar explicitly starts a mention at the captured caret;
        // ordinary typing only filters an already-open picker.
        if (picker === 'mention') {
          const start = Math.max(0, Math.min(draft.selectionStart, draft.text.length)),
            end = Math.max(start, Math.min(draft.selectionEnd, draft.text.length));
          next = {
            ...next,
            text: draft.text.slice(0, start) + '@' + draft.text.slice(end),
            selectionStart: start + 1,
            selectionEnd: start + 1,
          };
        }
        set({
          composer: next,
          menu: '',
          reactionPicker: '',
          emojiQuery: '',
          emojiCategory: 'frequent',
        });
        if (picker === 'mention') {
          engine?.typing(draft.target, next.text);
          focus('[data-comment-compose-input="true"]', {
            start: next.selectionStart,
            end: next.selectionEnd,
          });
        }
      },
      insertComposer(value, mention = false) {
        if (!current()) return;
        const draft = get().composer;
        if (!draft || get().pending[`submit:${draft.target.id}`]) return;
        const next = { ...draft, ...insertCommentDraftText(draft, value, mention) };
        set({ composer: next });
        if (!mention) engine?.rememberEmoji(value);
        engine?.typing(draft.target, next.text);
        focus('[data-comment-compose-input="true"]', {
          start: next.selectionStart,
          end: next.selectionEnd,
        });
      },
      removeAttachment(index) {
        if (!current()) return;
        const draft = get().composer;
        if (draft && !get().pending[`submit:${draft.target.id}`])
          set({
            composer: { ...draft, attachments: draft.attachments.filter((_, i) => i !== index) },
          });
      },
      escapeComposer() {
        if (!current()) return false;
        const draft = get().composer;
        if (!draft) return false;
        if (draft.picker) {
          set({ composer: { ...draft, picker: '' } });
          return true;
        }
        if (draft.text.trim() && !draft.escapeArmed) {
          set({ composer: { ...draft, escapeArmed: true } });
          return true;
        }
        void cancelComposer({ keepSelection: false });
        return true;
      },
      setReply(target, text) {
        if (!current() || !engine?.targetCurrent(target) || get().pending[`reply:${target.id}`])
          return;
        set({ reply: { target: Object.freeze({ ...target }), text } });
        engine?.typing(target, text);
      },
      dispatch,
      submitComposer() {
        if (!current()?.canCompose) return Promise.resolve(false);
        const draft = get().composer;
        if (!draft || !draft.text.trim() || get().pending[`upload:${draft.sessionId}`])
          return Promise.resolve(false);
        return dispatch({
          kind: 'submit',
          target: draft.target,
          sessionId: draft.sessionId,
          text: draft.text.trim(),
          attachments: draft.attachments,
        });
      },
      submitReply() {
        if (!current()?.canCompose) return Promise.resolve(false);
        const reply = get().reply;
        if (!reply?.text.trim()) return Promise.resolve(false);
        return dispatch({ kind: 'reply', target: reply.target, text: reply.text.trim() });
      },
      async upload(files) {
        const scope = current(),
          draft = get().composer;
        if (!scope?.canAttach || !draft || get().pending[`submit:${draft.target.id}`]) return false;
        const accepted = files
          .filter((file) => ['image/png', 'image/jpeg', 'image/gif'].includes(file.type))
          .slice(0, Math.max(0, 5 - draft.attachments.length));
        if (!accepted.length) {
          set({
            error:
              draft.attachments.length >= 5
                ? 'A comment can include up to 5 attachments.'
                : 'Comments support PNG, JPEG, and GIF attachments.',
          });
          return false;
        }
        const request = operation(`upload:${draft.sessionId}`, draft.target, draft.sessionId);
        if (!request) return false;
        try {
          const uploaded = [];
          for (const file of accepted) {
            if (!request.op.isCurrent()) return false;
            const attachment = await request.owner.uploadAttachment(file, request.op);
            if (!request.op.isCurrent()) return false;
            uploaded.push(
              Object.freeze({ ...attachment, occurrenceKey: `attachment:${++attachmentSequence}` }),
            );
          }
          const live = get().composer;
          if (live?.sessionId !== draft.sessionId) return false;
          set({
            composer: { ...live, attachments: [...live.attachments, ...uploaded].slice(0, 5) },
          });
          return true;
        } catch (error) {
          if (request.op.canPublish())
            set({
              error: error instanceof Error ? error.message : 'Attachments could not upload.',
            });
          return false;
        } finally {
          request.finish();
        }
      },
      dismissToast: clearToast,
      undoResolve() {
        const undo = get().toast?.undo;
        clearToast();
        if (!undo) return Promise.resolve(false);
        const live = get().panel?.threads.find((card) => card.id === undo.target.id);
        if (!live) return Promise.resolve(false);
        return dispatch({
          kind: 'resolve',
          target: { ...undo.target, revision: live.revision },
          resolved: undo.resolved,
        });
      },
      canApplyFocus(ticket) {
        current();
        const value = get().focus;
        if (!value || value.sequence !== ticket) return false;
        const env = focusEnvironment();
        return !env.active || env.active === env.body || env.active === value.origin;
      },
      consumeFocus(ticket) {
        if (get().focus?.sequence === ticket) set({ focus: null });
      },
    };
  });
}
export const commentsStore = createCommentsStore();
