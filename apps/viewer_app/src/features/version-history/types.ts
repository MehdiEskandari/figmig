export type VersionHistoryKind = 'current' | 'named' | 'autosave';
export type VersionHistoryAction = 'name' | 'restore' | 'duplicate' | 'delete' | 'copy-link';
export interface VersionHistoryEntry {
  readonly id: string;
  readonly kind: VersionHistoryKind;
  readonly title: string;
  readonly description: string;
  readonly displayTitle: string;
  readonly displayMeta: string;
  readonly serverOwned: boolean;
}
export interface VersionHistorySnapshot {
  readonly scopeKey: string;
  readonly open: boolean;
  readonly selectedId: string;
  readonly previewEntryId: string;
  readonly mutationBusy: boolean;
  readonly entries: readonly VersionHistoryEntry[];
  readonly localAutosaveCount: number;
}
export interface VersionHistorySubmission {
  readonly mode: 'add' | 'edit';
  readonly entryId: string;
  readonly title: string;
  readonly description: string;
  readonly operationId: string;
}
export interface VersionHistoryEngine {
  snapshot(): VersionHistorySnapshot;
  open(options?: { entryId?: string }): void;
  close(options?: { forceClose?: boolean; focusTrigger?: boolean; suppressSceneRender?: boolean }): void;
  preview(entryId: string): boolean;
  runAction(action: VersionHistoryAction, entryId: string): Promise<void>;
  save(request: VersionHistorySubmission): Promise<boolean>;
  createOperationId(): string;
  showHint(message: string, duration: number): void;
}
