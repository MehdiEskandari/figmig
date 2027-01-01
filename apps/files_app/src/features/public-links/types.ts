import type { FileOperationLease, FileOperationOptions } from '../file-metadata/operations';
export interface PublicLinkScope { identity: string; workspaceId: string; view: string; enabled: boolean }
export interface PublicLinkFile { id: string; workspaceId: string; title: string; role: string; trashed: boolean }
export interface PublicLink { id: string; url: string; expiresAt: number | null }
export interface PublicLinksHost {
  origin: string;
  scope(): PublicLinkScope;
  file(id: string): PublicLinkFile | null;
  request(url: string, init: RequestInit): Promise<Response>;
  reserve(ids: readonly string[], options: FileOperationOptions): FileOperationLease | null;
  copy(url: string, current: () => boolean): Promise<void>;
  confirm(file: PublicLinkFile, opener?: HTMLElement | null): Promise<boolean>;
  cancelConfirm(): void;
  restoreFocus(id: string, opener?: HTMLElement | null): void;
  notify(message: string): void;
}
