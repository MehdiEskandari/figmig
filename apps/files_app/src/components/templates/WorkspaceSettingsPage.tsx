import { Button } from '@figmig/ui';
import { useStore } from 'zustand';
import { useRef } from 'react';
import { AdminIcon } from '../atoms/AdminIcon';
import { AdminPageStatus } from '../molecules/AdminPageStatus';
import { WorkspaceSettingRow } from '../molecules/WorkspaceSettingRow';
import { WorkspaceNameForm } from '../organisms/WorkspaceNameForm';
import { workspacePlans } from '../../features/workspace-settings/api';
import type { createWorkspaceSettingsStore } from '../../features/workspace-settings/store';
import type { WorkspacePlan, WorkspaceSettingsCommands } from '../../features/workspace-settings/types';
import './workspace-settings.css';
export function WorkspaceSettingsPage({ store, commands }: { store: ReturnType<typeof createWorkspaceSettingsStore>; commands: WorkspaceSettingsCommands }) {
  const s = useStore(store), ov = s.overview, nameRow = useRef<HTMLDivElement>(null);
  const restoreNameFocus = () => requestAnimationFrame(() => nameRow.current?.querySelector<HTMLButtonElement>('button')?.focus());
  return <div className="workspace-settings-page" onClick={event => event.stopPropagation()}>
    <header className="admin-console-header"><div className="admin-console-header-inner"><h1>Settings</h1><Button className="admin-icon-button" aria-label="Refresh workspace settings" aria-disabled={s.loading || !!s.busy} onClick={() => { if (!s.loading && !s.busy) void s.load(true); }}><AdminIcon name="activity" /></Button></div></header>
    {!s.profile.id ? <p>Select a workspace to view its settings.</p> : !ov ? <AdminPageStatus scope="workspace" subject="workspace settings" error={s.error} retryMarker="workspace-settings" retry={() => void s.load(true)} /> : <div className="admin-console-settings" aria-busy={s.loading || !!s.busy}>
      {s.actionError && <p id="workspace-settings-error" role="alert">{s.actionError}</p>}
      <section className="admin-settings-section"><h2>Team Profile</h2><div className="admin-settings-rows">
        <div ref={nameRow}>{s.editingName ? <WorkspaceNameForm name={s.name} busy={s.busy === 'rename'} error={s.actionError} change={s.setName} save={() => { void s.saveName().then(() => { if (!store.getState().editingName) restoreNameFocus(); }); }} cancel={() => { s.cancelName(); restoreNameFocus(); }} /> : <WorkspaceSettingRow title="Display name" description={`Currently “${ov.workspace_name}”. Choose how your team’s name is displayed in Figmig.`} disabled={!!s.busy} action={s.editName} />}</div>
        <WorkspaceSettingRow title="Team avatar" description="Choose a PNG, JPEG or WebP image, up to 5 MiB." disabled={!!s.busy} action={commands.logo}>{s.profile.logo_url && <img className="workspace-settings-logo" src={s.profile.logo_url} alt="Current team avatar" />}</WorkspaceSettingRow>
      </div></section>
      <section className="admin-settings-section"><h2>Plan</h2><div className="admin-settings-rows">
        <WorkspaceSettingRow title="Current plan" description={ov.billing.plan_label} />
        <WorkspaceSettingRow title="Upgrade your plan" description="Compare the available plans for your workspace." disabled={!!s.busy} action={event => commands.upgrade(event.currentTarget)}><em>View plans</em></WorkspaceSettingRow>
        <WorkspaceSettingRow title="Add additional seats" description="Choose the number and type of seats for your workspace." disabled={!!s.busy} action={event => commands.addSeats(event.currentTarget, ov)} />
        {ov.billing.plan !== 'free' && <WorkspaceSettingRow title="Manage subscription" description="Open Stripe to manage your subscription, invoices and payment method." disabled={!!s.busy} action={commands.portal}><em>Manage on Stripe →</em></WorkspaceSettingRow>}
      </div></section>
      <section className="admin-settings-section"><h2>Data</h2><div className="admin-settings-rows"><WorkspaceSettingRow title={s.busy === 'export' ? 'Preparing workspace JSON…' : 'Download workspace JSON'} description="Download workspace settings, members, projects and document metadata." disabled={!!s.busy} action={() => void s.exportData()} /></div></section>
      {s.overrideEnabled && <section className="admin-settings-section"><h2>Development</h2><div className="admin-settings-rows"><WorkspaceSettingRow title="DEV: Override plan" description="Change the plan for testing. Requires the server’s development override to be enabled."><select aria-label="Override workspace plan" value={workspacePlans.includes(ov.billing.plan as WorkspacePlan) ? ov.billing.plan : ''} disabled={!!s.busy} onChange={event => void s.setPlan(event.currentTarget.value as WorkspacePlan)}><option value="" disabled>Choose a plan…</option>{workspacePlans.map(plan => <option key={plan} value={plan}>{plan.charAt(0).toUpperCase() + plan.slice(1)}</option>)}</select></WorkspaceSettingRow></div></section>}
    </div>}
  </div>;
}
