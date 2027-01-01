export { connectDocumentCollection } from '../features/document-collection/controller';
import { documentCollectionStore } from '../features/document-collection/controller';
import { documentToCard, relativeDocumentTime } from '../features/document-collection/presentation';
import { decodeDocument } from '../features/document-collection/api';
import type { CollectionCard } from '../features/document-collection/types';
// Read-only compatibility names for the classic routing/session shell. Zustand
// is the sole owner; confirmed commands must use the explicit write boundary.
export function installCollectionReadAliases() {
  Object.defineProperties(window, {
    fileCards: { configurable: true, get: () => documentCollectionStore.getState().cards },
    filesRouteLoading: { configurable: true, get: () => documentCollectionStore.getState().loading },
  });
}
export const syncDocumentCollection = () => documentCollectionStore.getState().sync();
export const loadDocumentCollection = () => documentCollectionStore.getState().load();
export const replaceCollectionCards = (cards: readonly CollectionCard[]) => documentCollectionStore.getState().replace(cards);
export const setCollectionLoading = (value: boolean) => documentCollectionStore.getState().setLoading(value);
export const toCollectionCard = (value: unknown, starred = false) => documentToCard(decodeDocument(value), starred);
export const formatDocumentTime = relativeDocumentTime;
