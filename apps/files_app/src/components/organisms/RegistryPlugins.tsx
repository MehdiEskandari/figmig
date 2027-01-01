import { useLayoutEffect, useRef } from 'react';
import { Button, Input } from '@figmig/ui';
import { useStore } from 'zustand';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { RegistryPluginRow } from '../molecules/RegistryPluginRow';
import type { createRegistryStore } from '../../features/workspace-registry/store';
export function RegistryPlugins({ store }: { store: ReturnType<typeof createRegistryStore> }) {
  const s = useStore(store), input = useRef<HTMLInputElement>(null), previousIds = useRef<string[]>([]);
  const canManage = ['admin', 'owner'].includes(s.context.role), busy = !!s.mutation;
  useLayoutEffect(() => {
    const ids = s.plugins.data?.map(row => row.id) || [];
    if (previousIds.current.some(id => !ids.includes(id)) && document.activeElement === document.body) input.current?.focus({ preventScroll: true });
    previousIds.current = ids;
  }, [s.plugins.data]);
  return <section className="admin-plugins-section" aria-labelledby="registry-plugins-title" aria-busy={s.plugins.loading || busy}>
    <header className="admin-plugins-header"><h2 id="registry-plugins-title">Plugins</h2><p>Install a plugin using its hosted manifest URL. Open it to load the plugin in the plugin host.</p></header>
    {s.mutationError && <p className="admin-plugins-error" role="alert">{s.mutationError}</p>}
    {s.plugins.data === null ? <AdminPageStatus subject="plugins" scope="workspace" error={s.plugins.error} retryMarker="registry-plugins" retry={() => void s.loadPlugins(true)} /> : <>
      {canManage ? <form className="admin-plugins-form" data-admin-plugin-install-form="" onSubmit={event => { event.preventDefault(); void s.install(); }}><Input ref={input} type="url" name="manifest_url" value={s.draft} onChange={event => s.setDraft(event.currentTarget.value)} readOnly={busy} placeholder="https://example.com/plugin.json" aria-label="Plugin manifest URL" data-admin-plugin-input="" autoComplete="off" spellCheck={false} required /><Button type="submit" data-admin-plugin-install="" aria-disabled={busy}>{s.mutation === 'install' ? 'Installing…' : 'Install'}</Button></form> : <p className="registry-note">Admin access is required to install or change plugins.</p>}
      {!s.plugins.data.length ? <p className="admin-plugins-empty">No installed plugins.</p> : <div className="admin-plugins-list">{s.plugins.data.map(plugin => <RegistryPluginRow key={plugin.id} plugin={plugin} canManage={canManage} busy={busy} toggle={enabled => void s.toggle(plugin.id, enabled)} remove={() => void s.remove(plugin.id)} />)}</div>}
    </>}
  </section>;
}
