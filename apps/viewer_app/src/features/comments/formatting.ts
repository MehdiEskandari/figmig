export type CommentFormat = 'bold' | 'italic' | 'strike' | 'bullet' | 'ordered' | 'link';
export function commentFormatKey(event: {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): CommentFormat | null {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (!event.shiftKey) return ({ b: 'bold', i: 'italic', k: 'link' } as const)[key as 'b'] || null;
  if (key === 'x') return 'strike';
  if (event.code === 'Digit7' || key === '7' || key === '&') return 'ordered';
  if (event.code === 'Digit8' || key === '8') return 'bullet';
  return null;
}
export function formatCommentDraft(
  text: string,
  start: number,
  end: number,
  kind: CommentFormat,
  href = '',
) {
  start = Math.max(0, Math.min(start, text.length));
  end = Math.max(start, Math.min(end, text.length));
  if (kind === 'bullet' || kind === 'ordered') {
    const from = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1,
      next = text.indexOf('\n', end),
      to = next === -1 ? text.length : next,
      lines = text.slice(from, to).split('\n'),
      meaningful = lines.filter((line) => line.trim()),
      matcher = kind === 'ordered' ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/,
      remove = meaningful.length > 0 && meaningful.every((line) => matcher.test(line));
    let ordinal = 1;
    const replacement = lines
      .map((line) => {
        if (!line.trim()) return line;
        const stripped = line.replace(/^\s*(?:\d+\.|[-*])\s+/, '');
        return remove
          ? stripped
          : kind === 'ordered'
            ? `${ordinal++}. ${stripped}`
            : `- ${stripped}`;
      })
      .join('\n');
    return {
      text: text.slice(0, from) + replacement + text.slice(to),
      start: from,
      end: from + replacement.length,
    };
  }
  const selected =
      text.slice(start, end) ||
      { bold: 'bold', italic: 'italicized', strike: 'strikethrough', link: 'link' }[kind],
    before = kind === 'bold' ? '**' : kind === 'italic' ? '*' : kind === 'strike' ? '~' : '[',
    after = kind === 'link' ? `](${href})` : before;
  if (kind === 'link' && !href) return null;
  return {
    text: text.slice(0, start) + before + selected + after + text.slice(end),
    start: start + before.length,
    end: start + before.length + selected.length,
  };
}
