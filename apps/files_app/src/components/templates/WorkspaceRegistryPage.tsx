import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { RegistryPackages } from '../organisms/RegistryPackages';
import { RegistryPlugins } from '../organisms/RegistryPlugins';
import type { createRegistryStore } from '../../features/workspace-registry/store';
import './workspace-registry.css';
export function WorkspaceRegistryPage({ store }: { store: ReturnType<typeof createRegistryStore> }) {
  const s = useStore(store), loading = s.packages.loading || s.plugins.loading || !!s.mutation;
  return <div className="workspace-registry-page" onClick={event => event.stopPropagation()} onChange={event => event.stopPropagation()} onSubmit={event => event.stopPropagation()}>
    <header className="admin-console-header"><div className="admin-console-header-inner"><h1>npm registry</h1><Button className="admin-icon-button" aria-label="Refresh registry" data-registry-refresh="" aria-disabled={loading} onClick={() => { if (!loading) s.refresh(); }}><AdminIcon name="activity" /></Button></div></header>
    {!s.context.id ? <p className="registry-note">Select a workspace to view packages and plugins.</p> : <div className="admin-console-body admin-console-body--npm">
      <section className="registry-packages" aria-label="Published packages" aria-busy={s.packages.loading}>{s.packages.data === null ? <AdminPageStatus subject="packages" scope="workspace" error={s.packages.error} retryMarker="registry-packages" retry={() => void s.loadPackages(true)} /> : <RegistryPackages packages={s.packages.data} />}</section>
      <RegistryPlugins store={store} />
    </div>}
  </div>;
}
