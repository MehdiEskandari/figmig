import { Button } from '@figmig/ui';
import type { BranchingSnapshot, BranchReviewOperation } from '../../features/branching/types';
import { branchMutationPending, canRequestBranchReview, unresolvedBranchConflicts } from '../../features/branching/data';
import { branchingStore as store } from '../../features/branching/store';
export function BranchReview({ snapshot, branchId, operation, pending }: { snapshot: BranchingSnapshot; branchId: string; operation: BranchReviewOperation; pending: readonly string[] }) {
  const record = snapshot.records.find(item => item.id === branchId), review = snapshot.review;
  const update = !!record?.serverOwned && operation === 'update', changed = review?.changedCount || 0;
  const requesting = !!review?.reviewRequestBusy || pending.includes(`request-review:${branchId}`);
  const saving = snapshot.applying || branchMutationPending(pending, branchId);
  const candidates = review?.reviewers || [], conflicts = review?.localConflicts || [];
  const action = (type: 'request-review' | 'retry-reviewers' | 'merge' | 'update-from-main') => { void store.getState().run({ type, branchId }); };
  return <div className="branching-review">
    <div className="branching-review-title"><strong>{record?.name || 'Branch'}</strong><span>{changed} changed {changed === 1 ? 'item' : 'items'}{record?.serverOwned ? ` · ${(record.reviewStatus || 'draft').replaceAll('_', ' ')}` : ''}</span></div>
    {record?.serverOwned ? !review?.ready ? <div className="branching-review-ready"><strong>Loading changes…</strong><span>Comparing the branch with its main-file base.</span></div>
      : review.changes.length ? <div className="branching-review-change-list">{review.changes.map(change => <div key={change.pageId} className={`branching-review-change${change.conflict ? ' is-conflict' : ''}`}>
        <span className="branching-review-change-copy"><strong>{change.pageId}</strong><span>{change.kind}{change.conflict ? ' · Conflict' : ''}</span></span>
        {change.conflict ? <span className="branching-conflict-choices" role="radiogroup" aria-label={`Resolve ${change.pageId}`}>
          {(['main', 'branch'] as const).map(choice => <Button key={choice} role="radio" aria-checked={change.choice === choice} tabIndex={change.choice === choice || !change.choice && choice === 'main' ? 0 : -1} disabled={saving}
            data-branching-conflict-page={change.pageId} data-branching-conflict-choice={choice}
            onClick={() => { void store.getState().run({ type: 'set-conflict-choice', branchId, pageId: change.pageId, choice }); }}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault(); const next = event.key === 'Home' ? 'main' : event.key === 'End' ? 'branch' : choice === 'main' ? 'branch' : 'main';
              void store.getState().run({ type: 'set-conflict-choice', branchId, pageId: change.pageId, choice: next });
              event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-branching-conflict-choice="${next}"]`)?.focus();
            }}>{choice === 'main' ? 'Main' : 'Branch'}</Button>)}
        </span> : <span className="branching-review-change-state">Ready</span>}
      </div>)}</div> : <div className="branching-review-ready"><strong>No branch changes</strong><span>The branch already matches its merge base.</span></div>
      : conflicts.length ? <div className="branching-review-conflicts"><strong>{conflicts.length} conflict{conflicts.length === 1 ? '' : 's'} found</strong><span>Main and this branch changed the same {conflicts.length === 1 ? 'item' : 'items'}.</span><ul>{conflicts.slice(0, 8).map(item => <li key={`${item.collectionName}:${item.key}`}>{item.collectionName} · {item.key}</li>)}</ul></div>
        : <div className="branching-review-ready"><strong>Ready to merge</strong><span>No overlapping main-file changes were found.</span></div>}
    {record?.serverOwned && !update && <section className="branching-reviewers" aria-labelledby="branching-reviewers-title">
      <div className="branching-reviewers-heading"><strong id="branching-reviewers-title">Reviewers</strong><span>{candidates.filter(item => item.selected).length} selected</span></div>
      {review?.reviewersLoading || !review?.reviewersLoaded && !review?.reviewersError ? <div className="branching-reviewer-empty">Loading eligible collaborators…</div>
        : review?.reviewersError ? <div className="branching-reviewer-empty"><span>Reviewer list unavailable.</span><Button className="branching-button" data-branching-action="retry-reviewers" data-branching-id={branchId} disabled={pending.includes(`retry-reviewers:${branchId}`)} onClick={() => action('retry-reviewers')}>Retry</Button></div>
          : !candidates.length ? <div className="branching-reviewer-empty">No other workspace or document collaborators can review this branch.</div>
            : <div className="branching-reviewer-list">{candidates.map(candidate => <label key={candidate.id} className="branching-reviewer-row">
              <input type="checkbox" data-branching-reviewer-id={candidate.id} checked={candidate.selected} disabled={record.reviewStatus !== 'draft' || requesting || saving} onChange={event => { void store.getState().run({ type: 'set-reviewer', branchId, reviewerId: candidate.id, selected: event.target.checked }); }} />
              <span className="branching-reviewer-avatar" aria-hidden="true">{candidate.displayName.charAt(0).toUpperCase()}</span>
              <span className="branching-reviewer-copy"><strong>{candidate.displayName}</strong><span>{[candidate.email, candidate.role.replaceAll('_', ' ')].filter(Boolean).join(' · ')}</span></span>
            </label>)}</div>}
    </section>}
    <p className="branching-form-note">{update ? 'Applying updates creates “Before update” and “Updated from main” checkpoints in this branch.' : 'Merging applies every branch change, archives and locks the branch, and adds “Before merge” plus merge checkpoints to main.'}</p>
    <div className="branching-actions">
      {record?.serverOwned && !update && record.reviewStatus === 'draft' && <Button className="branching-button" data-branching-action="request-review" data-branching-id={branchId} disabled={saving || requesting || !canRequestBranchReview(snapshot)} onClick={() => action('request-review')}>{requesting ? 'Requesting…' : 'Request review'}</Button>}
      <Button className="branching-button" data-branching-back-to-manager onClick={() => store.getState().back()}>Back</Button>
      <Button className="branching-button branching-button--primary" data-branching-action={update ? 'update-from-main' : 'merge'} data-branching-id={branchId} disabled={saving || !review?.ready || !!unresolvedBranchConflicts(snapshot)} onClick={() => action(update ? 'update-from-main' : 'merge')}>{update ? 'Apply changes' : 'Merge branch'}</Button>
    </div>
  </div>;
}
