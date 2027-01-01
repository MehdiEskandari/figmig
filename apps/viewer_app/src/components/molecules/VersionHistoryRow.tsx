import { Button } from '@figmig/ui';
import type { VersionHistoryEntry } from '../../features/version-history/types';
import { VersionHistoryIcon } from '../atoms/VersionHistoryIcon';
interface Props { entry: VersionHistoryEntry; selected: boolean; menuOpen: boolean; onSelect(keyboard?: boolean): void; onMore(): void }
export function VersionHistoryRow({ entry, selected, menuOpen, onSelect, onMore }: Props) {
  return <div className={`version-history-row${selected ? ' is-selected' : ''}`} role="listitem" data-version-history-entry-id={entry.id} data-version-history-entry-kind={entry.kind}>
    <div className="version-history-row-main" role="button" tabIndex={0} data-version-history-select={entry.id} aria-pressed={selected}
      onClick={() => onSelect()} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(true); } }}>
      <span className="version-history-row-copy">
        <span className="version-history-row-title">{entry.displayTitle}</span>
        {entry.displayMeta && <span className="version-history-row-meta"><span className="version-history-avatar" aria-hidden="true">M</span>{entry.displayMeta}</span>}
      </span>
    </div>
    {entry.kind !== 'current' && <Button className="version-history-row-more" aria-label="More options" data-version-history-row-menu={entry.id} aria-haspopup="menu" aria-expanded={menuOpen} aria-controls="version-history-row-menu" onClick={onMore}><VersionHistoryIcon name="more" /></Button>}
  </div>;
}
