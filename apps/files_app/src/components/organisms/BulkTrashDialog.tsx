import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { bulkActionsStore } from '../../features/selection/bulk-actions-store';
import { BulkActionIcon } from '../atoms/BulkActionIcon';

export function BulkTrashDialog({ dismiss, confirm }: { dismiss(): void; confirm(): void }) {
  const model = useStore(bulkActionsStore, state => state.confirmation);
  if (!model) return null;
  const count = model.ids.length; const noun = count === 1 ? 'file' : 'files';
  return <div className="files-bulk-confirm-layer" role="presentation" data-renderer="react" onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <DialogSurface className="files-bulk-confirm-modal" aria-labelledby="files-bulk-trash-title" aria-describedby="files-bulk-trash-copy" initialFocus="[data-bulk-trash-confirm]" onDismiss={dismiss}>
      <header className="files-bulk-confirm-head"><h2 id="files-bulk-trash-title">{`Move ${noun} to trash`}</h2><Button className="files-bulk-confirm-close" aria-label="Close" data-bulk-trash-cancel="" onClick={dismiss}><BulkActionIcon kind="close" /></Button></header>
      <div className="files-bulk-confirm-body" id="files-bulk-trash-copy"><p>You&apos;re about to move {count === 1 ? <>the file <strong>{model.singleTitle || 'this file'}</strong></> : <strong>{`${count} files`}</strong>} to trash.</p><p>{`You can always restore ${count === 1 ? 'it' : 'them'} later from the `}<strong>Trash</strong> section.</p></div>
      <div className="files-bulk-confirm-actions"><Button className="files-bulk-confirm-button files-bulk-confirm-button--secondary" data-bulk-trash-cancel="" onClick={dismiss}>Cancel</Button><Button className="files-bulk-confirm-button files-bulk-confirm-button--primary" data-bulk-trash-confirm="" onClick={confirm}>{`Move ${noun} to trash`}</Button></div>
    </DialogSurface>
  </div>;
}
