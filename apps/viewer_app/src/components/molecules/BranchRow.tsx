import { useLayoutEffect, useRef } from 'react';
import { Button } from '@figmig/ui';
import type { BranchSummary } from '../../features/branching/types';
import { branchRowActions } from '../../features/branching/data';
import { branchingStore as store } from '../../features/branching/store';
import { BranchingIcon } from '../atoms/BranchingIcon';
interface Props { record: BranchSummary; current: boolean; menuOpen: boolean; menuIndex: number; busy: boolean }
export function BranchRow({ record, current, menuOpen, menuIndex, busy }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current; if (!menuOpen || !element) return;
    const position = () => {
      element.style.transform = '';
      const box = element.getBoundingClientRect(), body = element.closest('.branching-modal-body')?.getBoundingClientRect();
      if (!body) return;
      const bottom = Math.min(innerHeight - 8, body.bottom), top = Math.max(8, body.top);
      const offset = box.bottom > bottom ? Math.max(top - box.top, bottom - box.bottom) : box.top < top ? top - box.top : 0;
      if (offset) element.style.transform = `translateY(${offset}px)`;
    };
    position(); window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [menuOpen]);
  const action = (type: 'open' | 'archive' | 'restore' | 'copy-link') => { void store.getState().run({ type, branchId: record.id }); };
  const archived = record.status !== 'active';
  return <div className="branching-row" data-branching-row-id={record.id}>
    <span className="branching-row-copy"><span className="branching-row-title">{record.name}{current ? ' · Current' : ''}</span><span className="branching-row-meta">{record.displayMeta}</span></span>
    <span className="branching-row-actions">
      {archived ? record.status === 'archived' && <Button className="branching-button" data-branching-action="restore" data-branching-id={record.id} disabled={busy} onClick={() => action('restore')}>Restore</Button> : <>
        <Button className="branching-button" data-branching-action="review" data-branching-id={record.id} onClick={() => store.getState().open({ view: 'review', branchId: record.id })}>Review</Button>
        <Button className="branching-button" data-branching-action="open" data-branching-id={record.id} disabled={current || busy} onClick={() => action('open')}>Open</Button>
      </>}
      <Button className="branching-icon-button" aria-label={`More options for ${record.name}`} aria-haspopup="menu" aria-expanded={menuOpen} data-branching-action="more" data-branching-id={record.id} onClick={() => store.getState().toggleRowMenu(record.id)}><BranchingIcon name="more" /></Button>
    </span>
    {menuOpen && <div ref={menu} className="branching-row-menu" role="menu" aria-label="Branch actions">
      {branchRowActions(record).map((item, index) => <Button key={item} role="menuitem" data-branching-action={item} data-branching-id={record.id} data-branching-menu-index={index} tabIndex={menuIndex === index ? 0 : -1} disabled={busy && item !== 'copy-link'}
        onFocus={() => store.getState().focusMenuItem(index)} onClick={() => item === 'rename' ? store.getState().open({ view: 'rename', branchId: record.id }) : action(item)}>
        {item === 'copy-link' ? 'Copy link' : item === 'rename' ? 'Rename' : 'Archive'}
      </Button>)}
    </div>}
  </div>;
}
