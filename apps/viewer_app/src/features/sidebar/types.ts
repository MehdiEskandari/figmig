export type SidebarMode = 'file' | 'assets' | 'agents';
export type SidebarTab = 'layers' | 'components' | 'fonts';
export interface SidebarUi {
  mode: SidebarMode;
  tab: SidebarTab;
  query: string;
  utilitiesOpen: boolean;
  pagesExpanded: boolean;
}
export interface SidebarPage {
  readonly id: string;
  readonly name: string;
  readonly divider: boolean;
  readonly readyTargetId: string;
}
export interface SidebarMetric { readonly value: number; readonly min: number; readonly max: number }
/** Presentation only: no nodes, page documents, caches or selection replicas. */
export interface SidebarSnapshot {
  readonly scopeKey: string;
  readonly activePageId: string;
  readonly pages: readonly SidebarPage[];
  readonly canMutate: boolean;
  readonly minimized: boolean;
  readonly missingFontsOpen: boolean;
  readonly findVisible: boolean;
  readonly devMode: boolean;
  readonly drawMode: boolean;
  readonly variablesOpen: boolean;
  readonly sectionTitle: string;
  readonly sectionCount: string;
  readonly overlayMode: 'frame' | 'focus';
  readonly showPreview: boolean;
  readonly width: SidebarMetric;
  readonly pagesHeight: SidebarMetric;
  readonly chromeWidth: number;
}
export type SidebarCommand =
  | { readonly type: 'select-page'; readonly pageId: string }
  | { readonly type: 'create-page' }
  | { readonly type: 'rename-page'; readonly pageId: string; readonly name: string }
  | { readonly type: 'duplicate-page' | 'delete-page' | 'copy-page-link'; readonly pageId: string }
  | { readonly type: 'reorder-page'; readonly pageId: string; readonly targetIndex: number }
  | { readonly type: 'focus-ready'; readonly pageId: string; readonly nodeId: string }
  | { readonly type: 'collapse-all' | 'expand-selection' | 'fit-canvas' | 'download-frame' | 'toggle-overlay-mode' | 'toggle-preview' | 'toggle-variables' };
export type SidebarSizeKind = 'width' | 'pages';
export interface SidebarCommandContext { readonly scopeKey: string; isCurrent(): boolean }
export interface SidebarEngine {
  /** Cheap identity lookup; command guards must not build page metadata. */
  scopeKey(): string;
  snapshot(): SidebarSnapshot;
  initialUi(): Partial<SidebarUi>;
  /** Route/filter state has already changed when this renders native content. */
  uiChanged(previous: Readonly<SidebarUi>): void;
  execute(command: SidebarCommand, context: SidebarCommandContext): boolean | string | void | Promise<boolean | string | void>;
  /** Native geometry retains camera compensation and preference persistence. */
  resize(kind: SidebarSizeKind, value: number, phase: 'preview' | 'commit' | 'cancel', context: SidebarCommandContext): void;
  measureLayout?(): void;
  closeOtherMenus(): void;
  openFind(returnFocus: HTMLElement | null): void;
  showHint(message: string): void;
}
export interface SidebarRenameOptions { focusPage?: boolean; session?: number }
export interface SidebarUiPatchOptions { notify?: boolean }
export interface SidebarRowBounds { pageId: string; top: number; bottom: number }
