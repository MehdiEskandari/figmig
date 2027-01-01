export interface CommentsContext {
  scopeKey: string;
  pageId: string;
  permissionKey: string;
  available: boolean;
  panelVisible: boolean;
  player: boolean;
  canCompose: boolean;
  canAttach: boolean;
}
export interface CommentTarget {
  id: string;
  revision: string;
  kind: 'thread' | 'entry' | 'composer';
}
export interface CommentAuthor {
  name: string;
  avatarUrl: string;
  key: string;
}
export interface CommentAttachment {
  id: string;
  url: string;
  name: string;
  assetUrl: string;
  contentType: string;
  byteSize: number;
  sha256: string;
}
export interface CommentReaction {
  emoji: string;
  count: number;
  mine: boolean;
}
export interface CommentEntry {
  id: string;
  revision: string;
  author: CommentAuthor;
  text: string;
  timeLabel: string;
  attachments: readonly CommentAttachment[];
  reactions: readonly CommentReaction[];
  canEdit: boolean;
  canDelete: boolean;
}
export interface CommentSearchEntry {
  fields: readonly string[];
  pageId: string;
  mine: boolean;
  resolved: boolean;
}
export interface CommentCard {
  id: string;
  revision: string;
  ordinal: number;
  pageId: string;
  pageLabel: string;
  author: CommentAuthor;
  authors: readonly CommentAuthor[];
  text: string;
  timeLabel: string;
  searchText: string;
  mine: boolean;
  unread: boolean;
  resolved: boolean;
  active: boolean;
  filterPolicy: 'local' | 'account';
  searchEntries: readonly CommentSearchEntry[];
  updatedAt: number;
  replyCount: number;
  attachmentCount: number;
  canDelete: boolean;
  canResolve: boolean;
}
export type CommentNotification = 'everything' | 'mentions' | 'nothing';
export interface CommentsPanelSnapshot {
  mode: 'local' | 'account';
  threads: readonly CommentCard[];
  visible: boolean;
  notification: CommentNotification;
  canMarkAllRead: boolean;
}
export interface CommentRegion {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  draft: boolean;
}
export interface CommentPlacement {
  x: number;
  y: number;
  inverseScale: number;
  side: 'left' | 'right' | 'above' | 'below';
  offsetX: number;
  offsetY: number;
}
export type CommentSurfaceKind = 'composer' | 'thread' | 'reaction';
export interface CommentScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
/** Detached measurements of React-owned chrome; no document geometry or DOM is transported. */
export interface CommentSurfaceMeasurement {
  kind: CommentSurfaceKind;
  target: CommentTarget;
  session: number;
  anchor: CommentScreenRect;
  surface: CommentScreenRect;
  container?: CommentScreenRect;
  scaleX: number;
  scaleY: number;
}
export interface CommentSurfacePlacement {
  side: 'left' | 'right' | 'above' | 'below';
  offsetX: number;
  offsetY: number;
}
export interface CommentMeasuredSurface {
  target: CommentTarget;
  placement: CommentSurfacePlacement;
}
export interface CommentCancelOptions {
  keepSelection?: boolean;
}
export interface CommentPin {
  id: string;
  revision: string;
  kind: 'comment' | 'annotation';
  label: string;
  title: string;
  text: string;
  timeLabel: string;
  targetLabel: string;
  placement: CommentPlacement;
  active: boolean;
  pending: boolean;
  syncError: boolean;
  server: boolean;
  canEdit: boolean;
  canDelete: boolean;
  resolved: boolean;
  canResolve: boolean;
  attachments: readonly CommentAttachment[];
  entries: readonly CommentEntry[];
}
export interface CommentMention {
  id: string;
  name: string;
  email: string;
}
export interface CommentEmojiCategory {
  id: string;
  label: string;
  emojis: readonly { emoji: string; label: string; searchText: string }[];
}
export interface CommentsCanvasSnapshot {
  pins: readonly CommentPin[];
  regions: readonly CommentRegion[];
  composerPlacement: CommentPlacement | null;
  currentAuthor: CommentAuthor;
  mentions: readonly CommentMention[];
  frequentEmojis: readonly string[];
}
export interface CommentComposerSeed {
  sessionId: string;
  target: CommentTarget;
  kind: 'comment' | 'annotation';
  label: string;
  pinLabel: string;
  targetLabel: string;
  text: string;
  attachments: readonly CommentAttachment[];
}
export interface CommentDraftAttachment extends CommentAttachment {
  occurrenceKey: string;
}
export interface CommentDraft extends CommentComposerSeed {
  text: string;
  attachments: readonly CommentDraftAttachment[];
  selectionStart: number;
  selectionEnd: number;
  picker: '' | 'emoji' | 'mention';
  escapeArmed: boolean;
}
export type CommentsCommand =
  | { kind: 'panel'; open: boolean }
  | { kind: 'select'; target: CommentTarget; markRead?: boolean; origin?: 'panel' | 'pin' }
  | { kind: 'close-thread' | 'begin-edit' | 'delete'; target: CommentTarget }
  | { kind: 'visibility'; visible: boolean }
  | { kind: 'read'; target: CommentTarget; read: boolean }
  | { kind: 'read-all' }
  | { kind: 'notification'; mode: CommentNotification }
  | { kind: 'copy-link'; target: CommentTarget }
  | { kind: 'resolve'; target: CommentTarget; resolved: boolean; toast?: boolean }
  | {
      kind: 'submit';
      target: CommentTarget;
      sessionId: string;
      text: string;
      attachments: readonly CommentAttachment[];
    }
  | { kind: 'cancel-composer'; target: CommentTarget; sessionId: string; keepSelection?: boolean }
  | { kind: 'reply'; target: CommentTarget; text: string }
  | { kind: 'reaction'; target: CommentTarget; emoji: string; active: boolean };
export interface CommentsOperation {
  scopeKey: string;
  pageId: string;
  target?: CommentTarget;
  signal: AbortSignal;
  /** Check before every write/await continuation, including captured target. */
  isCurrent(): boolean;
  /** UI acknowledgement after a successful own mutation may have changed its source revision. */
  canPublish(): boolean;
  /** Call after the final owned domain commit, before any render/publication; further writes are fenced. */
  acknowledge(): boolean;
}
export interface CommentsEngine {
  context(): CommentsContext;
  readPanel(): CommentsPanelSnapshot;
  readCanvas(): CommentsCanvasSnapshot;
  measureSurface(measurement: CommentSurfaceMeasurement): CommentSurfacePlacement | null;
  targetCurrent(target: CommentTarget): boolean;
  execute(command: CommentsCommand, operation: CommentsOperation): boolean | Promise<boolean>;
  uploadAttachment(file: File, operation: CommentsOperation): Promise<CommentAttachment>;
  typing(target: CommentTarget, text: string): void;
  clearTyping(target: CommentTarget): void;
  rememberEmoji(emoji: string): void;
}
export interface CommentsFocus {
  sequence: number;
  selector: string;
  origin: Element | null;
  select?: { start: number; end: number };
}
export interface CommentsToast {
  message: string;
  undo?: { target: CommentTarget; resolved: boolean };
}
