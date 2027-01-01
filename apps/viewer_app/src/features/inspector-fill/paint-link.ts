import type { StoreApi } from 'zustand/vanilla';
import type { PaintEditorState } from '../paint-editor/store';
import type { PaintEditorEntrance } from '../paint-editor/engine-router';
import type { InspectorPaintTarget } from './presentation-types';

export interface InspectorFillPaintUi {
  readonly editor: InspectorPaintTarget | null;
  readonly libraryCollection: 'fills' | 'strokes' | null;
}
const CLOSED: InspectorFillPaintUi = Object.freeze({ editor: null, libraryCollection: null });

/** Derive presentation from the shared picker, never mirror its open state into
 * Fill. The remembered key is only a publication edge: every read revalidates
 * the actual captured route, and unrelated picker UI updates cannot fan out to
 * native section/catalog projection. The entrance (not the selected tab) owns
 * which Inspector trigger is expanded. */
export function createInspectorFillPaintLink({ store, readEntrance, available, publish }: {
  store: StoreApi<PaintEditorState>;
  readEntrance(token: string): PaintEditorEntrance | null;
  available(): boolean;
  publish(): void;
}) {
  function read(): InspectorFillPaintUi {
    if (!available()) return CLOSED;
    const state = store.getState(), token = state.editorToken, snapshot = state.snapshot;
    if (!token || !snapshot || !['fills', 'strokes'].includes(snapshot.target.collection)) return CLOSED;
    const entrance = readEntrance(token), latest = store.getState();
    if (!entrance || latest.editorToken !== token || latest.snapshot !== snapshot
      || !['fills', 'strokes'].includes(entrance.collection)
      || snapshot.target.collection !== entrance.collection
      || snapshot.target.sourceIndex !== entrance.sourceIndex) return CLOSED;
    const collection = entrance.collection as 'fills' | 'strokes';
    return entrance.entrance === 'apply-style'
      ? Object.freeze({ editor: null, libraryCollection: collection })
      : Object.freeze({ editor: Object.freeze({ collection, sourceIndex: entrance.sourceIndex }), libraryCollection: null });
  }
  let lastKey = '', publicationRevision = 0;
  const unsubscribe = store.subscribe(() => {
    const revision = ++publicationRevision;
    const view = read(), token = store.getState().editorToken;
    // A native scope check may synchronously install a newer route. Its nested
    // notification owns publication; the outgoing callback cannot overwrite it.
    if (revision !== publicationRevision) return;
    const key = view.editor ? `${token}:row:${view.editor.collection}:${view.editor.sourceIndex}`
      : view.libraryCollection ? `${token}:library:${view.libraryCollection}` : '';
    if (key === lastKey) return;
    lastKey = key;
    publish();
  });
  return Object.freeze({ read, dispose: unsubscribe });
}
