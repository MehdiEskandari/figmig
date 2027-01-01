export interface SidebarFindContext {
  readonly scopeKey: string;
  readonly pageId: string;
  readonly pageName: string;
  /** Assets and Agents dismiss Find; Missing Fonts only suppresses its surface. */
  readonly available: boolean;
  readonly suppressed: boolean;
}
export interface SidebarFindResult {
  readonly kind: 'page' | 'layer';
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly iconKey: string;
}
export interface SidebarFindEngine {
  context(): SidebarFindContext;
  search(query: string): readonly SidebarFindResult[];
  enterContext(): void;
  syncChrome(): void;
  activate(result: SidebarFindResult, expected: {scopeKey:string;pageId:string}): boolean;
  showSettingsHint(): void;
}
export interface SidebarFindCloseOptions { clearQuery?: boolean; restoreFocus?: boolean }
