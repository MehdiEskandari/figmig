import type { KeyboardEvent } from 'react';
import { commentFormatKey, formatCommentDraft } from './formatting';
import { safeCommentLink } from '../../components/atoms/CommentsRichText';
export function formatCommentsTextarea(
  event: KeyboardEvent<HTMLTextAreaElement>,
  update: (text: string, start: number, end: number) => void,
) {
  const kind = commentFormatKey(event);
  if (!kind) return false;
  event.preventDefault();
  const input = event.currentTarget;
  let href = '';
  if (kind === 'link') {
    const selected = input.value.slice(input.selectionStart, input.selectionEnd) || 'link',
      raw = window.prompt(`URL for “${selected}”`, 'https://') || '';
    href = safeCommentLink(/^(?:https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`);
  }
  const next = formatCommentDraft(
    input.value,
    input.selectionStart,
    input.selectionEnd,
    kind,
    href,
  );
  if (next) {
    update(next.text, next.start, next.end);
    requestAnimationFrame(() => {
      if (input.isConnected && document.activeElement === input)
        input.setSelectionRange(next.start, next.end);
    });
  }
  return true;
}
