import { useStore } from 'zustand';
import { Button } from '@figmig/ui';
import { collectionControlsStore } from '../../features/documents/collection-controls-store';

const filesTabs = [ ['recently-viewed', 'Recently viewed'], ['shared-files', 'Shared files'], ['shared-projects', 'Shared projects'] ] as const;
const trashTabs = [ ['files', 'Files'], ['projects', 'Projects'] ] as const;

export function CollectionTabs() {
  const route = useStore(collectionControlsStore, (s) => s.route);
  const filesTab = useStore(collectionControlsStore, (s) => s.filesTab);
  const trashTab = useStore(collectionControlsStore, (s) => s.trashTab);
  return <div data-page-tabs-slot="" hidden={route !== 'recents' && route !== 'trash'}>
    <div className="page-tabs" role="tablist" aria-label="File views" data-recents-tabs="" hidden={route !== 'recents'}>
      {filesTabs.map(([id, label]) => {
        const selected = route === 'recents' && filesTab === id;
        return <Button key={id} className={`tab-chip${selected ? ' is-active' : ''}`} role="tab" aria-selected={selected} data-files-tab={id} data-tab-label={label}
          onClick={(event) => { event.stopPropagation(); collectionControlsStore.getState().commands?.selectFilesTab(id); }}><span>{label}</span></Button>;
      })}
    </div>
    <div className="page-tabs" role="tablist" aria-label="Trash views" data-trash-tabs="" hidden={route !== 'trash'}>
      {trashTabs.map(([id, label]) => {
        const selected = route === 'trash' && trashTab === id;
        return <Button key={id} className={`tab-chip${selected ? ' is-active' : ''}`} role="tab" aria-selected={selected} tabIndex={selected ? 0 : -1} data-trash-tab={id} data-tab-label={label}
          onClick={(event) => { event.stopPropagation(); collectionControlsStore.getState().commands?.selectTrashTab(id); }}><span>{label}</span></Button>;
      })}
    </div>
  </div>;
}
