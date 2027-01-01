import { useStore } from 'zustand';
import { Input } from '@figmig/ui';
import { collectionControlsStore } from '../../features/documents/collection-controls-store';
import { CollectionControlIcon } from '../atoms/CollectionControlIcon';

export function CollectionViewToggle() {
  const viewMode = useStore(collectionControlsStore, (s) => s.viewMode);
  return <form className="view-toggle" aria-label="View mode" onSubmit={(event) => event.preventDefault()}>
    <fieldset className="view-toggle-fieldset" role="radiogroup" aria-label="View mode">
      <legend className="visually-hidden">View mode</legend>
      {(['grid', 'list'] as const).map((mode) => <div key={mode} className="view-option">
        <Input className="view-radio" id={`files-view-${mode}`} name="files-view-mode" type="radio" value={mode} data-view-mode={mode} checked={viewMode === mode}
          onClick={() => { if (collectionControlsStore.getState().viewMode === mode) collectionControlsStore.getState().commands?.selectView(mode); }}
          onChange={() => collectionControlsStore.getState().commands?.selectView(mode)} />
        <span className="view-option-visual" aria-hidden="true"><CollectionControlIcon name={mode} /></span>
        <label className="visually-hidden" htmlFor={`files-view-${mode}`}>Show as {mode}</label>
      </div>)}
    </fieldset>
  </form>;
}
