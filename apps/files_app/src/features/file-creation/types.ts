export interface CreationScope { identity: string; workspaceId: string; route: string; view: string; role: string; workspaceName: string }
export interface CreatedDocument { id: string; workspaceId: string; name: string }
export interface ConverterResult { jobId: string; manifestUrl: string; thumbnailUrl?: string }
export interface UploadResponse { ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }
export interface UploadOptions { accessToken: string; signal: AbortSignal; onProgress(percent: number): void; onUploadComplete(): void }
export interface CreationProgress { stage: 'uploading' | 'processing' | 'finalizing' | 'creating'; name: string; percent: number | null; elapsedMs: number }
export interface FileCreationHost {
  scope(): CreationScope; converterBase(): string;
  request(url: string, init: RequestInit): Promise<Response>;
  upload(url: string, form: FormData, options: UploadOptions): Promise<UploadResponse>;
  token(refresh: boolean): Promise<string | null>; expired(): void; ensureAssetSession(): Promise<unknown>;
  createWorkspace(): Promise<{ id: string } | null>; cancelWorkspace(): void;
  gate(reason: 'role' | 'quota', scope: CreationScope, opener?: HTMLElement | null): void;
  created(document: CreatedDocument): void;
  progress(model: CreationProgress | null, cancel?: () => void): void;
  notify(message: string): void;
}
