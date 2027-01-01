export type BranchStatus = 'active' | 'archived' | 'merged';
export type BranchTab = 'active' | 'archived' | 'yours';
export type BranchReviewOperation = 'merge' | 'update';
export type BranchConflictChoice = 'main' | 'branch';
export interface BranchSummary {
  readonly id: string; readonly name: string; readonly status: BranchStatus;
  readonly serverOwned: boolean; readonly displayMeta: string; readonly reviewStatus: string;
}
export interface BranchReviewSummary {
  readonly branchId: string; readonly ready: boolean; readonly changedCount: number;
  readonly localConflicts: readonly { readonly collectionName: string; readonly key: string }[];
  readonly changes: readonly { readonly pageId: string; readonly kind: string; readonly conflict: boolean; readonly choice: BranchConflictChoice | null }[];
  readonly reviewers: readonly { readonly id: string; readonly displayName: string; readonly email: string; readonly role: string; readonly selected: boolean }[];
  readonly reviewersLoaded: boolean; readonly reviewersLoading: boolean; readonly reviewersError: string;
  readonly reviewRequestBusy: boolean;
}
export interface BranchingSnapshot {
  // Actor and document/manifest identity. activeBranchId is separate because
  // opening Main or archiving the active branch intentionally changes it.
  readonly scopeKey: string; readonly activeBranchId: string; readonly mainFileName: string;
  readonly loading: boolean; readonly applying: boolean; readonly records: readonly BranchSummary[];
  readonly review: BranchReviewSummary | null;
}
export type BranchingOpenOptions =
  | { view: 'manage'; tab?: BranchTab }
  | { view: 'create' }
  | { view: 'rename'; branchId: string }
  | { view: 'review'; branchId: string; operation?: BranchReviewOperation };
export type BranchingCommand =
  | { type: 'load' | 'open-main' }
  | { type: 'create'; name: string }
  | { type: 'rename'; branchId: string; name: string }
  | { type: 'prepare-review'; branchId: string; operation: BranchReviewOperation }
  | { type: 'open' | 'archive' | 'restore' | 'copy-link' | 'merge' | 'update-from-main' | 'request-review' | 'retry-reviewers'; branchId: string }
  | { type: 'set-reviewer'; branchId: string; reviewerId: string; selected: boolean }
  | { type: 'set-conflict-choice'; branchId: string; pageId: string; choice: BranchConflictChoice };
export interface BranchingCommandContext {
  readonly scopeKey: string;
  readonly signal: AbortSignal;
  // Check before dispatch and after every await before mutating engine state
  // or navigating. Scope retirement includes switching away and back.
  isCurrent(): boolean;
}
export interface BranchingEngine {
  snapshot(reviewBranchId?: string): BranchingSnapshot;
  closeOtherMenus(): void;
  execute(command: BranchingCommand, context: BranchingCommandContext): Promise<boolean>;
  showHint(message: string, duration: number): void;
}
