import type { CommentCard, CommentDraft, CommentsContext } from './types';
export interface CommentFilters {
  query: string;
  sort: 'date' | 'unread';
  resolved: boolean;
  mine: boolean;
  page: boolean;
}
export const initialCommentFilters = (): CommentFilters => ({
  query: '',
  sort: 'date',
  resolved: false,
  mine: false,
  page: false,
});
export const sameCommentsDocument = (a: CommentsContext | null, b: CommentsContext) =>
  !!a && a.scopeKey === b.scopeKey;
export const sameCommentsPage = (a: CommentsContext | null, b: CommentsContext) =>
  sameCommentsDocument(a, b) && a?.pageId === b.pageId && a.permissionKey === b.permissionKey;
export function visibleCommentCards(
  cards: readonly CommentCard[],
  filters: CommentFilters,
  pageId: string,
) {
  const query = filters.query.trim().toLocaleLowerCase();
  const matches = (fields: readonly string[]) =>
    !query || fields.some((field) => field.toLocaleLowerCase().includes(query));
  return cards
    .filter((card) => {
      if (!filters.resolved && card.resolved) return false;
      // Account filters must match one entry together; a mine-only reply cannot
      // combine with a different author's search hit or different page.
      if (card.filterPolicy === 'account' && card.searchEntries.length)
        return card.searchEntries.some(
          (entry) =>
            (filters.resolved || !entry.resolved) &&
            (!filters.mine || entry.mine) &&
            (!filters.page || !pageId || !entry.pageId || entry.pageId === pageId) &&
            matches(entry.fields),
        );
      return (
        (!filters.mine || card.mine) &&
        (!filters.page || !pageId || card.pageId === pageId) &&
        (card.searchEntries.length
          ? card.searchEntries.some((entry) => matches(entry.fields))
          : matches([card.searchText]))
      );
    })
    .sort((a, b) =>
      filters.sort === 'unread' && a.unread !== b.unread
        ? Number(b.unread) - Number(a.unread)
        : b.updatedAt - a.updatedAt,
    );
}
export function insertCommentDraftText(
  draft: CommentDraft,
  value: string,
  mention = false,
): Pick<CommentDraft, 'text' | 'selectionStart' | 'selectionEnd' | 'picker' | 'escapeArmed'> {
  const start = Math.max(0, Math.min(draft.selectionStart, draft.text.length)),
    end = Math.max(start, Math.min(draft.selectionEnd, draft.text.length));
  const prefix = draft.text.slice(0, start),
    match = mention ? prefix.match(/@[^\s@]*$/) : null,
    from = match ? start - match[0].length : start;
  const inserted = mention ? `@${value.replace(/^@/, '').trim()} ` : value,
    text = draft.text.slice(0, from) + inserted + draft.text.slice(end),
    caret = from + inserted.length;
  return { text, selectionStart: caret, selectionEnd: caret, picker: '', escapeArmed: false };
}
export function commentsMenuIndex(length: number, current: number, key: string) {
  if (!length) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return key === 'ArrowUp'
    ? current < 0
      ? length - 1
      : (current - 1 + length) % length
    : key === 'ArrowDown'
      ? (current + 1) % length
      : current;
}
