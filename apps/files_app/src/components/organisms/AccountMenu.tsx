import { useLayoutEffect, useRef, type FocusEvent, type PointerEvent } from 'react';
import { useStore } from 'zustand';
import { Avatar, Button, MenuSurface } from '@figmig/ui';
import type { AccountMenuModel } from '../../features/menus/account-menu-model';
import { floatingMenuStore } from '../../features/menus/floating-menu-store';
import { MenuCheck } from '../atoms/MenuCheck';
import { AccountMenuIcon } from '../atoms/AccountMenuIcon';

export function AccountMenu({ model }: { model: AccountMenuModel }) {
  const submenu = useStore(floatingMenuStore, (s) => s.accountSubmenu);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusTheme = useRef(false);
  useLayoutEffect(() => {
    if (submenu && focusTheme.current) {
      focusTheme.current = false;
      trigger.current?.parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    }
  }, [submenu]);
  const commands = () => floatingMenuStore.getState().commands;
  const setSubmenu = (open: boolean) => floatingMenuStore.getState().setAccountSubmenu(open);
  const trackSubmenu = (event: FocusEvent | PointerEvent) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-account-submenu]')) setSubmenu(true);
    else if (!target.closest('[data-account-submenu-panel]') && target.closest('.account-popover-group')) setSubmenu(false);
  };
  const closeSubmenu = () => { trigger.current?.focus({ preventScroll: true }); setSubmenu(false); };
  return <MenuSurface className="account-popover" role="menu" aria-label="Account" onDismiss={() => commands()?.dismiss()}
    onPointerOver={trackSubmenu} onFocus={trackSubmenu} onKeyDown={(event) => {
      if ((event.key === 'ArrowLeft' || event.key === 'Escape') && submenu) {
        event.preventDefault(); event.stopPropagation(); closeSubmenu();
      } else if (event.key === 'ArrowRight' && (event.target as HTMLElement).closest('[data-account-submenu]')) {
        event.preventDefault();
        if (submenu) trigger.current?.parentElement?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
        else { focusTheme.current = true; setSubmenu(true); }
      } else if (event.key === 'Tab') commands()?.dismiss();
    }}>
    <div className="account-popover-header">
      <div className="account-popover-avatar-button" aria-hidden="true"><Avatar {...model.avatar} className="account-popover-avatar" fontSize="20px" /></div>
      <Button className="account-popover-name" data-utility-action="profile-edit" onClick={() => commands()?.utility('profile-edit')}>{model.name}</Button>
      <div className="account-popover-email">{model.email}</div>
      <Button className="account-popover-profile-link" data-utility-action="profile-edit" onClick={() => commands()?.utility('profile-edit')}>Edit profile</Button>
    </div>
    <div className="account-popover-group account-popover-group--primary">
      <div className={`account-popover-submenu${submenu ? ' is-open' : ''}`} data-account-submenu-wrapper="theme">
        <Button ref={trigger} className={`account-popover-item account-popover-item--submenu${submenu ? ' is-open' : ''}`} role="menuitem"
          aria-haspopup="menu" aria-expanded={submenu} data-account-submenu="theme" onClick={() => setSubmenu(true)}>
          <AccountMenuIcon name="theme" /><span className="account-popover-item-label">Change theme</span>
          <span className="account-popover-item-chevron" aria-hidden="true"><AccountMenuIcon name="chevron" /></span>
        </Button>
        <MenuSurface hidden={!submenu} className="account-theme-submenu" role="menu" aria-label="Theme" data-account-submenu-panel="theme" onDismiss={closeSubmenu}
            onKeyDown={(event) => { if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); closeSubmenu(); } }}>
            {model.themes.map((item) => <Button key={item.id} className="account-theme-item" role="menuitemradio" aria-checked={item.id === model.theme}
              data-theme-mode={item.id} onClick={() => commands()?.theme(item.id)}>
              <span className="account-theme-check" aria-hidden="true"><MenuCheck /></span><span className="account-theme-label">{item.label}</span>
            </Button>)}
        </MenuSurface>
      </div>
      <Button className="account-popover-item" role="menuitem" data-utility-action="settings" onClick={() => commands()?.utility('settings')}><AccountMenuIcon name="settings" /><span className="account-popover-item-label">Settings</span></Button>
      <Button className="account-popover-item" role="menuitem" data-utility-action="desktop-app" disabled aria-disabled="true" title="Coming soon — Figmig desktop app is not available yet"><AccountMenuIcon name="download" /><span className="account-popover-item-label">Get desktop app</span></Button>
    </div>
    <div className="account-popover-separator" role="separator" />
    <div className="account-popover-group account-popover-group--community" role="group" aria-label="Community profile">
      <Button className="account-popover-item account-popover-item--tall" role="menuitem" data-utility-action="community-profile" onClick={() => commands()?.utility('community-profile')}>
        <span className="account-popover-item-avatar" aria-hidden="true"><Avatar {...model.avatar} className="" fontSize="11px" /></span>
        <span className="account-popover-item-copy"><span className="account-popover-item-label">{model.hasCommunity ? 'Community profile' : 'Create a community profile'}</span><span className="account-popover-item-sublabel">{model.communityEmail}</span></span>
      </Button>
    </div>
    <div className="account-popover-separator" role="separator" />
    {model.accounts.length > 1 && <div className="account-popover-group account-popover-group--accounts" role="group" aria-label="Switch account">
      <div className="account-popover-group-title">Switch account</div>
      {model.accounts.map((account) => <Button key={account.id} className={`account-popover-item account-popover-item--account${account.active ? ' is-active' : ''}`}
        role="menuitemradio" aria-checked={account.active} data-account-switch={account.active ? undefined : account.id} onClick={() => { if (!account.active) commands()?.switchAccount(account.id); }}>
        <span className="account-popover-check" aria-hidden="true"><MenuCheck /></span>
        <span className="account-popover-item-avatar" aria-hidden="true"><Avatar {...account.avatar} className="" fontSize="13px" /></span>
        <span className="account-popover-item-copy"><span className="account-popover-item-label">{account.label}</span>{account.email && <span className="account-popover-item-sublabel">{account.email}</span>}</span>
      </Button>)}
    </div>}
    {([{ action: 'add-account', group: 'add', label: 'Add account', icon: 'plus' }, { action: 'log-out', group: 'logout', label: 'Log out', icon: 'logout' }] as const).map((item) =>
      <div key={item.action} className={`account-popover-group account-popover-group--${item.group}`}>
        <Button className="account-popover-item" role="menuitem" data-utility-action={item.action} onClick={() => commands()?.utility(item.action)}><AccountMenuIcon name={item.icon} /><span className="account-popover-item-label">{item.label}</span></Button>
      </div>)}
  </MenuSurface>;
}
