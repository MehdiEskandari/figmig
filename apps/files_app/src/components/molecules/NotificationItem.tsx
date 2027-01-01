import { Avatar, Button } from '@figmig/ui';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import { notificationSubtitle, type NotificationRowModel } from '../../features/menus/notification-model';
import { NotificationVerbIcon } from '../atoms/NotificationVerbIcon';

export function NotificationItem({ item }: { item: NotificationRowModel }) {
  const actions = item.actionable && item.unread;
  const subtitle = notificationSubtitle(item);
  const command = (action: 'open' | 'accept' | 'decline') => floatingMenuStore.getState().commands?.notification(action, item.id, item.link);
  return <div className={`notifications-item${item.unread ? ' is-unread' : ''}${actions ? ' has-actions' : ''}`} role="link" data-notification-id={item.id} data-notification-link={item.link}>
    <Button className="notifications-item-row" data-notification-click={item.id} onClick={() => command('open')}>
      <span className="notifications-item-avatar-wrap" aria-hidden="true">
        <Avatar {...item.avatar} className="notifications-item-avatar" fontSize="11px" />
        {item.request && <span className="notifications-item-avatar-badge" aria-hidden="true"><NotificationVerbIcon kind={item.kind} /></span>}
      </span>
      <div className="notifications-item-body">
        <div className="notifications-item-headrow"><span className="notifications-item-title">{item.sender}</span><span className="notifications-item-meta"><span className="notifications-item-time">{item.date || item.time}</span>{item.unread && <span className="notifications-item-dot" aria-hidden="true" />}</span></div>
        {subtitle && <div className="notifications-item-subtitle"><NotificationVerbIcon kind={item.kind} />{`${subtitle}${item.time ? ` · ${item.time}` : ''}`}</div>}
      </div>
    </Button>
    {actions && <div className="notifications-item-actions">
      <Button className="notifications-action-btn is-secondary" data-notification-decline={item.id} disabled={item.pending} onClick={() => command('decline')}>{item.kind === 'document_edit_requested' ? 'Deny' : 'Decline'}</Button>
      <Button className="notifications-action-btn is-primary" data-notification-accept={item.id} disabled={item.pending} onClick={() => command('accept')}>{item.kind === 'document_edit_requested' ? 'Approve' : 'Accept'}</Button>
    </div>}
  </div>;
}
