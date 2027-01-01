/** Detached scalar presentation only. IDs/keys never grant native authority. */
export type PlayerMode = 'present' | 'preview';
export type PlayerScaleMode = 'fit' | 'fill' | 'actual' | 'width' | 'responsive';
export type PlayerAccessibilityOption = 'screenReaders' | 'underlineLinks' | 'simplifyActionsFocus'
  | 'enhancedContrast' | 'ignoreTextFieldShortcuts' | 'rotateLayersShortcut' | 'autoFollowSpotlight';
export type PlayerAccessibilitySettings = Readonly<Record<PlayerAccessibilityOption, boolean>>;
export interface PlayerContext {
  readonly scopeKey: string;
  readonly sessionKey: string;
  readonly surface: 'design' | 'prototype';
  readonly mode: PlayerMode | null;
  readonly embedded: boolean;
  readonly available: boolean;
}
export type PlayerRichNode = Readonly<{
  key: string; kind: 'text'; text: string;
}> | Readonly<{
  key: string; kind: 'p' | 'br' | 'div' | 'strong' | 'b' | 'ul' | 'ol' | 'li' | 'a';
  href: string; children: readonly PlayerRichNode[];
}>;
export interface PlayerSemanticNode {
  readonly key: string;
  readonly kind: 'article' | 'paragraph' | 'text' | 'image' | 'hyperlink' | 'interaction';
  readonly role: string;
  readonly nodeId: string;
  readonly name: string;
  readonly text: string;
  readonly href: string;
  readonly openInNewTab: boolean;
  readonly children: readonly PlayerSemanticNode[];
}
export interface PlayerFlow {
  readonly key: string;
  readonly nodeId: string;
  readonly name: string;
  readonly active: boolean;
}
export interface PlayerSnapshot {
  readonly version: number;
  readonly context: PlayerContext;
  readonly visible: boolean;
  /** Native parsed opening intent. Seed UI once for a new opening, never on frame publication. */
  readonly startupUi: Readonly<{ flowSidebarOpen: boolean; chromeVisible: boolean }>;
  readonly layout: Readonly<{
    footerCenterOffset: number; commentsWidth: number;
  }>;
  readonly header: Readonly<{
    title: string; filesHref: string; editorHref: string; editorAction: 'navigate' | 'exit';
    identityName: string; identityInitial: string;
  }>;
  readonly navigation: Readonly<{
    frameKey: string; frameId: string; frameName: string; index: number; count: number;
    previousEnabled: boolean; nextEnabled: boolean; restartEnabled: boolean; exitEnabled: boolean;
    controlsVisible: boolean; counterVisible: boolean; leadingDividerVisible: boolean; trailingDividerVisible: boolean;
  }>;
  readonly flows: Readonly<{
    available: boolean; anonymousDeepLink: boolean; catalogKey: string; entries: readonly PlayerFlow[];
    activeNodeId: string; description: readonly PlayerRichNode[];
  }>;
  readonly options: Readonly<{
    scaleMode: PlayerScaleMode; contentScaling: 'fixed' | 'responsive'; uiHidden: boolean;
    shortcuts: boolean; hints: boolean;
  }>;
  readonly device: Readonly<{
    available: boolean; label: string; defaultLabel: string; presetId: string;
    width: number; height: number; frameAvailable: boolean; frameShown: boolean;
    nextScaleMode: 'fit' | 'fill' | 'actual';
  }>;
  readonly accessibility: Readonly<{
    settings: PlayerAccessibilitySettings; enabled: boolean; statusText: string;
    semanticKey: string; tree: PlayerSemanticNode | null;
  }>;
  readonly fullscreen: Readonly<{ available: boolean; enabled: boolean }>;
  readonly offline: Readonly<{
    available: boolean; requestKey: string; phase: 'idle' | 'preparing' | 'ready' | 'error'; error: string;
  }>;
  readonly shared: Readonly<{ shareAvailable: boolean; commentsAvailable: boolean; commentsOpen: boolean }>;
  readonly loading: Readonly<{
    phase: 'idle' | 'loading' | 'error' | 'revoked'; title: string; message: string;
  }>;
}
export interface PlayerRect { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface InlinePreviewSnapshot {
  readonly version: number;
  readonly scopeKey: string;
  readonly openingKey: string;
  readonly childKey: string;
  readonly available: boolean;
  readonly open: boolean;
  readonly nodeId: string;
  readonly pageId: string;
  readonly name: string;
  readonly previewHref: string;
  readonly presentHref: string;
  readonly load: Readonly<{ phase: 'idle' | 'loading' | 'ready' | 'error'; message: string }>;
  readonly navigation: Readonly<{ frameId: string; previousEnabled: boolean; nextEnabled: boolean }>;
  readonly geometry: Readonly<{
    mode: 'presentation' | 'custom' | 'preset'; dialogWidth: number; dialogHeight: number;
    deviceRect: PlayerRect | null; contentRect: PlayerRect | null; sourceImageRect: PlayerRect | null;
    frameHref: string; presetId: string; styleName: string; frameTransform: string;
  }> | null;
  readonly controls: Readonly<{ previous: boolean; next: boolean; restart: boolean; retry: boolean; present: boolean; close: boolean }>;
}
export type PlayerCommand =
  | Readonly<{ kind: 'adjacent'; offset: -1 | 1 }>
  | Readonly<{ kind: 'back' | 'restart' | 'open-share' | 'prepare-offline' | 'copy-link' | 'open-editor' | 'exit' }>
  | Readonly<{ kind: 'start-flow'; entryKey: string; nodeId: string; catalogKey: string }>
  | Readonly<{ kind: 'set-scale'; mode: PlayerScaleMode; showStatus: boolean }>
  | Readonly<{ kind: 'set-content-scaling'; mode: 'fixed' | 'responsive' }>
  | Readonly<{ kind: 'set-device-frame'; shown: boolean }>
  | Readonly<{ kind: 'set-ui-hidden'; hidden: boolean }>
  | Readonly<{ kind: 'set-policy'; option: 'shortcuts' | 'hints'; enabled: boolean }>
  | Readonly<{ kind: 'set-accessibility'; option: PlayerAccessibilityOption; enabled: boolean }>
  | Readonly<{ kind: 'activate-semantic'; entryKey: string; semanticKey: string }>
  | Readonly<{ kind: 'set-comments'; open: boolean }>
  | Readonly<{ kind: 'fullscreen'; enabled: boolean }>
  | Readonly<{ kind: 'set-offline'; available: boolean }>
  | Readonly<{ kind: 'cancel-offline'; requestKey: string }>;
/** Ordinary browser href defaults; semantic activation remains a separate native command. */
export type PlayerHrefIntent = Readonly<{ kind: 'files'; href: string }>
  | Readonly<{ kind: 'flow-description'; entryKey: string; href: string }>;
export type InlinePreviewCommand = Readonly<{ kind: 'previous' | 'next' | 'restart' | 'retry' | 'present' | 'close' }>;
export interface PlayerNativeView { readonly id: string }
export interface PlayerNativeToken { readonly id: string }
export interface PlayerOperation { readonly signal: AbortSignal; readonly isCurrent: () => boolean }
export type PlayerExecutionResult = Readonly<{ status: 'rejected'; reason: 'invalid' | 'stale' | 'busy' | 'native' | 'cancelled' }>
  | Readonly<{ status: 'accepted'; effect: 'completed' | 'dispatched' | 'noop'; successor: PlayerNativeView | null }>;
export interface PlayerRead<T> { readonly snapshot: T; readonly view: PlayerNativeView }
export interface PlayerNativeEngine<T, C> {
  read(): PlayerRead<T> | null;
  current(view: PlayerNativeView): boolean;
  capture(view: PlayerNativeView, command: C): PlayerNativeToken | null;
  tokenCurrent(token: PlayerNativeToken): boolean;
  execute(token: PlayerNativeToken, command: C, operation: PlayerOperation): PlayerExecutionResult | Promise<PlayerExecutionResult>;
  release(token: PlayerNativeToken): void;
  releaseView(view: PlayerNativeView): void;
  cancel(): void;
  dispose(): void;
}
export interface PrototypePlayerEngine extends PlayerNativeEngine<PlayerSnapshot, PlayerCommand> {
  /** Optional exact native opening/access/link-owner fence. Absence denies browser routing. */
  navigationCurrent?(view: PlayerNativeView, intent: PlayerHrefIntent): boolean;
}
export type InlinePreviewEngine = PlayerNativeEngine<InlinePreviewSnapshot, InlinePreviewCommand>;
export type PlayerMenu = 'title' | 'multiplayer' | 'device' | 'options' | null;
export interface PlayerUi {
  readonly titleMenuLeft: number | null;
  readonly multiplayerLeft: number | null;
  readonly menu: PlayerMenu;
  readonly advanced: 'device' | 'options' | null;
  readonly accessibilityOpen: boolean;
  readonly flowSidebarOpen: boolean;
  readonly spotlightActive: boolean;
  readonly chromeVisible: boolean;
  readonly rovingKey: string;
  readonly offlineStatusOpen: boolean;
  readonly feedback: Readonly<{ kind: 'scale' | 'hide-ui' | 'copy' | null; text: string }>;
}
export interface InlinePreviewUi {
  readonly left: number | null; readonly top: number | null;
  readonly width: number | null; readonly height: number | null;
  readonly dragging: boolean; readonly resizing: boolean;
}
export type PlayerUiCommand =
  | Readonly<{ kind: 'menu'; menu: PlayerMenu }>
  | Readonly<{ kind: 'advanced'; menu: 'device' | 'options' | null }>
  | Readonly<{ kind: 'accessibility-dialog'; open: boolean }>
  | Readonly<{ kind: 'flow-sidebar'; open: boolean }>
  | Readonly<{ kind: 'spotlight'; active: boolean }>
  | Readonly<{ kind: 'skip-content' | 'dismiss-feedback' | 'close-transient' }>;
export interface PlayerUiActions<C> {
  begin(command: C, version: number): string | null;
  cancel(receipt: string): void;
  run(command: C, version: number, receipt?: string): Promise<boolean>;
}
export interface PlayerActions extends PlayerUiActions<PlayerCommand> {
  changeUi(command: PlayerUiCommand, version: number): boolean;
  /** Synchronous permission for this declared href; independent of optional transient cleanup. */
  allowHref(intent: PlayerHrefIntent, version: number): boolean;
}
export interface PlayerUiProps { readonly snapshot: PlayerSnapshot; readonly ui: PlayerUi; readonly actions: PlayerActions; readonly pending: boolean }
export interface InlinePreviewUiProps {
  readonly snapshot: InlinePreviewSnapshot; readonly ui: InlinePreviewUi;
  readonly actions: PlayerUiActions<InlinePreviewCommand>; readonly pending: boolean;
}
