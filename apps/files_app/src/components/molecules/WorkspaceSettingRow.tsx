import type { MouseEventHandler, ReactNode } from 'react';
import { Button } from '@figmig/ui';
import { AdminIcon } from '../atoms/AdminIcon';
export function WorkspaceSettingRow({ title, description, action, disabled, children }: { title: string; description: string; action?: MouseEventHandler<HTMLButtonElement>; disabled?: boolean; children?: ReactNode }) {
  const content = <><span><strong>{title}</strong><small>{description}</small></span>{children}{action && <AdminIcon name="chevron" />}</>;
  return action ? <Button className="admin-settings-row" disabled={disabled} onClick={action}>{content}</Button> : <div className="admin-settings-row">{content}</div>;
}
