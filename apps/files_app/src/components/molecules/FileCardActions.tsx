import { useStore } from 'zustand';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import { Icon, IconButton } from '@figmig/ui';

export function FileCardActions({ id, starred, list, project = false, onMenu }: { id: string; starred: boolean; list: boolean; project?: boolean; onMenu?(anchor: HTMLElement): void }) {
  const busy = useStore(fileMetadataStore, state => state.statuses[id]?.busy || false);
  const starLabel = starred ? 'Remove from sidebar' : 'Add to sidebar';
  return <div className={project ? 'project-detail-file-overlay' : list ? 'file-list-actions' : 'file-card-overlay'}>
    <IconButton className={`file-star-button${starred ? ' is-active' : ''}`} data-card-star={id} label={starLabel} aria-disabled={busy} onClick={event => { event.stopPropagation(); void fileMetadataStore.getState().execute('star', id); }}>
      <Icon>
        <path d="M8.952 2.695a1 1 0 0 0-1.904 0l-.9 2.805H3.244a1 1 0 0 0-.58 1.815l2.33 1.655-.938 2.701a1 1 0 0 0 1.516 1.148L8 11.13l2.428 1.691a1 1 0 0 0 1.516-1.148l-.937-2.701 2.328-1.656a1 1 0 0 0-.58-1.815H9.852z"
          fill={starred ? 'currentColor' : 'none'} stroke={starred ? undefined : 'currentColor'}
          strokeWidth={starred ? undefined : '1.1'} strokeLinejoin="round" />
      </Icon>
    </IconButton>
    {!project && <IconButton className="file-more-button" data-card-menu={id} label="More actions" onClick={event => { event.stopPropagation(); onMenu?.(event.currentTarget); }}>
      <Icon>
        <circle cx="3.5" cy="8" r="1.1" fill="currentColor" />
        <circle cx="8" cy="8" r="1.1" fill="currentColor" />
        <circle cx="12.5" cy="8" r="1.1" fill="currentColor" />
      </Icon>
    </IconButton>}
  </div>;
}
