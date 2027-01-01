import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { projectCollectionStore } from '../../features/project-collection/controller';

export function ProjectCollectionFeedback({ archive = false }: { archive?: boolean }) {
  const state = useStore(projectCollectionStore);
  const error = archive ? state.archiveError : state.error;
  const loading = archive ? state.archiveLoading : state.loading;
  if (!error && !loading) return null;
  return <div className="file-collection-feedback" data-project-collection-feedback={archive ? 'archive' : 'active'} onClick={event => event.stopPropagation()}>
    {error ? <><span role="alert">{error}</span><Button disabled={loading} data-project-collection-retry={archive ? 'archive' : 'active'} onClick={() => void (archive ? state.archive() : state.refresh())}>Retry</Button></>
      : <span role="status">{archive ? 'Loading archived projects…' : 'Refreshing projects…'}</span>}
  </div>;
}
