import { useLayoutEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { Button, MenuSurface } from '@figmig/ui';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import type { NotificationsMenuModel } from '../../features/menus/notification-model';
import { NotificationGearIcon } from '../atoms/AccountMenuIcon';
import { NotificationFeed } from './NotificationFeed';

export function NotificationsMenu({ model }: { model: NotificationsMenuModel }) {
  const filterOpen = useStore(floatingMenuStore, (s) => s.notificationFilterOpen);
  const filter = useRef<HTMLButtonElement>(null);
  const focusFilter = useRef(false);
  useLayoutEffect(() => {
    if (filterOpen && focusFilter.current) {
      focusFilter.current = false;
      filter.current?.parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    }
  }, [filterOpen]);
  const commands = () => floatingMenuStore.getState().commands;
  const setFilter = (open: boolean) => floatingMenuStore.getState().setNotificationFilter(open);
  const closeFilter = () => { setFilter(false); filter.current?.focus({ preventScroll: true }); };
  const tabs = [{ id: 'all', label: 'All', count: 0 }, { id: 'requests', label: 'Requests', count: model.requestCount }, { id: 'unread', label: 'Unread', count: model.unreadCount }] as const;
  return <div className="notifications-popover" aria-label="Notifications" onClick={(event) => event.stopPropagation()} data-notification-view={`${model.source}:${model.tab}`} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (filterOpen) closeFilter(); else commands()?.dismiss(); }
  }}>
    <div className="notifications-popover-header"><div className="notifications-filter-wrap">
      {model.sources.length > 2 ? <Button ref={filter} className="notifications-filter-button" data-notif-kind-filter-toggle="" aria-haspopup="menu" aria-expanded={filterOpen}
        aria-label={`View notifications from the selected plan. Currently ${model.sourceLabel}`} onClick={() => setFilter(!filterOpen)} onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (filterOpen) filter.current?.parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
            else { focusFilter.current = true; setFilter(true); }
          }
        }}><span className="notifications-filter-label">{model.sourceLabel}</span><span className="notifications-filter-chevron" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path fill="currentColor" fillRule="evenodd" d="M9.146 11.146a.5.5 0 0 1 .708 0l1.646 1.647 1.646-1.647a.5.5 0 0 1 .708.708l-2 2a.5.5 0 0 1-.708 0l-2-2a.5.5 0 0 1 0-.708" clipRule="evenodd" /></svg></span></Button>
        : <h1 className="notifications-filter-label notifications-filter-label--plain">All notifications</h1>}
      {model.sources.length > 2 && filterOpen && <MenuSurface className="notifications-filter-menu" role="menu" aria-label="Notification source filter" onDismiss={closeFilter}>
        {model.sources.map((item) => <Button key={item.id} className={`notifications-filter-option${item.id === model.source ? ' is-active' : ''}`} role="menuitemradio" aria-checked={item.id === model.source}
          data-notif-kind-filter={item.id} onClick={() => { closeFilter(); commands()?.notificationSource(item.id); }}>
          <span className="notifications-filter-check" aria-hidden="true">{item.id === model.source ? '✓' : ''}</span><span className="notifications-filter-option-label">{item.label}</span>
        </Button>)}
      </MenuSurface>}
    </div><Button className="notifications-settings-button" data-utility-action="notifications-settings" aria-label="Settings" onClick={() => commands()?.utility('notifications-settings')}><NotificationGearIcon /></Button></div>
    <div className="notifications-tab-strip" role="tablist" aria-label="Notifications views" onKeyDown={(event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (index < 0) return;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length;
      event.preventDefault(); items[next]?.focus(); items[next]?.click();
    }}>
      {tabs.map((tab) => <Button key={tab.id} className={`notifications-tab${model.tab === tab.id ? ' is-active' : ''}`} role="tab" aria-selected={model.tab === tab.id}
        data-notification-tab={tab.id} onClick={() => commands()?.notificationTab(tab.id)}>{`${tab.label}${tab.count > 0 ? ` (${tab.count})` : ''}`}</Button>)}
      {model.unreadCount > 0 && <span className="notifications-tab-strip-actions"><Button className="notifications-mark-all" data-utility-action="notifications-mark-all" onClick={() => commands()?.utility('notifications-mark-all')}>Mark all as read</Button></span>}
    </div>
    <NotificationFeed model={model} />
  </div>;
}
