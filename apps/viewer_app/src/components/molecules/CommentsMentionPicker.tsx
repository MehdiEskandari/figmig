import type { CommentMention } from '../../features/comments/types';
export function CommentsMentionPicker({
  candidates,
  query,
  onChoose,
  onClose,
}: {
  candidates: readonly CommentMention[];
  query: string;
  onChoose: (email: string) => void;
  onClose: () => void;
}) {
  const items = candidates
    .slice(0, 12)
    .filter((item) =>
      `${item.name} ${item.email}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    );
  return (
    <div
      className="comment-compose-picker comment-compose-picker--mention"
      role="listbox"
      aria-label="Mention a collaborator"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          const buttons = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>('button'),
            ),
            index = buttons.indexOf(document.activeElement as HTMLButtonElement),
            next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
          buttons[next]?.focus();
        }
      }}
    >
      {items.length ? (
        items.map((item) => (
          <button
            key={item.id || item.email}
            type="button"
            role="option"
            data-comment-compose-insert={`${item.email} `}
            data-comment-compose-mention={item.email}
            data-comment-mention-search={`${item.name} ${item.email}`.toLowerCase()}
            aria-label={`Mention ${item.name || item.email}`}
            onClick={() => onChoose(item.email)}
          >
            <span>{(item.name || item.email).charAt(0).toUpperCase()}</span>
            <strong>{item.name || item.email}</strong>
            <small>{item.email}</small>
          </button>
        ))
      ) : (
        <div className="comment-compose-picker-empty">No collaborators available</div>
      )}
    </div>
  );
}
