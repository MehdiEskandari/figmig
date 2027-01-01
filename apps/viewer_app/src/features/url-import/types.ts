export interface UrlImportEngine {
  readonly origin: string;
  contextKey(): string;
  closeOtherSurfaces(): void;
  navigate(viewerUrl: string): void;
}
export type UrlImportRequest = (url: string, signal: AbortSignal) => Promise<unknown>;
export interface UrlImportCloseOptions { focusTrigger?: boolean }
