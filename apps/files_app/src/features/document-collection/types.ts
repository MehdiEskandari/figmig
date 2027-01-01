import type { FileCardModel } from '../documents/types';
import type { MetadataReadTicket } from '../file-metadata/types';
export interface CollectionScope {
  identity: string; userId: string; workspaceId: string; route: string; tab: string; trashTab: string;
  projectId: string; projectFilter: string; organization: string; tag: string; query: string;
}
export interface DocumentOptions {
  drafts?: boolean; trash?: boolean; query?: string | null; tag?: string | null; project?: string;
  organization?: string | null; recent?: boolean; allWorkspaces?: boolean; sharedWithMe?: boolean;
}
export interface DocumentRecord {
  id: string; workspace_id: string; name: string; project_id?: string | null; owner_user_id?: string;
  your_role?: string | null; created_at?: string | null; updated_at?: string | null; last_viewed_at?: string | null;
  manifest_url?: string | null; thumbnail_url?: string | null; deleted_at?: string | null; tags?: string[];
}
export interface CollectionCard extends FileCardModel {
  workspaceId: string; created_at: string | null; updated_at: string | null; lastViewedAt: string | null;
  manifestUrl: string | null; yourRole: string | null; projectId: string | null; isTrashed?: boolean;
}
export interface DocumentPage { documents: DocumentRecord[]; nextOffset: number | null }
export interface ShareNotice { kind: string; workspace_id?: string; document_id?: string }
export interface CollectionHost {
  scope(): CollectionScope;
  request(url: string, init: RequestInit): Promise<Response>;
  starred(id: string): boolean;
  captureRead(): MetadataReadTicket; acceptsRead(ticket: MetadataReadTicket): boolean; shouldRefreshRead(ticket: MetadataReadTicket): boolean;
  cache(workspaceId: string, variant: string, options: DocumentOptions, documents: readonly DocumentRecord[], current: () => boolean): Promise<void>;
  changed(): void;
  projectTrash(): Promise<void>;
}
