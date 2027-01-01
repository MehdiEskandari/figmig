export type FileColorProfile = 'srgb' | 'display-p3';
export type ProjectSubmenu = 'add-to-sidebar' | 'file-color-profile';
export type ProjectMenuLevel = 'main' | 'submenu';
export type ProjectMenuAction = 'show-version-history' | 'export-file-png-1x' | 'export-file-png-2x' | 'export-file-png-3x' | 'export-file-svg' | 'export-file-pdf' | 'copy-page-to-slides' | 'see-all-branches' | 'create-branch' | 'return-to-main' | 'update-from-main' | 'review-merge-branch' | 'duplicate-file' | 'rename-file' | 'move-file' | 'move-to-trash' | 'add-starred' | 'color-profile-srgb' | 'color-profile-display-p3';
export interface ProjectMenuSnapshot {
  readonly documentKey: string;
  readonly historyOpen: boolean;
  readonly starred: boolean;
  readonly colorProfile: FileColorProfile;
  readonly renaming: boolean;
  readonly fileActionsRestricted: boolean;
  readonly activeBranchId: string;
  readonly activeBranchServerOwned: boolean;
  readonly hasBranches: boolean;
}
export interface ProjectMenuItem {
  readonly id: string; readonly label: string; readonly action?: ProjectMenuAction;
  readonly submenu?: ProjectSubmenu; readonly disabled?: boolean; readonly hidden?: boolean;
  readonly checked?: boolean; readonly shortcut?: string; readonly exportScale?: number;
}
// Persisted file/branch state and all document/API commands stay in the engine.
export interface ProjectMenuEngine {
  snapshot(): ProjectMenuSnapshot;
  isTriggerVisible(): boolean;
  closeOtherMenus(): void;
  dispatch(action: ProjectMenuAction): void;
}
