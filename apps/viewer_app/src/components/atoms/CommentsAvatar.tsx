import type { CommentAuthor } from '../../features/comments/types';
export function CommentsAvatar({
  author,
  className = 'viewer-comment-avatar',
}: {
  author: CommentAuthor;
  className?: string;
}) {
  return author.avatarUrl ? (
    <span className={className}>
      <img src={author.avatarUrl} alt="" />
    </span>
  ) : (
    <span className={className} aria-hidden="true">
      {author.name.charAt(0).toUpperCase()}
    </span>
  );
}
