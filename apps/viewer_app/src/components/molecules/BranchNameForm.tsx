import { Button } from '@figmig/ui';
import { branchingStore as store } from '../../features/branching/store';
export function BranchNameForm({ mode, branchId, name, busy }: { mode: 'create' | 'rename'; branchId: string; name: string; busy: boolean }) {
  return <form className="branching-form" data-branching-create-form={mode === 'create' ? true : undefined} data-branching-rename-form={mode === 'rename' ? true : undefined} data-branching-id={mode === 'rename' ? branchId : undefined} aria-busy={busy}
    onSubmit={event => { event.preventDefault(); void store.getState().submitName(); }}>
    <label className="branching-field"><span>Branch name</span><input type="text" name="branch-name" maxLength={120} autoComplete="off" placeholder={mode === 'create' ? 'Branch name' : undefined} value={name} disabled={busy} onChange={event => store.getState().setName(event.target.value)} /></label>
    {mode === 'create' && <p className="branching-form-note">The branch starts as an exact replica of the main file. Changes stay isolated until you merge them.</p>}
    <div className="branching-actions">
      <Button className="branching-button" data-branching-dismiss={mode === 'create' ? true : undefined} data-branching-back-to-manager={mode === 'rename' ? true : undefined} onClick={() => mode === 'create' ? store.getState().close({ focusTrigger: true }) : store.getState().back()}>Cancel</Button>
      <Button className="branching-button branching-button--primary" type="submit" disabled={busy || !name.trim()}>{mode === 'create' ? 'Create branch' : 'Save'}</Button>
    </div>
  </form>;
}
