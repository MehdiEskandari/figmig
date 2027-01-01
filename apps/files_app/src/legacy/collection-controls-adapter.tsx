import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { CollectionControls } from '../components/templates/CollectionControls';
import { collectionControlsStore, type CollectionControlsPresentation, type CollectionControlsCommands } from '../features/documents/collection-controls-store';

export function mountCollectionControls(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() => root.render(<CollectionControls />));
  container.dataset.renderer = 'react';
}
export function updateCollectionControls(model: Partial<CollectionControlsPresentation>) {
  flushSync(() => collectionControlsStore.getState().update(model));
}
export function connectCollectionControls(commands: CollectionControlsCommands) { collectionControlsStore.getState().connect(commands); }
export function getCollectionViewMode() { return collectionControlsStore.getState().viewMode; }
export function initializeCollectionViewMode(mode: unknown) { flushSync(() => collectionControlsStore.getState().initializeViewMode(mode)); }
export function selectCollectionViewMode(mode: unknown) {
  let changed = false;
  flushSync(() => { changed = collectionControlsStore.getState().selectViewMode(mode); });
  return changed;
}
export function hydrateCollectionViewMode(mode: unknown) {
  let changed = false;
  flushSync(() => { changed = collectionControlsStore.getState().hydrateViewMode(mode); });
  return changed;
}
