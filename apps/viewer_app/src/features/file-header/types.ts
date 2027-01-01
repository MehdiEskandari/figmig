export interface FileHeaderOfflineStatus {
  readonly visible: boolean;
  readonly message: string;
}
export interface FileHeaderSnapshot {
  readonly contextKey: string;
  readonly fileName: string;
  readonly displayName: string;
  readonly branchId: string;
  readonly headerVisible: boolean;
  readonly minimized: boolean;
  readonly canRename: boolean;
  readonly missingFontsCount: number;
  readonly missingFontsOpen: boolean;
  readonly offline: FileHeaderOfflineStatus;
}
export interface FileRenameCloseOptions { focusTrigger?: boolean; session?: number }
// Document identity, persistence, realtime writes and viewport layout remain
// engine commands. The store owns only the temporary rename draft and focus.
export interface FileHeaderEngine {
  snapshot(): FileHeaderSnapshot;
  closeOtherMenus(): void;
  renameBranch(branchId: string): void;
  commitFileName(name: string, contextKey: string): void;
  setMinimized(value: boolean, options: { focusTrigger: boolean }): void;
  openMissingFonts(): void;
  renameStateChanged(): void;
}
