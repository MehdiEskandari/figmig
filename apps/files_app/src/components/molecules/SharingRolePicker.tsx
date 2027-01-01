import { useLayoutEffect, useRef } from 'react';
import { Button, MenuSurface } from '@figmig/ui';
import type { InviteRole } from '../../features/sharing/types';
import { MenuCheck } from '../atoms/MenuCheck';
import { CollectionControlIcon } from '../atoms/CollectionControlIcon';
export function SharingRolePicker({ role, open, disabled, toggle, select }: { role: InviteRole; open: boolean; disabled: boolean; toggle(open: boolean): void; select(role: InviteRole): void }) {
  const trigger = useRef<HTMLButtonElement>(null); const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (open) menu.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus(); }, [open]);
  const dismiss = () => { toggle(false); trigger.current?.focus(); };
  return <div className="all-projects-share-permission-wrap">
    <span className="all-projects-share-permission-label">Permission Level</span>
    <Button ref={trigger} className="all-projects-share-permission-trigger" aria-label={`Permission Level: can ${role === 'viewer' ? 'view' : 'edit'}`} aria-haspopup="listbox" aria-expanded={open} data-all-projects-share-permission-toggle="" disabled={disabled} onClick={() => toggle(!open)}><span>can {role === 'viewer' ? 'view' : 'edit'}</span><CollectionControlIcon name="chevron" /></Button>
    {open && <div ref={menu}><MenuSurface role="listbox" className="all-projects-share-permission-menu" aria-label="Permission Level" onDismiss={dismiss}>
      {(['viewer', 'editor'] as const).map(value => <Button key={value} role="option" aria-selected={value === role} className={`all-projects-share-permission-option${value === role ? ' is-selected' : ''}`} data-all-projects-share-permission={value} onClick={() => { select(value); trigger.current?.focus(); }}><span className="all-projects-share-permission-check"><MenuCheck /></span><span className="all-projects-share-permission-copy"><strong>can {value === 'viewer' ? 'view' : 'edit'}</strong><small>{value === 'viewer' ? 'Can view files and projects.' : 'Can modify projects as well as create and edit files if they have the required seat type.'}</small></span></Button>)}
    </MenuSurface></div>}
  </div>;
}
