import { useStore } from 'zustand';
import { fileMetadataStore } from '../../features/file-metadata/controller';
import { Icon, IconButton } from '@figmig/ui';

export function FileTags({ id, tags = [], onFilter }: { id: string; tags?: readonly string[]; onFilter?(tag: string): void }) {
  const busy = useStore(fileMetadataStore, state => state.statuses[id]?.busy || false);
  if (tags.length === 0) return null;
  return <div className="file-card-tags" data-card-tags-for={id}>
    {tags.map((tag, index) => <span key={`${tag}:${index}`} className="file-card-tag" data-card-tag={tag} onClick={onFilter ? event => { event.stopPropagation(); onFilter(tag); } : undefined}>
      <span className="file-card-tag-label">{tag}</span>
      <IconButton className="file-card-tag-remove" data-card-tag-remove={tag} data-card-id={id}
        aria-disabled={busy} label={`Remove tag ${tag}`} title="Remove tag" onClick={event => { event.stopPropagation(); void fileMetadataStore.getState().execute('tag-remove', id, tag); }}>
        <Icon viewBox="0 0 10 10" width="8" height="8">
          <path d="M2 2 L8 8 M8 2 L2 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </Icon>
      </IconButton>
    </span>)}
  </div>;
}
