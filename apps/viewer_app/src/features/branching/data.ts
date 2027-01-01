import type { BranchingSnapshot, BranchSummary, BranchTab } from './types';
export const branchTabs = ['active', 'archived', 'yours'] as const;
export function visibleBranches(records: readonly BranchSummary[], tab: BranchTab) {
  // Preserve the native Yours tab. Creator display text is not an identity
  // contract, so the migration must not invent an ownership filter.
  return records.filter(record => tab === 'yours' || (tab === 'archived' ? record.status !== 'active' : record.status === 'active'));
}
export function branchRowActions(record?: BranchSummary) {
  return !record ? [] : record.status === 'active' ? ['copy-link', 'rename', 'archive'] as const : ['rename'] as const;
}
const mutationTypes = new Set(['create', 'rename', 'open', 'open-main', 'archive', 'restore', 'merge', 'update-from-main', 'request-review']);
export function branchMutationPending(pending: readonly string[], branchId = '') {
  return pending.some(key => {
    const separator = key.indexOf(':'), type = key.slice(0, separator), id = key.slice(separator + 1);
    return mutationTypes.has(type) && (!id || !branchId || id === branchId);
  });
}
export function unresolvedBranchConflicts(snapshot: BranchingSnapshot) {
  const review = snapshot.review, record = snapshot.records.find(record => record.id === review?.branchId);
  return record?.serverOwned ? review?.changes.filter(change => change.conflict && !change.choice).length || 0 : review?.localConflicts.length || 0;
}
export function canRequestBranchReview(snapshot: BranchingSnapshot) {
  const review = snapshot.review, record = snapshot.records.find(record => record.id === review?.branchId);
  return !!record?.serverOwned && record.status === 'active' && record.reviewStatus === 'draft' && !!review?.reviewersLoaded
    && !review.reviewersLoading && !review.reviewersError && !review.reviewRequestBusy && review.reviewers.some(reviewer => reviewer.selected);
}
