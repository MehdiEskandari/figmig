import { fileMetadataStore } from '../features/file-metadata/controller';
import type { FileMetadataAction, MetadataReadTicket } from '../features/file-metadata/types';
export { connectFileMetadata } from '../features/file-metadata/controller';
export function syncFileMetadata() { fileMetadataStore.getState().sync(); }
export function runFileMetadata(action: FileMetadataAction, id: string, value?: string, silent?: boolean) { return fileMetadataStore.getState().execute(action, id, value, silent); }
export function beginFileRename(id: string) { fileMetadataStore.getState().beginRename(id); }
export function getFileRenameId() { return fileMetadataStore.getState().rename.id; }
export function getFileMetadataStatus(id: string) { return fileMetadataStore.getState().statuses[id] || { busy: false, error: '' }; }
export function captureFileRead() { return fileMetadataStore.getState().captureRead(); }
export function acceptsFileRead(ticket: MetadataReadTicket) { return fileMetadataStore.getState().acceptsRead(ticket); }
export function shouldRefreshFileRead(ticket: MetadataReadTicket) { return fileMetadataStore.getState().shouldRefreshRead(ticket); }
export function invalidateFileReads() { fileMetadataStore.getState().invalidateReads(); }
