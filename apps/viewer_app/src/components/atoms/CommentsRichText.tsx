import { Fragment, type ReactNode } from 'react';
export function safeCommentLink(value: string) {
  if (!/^(?:https?:\/\/|mailto:)/i.test(value.trim())) return '';
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? value.trim() : '';
  } catch {
    return '';
  }
}
function inline(text: string, stage = 0): ReactNode[] {
  const rules = [
    /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/gi,
    /\*\*([^*\n]+)\*\*/g,
    /(^|[^*])\*([^*\n]+)\*/g,
    /~([^~\n]+)~/g,
    /@([\w.+\-]+@[\w.\-]+\.[\w.\-]+)/g,
  ];
  if (stage >= rules.length) return [text];
  const rule = rules[stage]!,
    out: ReactNode[] = [];
  let start = 0,
    match: RegExpExecArray | null;
  while ((match = rule.exec(text))) {
    out.push(...inline(text.slice(start, match.index), stage + 1));
    const key = `${stage}:${match.index}`;
    if (stage === 0) {
      const href = safeCommentLink(match[2]!);
      out.push(
        href ? (
          <a
            key={key}
            className="comment-rich-text__link"
            href={href}
            target="_blank"
            rel="noopener noreferrer"
          >
            {match[1]}
          </a>
        ) : (
          match[0]
        ),
      );
    } else if (stage === 1) out.push(<strong key={key}>{inline(match[1]!, stage + 1)}</strong>);
    else if (stage === 2) {
      out.push(...inline(match[1]!, stage + 1));
      out.push(<em key={key}>{inline(match[2]!, stage + 1)}</em>);
    } else if (stage === 3) out.push(<s key={key}>{inline(match[1]!, stage + 1)}</s>);
    else
      out.push(
        <span key={key} className="viewer-comment-mention">
          @{match[1]}
        </span>,
      );
    start = match.index + match[0].length;
  }
  out.push(...inline(text.slice(start), stage + 1));
  return out;
}
export function CommentsMentions({ text }: { text: string }) {
  return <>{inline(text, 4)}</>;
}
export function CommentsRichText({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n'),
    blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!,
      ordered = /^\s*\d+\.\s+(.*)$/.test(line),
      bullet = /^\s*[-*]\s+(.*)$/.test(line),
      key = i;
    if (ordered || bullet) {
      const rule = ordered ? /^\s*\d+\.\s+(.*)$/ : /^\s*[-*]\s+(.*)$/,
        items: ReactNode[] = [];
      while (i < lines.length) {
        const match = lines[i]!.match(rule);
        if (!match) break;
        items.push(<li key={i++}>{inline(match[1]!)}</li>);
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag className="comment-rich-text__list" key={key}>
          {items}
        </Tag>,
      );
    } else {
      blocks.push(
        <div className="comment-rich-text__line" key={key}>
          {line ? inline(line) : <br />}
        </div>,
      );
      i++;
    }
  }
  return (
    <div className="comment-rich-text">
      {blocks.map((block, i) => (
        <Fragment key={i}>{block}</Fragment>
      ))}
    </div>
  );
}
