import { Component, createRef } from 'react';
import { Button } from '@figmig/ui';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import type { NotificationsMenuModel, NotificationRowModel } from '../../features/menus/notification-model';
import { NotificationItem } from '../molecules/NotificationItem';

type Props = { model: NotificationsMenuModel };
type ReadingPosition = { scrollTop: number; anchorId?: string; offset: number; focused: HTMLElement | null; focusedId?: string } | null;

// Capture before React changes the DOM; a post-commit effect is too late to
// measure a row's old offset when realtime prepends a notification above it.
export class NotificationFeed extends Component<Props, Record<string, never>, ReadingPosition> {
  private body = createRef<HTMLDivElement>();
  override getSnapshotBeforeUpdate(previous: Props): ReadingPosition {
    const body = this.body.current;
    if (!body || previous.model.source !== this.props.model.source || previous.model.tab !== this.props.model.tab) return null;
    const top = body.getBoundingClientRect().top;
    const anchor = body.scrollTop > 0 ? [...body.querySelectorAll<HTMLElement>('[data-notification-id]')].find((row) => row.getBoundingClientRect().bottom > top) : undefined;
    const focused = body.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
    const focusedId = focused?.closest<HTMLElement>('[data-notification-id]')?.dataset.notificationId;
    return { focused, focusedId, scrollTop: body.scrollTop, anchorId: anchor?.dataset.notificationId, offset: anchor ? anchor.getBoundingClientRect().top - top : 0 };
  }
  override componentDidUpdate(_previous: Props, _state: Record<string, never>, snapshot: ReadingPosition) {
    const body = this.body.current;
    if (!body) return;
    body.scrollTop = snapshot?.scrollTop || 0;
    const anchor = snapshot?.anchorId && [...body.querySelectorAll<HTMLElement>('[data-notification-id]')].find((row) => row.dataset.notificationId === snapshot.anchorId);
    if (anchor && snapshot) body.scrollTop += anchor.getBoundingClientRect().top - body.getBoundingClientRect().top - snapshot.offset;
    // Native disabled buttons lose focus before the request settles. Transfer
    // it while this snapshot still identifies the row, so a later move from
    // Pending to Done can preserve it through that section's remount too.
    if (snapshot?.focused && (!snapshot.focused.isConnected || snapshot.focused.matches('[data-notification-accept]:disabled, [data-notification-decline]:disabled'))) {
      const row = [...body.querySelectorAll<HTMLElement>('[data-notification-id]')].find((item) => item.dataset.notificationId === snapshot.focusedId);
      const next = row?.querySelector<HTMLElement>('[data-notification-click]') || body.parentElement?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      next?.focus({ preventScroll: true });
    }
  }
  override render() {
    const { model } = this.props;
    const command = (action: 'retry' | 'more') => floatingMenuStore.getState().commands?.notification(action);
    const error = model.error && <div className="notifications-load-error" role="status">Couldn't load notifications. <Button className="notifications-load-more-button" data-notification-retry="" onClick={() => command('retry')}>Try again</Button></div>;
    const more = model.hasMore && <div className="notifications-load-more"><Button className="notifications-load-more-button" data-notification-load-more="" disabled={model.loadingMore} onClick={() => command('more')}>{model.loadingMore ? 'Loading…' : 'Load more'}</Button></div>;
    const rows = (items: readonly NotificationRowModel[]) => items.map((item) => <NotificationItem key={item.id} item={item} />);
    const pending = model.rows.filter((item) => item.actionable && item.unread);
    const done = model.rows.filter((item) => !item.actionable || !item.unread);
    return <div ref={this.body} className={`notifications-popover-body${!model.hasMore && !model.rows.length ? ' is-empty' : ''}`}>
      {model.loading ? <div className="notifications-empty-state" role="status">Loading…</div>
        : !model.rows.length ? error || <><div className="notifications-empty-state"><div className="notifications-empty-title">{model.hasMore ? 'Load more to see older notifications.' : "You don't have any notifications."}</div></div>{more}</>
          : <>{model.tab === 'requests' ? [{ label: 'Pending', items: pending }, { label: 'Done', items: done }].map(({ label, items }) => items.length > 0 && <section key={label} className="notifications-request-section" aria-label={label}><h2 className="notifications-request-heading">{label}</h2>{rows(items)}</section>) : rows(model.rows)}{error}{more}</>}
    </div>;
  }
}
