import type { AvatarProps } from '@figmig/ui';

export interface NotificationRowModel {
  id: string; link: string; kind: string; body: string; title: string; documentName: string;
  sender: string; time: string; date: string; unread: boolean; request: boolean; actionable: boolean; pending?: boolean; avatar: AvatarProps;
}
export interface NotificationsMenuModel {
  type: 'notifications'; source: string; sourceLabel: string; sources: readonly { id: string; label: string }[];
  tab: 'all' | 'requests' | 'unread'; unreadCount: number; requestCount: number;
  rows: readonly NotificationRowModel[]; loading: boolean; error: boolean; hasMore: boolean; loadingMore: boolean;
}

// Text stays unescaped here: React owns encoding at the text-node boundary.
export function notificationSubtitle(n: Pick<NotificationRowModel, 'kind' | 'body' | 'title' | 'documentName'>): string {
  const doc = n.documentName ? ` · ${n.documentName}` : '';
  switch (n.kind) {
    case 'document_shared': return `Invited you${doc}`;
    case 'document_edit_requested': return `Requested to edit${doc}`;
    case 'document_edit_request_approved': return `${n.body || 'Edit request approved'}${doc}`;
    case 'document_edit_request_denied': return `${n.body || 'Edit request declined'}${doc}`;
    case 'document_renamed': return `Renamed${doc}`;
    case 'comment_reply': case 'comment.reply': return n.body || `Replied to a comment${doc}`;
    case 'comment.mention': case 'comment_mention': return n.body || `Mentioned you${doc}`;
    case 'workspace_member_added': return n.body || 'Added you to a workspace';
    case 'seat_request_approved': return n.body || 'Seat request approved';
    case 'seat_request_denied': return n.body || 'Seat request declined';
    default: return n.body || n.title || n.documentName || 'New notification';
  }
}
