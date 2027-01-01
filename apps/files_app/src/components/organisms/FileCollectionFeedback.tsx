import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { documentCollectionStore } from '../../features/document-collection/controller';

export function FileCollectionFeedback({ previews = false }: { previews?: boolean }) {
  const state = useStore(documentCollectionStore);
  if (state.loading) return null;
  const message = state.error || state.moreError || state.warning;
  if (!message && state.nextOffset === null) return null;
  return <div className="file-collection-feedback" data-collection-feedback="" onClick={event => event.stopPropagation()}>
    {message && <span role={state.error || state.moreError ? 'alert' : 'status'}>{message}</span>}
    {message && <Button data-collection-retry="" disabled={state.loadingMore} onClick={() => void (state.moreError ? state.more() : state.load())}>Retry</Button>}
    {state.nextOffset !== null && !state.moreError && !state.error && <Button data-collection-more="" disabled={state.loadingMore} aria-busy={state.loadingMore} onClick={() => void state.more()}>
      {state.loadingMore ? 'Loading…' : previews ? 'Load more preview files' : 'Load more files'}
    </Button>}
  </div>;
}
