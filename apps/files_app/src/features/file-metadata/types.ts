export type FileMetadataAction = 'star' | 'rename' | 'tag-add' | 'tag-remove';
export interface MetadataFile { id: string; workspaceId: string; title: string; role: string; tags: string[] }
export interface MetadataScope { identity: string; workspaceId: string; view: string }
export interface FileMetadataChange { title?: string; starred?: boolean; addTag?: string; removeTag?: string }
export interface MetadataReadTicket { scope: string; sequence: number; revision: number }
export interface FileMetadataHost {
  scope(): MetadataScope; file(id: string): MetadataFile | null; starred(id: string): boolean;
  request(url: string, init: RequestInit): Promise<Response>;
  promptTag(file: MetadataFile): Promise<string | null>;
  confirmRemoveTag(file: MetadataFile, tag: string): Promise<boolean>; cancelDialog(): void;
  commit(file: MetadataFile, change: FileMetadataChange): void;
  changed(): void; notify(message: string): void; focus(id: string): void;
}
