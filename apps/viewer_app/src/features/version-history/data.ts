import type { VersionHistoryAction, VersionHistoryEntry } from './types';
export const versionHistoryActions: readonly { id: VersionHistoryAction; label: string }[] = [
  { id: 'name', label: 'Name this version' },
  { id: 'restore', label: 'Restore this version' },
  { id: 'duplicate', label: 'Duplicate' },
  { id: 'delete', label: 'Delete version info' },
  { id: 'copy-link', label: 'Copy link' },
];
export const versionHistoryFilters = [
  { id: 'all', label: 'All' }, { id: 'yours', label: 'Only yours' }, { id: 'autosaves', label: 'Show autosave versions' },
] as const;
export function historyActionEnabled(action: VersionHistoryAction, entry: VersionHistoryEntry | undefined) {
  return !!entry && (action !== 'delete' || entry.kind === 'named' && !entry.serverOwned);
}
