import { fileCreationStore } from '../features/file-creation/controller';
export { connectFileCreation } from '../features/file-creation/controller';
export function syncFileCreation() { fileCreationStore.getState().sync(); }
export function createDesignFile(opener?: HTMLElement | null) { return fileCreationStore.getState().create(opener); }
export function importDesignFile(file: File) { return fileCreationStore.getState().importFile(file); }
