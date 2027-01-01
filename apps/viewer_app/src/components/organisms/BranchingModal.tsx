import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, DialogSurface } from '@figmig/ui';
import { branchMutationPending, branchTabs, visibleBranches } from '../../features/branching/data';
import { branchingStore as store } from '../../features/branching/store';
import { BranchingIcon } from '../atoms/BranchingIcon';
import { BranchRow } from '../molecules/BranchRow';
import { BranchNameForm } from '../molecules/BranchNameForm';
import { BranchReview } from './BranchReview';
const visible = (element: HTMLElement | null | undefined): element is HTMLElement => !!element?.isConnected && !element.closest('[hidden], [inert]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
export function BranchingModal() {
  const state = useStore(store), root = useRef<HTMLDivElement>(null);
  const { view, snapshot, branchId, rowMenuId, menuIndex, focus, pending } = state;
  const open = view !== 'closed', form = view === 'create' || view === 'rename';
  const records = visibleBranches(snapshot.records, state.tab);
  const nameBusy = branchMutationPending(pending, view === 'rename' ? branchId : '');
  useLayoutEffect(() => {
    if (!focus.sequence) return;
    let target: HTMLElement | null | undefined;
    if (!open && focus.target === 'return') target = [document.getElementById('sidebar-title-menu-trigger'), document.querySelector<HTMLElement>('.viewer-canvas-focus-target[role="application"]')].find(visible);
    else if (open) {
      if (focus.target === 'name') target = root.current?.querySelector('input[name="branch-name"]');
      else if (focus.target === 'tab') target = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-branching-tab]') || []).find(element => element.dataset.branchingTab === focus.id);
      else if (focus.target === 'row-trigger') target = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-branching-action="more"]') || []).find(element => element.dataset.branchingId === focus.id);
      else if (focus.target === 'menu-item') target = root.current?.querySelector(`[data-branching-menu-index="${menuIndex}"]`);
      else if (focus.target === 'dialog') target = root.current?.querySelector('.branching-close');
    }
    if (visible(target)) { target.focus({ preventScroll: true }); if (focus.target === 'name' && view === 'rename' && target instanceof HTMLInputElement) target.select(); }
  }, [focus]);
  useLayoutEffect(() => {
    // A request can disable or remove the focused action. Keep subsequent
    // keyboard input inside this dialog while its background remains inert.
    if (open && root.current && !root.current.contains(document.activeElement)) {
      root.current.querySelector<HTMLElement>('.branching-close')?.focus({ preventScroll: true });
    }
  }, [open, pending, snapshot]);
  const dismiss = () => store.getState().close({ focusTrigger: true });
  const heading = <div className="branching-modal-header"><h2 id="branching-modal-title">{view === 'manage' ? 'Branches' : view === 'create' ? 'Create branch' : view === 'rename' ? 'Rename branch' : 'Review changes'}</h2><Button className="branching-close" data-branching-dismiss aria-label="Close" onClick={dismiss}><BranchingIcon name="close" /></Button></div>;
  return <div ref={root} className="branching-modal-root" id="branching-modal-root" data-editor-branching="react" hidden={!open}>
    {open && <><div className="branching-modal-backdrop" data-branching-dismiss onClick={dismiss} />
      <DialogSurface className={`branching-modal-shell${view !== 'manage' ? ' branching-modal-shell--form' : ''}${view === 'review' ? ' branching-modal-shell--review' : ''}`} aria-labelledby="branching-modal-title"
        initialFocus={form ? 'input[name="branch-name"]' : '.branching-close'} selectInitialInput={view === 'rename'} onDismiss={dismiss}
        onKeyDown={event => {
          const current = store.getState();
          if (event.key === 'Escape') {
            if (current.rowMenuId) { event.preventDefault(); current.closeRowMenu(true); }
            else if (current.view === 'rename' || current.view === 'review') { event.preventDefault(); current.back(); }
            return;
          }
          if (!current.rowMenuId || !(event.target instanceof Element) || !event.target.closest('.branching-row-menu')) return;
          if (event.key === 'Tab') { event.preventDefault(); current.closeRowMenu(true); return; }
          if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) { event.preventDefault(); current.navigateMenu(event.key); }
          else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.preventDefault();
        }}
        onClick={event => { if (event.target instanceof Element && !event.target.closest('.branching-row-menu, [data-branching-action="more"]')) store.getState().closeRowMenu(); }}>
        {view === 'manage' ? <><div>{heading}<div className="branching-tabs" role="tablist" aria-label="Branch status" onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); state.navigateTab(event.key); } }}>
          {branchTabs.map(tab => <Button key={tab} className="branching-tab" role="tab" aria-selected={state.tab === tab} tabIndex={state.tab === tab ? 0 : -1} data-branching-tab={tab} onClick={() => state.selectTab(tab)}>{tab.charAt(0).toUpperCase() + tab.slice(1)}</Button>)}
        </div></div>
          <div className="branching-modal-body" onScroll={() => store.getState().closeRowMenu()}>
            <div className="branching-main-row"><span className="branching-row-copy"><span className="branching-row-title">{snapshot.mainFileName}</span><span className="branching-row-meta">Main file</span></span><span className="branching-row-actions"><Button className="branching-button" data-branching-action="open-main" disabled={!snapshot.activeBranchId || pending.includes('open-main:')} onClick={() => { void state.run({ type: 'open-main' }); }}>Open</Button></span></div>
            {snapshot.loading ? <div className="branching-empty"><strong>Loading branches…</strong></div> : records.length ? records.map(record => <BranchRow key={record.id} record={record} current={snapshot.activeBranchId === record.id} menuOpen={rowMenuId === record.id} menuIndex={menuIndex} busy={snapshot.applying || branchMutationPending(pending, record.id)} />)
              : <div className="branching-empty"><strong>No branches here</strong><span>Create a branch to explore changes without editing the main file.</span></div>}
          </div>
          <div className="branching-modal-footer">{!snapshot.activeBranchId && <Button className="branching-button branching-button--primary" data-branching-action="create" onClick={() => state.open({ view: 'create' })}>Create branch</Button>}</div>
        </> : <>{heading}{form ? <BranchNameForm mode={view} branchId={branchId} name={state.name} busy={nameBusy || snapshot.applying} /> : <BranchReview snapshot={snapshot} branchId={branchId} operation={state.operation} pending={pending} />}</>}
      </DialogSurface></>}
  </div>;
}
