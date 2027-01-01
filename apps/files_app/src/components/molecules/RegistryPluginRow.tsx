import { Button, Input } from '@figmig/ui';
import type { WorkspacePlugin } from '../../features/workspace-registry/types';
import { pluginHostUrl } from '../../features/workspace-registry/api';
export function RegistryPluginRow({ plugin, canManage, busy, toggle, remove }: { plugin: WorkspacePlugin; canManage: boolean; busy: boolean; toggle(enabled: boolean): void; remove(): void }) {
  const href = pluginHostUrl(plugin.manifest_url);
  return <div className="admin-plugin-row" data-plugin-id={plugin.id}>
    <div className="admin-plugin-meta"><strong>{plugin.name || 'Pending…'}</strong><span>v{plugin.version}</span><em>{plugin.manifest_url}</em></div>
    <div className="admin-plugin-actions"><label className="admin-plugin-toggle"><Input type="checkbox" checked={plugin.enabled} aria-label={`Enable ${plugin.name}`} aria-disabled={busy || !canManage} onChange={event => { if (canManage && !busy) toggle(event.currentTarget.checked); }} data-admin-plugin-toggle="" data-admin-plugin-id={plugin.id} /><span>Enabled</span></label>
      {href ? <a className="admin-plugin-open" href={href} target="_blank" rel="noopener noreferrer">Open<span className="admin-sr-only"> {plugin.name}</span></a> : <span className="registry-invalid-url">Invalid manifest URL</span>}
      {canManage && <Button className="admin-plugin-uninstall" data-admin-plugin-uninstall="" data-admin-plugin-id={plugin.id} aria-label={`Uninstall ${plugin.name}`} aria-disabled={busy} onClick={() => { if (!busy) remove(); }}>Uninstall</Button>}
    </div>
  </div>;
}
