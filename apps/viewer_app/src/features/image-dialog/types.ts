export type ImageDialogKind = 'edit-prompt' | 'vectorize';
export type ImageVectorMode = 'full-color' | 'grayscale' | 'black-white';
/** available describes editor/capability readiness; sourceKey is empty when
 * the current selection has no supported image. Neither contains node data. */
export interface ImageDialogContext {
  readonly scopeKey: string; readonly pageId: string; readonly ownerKey: string;
  readonly sourceKey: string; readonly available: boolean;
}
export interface ImageDialogOperation {
  readonly action: string;
  readonly phase: 'idle' | 'preparing' | 'committing' | 'committed';
}
export interface ImageDialogSession { readonly id: number; readonly kind: ImageDialogKind }
export type ImageDialogCommand = Readonly<{ kind: 'edit-prompt'; prompt: string }>
  | Readonly<{ kind: 'vectorize'; mode: ImageVectorMode; colorCount: number; threshold: number }>;
export interface ImageDialogCommandContext extends ImageDialogContext {
  readonly session: ImageDialogSession;
  isCurrent(): boolean;
  /** Reporting only; the native operation must pass isCurrent before its
   * synchronous commit. This permits that commit's own source replacement. */
  canFinish(): boolean;
}
export interface ImageDialogEngine {
  context(): ImageDialogContext;
  operation(): ImageDialogOperation;
  beforeOpen(): void;
  cancelOperation(): void;
  submit(command: ImageDialogCommand, context: ImageDialogCommandContext): boolean | Promise<boolean>;
  failed?(error: unknown): void;
}
export interface ImageDialogOpenOptions { returnFocus?: HTMLElement | null }
export interface ImageDialogCloseOptions { restoreFocus?: boolean }
