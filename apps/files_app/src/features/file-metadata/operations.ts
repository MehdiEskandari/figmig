export interface FileOperationOptions {
  signal?: AbortSignal;
  /** A workspace-wide mutation conflicts with every file write in that workspace. */
  workspaceId?: string;
  valid?(): boolean;
  cancelled?(): void;
}
export interface FileOperationLease {
  signal: AbortSignal;
  current(): boolean;
  release(): void;
}
